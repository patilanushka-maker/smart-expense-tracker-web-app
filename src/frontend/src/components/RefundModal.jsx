import { useEffect, useId, useRef, useState } from 'react';
import { ApiError } from '../services/apiClient.js';
import {
  createTransaction,
  toNegativeRefundAmountString,
} from '../services/transactionService.js';
import ErrorBanner from './ErrorBanner.jsx';
import {
  getLocalTodayDateString,
  isValidDateInput,
} from './TransactionFormModal.jsx';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Resolves the categoryId to assign to a refund: uses the parent's category ONLY
 * when it is still active and has type EXPENSE; otherwise returns null.
 */
export function resolveRefundCategoryId(parentTransaction) {
  const cat = parentTransaction?.category;
  if (cat && !cat.isArchived && cat.type === 'EXPENSE' && cat.id) {
    return cat.id;
  }
  return null;
}

/**
 * Determines the FX handling mode for a refund based on the parent expense's
 * exact stored currency and exchange-rate fields:
 * - 'same-currency': originalCurrency === baseCurrency (omit FX fields; backend sets rate=1)
 * - 'cross-currency-with-fx': cross-currency parent with explicit exchangeRate
 *   (carry over exact exchangeRate and optional exchangeRateDate so the backend
 *   computes the negative convertedAmount in Prisma.Decimal)
 * - 'cross-currency-no-fx': cross-currency parent without usable FX information
 *   (never invent a rate; recorded unconverted in originalCurrency and validated
 *   in originalCurrency by the backend, excluded from baseCurrency budgets/reports)
 */
export function getRefundFxContext(parentTransaction) {
  if (!parentTransaction) {
    return { mode: 'same-currency', exchangeRate: null, exchangeRateDate: null };
  }

  const isCrossCurrency =
    parentTransaction.originalCurrency !== parentTransaction.baseCurrency;

  if (!isCrossCurrency) {
    return { mode: 'same-currency', exchangeRate: null, exchangeRateDate: null };
  }

  const rate =
    typeof parentTransaction.exchangeRate === 'string'
      ? parentTransaction.exchangeRate.trim()
      : '';
  const rateDate =
    typeof parentTransaction.exchangeRateDate === 'string'
      ? parentTransaction.exchangeRateDate.trim()
      : '';

  if (rate !== '') {
    return {
      mode: 'cross-currency-with-fx',
      exchangeRate: rate,
      exchangeRateDate: rateDate !== '' ? rateDate : null,
    };
  }

  return {
    mode: 'cross-currency-no-fx',
    exchangeRate: null,
    exchangeRateDate: null,
  };
}

/**
 * Builds the strict POST /api/transactions payload for a REFUND against a
 * STANDARD EXPENSE parent without inventing exchange rates, calculating
 * convertedAmount in the frontend, or using float math.
 */
export function buildRefundPayload(parentTransaction, formState) {
  const negativeAmount = toNegativeRefundAmountString(formState.refundAmount);
  const trimmedDescription = formState.description.trim();
  const fallbackDescription = `Refund: ${parentTransaction.description || 'Expense'}`.slice(
    0,
    255
  );
  const fx = getRefundFxContext(parentTransaction);

  const payload = {
    type: 'EXPENSE',
    kind: 'REFUND',
    originalAmount: negativeAmount,
    originalCurrency: parentTransaction.originalCurrency,
    baseCurrency: parentTransaction.baseCurrency,
    transactionDate: formState.transactionDate.trim(),
    description: trimmedDescription || fallbackDescription,
    categoryId: resolveRefundCategoryId(parentTransaction),
    parentTransactionId: parentTransaction.id,
  };

  if (fx.mode === 'cross-currency-with-fx') {
    payload.exchangeRate = fx.exchangeRate;
    if (fx.exchangeRateDate) {
      payload.exchangeRateDate = fx.exchangeRateDate;
    }
  }

  const trimmedNotes = formState.notes.trim();
  if (trimmedNotes !== '') {
    payload.notes = trimmedNotes;
  }

  return payload;
}

