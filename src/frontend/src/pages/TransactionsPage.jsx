import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import RefundModal from '../components/RefundModal.jsx';
import TransactionFormModal from '../components/TransactionFormModal.jsx';
import { ApiError } from '../services/apiClient.js';
import { listCategories } from '../services/categoryService.js';
import {
  deleteTransaction,
  listTransactions,
} from '../services/transactionService.js';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTH_SHORT_NAMES = [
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

const TYPE_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'INCOME', label: 'Income' },
];

const KIND_OPTIONS = [
  { value: 'ALL', label: 'All kinds' },
  { value: 'STANDARD', label: 'Standard' },
  { value: 'REFUND', label: 'Refund' },
  { value: 'ADJUSTMENT', label: 'Adjustment' },
];

const PAGE_SIZE_OPTIONS = [10, 20, 50];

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
 * Formats a YYYY-MM-DD PostgreSQL DATE string into a readable calendar date
 * ("10 Apr 2026") using pure string parsing so time zones can never shift the day.
 * @param {string | null | undefined} dateStr
 * @returns {string}
 */
export function formatCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || dateStr.trim() === '') {
    return '—';
  }
  const match = dateStr.trim().match(ISO_DATE_REGEX);
  if (!match) {
    return dateStr.trim();
  }
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const day = Number.parseInt(match[3], 10);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) {
    return dateStr.trim();
  }
  return `${day} ${MONTH_SHORT_NAMES[monthIdx]} ${year}`;
}

/**
 * Formats a transaction's originalAmount and currency using exact strings only
 * (zero JavaScript floating-point math).
 * @param {{ type?: string, originalAmount?: string, originalCurrency?: string }} tx
 * @returns {string}
 */
export function formatDisplayAmount(tx) {
  const raw = typeof tx?.originalAmount === 'string' ? tx.originalAmount.trim() : '0.00';
  const currency = tx?.originalCurrency || '';
  if (tx?.type === 'INCOME' && !raw.startsWith('-')) {
    return `+${raw} ${currency}`.trim();
  }
  return `${raw} ${currency}`.trim();
}

/**
 * Returns true if the transaction is eligible to trigger the Refund modal
 * (backend remains authoritative for cumulative refund cap enforcement).
 * @param {{ type?: string, kind?: string } | null | undefined} tx
 */
export function isEligibleForRefund(tx) {
  return Boolean(tx && tx.type === 'EXPENSE' && tx.kind === 'STANDARD');
}

/**
 * Checks whether a startDate/endDate pair is inverted (startDate > endDate).
 */
export function hasInvalidDateRange(startDate, endDate) {
  return Boolean(startDate && endDate && startDate > endDate);
}

/**
 * Builds the exact allowlisted filter/pagination object accepted by
 * transactionService.listTransactions().
 */
export function buildTransactionListFilters({
  page = 1,
  limit = 20,
  sortOrder = 'desc',
  typeFilter = 'ALL',
  kindFilter = 'ALL',
  categoryFilter = '',
  startDate = '',
  endDate = '',
} = {}) {
  const filters = {
    page,
    limit,
    sortOrder: sortOrder === 'asc' ? 'asc' : 'desc',
  };

  if (typeFilter === 'INCOME' || typeFilter === 'EXPENSE') {
    filters.type = typeFilter;
  }

  if (
    kindFilter === 'STANDARD' ||
    kindFilter === 'REFUND' ||
    kindFilter === 'ADJUSTMENT'
  ) {
    filters.kind = kindFilter;
  }

  if (typeof categoryFilter === 'string' && categoryFilter.trim() !== '') {
    filters.categoryId = categoryFilter.trim();
  }

  if (typeof startDate === 'string' && startDate.trim() !== '') {
    filters.startDate = startDate.trim();
  }

  if (typeof endDate === 'string' && endDate.trim() !== '') {
    filters.endDate = endDate.trim();
  }

  return filters;
}

/**
 * Computes the target page after a successful create or edit submission:
 * resets to page 1 on create so newly created transactions are immediately
 * visible under newest-first sorting, while preserving the current page on edit.
 */
export function getNextPageAfterFormSuccess(currentPage, mode) {
  return mode === 'create' ? 1 : currentPage;
}

/**
 * Computes the target page after deleting an item on the current page:
 * steps back one page when deleting the final remaining item on page > 1.
 */
export function getNextPageAfterDelete(currentPage, visibleCountOnPage) {
  if (visibleCountOnPage <= 1 && currentPage > 1) {
    return currentPage - 1;
  }
  return currentPage;
}

