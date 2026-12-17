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
const { calculateFine } = require('../services/fineService');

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

describe('Business Logic, Validation, Soft Delete, Audit & Reports', () => {
  test('Book CRUD, validation, duplicate detection, and soft deletion', async () => {
    const badRes = await request(app)
      .post('/api/v1/books')
      .send({ bookId: 'B101', title: 'Invalid Copies', totalCopies: 0 });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    const createRes = await request(app)
      .post('/api/v1/books')
      .send({ bookId: 'B101', title: 'Java Programming', totalCopies: 2 });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.availableCopies).toBe(2);

    const dupIdRes = await request(app)
      .post('/api/v1/books')
      .send({ bookId: 'B101', title: 'Other Title', totalCopies: 1 });
    expect(dupIdRes.status).toBe(409);
    expect(dupIdRes.body.error.code).toBe('DUPLICATE');

    const dupTitleRes = await request(app)
      .post('/api/v1/books')
      .send({ bookId: 'B102', title: 'java programming', totalCopies: 1 });
    expect(dupTitleRes.status).toBe(409);
    expect(dupTitleRes.body.error.code).toBe('DUPLICATE');

    const updateRes = await request(app)
      .patch('/api/v1/books/B101')
      .send({ title: 'Core Java', totalCopies: 3 });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.book.totalCopies).toBe(3);
    expect(updateRes.body.data.book.availableCopies).toBe(3);

    const delRes = await request(app).delete('/api/v1/books/B101');
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.isDeleted).toBe(true);

    // Excluded from active lists
    const listRes = await request(app).get('/api/v1/books');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(0);

    // Preserved in database for Compass inspection
    const inDb = await Book.findOne({ bookId: 'B101' });
    expect(inDb).not.toBeNull();
    expect(inDb.isDeleted).toBe(true);

    // Partial unique index allows recreating soft-deleted bookId
    const recreateRes = await request(app)
      .post('/api/v1/books')
      .send({ bookId: 'B101', title: 'Core Java 2', totalCopies: 1 });
    expect(recreateRes.status).toBe(201);

    // Audit trail recorded
    const auditRes = await request(app).get('/api/v1/auditlogs?recordId=B101');
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(3);
    expect(auditRes.body.data.every(a => a.collectionName !== 'auditlogs')).toBe(true);
  });

  test('Maximum 2 active books, duplicate active issue, and deletion protection', async () => {
    await request(app).post('/api/v1/books').send({ bookId: 'B1', title: 'Book One', totalCopies: 2 });
    await request(app).post('/api/v1/books').send({ bookId: 'B2', title: 'Book Two', totalCopies: 2 });
    await request(app).post('/api/v1/books').send({ bookId: 'B3', title: 'Book Three', totalCopies: 2 });

    const i1 = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Asha',
      bookId: 'B1',
      issueDate: '2026-12-01',
    });
    expect(i1.status).toBe(201);

    const dupActive = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Asha',
      bookId: 'B1',
      issueDate: '2026-12-01',
    });
    expect(dupActive.status).toBe(409);
    expect(dupActive.body.error.code).toBe('DUPLICATE');

    const i2 = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Asha',
      bookId: 'B2',
      issueDate: '2026-12-01',
    });
    expect(i2.status).toBe(201);

    const thirdBook = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Asha',
      bookId: 'B3',
      issueDate: '2026-12-01',
    });
    expect(thirdBook.status).toBe(409);
    expect(thirdBook.body.error.code).toBe('LIMIT_REACHED');

    const delInUse = await request(app).delete('/api/v1/books/B1');
    expect(delInUse.status).toBe(400);
    expect(delInUse.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('Sunday exclusion, backdated returns, fine payment, and unpaid fine blocking', async () => {
    // Due 2026-12-10 (Thu), End 2026-12-15 (Tue): skips Sun 2026-12-13 => 4 days => 800 paise (₹8)
    expect(calculateFine('2026-12-10', '2026-12-15')).toEqual({
      lateDays: 4,
      finePaise: 800,
      fineRupees: 8,
    });
    // Due 2026-12-12 (Sat), End 2026-12-13 (Sun): 0 chargeable days
    expect(calculateFine('2026-12-12', '2026-12-13')).toEqual({
      lateDays: 0,
      finePaise: 0,
      fineRupees: 0,
    });

    await request(app).post('/api/v1/books').send({ bookId: 'B1', title: 'Algorithms', totalCopies: 1 });
    await request(app).post('/api/v1/books').send({ bookId: 'B2', title: 'OS', totalCopies: 1 });

    const issueRes = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Kiran',
      bookId: 'B1',
      issueDate: '2026-12-01', // due 2026-12-08
    });
    const issueId = issueRes.body.data.issue._id;

    // Invalid backdate before issueDate
    const invalidReturn = await request(app)
      .patch(`/api/v1/issues/${issueId}/return`)
      .send({ returnDate: '2026-11-30' });
    expect(invalidReturn.status).toBe(400);

    // Valid backdated return on 2026-12-12 => 4 days => ₹8
    const validReturn = await request(app)
      .patch(`/api/v1/issues/${issueId}/return`)
      .send({ returnDate: '2026-12-12' });
    expect(validReturn.status).toBe(200);
    expect(validReturn.body.data.issue.finePaise).toBe(800);
    expect(validReturn.body.data.issue.paymentStatus).toBe('PENDING');

    // Unpaid fine blocks next issue
    const blockedRes = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Kiran',
      bookId: 'B2',
      issueDate: '2026-12-13',
    });
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.error.code).toBe('FINE_PENDING');

    // Pay fine then issue succeeds
    const payRes = await request(app)
      .patch(`/api/v1/issues/${issueId}/pay-fine`)
      .send({ paidDate: '2026-12-14' });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.paymentStatus).toBe('PAID');

    const okIssue = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'Kiran',
      bookId: 'B2',
      issueDate: '2026-12-14',
    });
    expect(okIssue.status).toBe(201);
  });

  test('Reservation queue skips ineligible students (limit reached or unpaid fine) in FIFO order', async () => {
    await request(app).post('/api/v1/books').send({ bookId: 'B1', title: 'Networks', totalCopies: 1 });
    await request(app).post('/api/v1/books').send({ bookId: 'B2', title: 'DBMS', totalCopies: 2 });
    await request(app).post('/api/v1/books').send({ bookId: 'B3', title: 'Compilers', totalCopies: 2 });

    // S1 holds B1 (0 available)
    const s1b1 = await request(app).post('/api/v1/issues').send({
      studentId: 'S1',
      studentName: 'One',
      bookId: 'B1',
      issueDate: '2026-12-01',
    });

    // S2 holds 2 books already
    await request(app).post('/api/v1/issues').send({
      studentId: 'S2',
      studentName: 'Two',
      bookId: 'B2',
      issueDate: '2026-12-01',
    });
    await request(app).post('/api/v1/issues').send({
      studentId: 'S2',
      studentName: 'Two',
      bookId: 'B3',
      issueDate: '2026-12-01',
    });

    // S3 has an unpaid fine
    const s3b2 = await request(app).post('/api/v1/issues').send({
      studentId: 'S3',
      studentName: 'Three',
      bookId: 'B2',
      issueDate: '2026-12-01', // due 2026-12-08
    });
    await request(app)
      .patch(`/api/v1/issues/${s3b2.body.data.issue._id}/return`)
      .send({ returnDate: '2026-12-10' }); // ₹4 unpaid fine

    // Queue order: S2 (limit reached), S3 (unpaid fine), S4 (eligible)
    await request(app).post('/api/v1/reservations').send({
      studentId: 'S2',
      studentName: 'Two',
      bookId: 'B1',
      reservedDate: '2026-12-02',
    });
    await request(app).post('/api/v1/reservations').send({
      studentId: 'S3',
      studentName: 'Three',
      bookId: 'B1',
      reservedDate: '2026-12-03',
    });
    await request(app).post('/api/v1/reservations').send({
      studentId: 'S4',
      studentName: 'Four',
      bookId: 'B1',
      reservedDate: '2026-12-04',
    });

    const ret = await request(app)
      .patch(`/api/v1/issues/${s1b1.body.data.issue._id}/return`)
      .send({ returnDate: '2026-12-06' });
    expect(ret.status).toBe(200);
    expect(ret.body.data.autoAllocated).toHaveLength(1);
    expect(ret.body.data.autoAllocated[0].studentId).toBe('S4');
    expect(ret.body.data.autoAllocated[0].issueDate).toBe('2026-12-06');
    expect(ret.body.data.autoAllocated[0].dueDate).toBe('2026-12-13');
    expect(ret.body.data.autoAllocated[0].autoIssued).toBe(true);
  });
});
