const env = require('../config/env');
const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');
const { verifyAuthToken, SAFE_USER_SELECT } = require('../utils/auth');

/**
 * Reusable authentication middleware.
 * Reads and verifies the JWT exclusively from the HttpOnly cookie and
 * attaches the authenticated safe user record to req.user.
 */
async function requireAuth(req, res, next) {
  try {
    const token = req.cookies && req.cookies[env.authCookieName];
    if (!token || typeof token !== 'string') {
      return next(new AppError(401, 'Authentication required'));
    }

    let payload;
    try {
      payload = verifyAuthToken(token);
    } catch {
      return next(new AppError(401, 'Invalid or expired authentication token'));
    }

    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return next(new AppError(401, 'Invalid authentication token payload'));
    }

    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: SAFE_USER_SELECT,
    });

    if (!user) {
      return next(new AppError(401, 'Authentication session is no longer valid'));
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireAuth,
};
