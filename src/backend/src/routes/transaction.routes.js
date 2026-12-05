const express = require('express');
const transactionController = require('../controllers/transaction.controller');
const { requireAuth } = require('../middleware/auth');
const {
  validateBody,
  validateParams,
  validateQuery,
} = require('../middleware/validate');
const {
  transactionIdParamsSchema,
  listTransactionsQuerySchema,
  createTransactionSchema,
  updateTransactionSchema,
} = require('../validators/transaction.validator');

const router = express.Router();

// Every Transactions endpoint requires cookie-based JWT authentication
router.use(requireAuth);

router.get(
  '/',
  validateQuery(listTransactionsQuerySchema),
  transactionController.list
);
router.post(
  '/',
  validateBody(createTransactionSchema),
  transactionController.create
);
router.get(
  '/:id',
  validateParams(transactionIdParamsSchema),
  transactionController.getById
);
router.patch(
  '/:id',
  validateParams(transactionIdParamsSchema),
  validateBody(updateTransactionSchema),
  transactionController.update
);
router.delete(
  '/:id',
  validateParams(transactionIdParamsSchema),
  transactionController.remove
);

module.exports = router;
