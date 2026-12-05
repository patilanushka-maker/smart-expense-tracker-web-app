const AppError = require('../utils/AppError');
const { sendError } = require('../utils/response');

/**
 * Handles requests to undefined API routes with a consistent 404 JSON payload.
 */
function notFoundHandler(req, res, next) {
  return next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

/**
 * Centralized Express error handler.
 * Never leaks stack traces, database connection strings, or internal SQL details.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.message, err.errors);
  }

  // Handle malformed JSON request bodies from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return sendError(res, 400, 'Malformed JSON request body');
  }

  // Handle CORS rejection cleanly
  if (err && err.message === 'CORS origin not allowed') {
    return sendError(res, 403, 'Origin not allowed by CORS policy');
  }

  // Handle Prisma unique constraint violation safely
  if (err && err.code === 'P2002') {
    return sendError(res, 409, 'A record with this unique value already exists');
  }

  // Handle Prisma foreign-key constraint violation safely
  if (err && err.code === 'P2003') {
    return sendError(
      res,
      409,
      'Operation conflicts with an existing record relationship'
    );
  }

  // Handle Prisma / PostgreSQL CHECK constraint violation safely
  if (
    err &&
    (err.code === 'P2004' ||
      (err.meta && err.meta.code === '23514') ||
      String(err.message || '').includes('violates check constraint'))
  ) {
    return sendError(res, 400, 'Request violates a database validation constraint');
  }

  // Fallback for unexpected internal errors (sanitized)
  return sendError(res, 500, 'Internal server error');
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
