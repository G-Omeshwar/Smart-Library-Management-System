const mongoose = require('mongoose');
const Book = require('../models/Book');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { runInTransaction } = require('../config/db');
const { recordAudit } = require('../services/auditService');
const { allocateAvailableCopies } = require('../services/allocationService');

async function findActiveBookByIdentifier(identifier, session = null) {
  const raw = String(identifier).trim();
  const query = mongoose.Types.ObjectId.isValid(raw)
    ? { $or: [{ _id: raw }, { bookId: raw.toUpperCase() }], isDeleted: false }
    : { bookId: raw.toUpperCase(), isDeleted: false };

  return Book.findOne(query).session(session);
}

async function listBooks(req, res, next) {
  try {
    const filter = { isDeleted: false };
    const q = String(req.query.q || '').trim();
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ bookId: regex }, { title: regex }];
    }

    const books = await Book.find(filter).sort({ bookId: 1 }).lean();
    return sendSuccess(res, books);
  } catch (err) {
    return next(err);
  }
}

async function getBook(req, res, next) {
  try {
    const book = await findActiveBookByIdentifier(req.params.id);
    if (!book) {
      throw AppError.notFound(`Book ${req.params.id} not found.`);
    }
    return sendSuccess(res, book.toObject());
  } catch (err) {
    return next(err);
  }
}

async function createBook(req, res, next) {
  try {
    const { bookId, title, totalCopies } = req.validated;

    const createdBook = await runInTransaction(async session => {
      const duplicateId = await Book.findOne({ bookId, isDeleted: false }).session(session);
      if (duplicateId) {
        throw AppError.duplicate(`Book ID ${bookId} already exists.`);
      }

      const titleNormalized = title.toLowerCase();
      const duplicateTitle = await Book.findOne({ titleNormalized, isDeleted: false }).session(session);
      if (duplicateTitle) {
        throw AppError.duplicate('Another book ID already has this title.');
      }

      const [book] = await Book.create(
        [{ bookId, title, titleNormalized, totalCopies, availableCopies: totalCopies }],
        session ? { session } : {}
      );

      await recordAudit(
        {
          collectionName: 'books',
          recordId: book._id,
          businessId: book.bookId,
          action: 'CREATE',
          oldValue: null,
          newValue: book,
        },
        session
      );

      return book.toObject();
    });

    return sendSuccess(res, createdBook, 201);
  } catch (err) {
    return next(err);
  }
}

async function updateBook(req, res, next) {
  try {
    const { title, totalCopies, workingDate } = req.validated;

    const result = await runInTransaction(async session => {
      const book = await findActiveBookByIdentifier(req.params.id, session);
      if (!book) {
        throw AppError.notFound(`Book ${req.params.id} not found.`);
      }

      const oldBook = book.toObject();

      if (title !== undefined) {
        const titleNormalized = title.toLowerCase();
        const duplicateTitle = await Book.findOne({
          _id: { $ne: book._id },
          titleNormalized,
          isDeleted: false,
        }).session(session);

        if (duplicateTitle) {
          throw AppError.duplicate('Another book ID already has this title.');
        }
        book.title = title;
        book.titleNormalized = titleNormalized;
      }

      if (totalCopies !== undefined) {
        const issuedCount = book.totalCopies - book.availableCopies;
        if (totalCopies < issuedCount) {
          throw AppError.validation(
            `${issuedCount} copies are issued, so the total cannot be lower.`
          );
        }
        book.totalCopies = totalCopies;
        book.availableCopies = totalCopies - issuedCount;
      }

      await book.save(session ? { session } : {});

      await recordAudit(
        {
          collectionName: 'books',
          recordId: book._id,
          businessId: book.bookId,
          action: 'UPDATE',
          oldValue: oldBook,
          newValue: book,
        },
        session
      );

      let autoAllocated = [];
      if (book.availableCopies > 0) {
        autoAllocated = await allocateAvailableCopies(book.bookId, workingDate, session);
      }

      const refreshed = await Book.findById(book._id).session(session).lean();
      return { book: refreshed, autoAllocated };
    });

    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function deleteBook(req, res, next) {
  try {
    const deletedBook = await runInTransaction(async session => {
      const book = await findActiveBookByIdentifier(req.params.id, session);
      if (!book) {
        throw AppError.notFound(`Book ${req.params.id} not found.`);
      }

      const hasIssues = await Issue.exists({ bookId: book.bookId, isDeleted: false }).session(session);
      const hasWaitingRes = await Reservation.exists({
        bookId: book.bookId,
        status: 'WAITING',
        isDeleted: false,
      }).session(session);

      if (hasIssues || hasWaitingRes) {
        throw AppError.validation(
          'This book has issue or reservation records, so it cannot be deleted.'
        );
      }

      const oldBook = book.toObject();
      book.isDeleted = true;
      book.deletedAt = new Date();
      await book.save(session ? { session } : {});

      await recordAudit(
        {
          collectionName: 'books',
          recordId: book._id,
          businessId: book.bookId,
          action: 'DELETE',
          oldValue: oldBook,
          newValue: book,
        },
        session
      );

      return book.toObject();
    });

    return sendSuccess(res, deletedBook);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listBooks,
  getBook,
  createBook,
  updateBook,
  deleteBook,
};
