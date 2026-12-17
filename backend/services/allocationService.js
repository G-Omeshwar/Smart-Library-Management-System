const Book = require('../models/Book');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const { addDays, LOAN_DAYS } = require('../utils/dateUtils');
const { getStudentPendingFineDetails } = require('./fineService');
const { recordAudit } = require('./auditService');

const MAX_ACTIVE_BOOKS = 2;

/**
 * Checks whether a student is eligible to receive a copy of `bookId` on `actionDate`.
 */
async function checkStudentEligibility(studentId, bookId, actionDate, session = null) {
  const sid = String(studentId).trim().toUpperCase();
  const bid = String(bookId).trim().toUpperCase();

  const activeIssues = await Issue.find({
    studentId: sid,
    status: 'ISSUED',
    isDeleted: false,
  })
    .session(session)
    .lean();

  if (activeIssues.length >= MAX_ACTIVE_BOOKS) {
    return { eligible: false, reason: 'LIMIT_REACHED' };
  }

  if (activeIssues.some(item => item.bookId === bid)) {
    return { eligible: false, reason: 'DUPLICATE_ACTIVE_BOOK' };
  }

  const fineDetails = await getStudentPendingFineDetails(sid, actionDate, session);
  if (fineDetails.totalPendingPaise > 0) {
    return { eligible: false, reason: 'FINE_PENDING', fineDetails };
  }

  return { eligible: true };
}

/**
 * Automatically allocates available copies of `bookId` to the FIFO reservation queue
 * using `allocationDate` as the issue date.
 */
async function allocateAvailableCopies(bookId, allocationDate, session = null) {
  const bid = String(bookId).trim().toUpperCase();
  const allocatedIssues = [];

  while (true) {
    const book = await Book.findOne({ bookId: bid, isDeleted: false }).session(session);
    if (!book || book.availableCopies < 1) {
      break;
    }

    const waitingQueue = await Reservation.find({
      bookId: bid,
      status: 'WAITING',
      isDeleted: false,
    })
      .sort({ createdAt: 1, _id: 1 })
      .session(session);

    if (waitingQueue.length === 0) {
      break;
    }

    let allocatedInPass = false;

    for (const reservation of waitingQueue) {
      const effectiveDate =
        allocationDate >= reservation.reservedDate ? allocationDate : reservation.reservedDate;
      const eligibility = await checkStudentEligibility(
        reservation.studentId,
        bid,
        effectiveDate,
        session
      );

      if (!eligibility.eligible) {
        continue;
      }

      const oldReservation = reservation.toObject();
      const claimedReservation = await Reservation.findOneAndUpdate(
        { _id: reservation._id, status: 'WAITING', isDeleted: false },
        { $set: { status: 'ALLOCATED', allocatedDate: effectiveDate } },
        { new: true, session }
      );

      if (!claimedReservation) {
        continue;
      }

      const oldBook = book.toObject();
      const decrementedBook = await Book.findOneAndUpdate(
        { _id: book._id, availableCopies: { $gte: 1 }, isDeleted: false },
        { $inc: { availableCopies: -1 } },
        { new: true, session }
      );

      if (!decrementedBook) {
        if (!session) {
          await Reservation.updateOne(
            { _id: claimedReservation._id },
            { $set: { status: 'WAITING', allocatedDate: null } }
          );
        }
        return allocatedIssues;
      }

      const dueDate = addDays(effectiveDate, LOAN_DAYS);
      const [createdIssue] = await Issue.create(
        [
          {
            book: decrementedBook._id,
            bookId: decrementedBook.bookId,
            bookTitle: decrementedBook.title,
            student: claimedReservation.student,
            studentId: claimedReservation.studentId,
            studentName: claimedReservation.studentName,
            issueDate: effectiveDate,
            dueDate,
            status: 'ISSUED',
            autoIssued: true,
            lateDays: 0,
            finePaise: 0,
            paymentStatus: 'NONE',
          },
        ],
        session ? { session } : {}
      );

      claimedReservation.allocatedIssue = createdIssue._id;
      await claimedReservation.save(session ? { session } : {});

      await recordAudit(
        {
          collectionName: 'books',
          recordId: decrementedBook._id,
          businessId: decrementedBook.bookId,
          action: 'UPDATE',
          oldValue: oldBook,
          newValue: decrementedBook,
        },
        session
      );

      await recordAudit(
        {
          collectionName: 'reservations',
          recordId: claimedReservation._id,
          businessId: claimedReservation.bookId,
          action: 'UPDATE',
          oldValue: oldReservation,
          newValue: claimedReservation,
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

      allocatedIssues.push(createdIssue.toObject());
      allocatedInPass = true;
      break;
    }

    if (!allocatedInPass) {
      break;
    }
  }

  return allocatedIssues;
}

module.exports = {
  MAX_ACTIVE_BOOKS,
  checkStudentEligibility,
  allocateAvailableCopies,
};
