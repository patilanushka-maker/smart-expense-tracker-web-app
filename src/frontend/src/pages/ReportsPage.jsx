import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import {
  CategoryBreakdownPanel,
  ExcludedCurrencyNotice,
  MonthlyTrendPanel,
  ReportSummaryCards,
} from '../components/ReportCharts.jsx';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env.js';
import { useAuth } from '../hooks/useAuth.js';
import { ApiError } from '../services/apiClient.js';
import {
  getByCategoryReport,
  getMonthlyTrendReport,
  getSummaryReport,
} from '../services/reportService.js';

export const MIN_REPORT_YEAR = 2000;
export const MAX_REPORT_YEAR = 2100;

export const REPORT_MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

const SUPPORTED_YEARS = Array.from(
  { length: MAX_REPORT_YEAR - MIN_REPORT_YEAR + 1 },
  (_, idx) => MIN_REPORT_YEAR + idx
);

/**
 * Returns the initial browser-local calendar month (1–12) and year (2000–2100)
 * using local Date getters (never UTC toISOString()).
 * @param {Date} [now]
 * @returns {{ month: number, year: number }}
 */
export function getInitialLocalPeriod(now = new Date()) {
  const rawYear = now.getFullYear();
  const rawMonth = now.getMonth() + 1;

  if (rawYear < MIN_REPORT_YEAR) {
    return { month: 1, year: MIN_REPORT_YEAR };
  }
  if (rawYear > MAX_REPORT_YEAR) {
    return { month: 12, year: MAX_REPORT_YEAR };
  }

  return {
    month: rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1,
    year: rawYear,
  };
}

/**
 * Returns true if stepping one month backward stays within 2000–2100.
 */
export function canNavigatePreviousMonth(month, year) {
  return !(year <= MIN_REPORT_YEAR && month <= 1);
}

/**
 * Returns true if stepping one month forward stays within 2000–2100.
 */
export function canNavigateNextMonth(month, year) {
  return !(year >= MAX_REPORT_YEAR && month >= 12);
}

/**
 * Steps one calendar month backward with safe year rollover.
 * Never crosses below January 2000.
 */
export function getPreviousMonthPeriod(month, year) {
  if (!canNavigatePreviousMonth(month, year)) {
    return { month, year };
  }
  if (month <= 1) {
    return { month: 12, year: year - 1 };
  }
  return { month: month - 1, year };
}

/**
 * Steps one calendar month forward with safe year rollover.
 * Never crosses above December 2100.
 */
export function getNextMonthPeriod(month, year) {
  if (!canNavigateNextMonth(month, year)) {
    return { month, year };
  }
  if (month >= 12) {
    return { month: 1, year: year + 1 };
  }
  return { month: month + 1, year };
}

/**
 * Computes explicit inclusive YYYY-MM-DD calendar bounds for (month, year)
 * without using toISOString() or local timezone shifts (handles leap years).
 */
export function getMonthCalendarBounds(month, year) {
  const safeYear = Number(year);
  const safeMonth = Number(month);
  const lastDay = new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate();

  const yyyy = String(safeYear).padStart(4, '0');
  const mm = String(safeMonth).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');

  return {
    startDate: `${yyyy}-${mm}-01`,
    endDate: `${yyyy}-${mm}-${dd}`,
  };
}

/**
 * Formats a month (1–12) and year into a readable heading (e.g. "April 2026").
 */
export function formatMonthYearHeading(month, year) {
  const entry = REPORT_MONTHS.find((m) => m.value === Number(month));
  const monthLabel = entry ? entry.label : `Month ${month}`;
  return `${monthLabel} ${year}`;
}

/**
 * Builds the exact explicit query parameter objects for all three report endpoints:
 * - /summary: explicit startDate, endDate, currency
 * - /by-category: explicit startDate, endDate, currency, type (EXPENSE | INCOME)
 * - /monthly-trend: selected year, currency (never combines year with startDate/endDate)
 */
export function buildReportRequestParams({
  month,
  year,
  currency,
  categoryType = 'EXPENSE',
}) {
  const { startDate, endDate } = getMonthCalendarBounds(month, year);
  const resolvedType = categoryType === 'INCOME' ? 'INCOME' : 'EXPENSE';

  return {
    summaryParams: {
      startDate,
      endDate,
      currency,
    },
    byCategoryParams: {
      startDate,
      endDate,
      currency,
      type: resolvedType,
    },
    monthlyTrendParams: {
      year: Number(year),
      currency,
    },
  };
}

/**
 * Fetches summary, category breakdown, and monthly trend reports in parallel
 * using a shared AbortController and monotonic requestId to prevent stale
 * responses from overwriting newer selections. Preserves previously loaded
 * reports when a refresh fails.
 */
