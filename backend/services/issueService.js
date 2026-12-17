const Book = require('../models/Book');
const Student = require('../models/Student');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AppError = require('../utils/AppError');
const { runInTransaction } = require('../config/db');
const { addDays, LOAN_DAYS, localTodayIso } = require('../utils/dateUtils');
const { calculateFine, getStudentPendingFineDetails } = require('./fineService');
const { allocateAvailableCopies, checkStudentEligibility, MAX_ACTIVE_BOOKS } = require('./allocationService');
const { recordAudit } = require('./auditService');

async function findOrCreateStudent(studentId, studentName, session = null) {
  let student = await Student.findOne({ studentId, isDeleted: false }).session(session);
  if (student) {
    if (student.name.toLowerCase() !== studentName.toLowerCase()) {
      throw AppError.validation(`Student ID ${studentId} belongs to ${student.name}.`);
    }
    if (session) {
      // Acquire write lock on Student inside transaction so concurrent issues for the same student serialize
      student = await Student.findOneAndUpdate(
        { _id: student._id, isDeleted: false },
        { $set: { updatedAt: new Date() } },
        { new: true, session }
      );
    }
    return { student, created: false };
  }

  try {
    const [created] = await Student.create(
      [{ studentId, name: studentName }],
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
    return { student: created, created: true };
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await Student.findOne({ studentId, isDeleted: false }).session(session);
      if (existing) {
        if (existing.name.toLowerCase() !== studentName.toLowerCase()) {
          throw AppError.validation(`Student ID ${studentId} belongs to ${existing.name}.`);
        }
        return { student: existing, created: false };
      }
    }
    throw err;
  }
}

