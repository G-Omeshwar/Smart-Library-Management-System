const AuditLog = require('../models/AuditLog');

function toPlainObject(doc) {
  if (!doc) return null;
  if (typeof doc.toObject === 'function') {
    return doc.toObject({ depopulate: true });
  }
  return JSON.parse(JSON.stringify(doc));
}

/**
 * Record an audit log entry. Never audits the auditlogs collection itself.
 */
async function recordAudit(
  { collectionName, recordId, businessId = null, action, oldValue = null, newValue = null },
  session = null
) {
  if (collectionName === 'auditlogs') {
    return null;
  }

  const entry = {
    collectionName,
    recordId: String(recordId),
    businessId: businessId ? String(businessId).toUpperCase() : null,
    action,
    oldValue: toPlainObject(oldValue),
    newValue: toPlainObject(newValue),
    timestamp: new Date(),
  };

  const options = session ? { session } : {};
  const [created] = await AuditLog.create([entry], options);
  return created;
}

async function getAuditLogs({ recordId = null, collectionName = null, limit = 100 } = {}) {
  const query = {};
  if (recordId) {
    const raw = String(recordId).trim();
    query.$or = [{ recordId: raw }, { businessId: raw.toUpperCase() }];
  }
  if (collectionName) {
    query.collectionName = String(collectionName).trim();
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  return AuditLog.find(query).sort({ timestamp: -1, _id: -1 }).limit(safeLimit).lean();
}

module.exports = {
  recordAudit,
  getAuditLogs,
  toPlainObject,
};
