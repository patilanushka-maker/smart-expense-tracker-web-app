import { useCallback, useEffect, useId, useRef, useState } from 'react';
import CategoryFormModal from '../components/CategoryFormModal';
import ConfirmDialog from '../components/ConfirmDialog';
import ErrorBanner from '../components/ErrorBanner';
import LoadingSpinner from '../components/LoadingSpinner';
import { ApiError } from '../services/apiClient';
import {
  deleteCategory,
  listCategories,
  restoreCategory,
} from '../services/categoryService';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const TYPE_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'EXPENSE', label: 'Expense' },
  { value: 'INCOME', label: 'Income' },
];

/**
 * Validates a stored category color string before applying it to inline CSS.
 * Returns a safe 6-digit hex string or null.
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
 * Converts UI filter state into backend query filter arguments for listCategories().
 * @param {'ALL' | 'EXPENSE' | 'INCOME'} typeFilter
 * @param {boolean} includeArchived
 */
export function buildCategoryFilterParams(typeFilter, includeArchived) {
  const filters = { includeArchived: Boolean(includeArchived) };
  if (typeFilter === 'EXPENSE' || typeFilter === 'INCOME') {
    filters.type = typeFilter;
  }
  return filters;
}

/**
 * Builds the user-facing success message for DELETE /api/categories/:id based on
 * the backend's authoritative action ("deleted" vs "archived").
 * @param {{ action?: string, category?: { name?: string } }} result
 */
export function getDeleteResultMessage(result) {
  const name = result?.category?.name || 'Category';
  if (result?.action === 'archived') {
    return `"${name}" is in use and was archived to protect your financial history.`;
  }
  return `"${name}" deleted successfully.`;
}