async function issueBook({ studentId, studentName, bookId, issueDate }) {
  return runInTransaction(async session => {
    const book = await Book.findOne({ bookId, isDeleted: false }).session(session);
    if (!book) {
      throw AppError.notFound(`Book ${bookId} not found.`);
    }

    const { student } = await findOrCreateStudent(studentId, studentName, session);

    const fineDetails = await getStudentPendingFineDetails(student.studentId, issueDate, session);
    if (fineDetails.returnedUnpaidPaise > 0) {
      const rupees = fineDetails.returnedUnpaidPaise / 100;
      throw AppError.finePending(`Pay ₹${rupees} first`, { pendingPaise: fineDetails.returnedUnpaidPaise });
    }
    if (fineDetails.activeOverduePaise > 0) {
      const rupees = fineDetails.activeOverduePaise / 100;
      throw AppError.finePending(
        `Return overdue book(s) and pay ₹${rupees} fine first`,
        { pendingPaise: fineDetails.activeOverduePaise }
      );
    }

    const activeIssues = await Issue.find({
      studentId: student.studentId,
      status: 'ISSUED',
      isDeleted: false,
    }).session(session);

    if (activeIssues.some(item => item.bookId === book.bookId)) {
      throw AppError.duplicate(`${book.title} is already issued to ${student.name}.`);
    }

    if (activeIssues.length >= MAX_ACTIVE_BOOKS) {
      throw AppError.limitReached(`${student.name} already holds ${MAX_ACTIVE_BOOKS} books.`);
    }

    if (book.availableCopies < 1) {
      throw AppError.noCopy(`${book.title} – no copies available.`);
    }

    // Respect FIFO reservation priority if an eligible waiting student is queued ahead
    const waitingReservations = await Reservation.find({
      bookId: book.bookId,
      status: 'WAITING',
      isDeleted: false,
    })
      .sort({ createdAt: 1, _id: 1 })
      .session(session);

    let eligibleOtherWaiters = 0;
    for (const waiter of waitingReservations) {
      if (waiter.studentId === student.studentId) {
        break;
      }
      const check = await checkStudentEligibility(waiter.studentId, book.bookId, issueDate, session);
      if (check.eligible) {
        eligibleOtherWaiters += 1;
      }
    }

    if (book.availableCopies <= eligibleOtherWaiters) {
      throw AppError.noCopy('An eligible reservation has priority.');
    }

    const oldBook = book.toObject();
    const updatedBook = await Book.findOneAndUpdate(
      { _id: book._id, availableCopies: { $gte: 1 }, isDeleted: false },
      { $inc: { availableCopies: -1 } },
      { new: true, session }
    );

    if (!updatedBook) {
      throw AppError.noCopy(`${book.title} – no copies available.`);
    }

    const dueDate = addDays(issueDate, LOAN_DAYS);
    let createdIssue;

    try {
      const [doc] = await Issue.create(
        [
          {
            book: updatedBook._id,
            bookId: updatedBook.bookId,
            bookTitle: updatedBook.title,
            student: student._id,
            studentId: student.studentId,
            studentName: student.name,
            issueDate,
            dueDate,
            status: 'ISSUED',
            autoIssued: false,
            lateDays: 0,
            finePaise: 0,
            paymentStatus: 'NONE',
          },
        ],
        session ? { session } : {}
      );
      createdIssue = doc;
    } catch (err) {
      if (!session) {
        await Book.updateOne({ _id: updatedBook._id }, { $inc: { availableCopies: 1 } });
      }
      if (err && err.code === 11000) {
        throw AppError.duplicate(`${book.title} is already issued to ${student.name}.`);
      }
      throw err;
    }

    // Standalone safety check for concurrent student limit race
    if (!session) {
      const currentActiveCount = await Issue.countDocuments({
        studentId: student.studentId,
        status: 'ISSUED',
        isDeleted: false,
      });
      if (currentActiveCount > MAX_ACTIVE_BOOKS) {
        await Issue.updateOne({ _id: createdIssue._id }, { $set: { isDeleted: true, deletedAt: new Date() } });
        await Book.updateOne({ _id: updatedBook._id }, { $inc: { availableCopies: 1 } });
        throw AppError.limitReached(`${student.name} already holds ${MAX_ACTIVE_BOOKS} books.`);
      }
    }

    // Fulfill student's own waiting reservation for this book if one existed
    const ownWaiting = await Reservation.findOne({
      studentId: student.studentId,
      bookId: updatedBook.bookId,
      status: 'WAITING',
      isDeleted: false,
    }).session(session);

    if (ownWaiting) {
      const oldRes = ownWaiting.toObject();
      ownWaiting.status = 'ALLOCATED';
      ownWaiting.allocatedDate = issueDate;
      ownWaiting.allocatedIssue = createdIssue._id;
      await ownWaiting.save(session ? { session } : {});
      await recordAudit(
        {
          collectionName: 'reservations',
          recordId: ownWaiting._id,
          businessId: ownWaiting.bookId,
          action: 'UPDATE',
          oldValue: oldRes,
          newValue: ownWaiting,
        },
        session
      );
    }

    await recordAudit(
      {
        collectionName: 'books',
        recordId: updatedBook._id,
        businessId: updatedBook.bookId,
        action: 'UPDATE',
        oldValue: oldBook,
        newValue: updatedBook,
      },
      session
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

    return {
      issue: createdIssue.toObject(),
      book: updatedBook.toObject(),
    };
  });
}

async function returnBook({ issueId, returnDate }) {
  return runInTransaction(async session => {
    const issue = await Issue.findOne({ _id: issueId, isDeleted: false }).session(session);
    if (!issue) {
      throw AppError.notFound('Issue record not found.');
    }
    if (issue.status === 'RETURNED') {
      throw AppError.validation('This book is already returned.');
    }
    if (returnDate < issue.issueDate) {
      throw AppError.validation('The return date cannot be before the issue date.');
    }

    const { lateDays, finePaise } = calculateFine(issue.dueDate, returnDate);
    const paymentStatus = finePaise > 0 ? 'PENDING' : 'NONE';
    const oldIssue = issue.toObject();

    const returnedIssue = await Issue.findOneAndUpdate(
      { _id: issue._id, status: 'ISSUED', isDeleted: false },
      {
        $set: {
          status: 'RETURNED',
          returnDate,
          lateDays,
          finePaise,
          paymentStatus,
        },
      },
      { new: true, session }
    );

    if (!returnedIssue) {
      throw AppError.validation('This book is already returned.');
    }

    const bookBefore = await Book.findOne({ _id: issue.book, isDeleted: false }).session(session);
    const updatedBook = await Book.findOneAndUpdate(
      { _id: issue.book, isDeleted: false },
      { $inc: { availableCopies: 1 } },
      { new: true, session }
    );

    await recordAudit(
      {
        collectionName: 'issues',
        recordId: returnedIssue._id,
        businessId: returnedIssue.bookId,
        action: 'UPDATE',
        oldValue: oldIssue,
        newValue: returnedIssue,
      },
      session
    );

    if (bookBefore && updatedBook) {
      await recordAudit(
        {
          collectionName: 'books',
          recordId: updatedBook._id,
          businessId: updatedBook.bookId,
          action: 'UPDATE',
          oldValue: bookBefore,
          newValue: updatedBook,
        },
        session
      );
    }

    const autoAllocated = await allocateAvailableCopies(issue.bookId, returnDate, session);
    const latestBook = await Book.findOne({ _id: issue.book, isDeleted: false })
      .session(session)
      .lean();

    return {
      issue: returnedIssue.toObject(),
      autoAllocated,
      book: latestBook,
    };
  });
}

async function payFine({ issueId, action = 'pay', paidDate = null }) {
  return runInTransaction(async session => {
    const issue = await Issue.findOne({ _id: issueId, isDeleted: false }).session(session);
    if (!issue) {
      throw AppError.notFound('Issue record not found.');
    }
    if (issue.status !== 'RETURNED' || issue.finePaise <= 0 || issue.paymentStatus !== 'PENDING') {
      throw AppError.validation('No outstanding returned-book fine.');
    }

    const targetStatus = String(action).toLowerCase() === 'waive' ? 'WAIVED' : 'PAID';
    const effectivePaidDate = paidDate || localTodayIso();
    const oldIssue = issue.toObject();

    issue.paymentStatus = targetStatus;
    issue.paidDate = effectivePaidDate;
    await issue.save(session ? { session } : {});

    await recordAudit(
      {
        collectionName: 'issues',
        recordId: issue._id,
        businessId: issue.bookId,
        action: 'UPDATE',
        oldValue: oldIssue,
        newValue: issue,
      },
      session
    );

    return issue.toObject();
  });
}

async function createReservation({ studentId, studentName, bookId, reservedDate }) {
  return runInTransaction(async session => {
    const book = await Book.findOne({ bookId, isDeleted: false }).session(session);
    if (!book) {
      throw AppError.notFound(`Book ${bookId} not found.`);
    }

    const { student } = await findOrCreateStudent(studentId, studentName, session);

    const activeIssues = await Issue.find({
      studentId: student.studentId,
      status: 'ISSUED',
      isDeleted: false,
    }).session(session);

    if (activeIssues.some(item => item.bookId === book.bookId)) {
      throw AppError.duplicate(`${book.title} is already issued to ${student.name}.`);
    }

    if (book.availableCopies > 0) {
      if (activeIssues.length < MAX_ACTIVE_BOOKS) {
        throw AppError.validation('A copy is available. Issue it instead.');
      }
      throw AppError.limitReached(`${student.name} already holds ${MAX_ACTIVE_BOOKS} books.`);
    }

    const existingWaiting = await Reservation.findOne({
      studentId: student.studentId,
      bookId: book.bookId,
      status: 'WAITING',
      isDeleted: false,
    }).session(session);

    if (existingWaiting) {
      throw AppError.duplicate(`${student.name} is already waiting for this book.`);
    }

    try {
      const [created] = await Reservation.create(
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
          recordId: created._id,
          businessId: created.bookId,
          action: 'CREATE',
          oldValue: null,
          newValue: created,
        },
        session
      );

      return created.toObject();
    } catch (err) {
      if (err && err.code === 11000) {
        throw AppError.duplicate(`${student.name} is already waiting for this book.`);
      }
      throw err;
    }
  });
}

async function cancelReservation(reservationId) {
  return runInTransaction(async session => {
    const reservation = await Reservation.findOne({
      _id: reservationId,
      isDeleted: false,
    }).session(session);

    if (!reservation) {
      throw AppError.notFound('Reservation not found.');
    }
    if (reservation.status !== 'WAITING') {
      throw AppError.validation('Only waiting reservations can be cancelled.');
    }

    const oldReservation = reservation.toObject();
    reservation.status = 'CANCELLED';
    reservation.isDeleted = true;
    reservation.deletedAt = new Date();
    await reservation.save(session ? { session } : {});

    await recordAudit(
      {
        collectionName: 'reservations',
        recordId: reservation._id,
        businessId: reservation.bookId,
        action: 'DELETE',
        oldValue: oldReservation,
        newValue: reservation,
      },
      session
    );

    return reservation.toObject();
  });
}

module.exports = {
  findOrCreateStudent,
  issueBook,
  returnBook,
  payFine,
  createReservation,
  cancelReservation,
};
