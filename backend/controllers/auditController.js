const { sendSuccess } = require('../utils/response');
const { getAuditLogs } = require('../services/auditService');

async function listAuditLogs(req, res, next) {
  try {
    const logs = await getAuditLogs({
      recordId: req.query.recordId || null,
      collectionName: req.query.collectionName || null,
      limit: req.query.limit || 100,
    });
    return sendSuccess(res, logs);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listAuditLogs,
};
