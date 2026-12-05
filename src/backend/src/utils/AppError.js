/**
 * Custom operational error class with HTTP status code and optional
 * field-level validation error details.
 */
class AppError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} message
   * @param {Array<{ field: string, message: string }> | null} [errors]
   */
  constructor(statusCode, message, errors = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
