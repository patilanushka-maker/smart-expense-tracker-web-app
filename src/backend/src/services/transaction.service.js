const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');

const TRANSACTION_SELECT = {
  id: true,
  categoryId: true,
  recurringExpenseId: true,
  parentTransactionId: true,
  type: true,
  kind: true,
  originalAmount: true,
  originalCurrency: true,
  baseCurrency: true,
  convertedAmount: true,
  exchangeRate: true,
  exchangeRateDate: true,
  transactionDate: true,
  description: true,
  notes: true,
  paymentMethod: true,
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

/**
 * Parses a validated YYYY-MM-DD string into UTC midnight (start of calendar day).
 * @param {string} dateStr
 * @returns {Date}
 */
function parseUtcDate(dateStr) {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

/**
 * Computes UTC midnight of the day immediately following a validated YYYY-MM-DD
 * calendar date (used for half-open [startDate, dayAfterEndDate) range queries).
 * @param {string} dateStr
 * @returns {Date}
 */
function parseUtcNextDayStart(dateStr) {
  const [year, month, day] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(year, month - 1, day + 1));
}

/**
 * Formats a PostgreSQL DATE value as YYYY-MM-DD (or null).
 * @param {Date | null | undefined} value
 * @returns {string | null}
 */
function formatDateOnly(value) {
  if (!value) {
    return null;
  }
  return value.toISOString().slice(0, 10);
}

/**
 * Serializes a Prisma Transaction record into a safe API object with exact
 * decimal strings (never converting money or exchange rates to JS floats).
 */
function serializeTransaction(tx) {
  return {
    id: tx.id,
    categoryId: tx.categoryId,
    recurringExpenseId: tx.recurringExpenseId,
    parentTransactionId: tx.parentTransactionId,
    type: tx.type,
    kind: tx.kind,
    originalAmount: tx.originalAmount.toFixed(2),
    originalCurrency: tx.originalCurrency,
    baseCurrency: tx.baseCurrency,
    convertedAmount: tx.convertedAmount ? tx.convertedAmount.toFixed(2) : null,
    exchangeRate: tx.exchangeRate ? tx.exchangeRate.toFixed(8) : null,
    exchangeRateDate: formatDateOnly(tx.exchangeRateDate),
    transactionDate: formatDateOnly(tx.transactionDate),
    description: tx.description,
    notes: tx.notes,
    paymentMethod: tx.paymentMethod,
    category: tx.category || null,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

/**
 * Validates transaction kind/type/sign rules and computes exact Prisma.Decimal
 * conversion values without ever using JavaScript floating-point math or
 * inventing exchange rates.
 */
function resolveFinancialFields({
  type,
  kind,
  originalAmountStr,
  originalCurrency,
  baseCurrency,
  exchangeRateStr,
  convertedAmountStr,
  exchangeRateDateStr,
}) {
  const originalAmount = new Prisma.Decimal(originalAmountStr).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP
  );

  // 1. Validate kind & sign rules matching PostgreSQL CHECK constraints
  if (kind === 'STANDARD' && !originalAmount.gt(0)) {
    throw new AppError(
      400,
      'Standard transactions must have a positive originalAmount'
    );
  }

  if (kind === 'REFUND' && (type !== 'EXPENSE' || !originalAmount.lt(0))) {
    throw new AppError(
      400,
      'Refund transactions must have type EXPENSE and a negative originalAmount'
    );
  }

  if (kind === 'ADJUSTMENT' && originalAmount.isZero()) {
    throw new AppError(
      400,
      'Adjustment transactions must have a non-zero originalAmount'
    );
  }

  // 2. Validate currency & exchange rate rules (never invent or default FX rate to 1 across currencies)
  const sameCurrency = originalCurrency === baseCurrency;

  if (sameCurrency) {
    if (exchangeRateStr !== null && exchangeRateStr !== undefined) {
      const providedRate = new Prisma.Decimal(exchangeRateStr);
      if (!providedRate.eq(1)) {
        throw new AppError(
          400,
          'exchangeRate must be 1 (or omitted) when originalCurrency matches baseCurrency'
        );
      }
    }

    if (convertedAmountStr !== null && convertedAmountStr !== undefined) {
      const providedConverted = new Prisma.Decimal(convertedAmountStr);
      if (!providedConverted.eq(originalAmount)) {
        throw new AppError(
          400,
          'convertedAmount must equal originalAmount when originalCurrency matches baseCurrency'
        );
      }
    }

    return {
      originalAmount,
      originalCurrency,
      baseCurrency,
      exchangeRate: new Prisma.Decimal('1.00000000'),
      convertedAmount: originalAmount,
      exchangeRateDate: exchangeRateDateStr ? parseUtcDate(exchangeRateDateStr) : null,
    };
  }

  // Cross-currency handling: originalCurrency !== baseCurrency
  const hasExchangeRate = exchangeRateStr !== null && exchangeRateStr !== undefined;
  const hasConvertedAmount =
    convertedAmountStr !== null && convertedAmountStr !== undefined;

  if (!hasExchangeRate) {
    if (hasConvertedAmount) {
      throw new AppError(
        400,
        'convertedAmount cannot be provided without a valid exchangeRate'
      );
    }
    if (exchangeRateDateStr) {
      throw new AppError(
        400,
        'exchangeRateDate cannot be provided without a valid exchangeRate'
      );
    }

    return {
      originalAmount,
      originalCurrency,
      baseCurrency,
      exchangeRate: null,
      convertedAmount: null,
      exchangeRateDate: null,
    };
  }

  const exchangeRate = new Prisma.Decimal(exchangeRateStr).toDecimalPlaces(
    8,
    Prisma.Decimal.ROUND_HALF_UP
  );

  if (!exchangeRate.gt(0)) {
    throw new AppError(400, 'exchangeRate must be greater than 0');
  }

  const computedConverted = originalAmount
    .mul(exchangeRate)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  if (computedConverted.isZero()) {
    throw new AppError(
      400,
      'Converted amount rounds to 0.00; check originalAmount and exchangeRate'
    );
  }

  if (hasConvertedAmount) {
    const providedConverted = new Prisma.Decimal(convertedAmountStr).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP
    );
    if (!providedConverted.eq(computedConverted)) {
      throw new AppError(
        400,
        'convertedAmount does not match originalAmount multiplied by exchangeRate'
      );
    }
  }

  return {
    originalAmount,
    originalCurrency,
    baseCurrency,
    exchangeRate,
    convertedAmount: computedConverted,
    exchangeRateDate: exchangeRateDateStr ? parseUtcDate(exchangeRateDateStr) : null,
  };
}

/**
 * Acquires row-level PostgreSQL FOR UPDATE locks in deterministic UUID order
 * inside a Prisma interactive transaction to prevent concurrent refund over-allocation
 * and avoid deadlocks.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} userId
 * @param {Array<string | null | undefined>} transactionIds
 */
async function lockTransactionRows(tx, userId, transactionIds) {
  const uniqueSortedIds = [...new Set(transactionIds.filter(Boolean))].sort();
  if (uniqueSortedIds.length === 0) {
    return;
  }

  await tx.$queryRaw`
    SELECT "id"
    FROM "transactions"
    WHERE "user_id" = ${userId}::uuid
      AND "id" = ANY(${uniqueSortedIds}::uuid[])
    ORDER BY "id" ASC
    FOR UPDATE;
  `;
}

/**
 * Validates that cumulative refunds on a parent expense do not exceed the
 * parent's refundable amount using Prisma.Decimal only.
 *
 * Currency comparison rules:
 * - If all refunds share the parent's originalCurrency, compare directly in originalCurrency.
 * - If any refund uses a different originalCurrency, both the parent and every refund
 *   must share the same baseCurrency and have valid non-null convertedAmount values;
 *   otherwise reject rather than comparing incompatible currencies.
 */
function assertRefundTotalsWithinParent(parent, refundList) {
  if (parent.type !== 'EXPENSE' || parent.kind !== 'STANDARD') {
    throw new AppError(
      400,
      'Refund transactions must reference a STANDARD EXPENSE parent transaction'
    );
  }

  if (!refundList || refundList.length === 0) {
    return;
  }

  const allSameOriginalCurrency = refundList.every(
    (r) => r.originalCurrency === parent.originalCurrency
  );

  if (allSameOriginalCurrency) {
    const totalRefunded = refundList.reduce(
      (sum, r) => sum.plus(r.originalAmount.abs()),
      new Prisma.Decimal(0)
    );

    if (totalRefunded.gt(parent.originalAmount)) {
      throw new AppError(
        400,
        'Cumulative refund amount exceeds the parent expense refundable amount'
      );
    }
    return;
  }

  const allConvertibleInSharedBase =
    parent.convertedAmount !== null &&
    refundList.every(
      (r) =>
        r.baseCurrency === parent.baseCurrency && r.convertedAmount !== null
    );

  if (!allConvertibleInSharedBase) {
    throw new AppError(
      400,
      'Cannot validate refunds across different currencies without valid converted amounts in a shared baseCurrency'
    );
  }

  const totalRefundedBase = refundList.reduce(
    (sum, r) => sum.plus(r.convertedAmount.abs()),
    new Prisma.Decimal(0)
  );

  if (totalRefundedBase.gt(parent.convertedAmount)) {
    throw new AppError(
      400,
      'Cumulative converted refund amount exceeds the parent expense refundable amount'
    );
  }
}

/**
 * Validates ownership and domain compatibility of optional related records
 * (categoryId, recurringExpenseId, parentTransactionId), strictly scoped to userId.
 */
async function validateReferences(
  prisma,
  userId,
  {
    transactionId = null,
    type,
    kind,
    categoryId,
    categoryChanged = true,
    recurringExpenseId,
    recurringExpenseChanged = true,
    parentTransactionId,
  }
) {
  if (kind === 'REFUND' && !parentTransactionId) {
    throw new AppError(
      400,
      'Refund transactions must reference a valid parent expense transaction'
    );
  }

  if (categoryId) {
    const category = await prisma.category.findUnique({
      where: { id_userId: { id: categoryId, userId } },
      select: { id: true, type: true, isArchived: true },
    });

    if (!category) {
      throw new AppError(404, 'Category not found');
    }

    if (categoryChanged && category.isArchived) {
      throw new AppError(400, 'Cannot assign an archived category to a transaction');
    }

    if (category.type !== type) {
      throw new AppError(400, 'Category type must match transaction type');
    }
  }

  if (recurringExpenseId) {
    if (type !== 'EXPENSE') {
      throw new AppError(
        400,
        'recurringExpenseId can only be linked to EXPENSE transactions'
      );
    }

    const recurring = await prisma.recurringExpense.findUnique({
      where: { id_userId: { id: recurringExpenseId, userId } },
      select: { id: true, isActive: true },
    });

    if (!recurring) {
      throw new AppError(404, 'Recurring expense not found');
    }

    if (recurringExpenseChanged && !recurring.isActive) {
      throw new AppError(
        400,
        'Cannot link a transaction to an inactive recurring expense'
      );
    }
  }

  if (parentTransactionId) {
    if (transactionId && parentTransactionId === transactionId) {
      throw new AppError(
        400,
        'A transaction cannot reference itself as parentTransactionId'
      );
    }

    const parentTx = await prisma.transaction.findUnique({
      where: { id_userId: { id: parentTransactionId, userId } },
      select: {
        id: true,
        type: true,
        kind: true,
        originalAmount: true,
        originalCurrency: true,
        baseCurrency: true,
        convertedAmount: true,
      },
    });

    if (!parentTx) {
      throw new AppError(404, 'Parent transaction not found');
    }

    if (kind === 'REFUND' && (parentTx.type !== 'EXPENSE' || parentTx.kind !== 'STANDARD')) {
      throw new AppError(
        400,
        'Refund transactions must reference a STANDARD EXPENSE parent transaction'
      );
    }

    return parentTx;
  }

  return null;
}

/**
 * Lists transactions belonging exclusively to req.user.id with pagination,
 * date sorting, and optional type/kind/category/date-range filters.
 */
async function listTransactions(
  userId,
  { page = 1, limit = 20, sortOrder = 'desc', type, kind, categoryId, startDate, endDate } = {}
) {
  const prisma = getPrismaClient();
  const where = { userId };

  if (type) {
    where.type = type;
  }

  if (kind) {
    where.kind = kind;
  }

  if (categoryId) {
    where.categoryId = categoryId;
  }

  if (startDate || endDate) {
    where.transactionDate = {};
    if (startDate) {
      where.transactionDate.gte = parseUtcDate(startDate);
    }
    if (endDate) {
      // Half-open UTC interval: [startDate 00:00:00.000Z, dayAfterEndDate 00:00:00.000Z)
      where.transactionDate.lt = parseUtcNextDayStart(endDate);
    }
  }

  const skip = (page - 1) * limit;

  const [total, rows] = await Promise.all([
    prisma.transaction.count({ where }),
    prisma.transaction.findMany({
      where,
      select: TRANSACTION_SELECT,
      orderBy: [{ transactionDate: sortOrder }, { createdAt: sortOrder }],
      skip,
      take: limit,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    transactions: rows.map(serializeTransaction),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}

/**
 * Fetches a single transaction strictly scoped by (id, userId).
 */
async function getTransactionById(userId, transactionId) {
  const prisma = getPrismaClient();
  const tx = await prisma.transaction.findUnique({
    where: { id_userId: { id: transactionId, userId } },
    select: TRANSACTION_SELECT,
  });

  if (!tx) {
    throw new AppError(404, 'Transaction not found');
  }

  return serializeTransaction(tx);
}

/**
 * Creates a validated transaction for the authenticated user.
 * Refunds run inside a PostgreSQL transaction with a FOR UPDATE row lock on
 * the parent expense so concurrent refund requests cannot exceed the refundable amount.
 */
async function createTransaction(user, input) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const baseCurrency = input.baseCurrency || user.baseCurrency;
  const originalCurrency = input.originalCurrency || baseCurrency;

  const financial = resolveFinancialFields({
    type: input.type,
    kind: input.kind,
    originalAmountStr: input.originalAmount,
    originalCurrency,
    baseCurrency,
    exchangeRateStr: input.exchangeRate,
    convertedAmountStr: input.convertedAmount,
    exchangeRateDateStr: input.exchangeRateDate,
  });

  if (input.kind === 'REFUND') {
    if (!input.parentTransactionId) {
      throw new AppError(
        400,
        'Refund transactions must reference a valid parent expense transaction'
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      await lockTransactionRows(tx, userId, [input.parentTransactionId]);

      const parentTx = await validateReferences(tx, userId, {
        type: input.type,
        kind: input.kind,
        categoryId: input.categoryId || null,
        categoryChanged: true,
        recurringExpenseId: input.recurringExpenseId || null,
        parentTransactionId: input.parentTransactionId,
      });

      const existingRefunds = await tx.transaction.findMany({
        where: {
          userId,
          parentTransactionId: input.parentTransactionId,
          kind: 'REFUND',
        },
        select: {
          originalAmount: true,
          originalCurrency: true,
          baseCurrency: true,
          convertedAmount: true,
        },
      });

      assertRefundTotalsWithinParent(parentTx, [...existingRefunds, financial]);

      return tx.transaction.create({
        data: {
          userId,
          type: input.type,
          kind: input.kind,
          originalAmount: financial.originalAmount,
          originalCurrency: financial.originalCurrency,
          baseCurrency: financial.baseCurrency,
          convertedAmount: financial.convertedAmount,
          exchangeRate: financial.exchangeRate,
          exchangeRateDate: financial.exchangeRateDate,
          transactionDate: parseUtcDate(input.transactionDate),
          description: input.description,
          notes: input.notes === undefined ? null : input.notes,
          paymentMethod: input.paymentMethod === undefined ? null : input.paymentMethod,
          categoryId: input.categoryId === undefined ? null : input.categoryId,
          recurringExpenseId:
            input.recurringExpenseId === undefined ? null : input.recurringExpenseId,
          parentTransactionId: input.parentTransactionId,
        },
        select: TRANSACTION_SELECT,
      });
    });

    return serializeTransaction(created);
  }

  await validateReferences(prisma, userId, {
    type: input.type,
    kind: input.kind,
    categoryId: input.categoryId || null,
    categoryChanged: true,
    recurringExpenseId: input.recurringExpenseId || null,
    parentTransactionId: input.parentTransactionId || null,
  });

  const created = await prisma.transaction.create({
    data: {
      userId,
      type: input.type,
      kind: input.kind,
      originalAmount: financial.originalAmount,
      originalCurrency: financial.originalCurrency,
      baseCurrency: financial.baseCurrency,
      convertedAmount: financial.convertedAmount,
      exchangeRate: financial.exchangeRate,
      exchangeRateDate: financial.exchangeRateDate,
      transactionDate: parseUtcDate(input.transactionDate),
      description: input.description,
      notes: input.notes === undefined ? null : input.notes,
      paymentMethod: input.paymentMethod === undefined ? null : input.paymentMethod,
      categoryId: input.categoryId === undefined ? null : input.categoryId,
      recurringExpenseId:
        input.recurringExpenseId === undefined ? null : input.recurringExpenseId,
      parentTransactionId:
        input.parentTransactionId === undefined ? null : input.parentTransactionId,
    },
    select: TRANSACTION_SELECT,
  });

  return serializeTransaction(created);
}

/**
 * Partially updates an existing user-owned transaction inside a PostgreSQL
 * transaction with row locking, re-validating both cumulative refunds (if
 * updating a refund) and child-refund integrity (if updating a parent expense).
 */
async function updateTransaction(userId, transactionId, patch) {
  const prisma = getPrismaClient();

  const updated = await prisma.$transaction(async (tx) => {
    await lockTransactionRows(tx, userId, [
      transactionId,
      patch.parentTransactionId || null,
    ]);

    const existing = await tx.transaction.findUnique({
      where: { id_userId: { id: transactionId, userId } },
      select: TRANSACTION_SELECT,
    });

    if (!existing) {
      throw new AppError(404, 'Transaction not found');
    }

    const nextType = patch.type !== undefined ? patch.type : existing.type;
    const nextKind = patch.kind !== undefined ? patch.kind : existing.kind;
    const nextOriginalAmountStr =
      patch.originalAmount !== undefined
        ? patch.originalAmount
        : existing.originalAmount.toFixed(2);
    const nextOriginalCurrency =
      patch.originalCurrency !== undefined
        ? patch.originalCurrency
        : existing.originalCurrency;
    const nextBaseCurrency =
      patch.baseCurrency !== undefined ? patch.baseCurrency : existing.baseCurrency;

    // If currencies switch from same-currency to cross-currency without a new rate,
    // clear the old implicit rate=1 rather than falsely carrying over rate=1.
    const wasSameCurrency = existing.originalCurrency === existing.baseCurrency;
    const isNowSameCurrency = nextOriginalCurrency === nextBaseCurrency;

    let nextExchangeRateStr;
    if (patch.exchangeRate !== undefined) {
      nextExchangeRateStr = patch.exchangeRate;
    } else if (wasSameCurrency && !isNowSameCurrency) {
      nextExchangeRateStr = null;
    } else {
      nextExchangeRateStr = existing.exchangeRate
        ? existing.exchangeRate.toFixed(8)
        : null;
    }

    let nextConvertedAmountStr;
    if (patch.convertedAmount !== undefined) {
      nextConvertedAmountStr = patch.convertedAmount;
    } else if (
      patch.originalAmount !== undefined ||
      patch.originalCurrency !== undefined ||
      patch.baseCurrency !== undefined ||
      patch.exchangeRate !== undefined
    ) {
      nextConvertedAmountStr = null;
    } else {
      nextConvertedAmountStr = existing.convertedAmount
        ? existing.convertedAmount.toFixed(2)
        : null;
    }

    let nextExchangeRateDateStr;
    if (patch.exchangeRateDate !== undefined) {
      nextExchangeRateDateStr = patch.exchangeRateDate;
    } else if (nextExchangeRateStr === null) {
      nextExchangeRateDateStr = null;
    } else {
      nextExchangeRateDateStr = formatDateOnly(existing.exchangeRateDate);
    }

    const financial = resolveFinancialFields({
      type: nextType,
      kind: nextKind,
      originalAmountStr: nextOriginalAmountStr,
      originalCurrency: nextOriginalCurrency,
      baseCurrency: nextBaseCurrency,
      exchangeRateStr: nextExchangeRateStr,
      convertedAmountStr: nextConvertedAmountStr,
      exchangeRateDateStr: nextExchangeRateDateStr,
    });

    const nextCategoryId =
      patch.categoryId !== undefined ? patch.categoryId : existing.categoryId;
    const categoryChanged =
      patch.categoryId !== undefined && patch.categoryId !== existing.categoryId;
    const nextRecurringExpenseId =
      patch.recurringExpenseId !== undefined
        ? patch.recurringExpenseId
        : existing.recurringExpenseId;
    const recurringExpenseChanged =
      patch.recurringExpenseId !== undefined &&
      patch.recurringExpenseId !== existing.recurringExpenseId;
    const nextParentTransactionId =
      patch.parentTransactionId !== undefined
        ? patch.parentTransactionId
        : existing.parentTransactionId;

    // Lock the effective parent row if it was inherited from existing (not in patch)
    if (
      nextKind === 'REFUND' &&
      nextParentTransactionId &&
      nextParentTransactionId !== patch.parentTransactionId
    ) {
      await lockTransactionRows(tx, userId, [nextParentTransactionId]);
    }

    const parentTx = await validateReferences(tx, userId, {
      transactionId,
      type: nextType,
      kind: nextKind,
      categoryId: nextCategoryId,
      categoryChanged,
      recurringExpenseId: nextRecurringExpenseId,
      recurringExpenseChanged,
      parentTransactionId: nextParentTransactionId,
    });

    // 1. Protect child refunds if THIS transaction is a parent expense
    const existingChildRefunds = await tx.transaction.findMany({
      where: {
        userId,
        parentTransactionId: transactionId,
        kind: 'REFUND',
      },
      select: {
        originalAmount: true,
        originalCurrency: true,
        baseCurrency: true,
        convertedAmount: true,
      },
    });

    if (existingChildRefunds.length > 0) {
      if (nextType !== 'EXPENSE' || nextKind !== 'STANDARD') {
        throw new AppError(
          400,
          'Cannot change type or kind of an expense that has linked refunds'
        );
      }

      assertRefundTotalsWithinParent(
        {
          type: nextType,
          kind: nextKind,
          originalAmount: financial.originalAmount,
          originalCurrency: financial.originalCurrency,
          baseCurrency: financial.baseCurrency,
          convertedAmount: financial.convertedAmount,
        },
        existingChildRefunds
      );
    }

    // 2. Enforce cumulative refund cap if resulting transaction is a REFUND
    if (nextKind === 'REFUND') {
      const siblingRefunds = await tx.transaction.findMany({
        where: {
          userId,
          parentTransactionId: nextParentTransactionId,
          kind: 'REFUND',
          id: { not: transactionId },
        },
        select: {
          originalAmount: true,
          originalCurrency: true,
          baseCurrency: true,
          convertedAmount: true,
        },
      });

      assertRefundTotalsWithinParent(parentTx, [...siblingRefunds, financial]);
    }

    return tx.transaction.update({
      where: { id_userId: { id: transactionId, userId } },
      data: {
        type: nextType,
        kind: nextKind,
        originalAmount: financial.originalAmount,
        originalCurrency: financial.originalCurrency,
        baseCurrency: financial.baseCurrency,
        convertedAmount: financial.convertedAmount,
        exchangeRate: financial.exchangeRate,
        exchangeRateDate: financial.exchangeRateDate,
        transactionDate:
          patch.transactionDate !== undefined
            ? parseUtcDate(patch.transactionDate)
            : existing.transactionDate,
        description:
          patch.description !== undefined ? patch.description : existing.description,
        notes: patch.notes !== undefined ? patch.notes : existing.notes,
        paymentMethod:
          patch.paymentMethod !== undefined
            ? patch.paymentMethod
            : existing.paymentMethod,
        categoryId: nextCategoryId,
        recurringExpenseId: nextRecurringExpenseId,
        parentTransactionId: nextParentTransactionId,
      },
      select: TRANSACTION_SELECT,
    });
  });

  return serializeTransaction(updated);
}

/**
 * Deletes a user-owned transaction safely. Blocks deletion if child refund or
 * adjustment transactions reference it (respecting ON DELETE NO ACTION).
 */
async function deleteTransaction(userId, transactionId) {
  const prisma = getPrismaClient();
  const existing = await prisma.transaction.findUnique({
    where: { id_userId: { id: transactionId, userId } },
    select: TRANSACTION_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Transaction not found');
  }

  const childCount = await prisma.transaction.count({
    where: { userId, parentTransactionId: transactionId },
  });

  if (childCount > 0) {
    throw new AppError(
      409,
      'Cannot delete a transaction that has linked refund or adjustment transactions'
    );
  }

  try {
    await prisma.transaction.delete({
      where: { id_userId: { id: transactionId, userId } },
    });
    return serializeTransaction(existing);
  } catch (err) {
    if (err && err.code === 'P2003') {
      throw new AppError(
        409,
        'Cannot delete a transaction that is referenced by other records'
      );
    }
    throw err;
  }
}

module.exports = {
  listTransactions,
  getTransactionById,
  createTransaction,
  updateTransaction,
  deleteTransaction,
};
