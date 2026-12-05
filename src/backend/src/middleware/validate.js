const AppError = require('../utils/AppError');

function formatZodIssues(issues, fallbackField) {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : fallbackField,
    message: issue.message,
  }));
}

/**
 * Validates req.body against a Zod schema and replaces req.body with parsed data.
 * @param {import('zod').ZodSchema} schema
 */
function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(
        new AppError(400, 'Validation failed', formatZodIssues(result.error.issues, 'body'))
      );
    }

    req.body = result.data;
    return next();
  };
}

/**
 * Validates req.params against a Zod schema and replaces req.params with parsed data.
 * @param {import('zod').ZodSchema} schema
 */
function validateParams(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      return next(
        new AppError(400, 'Validation failed', formatZodIssues(result.error.issues, 'params'))
      );
    }

    req.params = result.data;
    return next();
  };
}

/**
 * Validates req.query against a Zod schema and stores parsed values on
 * req.validatedQuery (Express 5 defines req.query as a read-only getter).
 * @param {import('zod').ZodSchema} schema
 */
function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(
        new AppError(400, 'Validation failed', formatZodIssues(result.error.issues, 'query'))
      );
    }

    req.validatedQuery = result.data;
    return next();
  };
}

module.exports = {
  validateBody,
  validateParams,
  validateQuery,
};
