import { useCallback, useEffect, useId, useRef, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import RecurringExpenseFormModal from '../components/RecurringExpenseFormModal.jsx';
import { ApiError } from '../services/apiClient.js';
import { listCategories } from '../services/categoryService.js';
import {
  deleteRecurringExpense,
  listRecurringExpenses,
  updateRecurringExpense,
} from '../services/recurringExpenseService.js';

export const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export const FREQUENCY_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All frequencies' },
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'YEARLY', label: 'Yearly' },
];

const FREQUENCY_LABELS = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  YEARLY: 'Yearly',
};

const VALID_FREQUENCIES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);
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
 * ("1 May 2026") using pure string parsing so time zones can never shift the day.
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
 * Formats a RecurrenceFrequency enum into a user-friendly label.
 */
export function formatFrequencyLabel(frequency) {
  return FREQUENCY_LABELS[frequency] || String(frequency || '—');
}

/**
 * Formats an exact decimal monetary string alongside its currency code without
 * JavaScript floating-point arithmetic.
 */
export function formatExactAmount(amount, currency) {
  if (typeof amount !== 'string' || amount.trim() === '') {
    return '—';
  }
  const currencyLabel = typeof currency === 'string' ? currency.trim() : '';
  return currencyLabel ? `${amount.trim()} ${currencyLabel}` : amount.trim();
}

/**
 * Builds the exact allowlisted filter object accepted by
 * recurringExpenseService.listRecurringExpenses().
 * Does not include pagination, search, or userId.
 */
export function buildRecurringListFilters({
  statusFilter = 'all',
  frequencyFilter = 'ALL',
} = {}) {
  const filters = {};

  if (statusFilter === 'active') {
    filters.isActive = true;
  } else if (statusFilter === 'inactive') {
    filters.isActive = false;
  }

  if (VALID_FREQUENCIES.has(frequencyFilter)) {
    filters.frequency = frequencyFilter;
  }

  return filters;
}

/**
 * Builds the authoritative user-facing message from DELETE /api/recurring-expenses/:id
 * based on result.action ("deleted" vs "deactivated").
 * Never claims a record was permanently deleted when the backend deactivated it.
 */
export function getDeleteResultMessage(result, fallbackTarget = null) {
  const title =
    result?.recurringExpense?.title ||
    fallbackTarget?.title ||
    'Recurring expense';
  if (result?.action === 'deactivated') {
    return `"${title}" has linked transactions and was deactivated to protect your financial history.`;
  }
  return `"${title}" deleted successfully.`;
}

/**
 * Executes an AbortController + monotonic requestId guarded list fetch.
 * Preserves existing loaded cards if a refresh fails.
 */
