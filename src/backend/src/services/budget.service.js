const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');

const BUDGET_SELECT = {
  id: true,
  categoryId: true,
  month: true,
  year: true,
  limitAmount: true,
  currency: true,
  alertThresholdPercent: true,
  createdAt: true,
  updatedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      type: true,
      color: true,
      icon: true,
      isArchived: true,
    },
  },
};

const EXPENSE_CALC_SELECT = {
  id: true,
  categoryId: true,
  originalAmount: true,
  originalCurrency: true,
  baseCurrency: true,
  convertedAmount: true,
  transactionDate: true,
};

/**
 * Returns the half-open UTC calendar-date range [start, endExclusive) for a
 * given (year, month) budget period (month is 1..12).
 */
function getMonthDateBounds(year, month) {
  return {
    start: new Date(Date.UTC(year, month - 1, 1)),
    endExclusive: new Date(Date.UTC(year, month, 1)),
  };
}

/**
 * Extracts a transaction's monetary contribution in the target budget currency
 * using Prisma.Decimal only. Returns null if no valid conversion exists for
 * the budget's currency (never mixes currencies or invents exchange rates).
 */
function getAmountInBudgetCurrency(tx, budgetCurrency) {
  if (tx.originalCurrency === budgetCurrency) {
    return tx.originalAmount;
  }
  if (tx.baseCurrency === budgetCurrency && tx.convertedAmount !== null) {
    return tx.convertedAmount;
  }
  return null;
}

/**
 * Computes exact Prisma.Decimal budget summary metrics from pre-filtered
 * user-owned EXPENSE transactions (STANDARD, REFUND, ADJUSTMENT).
 */
function computeBudgetSummary(budget, expenseTransactions) {
  const { start, endExclusive } = getMonthDateBounds(budget.year, budget.month);
  const limit = budget.limitAmount;

  let spent = new Prisma.Decimal(0);
  let eligibleTransactionCount = 0;
  let excludedUnconvertedCount = 0;

  for (const tx of expenseTransactions) {
    // Match exact calendar-month period: [start, endExclusive)
    if (tx.transactionDate < start || tx.transactionDate >= endExclusive) {
      continue;
    }

    // Category budget includes only matching category; overall budget (null) includes all expenses
    if (budget.categoryId !== null && tx.categoryId !== budget.categoryId) {
      continue;
    }

    const amountInBudgetCurrency = getAmountInBudgetCurrency(tx, budget.currency);
    if (amountInBudgetCurrency === null) {
      excludedUnconvertedCount += 1;
      continue;
    }

    spent = spent.plus(amountInBudgetCurrency);
    eligibleTransactionCount += 1;
  }

  const remaining = limit.minus(spent);
  const percentageUsed = spent.lte(0)
    ? new Prisma.Decimal(0)
    : spent.mul(100).div(limit).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  // Exact cross-multiplication avoids division-rounding drift on threshold boundaries
  const isAlertThresholdReached = spent
    .mul(100)
    .gte(limit.mul(budget.alertThresholdPercent));

  const isExceeded = spent.gt(limit);

  return {
    limitAmount: limit.toFixed(2),
    spentAmount: spent.toFixed(2),
    remainingAmount: remaining.toFixed(2),
    percentageUsed: percentageUsed.toFixed(2),
    alertThresholdPercent: budget.alertThresholdPercent,
    isAlertThresholdReached,
    isExceeded,
    eligibleTransactionCount,
    excludedUnconvertedCount,
  };
}

/**
 * Serializes a budget record alongside its computed spending summary.
 */
function serializeBudget(budget, expenseTransactions) {
  return {
    id: budget.id,
    categoryId: budget.categoryId,
    scope: budget.categoryId === null ? 'overall' : 'category',
    month: budget.month,
    year: budget.year,
    limitAmount: budget.limitAmount.toFixed(2),
    currency: budget.currency,
    alertThresholdPercent: budget.alertThresholdPercent,
    category: budget.category || null,
    summary: computeBudgetSummary(budget, expenseTransactions),
    createdAt: budget.createdAt,
    updatedAt: budget.updatedAt,
  };
}

