import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import BudgetFormModal, { BUDGET_MONTHS } from '../components/BudgetFormModal.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { ApiError } from '../services/apiClient.js';
import { deleteBudget, listBudgets } from '../services/budgetService.js';
import { listCategories } from '../services/categoryService.js';

export const MIN_BUDGET_YEAR = 2000;
export const MAX_BUDGET_YEAR = 2100;

export const SCOPE_FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'overall', label: 'Overall' },
  { value: 'category', label: 'Category' },
];

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const SUPPORTED_YEARS = Array.from(
  { length: MAX_BUDGET_YEAR - MIN_BUDGET_YEAR + 1 },
  (_, idx) => MIN_BUDGET_YEAR + idx
);

/**
 * Returns the initial local calendar month (1–12) and year (2000–2100) using
 * local Date getters (never UTC toISOString()).
 * @param {Date} [now]
 * @returns {{ month: number, year: number }}
 */
export function getInitialLocalPeriod(now = new Date()) {
  const rawYear = now.getFullYear();
  const rawMonth = now.getMonth() + 1;

  if (rawYear < MIN_BUDGET_YEAR) {
    return { month: 1, year: MIN_BUDGET_YEAR };
  }
  if (rawYear > MAX_BUDGET_YEAR) {
    return { month: 12, year: MAX_BUDGET_YEAR };
  }

  return {
    month: rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1,
    year: rawYear,
  };
}

/**
 * Returns true if navigating one month backward stays within 2000–2100.
 */
export function canNavigatePreviousMonth(month, year) {
  return !(year <= MIN_BUDGET_YEAR && month <= 1);
}

/**
 * Returns true if navigating one month forward stays within 2000–2100.
 */
export function canNavigateNextMonth(month, year) {
  return !(year >= MAX_BUDGET_YEAR && month >= 12);
}

/**
 * Moves one calendar month backward with safe year rollover.
 * Never produces an invalid month/year or crosses below January 2000.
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
 * Moves one calendar month forward with safe year rollover.
 * Never produces an invalid month/year or crosses above December 2100.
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
 * Formats a month (1–12) and year into a readable heading (e.g. "April 2026").
 */
export function formatMonthYearHeading(month, year) {
  const monthEntry = BUDGET_MONTHS.find((m) => m.value === Number(month));
  const monthLabel = monthEntry ? monthEntry.label : `Month ${month}`;
  return `${monthLabel} ${year}`;
}

/**
 * Builds the strict allowlisted filter object accepted by budgetService.listBudgets().
 */
export function buildBudgetListFilters({
  month,
  year,
  scopeFilter = 'all',
} = {}) {
  const filters = { month, year };
  if (scopeFilter === 'overall' || scopeFilter === 'category') {
    filters.scope = scopeFilter;
  }
  return filters;
}

/**
 * Validates a stored category color string before applying it to inline styles.
 */
export function getSafeCategoryColor(color) {
  if (typeof color !== 'string') {
    return null;
  }
  const trimmed = color.trim();
  return HEX_COLOR_REGEX.test(trimmed) ? trimmed : null;
}

/**
 * Formats an exact backend monetary string alongside its currency code without
 * JavaScript floating-point math.
 */
export function formatMoneyString(amount, currency) {
  if (typeof amount !== 'string' || amount.trim() === '') {
    return '—';
  }
  const currencyLabel = typeof currency === 'string' ? currency.trim() : '';
  return currencyLabel ? `${amount.trim()} ${currencyLabel}` : amount.trim();
}

/**
 * Returns the exact backend-supplied percentage label without altering values
 * above 100 or negative values.
 */
export function formatDisplayedPercentage(percentageUsed) {
  if (
    typeof percentageUsed !== 'string' ||
    percentageUsed.trim() === ''
  ) {
    return '—';
  }
  return `${percentageUsed.trim()}%`;
}

/**
 * Clamps percentage ONLY for visual progress-bar width (0–100).
 * Never alters the backend percentage string displayed to the user.
 */