export default function CategoriesPage() {
  const archivedCheckboxId = useId();

  const [categories, setCategories] = useState([]);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [formModal, setFormModal] = useState({
    isOpen: false,
    mode: 'create',
    category: null,
  });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [restoringIds, setRestoringIds] = useState(() => new Set());

  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const isDeletingRef = useRef(false);
  const restoringIdsRef = useRef(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Fetch categories whenever filters or refreshTick change, cancelling stale requests
  useEffect(() => {
    const controller = new AbortController();
    const currentRequestId = requestIdRef.current + 1;
    requestIdRef.current = currentRequestId;

    async function fetchCategories() {
      setIsLoading(true);
      setLoadError('');

      try {
        const filters = buildCategoryFilterParams(typeFilter, includeArchived);
        const items = await listCategories(filters, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          !isMountedRef.current ||
          requestIdRef.current !== currentRequestId
        ) {
          return;
        }

        setCategories(Array.isArray(items) ? items : []);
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
            : 'Unable to load categories. Please try again.'
        );
      } finally {
        if (
          !controller.signal.aborted &&
          isMountedRef.current &&
          requestIdRef.current === currentRequestId
        ) {
          setIsLoading(false);
        }
      }
    }

    fetchCategories();

    return () => {
      controller.abort();
    };
  }, [typeFilter, includeArchived, refreshTick]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  const handleOpenCreate = useCallback(() => {
    setActionError('');
    setFormModal({ isOpen: true, mode: 'create', category: null });
  }, []);

  const handleOpenEdit = useCallback((category) => {
    setActionError('');
    setFormModal({ isOpen: true, mode: 'edit', category });
  }, []);

  const handleCloseFormModal = useCallback(() => {
    setFormModal({ isOpen: false, mode: 'create', category: null });
  }, []);

  const handleFormSuccess = useCallback(
    (savedCategory, mode) => {
      setFormModal({ isOpen: false, mode: 'create', category: null });
      setActionError('');
      setSuccessMessage(
        mode === 'edit'
          ? `"${savedCategory.name}" updated successfully.`
          : `"${savedCategory.name}" created successfully.`
      );
      triggerRefresh();
    },
    [triggerRefresh]
  );

  const handleRequestDelete = useCallback((category) => {
    setActionError('');
    setDeleteError('');
    setDeleteTarget(category);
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
    setActionError('');

    try {
      const result = await deleteCategory(deleteTarget.id);
      if (!isMountedRef.current) {
        return;
      }
      setDeleteTarget(null);
      setSuccessMessage(getDeleteResultMessage(result));
      triggerRefresh();
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete category. Please try again.'
      );
    } finally {
      isDeletingRef.current = false;
      if (isMountedRef.current) {
        setIsDeleting(false);
      }
    }
  }, [deleteTarget, triggerRefresh]);

  const handleRestore = useCallback(
    async (category) => {
      if (!category?.id || restoringIdsRef.current.has(category.id)) {
        return;
      }

      restoringIdsRef.current.add(category.id);
      setRestoringIds(new Set(restoringIdsRef.current));
      setActionError('');
      setSuccessMessage('');

      try {
        const restored = await restoreCategory(category.id);
        if (!isMountedRef.current) {
          return;
        }
        setSuccessMessage(`"${restored.name}" restored successfully.`);
        triggerRefresh();
      } catch (err) {
        if (!isMountedRef.current) {
          return;
        }
        setActionError(
          err instanceof ApiError
            ? err.message
            : 'Unable to restore category. Please try again.'
        );
      } finally {
        restoringIdsRef.current.delete(category.id);
        if (isMountedRef.current) {
          setRestoringIds(new Set(restoringIdsRef.current));
        }
      }
    },
    [triggerRefresh]
  );

  const handleResetFilters = useCallback(() => {
    setTypeFilter('ALL');
    setIncludeArchived(false);
  }, []);

  const isFilteredEmpty = typeFilter !== 'ALL';

  return (
    <section className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Categories
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Organize your income and expense ledger with custom categories.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          + New Category
        </button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Filter categories by type"
          className="inline-flex flex-wrap gap-1.5"
        >
          {TYPE_FILTER_OPTIONS.map((option) => {
            const isActive = typeFilter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setTypeFilter(option.value)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none ${
                  isActive
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <label
          htmlFor={archivedCheckboxId}
          className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700 select-none"
        >
          <input
            id={archivedCheckboxId}
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          Show archived
        </label>
      </div>

      {/* Success & mutation error banners */}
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

      {/* Main list states */}
      {isLoading ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <LoadingSpinner label="Loading categories..." />
        </div>
      ) : loadError ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <ErrorBanner message={loadError} />
          <button
            type="button"
            onClick={triggerRefresh}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
          >
            Retry
          </button>
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          {isFilteredEmpty ? (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No matching categories
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                No {typeFilter.toLowerCase()} categories match your current filter.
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
                  New Category
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-slate-900">
                No categories yet
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Create your first income or expense category to start tracking transactions and budgets.
              </p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="mt-5 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Create your first category
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((category) => {
            const safeColor = getSafeCategoryColor(category.color);
            const isRestoringThis = restoringIds.has(category.id);
            const isDeletingThis = isDeleting && deleteTarget?.id === category.id;
            const isArchived = Boolean(category.isArchived);

            return (
              <article
                key={category.id}
                className={`flex flex-col justify-between rounded-xl border bg-white p-5 shadow-xs transition-colors ${
                  isArchived
                    ? 'border-slate-200 bg-slate-50/70'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-200"
                        style={
                          safeColor
                            ? { backgroundColor: safeColor }
                            : { backgroundColor: '#CBD5E1' }
                        }
                        aria-hidden="true"
                      />
                      <h2 className="truncate text-base font-semibold text-slate-900">
                        {category.name}
                      </h2>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        category.type === 'INCOME'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {category.type === 'INCOME' ? 'INCOME' : 'EXPENSE'}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    {category.icon && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                        Icon: {category.icon}
                      </span>
                    )}
                    {safeColor && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-slate-600">
                        {safeColor}
                      </span>
                    )}
                    {isArchived && (
                      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-semibold text-slate-700">
                        Archived
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  {isArchived ? (
                    <button
                      type="button"
                      onClick={() => handleRestore(category)}
                      disabled={isRestoringThis}
                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isRestoringThis ? 'Restoring...' : 'Restore'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(category)}
                        disabled={isDeletingThis}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestDelete(category)}
                        disabled={isDeletingThis}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isDeletingThis ? 'Deleting...' : 'Delete'}
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Category Modal */}
      <CategoryFormModal
        isOpen={formModal.isOpen}
        mode={formModal.mode}
        category={formModal.category}
        defaultType={typeFilter === 'INCOME' ? 'INCOME' : 'EXPENSE'}
        onClose={handleCloseFormModal}
        onSuccess={handleFormSuccess}
      />

      {/* Delete / Archive Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete category"
        message={
          deleteTarget
            ? `Delete "${deleteTarget.name}"? If this category is already referenced by transactions, budgets, or recurring expenses, it will be archived instead to protect your financial history.`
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
