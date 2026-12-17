const mongoose = require('mongoose');

let cachedSupportsTransactions = null;

async function connectDB(uri) {
  const mongoUri = uri || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not configured.');
  }

  cachedSupportsTransactions = null;
  await mongoose.connect(mongoUri);
  return mongoose.connection;
}

async function disconnectDB() {
  cachedSupportsTransactions = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

async function supportsTransactions() {
  if (cachedSupportsTransactions !== null) {
    return cachedSupportsTransactions;
  }
  if (!mongoose.connection || mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }

  try {
    const admin = mongoose.connection.db.admin();
    const info = await admin.command({ hello: 1 }).catch(() => admin.command({ isMaster: 1 }));
    cachedSupportsTransactions = Boolean(info.setName || info.msg === 'isdbgrid');
  } catch {
    cachedSupportsTransactions = false;
  }
  return cachedSupportsTransactions;
}

/**
 * Execute callback inside a MongoDB multi-document transaction when connected to a replica set
 * or mongos; otherwise run with session=null relying on atomic single-document updates.
 */
async function runInTransaction(work) {
  const canTransact = await supportsTransactions();
  if (!canTransact) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

function resetTransactionCache() {
  cachedSupportsTransactions = null;
}

module.exports = {
  connectDB,
  disconnectDB,
  supportsTransactions,
  runInTransaction,
  resetTransactionCache,
};
