const AppError = require('../utils/AppError');
const { sendError } = require('../utils/response');

function notFoundHandler(req, res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found.`));
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message);
  }

  if (err && err.name === 'ValidationError') {
    const messages = Object.values(err.errors || {}).map(e => e.message);
    return sendError(res, 400, 'VALIDATION_ERROR', messages.join(' ') || 'Validation failed.');
  }

  if (err && err.name === 'CastError') {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid identifier format.');
  }

  if (err && err.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    const fieldLabel = fields.length ? fields.join(', ') : 'record';
    return sendError(res, 409, 'DUPLICATE', `Duplicate ${fieldLabel} already exists.`);
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('Unhandled server error:', err);
  }

  return sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error.');
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
