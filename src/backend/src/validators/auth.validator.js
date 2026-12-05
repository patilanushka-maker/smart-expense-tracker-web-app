const { z } = require('zod');
const env = require('../config/env');

const currencyEnum = z.enum(env.supportedCurrencies);

const BCRYPT_MAX_BYTES = 72;

const isWithinBcryptByteLimit = (value) =>
  Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES;

const registerSchema = z
  .object({
    name: z
      .string({ required_error: 'Name is required' })
      .trim()
      .min(2, 'Name must be at least 2 characters long')
      .max(120, 'Name must not exceed 120 characters'),
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address')
      .max(255, 'Email must not exceed 255 characters'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(8, 'Password must be at least 8 characters long')
      .regex(/[A-Za-z]/, 'Password must contain at least one letter')
      .regex(/[0-9]/, 'Password must contain at least one number')
      .refine(
        isWithinBcryptByteLimit,
        'Password must not exceed 72 bytes in UTF-8 encoding'
      ),
    baseCurrency: currencyEnum.optional().default(env.defaultCurrency),
  })
  .strict();

const loginSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address')
      .max(255, 'Email must not exceed 255 characters'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(1, 'Password is required')
      .refine(
        isWithinBcryptByteLimit,
        'Password must not exceed 72 bytes in UTF-8 encoding'
      ),
  })
  .strict();

module.exports = {
  registerSchema,
  loginSchema,
};
