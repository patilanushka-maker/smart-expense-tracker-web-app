const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../config/db');

function parseUtcDate(dateStr) {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function parseUtcNextDayStart(dateStr) {
  const [year, month, day] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(year, month - 1, day + 1));
}

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the current UTC calendar month range [YYYY-MM-01, YYYY-MM-lastDay].
 */
function getCurrentUtcMonthRange() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const monthIndex = now.getUTCMonth();
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    startDate: formatUtcDate(start),
    endDate: formatUtcDate(end),
  };
}

/**
 * Resolves startDate/endDate query params, defaulting to the current UTC
 * calendar month when both are omitted.
 */
function resolveDateRange(startDate, endDate) {
  if (startDate && endDate) {
    return {
      startDate,
      endDate,
      startUtc: parseUtcDate(startDate),
      endExclusiveUtc: parseUtcNextDayStart(endDate),
    };
  }

  const fallback = getCurrentUtcMonthRange();
  return {
    startDate: fallback.startDate,
    endDate: fallback.endDate,
    startUtc: parseUtcDate(fallback.startDate),
    endExclusiveUtc: parseUtcNextDayStart(fallback.endDate),
  };
}

/**
 * Builds the ordered list of calendar-month buckets from startDate..endDate.
 */
function buildMonthBuckets(startDateStr, endDateStr) {
  const [startYear, startMonth] = startDateStr
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  const [endYear, endMonth] = endDateStr
    .split('-')
    .map((n) => Number.parseInt(n, 10));

  const buckets = [];
  let y = startYear;
  let m = startMonth;
  while (y < endYear || (y === endYear && m <= endMonth)) {
    const label = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
    buckets.push({ year: y, month: m, label });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return buckets;
}

function toDecimal(val) {
  if (val === null || val === undefined) {
    return new Prisma.Decimal(0);
  }
  return new Prisma.Decimal(val);
}

/**
 * GET /api/reports/summary
 * Aggregates overall income, expenses, net cashflow, savings rate, counts,
 * and excluded-by-currency details using parameterized PostgreSQL NUMERIC SQL
 * and Prisma.Decimal.
 */
async function getSummaryReport(user, query = {}) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const currency = query.currency || user.baseCurrency;
  const { startDate, endDate, startUtc, endExclusiveUtc } = resolveDateRange(
    query.startDate,
    query.endDate
  );

  // Parameterized SQL aggregation matching Budget API currency eligibility rules
  const [aggRows, excludedRows] = await Promise.all([
    prisma.$queryRaw`
      WITH scoped AS (
        SELECT
          t."type",
          CASE
            WHEN t."original_currency" = ${currency}::"CurrencyCode" THEN t."original_amount"
            WHEN t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL THEN t."converted_amount"
            ELSE NULL
          END AS eligible_amount
        FROM "transactions" t
        WHERE t."user_id" = ${userId}::uuid
          AND t."transaction_date" >= ${startUtc}::date
          AND t."transaction_date" < ${endExclusiveUtc}::date
      )
      SELECT
        COALESCE(SUM(CASE WHEN "type" = 'INCOME' AND eligible_amount IS NOT NULL THEN eligible_amount ELSE 0 END), 0)::text AS total_income,
        COALESCE(SUM(CASE WHEN "type" = 'EXPENSE' AND eligible_amount IS NOT NULL THEN eligible_amount ELSE 0 END), 0)::text AS total_expense,
        COUNT(*) FILTER (WHERE "type" = 'INCOME' AND eligible_amount IS NOT NULL)::int AS income_count,
        COUNT(*) FILTER (WHERE "type" = 'EXPENSE' AND eligible_amount IS NOT NULL)::int AS expense_count,
        COUNT(*) FILTER (WHERE eligible_amount IS NULL)::int AS excluded_count
      FROM scoped;
    `,
    prisma.$queryRaw`
      SELECT
        t."original_currency"::text AS currency,
        COUNT(*) FILTER (WHERE t."type" = 'INCOME')::int AS income_count,
        COUNT(*) FILTER (WHERE t."type" = 'EXPENSE')::int AS expense_count,
        COALESCE(SUM(CASE WHEN t."type" = 'INCOME' THEN t."original_amount" ELSE 0 END), 0)::text AS total_income_original,
        COALESCE(SUM(CASE WHEN t."type" = 'EXPENSE' THEN t."original_amount" ELSE 0 END), 0)::text AS total_expense_original
      FROM "transactions" t
      WHERE t."user_id" = ${userId}::uuid
        AND t."transaction_date" >= ${startUtc}::date
        AND t."transaction_date" < ${endExclusiveUtc}::date
        AND NOT (
          t."original_currency" = ${currency}::"CurrencyCode"
          OR (t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL)
        )
      GROUP BY t."original_currency"
      ORDER BY t."original_currency"::text ASC;
    `,
  ]);

  const row = aggRows[0] || {
    total_income: '0',
    total_expense: '0',
    income_count: 0,
    expense_count: 0,
    excluded_count: 0,
  };

  const totalIncome = toDecimal(row.total_income).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const totalExpense = toDecimal(row.total_expense).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const netCashflow = totalIncome.minus(totalExpense).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const savingsRatePercent = totalIncome.lte(0)
    ? null
    : netCashflow
        .mul(100)
        .div(totalIncome)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        .toFixed(2);

  const incomeTransactions = Number(row.income_count) || 0;
  const expenseTransactions = Number(row.expense_count) || 0;
  const excludedUnconvertedCount = Number(row.excluded_count) || 0;

  return {
    currency,
    period: { startDate, endDate },
    totals: {
      totalIncome: totalIncome.toFixed(2),
      totalExpense: totalExpense.toFixed(2),
      netCashflow: netCashflow.toFixed(2),
      savingsRatePercent,
    },
    counts: {
      totalEligibleTransactions: incomeTransactions + expenseTransactions,
      incomeTransactions,
      expenseTransactions,
      excludedUnconvertedCount,
    },
    excludedByCurrency: excludedRows.map((ex) => ({
      currency: ex.currency,
      incomeCount: Number(ex.income_count) || 0,
      expenseCount: Number(ex.expense_count) || 0,
      totalIncomeOriginal: toDecimal(ex.total_income_original).toFixed(2),
      totalExpenseOriginal: toDecimal(ex.total_expense_original).toFixed(2),
    })),
  };
}

