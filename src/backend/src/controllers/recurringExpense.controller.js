const recurringExpenseService = require('../services/recurringExpense.service');
const { sendSuccess } = require('../utils/response');

/**
 * GET /api/recurring-expenses
 */
async function list(req, res, next) {
  try {
    const recurringExpenses = await recurringExpenseService.listRecurringExpenses(
      req.user.id,
      req.validatedQuery
    );
    return sendSuccess(res, 200, 'Recurring expenses retrieved successfully', {
      recurringExpenses,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/recurring-expenses
 */
async function create(req, res, next) {
  try {
    const recurringExpense = await recurringExpenseService.createRecurringExpense(
      req.user,
      req.body
    );
    return sendSuccess(res, 201, 'Recurring expense created successfully', {
      recurringExpense,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/recurring-expenses/:id
 */
async function getById(req, res, next) {
  try {
    const recurringExpense = await recurringExpenseService.getRecurringExpenseById(
      req.user.id,
      req.params.id
    );
    return sendSuccess(res, 200, 'Recurring expense retrieved successfully', {
      recurringExpense,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/recurring-expenses/:id
 */
async function update(req, res, next) {
  try {
    const recurringExpense = await recurringExpenseService.updateRecurringExpense(
      req.user.id,
      req.params.id,
      req.body
    );
    return sendSuccess(res, 200, 'Recurring expense updated successfully', {
      recurringExpense,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/recurring-expenses/:id
 */
async function remove(req, res, next) {
  try {
    const result = await recurringExpenseService.deleteRecurringExpense(
      req.user.id,
      req.params.id
    );
    const message =
      result.action === 'deactivated'
        ? 'Recurring expense has linked transactions and has been deactivated'
        : 'Recurring expense deleted successfully';

    return sendSuccess(res, 200, message, result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  list,
  create,
  getById,
  update,
  remove,
};
