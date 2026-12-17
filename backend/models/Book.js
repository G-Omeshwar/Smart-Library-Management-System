const mongoose = require('mongoose');

const bookSchema = new mongoose.Schema(
  {
    bookId: {
      type: String,
      required: [true, 'Book ID is required.'],
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9-]{1,15}$/, 'Book ID: use 1–15 letters, numbers or hyphens.'],
    },
    title: {
      type: String,
      required: [true, 'Enter the book title.'],
      trim: true,
      maxlength: [100, 'Book title cannot exceed 100 characters.'],
    },
    titleNormalized: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    totalCopies: {
      type: Number,
      required: [true, 'Total copies is required.'],
      min: [1, 'Copies must be a whole number from 1 to 999.'],
      max: [999, 'Copies must be a whole number from 1 to 999.'],
      validate: {
        validator: Number.isInteger,
        message: 'Copies must be a whole number from 1 to 999.',
      },
    },
    availableCopies: {
      type: Number,
      required: true,
      min: [0, 'Available copies cannot be negative.'],
      max: [999, 'Available copies cannot exceed 999.'],
      validate: [
        {
          validator: Number.isInteger,
          message: 'Available copies must be an integer.',
        },
        {
          validator(value) {
            return value <= this.totalCopies;
          },
          message: 'Available copies cannot exceed total copies.',
        },
      ],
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
    collection: 'books',
  }
);

bookSchema.pre('validate', function normalizeTitle(next) {
  if (typeof this.title === 'string') {
    this.title = this.title.trim().replace(/\s+/g, ' ');
    this.titleNormalized = this.title.toLowerCase();
  }
  if (this.availableCopies === undefined || this.availableCopies === null) {
    this.availableCopies = this.totalCopies;
  }
  next();
});

// Rule 7 & Rule 4: Partial unique indexes support soft deletion cleanly.
bookSchema.index(
  { bookId: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
bookSchema.index(
  { titleNormalized: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);

module.exports = mongoose.model('Book', bookSchema);
