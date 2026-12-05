const { z } = require('zod');

const TRANSACTION_TYPES = ['INCOME', 'EXPENSE'];

const categoryIdParamsSchema = z
  .object({
    id: z.string().uuid('Category ID must be a valid UUID'),
  })
  .strict();

const listCategoriesQuerySchema = z
  .object({
    type: z
      .enum(TRANSACTION_TYPES, {
        errorMap: () => ({ message: 'Type must be either INCOME or EXPENSE' }),
      })
      .optional(),
    includeArchived: z
      .enum(['true', 'false'], {
        errorMap: () => ({ message: 'includeArchived must be "true" or "false"' }),
      })
      .optional()
      .default('false')
      .transform((val) => val === 'true'),
  })
  .strict();

const createCategorySchema = z
  .object({
    name: z
      .string({ required_error: 'Category name is required' })
      .trim()
      .min(1, 'Category name is required')
      .max(80, 'Category name must not exceed 80 characters'),
    type: z.enum(TRANSACTION_TYPES, {
      errorMap: () => ({ message: 'Category type must be INCOME or EXPENSE' }),
    }),
    color: z
      .string()
      .trim()
      .max(20, 'Color must not exceed 20 characters')
      .nullable()
      .optional(),
    icon: z
      .string()
      .trim()
      .max(50, 'Icon must not exceed 50 characters')
      .nullable()
      .optional(),
  })
  .strict();

const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Category name cannot be empty')
      .max(80, 'Category name must not exceed 80 characters')
      .optional(),
    color: z
      .string()
      .trim()
      .max(20, 'Color must not exceed 20 characters')
      .nullable()
      .optional(),
    icon: z
      .string()
      .trim()
      .max(50, 'Icon must not exceed 50 characters')
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one field (name, color, or icon) must be provided'
  );

module.exports = {
  categoryIdParamsSchema,
  listCategoriesQuerySchema,
  createCategorySchema,
  updateCategorySchema,
};
