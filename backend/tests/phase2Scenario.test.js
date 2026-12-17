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

describe('Mandatory Phase 2 End-to-End Scenario (01-Dec-2026 to 15-Dec-2026)', () => {
  test('Executes all 10 operations and matches exact dashboard, availability, active issues, and reports', async () => {
    // Seed initial books
    await request(app).post('/api/v1/books').send({ bookId: 'B101', title: 'Java Programming', totalCopies: 2 });
    await request(app).post('/api/v1/books').send({ bookId: 'B102', title: 'Data Structures', totalCopies: 1 });
    await request(app).post('/api/v1/books').send({ bookId: 'B103', title: 'Web Development', totalCopies: 2 });

    // 1. 01-Dec-2026: Rahul (101) borrows B102
    const step1 = await request(app).post('/api/v1/issues').send({
      studentId: '101',
      studentName: 'Rahul',
      bookId: 'B102',
      issueDate: '2026-12-01',
    });
    expect(step1.status).toBe(201);
    const rahulB102Id = step1.body.data.issue._id;

    // 2. 02-Dec-2026: Priya (102) requests B102 and is refused
    const step2 = await request(app).post('/api/v1/issues').send({
      studentId: '102',
      studentName: 'Priya',
      bookId: 'B102',
      issueDate: '2026-12-02',
    });
    expect(step2.status).toBe(409);
    expect(step2.body.error.code).toBe('NO_COPY');

    // 3. 02-Dec-2026: Priya borrows B101
    const step3 = await request(app).post('/api/v1/issues').send({
      studentId: '102',
      studentName: 'Priya',
      bookId: 'B101',
      issueDate: '2026-12-02',
    });
    expect(step3.status).toBe(201);
    const priyaB101Id = step3.body.data.issue._id;

    // 4. 03-Dec-2026: Arjun (103) borrows B101
    const step4 = await request(app).post('/api/v1/issues').send({
      studentId: '103',
      studentName: 'Arjun',
      bookId: 'B101',
      issueDate: '2026-12-03',
    });
    expect(step4.status).toBe(201);

    // 5. 04-Dec-2026: Sneha (104) reserves B101
    const step5 = await request(app).post('/api/v1/reservations').send({
      studentId: '104',
      studentName: 'Sneha',
      bookId: 'B101',
      reservedDate: '2026-12-04',
    });
    expect(step5.status).toBe(201);

    // 6. 08-Dec-2026: Priya returns B101, which is automatically issued to Sneha
    const step6 = await request(app)
      .patch(`/api/v1/issues/${priyaB101Id}/return`)
      .send({ returnDate: '2026-12-08' });
    expect(step6.status).toBe(200);
    expect(step6.body.data.issue.finePaise).toBe(0);
    expect(step6.body.data.autoAllocated).toHaveLength(1);
    expect(step6.body.data.autoAllocated[0]).toMatchObject({
      studentId: '104',
      studentName: 'Sneha',
      bookId: 'B101',
      issueDate: '2026-12-08',
      dueDate: '2026-12-15',
      autoIssued: true,
    });

    // 7. 12-Dec-2026: Rahul returns B102 with an ₹8 fine
    const step7 = await request(app)
      .patch(`/api/v1/issues/${rahulB102Id}/return`)
      .send({ returnDate: '2026-12-12' });
    expect(step7.status).toBe(200);
    expect(step7.body.data.issue.lateDays).toBe(4);
    expect(step7.body.data.issue.finePaise).toBe(800);
    expect(step7.body.data.issue.paymentStatus).toBe('PENDING');

    // 8. 13-Dec-2026: Rahul requests B103 and is refused because of his unpaid fine
    const step8 = await request(app).post('/api/v1/issues').send({
      studentId: '101',
      studentName: 'Rahul',
      bookId: 'B103',
      issueDate: '2026-12-13',
    });
    expect(step8.status).toBe(409);
    expect(step8.body.error.code).toBe('FINE_PENDING');
    expect(step8.body.error.message).toBe('Pay ₹8 first');

    // 9. 14-Dec-2026: Rahul pays ₹8 and successfully borrows B103
    const payRes = await request(app)
      .patch(`/api/v1/issues/${rahulB102Id}/pay-fine`)
      .send({ action: 'pay', paidDate: '2026-12-14' });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.paymentStatus).toBe('PAID');

    const step9 = await request(app).post('/api/v1/issues').send({
      studentId: '101',
      studentName: 'Rahul',
      bookId: 'B103',
      issueDate: '2026-12-14',
    });
    expect(step9.status).toBe(201);
    expect(step9.body.data.issue.dueDate).toBe('2026-12-21');

    // 10. Demonstration date 15-Dec-2026 verification
    const demoDate = '2026-12-15';
    const reportRes = await request(app).get(`/api/v1/reports/library?date=${demoDate}`);
    expect(reportRes.status).toBe(200);
    const report = reportRes.body.data;

    expect(report.totalBookTitles).toBe(3);
    expect(report.currentlyIssued).toBe(3);
    expect(report.overdueCount).toBe(1);
    expect(report.fineCollectedPaise).toBe(800);
    expect(report.pendingFinePaise).toBe(800);

    expect(report.bookIssueCounts).toEqual([
      { bookId: 'B101', title: 'Java Programming', totalCopies: 2, availableCopies: 0, issueCount: 3 },
      { bookId: 'B102', title: 'Data Structures', totalCopies: 1, availableCopies: 1, issueCount: 1 },
      { bookId: 'B103', title: 'Web Development', totalCopies: 2, availableCopies: 1, issueCount: 1 },
    ]);

    expect(report.pendingFineByStudent).toEqual([
      {
        studentId: '103',
        studentName: 'Arjun',
        returnedPendingPaise: 0,
        activeOverduePaise: 800,
        totalPendingPaise: 800,
        totalPendingRupees: 8,
      },
    ]);

    // Verify Active Issues as of 15-Dec-2026
    const activeRes = await request(app).get(`/api/v1/issues?status=ISSUED&date=${demoDate}`);
    expect(activeRes.status).toBe(200);
    const active = activeRes.body.data;
    expect(active).toHaveLength(3);

    const arjun = active.find(i => i.studentId === '103');
    const sneha = active.find(i => i.studentId === '104');
    const rahul = active.find(i => i.studentId === '101');

    expect(arjun).toMatchObject({
      bookId: 'B101',
      dueDate: '2026-12-10',
      currentLateDays: 4,
      currentFinePaise: 800,
      autoIssued: false,
    });
    expect(sneha).toMatchObject({
      bookId: 'B101',
      dueDate: '2026-12-15',
      currentLateDays: 0,
      currentFinePaise: 0,
      autoIssued: true,
    });
    expect(rahul).toMatchObject({
      bookId: 'B103',
      dueDate: '2026-12-21',
      currentLateDays: 0,
      currentFinePaise: 0,
      autoIssued: false,
    });

    // Verify /issues/overdue endpoint
    const overdueRes = await request(app).get(`/api/v1/issues/overdue?date=${demoDate}`);
    expect(overdueRes.status).toBe(200);
    expect(overdueRes.body.data).toHaveLength(1);
    expect(overdueRes.body.data[0].studentId).toBe('103');
    expect(overdueRes.body.data[0].lateDays).toBe(4);
    expect(overdueRes.body.data[0].finePaise).toBe(800);
  });
});
