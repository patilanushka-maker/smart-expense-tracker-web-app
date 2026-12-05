const { z } = require('zod');
const env = require('../config/env');
const { isValidCalendarDate } = require('./transaction.validator');

const REPORT_TYPES = ['EXPENSE', 'INCOME'];
const MAX_MONTHLY_TREND_BUCKETS = 24;

const currencySchema = z.enum(env.supportedCurrencies, {
  errorMap: () => ({
    message: `currency must be one of: ${env.supportedCurrencies.join(', ')}`,
  }),
});

const dateStringSchema = z
  .string({
    invalid_type_error: 'Date must be a string in YYYY-MM-DD format',
  })
  .trim()
  .refine(
    isValidCalendarDate,
    'Date must be a valid calendar date in YYYY-MM-DD format'
  );

function countCalendarMonthsInclusive(startDateStr, endDateStr) {
  const [startYear, startMonth] = startDateStr
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  const [endYear, endMonth] = endDateStr
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  return (endYear - startYear) * 12 + (endMonth - startMonth) + 1;
}

const summaryReportQuerySchema = z
  .object({
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.optional(),
    currency: currencySchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasStart = data.startDate !== undefined;
    const hasEnd = data.endDate !== undefined;

    if (hasStart !== hasEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasStart ? 'endDate' : 'startDate'],
        message: 'startDate and endDate must either both be provided or both be omitted',
      });
      return;
    }

    if (hasStart && hasEnd && data.startDate > data.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'startDate must be on or before endDate',
      });
    }
  });

const byCategoryReportQuerySchema = z
  .object({
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.optional(),
    currency: currencySchema.optional(),
    type: z
      .enum(REPORT_TYPES, {
        errorMap: () => ({ message: 'type must be EXPENSE or INCOME' }),
      })
      .optional()
      .default('EXPENSE'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasStart = data.startDate !== undefined;
    const hasEnd = data.endDate !== undefined;

    if (hasStart !== hasEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasStart ? 'endDate' : 'startDate'],
        message: 'startDate and endDate must either both be provided or both be omitted',
      });
      return;
    }

    if (hasStart && hasEnd && data.startDate > data.endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startDate'],
        message: 'startDate must be on or before endDate',
      });
    }
  });

const monthlyTrendReportQuerySchema = z
  .object({
    year: z
      .string()
      .regex(/^\d+$/, 'year must be an integer between 2000 and 2100')
      .transform((v) => Number.parseInt(v, 10))
      .refine((v) => v >= 2000 && v <= 2100, 'year must be between 2000 and 2100')
      .optional(),
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.optional(),
    currency: currencySchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasYear = data.year !== undefined;
    const hasStart = data.startDate !== undefined;
    const hasEnd = data.endDate !== undefined;

    if (hasYear && (hasStart || hasEnd)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['year'],
        message: 'Cannot combine year with startDate/endDate',
      });
      return;
    }

    if (hasStart !== hasEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasStart ? 'endDate' : 'startDate'],
        message: 'startDate and endDate must both be provided for a custom range',
      });
      return;
    }

    if (hasStart && hasEnd) {
      if (data.startDate > data.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate must be on or before endDate',
        });
        return;
      }

      const buckets = countCalendarMonthsInclusive(data.startDate, data.endDate);
      if (buckets > MAX_MONTHLY_TREND_BUCKETS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endDate'],
          message: `Custom monthly-trend range cannot exceed ${MAX_MONTHLY_TREND_BUCKETS} calendar months`,
        });
      }
    }
  });

module.exports = {
  MAX_MONTHLY_TREND_BUCKETS,
  summaryReportQuerySchema,
  byCategoryReportQuerySchema,
  monthlyTrendReportQuerySchema,
};