function createInitialRefundState(parentTransaction) {
  const defaultDesc = parentTransaction?.description
    ? `Refund: ${parentTransaction.description}`.slice(0, 255)
    : 'Refund';
  return {
    refundAmount: '',
    transactionDate: getLocalTodayDateString(),
    description: defaultDesc,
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

export default function RefundModal({
  isOpen,
  parentTransaction = null,
  onClose,
  onSuccess,
}) {
  const titleId = useId();
  const descriptionId = useId();
  const amountInputId = useId();
  const dateInputId = useId();
  const descInputId = useId();
  const notesInputId = useId();

  const dialogRef = useRef(null);
  const amountInputRef = useRef(null);
  const previousFocusRef = useRef(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  const [formState, setFormState] = useState(() =>
    createInitialRefundState(parentTransaction)
  );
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

  useEffect(() => {
    if (!isOpen || !parentTransaction) {
      return;
    }
    setFormState(createInitialRefundState(parentTransaction));
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
  }, [isOpen, parentTransaction]);

  // Accessible dialog focus management, Escape-to-cancel, Tab focus trap, and scroll lock
  useEffect(() => {
    if (!isOpen || !parentTransaction) {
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
  }, [isOpen, parentTransaction, onClose]);

  if (!isOpen || !parentTransaction) {
    return null;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }

    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);

    const localErrors = {};
    if (!isValidDateInput(formState.transactionDate)) {
      localErrors.transactionDate =
        'Refund date must be a valid calendar date (YYYY-MM-DD)';
    }
    if (formState.description.trim() === '') {
      localErrors.description = 'Description is required';
    }

    let payload;
    try {
      payload = buildRefundPayload(parentTransaction, formState);
    } catch (err) {
      localErrors.originalAmount =
        err?.message || 'Refund amount must be a positive decimal string';
    }

    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setErrorMessage('Please correct the highlighted fields.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const createdRefund = await createTransaction(payload);
      if (isMountedRef.current) {
        onSuccess?.(createdRefund);
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        setFieldErrors(mapFieldErrors(err.errors));
        setGeneralErrors(
          err.errors.filter(
            (item) =>
              !['originalAmount', 'transactionDate', 'description', 'notes'].includes(
                item?.field
              )
          )
        );
      } else {
        setErrorMessage('Unable to record refund. Please try again.');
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

  const fxContext = getRefundFxContext(parentTransaction);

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
        className="my-8 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Record refund
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-600">
              Enter a positive refund amount. Cumulative refunds are validated
              against the parent expense by the backend.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={isSubmitting}
            aria-label="Close refund dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {/* Parent expense summary */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Parent expense
          </p>
          <p className="mt-1 font-semibold text-slate-900">
            {parentTransaction.description}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Original amount:{' '}
              <strong className="font-semibold text-slate-900">
                {parentTransaction.originalAmount}{' '}
                {parentTransaction.originalCurrency}
              </strong>
            </span>
            <span>
              Date:{' '}
              <strong className="font-medium text-slate-800">
                {parentTransaction.transactionDate}
              </strong>
            </span>
          </div>
          {fxContext.mode === 'cross-currency-with-fx' && (
            <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              Preserving parent exchange rate{' '}
              <strong className="font-mono font-semibold">
                {fxContext.exchangeRate}
              </strong>{' '}
              ({parentTransaction.originalCurrency} →{' '}
              {parentTransaction.baseCurrency}
              {fxContext.exchangeRateDate
                ? `, rate date ${fxContext.exchangeRateDate}`
                : ''}
              ). The backend will calculate the converted refund amount using
              exact decimal precision.
            </p>
          )}
          {fxContext.mode === 'cross-currency-no-fx' && (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This cross-currency expense has no stored exchange rate. No rate
              will be invented: this refund will be recorded unconverted in{' '}
              <strong>{parentTransaction.originalCurrency}</strong> (validated
              against the parent in {parentTransaction.originalCurrency} only)
              and will not reduce {parentTransaction.baseCurrency} budgets or
              reports until a valid exchange rate is added.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <ErrorBanner message={errorMessage} errors={generalErrors} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={amountInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Refund amount ({parentTransaction.originalCurrency})
              </label>
              <input
                ref={amountInputRef}
                id={amountInputId}
                name="refundAmount"
                type="text"
                inputMode="decimal"
                required
                disabled={isSubmitting}
                value={formState.refundAmount}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    refundAmount: e.target.value,
                  }))
                }
                placeholder="e.g. 50.00"
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.originalAmount ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.originalAmount}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">
                  Enter a positive amount (stored as a negative refund).
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={dateInputId}
                className="block text-sm font-medium text-slate-700"
              >
                Refund date
              </label>
              <input
                id={dateInputId}
                name="transactionDate"
                type="date"
                required
                disabled={isSubmitting}
                value={formState.transactionDate}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    transactionDate: e.target.value,
                  }))
                }
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              {fieldErrors.transactionDate && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.transactionDate}
                </p>
              )}
            </div>
          </div>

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
              onChange={(e) =>
                setFormState((prev) => ({
                  ...prev,
                  description: e.target.value,
                }))
              }
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.description && (
              <p className="mt-1 text-xs text-red-600">
                {fieldErrors.description}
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
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, notes: e.target.value }))
              }
              placeholder="Optional refund reference or note"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.notes && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.notes}</p>
            )}
          </div>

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
              {isSubmitting ? 'Recording refund...' : 'Record refund'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