export function getClampedProgressWidthPercent(percentageUsed) {
  if (
    percentageUsed === null ||
    percentageUsed === undefined ||
    percentageUsed === ''
  ) {
    return 0;
  }
  const numeric = Number(String(percentageUsed).trim());
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  if (numeric >= 100) {
    return 100;
  }
  return numeric;
}

/**
 * Determines visual budget status strictly from backend summary booleans using
 * the required priority:
 * 1. Exceeded
 * 2. Alert threshold reached
 * 3. On track
 */
export function getBudgetStatus(summary) {
  if (summary?.isExceeded === true) {
    return {
      key: 'exceeded',
      label: 'Exceeded',
      badgeClass: 'bg-red-100 text-red-800',
      barClass: 'bg-red-600',
    };
  }
  if (summary?.isAlertThresholdReached === true) {
    return {
      key: 'alert',
      label: 'Alert threshold reached',
      badgeClass: 'bg-amber-100 text-amber-800',
      barClass: 'bg-amber-500',
    };
  }
  return {
    key: 'on_track',
    label: 'On track',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    barClass: 'bg-emerald-600',
  };
}

/**
 * Returns true if the budget represents an overall monthly budget.
 */
export function isOverallBudget(budget) {
  return Boolean(
    budget &&
      (budget.scope === 'overall' ||
        budget.categoryId === null ||
        budget.categoryId === undefined)
  );
}

/**
 * Safely derives a readable title for a budget card or dialog message even if
 * category metadata is null or absent.
 */
export function getBudgetDisplayTitle(budget) {
  if (isOverallBudget(budget)) {
    return 'Overall Monthly Budget';
  }
  if (typeof budget?.category?.name === 'string' && budget.category.name.trim() !== '') {
    return budget.category.name.trim();
  }
  return 'Category Budget';
}

/**
 * Splits a list of budgets into overall and category groups for clean visual
 * hierarchy.
 */
export function splitBudgetsByScope(budgets = []) {
  const safeList = Array.isArray(budgets) ? budgets : [];
  const overall = [];
  const category = [];
  for (const item of safeList) {
    if (!item) {
      continue;
    }
    if (isOverallBudget(item)) {
      overall.push(item);
    } else {
      category.push(item);
    }
  }
  return { overall, category };
}

/**
 * Computes next month/year/scope navigation state after a successful create or
 * edit:
 * - On create: if the new budget belongs to a different month/year, navigates
 *   to that month/year; preserves scopeFilter unless it would hide the created
 *   budget.
 * - On edit: preserves current month/year and filters while refreshing the list.
 */
export function getPostSaveNavigationState({
  savedBudget,
  mode,
  currentMonth,
  currentYear,
  currentScopeFilter = 'all',
}) {
  if (mode !== 'create' || !savedBudget) {
    return {
      month: currentMonth,
      year: currentYear,
      scopeFilter: currentScopeFilter,
    };
  }

  const savedMonth = Number(savedBudget.month);
  const savedYear = Number(savedBudget.year);
  const hasValidSavedPeriod =
    Number.isInteger(savedMonth) &&
    savedMonth >= 1 &&
    savedMonth <= 12 &&
    Number.isInteger(savedYear) &&
    savedYear >= MIN_BUDGET_YEAR &&
    savedYear <= MAX_BUDGET_YEAR;

  const nextMonth = hasValidSavedPeriod ? savedMonth : currentMonth;
  const nextYear = hasValidSavedPeriod ? savedYear : currentYear;

  const savedScope = isOverallBudget(savedBudget) ? 'overall' : 'category';
  const nextScopeFilter =
    currentScopeFilter !== 'all' && currentScopeFilter !== savedScope
      ? 'all'
      : currentScopeFilter;

  return {
    month: nextMonth,
    year: nextYear,
    scopeFilter: nextScopeFilter,
  };
}

/**
 * Executes a guarded budget delete via budgetService.deleteBudget().
 * Does not assume DELETE returns category or summary (backend returns { budget }).
 * Exported so unit tests can directly exercise delete confirmation, error
 * handling, duplicate-mutation prevention, and unmount safety.
 */
