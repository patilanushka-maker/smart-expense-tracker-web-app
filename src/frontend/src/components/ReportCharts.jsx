const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Validates a stored category hex color before applying it to inline styles.
 * @param {string | null | undefined} color
 * @returns {string | null}
 */
export function getSafeCategoryColor(color) {
  if (typeof color !== 'string') {
    return null;
  }
  const trimmed = color.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed : null;
}

/**
 * Formats an exact backend monetary string with its currency code using pure
 * string formatting (zero JavaScript floating-point math).
 */
export function formatReportMoney(amount, currency) {
  if (typeof amount !== 'string' || amount.trim() === '') {
    return '—';
  }
  const trimmedCurrency = typeof currency === 'string' ? currency.trim() : '';
  return trimmedCurrency
    ? `${amount.trim()} ${trimmedCurrency}`
    : amount.trim();
}

/**
 * Formats an exact backend percentage string without altering its value.
 * Returns "—" when null, undefined, or blank.
 */
export function formatReportPercent(percentStr) {
  if (typeof percentStr !== 'string' || percentStr.trim() === '') {
    return '—';
  }
  return `${percentStr.trim()}%`;
}

/**
 * Checks whether a decimal string represents a strictly negative amount (< 0)
 * using pure string inspection (no float arithmetic).
 */
export function isNegativeDecimalString(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.startsWith('-') && /[1-9]/.test(trimmed);
}

/**
 * Clamps a percentage string strictly for CSS horizontal bar width (0–100).
 * Never alters the backend percentage string displayed to the user.
 */
export function clampBarWidthPercent(percentStr) {
  if (percentStr === null || percentStr === undefined || percentStr === '') {
    return 0;
  }
  const numeric = Number(String(percentStr).trim());
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  if (numeric >= 100) {
    return 100;
  }
  return numeric;
}

/**
 * Converts a backend monetary string to a non-negative number strictly for
 * visual SVG bar height scaling. Negative or invalid amounts clamp safely to 0
 * so a negative value is never rendered as a misleading positive bar.
 */
export function parsePositiveVisualMetric(amountStr) {
  if (typeof amountStr !== 'string' || amountStr.trim() === '') {
    return 0;
  }
  const numeric = Number(amountStr.trim());
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return numeric;
}

/**
 * Computes safe visual bar heights (0–100%) for the 12-month SVG trend chart.
 * Underlying backend strings remain completely untouched.
 */
export function computeTrendChartBars(months = []) {
  const safeMonths = Array.isArray(months) ? months : [];
  let maxScale = 0;

  for (const m of safeMonths) {
    const inc = parsePositiveVisualMetric(m?.totalIncome);
    const exp = parsePositiveVisualMetric(m?.totalExpense);
    if (inc > maxScale) maxScale = inc;
    if (exp > maxScale) maxScale = exp;
  }

  const effectiveScale = maxScale > 0 ? maxScale : 1;

  const bars = safeMonths.map((m) => {
    const incVal = parsePositiveVisualMetric(m?.totalIncome);
    const expVal = parsePositiveVisualMetric(m?.totalExpense);
    const monthNum = Number(m?.month);
    const shortLabel =
      monthNum >= 1 && monthNum <= 12
        ? MONTH_SHORT_LABELS[monthNum - 1]
        : String(m?.label || '');

    return {
      year: m?.year,
      month: monthNum,
      label: m?.label || shortLabel,
      shortLabel,
      incomeHeightPercent:
        maxScale > 0 ? Math.min(100, Math.max(0, (incVal / effectiveScale) * 100)) : 0,
      expenseHeightPercent:
        maxScale > 0 ? Math.min(100, Math.max(0, (expVal / effectiveScale) * 100)) : 0,
      hasNegativeValue:
        isNegativeDecimalString(m?.totalIncome) ||
        isNegativeDecimalString(m?.totalExpense),
    };
  });

  return { maxScale, bars };
}

/**
 * A. Summary Cards
 * Displays Total Income, Total Expenses, Net Cashflow, and Savings Rate
 * strictly from backend GET /api/reports/summary values.
 */