/**
 * GET /api/reports/by-category
 * Aggregates eligible EXPENSE (default) or INCOME transactions by category,
 * preserving archived categories and surfacing an explicit "Uncategorized" bucket.
 */
async function getByCategoryReport(user, query = {}) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const currency = query.currency || user.baseCurrency;
  const type = query.type || 'EXPENSE';
  const { startDate, endDate, startUtc, endExclusiveUtc } = resolveDateRange(
    query.startDate,
    query.endDate
  );

  const [categoryRows, excludedRows] = await Promise.all([
    prisma.$queryRaw`
      WITH scoped AS (
        SELECT
          t."category_id",
          CASE
            WHEN t."original_currency" = ${currency}::"CurrencyCode" THEN t."original_amount"
            WHEN t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL THEN t."converted_amount"
            ELSE NULL
          END AS eligible_amount
        FROM "transactions" t
        WHERE t."user_id" = ${userId}::uuid
          AND t."type" = ${type}::"TransactionType"
          AND t."transaction_date" >= ${startUtc}::date
          AND t."transaction_date" < ${endExclusiveUtc}::date
      )
      SELECT
        s."category_id" AS category_id,
        c."name" AS category_name,
        c."color" AS category_color,
        c."icon" AS category_icon,
        COALESCE(c."is_archived", false) AS is_archived,
        SUM(s.eligible_amount)::text AS total_amount,
        COUNT(*)::int AS transaction_count
      FROM scoped s
      LEFT JOIN "categories" c
        ON c."id" = s."category_id" AND c."user_id" = ${userId}::uuid
      WHERE s.eligible_amount IS NOT NULL
      GROUP BY s."category_id", c."name", c."color", c."icon", c."is_archived";
    `,
    prisma.$queryRaw`
      SELECT
        t."original_currency"::text AS currency,
        COUNT(*)::int AS transaction_count,
        COALESCE(SUM(t."original_amount"), 0)::text AS total_original_amount
      FROM "transactions" t
      WHERE t."user_id" = ${userId}::uuid
        AND t."type" = ${type}::"TransactionType"
        AND t."transaction_date" >= ${startUtc}::date
        AND t."transaction_date" < ${endExclusiveUtc}::date
        AND NOT (
          t."original_currency" = ${currency}::"CurrencyCode"
          OR (t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL)
        )
      GROUP BY t."original_currency"
      ORDER BY t."original_currency"::text ASC;
    `,
  ]);

  let grandTotal = new Prisma.Decimal(0);
  let totalTransactionCount = 0;

  const parsedCategories = categoryRows.map((r) => {
    const amount = toDecimal(r.total_amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const count = Number(r.transaction_count) || 0;
    grandTotal = grandTotal.plus(amount);
    totalTransactionCount += count;

    return {
      categoryId: r.category_id || null,
      name: r.category_id ? r.category_name : 'Uncategorized',
      color: r.category_id ? r.category_color : null,
      icon: r.category_id ? r.category_icon : null,
      isArchived: r.category_id ? Boolean(r.is_archived) : false,
      amountDecimal: amount,
      transactionCount: count,
    };
  });

  // Sort descending by exact Prisma.Decimal amount, then by name ascending
  parsedCategories.sort((a, b) => {
    const cmp = b.amountDecimal.comparedTo(a.amountDecimal);
    if (cmp !== 0) return cmp;
    if (a.categoryId === null && b.categoryId !== null) return 1;
    if (a.categoryId !== null && b.categoryId === null) return -1;
    return a.name.localeCompare(b.name);
  });

  const categories = parsedCategories.map((c) => {
    // Return null share when overall total <= 0 or category net total <= 0
    // (preserving signed totals so category sums always reconcile to totalAmount)
    const percentageOfTotal =
      grandTotal.lte(0) || c.amountDecimal.lte(0)
        ? null
        : c.amountDecimal
            .mul(100)
            .div(grandTotal)
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
            .toFixed(2);

    return {
      categoryId: c.categoryId,
      name: c.name,
      color: c.color,
      icon: c.icon,
      isArchived: c.isArchived,
      totalAmount: c.amountDecimal.toFixed(2),
      transactionCount: c.transactionCount,
      percentageOfTotal,
    };
  });

  const excludedByCurrency = excludedRows.map((ex) => ({
    currency: ex.currency,
    transactionCount: Number(ex.transaction_count) || 0,
    totalOriginalAmount: toDecimal(ex.total_original_amount).toFixed(2),
  }));

  const excludedUnconvertedCount = excludedByCurrency.reduce(
    (sum, item) => sum + item.transactionCount,
    0
  );

  return {
    currency,
    type,
    period: { startDate, endDate },
    totalAmount: grandTotal.toFixed(2),
    totalTransactionCount,
    excludedUnconvertedCount,
    excludedByCurrency,
    categories,
  };
}

