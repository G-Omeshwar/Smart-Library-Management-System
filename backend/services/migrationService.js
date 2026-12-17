const Book = require('../models/Book');
const Student = require('../models/Student');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AppError = require('../utils/AppError');
const { runInTransaction } = require('../config/db');
const { addDays, isValidDate, localTodayIso, LOAN_DAYS } = require('../utils/dateUtils');
const { calculateFine } = require('./fineService');
const { recordAudit } = require('./auditService');

function cleanUpper(val) {
  return String(val ?? '').trim().toUpperCase();
}

function mapPaymentStatus(rawPayment, finePaise, returnDate) {
  if (!returnDate || finePaise <= 0) return 'NONE';
  const normalized = String(rawPayment ?? '').trim().toLowerCase();
  if (normalized === 'paid') return 'PAID';
  if (normalized === 'waived') return 'WAIVED';
  return 'PENDING';
}

/**
 * Idempotently imports Phase 1 LocalStorage JSON payload ({ books, students, loans, queue })
 * into MongoDB using natural keys (bookId, studentId, issue/reservation tuples).
 */
async function importLocalStorageData(payload) {
  if (!payload || typeof payload !== 'object') {
    throw AppError.validation('Import payload must be a JSON object.');
  }

  const rawBooks = Array.isArray(payload.books) ? payload.books : [];
  const rawLoans = Array.isArray(payload.loans) ? payload.loans : [];
  const rawQueue = Array.isArray(payload.queue)
    ? payload.queue
    : Array.isArray(payload.reservations)
    ? payload.reservations
    : [];

  return runInTransaction(async session => {
    const summary = {
      booksCreated: 0,
      booksExisting: 0,
      studentsCreated: 0,
      studentsExisting: 0,
      issuesCreated: 0,
      issuesExisting: 0,
      reservationsCreated: 0,
      reservationsExisting: 0,
    };

    const bookMap = new Map();
    const studentMap = new Map();

    // 1. Books (natural key: bookId)
    for (const raw of rawBooks) {
      const bookId = cleanUpper(raw.bookId || raw.id);
      const title = String(raw.title || '').trim().replace(/\s+/g, ' ');
      const totalCopies = Number(raw.totalCopies !== undefined ? raw.totalCopies : raw.copies);
      if (!bookId || !title || !Number.isInteger(totalCopies) || totalCopies < 1) {
        throw AppError.validation(`Invalid book entry in import data: ${JSON.stringify(raw)}`);
      }

      let book = await Book.findOne({ bookId, isDeleted: false }).session(session);
      if (!book) {
        const [created] = await Book.create(
          [{ bookId, title, totalCopies, availableCopies: totalCopies }],
          session ? { session } : {}
        );
        await recordAudit(
          {
            collectionName: 'books',
            recordId: created._id,
            businessId: created.bookId,
            action: 'CREATE',
            oldValue: null,
            newValue: created,
          },
          session
        );
        book = created;
        summary.booksCreated += 1;
      } else {
        summary.booksExisting += 1;
      }
      bookMap.set(bookId, book);
    }

    // 2. Students (natural key: studentId)
    const studentEntries = [];
    if (payload.students && !Array.isArray(payload.students) && typeof payload.students === 'object') {
      for (const [sid, sname] of Object.entries(payload.students)) {
        studentEntries.push({ studentId: sid, name: sname });
      }
    } else if (Array.isArray(payload.students)) {
      for (const s of payload.students) {
        studentEntries.push({ studentId: s.studentId || s.id, name: s.name || s.studentName });
      }
    }

    // Ensure students referenced in loans or queue exist
    for (const item of [...rawLoans, ...rawQueue]) {
      const sid = cleanUpper(item.studentId);
      if (sid && !studentEntries.some(e => cleanUpper(e.studentId) === sid)) {
        studentEntries.push({ studentId: sid, name: item.studentName || 'Unknown Student' });
      }
    }

    for (const entry of studentEntries) {
      const studentId = cleanUpper(entry.studentId);
      const name = String(entry.name || '').trim().replace(/\s+/g, ' ');
      if (!studentId || !name) continue;

      let student = await Student.findOne({ studentId, isDeleted: false }).session(session);
      if (!student) {
        const [created] = await Student.create(
          [{ studentId, name }],
          session ? { session } : {}
        );
        await recordAudit(
          {
            collectionName: 'students',
            recordId: created._id,
            businessId: created.studentId,
            action: 'CREATE',
            oldValue: null,
            newValue: created,
          },
          session
        );
        student = created;
        summary.studentsCreated += 1;
      } else {
        summary.studentsExisting += 1;
      }
      studentMap.set(studentId, student);
    }

    // 3. Loans -> Issues (natural key: studentId + bookId + issueDate + status + returnDate)
    const seenLoanKeyCounts = new Map();

    for (const raw of rawLoans) {
      const studentId = cleanUpper(raw.studentId);
      const bookId = cleanUpper(raw.bookId);
      const issueDate = String(raw.issueDate || '');
      if (!isValidDate(issueDate)) {
        throw AppError.validation(`Invalid loan issueDate in import data: ${issueDate}`);
      }
      const dueDate = isValidDate(String(raw.dueDate || ''))
        ? String(raw.dueDate)
        : addDays(issueDate, LOAN_DAYS);
      const returnDate = raw.returnDate ? String(raw.returnDate) : null;
      if (returnDate && !isValidDate(returnDate)) {
        throw AppError.validation(`Invalid loan returnDate in import data: ${returnDate}`);
      }

      let book = bookMap.get(bookId) || (await Book.findOne({ bookId, isDeleted: false }).session(session));
      if (!book) {
        const [createdBook] = await Book.create(
          [
            {
              bookId,
              title: String(raw.bookTitle || bookId).trim(),
              totalCopies: 1,
              availableCopies: 1,
            },
          ],
          session ? { session } : {}
        );
        book = createdBook;
        bookMap.set(bookId, book);
        summary.booksCreated += 1;
      }

      let student =
        studentMap.get(studentId) ||
        (await Student.findOne({ studentId, isDeleted: false }).session(session));
      if (!student) {
        const [createdStudent] = await Student.create(
          [{ studentId, name: String(raw.studentName || 'Unknown Student').trim() }],
          session ? { session } : {}
        );
        student = createdStudent;
        studentMap.set(studentId, student);
        summary.studentsCreated += 1;
      }

      const status = returnDate ? 'RETURNED' : 'ISSUED';
      const naturalTuple = `${studentId}|${bookId}|${issueDate}|${status}|${returnDate || ''}`;
      const occurrence = (seenLoanKeyCounts.get(naturalTuple) || 0) + 1;
      seenLoanKeyCounts.set(naturalTuple, occurrence);

      const existingCount = await Issue.countDocuments({
        studentId,
        bookId,
        issueDate,
        status,
        returnDate,
        isDeleted: false,
      }).session(session);

      if (existingCount >= occurrence) {
        summary.issuesExisting += 1;
        continue;
      }

      const fine = returnDate ? calculateFine(dueDate, returnDate) : { lateDays: 0, finePaise: 0 };
      const paymentStatus = mapPaymentStatus(raw.paymentStatus || raw.payment, fine.finePaise, returnDate);

      const [createdIssue] = await Issue.create(
        [
          {
            book: book._id,
            bookId: book.bookId,
            bookTitle: String(raw.bookTitle || book.title).trim(),
            student: student._id,
            studentId: student.studentId,
            studentName: student.name,
            issueDate,
            dueDate,
            returnDate,
            status,
            autoIssued: Boolean(raw.autoIssued !== undefined ? raw.autoIssued : raw.auto),
            lateDays: fine.lateDays,
            finePaise: fine.finePaise,
            paymentStatus,
            paidDate: paymentStatus === 'PAID' || paymentStatus === 'WAIVED' ? returnDate : null,
          },
        ],
        session ? { session } : {}
      );

      await recordAudit(
        {
          collectionName: 'issues',
          recordId: createdIssue._id,
          businessId: createdIssue.bookId,
          action: 'CREATE',
          oldValue: null,
          newValue: createdIssue,
        },
        session
      );
      summary.issuesCreated += 1;
    }

    // 4. Reservations / queue (natural key: studentId + bookId + status='WAITING')
    for (const raw of rawQueue) {
      const studentId = cleanUpper(raw.studentId);
      const bookId = cleanUpper(raw.bookId);
      const reservedDate = isValidDate(String(raw.reservedDate || raw.date || ''))
        ? String(raw.reservedDate || raw.date)
        : localTodayIso();

      const book = bookMap.get(bookId) || (await Book.findOne({ bookId, isDeleted: false }).session(session));
      const student =
        studentMap.get(studentId) ||
        (await Student.findOne({ studentId, isDeleted: false }).session(session));
      if (!book || !student) {
        continue;
      }

      const existingRes = await Reservation.findOne({
        studentId,
        bookId,
        status: 'WAITING',
        isDeleted: false,
      }).session(session);

      if (existingRes) {
        summary.reservationsExisting += 1;
        continue;
      }

      const [createdRes] = await Reservation.create(
        [
          {
            book: book._id,
            bookId: book.bookId,
            bookTitle: book.title,
            student: student._id,
            studentId: student.studentId,
            studentName: student.name,
            reservedDate,
            status: 'WAITING',
          },
        ],
        session ? { session } : {}
      );

      await recordAudit(
        {
          collectionName: 'reservations',
          recordId: createdRes._id,
          businessId: createdRes.bookId,
          action: 'CREATE',
          oldValue: null,
          newValue: createdRes,
        },
        session
      );
      summary.reservationsCreated += 1;
    }

    // 5. Reconcile availableCopies for all non-deleted books
    const allBooks = await Book.find({ isDeleted: false }).session(session);
    for (const book of allBooks) {
      const activeCount = await Issue.countDocuments({
        bookId: book.bookId,
        status: 'ISSUED',
        isDeleted: false,
      }).session(session);

      const expectedAvailable = Math.max(0, book.totalCopies - activeCount);
      if (book.availableCopies !== expectedAvailable) {
        book.availableCopies = expectedAvailable;
        await book.save(session ? { session } : {});
      }
    }

    return summary;
  });
}

module.exports = {
  importLocalStorageData,
};
