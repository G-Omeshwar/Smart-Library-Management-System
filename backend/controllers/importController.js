const { sendSuccess } = require('../utils/response');
const { importLocalStorageData } = require('../services/migrationService');

async function importData(req, res, next) {
  try {
    const summary = await importLocalStorageData(req.body);
    return sendSuccess(res, summary);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  importData,
};