export default function TransactionsPage() {
  const kindSelectId = useId();
  const categorySelectId = useId();
  const startDateId = useId();
  const endDateId = useId();
  const sortSelectId = useId();
  const limitSelectId = useId();

  // Filter, sort & pagination state
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [refreshTick, setRefreshTick] = useState(0);

  // Data & UI state
  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [allCategories, setAllCategories] = useState([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Modals & delete state
  const [formModal, setFormModal] = useState({
    isOpen: false,
    mode: 'create',
    transaction: null,
  });
  const [refundParent, setRefundParent] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Reliability refs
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

  // Load user's categories (including archived for historical filtering)
  useEffect(() => {
    const controller = new AbortController();

    listCategories({ includeArchived: true }, { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setAllCategories(Array.isArray(items) ? items : []);
          setCategoriesLoaded(true);
        }
      })
      .catch(() => {
        // Non-blocking: transactions list still works and TransactionFormModal can load categories on demand
      });

    return () => {
      controller.abort();
    };
  }, []);

  const activeCategories = useMemo(
    () => allCategories.filter((c) => c && !c.isArchived),
    [allCategories]
  );

  const dateRangeInvalid = hasInvalidDateRange(startDate, endDate);

  // Fetch transactions with AbortController + monotonic request ID stale-response protection
  useEffect(() => {
    if (dateRangeInvalid) {
      setLoadError('Start date must be on or before end date.');
      setIsLoading(false);
      setIsRefreshing(false);
      return undefined;
    }

    const controller = new AbortController();
    const currentRequestId = requestIdRef.current + 1;
    requestIdRef.current = currentRequestId;

    async function fetchTransactions() {
      if (hasLoadedOnceRef.current) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError('');

      try {
        const filters = buildTransactionListFilters({
          page,
          limit,
          sortOrder,
          typeFilter,
          kindFilter,
          categoryFilter,
          startDate,
          endDate,
        });

        const result = await listTransactions(filters, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          !isMountedRef.current ||
          requestIdRef.current !== currentRequestId
        ) {
          return;
        }

        const nextItems = Array.isArray(result?.transactions)
          ? result.transactions
          : [];
        const nextPagination = result?.pagination || {
          page,
          limit,
          total: nextItems.length,
          totalPages: nextItems.length > 0 ? 1 : 0,
          hasNextPage: false,
          hasPreviousPage: page > 1,
        };

        setTransactions(nextItems);
        setPagination(nextPagination);
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
      } catch (err) {
        if (
          controller.signal.aborted ||
          err?.name === 'AbortError' ||
          !isMountedRef.current ||
          requestIdRef.current !== currentRequestId
        ) {
          return;
        }

        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load transactions. Please try again.'
        );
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

    fetchTransactions();

    return () => {
      controller.abort();
    };
  }, [
    page,
    limit,
    sortOrder,
    typeFilter,
    kindFilter,
    categoryFilter,
    startDate,
    endDate,
    refreshTick,
    dateRangeInvalid,
  ]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  // Filter change handlers (all reset page to 1)
  function handleTypeFilterChange(nextType) {
    setTypeFilter(nextType);
    setPage(1);
  }

  function handleKindFilterChange(nextKind) {
    setKindFilter(nextKind);
    setPage(1);
  }

  function handleCategoryFilterChange(nextCategoryId) {
    setCategoryFilter(nextCategoryId);
    setPage(1);
  }

  function handleStartDateChange(nextStart) {
    setStartDate(nextStart);
    setPage(1);
  }

  function handleEndDateChange(nextEnd) {
    setEndDate(nextEnd);
    setPage(1);
  }

  function handleSortOrderChange(nextSort) {
    setSortOrder(nextSort);
    setPage(1);
  }

  function handleLimitChange(nextLimit) {
    setLimit(Number.parseInt(nextLimit, 10) || 20);
    setPage(1);
  }

  function handleResetFilters() {
    setTypeFilter('ALL');
    setKindFilter('ALL');
    setCategoryFilter('');
    setStartDate('');
    setEndDate('');
    setSortOrder('desc');
    setPage(1);
  }

  // Modal handlers
  const handleOpenCreate = useCallback(() => {
    setFormModal({ isOpen: true, mode: 'create', transaction: null });
  }, []);

  const handleOpenEdit = useCallback((tx) => {
    setFormModal({ isOpen: true, mode: 'edit', transaction: tx });
  }, []);

  const handleCloseFormModal = useCallback(() => {
    setFormModal({ isOpen: false, mode: 'create', transaction: null });
  }, []);

  const handleFormSuccess = useCallback(
    (savedTx, mode) => {
      setFormModal({ isOpen: false, mode: 'create', transaction: null });
      const label = savedTx?.description || 'Transaction';
      setSuccessMessage(
        mode === 'edit'
          ? `"${label}" updated successfully.`
          : `"${label}" added successfully.`
      );
      if (mode === 'create') {
        // Batched with triggerRefresh() so useEffect fetches page 1 once with
        // all existing filters and sortOrder preserved (no stale-page fetch).
        setPage((prev) => getNextPageAfterFormSuccess(prev, 'create'));
      }
      triggerRefresh();
    },
    [triggerRefresh]
  );

  const handleOpenRefund = useCallback((tx) => {
    setRefundParent(tx);
  }, []);

  const handleCloseRefund = useCallback(() => {
    setRefundParent(null);
  }, []);

  const handleRefundSuccess = useCallback(
    (createdRefund) => {
      setRefundParent(null);
      const label = createdRefund?.description || 'Refund';
      setSuccessMessage(`"${label}" recorded successfully.`);
      triggerRefresh();
    },
    [triggerRefresh]
  );

  const handleRequestDelete = useCallback((tx) => {
    setDeleteError('');
    setDeleteTarget(tx);
  }, []);

  const handleCancelDelete = useCallback(() => {
    if (isDeletingRef.current) {
      return;
    }
    setDeleteError('');
    setDeleteTarget(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (isDeletingRef.current || !deleteTarget) {
      return;
    }

    isDeletingRef.current = true;
    setIsDeleting(true);
    setDeleteError('');

    try {
      const deleted = await deleteTransaction(deleteTarget.id);
      if (!isMountedRef.current) {
        return;
      }

      const label = deleted?.description || deleteTarget.description || 'Transaction';
      setDeleteTarget(null);
      setSuccessMessage(`"${label}" deleted successfully.`);

      const nextPage = getNextPageAfterDelete(page, transactions.length);
      if (nextPage !== page) {
        setPage(nextPage);
      } else {
        triggerRefresh();
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete transaction. Please try again.'
      );
    } finally {
      isDeletingRef.current = false;
      if (isMountedRef.current) {
        setIsDeleting(false);
      }
    }
  }, [deleteTarget, page, transactions.length, triggerRefresh]);

  const hasActiveFilters =
    typeFilter !== 'ALL' ||
    kindFilter !== 'ALL' ||
    categoryFilter !== '' ||
    startDate !== '' ||
    endDate !== '';

  const rangeStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd =
    pagination.total === 0
      ? 0
      : Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <section className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Transactions
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track income, expenses, refunds, and signed adjustments in your
            ledger.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          + Add Transaction
        </button>
      </div>

      {/* Filters & Sorting panel */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Filter transactions by type"
            className="inline-flex flex-wrap gap-1.5"
          >
            {TYPE_OPTIONS.map((opt) => {
              const isActive = typeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleTypeFilterChange(opt.value)}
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
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label
              htmlFor={kindSelectId}
              className="block text-xs font-medium text-slate-600"
            >
              Kind
            </label>
            <select
              id={kindSelectId}
              value={kindFilter}
              onChange={(e) => handleKindFilterChange(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              {KIND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={categorySelectId}
              className="block text-xs font-medium text-slate-600"
            >
              Category
            </label>
            <select
              id={categorySelectId}
              value={categoryFilter}
              onChange={(e) => handleCategoryFilterChange(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              <option value="">All categories</option>
              {allCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.isArchived ? `${cat.name} (Archived)` : cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={startDateId}
              className="block text-xs font-medium text-slate-600"
            >
              From date
            </label>
            <input
              id={startDateId}
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={endDateId}
              className="block text-xs font-medium text-slate-600"
            >
              To date
            </label>
            <input
              id={endDateId}
              type="date"
              value={endDate}
              onChange={(e) => handleEndDateChange(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={sortSelectId}
              className="block text-xs font-medium text-slate-600"
            >
              Sort by date
            </label>
            <select
              id={sortSelectId}
              value={sortOrder}
              onChange={(e) => handleSortOrderChange(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              <option value="desc">Newest first</option>
              <option value="asc">Oldest first</option>
            </select>
          </div>
        </div>
      </div>

      {/* Success feedback */}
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

      {/* Refresh error banner (preserves existing loaded list below!) */}
      {loadError && hasLoadedOnce && (
        <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <ErrorBanner message={loadError} />
          {!dateRangeInvalid && (
            <button
              type="button"
              onClick={triggerRefresh}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Main list content */}
      {isLoading && !hasLoadedOnce ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <LoadingSpinner label="Loading transactions..." />
        </div>
      ) : loadError && !hasLoadedOnce ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <ErrorBanner message={loadError} />
          {!dateRangeInvalid && (
            <button
              type="button"
              onClick={triggerRefresh}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
            >
              Retry
            </button>
          )}
        </div>
      ) : transactions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          {hasActiveFilters ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No matching transactions
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                No transactions match your active filter criteria.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
                >
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  Add Transaction
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No transactions yet
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Record your first income or expense entry to start tracking your
                cash flow.
              </p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="mt-5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Add your first transaction
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {transactions.map((tx) => {
            const safeColor = getSafeCategoryColor(tx.category?.color);
            const isIncome = tx.type === 'INCOME';
            const isRefund = tx.kind === 'REFUND';
            const isAdjustment = tx.kind === 'ADJUSTMENT';
            const isCrossCurrency = tx.originalCurrency !== tx.baseCurrency;
            const canRefund = isEligibleForRefund(tx);
            const isDeletingThis = isDeleting && deleteTarget?.id === tx.id;
            const displayDescription =
              typeof tx.description === 'string' && tx.description.trim() !== ''
                ? tx.description
                : 'Untitled transaction';

            const amountColorClass = isIncome
              ? 'text-emerald-700'
              : isRefund
                ? 'text-teal-700'
                : 'text-slate-900';

            return (
              <article
                key={tx.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-colors hover:border-slate-300 sm:p-5"
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  {/* Left: Date, Description, Badges, Category, Metadata */}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        {formatCalendarDate(tx.transactionDate)}
                      </span>

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isIncome
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isIncome ? 'INCOME' : 'EXPENSE'}
                      </span>

                      {isRefund && (
                        <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                          REFUND
                        </span>
                      )}

                      {isAdjustment && (
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                          ADJUSTMENT
                        </span>
                      )}

                      {tx.category ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{
                              backgroundColor: safeColor || '#94A3B8',
                            }}
                            aria-hidden="true"
                          />
                          {tx.category.name}
                          {tx.category.isArchived ? ' (Archived)' : ''}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                          Uncategorized
                        </span>
                      )}
                    </div>

                    <h2 className="break-words text-base font-semibold text-slate-900">
                      {displayDescription}
                    </h2>

                    {(tx.paymentMethod || tx.notes) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        {tx.paymentMethod && (
                          <span>
                            Method:{' '}
                            <strong className="font-medium text-slate-800">
                              {tx.paymentMethod}
                            </strong>
                          </span>
                        )}
                        {tx.notes && (
                          <span className="truncate max-w-md">
                            Note: {tx.notes}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right: Exact Monetary Amount + FX + Actions */}
                  <div className="flex flex-col items-start gap-2.5 border-t border-slate-100 pt-3 md:items-end md:border-t-0 md:pt-0">
                    <div className="md:text-right">
                      <p
                        className={`font-mono text-base font-bold ${amountColorClass}`}
                      >
                        {formatDisplayAmount(tx)}
                      </p>

                      {isCrossCurrency && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {tx.convertedAmount !== null ? (
                            <>
                              ≈{' '}
                              <span className="font-mono font-medium text-slate-700">
                                {tx.convertedAmount} {tx.baseCurrency}
                              </span>
                            </>
                          ) : (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                              Unconverted ({tx.originalCurrency})
                            </span>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canRefund && (
                        <button
                          type="button"
                          onClick={() => handleOpenRefund(tx)}
                          disabled={isDeletingThis}
                          className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Refund
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(tx)}
                        disabled={isDeletingThis}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(tx)}
                        disabled={isDeletingThis}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isDeletingThis ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {/* Pagination bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xs sm:flex-row sm:items-center sm:justify-between">
            <p className="text-slate-600">
              Showing{' '}
              <strong className="font-semibold text-slate-900">
                {rangeStart}–{rangeEnd}
              </strong>{' '}
              of{' '}
              <strong className="font-semibold text-slate-900">
                {pagination.total}
              </strong>{' '}
              {pagination.total === 1 ? 'transaction' : 'transactions'}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor={limitSelectId}
                  className="text-xs font-medium text-slate-600"
                >
                  Per page
                </label>
                <select
                  id={limitSelectId}
                  value={limit}
                  onChange={(e) => handleLimitChange(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={!pagination.hasPreviousPage || isRefreshing}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>
                <span className="text-xs font-medium text-slate-700">
                  Page {pagination.page} of {Math.max(1, pagination.totalPages)}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={!pagination.hasNextPage || isRefreshing}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Transaction Modal */}
      <TransactionFormModal
        isOpen={formModal.isOpen}
        mode={formModal.mode}
        transaction={formModal.transaction}
        categories={categoriesLoaded ? activeCategories : null}
        onClose={handleCloseFormModal}
        onSuccess={handleFormSuccess}
      />

      {/* Refund Modal (for STANDARD EXPENSE rows) */}
      <RefundModal
        isOpen={Boolean(refundParent)}
        parentTransaction={refundParent}
        onClose={handleCloseRefund}
        onSuccess={handleRefundSuccess}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete transaction"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.description || 'this transaction'}"? Expenses that have linked refund or adjustment transactions cannot be deleted until those linked records are removed first.`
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