export async function executeReportsFetch({
  month,
  year,
  currency,
  categoryType,
  controller,
  requestIdRef,
  isMountedRef,
  hasLoadedOnceRef,
  setIsLoading,
  setIsRefreshing,
  setLoadError,
  setSummaryReport,
  setCategoryReport,
  setTrendReport,
  setHasLoadedOnce,
  getSummaryReportFn = getSummaryReport,
  getByCategoryReportFn = getByCategoryReport,
  getMonthlyTrendReportFn = getMonthlyTrendReport,
}) {
  const currentRequestId = requestIdRef.current + 1;
  requestIdRef.current = currentRequestId;

  if (hasLoadedOnceRef.current) {
    setIsRefreshing(true);
  } else {
    setIsLoading(true);
  }
  setLoadError('');

  try {
    const { summaryParams, byCategoryParams, monthlyTrendParams } =
      buildReportRequestParams({
        month,
        year,
        currency,
        categoryType,
      });

    const [summaryData, categoryData, trendData] = await Promise.all([
      getSummaryReportFn(summaryParams, { signal: controller.signal }),
      getByCategoryReportFn(byCategoryParams, { signal: controller.signal }),
      getMonthlyTrendReportFn(monthlyTrendParams, {
        signal: controller.signal,
      }),
    ]);

    if (
      controller.signal.aborted ||
      !isMountedRef.current ||
      requestIdRef.current !== currentRequestId
    ) {
      return { status: 'stale' };
    }

    setSummaryReport(summaryData || null);
    setCategoryReport(categoryData || null);
    setTrendReport(trendData || null);
    hasLoadedOnceRef.current = true;
    setHasLoadedOnce(true);

    return {
      status: 'success',
      summary: summaryData,
      byCategory: categoryData,
      monthlyTrend: trendData,
    };
  } catch (err) {
    if (
      controller.signal.aborted ||
      err?.name === 'AbortError' ||
      !isMountedRef.current ||
      requestIdRef.current !== currentRequestId
    ) {
      return { status: 'aborted' };
    }

    setLoadError(
      err instanceof ApiError
        ? err.message
        : 'Unable to load reports. Please try again.'
    );
    return { status: 'error', error: err };
  } finally {
    if (
      !controller.signal.aborted &&
      isMountedRef.current &&
      requestIdRef.current === currentRequestId
    ) {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }
}

/**
 * Pure presentation subcomponent for the main Reports body:
 * initial loading, initial error + Retry, refresh error preserving previous
 * reports + Retry, and the Summary, Category Breakdown, and Monthly Trend panels.
 */
export function ReportsContent({
  summaryReport,
  categoryReport,
  trendReport,
  selectedMonth,
  selectedCurrency,
  categoryType,
  hasLoadedOnce,
  isLoading,
  loadError,
  onRetry,
  onCategoryTypeChange,
}) {
  if (isLoading && !hasLoadedOnce) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <LoadingSpinner label="Loading reports..." />
      </div>
    );
  }

  if (loadError && !hasLoadedOnce) {
    return (
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <ErrorBanner message={loadError} />
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Refresh error banner preserves previously loaded reports below */}
      {loadError && hasLoadedOnce && (
        <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <ErrorBanner message={loadError} />
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
          >
            Retry
          </button>
        </div>
      )}

      {/* A. Monthly Summary Cards + Summary-level Excluded Currency Notice */}
      <div className="space-y-3">
        <ReportSummaryCards summary={summaryReport} />
        <ExcludedCurrencyNotice
          excludedCount={summaryReport?.counts?.excludedUnconvertedCount}
          excludedByCurrency={summaryReport?.excludedByCurrency}
          targetCurrency={summaryReport?.currency || selectedCurrency}
          variant="summary"
        />
      </div>

      {/* B. Category Breakdown (Expense / Income toggle) */}
      <CategoryBreakdownPanel
        report={categoryReport}
        type={categoryType}
        onTypeChange={onCategoryTypeChange}
      />

      {/* C. 12-Month Income vs. Expense Trend */}
      <MonthlyTrendPanel report={trendReport} selectedMonth={selectedMonth} />
    </div>
  );
}