export async function executeRecurringFetch({
  statusFilter,
  frequencyFilter,
  controller,
  requestIdRef,
  isMountedRef,
  hasLoadedOnceRef,
  setIsLoading,
  setIsRefreshing,
  setLoadError,
  setItems,
  setHasLoadedOnce,
  listRecurringExpensesFn = listRecurringExpenses,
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
    const filters = buildRecurringListFilters({ statusFilter, frequencyFilter });
    const rows = await listRecurringExpensesFn(filters, {
      signal: controller.signal,
    });

    if (
      controller.signal.aborted ||
      !isMountedRef.current ||
      requestIdRef.current !== currentRequestId
    ) {
      return { status: 'stale' };
    }

    const nextItems = Array.isArray(rows) ? rows : [];
    setItems(nextItems);
    hasLoadedOnceRef.current = true;
    setHasLoadedOnce(true);
    return { status: 'success', recurringExpenses: nextItems };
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
        : 'Unable to load recurring expenses. Please try again.'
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
 * Toggles a recurring expense's active status via PATCH /api/recurring-expenses/:id
 * using a synchronous per-item lock to prevent duplicate toggle requests.
 */
export async function executeToggleRecurringActive({
  item,
  togglingIdsRef,
  isMountedRef,
  setTogglingIds,
  setActionError,
  setSuccessMessage,
  triggerRefresh,
  updateRecurringExpenseFn = updateRecurringExpense,
}) {
  if (!item?.id || togglingIdsRef.current.has(item.id)) {
    return { status: 'ignored' };
  }

  togglingIdsRef.current.add(item.id);
  setTogglingIds(new Set(togglingIdsRef.current));
  setActionError('');

  const nextIsActive = !item.isActive;

  try {
    const updated = await updateRecurringExpenseFn(item.id, {
      isActive: nextIsActive,
    });
    if (!isMountedRef.current) {
      return { status: 'unmounted' };
    }

    const title = updated?.title || item.title || 'Recurring expense';
    setSuccessMessage(
      nextIsActive
        ? `"${title}" activated successfully.`
        : `"${title}" deactivated successfully.`
    );
    triggerRefresh();
    return { status: 'success', recurringExpense: updated };
  } catch (err) {
    if (!isMountedRef.current) {
      return { status: 'unmounted_error' };
    }
    setActionError(
      err instanceof ApiError
        ? err.message
        : nextIsActive
          ? 'Unable to activate recurring expense. Please try again.'
          : 'Unable to deactivate recurring expense. Please try again.'
    );
    return { status: 'error', error: err };
  } finally {
    togglingIdsRef.current.delete(item.id);
    if (isMountedRef.current) {
      setTogglingIds(new Set(togglingIdsRef.current));
    }
  }
}

/**
 * Executes a guarded delete via DELETE /api/recurring-expenses/:id using a
 * synchronous deletion lock, faithfully reporting "deleted" vs "deactivated".
 */
export async function executeRecurringDelete({
  deleteTarget,
  isDeletingRef,
  isMountedRef,
  setIsDeleting,
  setDeleteError,
  setDeleteTarget,
  setSuccessMessage,
  triggerRefresh,
  deleteRecurringExpenseFn = deleteRecurringExpense,
}) {
  if (isDeletingRef.current || !deleteTarget) {
    return { status: 'ignored' };
  }

  isDeletingRef.current = true;
  setIsDeleting(true);
  setDeleteError('');

  try {
    const result = await deleteRecurringExpenseFn(deleteTarget.id);
    if (!isMountedRef.current) {
      return { status: 'unmounted' };
    }

    setDeleteTarget(null);
    setSuccessMessage(getDeleteResultMessage(result, deleteTarget));
    triggerRefresh();
    return { status: 'success', result };
  } catch (err) {
    if (!isMountedRef.current) {
      return { status: 'unmounted_error' };
    }
    setDeleteError(
      err instanceof ApiError
        ? err.message
        : 'Unable to delete recurring expense. Please try again.'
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
 * Renders a single recurring expense card with exact amount, frequency,
 * status, category (including archived/uncategorized handling), schedule dates,
 * and Edit / Activate-Deactivate / Delete actions.
 */
export function RecurringExpenseCard({
  item,
  isTogglingThis = false,
  isDeletingThis = false,
  onEdit,
  onToggleActive,
  onDelete,
}) {
  const isActive = Boolean(item?.isActive);
  const category = item?.category || null;
  const safeColor = getSafeCategoryColor(category?.color);
  const isArchivedCategory = Boolean(category?.isArchived);
  const isBusy = isTogglingThis || isDeletingThis;

  return (
    <article
      className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-xs transition-colors ${
        isActive
          ? 'border-slate-200 hover:border-slate-300'
          : 'border-slate-200 bg-slate-50/70'
      }`}
    >
      <div>
        {/* Title, frequency & active status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {item?.title || 'Untitled recurring expense'}
            </h2>
            {item?.description && (
              <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                {item.description}
              </p>
            )}
          </div>

          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isActive
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            {isActive ? 'Active' : 'Inactive'}
          </span>
        </div>

        {/* Exact monetary amount & frequency badge */}
        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-lg font-bold tracking-tight text-slate-900">
            {formatExactAmount(item?.amount, item?.currency)}
          </p>
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
            {formatFrequencyLabel(item?.frequency)}
          </span>
        </div>

        {/* Category badge (or Uncategorized) */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {category ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-200"
                style={{ backgroundColor: safeColor || '#CBD5E1' }}
                aria-hidden="true"
              />
              <span>{category.name}</span>
              {isArchivedCategory && (
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  Archived
                </span>
              )}
            </span>
          ) : (
            <span className="rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-500">
              Uncategorized
            </span>
          )}
        </div>

        {/* Schedule dates (timezone-safe calendar formatting) */}
        <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
          <div>
            <dt className="text-slate-500">Start date</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {formatCalendarDate(item?.startDate)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Next due</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">
              {formatCalendarDate(item?.nextDueDate)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">End date</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {item?.endDate ? formatCalendarDate(item.endDate) : 'No end date'}
            </dd>
          </div>
        </dl>
      </div>

      {/* Card actions */}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => onToggleActive?.(item)}
          disabled={isBusy}
          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
            isActive
              ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 focus-visible:ring-amber-500'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 focus-visible:ring-emerald-500'
          }`}
        >
          {isTogglingThis
            ? isActive
              ? 'Deactivating...'
              : 'Activating...'
            : isActive
              ? 'Deactivate'
              : 'Activate'}
        </button>

        <button
          type="button"
          onClick={() => onEdit?.(item)}
          disabled={isBusy}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          Edit
        </button>

        <button
          type="button"
          onClick={() => onDelete?.(item)}
          disabled={isBusy}
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDeletingThis ? 'Deleting...' : 'Delete'}
        </button>
      </div>
    </article>
  );
}

/**
 * Pure presentation subcomponent for the main recurring expenses body
 * (initial loading, initial error + Retry, refresh error preserving loaded
 * cards + Retry, distinct empty states, and responsive card grid).
 */
export function RecurringExpensesContent({
  items,
  hasActiveFilters,
  hasLoadedOnce,
  isLoading,
  loadError,
  togglingIds = new Set(),
  isDeleting = false,
  deleteTargetId = null,
  onRetry,
  onResetFilters,
  onOpenCreate,
  onEdit,
  onToggleActive,
  onDelete,
}) {
  if (isLoading && !hasLoadedOnce) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <LoadingSpinner label="Loading recurring expenses..." />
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
      {/* Refresh error banner preserves previously loaded cards below */}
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

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          {hasActiveFilters ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No matching recurring expenses
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                No recurring expenses match your active status or frequency
                filters.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
                >
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  Add Recurring Expense
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No recurring expenses yet
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Record repeating bills and subscriptions such as rent, internet,
                or memberships to keep track of your upcoming schedule.
              </p>
              <button
                type="button"
                onClick={onOpenCreate}
                className="mt-5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Add your first recurring expense
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <RecurringExpenseCard
              key={item.id}
              item={item}
              isTogglingThis={togglingIds.has(item.id)}
              isDeletingThis={isDeleting && deleteTargetId === item.id}
              onEdit={onEdit}
              onToggleActive={onToggleActive}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function RecurringPage() {
  const frequencySelectId = useId();

  // Filter & refresh state
  const [statusFilter, setStatusFilter] = useState('all');
  const [frequencyFilter, setFrequencyFilter] = useState('ALL');
  const [refreshTick, setRefreshTick] = useState(0);

  // Data & UI state
  const [items, setItems] = useState([]);
  const [activeExpenseCategories, setActiveExpenseCategories] = useState([]);
  const [isLoadingCategories, setIsLoadingCategories] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Modal, toggle & delete confirmation state
  const [formModal, setFormModal] = useState({
    isOpen: false,
    mode: 'create',
    recurringExpense: null,
  });
  const [togglingIds, setTogglingIds] = useState(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Concurrency & unmount protection refs
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const togglingIdsRef = useRef(new Set());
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
      .then((cats) => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setActiveExpenseCategories(Array.isArray(cats) ? cats : []);
        }
      })
      .catch(() => {
        // Non-blocking: uncategorized recurring expenses and editing existing items still work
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

  // Fetch recurring expenses whenever filters or refreshTick change
  useEffect(() => {
    const controller = new AbortController();

    executeRecurringFetch({
      statusFilter,
      frequencyFilter,
      controller,
      requestIdRef,
      isMountedRef,
      hasLoadedOnceRef,
      setIsLoading,
      setIsRefreshing,
      setLoadError,
      setItems,
      setHasLoadedOnce,
    });

    return () => {
      controller.abort();
    };
  }, [statusFilter, frequencyFilter, refreshTick]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const hasActiveFilters = statusFilter !== 'all' || frequencyFilter !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setStatusFilter('all');
    setFrequencyFilter('ALL');
  }, []);

  // Modal handlers (preserving active filters on create/edit)
  const handleOpenCreate = useCallback(() => {
    setActionError('');
    setFormModal({ isOpen: true, mode: 'create', recurringExpense: null });
  }, []);

  const handleOpenEdit = useCallback((item) => {
    setActionError('');
    setFormModal({ isOpen: true, mode: 'edit', recurringExpense: item });
  }, []);

  const handleCloseFormModal = useCallback(() => {
    setFormModal({ isOpen: false, mode: 'create', recurringExpense: null });
  }, []);

  const handleFormSuccess = useCallback(
    (savedItem, mode) => {
      setFormModal({ isOpen: false, mode: 'create', recurringExpense: null });
      setActionError('');
      const title = savedItem?.title || 'Recurring expense';
      setSuccessMessage(
        mode === 'edit'
          ? `"${title}" updated successfully.`
          : `"${title}" added successfully.`
      );
      triggerRefresh();
    },
    [triggerRefresh]
  );

  // Activate / Deactivate toggle handler
  const handleToggleActive = useCallback(
    async (item) => {
      await executeToggleRecurringActive({
        item,
        togglingIdsRef,
        isMountedRef,
        setTogglingIds,
        setActionError,
        setSuccessMessage,
        triggerRefresh,
      });
    },
    [triggerRefresh]
  );

  // Delete confirmation handlers
  const handleRequestDelete = useCallback((item) => {
    setActionError('');
    setDeleteError('');
    setDeleteTarget(item);
  }, []);

  const handleCancelDelete = useCallback(() => {
    if (isDeletingRef.current) {
      return;
    }
    setDeleteError('');
    setDeleteTarget(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    await executeRecurringDelete({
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

  return (
    <section className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Recurring Expenses
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track repeating bills and subscriptions across daily, weekly,
            monthly, and yearly schedules.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          + Add Recurring Expense
        </button>
      </div>

      {/* Filters bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter recurring expenses by status"
          className="inline-flex flex-wrap gap-1.5"
        >
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const isActive = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setStatusFilter(opt.value)}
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

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor={frequencySelectId}
              className="text-xs font-medium text-slate-600"
            >
              Frequency
            </label>
            <select
              id={frequencySelectId}
              value={frequencyFilter}
              onChange={(e) => setFrequencyFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            >
              {FREQUENCY_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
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

      {/* Success & action error banners */}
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

      {actionError && <ErrorBanner message={actionError} />}

      {/* Main list / loading / error / empty states */}
      <RecurringExpensesContent
        items={items}
        hasActiveFilters={hasActiveFilters}
        hasLoadedOnce={hasLoadedOnce}
        isLoading={isLoading}
        loadError={loadError}
        togglingIds={togglingIds}
        isDeleting={isDeleting}
        deleteTargetId={deleteTarget?.id || null}
        onRetry={triggerRefresh}
        onResetFilters={handleResetFilters}
        onOpenCreate={handleOpenCreate}
        onEdit={handleOpenEdit}
        onToggleActive={handleToggleActive}
        onDelete={handleRequestDelete}
      />

      {/* Create / Edit Recurring Expense Modal */}
      <RecurringExpenseFormModal
        isOpen={formModal.isOpen}
        mode={formModal.mode}
        recurringExpense={formModal.recurringExpense}
        categories={activeExpenseCategories}
        isLoadingCategories={isLoadingCategories}
        onClose={handleCloseFormModal}
        onSuccess={handleFormSuccess}
      />

      {/* Delete / Deactivate Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete recurring expense"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.title}"? If this recurring expense has linked transactions, it will be deactivated instead to preserve your transaction history.`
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
