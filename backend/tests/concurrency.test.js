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

describe('Rule 1: Concurrency Protection', () => {
  test('10 simultaneous requests for the last copy: exactly 1 succeeds and 9 conflict', async () => {
    await request(app).post('/api/v1/books').send({
      bookId: 'B900',
      title: 'Distributed Systems',
      totalCopies: 1,
    });

    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    const requests = names.map((letter, idx) =>
      request(app)
        .post('/api/v1/issues')
        .send({
          studentId: `S${100 + idx}`,
          studentName: `Student ${letter}`,
          bookId: 'B900',
          issueDate: '2026-12-01',
        })
    );

    const responses = await Promise.all(requests);
    const successes = responses.filter(r => r.status === 201);
    const conflicts = responses.filter(r => r.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const book = await Book.findOne({ bookId: 'B900', isDeleted: false });
    expect(book.availableCopies).toBe(0);

    const activeIssues = await Issue.find({ bookId: 'B900', status: 'ISSUED', isDeleted: false });
    expect(activeIssues).toHaveLength(1);
  });

  test('Concurrent return and direct issue respects FIFO reservation allocation without double-issue', async () => {
    await request(app).post('/api/v1/books').send({
      bookId: 'B901',
      title: 'Operating Systems',
      totalCopies: 1,
    });

    const initialIssue = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Holder',
      bookId: 'B901',
      issueDate: '2026-12-01',
    });

    await request(app).post('/api/v1/reservations').send({
      studentId: 'S2',
      studentName: 'Waiter',
      bookId: 'B901',
      reservedDate: '2026-12-02',
    });

    const issueId = initialIssue.body.data.issue._id;
    const racers = ['A', 'B', 'C', 'D', 'E'];

    // Simultaneously return the book and attempt 5 direct issues by other students
    const [retRes, ...directRes] = await Promise.all([
      request(app).patch(`/api/v1/issues/${issueId}/return`).send({ returnDate: '2026-12-05' }),
      ...racers.map((letter, idx) =>
        request(app)
          .post('/api/v1/issues')
          .send({
            studentId: `X${idx}`,
            studentName: `Racer ${letter}`,
            bookId: 'B901',
            issueDate: '2026-12-05',
          })
      ),
    ]);

    expect(retRes.status).toBe(200);
    expect(retRes.body.data.autoAllocated).toHaveLength(1);
    expect(retRes.body.data.autoAllocated[0].studentId).toBe('S2');
    expect(directRes.every(r => r.status === 409)).toBe(true);

    const activeIssues = await Issue.find({ bookId: 'B901', status: 'ISSUED', isDeleted: false });
    expect(activeIssues).toHaveLength(1);
    expect(activeIssues[0].studentId).toBe('S2');
  });

  test('Simultaneous requests by the same student never exceed max 2 active books', async () => {
    await Promise.all([
      request(app).post('/api/v1/books').send({ bookId: 'C1', title: 'Book C1', totalCopies: 2 }),
      request(app).post('/api/v1/books').send({ bookId: 'C2', title: 'Book C2', totalCopies: 2 }),
      request(app).post('/api/v1/books').send({ bookId: 'C3', title: 'Book C3', totalCopies: 2 }),
      request(app).post('/api/v1/books').send({ bookId: 'C4', title: 'Book C4', totalCopies: 2 }),
    ]);

    // First issue succeeds cleanly (1 active)
    const first = await request(app).post('/api/v1/issues').send({
      studentId: 'S500',
      studentName: 'Concurrent Reader',
      bookId: 'C1',
      issueDate: '2026-12-01',
    });
    expect(first.status).toBe(201);

    // Three simultaneous requests for different books: at most 1 may succeed
    const parallel = await Promise.all(
      ['C2', 'C3', 'C4'].map(bookId =>
        request(app).post('/api/v1/issues').send({
          studentId: 'S500',
          studentName: 'Concurrent Reader',
          bookId,
          issueDate: '2026-12-01',
        })
      )
    );

    const successes = parallel.filter(r => r.status === 201);
    const conflicts = parallel.filter(r => r.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(2);

    const activeCount = await Issue.countDocuments({
      studentId: 'S500',
      status: 'ISSUED',
      isDeleted: false,
    });
    expect(activeCount).toBe(2);
  });
});