export function ReportSummaryCards({ summary }) {
  const currency = summary?.currency || '';
  const totals = summary?.totals || null;
  const counts = summary?.counts || null;

  const totalIncomeDisplay = formatReportMoney(totals?.totalIncome, currency);
  const totalExpenseDisplay = formatReportMoney(totals?.totalExpense, currency);
  const netCashflowDisplay = formatReportMoney(totals?.netCashflow, currency);
  const netIsNegative = isNegativeDecimalString(totals?.netCashflow);
  const netIsPositive =
    typeof totals?.netCashflow === 'string' &&
    !netIsNegative &&
    /[1-9]/.test(totals.netCashflow);

  const savingsRateDisplay = formatReportPercent(totals?.savingsRatePercent);
  const hasSavingsRate =
    typeof totals?.savingsRatePercent === 'string' &&
    totals.savingsRatePercent.trim() !== '';

  const incomeCount =
    typeof counts?.incomeTransactions === 'number'
      ? counts.incomeTransactions
      : null;
  const expenseCount =
    typeof counts?.expenseTransactions === 'number'
      ? counts.expenseTransactions
      : null;
  const totalEligibleCount =
    typeof counts?.totalEligibleTransactions === 'number'
      ? counts.totalEligibleTransactions
      : null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {/* Total Income */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Total Income
        </p>
        <p className="mt-2 text-xl font-bold tracking-tight text-emerald-700">
          {totalIncomeDisplay}
        </p>
        <p className="mt-1.5 text-xs text-slate-500">
          {incomeCount !== null
            ? `${incomeCount} ${incomeCount === 1 ? 'income transaction' : 'income transactions'}`
            : 'Backend period total'}
        </p>
      </article>

      {/* Total Expenses */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Total Expenses
        </p>
        <p className="mt-2 text-xl font-bold tracking-tight text-slate-900">
          {totalExpenseDisplay}
        </p>
        <p className="mt-1.5 text-xs text-slate-500">
          {expenseCount !== null
            ? `${expenseCount} ${expenseCount === 1 ? 'expense transaction' : 'expense transactions'}`
            : 'Backend period total'}
        </p>
      </article>

      {/* Net Cashflow */}
      <article
        className={`rounded-xl border bg-white p-5 shadow-xs ${
          netIsNegative ? 'border-red-200 bg-red-50/30' : 'border-slate-200'
        }`}
      >
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Net Cashflow
        </p>
        <p
          className={`mt-2 text-xl font-bold tracking-tight ${
            netIsNegative
              ? 'text-red-700'
              : netIsPositive
                ? 'text-emerald-700'
                : 'text-slate-900'
          }`}
        >
          {netCashflowDisplay}
        </p>
        <p className="mt-1.5 text-xs text-slate-500">
          {totalEligibleCount !== null
            ? `${totalEligibleCount} eligible ${totalEligibleCount === 1 ? 'transaction' : 'transactions'}`
            : 'Income minus expenses'}
        </p>
      </article>

      {/* Savings Rate */}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Savings Rate
        </p>
        <p className="mt-2 text-xl font-bold tracking-tight text-slate-900">
          {savingsRateDisplay}
        </p>
        <p className="mt-1.5 text-xs text-slate-500">
          {hasSavingsRate
            ? 'Share of period income saved'
            : 'Unavailable when income is zero or negative'}
        </p>
      </article>
    </div>
  );
}

/**
 * B. Excluded Foreign-Currency Notice
 * Renders only when unconverted foreign-currency transactions were excluded.
 * Supports both summary/trend shapes ({ incomeCount, expenseCount,
 * totalIncomeOriginal, totalExpenseOriginal }) and by-category shape
 * ({ transactionCount, totalOriginalAmount }).
 */
export function ExcludedCurrencyNotice({
  excludedCount = 0,
  excludedByCurrency = [],
  targetCurrency = '',
  variant = 'summary',
}) {
  const safeList = Array.isArray(excludedByCurrency) ? excludedByCurrency : [];
  const count = Number(excludedCount) || 0;

  if (count <= 0 && safeList.length === 0) {
    return null;
  }

  const currencyText = targetCurrency || 'the selected currency';
  const effectiveCount =
    count > 0
      ? count
      : safeList.reduce((acc, item) => {
          if (typeof item?.transactionCount === 'number') {
            return acc + item.transactionCount;
          }
          return (
            acc +
            (Number(item?.incomeCount) || 0) +
            (Number(item?.expenseCount) || 0)
          );
        }, 0);

  return (
    <div
      role="note"
      className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900"
    >
      <p className="font-semibold">
        {effectiveCount}{' '}
        {effectiveCount === 1
          ? 'foreign-currency transaction was excluded'
          : 'foreign-currency transactions were excluded'}
      </p>
      <p className="mt-1 text-amber-800">
        These transactions were excluded from {currencyText} totals because no
        usable exchange-rate conversion into {currencyText} is available.
      </p>

      {safeList.length > 0 && (
        <ul className="mt-2.5 space-y-1 border-t border-amber-200/80 pt-2">
          {safeList.map((entry, idx) => {
            const origCurrency = entry?.currency || 'Unknown';
            const isCategoryShape =
              variant === 'category' ||
              (entry &&
                'transactionCount' in entry &&
                !('incomeCount' in entry));

            if (isCategoryShape) {
              const txCount = Number(entry?.transactionCount) || 0;
              return (
                <li key={`${origCurrency}-${idx}`}>
                  <span className="font-semibold">{origCurrency}:</span>{' '}
                  {txCount} {txCount === 1 ? 'transaction' : 'transactions'} (
                  {formatReportMoney(entry?.totalOriginalAmount, origCurrency)})
                </li>
              );
            }

            const incCount = Number(entry?.incomeCount) || 0;
            const expCount = Number(entry?.expenseCount) || 0;
            const parts = [];
            if (incCount > 0) {
              parts.push(
                `${incCount} income (${formatReportMoney(
                  entry?.totalIncomeOriginal,
                  origCurrency
                )})`
              );
            }
            if (expCount > 0) {
              parts.push(
                `${expCount} ${expCount === 1 ? 'expense' : 'expenses'} (${formatReportMoney(
                  entry?.totalExpenseOriginal,
                  origCurrency
                )})`
              );
            }

            return (
              <li key={`${origCurrency}-${idx}`}>
                <span className="font-semibold">{origCurrency}:</span>{' '}
                {parts.length > 0 ? parts.join(', ') : 'Excluded'}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * C. Category Breakdown Panel
 * Renders ranked category totals from GET /api/reports/by-category with safe
 * colors, archived badges, uncategorized identification, proportional bars
 * (clamped 0–100% visually without altering displayed percentages), and
 * excluded-currency notices.
 */
export function CategoryBreakdownPanel({
  report,
  type = 'EXPENSE',
  onTypeChange,
}) {
  const effectiveType = report?.type || type || 'EXPENSE';
  const isIncome = effectiveType === 'INCOME';
  const currency = report?.currency || '';
  const categories = Array.isArray(report?.categories) ? report.categories : [];
  const totalDisplay = formatReportMoney(report?.totalAmount, currency);
  const totalCount =
    typeof report?.totalTransactionCount === 'number'
      ? report.totalTransactionCount
      : 0;

  return (
    <section
      aria-label={
        isIncome
          ? 'Income breakdown by category'
          : 'Expense breakdown by category'
      }
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {isIncome
              ? 'Income Breakdown by Category'
              : 'Expense Breakdown by Category'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Total: <span className="font-semibold text-slate-800">{totalDisplay}</span>{' '}
            · {totalCount} {totalCount === 1 ? 'transaction' : 'transactions'}
          </p>
        </div>

        {typeof onTypeChange === 'function' && (
          <div
            role="group"
            aria-label="Category breakdown type"
            className="inline-flex gap-1.5"
          >
            <button
              type="button"
              aria-pressed={!isIncome}
              onClick={() => onTypeChange('EXPENSE')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none ${
                !isIncome
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Expenses
            </button>
            <button
              type="button"
              aria-pressed={isIncome}
              onClick={() => onTypeChange('INCOME')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none ${
                isIncome
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Income
            </button>
          </div>
        )}
      </div>

      {categories.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            No {isIncome ? 'income' : 'expense'} categories for this period
          </p>
          <p className="mt-1 text-xs text-slate-500">
            No eligible {isIncome ? 'income' : 'expense'} transactions were
            recorded in {currency || 'the selected currency'} for this period.
          </p>
        </div>
      ) : (
        <ul className="space-y-3.5">
          {categories.map((cat, idx) => {
            const isUncategorized =
              cat?.categoryId === null || cat?.categoryId === undefined;
            const isArchived = Boolean(cat?.isArchived);
            const safeColor = isUncategorized
              ? null
              : getSafeCategoryColor(cat?.color);
            const name =
              typeof cat?.name === 'string' && cat.name.trim() !== ''
                ? cat.name.trim()
                : 'Uncategorized';
            const amountDisplay = formatReportMoney(cat?.totalAmount, currency);
            const isNegativeCat = isNegativeDecimalString(cat?.totalAmount);
            const percentDisplay = formatReportPercent(cat?.percentageOfTotal);
            const barWidth = clampBarWidthPercent(cat?.percentageOfTotal);
            const txCount = Number(cat?.transactionCount) || 0;

            return (
              <li
                key={cat?.categoryId || `uncategorized-${idx}`}
                className="space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-slate-200"
                      style={{
                        backgroundColor:
                          safeColor || (isUncategorized ? '#94A3B8' : '#10B981'),
                      }}
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium text-slate-900">
                      {name}
                    </span>
                    {isUncategorized && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        Uncategorized
                      </span>
                    )}
                    {isArchived && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        Archived
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      ({txCount} {txCount === 1 ? 'tx' : 'txs'})
                    </span>
                  </div>

                  <div className="flex items-baseline gap-3 text-right">
                    <span
                      className={`font-semibold ${
                        isNegativeCat ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {amountDisplay}
                    </span>
                    <span className="w-14 text-xs font-medium text-slate-500">
                      {percentDisplay}
                    </span>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-label={`${name} share`}
                  aria-valuenow={barWidth}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor:
                        safeColor || (isIncome ? '#10B981' : '#3B82F6'),
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ExcludedCurrencyNotice
        excludedCount={report?.excludedUnconvertedCount}
        excludedByCurrency={report?.excludedByCurrency}
        targetCurrency={currency}
        variant="category"
      />
    </section>
  );
}

/**
 * D. Monthly Trend Panel
 * Displays backend annual totals, a responsive dependency-free 12-month SVG
 * grouped bar chart (income vs. expenses with selected-month highlight), an
 * accessible monthly breakdown table with exact backend strings, and
 * excluded-currency notices.
 */
export function MonthlyTrendPanel({ report, selectedMonth = null }) {
  const currency = report?.currency || '';
  const totals = report?.totals || null;
  const months = Array.isArray(report?.months) ? report.months : [];
  const periodYear =
    months[0]?.year ||
    (typeof report?.period?.startDate === 'string'
      ? report.period.startDate.slice(0, 4)
      : '');

  const annualIncomeDisplay = formatReportMoney(totals?.totalIncome, currency);
  const annualExpenseDisplay = formatReportMoney(
    totals?.totalExpense,
    currency
  );
  const annualNetDisplay = formatReportMoney(totals?.netCashflow, currency);
  const annualNetNegative = isNegativeDecimalString(totals?.netCashflow);

  const { bars } = computeTrendChartBars(months);
  const hasAnyNegativeMonthlyBar = bars.some((b) => b.hasNegativeValue);

  // SVG geometry constants
  const chartWidth = 720;
  const chartHeight = 220;
  const plotTop = 18;
  const plotBottom = 182;
  const plotHeight = plotBottom - plotTop;
  const slotWidth = bars.length > 0 ? chartWidth / bars.length : 60;
  const barWidth = Math.min(18, Math.max(8, slotWidth * 0.28));
  const barGap = 4;

  const chartTitle = `Monthly income and expense trend${periodYear ? ` for ${periodYear}` : ''}${currency ? ` in ${currency}` : ''}`;

  return (
    <section
      aria-label="Monthly income and expense trend"
      className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      {/* Header & annual backend totals */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Monthly Income vs. Expense Trend{periodYear ? ` (${periodYear})` : ''}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Backend-computed monthly totals in {currency || 'selected currency'}
          </p>
        </div>

        <dl className="flex flex-wrap gap-4 text-xs">
          <div>
            <dt className="text-slate-500">Annual Income</dt>
            <dd className="font-semibold text-emerald-700">
              {annualIncomeDisplay}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Annual Expenses</dt>
            <dd className="font-semibold text-slate-900">
              {annualExpenseDisplay}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Annual Net</dt>
            <dd
              className={`font-semibold ${
                annualNetNegative ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {annualNetDisplay}
            </dd>
          </div>
        </dl>
      </div>

      {months.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
          <p className="text-sm font-medium text-slate-800">
            No monthly trend data available
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Select a valid year or date range to view monthly income and expense
            trends.
          </p>
        </div>
      ) : (
        <>
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-xs bg-emerald-500"
                aria-hidden="true"
              />
              Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-xs bg-amber-500"
                aria-hidden="true"
              />
              Expenses
            </span>
            {selectedMonth !== null && selectedMonth !== undefined && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-xs border border-emerald-500 bg-emerald-50"
                  aria-hidden="true"
                />
                Selected month
              </span>
            )}
          </div>

          {/* Dependency-free responsive SVG grouped bar chart */}
          <div className="overflow-x-auto">
            <svg
              role="img"
              aria-label={chartTitle}
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="h-auto w-full min-w-[540px]"
            >
              <title>{chartTitle}</title>

              {/* Baseline & subtle gridlines */}
              {[0, 0.5, 1].map((ratio) => {
                const y = plotBottom - plotHeight * ratio;
                return (
                  <line
                    key={ratio}
                    x1="0"
                    x2={chartWidth}
                    y1={y}
                    y2={y}
                    stroke={ratio === 0 ? '#CBD5E1' : '#E2E8F0'}
                    strokeWidth="1"
                  />
                );
              })}

              {bars.map((bar, index) => {
                const slotX = index * slotWidth;
                const centerX = slotX + slotWidth / 2;
                const isSelected =
                  selectedMonth !== null &&
                  selectedMonth !== undefined &&
                  bar.month === Number(selectedMonth);

                const incHeight = (bar.incomeHeightPercent / 100) * plotHeight;
                const expHeight = (bar.expenseHeightPercent / 100) * plotHeight;
                const incY = plotBottom - incHeight;
                const expY = plotBottom - expHeight;
                const groupLeft = centerX - (barWidth * 2 + barGap) / 2;

                return (
                  <g
                    key={bar.label || index}
                    data-month={bar.month}
                    data-selected={isSelected ? 'true' : 'false'}
                  >
                    {isSelected && (
                      <rect
                        x={slotX + 3}
                        y={plotTop - 6}
                        width={slotWidth - 6}
                        height={plotHeight + 34}
                        rx="6"
                        fill="#ECFDF5"
                        stroke="#A7F3D0"
                        strokeWidth="1"
                      />
                    )}

                    {/* Income bar */}
                    <rect
                      x={groupLeft}
                      y={incY}
                      width={barWidth}
                      height={incHeight}
                      rx="2"
                      fill="#10B981"
                    />

                    {/* Expense bar */}
                    <rect
                      x={groupLeft + barWidth + barGap}
                      y={expY}
                      width={barWidth}
                      height={expHeight}
                      rx="2"
                      fill="#F59E0B"
                    />

                    {/* Month label */}
                    <text
                      x={centerX}
                      y={plotBottom + 18}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={isSelected ? '700' : '500'}
                      fill={isSelected ? '#047857' : '#64748B'}
                    >
                      {bar.shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {hasAnyNegativeMonthlyBar && (
            <p className="text-xs text-slate-500">
              Note: Negative monthly net totals (for example, when refunds or
              adjustments exceed spending) are shown at zero height in the bar
              chart and displayed with their exact negative sign in the table
              below.
            </p>
          )}

          {/* Accessible monthly breakdown table */}
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <caption className="sr-only">
                Monthly income, expenses, net cashflow, and transaction counts
              </caption>
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Month
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Income
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Expenses
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Net Cashflow
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Transactions
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">
                    Excluded
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {months.map((m, idx) => {
                  const isSelected =
                    selectedMonth !== null &&
                    selectedMonth !== undefined &&
                    Number(m?.month) === Number(selectedMonth);
                  const netNeg = isNegativeDecimalString(m?.netCashflow);
                  const monthName =
                    Number(m?.month) >= 1 && Number(m?.month) <= 12
                      ? `${MONTH_SHORT_LABELS[Number(m.month) - 1]} ${m.year}`
                      : m?.label || `Month ${idx + 1}`;

                  return (
                    <tr
                      key={m?.label || idx}
                      data-selected={isSelected ? 'true' : 'false'}
                      className={isSelected ? 'bg-emerald-50/70' : 'bg-white'}
                    >
                      <td className="px-3 py-2 font-medium whitespace-nowrap text-slate-900">
                        {monthName}
                        {isSelected && (
                          <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Selected
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-emerald-700">
                        {formatReportMoney(m?.totalIncome, currency)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-slate-900">
                        {formatReportMoney(m?.totalExpense, currency)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                          netNeg ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {formatReportMoney(m?.netCashflow, currency)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-slate-600">
                        {typeof m?.transactionCount === 'number'
                          ? m.transactionCount
                          : 0}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-slate-600">
                        {typeof m?.excludedUnconvertedCount === 'number'
                          ? m.excludedUnconvertedCount
                          : 0}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ExcludedCurrencyNotice
        excludedCount={report?.excludedUnconvertedCount}
        excludedByCurrency={report?.excludedByCurrency}
        targetCurrency={currency}
        variant="trend"
      />
    </section>
  );
}
