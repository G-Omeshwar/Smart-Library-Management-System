const mongoose = require('mongoose');

const studentSchema = new mongoose.Schema(
  {
    studentId: {
      type: String,
      required: [true, 'Student ID is required.'],
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9-]{1,15}$/, 'Student ID: use 1–15 letters, numbers or hyphens.'],
    },
    name: {
      type: String,
      required: [true, 'Enter a valid student name.'],
      trim: true,
      maxlength: [60, 'Student name cannot exceed 60 characters.'],
      validate: {
        validator: v => /^\p{L}[\p{L}\p{M} .'-]{0,59}$/u.test(v),
        message: 'Enter a valid student name.',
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
    collection: 'students',
  }
);

studentSchema.pre('validate', function cleanStudentName(next) {
  if (typeof this.name === 'string') {
    this.name = this.name.trim().replace(/\s+/g, ' ');
  }
  next();
});

studentSchema.index(
  { studentId: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);

module.exports = mongoose.model('Student', studentSchema);
