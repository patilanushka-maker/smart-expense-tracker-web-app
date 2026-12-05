const express = require('express');
const budgetController = require('../controllers/budget.controller');
const { requireAuth } = require('../middleware/auth');
const {
  validateBody,
  validateParams,
  validateQuery,
} = require('../middleware/validate');
const {
  budgetIdParamsSchema,
  listBudgetsQuerySchema,
  createBudgetSchema,
  updateBudgetSchema,
} = require('../validators/budget.validator');

const router = express.Router();

// Every Budgets endpoint requires cookie-based JWT authentication
router.use(requireAuth);

router.get(
  '/',
  validateQuery(listBudgetsQuerySchema),
  budgetController.list
);
router.post(
  '/',
  validateBody(createBudgetSchema),
  budgetController.create
);
router.get(
  '/:id',
  validateParams(budgetIdParamsSchema),
  budgetController.getById
);
router.patch(
  '/:id',
  validateParams(budgetIdParamsSchema),
  validateBody(updateBudgetSchema),
  budgetController.update
);
router.delete(
  '/:id',
  validateParams(budgetIdParamsSchema),
  budgetController.remove
);

module.exports = router;
