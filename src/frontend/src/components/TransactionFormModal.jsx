import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env.js';
import { useAuth } from '../hooks/useAuth.js';
import { ApiError } from '../services/apiClient.js';
import { listCategories } from '../services/categoryService.js';
import {
  createTransaction,
  updateTransaction,
} from '../services/transactionService.js';
import ErrorBanner from './ErrorBanner.jsx';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Returns the browser's local calendar date in YYYY-MM-DD format
 * (never using toISOString(), which shifts to UTC).
 * @param {Date} [date]
 * @returns {string}
 */
export function getLocalTodayDateString(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates a YYYY-MM-DD string as a real Gregorian calendar date.
 * @param {string} value
 * @returns {boolean}
 */
export function isValidDateInput(value) {
  if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) {
    return false;
  }
  const [year, month, day] = value
    .trim()
    .split('-')
    .map((n) => Number.parseInt(n, 10));
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Returns selectable categories for the chosen transaction type:
 * - Only active categories matching selectedType.
 * - In edit mode, if the existing transaction already belongs to an archived
 *   category of matching type, includes that unchanged archived category so
 *   editing unrelated fields preserves it without allowing other archived ones.
 */
export function getSelectableCategories(
  activeCategories = [],
  selectedType,
  existingTransaction = null
) {
  const matchingActive = activeCategories.filter(
    (cat) => cat && !cat.isArchived && cat.type === selectedType
  );

  const existingCat = existingTransaction?.category;
  if (
    existingCat &&
    existingCat.isArchived &&
    existingCat.type === selectedType &&
    !matchingActive.some((c) => c.id === existingCat.id)
  ) {
    return [existingCat, ...matchingActive];
  }

  return matchingActive;
}

/**
 * Builds the strict POST /api/transactions payload from create form state.
 * Never computes convertedAmount or invents exchange rates.
 */
export function buildTransactionCreatePayload(formState, baseCurrency) {
  const isCrossCurrency = formState.originalCurrency !== baseCurrency;
  const payload = {
    type: formState.type,
    kind: formState.kind,
    originalAmount: formState.originalAmount.trim(),
    originalCurrency: formState.originalCurrency,
    baseCurrency,
    transactionDate: formState.transactionDate.trim(),
    description: formState.description.trim(),
  };

  if (formState.categoryId) {
    payload.categoryId = formState.categoryId;
  }

  const trimmedPayment = formState.paymentMethod.trim();
  if (trimmedPayment !== '') {
    payload.paymentMethod = trimmedPayment;
  }

  const trimmedNotes = formState.notes.trim();
  if (trimmedNotes !== '') {
    payload.notes = trimmedNotes;
  }

  if (isCrossCurrency) {
    const trimmedRate = formState.exchangeRate.trim();
    const trimmedRateDate = formState.exchangeRateDate.trim();
    if (trimmedRate !== '') {
      payload.exchangeRate = trimmedRate;
      if (trimmedRateDate !== '') {
        payload.exchangeRateDate = trimmedRateDate;
      }
    }
  }

  return payload;
}

/**
 * Builds a minimal, safe PATCH /api/transactions/:id payload enforcing all
 * preservation rules:
 * - Sends only fields changed by the user (omitting untouched fields).
 * - Never turns omitted optional fields into null.
 * - Sends explicit null only when intentionally clearing a nullable field.
 * - Preserves existing exchangeRate/exchangeRateDate during unrelated edits.
 * - Clears both exchangeRate and exchangeRateDate to null when deliberately cleared
 *   or when switching from cross-currency back to same-currency.
 * - Preserves existing kind, parentTransactionId, and recurringExpenseId (never sent).
 */
export function buildTransactionPatchPayload(existingTx, formState) {
  const patch = {};
  const isRefund = existingTx.kind === 'REFUND';

  // Preserve kind, parentTransactionId, and recurringExpenseId (never mutated here)
  if (!isRefund && formState.type !== existingTx.type) {
    patch.type = formState.type;
  }

  const trimmedAmount = formState.originalAmount.trim();
  if (trimmedAmount !== existingTx.originalAmount) {
    patch.originalAmount = trimmedAmount;
  }

  const wasSameCurrency = existingTx.originalCurrency === existingTx.baseCurrency;
  const isNowSameCurrency =
    formState.originalCurrency === existingTx.baseCurrency;

  if (formState.originalCurrency !== existingTx.originalCurrency) {
    patch.originalCurrency = formState.originalCurrency;
  }

  if (isNowSameCurrency) {
    // Clear stale cross-currency FX values when switching back to same-currency
    if (!wasSameCurrency) {
      patch.exchangeRate = null;
      patch.exchangeRateDate = null;
    }
  } else {
    const prevRate = wasSameCurrency ? '' : existingTx.exchangeRate || '';
    const prevRateDate = existingTx.exchangeRateDate || '';
    const nextRate = formState.exchangeRate.trim();
    const nextRateDate = formState.exchangeRateDate.trim();

    if (nextRate === '') {
      // Deliberately cleared an existing FX rate OR switched from same-currency without a rate
      if (prevRate !== '' || wasSameCurrency) {
        patch.exchangeRate = null;
        patch.exchangeRateDate = null;
      }
    } else {
      if (nextRate !== prevRate) {
        patch.exchangeRate = nextRate;
      }
      if (nextRateDate !== prevRateDate) {
        patch.exchangeRateDate = nextRateDate === '' ? null : nextRateDate;
      }
    }
  }

  const trimmedDate = formState.transactionDate.trim();
  if (trimmedDate !== existingTx.transactionDate) {
    patch.transactionDate = trimmedDate;
  }

  const trimmedDescription = formState.description.trim();
  if (trimmedDescription !== existingTx.description) {
    patch.description = trimmedDescription;
  }

  const nextCategoryId = formState.categoryId || null;
  const prevCategoryId = existingTx.categoryId || null;
  if (nextCategoryId !== prevCategoryId) {
    patch.categoryId = nextCategoryId;
  }

  const nextPaymentMethod =
    formState.paymentMethod.trim() === ''
      ? null
      : formState.paymentMethod.trim();
  const prevPaymentMethod = existingTx.paymentMethod ?? null;
  if (nextPaymentMethod !== prevPaymentMethod) {
    patch.paymentMethod = nextPaymentMethod;
  }

  const nextNotes =
    formState.notes.trim() === '' ? null : formState.notes.trim();
  const prevNotes = existingTx.notes ?? null;
  if (nextNotes !== prevNotes) {
    patch.notes = nextNotes;
  }

  return patch;
}

function createInitialFormState(isEditMode, transaction, baseCurrency) {
  if (isEditMode && transaction) {
    const isSameCurrency =
      transaction.originalCurrency === transaction.baseCurrency;
    return {
      type: transaction.type || 'EXPENSE',
      kind: transaction.kind || 'STANDARD',
      originalAmount: transaction.originalAmount || '',
      originalCurrency: transaction.originalCurrency || baseCurrency,
      exchangeRate: isSameCurrency ? '' : transaction.exchangeRate || '',
      exchangeRateDate: isSameCurrency
        ? ''
        : transaction.exchangeRateDate || '',
      transactionDate:
        transaction.transactionDate || getLocalTodayDateString(),
      description: transaction.description || '',
      categoryId: transaction.categoryId || '',
      paymentMethod: transaction.paymentMethod || '',
      notes: transaction.notes || '',
    };
  }

  return {
    type: 'EXPENSE',
    kind: 'STANDARD',
    originalAmount: '',
    originalCurrency: baseCurrency,
    exchangeRate: '',
    exchangeRateDate: '',
    transactionDate: getLocalTodayDateString(),
    description: '',
    categoryId: '',
    paymentMethod: '',
    notes: '',
  };
}

function mapFieldErrors(errors = []) {
  const mapped = {};
  for (const item of errors) {
    if (item?.field && !mapped[item.field]) {
      mapped[item.field] = item.message;
    }
  }
  return mapped;
}

const MAPPED_FIELDS = new Set([
  'type',
  'kind',
  'originalAmount',
  'originalCurrency',
  'exchangeRate',
  'exchangeRateDate',
  'transactionDate',
  'description',
  'categoryId',
  'paymentMethod',
  'notes',
]);

export default function TransactionFormModal({
  isOpen,
  mode,
  transaction = null,
  categories: providedCategories = null,
  onClose,
  onSuccess,
}) {
  const { user } = useAuth();
  const isEditMode = mode ? mode === 'edit' : Boolean(transaction);
  const effectiveBaseCurrency =
    isEditMode && transaction?.baseCurrency
      ? transaction.baseCurrency
      : user?.baseCurrency || DEFAULT_CURRENCY;

  const titleId = useId();
  const descriptionId = useId();
  const typeSelectId = useId();
  const kindSelectId = useId();
  const amountInputId = useId();
  const currencySelectId = useId();
  const rateInputId = useId();
  const rateDateInputId = useId();
  const dateInputId = useId();
  const descInputId = useId();
  const categorySelectId = useId();
  const paymentInputId = useId();
  const notesInputId = useId();

  const dialogRef = useRef(null);
  const amountInputRef = useRef(null);
  const previousFocusRef = useRef(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  const [formState, setFormState] = useState(() =>
    createInitialFormState(isEditMode, transaction, effectiveBaseCurrency)
  );
  const [loadedCategories, setLoadedCategories] = useState(() =>
    Array.isArray(providedCategories) ? providedCategories : []
  );
  const [isLoadingCategories, setIsLoadingCategories] = useState(false);
  const [categoriesError, setCategoriesError] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalErrors, setGeneralErrors] = useState([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Re-initialize form values whenever modal opens for create or edit
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFormState(
      createInitialFormState(isEditMode, transaction, effectiveBaseCurrency)
    );
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
  }, [isOpen, isEditMode, transaction, effectiveBaseCurrency]);

  // Load active categories when modal opens (unless explicitly passed by parent)
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    if (Array.isArray(providedCategories)) {
      setLoadedCategories(providedCategories);
      setCategoriesError('');
      setIsLoadingCategories(false);
      return undefined;
    }

    const controller = new AbortController();
    setIsLoadingCategories(true);
    setCategoriesError('');

    listCategories({ includeArchived: false }, { signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setLoadedCategories(Array.isArray(items) ? items : []);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return;
        }
        if (isMountedRef.current) {
          setCategoriesError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load active categories.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && isMountedRef.current) {
          setIsLoadingCategories(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [isOpen, providedCategories]);

  // Accessible dialog focus management, Escape-to-cancel, Tab focus trap, and scroll lock
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    amountInputRef.current?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (!isSubmittingRef.current) {
          event.preventDefault();
          onClose?.();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (
        previousFocusRef.current &&
        typeof previousFocusRef.current.focus === 'function'
      ) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  const selectableCategories = useMemo(
    () =>
      getSelectableCategories(
        loadedCategories,
        formState.type,
        isEditMode ? transaction : null
      ),
    [loadedCategories, formState.type, isEditMode, transaction]
  );

  if (!isOpen) {
    return null;
  }

  const isEditingRefund = isEditMode && transaction?.kind === 'REFUND';
  const isCrossCurrency = formState.originalCurrency !== effectiveBaseCurrency;

  function updateField(field, value) {
    setFormState((prev) => {
      const next = { ...prev, [field]: value };
      // Clear mismatched category when switching EXPENSE <-> INCOME
      if (field === 'type' && prev.type !== value) {
        const validIds = new Set(
          getSelectableCategories(
            loadedCategories,
            value,
            isEditMode ? transaction : null
          ).map((c) => c.id)
        );
        if (next.categoryId && !validIds.has(next.categoryId)) {
          next.categoryId = '';
        }
      }
      // Clear FX inputs in UI when switching back to same-currency
      if (field === 'originalCurrency' && value === effectiveBaseCurrency) {
        next.exchangeRate = '';
        next.exchangeRateDate = '';
      }
      return next;
    });
  }

  function validateBeforeSubmit() {
    const localErrors = {};

    if (formState.originalAmount.trim() === '') {
      localErrors.originalAmount = 'Amount is required';
    }

    if (!isValidDateInput(formState.transactionDate)) {
      localErrors.transactionDate =
        'Transaction date must be a valid calendar date (YYYY-MM-DD)';
    }

    if (formState.description.trim() === '') {
      localErrors.description = 'Description is required';
    }

    if (
      isCrossCurrency &&
      formState.exchangeRateDate.trim() !== '' &&
      formState.exchangeRate.trim() === ''
    ) {
      localErrors.exchangeRateDate =
        'Exchange rate date requires an exchange rate';
    } else if (
      isCrossCurrency &&
      formState.exchangeRateDate.trim() !== '' &&
      !isValidDateInput(formState.exchangeRateDate)
    ) {
      localErrors.exchangeRateDate =
        'Exchange rate date must be a valid calendar date (YYYY-MM-DD)';
    }

    return localErrors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }

    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);

    const localErrors = validateBeforeSubmit();
    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setErrorMessage('Please correct the highlighted fields.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      let savedTransaction;
      if (isEditMode && transaction) {
        const patch = buildTransactionPatchPayload(transaction, formState);
        if (Object.keys(patch).length === 0) {
          setErrorMessage('No changes to save.');
          return;
        }
        savedTransaction = await updateTransaction(transaction.id, patch);
      } else {
        const payload = buildTransactionCreatePayload(
          formState,
          effectiveBaseCurrency
        );
        savedTransaction = await createTransaction(payload);
      }

      if (isMountedRef.current) {
        onSuccess?.(savedTransaction, isEditMode ? 'edit' : 'create');
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        setFieldErrors(mapFieldErrors(err.errors));
        setGeneralErrors(
          err.errors.filter((item) => !MAPPED_FIELDS.has(item?.field))
        );
      } else {
        setErrorMessage(
          isEditMode
            ? 'Unable to save transaction changes. Please try again.'
            : 'Unable to create transaction. Please try again.'
        );
      }
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  }

  function handleBackdropClick(event) {
    if (event.target === event.currentTarget && !isSubmittingRef.current) {
      onClose?.();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      onClick={handleBackdropClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="my-8 w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              {isEditMode
                ? isEditingRefund
                  ? 'Edit refund transaction'
                  : 'Edit transaction'
                : 'Add transaction'}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? isEditingRefund
                  ? 'Update refund details. Refund type, kind, and parent link are preserved.'
                  : 'Update transaction details. Unchanged fields remain preserved.'
                : 'Record an income, expense, or signed adjustment in your ledger.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={isSubmitting}
            aria-label="Close transaction dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <ErrorBanner message={errorMessage} errors={generalErrors} />
          {categoriesError && <ErrorBanner message={categoriesError} />}

          {/* Type & Kind row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              {isEditingRefund ? (
                <>
                  <span className="block text-sm font-medium text-slate-700">
                    Type
                  </span>
                  <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700">
                    Expense (Refund)
                  </div>
                </>
              ) : (
                <>
                  <label
                    htmlFor={typeSelectId}
                    className="block text-sm font-medium text-slate-700"
                  >
                    Type
                  </label>
                  <select
                    id={typeSelectId}
                    name="type"
                    disabled={isSubmitting}
                    value={formState.type}
                    onChange={(e) => updateField('type', e.target.value)}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                  >
                    <option value="EXPENSE">Expense</option>
                    <option value="INCOME">Income</option>
                  </select>
                  {fieldErrors.type && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors.type}
                    </p>
                  )}
                </>
              )}
            </div>

            <div>
              {isEditMode ? (
                <>
                  <span className="block text-sm font-medium text-slate-700">
                    Kind
                  </span>
                  <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700">
                    {formState.kind === 'REFUND'
                      ? 'Refund (preserved)'
                      : formState.kind === 'ADJUSTMENT'
                        ? 'Adjustment (preserved)'
                        : 'Standard (preserved)'}
                  </div>
                </>
              ) : (
                <>
                  <label
                    htmlFor={kindSelectId}
                    className="block text-sm font-medium text-slate-700"
                  >
                    Kind
                  </label>
                  <select
                    id={kindSelectId}
                    name="kind"
                    disabled={isSubmitting}
                    value={formState.kind}
                    onChange={(e) => updateField('kind', e.target.value)}
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="ADJUSTMENT">Adjustment (signed)</option>
                  </select>
                  {fieldErrors.kind && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors.kind}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Amount & Currency row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={amountInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Amount
              </label>
              <input
                ref={amountInputRef}
                id={amountInputId}
                name="originalAmount"
                type="text"
                inputMode="decimal"
                required
                disabled={isSubmitting}
                value={formState.originalAmount}
                onChange={(e) => updateField('originalAmount', e.target.value)}
                placeholder={
                  isEditingRefund
                    ? '-50.00'
                    : formState.kind === 'ADJUSTMENT'
                      ? '25.00 or -25.00'
                      : '450.50'
                }
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.originalAmount ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.originalAmount}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  {isEditingRefund
                    ? 'Refund amounts must remain negative (e.g. -50.00).'
                    : formState.kind === 'ADJUSTMENT'
                      ? 'Non-zero decimal string (positive or negative).'
                      : 'Exact positive decimal string (up to 2 decimal places).'}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={currencySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Original currency
              </label>
              <select
                id={currencySelectId}
                name="originalCurrency"
                disabled={isSubmitting}
                value={formState.originalCurrency}
                onChange={(e) =>
                  updateField('originalCurrency', e.target.value)
                }
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              {fieldErrors.originalCurrency && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.originalCurrency}
                </p>
              )}
            </div>
          </div>

          {/* Optional Cross-Currency FX section */}
          {isCrossCurrency && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Cross-currency conversion ({formState.originalCurrency} →{' '}
                  {effectiveBaseCurrency})
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Leaving the exchange rate blank saves this transaction without
                  conversion. The backend computes converted amounts using exact
                  decimal precision when a rate is provided.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={rateInputId}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Exchange rate (optional)
                  </label>
                  <input
                    id={rateInputId}
                    name="exchangeRate"
                    type="text"
                    inputMode="decimal"
                    disabled={isSubmitting}
                    value={formState.exchangeRate}
                    onChange={(e) =>
                      updateField('exchangeRate', e.target.value)
                    }
                    placeholder="e.g. 84.25000000"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                  {fieldErrors.exchangeRate && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors.exchangeRate}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={rateDateInputId}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Exchange-rate date (optional)
                  </label>
                  <input
                    id={rateDateInputId}
                    name="exchangeRateDate"
                    type="date"
                    disabled={isSubmitting}
                    value={formState.exchangeRateDate}
                    onChange={(e) =>
                      updateField('exchangeRateDate', e.target.value)
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
                  />
                  {fieldErrors.exchangeRateDate && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors.exchangeRateDate}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Date & Category row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={dateInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Transaction date
              </label>
              <input
                id={dateInputId}
                name="transactionDate"
                type="date"
                required
                disabled={isSubmitting}
                value={formState.transactionDate}
                onChange={(e) => updateField('transactionDate', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.transactionDate && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.transactionDate}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={categorySelectId}
                className="block text-sm font-medium text-slate-700"
              >
                Category{' '}
                <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <select
                id={categorySelectId}
                name="categoryId"
                disabled={isSubmitting || isLoadingCategories}
                value={formState.categoryId}
                onChange={(e) => updateField('categoryId', e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                <option value="">
                  {isLoadingCategories ? 'Loading categories...' : 'Uncategorized'}
                </option>
                {selectableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.isArchived ? `${cat.name} (Archived)` : cat.name}
                  </option>
                ))}
              </select>
              {fieldErrors.categoryId && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.categoryId}
                </p>
              )}
            </div>
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor={descInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Description
            </label>
            <input
              id={descInputId}
              name="description"
              type="text"
              maxLength={255}
              required
              disabled={isSubmitting}
              value={formState.description}
              onChange={(e) => updateField('description', e.target.value)}
              placeholder="e.g. Monthly groceries, Freelance payout"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.description && (
              <p className="mt-1 text-xs text-red-600">
                {fieldErrors.description}
              </p>
            )}
          </div>

          {/* Payment Method & Notes */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={paymentInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Payment method{' '}
                <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                id={paymentInputId}
                name="paymentMethod"
                type="text"
                maxLength={50}
                disabled={isSubmitting}
                value={formState.paymentMethod}
                onChange={(e) => updateField('paymentMethod', e.target.value)}
                placeholder="e.g. UPI, Card, Cash"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.paymentMethod && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.paymentMethod}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={notesInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Notes{' '}
                <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                id={notesInputId}
                name="notes"
                type="text"
                maxLength={2000}
                disabled={isSubmitting}
                value={formState.notes}
                onChange={(e) => updateField('notes', e.target.value)}
                placeholder="Optional memo"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.notes && (
                <p className="mt-1 text-xs text-red-600">{fieldErrors.notes}</p>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => onClose?.()}
              disabled={isSubmitting}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? isEditMode
                  ? 'Saving...'
                  : 'Adding...'
                : isEditMode
                  ? 'Save changes'
                  : 'Add transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
