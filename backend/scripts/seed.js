require('dotenv').config();
const { connectDB, disconnectDB } = require('../config/db');
const Book = require('../models/Book');
const Student = require('../models/Student');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AuditLog = require('../models/AuditLog');
const IdempotencyKey = require('../models/IdempotencyKey');
const { recordAudit } = require('../services/auditService');
const issueService = require('../services/issueService');

const INITIAL_BOOKS = [
  { bookId: 'B101', title: 'Java Programming', totalCopies: 2 },
  { bookId: 'B102', title: 'Data Structures', totalCopies: 1 },
  { bookId: 'B103', title: 'Web Development', totalCopies: 2 },
];

async function clearAllCollections() {
  await Promise.all([
    Book.deleteMany({}),
    Student.deleteMany({}),
    Issue.deleteMany({}),
    Reservation.deleteMany({}),
    AuditLog.deleteMany({}),
    IdempotencyKey.deleteMany({}),
  ]);
}

async function ensureAllIndexes() {
  await Promise.all([
    Book.syncIndexes(),
    Student.syncIndexes(),
    Issue.syncIndexes(),
    Reservation.syncIndexes(),
    AuditLog.syncIndexes(),
    IdempotencyKey.syncIndexes(),
  ]);
}

async function seedInitialBooks() {
  const created = [];
  for (const item of INITIAL_BOOKS) {
    const book = await Book.create({
      bookId: item.bookId,
      title: item.title,
      titleNormalized: item.title.toLowerCase(),
      totalCopies: item.totalCopies,
      availableCopies: item.totalCopies,
    });
    await recordAudit({
      collectionName: 'books',
      recordId: book._id,
      businessId: book.bookId,
      action: 'CREATE',
      oldValue: null,
      newValue: book,
    });
    created.push(book);
  }
  return created;
}

async function runDemoScenario() {
  const r1 = await issueService.issueBook({
    studentId: '101',
    studentName: 'Rahul',
    bookId: 'B102',
    issueDate: '2026-12-01',
  });
  await issueService.issueBook({
    studentId: '102',
    studentName: 'Priya',
    bookId: 'B101',
    issueDate: '2026-12-02',
  });
  await issueService.issueBook({
    studentId: '103',
    studentName: 'Arjun',
    bookId: 'B101',
    issueDate: '2026-12-03',
  });
  await issueService.createReservation({
    studentId: '104',
    studentName: 'Sneha',
    bookId: 'B101',
    reservedDate: '2026-12-04',
  });
  const priyaLoan = await Issue.findOne({ studentId: '102', bookId: 'B101', status: 'ISSUED' });
  await issueService.returnBook({ issueId: priyaLoan._id, returnDate: '2026-12-08' });
  await issueService.returnBook({ issueId: r1.issue._id, returnDate: '2026-12-12' });
  await issueService.payFine({ issueId: r1.issue._id, action: 'pay', paidDate: '2026-12-14' });
  await issueService.issueBook({
    studentId: '101',
    studentName: 'Rahul',
    bookId: 'B103',
    issueDate: '2026-12-14',
  });
}

async function main() {
  const withDemo = process.argv.includes('--demo');
  await connectDB(process.env.MONGODB_URI);
  await clearAllCollections();
  await ensureAllIndexes();
  const books = await seedInitialBooks();
  console.log(`Seeded ${books.length} initial books: ${books.map(b => `${b.bookId} (${b.totalCopies})`).join(', ')}`);

  if (withDemo) {
    await runDemoScenario();
    console.log('Executed Phase 2 demonstration scenario through 14-Dec-2026.');
  }
  await disconnectDB();
}

if (require.main === module) {
  main().catch(err => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

module.exports = {
  INITIAL_BOOKS,
  clearAllCollections,
  ensureAllIndexes,
  seedInitialBooks,
  runDemoScenario,
};
