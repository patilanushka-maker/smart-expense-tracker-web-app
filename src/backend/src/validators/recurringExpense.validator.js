const { z } = require('zod');
const { Prisma } = require('@prisma/client');
const env = require('../config/env');
const { isValidCalendarDate } = require('./transaction.validator');

const RECURRENCE_FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const POSITIVE_MONEY_REGEX = /^\d{1,12}(\.\d{1,2})?$/;

const currencySchema = z.enum(env.supportedCurrencies, {
  errorMap: () => ({
    message: `Currency must be one of: ${env.supportedCurrencies.join(', ')}`,
  }),
});

const frequencySchema = z.enum(RECURRENCE_FREQUENCIES, {
  errorMap: () => ({
    message: `frequency must be one of: ${RECURRENCE_FREQUENCIES.join(', ')}`,
  }),
});

const amountStringSchema = z
  .string({
    required_error: 'amount must be provided as a positive decimal string',
    invalid_type_error:
      'amount must be provided as a positive decimal string (e.g. "999.00")',
  })
  .trim()
  .regex(
    POSITIVE_MONEY_REGEX,
    'amount must be a positive decimal string with up to 12 integer digits and 2 decimal places'
  )
  .refine(
    (val) => new Prisma.Decimal(val).gt(0),
    'amount must be greater than 0'
  );

const dateStringSchema = z
  .string({
    required_error: 'Date is required in YYYY-MM-DD format',
    invalid_type_error: 'Date must be a string in YYYY-MM-DD format',
  })
  .trim()
  .refine(
    isValidCalendarDate,
    'Date must be a valid calendar date in YYYY-MM-DD format'
  );

const recurringExpenseIdParamsSchema = z
  .object({
    id: z.string().uuid('Recurring expense ID must be a valid UUID'),
  })
  .strict();

const listRecurringExpensesQuerySchema = z
  .object({
    frequency: frequencySchema.optional(),
    isActive: z
      .enum(['true', 'false'], {
        errorMap: () => ({ message: 'isActive must be "true" or "false"' }),
      })
      .optional()
      .transform((val) => (val === undefined ? undefined : val === 'true')),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .optional(),
  })
  .strict();

const createRecurringExpenseSchema = z
  .object({
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title is required')
      .max(120, 'Title must not exceed 120 characters'),
    description: z
      .string()
      .trim()
      .max(255, 'Description must not exceed 255 characters')
      .nullable()
      .optional(),
    amount: amountStringSchema,
    currency: currencySchema.optional(),
    frequency: frequencySchema,
    startDate: dateStringSchema,
    endDate: dateStringSchema.nullable().optional(),
    nextDueDate: dateStringSchema.optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    isActive: z
      .boolean({ invalid_type_error: 'isActive must be a boolean' })
      .optional()
      .default(true),
  })
  .strict();

const updateRecurringExpenseSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title cannot be empty')
      .max(120, 'Title must not exceed 120 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(255, 'Description must not exceed 255 characters')
      .nullable()
      .optional(),
    amount: amountStringSchema.optional(),
    currency: currencySchema.optional(),
    frequency: frequencySchema.optional(),
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.nullable().optional(),
    nextDueDate: dateStringSchema.optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    isActive: z
      .boolean({ invalid_type_error: 'isActive must be a boolean' })
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one updatable field must be provided'
  );

module.exports = {
  recurringExpenseIdParamsSchema,
  listRecurringExpensesQuerySchema,
  createRecurringExpenseSchema,
  updateRecurringExpenseSchema,
};
