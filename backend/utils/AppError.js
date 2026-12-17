class AppError extends Error {
  /**
   * Custom operational error with HTTP status code and standardized API error code.
   */
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }

  static validation(message, details = null) {
    return new AppError(400, 'VALIDATION_ERROR', message, details);
  }

  static notFound(message = 'Resource not found.') {
    return new AppError(404, 'NOT_FOUND', message);
  }

  static duplicate(message = 'Duplicate record.') {
    return new AppError(409, 'DUPLICATE', message);
  }

  static noCopy(message = 'No book copies available.') {
    return new AppError(409, 'NO_COPY', message);
  }

  static limitReached(message = 'Maximum active borrowing limit reached.') {
    return new AppError(409, 'LIMIT_REACHED', message);
  }

  static finePending(message = 'Pending fine must be paid first.', details = null) {
    return new AppError(409, 'FINE_PENDING', message, details);
  }
}

module.exports = AppError;
