const transactionService = require('../services/transaction.service');
const { sendSuccess } = require('../utils/response');

/**
 * GET /api/transactions
 */
async function list(req, res, next) {
  try {
    const result = await transactionService.listTransactions(
      req.user.id,
      req.validatedQuery
    );
    return sendSuccess(res, 200, 'Transactions retrieved successfully', result);
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/transactions
 */
async function create(req, res, next) {
  try {
    const transaction = await transactionService.createTransaction(
      req.user,
      req.body
    );
    return sendSuccess(res, 201, 'Transaction created successfully', {
      transaction,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/transactions/:id
 */
async function getById(req, res, next) {
  try {
    const transaction = await transactionService.getTransactionById(
      req.user.id,
      req.params.id
    );
    return sendSuccess(res, 200, 'Transaction retrieved successfully', {
      transaction,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/transactions/:id
 */
async function update(req, res, next) {
  try {
    const transaction = await transactionService.updateTransaction(
      req.user.id,
      req.params.id,
      req.body
    );
    return sendSuccess(res, 200, 'Transaction updated successfully', {
      transaction,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/transactions/:id
 */
async function remove(req, res, next) {
  try {
    const transaction = await transactionService.deleteTransaction(
      req.user.id,
      req.params.id
    );
    return sendSuccess(res, 200, 'Transaction deleted successfully', {
      transaction,
    });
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
