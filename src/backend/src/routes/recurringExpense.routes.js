const express = require('express');
const recurringExpenseController = require('../controllers/recurringExpense.controller');
const { requireAuth } = require('../middleware/auth');
const {
  validateBody,
  validateParams,
  validateQuery,
} = require('../middleware/validate');
const {
  recurringExpenseIdParamsSchema,
  listRecurringExpensesQuerySchema,
  createRecurringExpenseSchema,
  updateRecurringExpenseSchema,
} = require('../validators/recurringExpense.validator');

const router = express.Router();

// Every Recurring Expenses endpoint requires cookie-based JWT authentication
router.use(requireAuth);

router.get(
  '/',
  validateQuery(listRecurringExpensesQuerySchema),
  recurringExpenseController.list
);
router.post(
  '/',
  validateBody(createRecurringExpenseSchema),
  recurringExpenseController.create
);
router.get(
  '/:id',
  validateParams(recurringExpenseIdParamsSchema),
  recurringExpenseController.getById
);
router.patch(
  '/:id',
  validateParams(recurringExpenseIdParamsSchema),
  validateBody(updateRecurringExpenseSchema),
  recurringExpenseController.update
);
router.delete(
  '/:id',
  validateParams(recurringExpenseIdParamsSchema),
  recurringExpenseController.remove
);

module.exports = router;
