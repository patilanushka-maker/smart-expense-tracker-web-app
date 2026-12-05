const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');

const RECURRING_EXPENSE_SELECT = {
  id: true,
  categoryId: true,
  title: true,
  description: true,
  amount: true,
  currency: true,
  frequency: true,
  startDate: true,
  endDate: true,
  nextDueDate: true,
  isActive: true,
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

function parseUtcDate(dateStr) {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatDateOnly(value) {
  if (!value) {
    return null;
  }
  return value.toISOString().slice(0, 10);
}

function serializeRecurringExpense(item) {
  return {
    id: item.id,
    categoryId: item.categoryId,
    title: item.title,
    description: item.description,
    amount: item.amount.toFixed(2),
    currency: item.currency,
    frequency: item.frequency,
    startDate: formatDateOnly(item.startDate),
    endDate: formatDateOnly(item.endDate),
    nextDueDate: formatDateOnly(item.nextDueDate),
    isActive: item.isActive,
    category: item.category || null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/**
 * Validates schedule date ordering matching PostgreSQL chk_recurring_expenses_dates_valid:
 * - endDate (if provided) must be on or after startDate
 * - nextDueDate must be on or after startDate
 */
function assertValidScheduleDates({ startDateStr, endDateStr, nextDueDateStr }) {
  if (endDateStr && endDateStr < startDateStr) {
    throw new AppError(400, 'endDate cannot be before startDate');
  }
  if (nextDueDateStr < startDateStr) {
    throw new AppError(400, 'nextDueDate cannot be before startDate');
  }
}

/**
 * Validates optional categoryId ownership, unarchived status (when assigned or
 * changed), and EXPENSE type compatibility.
 */
async function validateRecurringCategory(
  prisma,
  userId,
  categoryId,
  categoryChanged = true
) {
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
    throw new AppError(
      400,
      'Cannot assign an archived category to a recurring expense'
    );
  }

  if (category.type !== 'EXPENSE') {
    throw new AppError(
      400,
      'Recurring expenses can only be assigned to EXPENSE categories'
    );
  }
}

/**
 * Lists recurring expenses belonging exclusively to req.user.id with optional
 * frequency, isActive, and categoryId filters.
 */
async function listRecurringExpenses(
  userId,
  { frequency, isActive, categoryId } = {}
) {
  const prisma = getPrismaClient();
  const where = { userId };

  if (frequency !== undefined) {
    where.frequency = frequency;
  }
  if (isActive !== undefined) {
    where.isActive = isActive;
  }
  if (categoryId !== undefined) {
    where.categoryId = categoryId;
  }

  const rows = await prisma.recurringExpense.findMany({
    where,
    select: RECURRING_EXPENSE_SELECT,
    orderBy: [{ isActive: 'desc' }, { nextDueDate: 'asc' }, { title: 'asc' }],
  });

  return rows.map(serializeRecurringExpense);
}

/**
 * Retrieves one recurring expense strictly scoped by composite [id, userId].
 */
async function getRecurringExpenseById(userId, recurringExpenseId) {
  const prisma = getPrismaClient();
  const item = await prisma.recurringExpense.findUnique({
    where: { id_userId: { id: recurringExpenseId, userId } },
    select: RECURRING_EXPENSE_SELECT,
  });

  if (!item) {
    throw new AppError(404, 'Recurring expense not found');
  }

  return serializeRecurringExpense(item);
}

/**
 * Creates a validated recurring expense for req.user.id.
 */
async function createRecurringExpense(user, input) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const currency = input.currency || user.baseCurrency;
  const categoryId = input.categoryId === undefined ? null : input.categoryId;
  const nextDueDateStr = input.nextDueDate || input.startDate;
  const endDateStr = input.endDate === undefined ? null : input.endDate;

  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP
  );
  if (!amount.gt(0)) {
    throw new AppError(400, 'amount must be greater than 0');
  }

  assertValidScheduleDates({
    startDateStr: input.startDate,
    endDateStr,
    nextDueDateStr,
  });

  await validateRecurringCategory(prisma, userId, categoryId, true);

  const created = await prisma.recurringExpense.create({
    data: {
      userId,
      categoryId,
      title: input.title,
      description: input.description === undefined ? null : input.description,
      amount,
      currency,
      frequency: input.frequency,
      startDate: parseUtcDate(input.startDate),
      endDate: endDateStr ? parseUtcDate(endDateStr) : null,
      nextDueDate: parseUtcDate(nextDueDateStr),
      isActive: input.isActive,
    },
    select: RECURRING_EXPENSE_SELECT,
  });

  return serializeRecurringExpense(created);
}

/**
 * Partially updates an owned recurring expense, revalidating the complete
 * resulting state (amount, date ordering, and changed category ownership/type).
 */
async function updateRecurringExpense(userId, recurringExpenseId, patch) {
  const prisma = getPrismaClient();
  const existing = await prisma.recurringExpense.findUnique({
    where: { id_userId: { id: recurringExpenseId, userId } },
    select: RECURRING_EXPENSE_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Recurring expense not found');
  }

  const nextStartDateStr =
    patch.startDate !== undefined
      ? patch.startDate
      : formatDateOnly(existing.startDate);
  const nextEndDateStr =
    patch.endDate !== undefined
      ? patch.endDate
      : formatDateOnly(existing.endDate);
  const nextNextDueDateStr =
    patch.nextDueDate !== undefined
      ? patch.nextDueDate
      : formatDateOnly(existing.nextDueDate);

  assertValidScheduleDates({
    startDateStr: nextStartDateStr,
    endDateStr: nextEndDateStr,
    nextDueDateStr: nextNextDueDateStr,
  });

  const nextAmount =
    patch.amount !== undefined
      ? new Prisma.Decimal(patch.amount).toDecimalPlaces(
          2,
          Prisma.Decimal.ROUND_HALF_UP
        )
      : existing.amount;

  if (!nextAmount.gt(0)) {
    throw new AppError(400, 'amount must be greater than 0');
  }

  const nextCategoryId =
    patch.categoryId !== undefined ? patch.categoryId : existing.categoryId;
  const categoryChanged =
    patch.categoryId !== undefined && patch.categoryId !== existing.categoryId;

  await validateRecurringCategory(prisma, userId, nextCategoryId, categoryChanged);

  const updated = await prisma.recurringExpense.update({
    where: { id_userId: { id: recurringExpenseId, userId } },
    data: {
      title: patch.title !== undefined ? patch.title : existing.title,
      description:
        patch.description !== undefined ? patch.description : existing.description,
      amount: nextAmount,
      currency:
        patch.currency !== undefined ? patch.currency : existing.currency,
      frequency:
        patch.frequency !== undefined ? patch.frequency : existing.frequency,
      startDate: parseUtcDate(nextStartDateStr),
      endDate: nextEndDateStr ? parseUtcDate(nextEndDateStr) : null,
      nextDueDate: parseUtcDate(nextNextDueDateStr),
      categoryId: nextCategoryId,
      isActive:
        patch.isActive !== undefined ? patch.isActive : existing.isActive,
    },
    select: RECURRING_EXPENSE_SELECT,
  });

  return serializeRecurringExpense(updated);
}

/**
 * Deletes an owned recurring expense following the history-preservation policy:
 * - If linked transactions exist: deactivates (isActive = false) without altering
 *   or deleting any linked transactions.
 * - If no linked transactions exist: physically deletes the recurring expense.
 * - Safely handles concurrent link (P2003 -> deactivate) and concurrent delete (P2025 -> 404).
 */
async function deleteRecurringExpense(userId, recurringExpenseId) {
  const prisma = getPrismaClient();
  const existing = await prisma.recurringExpense.findUnique({
    where: { id_userId: { id: recurringExpenseId, userId } },
    select: RECURRING_EXPENSE_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Recurring expense not found');
  }

  const linkedTransactionCount = await prisma.transaction.count({
    where: { userId, recurringExpenseId },
  });

  if (linkedTransactionCount > 0) {
    const deactivated = await prisma.recurringExpense.update({
      where: { id_userId: { id: recurringExpenseId, userId } },
      data: { isActive: false },
      select: RECURRING_EXPENSE_SELECT,
    });

    return {
      action: 'deactivated',
      recurringExpense: serializeRecurringExpense(deactivated),
    };
  }

  try {
    await prisma.recurringExpense.delete({
      where: { id_userId: { id: recurringExpenseId, userId } },
    });

    return {
      action: 'deleted',
      recurringExpense: serializeRecurringExpense(existing),
    };
  } catch (err) {
    // Only deactivate on the expected linked-transaction FK conflict
    if (err && err.code === 'P2003') {
      const fkHint = String(
        (err.meta && (err.meta.field_name || err.meta.constraint)) || ''
      );
      const isExpectedTxFk =
        fkHint.includes('transactions_recurring_expense_id') ||
        (await prisma.transaction.count({
          where: { userId, recurringExpenseId },
        })) > 0;

      if (isExpectedTxFk) {
        const deactivated = await prisma.recurringExpense.update({
          where: { id_userId: { id: recurringExpenseId, userId } },
          data: { isActive: false },
          select: RECURRING_EXPENSE_SELECT,
        });

        return {
          action: 'deactivated',
          recurringExpense: serializeRecurringExpense(deactivated),
        };
      }
    }

    // Concurrent DELETE already removed the unused record -> return clean 404
    if (err && err.code === 'P2025') {
      throw new AppError(404, 'Recurring expense not found');
    }

    throw err;
  }
}

module.exports = {
  listRecurringExpenses,
  getRecurringExpenseById,
  createRecurringExpense,
  updateRecurringExpense,
  deleteRecurringExpense,
};
