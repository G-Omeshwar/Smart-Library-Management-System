require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../config/db');
const Book = require('../models/Book');
const Student = require('../models/Student');
const Issue = require('../models/Issue');
const Reservation = require('../models/Reservation');
const AuditLog = require('../models/AuditLog');
const IdempotencyKey = require('../models/IdempotencyKey');

function extractWinningStage(plan) {
  if (!plan) return 'UNKNOWN';
  if (plan.inputStage) return `${plan.stage} -> ${extractWinningStage(plan.inputStage)}`;
  if (plan.inputStages) return `${plan.stage} (${plan.inputStages.map(extractWinningStage).join(', ')})`;
  return plan.indexName ? `${plan.stage} [${plan.indexName}]` : plan.stage;
}

async function analyzeQueryExplain(db) {
  const collName = 'issues_index_benchmark';
  const coll = db.collection(collName);
  await coll.drop().catch(() => {});

  const sampleDocs = [];
  for (let i = 0; i < 2000; i += 1) {
    const isIssued = i % 10 === 0;
    const day = String((i % 28) + 1).padStart(2, '0');
    sampleDocs.push({
      bookId: `B${(i % 20) + 100}`,
      studentId: `S${(i % 100) + 100}`,
      status: isIssued ? 'ISSUED' : 'RETURNED',
      dueDate: `2026-12-${day}`,
      isDeleted: false,
    });
  }
  await coll.insertMany(sampleDocs);

  const query = { status: 'ISSUED', dueDate: { $lt: '2026-12-15' } };

  const before = await coll.find(query).explain('executionStats');
  console.log('\n--- BEFORE INDEX { status: 1, dueDate: 1 } ---');
  console.log('Plan Stage:', extractWinningStage(before.queryPlanner.winningPlan));
  console.log('nReturned:', before.executionStats.nReturned);
  console.log('totalDocsExamined:', before.executionStats.totalDocsExamined);
  console.log('totalKeysExamined:', before.executionStats.totalKeysExamined);
  console.log('executionTimeMillis:', before.executionStats.executionTimeMillis);

  await coll.createIndex({ status: 1, dueDate: 1 });

  const after = await coll.find(query).explain('executionStats');
  console.log('\n--- AFTER INDEX { status: 1, dueDate: 1 } ---');
  console.log('Plan Stage:', extractWinningStage(after.queryPlanner.winningPlan));
  console.log('nReturned:', after.executionStats.nReturned);
  console.log('totalDocsExamined:', after.executionStats.totalDocsExamined);
  console.log('totalKeysExamined:', after.executionStats.totalKeysExamined);
  console.log('executionTimeMillis:', after.executionStats.executionTimeMillis);

  await coll.drop().catch(() => {});
}

async function main() {
  let memoryServer = null;
  try {
    if (process.argv.includes('--memory') || !process.env.MONGODB_URI) {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      await connectDB(memoryServer.getUri());
      console.log('Connected to isolated MongoMemoryServer for index analysis.');
    } else {
      try {
        await connectDB(process.env.MONGODB_URI);
        console.log('Connected to MONGODB_URI for index analysis.');
      } catch (err) {
        const { MongoMemoryServer } = require('mongodb-memory-server');
        memoryServer = await MongoMemoryServer.create();
        await connectDB(memoryServer.getUri());
        console.log(`Could not reach MONGODB_URI (${err.message}); using isolated MongoMemoryServer.`);
      }
    }

    await Promise.all([
      Book.syncIndexes(),
      Student.syncIndexes(),
      Issue.syncIndexes(),
      Reservation.syncIndexes(),
      AuditLog.syncIndexes(),
      IdempotencyKey.syncIndexes(),
    ]);

    const models = [Book, Student, Issue, Reservation, AuditLog, IdempotencyKey];
    console.log('\n=== Active Collection Indexes ===');
    for (const Model of models) {
      const indexes = await Model.collection.indexes();
      console.log(`${Model.collection.name}:`, indexes.map(idx => ({ name: idx.name, key: idx.key, unique: !!idx.unique, partialFilterExpression: idx.partialFilterExpression })));
    }

    await analyzeQueryExplain(mongoose.connection.db);
  } finally {
    await disconnectDB();
    if (memoryServer) {
      await memoryServer.stop();
    }
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Index analysis failed:', err);
    process.exit(1);
  });
}

module.exports = { analyzeQueryExplain };
