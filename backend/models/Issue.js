const mongoose = require('mongoose');
const { isValidDate } = require('../utils/dateUtils');

const issueSchema = new mongoose.Schema(
  {
    book: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Book',
      required: true,
    },
    bookId: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    bookTitle: {
      type: String,
      required: true,
      trim: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
    },
    studentId: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    studentName: {
      type: String,
      required: true,
      trim: true,
    },
    issueDate: {
      type: String,
      required: true,
      validate: {
        validator: isValidDate,
        message: 'Enter a valid issue date (YYYY-MM-DD).',
      },
    },
    dueDate: {
      type: String,
      required: true,
      validate: {
        validator: isValidDate,
        message: 'Enter a valid due date (YYYY-MM-DD).',
      },
    },
    returnDate: {
      type: String,
      default: null,
      validate: {
        validator: v => v === null || isValidDate(v),
        message: 'Enter a valid return date (YYYY-MM-DD).',
      },
    },
    status: {
      type: String,
      enum: ['ISSUED', 'RETURNED'],
      default: 'ISSUED',
    },
    autoIssued: {
      type: Boolean,
      default: false,
    },
    lateDays: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Late days must be an integer.',
      },
    },
    finePaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Fine must be stored in integer paise.',
      },
    },
    paymentStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'PAID', 'WAIVED'],
      default: 'NONE',
    },
    paidDate: {
      type: String,
      default: null,
      validate: {
        validator: v => v === null || isValidDate(v),
        message: 'Enter a valid payment date (YYYY-MM-DD).',
      },
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'issues',
  }
);

// Rule 7: Compound query index on issue status and dueDate
issueSchema.index({ status: 1, dueDate: 1 });

// Rule 1 & Rule 7: Partial unique index preventing duplicate active issues of the same book to a student
issueSchema.index(
  { studentId: 1, bookId: 1 },
  { unique: true, partialFilterExpression: { status: 'ISSUED', isDeleted: false } }
);

issueSchema.index({ studentId: 1, status: 1, isDeleted: 1 });
issueSchema.index({ bookId: 1, status: 1, isDeleted: 1 });

module.exports = mongoose.model('Issue', issueSchema);
