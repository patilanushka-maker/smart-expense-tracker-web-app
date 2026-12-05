/**
 * Sends a consistent JSON success response matching docs/API_DOCUMENTATION.md.
 * @param {import('express').Response} res
 * @param {number} statusCode
 * @param {string} message
 * @param {unknown} [data]
 */
function sendSuccess(res, statusCode, message, data = null) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

/**
 * Sends a consistent JSON error response matching docs/API_DOCUMENTATION.md.
 * @param {import('express').Response} res
 * @param {number} statusCode
 * @param {string} message
 * @param {Array<{ field: string, message: string }> | null} [errors]
 */
function sendError(res, statusCode, message, errors = null) {
  const payload = {
    success: false,
    message,
  };

  if (Array.isArray(errors) && errors.length > 0) {
    payload.errors = errors;
  }

  return res.status(statusCode).json(payload);
}

module.exports = {
  sendSuccess,
  sendError,
};
