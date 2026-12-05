const { z } = require('zod');
const env = require('../config/env');

const TRANSACTION_TYPES = ['INCOME', 'EXPENSE'];
const TRANSACTION_KINDS = ['STANDARD', 'REFUND', 'ADJUSTMENT'];
const SORT_ORDERS = ['asc', 'desc'];

// DECIMAL(14,2): up to 12 integer digits and up to 2 fractional digits
const DECIMAL_MONEY_REGEX = /^-?\d{1,12}(\.\d{1,2})?$/;

// DECIMAL(18,8): strictly positive numeric string with up to 10 integer digits and 8 decimals
const DECIMAL_RATE_REGEX = /^\d{1,10}(\.\d{1,8})?$/;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a YYYY-MM-DD string is a real Gregorian calendar date
 * (rejecting invalid dates like 2026-02-30 that JS Date would roll over).
 * @param {string} value
 * @returns {boolean}
 */
function isValidCalendarDate(value) {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map((n) => Number.parseInt(n, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const currencySchema = z.enum(env.supportedCurrencies, {
  errorMap: () => ({
    message: `Currency must be one of: ${env.supportedCurrencies.join(', ')}`,
  }),
});

const moneyStringSchema = z
  .string({
    required_error: 'Amount must be provided as a decimal string',
    invalid_type_error: 'Amount must be provided as a decimal string (e.g. "450.50")',
  })
  .trim()
  .regex(
    DECIMAL_MONEY_REGEX,
    'Amount must be a valid decimal string with up to 12 integer digits and 2 decimal places'
  );

const exchangeRateStringSchema = z
  .string({
    invalid_type_error:
      'exchangeRate must be provided as a positive decimal string (e.g. "84.25000000")',
  })
  .trim()
  .regex(
    DECIMAL_RATE_REGEX,
    'exchangeRate must be a valid positive decimal string with up to 8 decimal places'
  );

const dateStringSchema = z
  .string({
    required_error: 'Date is required in YYYY-MM-DD format',
    invalid_type_error: 'Date must be a string in YYYY-MM-DD format',
  })
  .trim()
  .refine(isValidCalendarDate, 'Date must be a valid calendar date in YYYY-MM-DD format');

const transactionIdParamsSchema = z
  .object({
    id: z.string().uuid('Transaction ID must be a valid UUID'),
  })
  .strict();

const listTransactionsQuerySchema = z
  .object({
    page: z
      .string()
      .regex(/^\d+$/, 'page must be a positive integer')
      .transform((v) => Number.parseInt(v, 10))
      .refine((v) => v >= 1, 'page must be at least 1')
      .optional()
      .default('1'),
    limit: z
      .string()
      .regex(/^\d+$/, 'limit must be a positive integer')
      .transform((v) => Number.parseInt(v, 10))
      .refine((v) => v >= 1 && v <= 100, 'limit must be between 1 and 100')
      .optional()
      .default('20'),
    sortOrder: z
      .enum(SORT_ORDERS, {
        errorMap: () => ({ message: 'sortOrder must be "asc" or "desc"' }),
      })
      .optional()
      .default('desc'),
    type: z
      .enum(TRANSACTION_TYPES, {
        errorMap: () => ({ message: 'type must be INCOME or EXPENSE' }),
      })
      .optional(),
    kind: z
      .enum(TRANSACTION_KINDS, {
        errorMap: () => ({ message: 'kind must be STANDARD, REFUND, or ADJUSTMENT' }),
      })
      .optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .optional(),
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.optional(),
  })
  .strict()
  .refine(
    (data) => !data.startDate || !data.endDate || data.startDate <= data.endDate,
    {
      message: 'startDate must be on or before endDate',
      path: ['startDate'],
    }
  );

const createTransactionSchema = z
  .object({
    type: z.enum(TRANSACTION_TYPES, {
      errorMap: () => ({ message: 'type must be INCOME or EXPENSE' }),
    }),
    kind: z
      .enum(TRANSACTION_KINDS, {
        errorMap: () => ({ message: 'kind must be STANDARD, REFUND, or ADJUSTMENT' }),
      })
      .optional()
      .default('STANDARD'),
    originalAmount: moneyStringSchema,
    originalCurrency: currencySchema.optional(),
    baseCurrency: currencySchema.optional(),
    exchangeRate: exchangeRateStringSchema.nullable().optional(),
    convertedAmount: moneyStringSchema.nullable().optional(),
    exchangeRateDate: dateStringSchema.nullable().optional(),
    transactionDate: dateStringSchema,
    description: z
      .string({ required_error: 'Description is required' })
      .trim()
      .min(1, 'Description is required')
      .max(255, 'Description must not exceed 255 characters'),
    notes: z
      .string()
      .trim()
      .max(2000, 'Notes must not exceed 2000 characters')
      .nullable()
      .optional(),
    paymentMethod: z
      .string()
      .trim()
      .max(50, 'Payment method must not exceed 50 characters')
      .nullable()
      .optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    recurringExpenseId: z
      .string()
      .uuid('recurringExpenseId must be a valid UUID')
      .nullable()
      .optional(),
    parentTransactionId: z
      .string()
      .uuid('parentTransactionId must be a valid UUID')
      .nullable()
      .optional(),
  })
  .strict();

const updateTransactionSchema = z
  .object({
    type: z
      .enum(TRANSACTION_TYPES, {
        errorMap: () => ({ message: 'type must be INCOME or EXPENSE' }),
      })
      .optional(),
    kind: z
      .enum(TRANSACTION_KINDS, {
        errorMap: () => ({ message: 'kind must be STANDARD, REFUND, or ADJUSTMENT' }),
      })
      .optional(),
    originalAmount: moneyStringSchema.optional(),
    originalCurrency: currencySchema.optional(),
    baseCurrency: currencySchema.optional(),
    exchangeRate: exchangeRateStringSchema.nullable().optional(),
    convertedAmount: moneyStringSchema.nullable().optional(),
    exchangeRateDate: dateStringSchema.nullable().optional(),
    transactionDate: dateStringSchema.optional(),
    description: z
      .string()
      .trim()
      .min(1, 'Description cannot be empty')
      .max(255, 'Description must not exceed 255 characters')
      .optional(),
    notes: z
      .string()
      .trim()
      .max(2000, 'Notes must not exceed 2000 characters')
      .nullable()
      .optional(),
    paymentMethod: z
      .string()
      .trim()
      .max(50, 'Payment method must not exceed 50 characters')
      .nullable()
      .optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    recurringExpenseId: z
      .string()
      .uuid('recurringExpenseId must be a valid UUID')
      .nullable()
      .optional(),
    parentTransactionId: z
      .string()
      .uuid('parentTransactionId must be a valid UUID')
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one updatable field must be provided'
  );

module.exports = {
  isValidCalendarDate,
  transactionIdParamsSchema,
  listTransactionsQuerySchema,
  createTransactionSchema,
  updateTransactionSchema,
};
