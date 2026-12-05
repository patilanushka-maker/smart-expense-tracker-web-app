const { z } = require('zod');
const { Prisma } = require('@prisma/client');
const env = require('../config/env');

// Positive DECIMAL(14,2) string (no negative sign allowed; > 0 enforced via refinement)
const POSITIVE_MONEY_REGEX = /^\d{1,12}(\.\d{1,2})?$/;

const currencySchema = z.enum(env.supportedCurrencies, {
  errorMap: () => ({
    message: `Currency must be one of: ${env.supportedCurrencies.join(', ')}`,
  }),
});

const limitAmountStringSchema = z
  .string({
    required_error: 'limitAmount must be provided as a positive decimal string',
    invalid_type_error:
      'limitAmount must be provided as a positive decimal string (e.g. "5000.00")',
  })
  .trim()
  .regex(
    POSITIVE_MONEY_REGEX,
    'limitAmount must be a positive decimal string with up to 12 integer digits and 2 decimal places'
  )
  .refine(
    (val) => new Prisma.Decimal(val).gt(0),
    'limitAmount must be greater than 0'
  );

const monthIntSchema = z
  .number({
    required_error: 'month is required',
    invalid_type_error: 'month must be an integer between 1 and 12',
  })
  .int('month must be an integer')
  .min(1, 'month must be between 1 and 12')
  .max(12, 'month must be between 1 and 12');

const yearIntSchema = z
  .number({
    required_error: 'year is required',
    invalid_type_error: 'year must be an integer between 2000 and 2100',
  })
  .int('year must be an integer')
  .min(2000, 'year must be between 2000 and 2100')
  .max(2100, 'year must be between 2000 and 2100');

const alertThresholdSchema = z
  .number({
    invalid_type_error: 'alertThresholdPercent must be an integer between 1 and 100',
  })
  .int('alertThresholdPercent must be an integer')
  .min(1, 'alertThresholdPercent must be between 1 and 100')
  .max(100, 'alertThresholdPercent must be between 1 and 100');

const budgetIdParamsSchema = z
  .object({
    id: z.string().uuid('Budget ID must be a valid UUID'),
  })
  .strict();

const listBudgetsQuerySchema = z
  .object({
    month: z
      .string()
      .regex(/^\d+$/, 'month must be an integer between 1 and 12')
      .transform((v) => Number.parseInt(v, 10))
      .refine((v) => v >= 1 && v <= 12, 'month must be between 1 and 12')
      .optional(),
    year: z
      .string()
      .regex(/^\d+$/, 'year must be an integer between 2000 and 2100')
      .transform((v) => Number.parseInt(v, 10))
      .refine((v) => v >= 2000 && v <= 2100, 'year must be between 2000 and 2100')
      .optional(),
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .optional(),
    scope: z
      .enum(['overall', 'category'], {
        errorMap: () => ({ message: 'scope must be "overall" or "category"' }),
      })
      .optional(),
  })
  .strict()
  .refine(
    (data) => !(data.scope === 'overall' && data.categoryId),
    {
      message: 'Cannot combine scope=overall with a categoryId filter',
      path: ['scope'],
    }
  );

const createBudgetSchema = z
  .object({
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    month: monthIntSchema,
    year: yearIntSchema,
    limitAmount: limitAmountStringSchema,
    currency: currencySchema.optional(),
    alertThresholdPercent: alertThresholdSchema.optional().default(80),
  })
  .strict();

const updateBudgetSchema = z
  .object({
    categoryId: z
      .string()
      .uuid('categoryId must be a valid UUID')
      .nullable()
      .optional(),
    month: monthIntSchema.optional(),
    year: yearIntSchema.optional(),
    limitAmount: limitAmountStringSchema.optional(),
    currency: currencySchema.optional(),
    alertThresholdPercent: alertThresholdSchema.optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one updatable field must be provided'
  );

module.exports = {
  budgetIdParamsSchema,
  listBudgetsQuerySchema,
  createBudgetSchema,
  updateBudgetSchema,
};