export async function executeBudgetDelete({
  deleteTarget,
  isDeletingRef,
  isMountedRef,
  setIsDeleting,
  setDeleteError,
  setDeleteTarget,
  setSuccessMessage,
  triggerRefresh,
  deleteBudgetFn = deleteBudget,
}) {
  if (isDeletingRef.current || !deleteTarget) {
    return { status: 'ignored' };
  }

  isDeletingRef.current = true;
  setIsDeleting(true);
  setDeleteError('');

  try {
    const deleted = await deleteBudgetFn(deleteTarget.id);
    if (!isMountedRef.current) {
      return { status: 'unmounted' };
    }

    const title = getBudgetDisplayTitle(deleteTarget);
    const periodLabel = formatMonthYearHeading(
      deleted?.month ?? deleteTarget.month,
      deleted?.year ?? deleteTarget.year
    );
    setDeleteTarget(null);
    setSuccessMessage(`"${title}" (${periodLabel}) deleted successfully.`);
    triggerRefresh();
    return { status: 'success', budget: deleted };
  } catch (err) {
    if (!isMountedRef.current) {
      return { status: 'unmounted_error' };
    }
    setDeleteError(
      err instanceof ApiError
        ? err.message
        : 'Unable to delete budget. Please try again.'
    );
    return { status: 'error', error: err };
  } finally {
    isDeletingRef.current = false;
    if (isMountedRef.current) {
      setIsDeleting(false);
    }
  }
}

/**
 * Executes an AbortController + monotonic requestId guarded budget list fetch.
 * Exported so unit tests can verify stale-response protection, refresh-error
 * preservation, and AbortError suppression directly.
 */
