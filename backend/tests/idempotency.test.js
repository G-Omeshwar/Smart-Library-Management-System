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

describe('Rule 2: Idempotency', () => {
  test('Repeated POST with same Idempotency-Key returns original response without duplicating', async () => {
    await request(app).post('/api/v1/books').send({
      bookId: 'B500',
      title: 'Clean Code',
      totalCopies: 3,
    });

    const payload = {
      studentId: '101',
      studentName: 'Rahul',
      bookId: 'B500',
      issueDate: '2026-12-01',
    };

    const first = await request(app)
      .post('/api/v1/issues')
      .set('Idempotency-Key', 'issue-key-001')
      .send(payload);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/v1/issues')
      .set('Idempotency-Key', 'issue-key-001')
      .send(payload);
    expect(second.status).toBe(201);
    expect(second.body.data.issue._id).toBe(first.body.data.issue._id);

    const book = await Book.findOne({ bookId: 'B500', isDeleted: false });
    expect(book.availableCopies).toBe(2);

    const issues = await Issue.find({ bookId: 'B500', isDeleted: false });
    expect(issues).toHaveLength(1);

    const keyDoc = await IdempotencyKey.findOne({ key: 'issue-key-001' });
    expect(keyDoc).not.toBeNull();
    expect(keyDoc.status).toBe('COMPLETED');
  });

  test('Concurrent identical POST requests with same Idempotency-Key execute only once', async () => {
    await request(app).post('/api/v1/books').send({
      bookId: 'B501',
      title: 'Refactoring',
      totalCopies: 5,
    });

    const payload = {
      studentId: '102',
      studentName: 'Priya',
      bookId: 'B501',
      issueDate: '2026-12-02',
    };

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/v1/issues')
          .set('Idempotency-Key', 'concurrent-key-99')
          .send(payload)
      )
    );

    expect(results.every(r => r.status === 201)).toBe(true);
    const issueIds = new Set(results.map(r => r.body.data.issue._id));
    expect(issueIds.size).toBe(1);

    const book = await Book.findOne({ bookId: 'B501', isDeleted: false });
    expect(book.availableCopies).toBe(4);
  });

  test('Reusing Idempotency-Key for a different payload returns 409 DUPLICATE', async () => {
    const res1 = await request(app)
      .post('/api/v1/books')
      .set('Idempotency-Key', 'book-key-1')
      .send({ bookId: 'B1', title: 'Book One', totalCopies: 1 });
    expect(res1.status).toBe(201);

    const res2 = await request(app)
      .post('/api/v1/books')
      .set('Idempotency-Key', 'book-key-1')
      .send({ bookId: 'B2', title: 'Book Two', totalCopies: 1 });
    expect(res2.status).toBe(409);
    expect(res2.body.error.code).toBe('DUPLICATE');
  });
});