/**
 * GET /api/reports/monthly-trend
 * Returns zero-filled calendar-month buckets for a calendar year (default:
 * current UTC year) or a custom date range (up to 24 calendar months).
 */
async function getMonthlyTrendReport(user, query = {}) {
  const prisma = getPrismaClient();
  const userId = user.id;
  const currency = query.currency || user.baseCurrency;

  let startDate;
  let endDate;
  if (query.startDate && query.endDate) {
    startDate = query.startDate;
    endDate = query.endDate;
  } else {
    const targetYear = query.year || new Date().getUTCFullYear();
    startDate = `${String(targetYear).padStart(4, '0')}-01-01`;
    endDate = `${String(targetYear).padStart(4, '0')}-12-31`;
  }

  const startUtc = parseUtcDate(startDate);
  const endExclusiveUtc = parseUtcNextDayStart(endDate);

  const [monthRows, excludedRows] = await Promise.all([
    prisma.$queryRaw`
      WITH scoped AS (
        SELECT
          EXTRACT(YEAR FROM t."transaction_date")::int AS tx_year,
          EXTRACT(MONTH FROM t."transaction_date")::int AS tx_month,
          t."type",
          CASE
            WHEN t."original_currency" = ${currency}::"CurrencyCode" THEN t."original_amount"
            WHEN t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL THEN t."converted_amount"
            ELSE NULL
          END AS eligible_amount
        FROM "transactions" t
        WHERE t."user_id" = ${userId}::uuid
          AND t."transaction_date" >= ${startUtc}::date
          AND t."transaction_date" < ${endExclusiveUtc}::date
      )
      SELECT
        tx_year,
        tx_month,
        COALESCE(SUM(CASE WHEN "type" = 'INCOME' AND eligible_amount IS NOT NULL THEN eligible_amount ELSE 0 END), 0)::text AS total_income,
        COALESCE(SUM(CASE WHEN "type" = 'EXPENSE' AND eligible_amount IS NOT NULL THEN eligible_amount ELSE 0 END), 0)::text AS total_expense,
        COUNT(*) FILTER (WHERE eligible_amount IS NOT NULL)::int AS eligible_count,
        COUNT(*) FILTER (WHERE eligible_amount IS NULL)::int AS excluded_count
      FROM scoped
      GROUP BY tx_year, tx_month
      ORDER BY tx_year ASC, tx_month ASC;
    `,
    prisma.$queryRaw`
      SELECT
        t."original_currency"::text AS currency,
        COUNT(*) FILTER (WHERE t."type" = 'INCOME')::int AS income_count,
        COUNT(*) FILTER (WHERE t."type" = 'EXPENSE')::int AS expense_count,
        COALESCE(SUM(CASE WHEN t."type" = 'INCOME' THEN t."original_amount" ELSE 0 END), 0)::text AS total_income_original,
        COALESCE(SUM(CASE WHEN t."type" = 'EXPENSE' THEN t."original_amount" ELSE 0 END), 0)::text AS total_expense_original
      FROM "transactions" t
      WHERE t."user_id" = ${userId}::uuid
        AND t."transaction_date" >= ${startUtc}::date
        AND t."transaction_date" < ${endExclusiveUtc}::date
        AND NOT (
          t."original_currency" = ${currency}::"CurrencyCode"
          OR (t."base_currency" = ${currency}::"CurrencyCode" AND t."converted_amount" IS NOT NULL)
        )
      GROUP BY t."original_currency"
      ORDER BY t."original_currency"::text ASC;
    `,
  ]);

  const byKey = new Map();
  for (const r of monthRows) {
    const key = `${r.tx_year}-${r.tx_month}`;
    byKey.set(key, r);
  }

  let totalIncomeAll = new Prisma.Decimal(0);
  let totalExpenseAll = new Prisma.Decimal(0);
  let totalExcludedAll = 0;

  const months = buildMonthBuckets(startDate, endDate).map(({ year, month, label }) => {
    const hit = byKey.get(`${year}-${month}`);
    const income = hit
      ? toDecimal(hit.total_income).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : new Prisma.Decimal(0);
    const expense = hit
      ? toDecimal(hit.total_expense).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : new Prisma.Decimal(0);
    const net = income.minus(expense).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const eligibleCount = hit ? Number(hit.eligible_count) || 0 : 0;
    const excludedCount = hit ? Number(hit.excluded_count) || 0 : 0;

    totalIncomeAll = totalIncomeAll.plus(income);
    totalExpenseAll = totalExpenseAll.plus(expense);
    totalExcludedAll += excludedCount;

    return {
      year,
      month,
      label,
      totalIncome: income.toFixed(2),
      totalExpense: expense.toFixed(2),
      netCashflow: net.toFixed(2),
      transactionCount: eligibleCount,
      excludedUnconvertedCount: excludedCount,
    };
  });

  return {
    currency,
    period: { startDate, endDate },
    totals: {
      totalIncome: totalIncomeAll.toFixed(2),
      totalExpense: totalExpenseAll.toFixed(2),
      netCashflow: totalIncomeAll.minus(totalExpenseAll).toFixed(2),
    },
    excludedUnconvertedCount: totalExcludedAll,
    excludedByCurrency: excludedRows.map((ex) => ({
      currency: ex.currency,
      incomeCount: Number(ex.income_count) || 0,
      expenseCount: Number(ex.expense_count) || 0,
      totalIncomeOriginal: toDecimal(ex.total_income_original).toFixed(2),
      totalExpenseOriginal: toDecimal(ex.total_expense_original).toFixed(2),
    })),
    months,
  };
}

module.exports = {
  getSummaryReport,
  getByCategoryReport,
  getMonthlyTrendReport,
};