export default function ReportsPage() {
  const { user } = useAuth();
  const monthSelectId = useId();
  const yearSelectId = useId();
  const currencySelectId = useId();

  const initialPeriod = useMemo(() => getInitialLocalPeriod(), []);
  const [selectedMonth, setSelectedMonth] = useState(initialPeriod.month);
  const [selectedYear, setSelectedYear] = useState(initialPeriod.year);
  const [selectedCurrency, setSelectedCurrency] = useState(
    () => user?.baseCurrency || DEFAULT_CURRENCY
  );
  const [categoryType, setCategoryType] = useState('EXPENSE');
  const [refreshTick, setRefreshTick] = useState(0);

  // Report data & UI state
  const [summaryReport, setSummaryReport] = useState(null);
  const [categoryReport, setCategoryReport] = useState(null);
  const [trendReport, setTrendReport] = useState(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Reliability & StrictMode-safe refs
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const hasUserSelectedCurrencyRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Sync default currency if authenticated user baseCurrency arrives before manual selection
  useEffect(() => {
    if (
      !hasUserSelectedCurrencyRef.current &&
      user?.baseCurrency &&
      user.baseCurrency !== selectedCurrency
    ) {
      setSelectedCurrency(user.baseCurrency);
    }
  }, [user?.baseCurrency, selectedCurrency]);

  // Fetch all three reports in parallel with shared AbortController + monotonic requestId
  useEffect(() => {
    const controller = new AbortController();

    executeReportsFetch({
      month: selectedMonth,
      year: selectedYear,
      currency: selectedCurrency,
      categoryType,
      controller,
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading,
      setIsRefreshing,
      setLoadError,
      setSummaryReport,
      setCategoryReport,
      setTrendReport,
      setHasLoadedOnce,
    });

    return () => {
      controller.abort();
    };
  }, [
    selectedMonth,
    selectedYear,
    selectedCurrency,
    categoryType,
    refreshTick,
  ]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const canGoPrev = canNavigatePreviousMonth(selectedMonth, selectedYear);
  const canGoNext = canNavigateNextMonth(selectedMonth, selectedYear);
  const isViewingCurrentMonth =
    selectedMonth === initialPeriod.month && selectedYear === initialPeriod.year;

  function handlePreviousMonth() {
    if (!canGoPrev) {
      return;
    }
    const next = getPreviousMonthPeriod(selectedMonth, selectedYear);
    setSelectedMonth(next.month);
    setSelectedYear(next.year);
  }

  function handleNextMonth() {
    if (!canGoNext) {
      return;
    }
    const next = getNextMonthPeriod(selectedMonth, selectedYear);
    setSelectedMonth(next.month);
    setSelectedYear(next.year);
  }

  function handleJumpToCurrentMonth() {
    const current = getInitialLocalPeriod();
    setSelectedMonth(current.month);
    setSelectedYear(current.year);
  }

  function handleMonthSelectChange(rawMonth) {
    const parsed = Number.parseInt(rawMonth, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 12) {
      setSelectedMonth(parsed);
    }
  }

  function handleYearSelectChange(rawYear) {
    const parsed = Number.parseInt(rawYear, 10);
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_REPORT_YEAR &&
      parsed <= MAX_REPORT_YEAR
    ) {
      setSelectedYear(parsed);
    }
  }

  function handleCurrencyChange(nextCurrency) {
    hasUserSelectedCurrencyRef.current = true;
    setSelectedCurrency(nextCurrency);
  }

  const handleCategoryTypeChange = useCallback((nextType) => {
    setCategoryType(nextType === 'INCOME' ? 'INCOME' : 'EXPENSE');
  }, []);

  const currentPeriodHeading = formatMonthYearHeading(
    selectedMonth,
    selectedYear
  );

  return (
    <section className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Reports & Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review monthly income, expenses, category breakdowns, and yearly
            cashflow trends.
          </p>
        </div>

        {isRefreshing && (
          <span
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-slate-500"
          >
            Updating...
          </span>
        )}
      </div>

      {/* Period & Currency controls bar */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Previous / Next month navigation + heading */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreviousMonth}
              disabled={!canGoPrev}
              aria-label="Previous month"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              ← Prev
            </button>

            <h2 className="min-w-[10.5rem] text-center text-base font-semibold text-slate-900">
              {currentPeriodHeading}
            </h2>

            <button
              type="button"
              onClick={handleNextMonth}
              disabled={!canGoNext}
              aria-label="Next month"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next →
            </button>

            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={handleJumpToCurrentMonth}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Current month
              </button>
            )}
          </div>

          {/* Direct Month, Year (2000–2100), and Currency selectors */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={monthSelectId}
                className="text-xs font-medium text-slate-600"
              >
                Month
              </label>
              <select
                id={monthSelectId}
                value={String(selectedMonth)}
                onChange={(e) => handleMonthSelectChange(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                {REPORT_MONTHS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor={yearSelectId}
                className="text-xs font-medium text-slate-600"
              >
                Year
              </label>
              <select
                id={yearSelectId}
                value={String(selectedYear)}
                onChange={(e) => handleYearSelectChange(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                {SUPPORTED_YEARS.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor={currencySelectId}
                className="text-xs font-medium text-slate-600"
              >
                Currency
              </label>
              <select
                id={currencySelectId}
                value={selectedCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main reports body */}
      <ReportsContent
        summaryReport={summaryReport}
        categoryReport={categoryReport}
        trendReport={trendReport}
        selectedMonth={selectedMonth}
        selectedCurrency={selectedCurrency}
        categoryType={categoryType}
        hasLoadedOnce={hasLoadedOnce}
        isLoading={isLoading}
        loadError={loadError}
        onRetry={triggerRefresh}
        onCategoryTypeChange={handleCategoryTypeChange}
      />
    </section>
  );
}