/**
 * Fetches user-owned EXPENSE transactions spanning the date range of one or
 * more budgets in a single query to avoid N+1 database calls.
 */
async function fetchEligibleExpensesForBudgets(prisma, userId, budgets) {
  if (!budgets || budgets.length === 0) {
    return [];
  }

  let minStart = null;
  let maxEndExclusive = null;

  for (const b of budgets) {
    const { start, endExclusive } = getMonthDateBounds(b.year, b.month);
    if (!minStart || start < minStart) {
      minStart = start;
    }
    if (!maxEndExclusive || endExclusive > maxEndExclusive) {
      maxEndExclusive = endExclusive;
    }
  }

  return prisma.transaction.findMany({
    where: {
      userId,
      type: 'EXPENSE',
      transactionDate: {
        gte: minStart,
        lt: maxEndExclusive,
      },
    },
    select: EXPENSE_CALC_SELECT,
  });
}

/**
 * Validates that an optional categoryId belongs to userId, is not archived
 * (when newly assigned), and has type EXPENSE.
 */
async function validateBudgetCategory(prisma, userId, categoryId, categoryChanged = true) {
  if (!categoryId) {
    return;
  }

  const category = await prisma.category.findUnique({
    where: { id_userId: { id: categoryId, userId } },
    select: { id: true, type: true, isArchived: true },
  });

  if (!category) {
    throw new AppError(404, 'Category not found');
  }

  if (categoryChanged && category.isArchived) {
    throw new AppError(400, 'Cannot assign an archived category to a budget');
  }

  if (category.type !== 'EXPENSE') {
    throw new AppError(400, 'Budgets can only be assigned to EXPENSE categories');
  }
}

/**
 * Checks for an existing duplicate budget for (userId, categoryId, month, year),
 * handling NULL categoryId explicitly so uncategorized overall budgets also
 * produce clear 409 messages before hitting the PostgreSQL partial unique index.
 */
async function assertNoDuplicateBudget(
  prisma,
  userId,
  { categoryId, month, year, excludeBudgetId = null }
) {
  const where = {
    userId,
    categoryId: categoryId === null ? null : categoryId,
    month,
    year,
  };

  if (excludeBudgetId) {
    where.id = { not: excludeBudgetId };
  }

  const existing = await prisma.budget.findFirst({
    where,
    select: { id: true },
  });

  if (existing) {
    const message =
      categoryId === null
        ? 'An overall budget already exists for this month and year'
        : 'A budget for this category, month, and year already exists';
    throw new AppError(409, message);
  }
}

/**
 * Lists all budgets belonging to req.user.id with optional month, year,
 * categoryId, and scope filters, including live spending summaries.
 */
async function listBudgets(userId, { month, year, categoryId, scope } = {}) {
  const prisma = getPrismaClient();
  const where = { userId };

  if (month !== undefined) {
    where.month = month;
  }
  if (year !== undefined) {
    where.year = year;
  }
  if (categoryId !== undefined) {
    where.categoryId = categoryId;
  } else if (scope === 'overall') {
    where.categoryId = null;
  } else if (scope === 'category') {
    where.categoryId = { not: null };
  }

  const budgets = await prisma.budget.findMany({
    where,
    select: BUDGET_SELECT,
    orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'asc' }],
  });

  const expenses = await fetchEligibleExpensesForBudgets(prisma, userId, budgets);

  return budgets.map((budget) => serializeBudget(budget, expenses));
}

/**
 * Retrieves one budget strictly owned by req.user.id with its spending summary.
 */
async function getBudgetById(userId, budgetId) {
  const prisma = getPrismaClient();
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
    select: BUDGET_SELECT,
  });

  if (!budget) {
    throw new AppError(404, 'Budget not found');
  }

  const expenses = await fetchEligibleExpensesForBudgets(prisma, userId, [budget]);
  return serializeBudget(budget, expenses);
}

/**
 * Creates a monthly budget (category-specific or overall uncategorized) for
 * the authenticated user.
 */