export async function executeBudgetsFetch({
  month,
  year,
  scopeFilter,
  controller,
  requestIdRef,
  isMountedRef,
  hasLoadedOnceRef,
  setIsLoading,
  setIsRefreshing,
  setLoadError,
  setBudgets,
  setHasLoadedOnce,
  listBudgetsFn = listBudgets,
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
    const filters = buildBudgetListFilters({ month, year, scopeFilter });
    const items = await listBudgetsFn(filters, { signal: controller.signal });

    if (
      controller.signal.aborted ||
      !isMountedRef.current ||
      requestIdRef.current !== currentRequestId
    ) {
      return { status: 'stale' };
    }

    const nextItems = Array.isArray(items) ? items : [];
    setBudgets(nextItems);
    hasLoadedOnceRef.current = true;
    setHasLoadedOnce(true);
    return { status: 'success', budgets: nextItems };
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
        : 'Unable to load budgets. Please try again.'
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
 * Renders a single overall or category monthly budget card using backend
 * summary values directly (zero JS float math for money).
 */
export function BudgetCard({
  budget,
  isDeletingThis = false,
  onEdit,
  onDelete,
}) {
  const summary = budget?.summary || null;
  const overall = isOverallBudget(budget);
  const title = getBudgetDisplayTitle(budget);
  const periodLabel = formatMonthYearHeading(budget?.month, budget?.year);
  const currency = budget?.currency || '';
  const safeColor = !overall ? getSafeCategoryColor(budget?.category?.color) : null;
  const isArchivedCategory = !overall && Boolean(budget?.category?.isArchived);

  const status = getBudgetStatus(summary);
  const limitDisplay = formatMoneyString(
    summary?.limitAmount ?? budget?.limitAmount,
    currency
  );
  const spentDisplay = formatMoneyString(summary?.spentAmount, currency);
  const remainingDisplay = formatMoneyString(summary?.remainingAmount, currency);
  const isNegativeRemaining =
    typeof summary?.remainingAmount === 'string' &&
    summary.remainingAmount.trim().startsWith('-');

  const displayedPercentage = formatDisplayedPercentage(summary?.percentageUsed);
  const progressBarWidth = getClampedProgressWidthPercent(summary?.percentageUsed);
  const alertThreshold =
    summary?.alertThresholdPercent ?? budget?.alertThresholdPercent ?? 80;

  const eligibleCount =
    typeof summary?.eligibleTransactionCount === 'number'
      ? summary.eligibleTransactionCount
      : null;
  const excludedUnconvertedCount =
    typeof summary?.excludedUnconvertedCount === 'number'
      ? summary.excludedUnconvertedCount
      : 0;

  return (
    <article
      className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-xs transition-colors ${
        overall
          ? 'border-emerald-200 ring-1 ring-emerald-100'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <div>
        {/* Card header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {!overall && (
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-slate-200"
                  style={{ backgroundColor: safeColor || '#CBD5E1' }}
                  aria-hidden="true"
                />
              )}
              <h3 className="truncate text-base font-semibold text-slate-900">
                {title}
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  overall
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {overall ? 'Overall' : 'Category'}
              </span>
              {isArchivedCategory && (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">
                  Archived
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {periodLabel}
              {currency ? ` · ${currency}` : ''}
            </p>
          </div>

          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.badgeClass}`}
          >
            {status.label}
          </span>
        </div>

        {/* Exact monetary metrics from backend summary */}
        <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
          <div>
            <dt className="text-slate-500">Spent</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">
              {spentDisplay}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Limit</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">
              {limitDisplay}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Remaining</dt>
            <dd
              className={`mt-0.5 font-semibold ${
                isNegativeRemaining ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {remainingDisplay}
            </dd>
          </div>
        </dl>

        {/* Visual progress bar (clamped 0–100) + exact unmodified backend percentage */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">
              {displayedPercentage} used
            </span>
            <span className="text-slate-500">
              Alert at {alertThreshold}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={`${title} spending progress`}
            aria-valuenow={progressBarWidth}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div
              className={`h-full rounded-full transition-all ${status.barClass}`}
              style={{ width: `${progressBarWidth}%` }}
            />
          </div>
        </div>

        {/* Transaction count metadata */}
        {eligibleCount !== null && (
          <p className="mt-3 text-xs text-slate-500">
            {eligibleCount}{' '}
            {eligibleCount === 1
              ? 'eligible expense transaction'
              : 'eligible expense transactions'}
          </p>
        )}

        {/* Excluded unconverted transactions notice */}
        {excludedUnconvertedCount > 0 && (
          <div
            role="note"
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            {excludedUnconvertedCount}{' '}
            {excludedUnconvertedCount === 1
              ? 'unconverted foreign-currency expense was excluded'
              : 'unconverted foreign-currency expenses were excluded'}{' '}
            because no exchange rate into {currency || 'this budget currency'}{' '}
            is stored.
          </div>
        )}
      </div>

      {/* Card actions */}
      <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => onEdit?.(budget)}
          disabled={isDeletingThis}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => onDelete?.(budget)}
          disabled={isDeletingThis}
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDeletingThis ? 'Deleting...' : 'Delete'}
        </button>
      </div>
    </article>
  );
}

/**
 * Pure presentation subcomponent for the main budgets body (loading, error,
 * refresh error preserving existing cards, empty states, and grouped cards).
 * Exported so tests can verify all UI states directly.
 */
export function BudgetsContent({
  budgets,
  selectedMonth,
  selectedYear,
  scopeFilter,
  hasLoadedOnce,
  isLoading,
  loadError,
  isDeleting,
  deleteTargetId,
  onRetry,
  onResetScopeFilter,
  onOpenCreate,
  onEdit,
  onDelete,
}) {
  const periodLabel = formatMonthYearHeading(selectedMonth, selectedYear);
  const { overall: overallBudgets, category: categoryBudgets } =
    splitBudgetsByScope(budgets);

  if (isLoading && !hasLoadedOnce) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <LoadingSpinner label="Loading budgets..." />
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
      {/* Refresh error banner preserves already-loaded cards below */}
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

      {budgets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          {scopeFilter !== 'all' ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No matching budgets
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                No {scopeFilter === 'overall' ? 'overall' : 'category'} budgets
                found for {periodLabel}.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onResetScopeFilter}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
                >
                  Show all scopes
                </button>
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  Create budget
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No budgets for {periodLabel}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Set a monthly spending limit for an expense category or your
                overall monthly expenses to track progress and receive threshold
                alerts.
              </p>
              <button
                type="button"
                onClick={onOpenCreate}
                className="mt-5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Create your first budget
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {overallBudgets.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold tracking-wide text-slate-600 uppercase">
                Overall Monthly Budget
              </h2>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {overallBudgets.map((budget) => (
                  <BudgetCard
                    key={budget.id}
                    budget={budget}
                    isDeletingThis={isDeleting && deleteTargetId === budget.id}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            </div>
          )}

          {categoryBudgets.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold tracking-wide text-slate-600 uppercase">
                Category Budgets
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {categoryBudgets.map((budget) => (
                  <BudgetCard
                    key={budget.id}
                    budget={budget}
                    isDeletingThis={isDeleting && deleteTargetId === budget.id}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function BudgetsPage() {
  const monthSelectId = useId();
  const yearSelectId = useId();

  const initialPeriod = useMemo(() => getInitialLocalPeriod(), []);
  const [selectedMonth, setSelectedMonth] = useState(initialPeriod.month);
  const [selectedYear, setSelectedYear] = useState(initialPeriod.year);
  const [scopeFilter, setScopeFilter] = useState('all');
  const [refreshTick, setRefreshTick] = useState(0);

  // Data & UI state
  const [budgets, setBudgets] = useState([]);
  const [activeExpenseCategories, setActiveExpenseCategories] = useState([]);
  const [isLoadingCategories, setIsLoadingCategories] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Modal & delete confirmation state
  const [formModal, setFormModal] = useState({
    isOpen: false,
    mode: 'create',
    budget: null,
  });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Concurrency & unmount protection refs
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const isDeletingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load active EXPENSE categories only (archived categories are never offered for new assignments)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingCategories(true);

    listCategories(
      { type: 'EXPENSE', includeArchived: false },
      { signal: controller.signal }
    )
      .then((items) => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setActiveExpenseCategories(Array.isArray(items) ? items : []);
        }
      })
      .catch(() => {
        // Non-blocking: overall budgets and editing existing budgets still work
      })
      .finally(() => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setIsLoadingCategories(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  // Fetch budgets whenever period, scopeFilter, or refreshTick changes
  useEffect(() => {
    const controller = new AbortController();

    executeBudgetsFetch({
      month: selectedMonth,
      year: selectedYear,
      scopeFilter,
      controller,
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading,
      setIsRefreshing,
      setLoadError,
      setBudgets,
      setHasLoadedOnce,
    });

    return () => {
      controller.abort();
    };
  }, [selectedMonth, selectedYear, scopeFilter, refreshTick]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  // Month/year navigation handlers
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

  function handleMonthSelectChange(nextMonthRaw) {
    const parsed = Number.parseInt(nextMonthRaw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 12) {
      setSelectedMonth(parsed);
    }
  }

  function handleYearSelectChange(nextYearRaw) {
    const parsed = Number.parseInt(nextYearRaw, 10);
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_BUDGET_YEAR &&
      parsed <= MAX_BUDGET_YEAR
    ) {
      setSelectedYear(parsed);
    }
  }

  const handleResetScopeFilter = useCallback(() => {
    setScopeFilter('all');
  }, []);

  // Create / Edit modal handlers
  const handleOpenCreate = useCallback(() => {
    setFormModal({ isOpen: true, mode: 'create', budget: null });
  }, []);

  const handleOpenEdit = useCallback((budget) => {
    setFormModal({ isOpen: true, mode: 'edit', budget });
  }, []);

  const handleCloseFormModal = useCallback(() => {
    setFormModal({ isOpen: false, mode: 'create', budget: null });
  }, []);

  const handleFormSuccess = useCallback(
    (savedBudget, mode) => {
      setFormModal({ isOpen: false, mode: 'create', budget: null });

      const title = getBudgetDisplayTitle(savedBudget);
      const savedPeriodLabel = formatMonthYearHeading(
        savedBudget?.month ?? selectedMonth,
        savedBudget?.year ?? selectedYear
      );
      setSuccessMessage(
        mode === 'edit'
          ? `"${title}" (${savedPeriodLabel}) updated successfully.`
          : `"${title}" (${savedPeriodLabel}) created successfully.`
      );

      const nextNav = getPostSaveNavigationState({
        savedBudget,
        mode,
        currentMonth: selectedMonth,
        currentYear: selectedYear,
        currentScopeFilter: scopeFilter,
      });

      if (nextNav.month !== selectedMonth) {
        setSelectedMonth(nextNav.month);
      }
      if (nextNav.year !== selectedYear) {
        setSelectedYear(nextNav.year);
      }
      if (nextNav.scopeFilter !== scopeFilter) {
        setScopeFilter(nextNav.scopeFilter);
      }
      triggerRefresh();
    },
    [selectedMonth, selectedYear, scopeFilter, triggerRefresh]
  );

  // Delete dialog handlers
  const handleRequestDelete = useCallback((budget) => {
    setDeleteError('');
    setDeleteTarget(budget);
  }, []);

  const handleCancelDelete = useCallback(() => {
    if (isDeletingRef.current) {
      return;
    }
    setDeleteError('');
    setDeleteTarget(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    await executeBudgetDelete({
      deleteTarget,
      isDeletingRef,
      isMountedRef,
      setIsDeleting,
      setDeleteError,
      setDeleteTarget,
      setSuccessMessage,
      triggerRefresh,
    });
  }, [deleteTarget, triggerRefresh]);

  const currentPeriodHeading = formatMonthYearHeading(
    selectedMonth,
    selectedYear
  );

  return (
    <section className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Budgets
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Set monthly category and overall spending limits with live progress
            tracking.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          + Create Budget
        </button>
      </div>

      {/* Month/Year navigation & scope filter toolbar */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Month navigation controls + current period heading */}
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

          {/* Direct month/year selectors (2000–2100) */}
          <div className="flex flex-wrap items-center gap-2">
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
                {BUDGET_MONTHS.map((m) => (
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
          </div>
        </div>

        {/* Scope filter & refresh indicator */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter budgets by scope"
            className="inline-flex flex-wrap gap-1.5"
          >
            {SCOPE_FILTER_OPTIONS.map((opt) => {
              const isActive = scopeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setScopeFilter(opt.value)}
                  className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {isRefreshing && (
              <span
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-slate-500"
              >
                Updating...
              </span>
            )}
            {scopeFilter !== 'all' && (
              <button
                type="button"
                onClick={handleResetScopeFilter}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
              >
                Show all scopes
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Success feedback banner */}
      {successMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900"
        >
          <p className="font-medium">{successMessage}</p>
          <button
            type="button"
            onClick={() => setSuccessMessage('')}
            aria-label="Dismiss status message"
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main budgets list / loading / error / empty states */}
      <BudgetsContent
        budgets={budgets}
        selectedMonth={selectedMonth}
        selectedYear={selectedYear}
        scopeFilter={scopeFilter}
        hasLoadedOnce={hasLoadedOnce}
        isLoading={isLoading}
        loadError={loadError}
        isDeleting={isDeleting}
        deleteTargetId={deleteTarget?.id || null}
        onRetry={triggerRefresh}
        onResetScopeFilter={handleResetScopeFilter}
        onOpenCreate={handleOpenCreate}
        onEdit={handleOpenEdit}
        onDelete={handleRequestDelete}
      />

      {/* Create / Edit Monthly Budget Modal */}
      <BudgetFormModal
        isOpen={formModal.isOpen}
        mode={formModal.mode}
        budget={formModal.budget}
        defaultMonth={selectedMonth}
        defaultYear={selectedYear}
        defaultScope={scopeFilter === 'overall' ? 'overall' : 'category'}
        categories={activeExpenseCategories}
        isLoadingCategories={isLoadingCategories}
        onClose={handleCloseFormModal}
        onSuccess={handleFormSuccess}
      />

      {/* Delete Budget Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete budget"
        message={
          deleteTarget
            ? `Delete "${getBudgetDisplayTitle(deleteTarget)}" for ${formatMonthYearHeading(
                deleteTarget.month,
                deleteTarget.year
              )}? Your transactions and categories will not be affected.`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        processingLabel="Deleting..."
        variant="destructive"
        isProcessing={isDeleting}
        errorMessage={deleteError}
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
      />
    </section>
  );
}
