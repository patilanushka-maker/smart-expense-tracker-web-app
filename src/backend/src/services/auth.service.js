const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');
const {
  SAFE_USER_SELECT,
  toSafeUser,
  hashPassword,
  verifyPassword,
  signAuthToken,
} = require('../utils/auth');

/**
 * Registers a new user account with a bcrypt-hashed password and returns
 * a safe user object alongside a signed JWT.
 */
async function registerUser({ name, email, password, baseCurrency }) {
  const prisma = getPrismaClient();
  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });

  if (existingUser) {
    throw new AppError(409, 'An account with this email already exists');
  }

  const passwordHash = await hashPassword(password);

  try {
    const createdUser = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        baseCurrency,
      },
      select: SAFE_USER_SELECT,
    });

    const token = signAuthToken(createdUser.id);
    return { user: toSafeUser(createdUser), token };
  } catch (err) {
    if (err && err.code === 'P2002') {
      throw new AppError(409, 'An account with this email already exists');
    }
    throw err;
  }
}

/**
 * Authenticates an existing user using bcrypt and returns a safe user
 * object alongside a signed JWT. Uses generic error messaging to prevent
 * email enumeration.
 */
async function loginUser({ email, password }) {
  const prisma = getPrismaClient();
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user) {
    throw new AppError(401, 'Invalid email or password');
  }

  const isPasswordValid = await verifyPassword(password, user.passwordHash);
  if (!isPasswordValid) {
    throw new AppError(401, 'Invalid email or password');
  }

  const token = signAuthToken(user.id);
  return { user: toSafeUser(user), token };
}

/**
 * Fetches the authenticated user's own profile strictly scoped by userId.
 * @param {string} userId
 */
async function getCurrentUser(userId) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: SAFE_USER_SELECT,
  });

  if (!user) {
    throw new AppError(404, 'User not found');
  }

  return toSafeUser(user);
}

module.exports = {
  registerUser,
  loginUser,
  getCurrentUser,
};