async function createBudget(user, input) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const categoryId = input.categoryId === undefined ? null : input.categoryId;
  const currency = input.currency || user.baseCurrency;
  const limitAmount = new Prisma.Decimal(input.limitAmount).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP
  );

  if (!limitAmount.gt(0)) {
    throw new AppError(400, 'limitAmount must be greater than 0');
  }

  await validateBudgetCategory(prisma, userId, categoryId, true);
  await assertNoDuplicateBudget(prisma, userId, {
    categoryId,
    month: input.month,
    year: input.year,
  });

  try {
    const created = await prisma.budget.create({
      data: {
        userId,
        categoryId,
        month: input.month,
        year: input.year,
        limitAmount,
        currency,
        alertThresholdPercent: input.alertThresholdPercent,
      },
      select: BUDGET_SELECT,
    });

    const expenses = await fetchEligibleExpensesForBudgets(prisma, userId, [created]);
    return serializeBudget(created, expenses);
  } catch (err) {
    if (err && err.code === 'P2002') {
      const message =
        categoryId === null
          ? 'An overall budget already exists for this month and year'
          : 'A budget for this category, month, and year already exists';
      throw new AppError(409, message);
    }
    throw err;
  }
}

/**
 * Partially updates an owned budget, re-validating category ownership/type,
 * duplicate constraints, and recalculating its live spending summary.
 */
async function updateBudget(userId, budgetId, patch) {
  const prisma = getPrismaClient();
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
    select: BUDGET_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Budget not found');
  }

  const nextCategoryId =
    patch.categoryId !== undefined ? patch.categoryId : existing.categoryId;
  const categoryChanged =
    patch.categoryId !== undefined && patch.categoryId !== existing.categoryId;
  const nextMonth = patch.month !== undefined ? patch.month : existing.month;
  const nextYear = patch.year !== undefined ? patch.year : existing.year;
  const nextCurrency =
    patch.currency !== undefined ? patch.currency : existing.currency;
  const nextAlertThreshold =
    patch.alertThresholdPercent !== undefined
      ? patch.alertThresholdPercent
      : existing.alertThresholdPercent;

  const nextLimitAmount =
    patch.limitAmount !== undefined
      ? new Prisma.Decimal(patch.limitAmount).toDecimalPlaces(
          2,
          Prisma.Decimal.ROUND_HALF_UP
        )
      : existing.limitAmount;

  if (!nextLimitAmount.gt(0)) {
    throw new AppError(400, 'limitAmount must be greater than 0');
  }

  await validateBudgetCategory(prisma, userId, nextCategoryId, categoryChanged);
  await assertNoDuplicateBudget(prisma, userId, {
    categoryId: nextCategoryId,
    month: nextMonth,
    year: nextYear,
    excludeBudgetId: budgetId,
  });

  try {
    const updated = await prisma.budget.update({
      where: { id: budgetId },
      data: {
        categoryId: nextCategoryId,
        month: nextMonth,
        year: nextYear,
        limitAmount: nextLimitAmount,
        currency: nextCurrency,
        alertThresholdPercent: nextAlertThreshold,
      },
      select: BUDGET_SELECT,
    });

    const expenses = await fetchEligibleExpensesForBudgets(prisma, userId, [updated]);
    return serializeBudget(updated, expenses);
  } catch (err) {
    if (err && err.code === 'P2002') {
      const message =
        nextCategoryId === null
          ? 'An overall budget already exists for this month and year'
          : 'A budget for this category, month, and year already exists';
      throw new AppError(409, message);
    }
    throw err;
  }
}

/**
 * Deletes a budget owned by req.user.id.
 */
async function deleteBudget(userId, budgetId) {
  const prisma = getPrismaClient();
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
    select: BUDGET_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Budget not found');
  }

  await prisma.budget.delete({
    where: { id: budgetId },
  });

  return {
    id: existing.id,
    categoryId: existing.categoryId,
    scope: existing.categoryId === null ? 'overall' : 'category',
    month: existing.month,
    year: existing.year,
    limitAmount: existing.limitAmount.toFixed(2),
    currency: existing.currency,
    alertThresholdPercent: existing.alertThresholdPercent,
  };
}

module.exports = {
  listBudgets,
  getBudgetById,
  createBudget,
  updateBudget,
  deleteBudget,
};
