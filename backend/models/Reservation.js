const mongoose = require('mongoose');
const { isValidDate } = require('../utils/dateUtils');

const reservationSchema = new mongoose.Schema(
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
    reservedDate: {
      type: String,
      required: true,
      validate: {
        validator: isValidDate,
        message: 'Enter a valid reservation date (YYYY-MM-DD).',
      },
    },
    status: {
      type: String,
      enum: ['WAITING', 'ALLOCATED', 'CANCELLED'],
      default: 'WAITING',
    },
    allocatedIssue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Issue',
      default: null,
    },
    allocatedDate: {
      type: String,
      default: null,
      validate: {
        validator: v => v === null || isValidDate(v),
        message: 'Enter a valid allocation date (YYYY-MM-DD).',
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
    collection: 'reservations',
  }
);

// Prevent duplicate active waiting reservations for the same student and book
reservationSchema.index(
  { studentId: 1, bookId: 1 },
  { unique: true, partialFilterExpression: { status: 'WAITING', isDeleted: false } }
);

// FIFO queue lookup index
reservationSchema.index({ bookId: 1, status: 1, createdAt: 1, _id: 1 });

module.exports = mongoose.model('Reservation', reservationSchema);
