const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const app = require('../app');
const { connectDB, disconnectDB } = require('../config/db');
const Book = require('../models/Book');
const Student = require('../models/Student');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AuditLog = require('../models/AuditLog');
const IdempotencyKey = require('../models/IdempotencyKey');

let replSet;

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await connectDB(process.env.TEST_MONGODB_URI);
  } else {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDB(replSet.getUri());
  }
});

afterAll(async () => {
  await disconnectDB();
  if (replSet) {
    await replSet.stop();
  }
});

beforeEach(async () => {
  await Promise.all([
    Book.deleteMany({}),
    Student.deleteMany({}),
    Issue.deleteMany({}),
    Reservation.deleteMany({}),
    AuditLog.deleteMany({}),
    IdempotencyKey.deleteMany({}),
  ]);
  await Promise.all([
    Book.syncIndexes(),
    Student.syncIndexes(),
    Issue.syncIndexes(),
    Reservation.syncIndexes(),
    AuditLog.syncIndexes(),
    IdempotencyKey.syncIndexes(),
  ]);
});

describe('Rule 6: LocalStorage Migration (POST /api/v1/import)', () => {
  const legacyPayload = {
    books: [
      { id: 'B101', title: 'Java Programming', copies: 2 },
      { id: 'B102', title: 'Data Structures', copies: 1 },
    ],
    students: {
      101: 'Rahul',
      102: 'Priya',
      103: 'Arjun',
    },
    loans: [
      {
        id: 1,
        studentId: '101',
        bookId: 'B102',
        bookTitle: 'Data Structures',
        issueDate: '2026-12-01',
        dueDate: '2026-12-08',
        returnDate: '2026-12-12',
        payment: 'Paid',
        auto: false,
      },
      {
        id: 2,
        studentId: '102',
        bookId: 'B101',
        bookTitle: 'Java Programming',
        issueDate: '2026-12-02',
        dueDate: '2026-12-09',
        returnDate: null,
        payment: null,
        auto: false,
      },
    ],
    queue: [
      {
        id: 3,
        studentId: '103',
        bookId: 'B102',
        date: '2026-12-04',
      },
    ],
  };

  test('Imports Phase 1 data cleanly and is idempotent on repeated imports', async () => {
    const first = await request(app).post('/api/v1/import').send(legacyPayload);
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      booksCreated: 2,
      studentsCreated: 3,
      issuesCreated: 2,
      reservationsCreated: 1,
    });

    const b101 = await Book.findOne({ bookId: 'B101', isDeleted: false });
    const b102 = await Book.findOne({ bookId: 'B102', isDeleted: false });
    expect(b101.availableCopies).toBe(1);
    expect(b102.availableCopies).toBe(1);

    const rahulLoan = await Issue.findOne({ studentId: '101', bookId: 'B102', isDeleted: false });
    expect(rahulLoan.finePaise).toBe(800);
    expect(rahulLoan.paymentStatus).toBe('PAID');

    // Second import of identical payload must not create duplicates
    const second = await request(app).post('/api/v1/import').send(legacyPayload);
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({
      booksCreated: 0,
      booksExisting: 2,
      studentsCreated: 0,
      studentsExisting: 3,
      issuesCreated: 0,
      issuesExisting: 2,
      reservationsCreated: 0,
      reservationsExisting: 1,
    });

    expect(await Book.countDocuments({ isDeleted: false })).toBe(2);
    expect(await Issue.countDocuments({ isDeleted: false })).toBe(2);
    expect(await Reservation.countDocuments({ isDeleted: false })).toBe(1);
  });
});
