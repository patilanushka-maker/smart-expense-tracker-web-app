const budgetService = require('../services/budget.service');
const { sendSuccess } = require('../utils/response');

/**
 * GET /api/budgets
 */
async function list(req, res, next) {
  try {
    const budgets = await budgetService.listBudgets(
      req.user.id,
      req.validatedQuery
    );
    return sendSuccess(res, 200, 'Budgets retrieved successfully', { budgets });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/budgets
 */
async function create(req, res, next) {
  try {
    const budget = await budgetService.createBudget(req.user, req.body);
    return sendSuccess(res, 201, 'Budget created successfully', { budget });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/budgets/:id
 */
async function getById(req, res, next) {
  try {
    const budget = await budgetService.getBudgetById(req.user.id, req.params.id);
    return sendSuccess(res, 200, 'Budget retrieved successfully', { budget });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/budgets/:id
 */
async function update(req, res, next) {
  try {
    const budget = await budgetService.updateBudget(
      req.user.id,
      req.params.id,
      req.body
    );
    return sendSuccess(res, 200, 'Budget updated successfully', { budget });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/budgets/:id
 */
async function remove(req, res, next) {
  try {
    const budget = await budgetService.deleteBudget(req.user.id, req.params.id);
    return sendSuccess(res, 200, 'Budget deleted successfully', { budget });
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
