const { checkDatabaseConnection } = require('../config/db');
const { sendSuccess, sendError } = require('../utils/response');

/**
 * GET /api/health
 * Verifies Express server responsiveness and live PostgreSQL connectivity
 * without exposing any connection URLs or credentials.
 */
async function getHealth(req, res) {
  try {
    await checkDatabaseConnection();
    return sendSuccess(res, 200, 'Server is healthy', {
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    return sendError(res, 503, 'Database connection unavailable');
  }
}

module.exports = {
  getHealth,
};
