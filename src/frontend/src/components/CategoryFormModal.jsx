import { useEffect, useId, useRef, useState } from 'react';
import { ApiError } from '../services/apiClient';
import { createCategory, updateCategory } from '../services/categoryService';
import ErrorBanner from './ErrorBanner';

export const CATEGORY_COLOR_PRESETS = [
  { hex: '#10B981', name: 'Emerald' },
  { hex: '#3B82F6', name: 'Blue' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#EF4444', name: 'Red' },
  { hex: '#8B5CF6', name: 'Violet' },
  { hex: '#EC4899', name: 'Pink' },
  { hex: '#14B8A6', name: 'Teal' },
  { hex: '#64748B', name: 'Slate' },
];

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function mapFieldErrors(errors = []) {
  const mapped = {};
  for (const item of errors) {
    if (item?.field && !mapped[item.field]) {
      mapped[item.field] = item.message;
    }
  }
  return mapped;
}

function normalizeOptionalField(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return null;
}

export default function CategoryFormModal({
  isOpen,
  mode,
  category = null,
  defaultType = 'EXPENSE',
  onClose,
  onSuccess,
}) {
  const isEditMode = mode ? mode === 'edit' : Boolean(category);

  const titleId = useId();
  const descriptionId = useId();
  const nameInputId = useId();
  const typeSelectId = useId();
  const iconInputId = useId();

  const dialogRef = useRef(null);
  const nameInputRef = useRef(null);
  const previousFocusRef = useRef(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);

  const [name, setName] = useState(() =>
    isEditMode && category ? category.name || '' : ''
  );
  const [type, setType] = useState(() =>
    isEditMode && category
      ? category.type || 'EXPENSE'
      : defaultType === 'INCOME'
        ? 'INCOME'
        : 'EXPENSE'
  );
  const [color, setColor] = useState(() =>
    isEditMode && category ? category.color || null : null
  );
  const [icon, setIcon] = useState(() =>
    isEditMode && category ? category.icon || '' : ''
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

  // Reset form state whenever the modal opens for a create or edit target
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    if (isEditMode && category) {
      setName(category.name || '');
      setType(category.type || 'EXPENSE');
      setColor(category.color || null);
      setIcon(category.icon || '');
    } else {
      setName('');
      setType(defaultType === 'INCOME' ? 'INCOME' : 'EXPENSE');
      setColor(null);
      setIcon('');
    }
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
  }, [isOpen, isEditMode, category, defaultType]);

  // Accessible dialog focus management, Escape-to-cancel, Tab focus trap, and scroll lock
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    nameInputRef.current?.focus();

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

  if (!isOpen) {
    return null;
  }

  const normalizedPresetSet = new Set(
    CATEGORY_COLOR_PRESETS.map((preset) => preset.hex.toUpperCase())
  );
  const hasCustomHexColor =
    typeof color === 'string' &&
    HEX_COLOR_REGEX.test(color.trim()) &&
    !normalizedPresetSet.has(color.trim().toUpperCase());

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }

    isSubmittingRef.current = true;
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
    setIsSubmitting(true);

    const trimmedName = name.trim();
    const normalizedColor = normalizeOptionalField(color);
    const normalizedIcon = normalizeOptionalField(icon);

    try {
      let savedCategory;
      if (isEditMode && category) {
        // Never send immutable type or userId on PATCH updates
        savedCategory = await updateCategory(category.id, {
          name: trimmedName,
          color: normalizedColor,
          icon: normalizedIcon,
        });
      } else {
        savedCategory = await createCategory({
          name: trimmedName,
          type,
          color: normalizedColor,
          icon: normalizedIcon,
        });
      }

      if (isMountedRef.current) {
        onSuccess?.(savedCategory, isEditMode ? 'edit' : 'create');
      }
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        const mapped = mapFieldErrors(err.errors);
        setFieldErrors(mapped);
        setGeneralErrors(
          err.errors.filter(
            (item) =>
              !['name', 'type', 'color', 'icon'].includes(item?.field)
          )
        );
      } else {
        setErrorMessage(
          isEditMode
            ? 'Unable to save category changes. Please try again.'
            : 'Unable to create category. Please try again.'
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
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              {isEditMode ? 'Edit category' : 'Create category'}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-slate-600">
              {isEditMode
                ? 'Update the category name, color, or icon label.'
                : 'Add a new income or expense category to organize your ledger.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={isSubmitting}
            aria-label="Close category dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <ErrorBanner message={errorMessage} errors={generalErrors} />

          {/* Category Name */}
          <div>
            <label
              htmlFor={nameInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Category name
            </label>
            <input
              ref={nameInputRef}
              id={nameInputId}
              name="name"
              type="text"
              maxLength={80}
              required
              disabled={isSubmitting}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Groceries, Rent, Salary"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.name && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.name}</p>
            )}
          </div>

          {/* Category Type (selectable on create, read-only on edit) */}
          <div>
            {isEditMode ? (
              <>
                <span className="block text-sm font-medium text-slate-700">
                  Category type
                </span>
                <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      type === 'INCOME'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {type === 'INCOME' ? 'Income' : 'Expense'}
                  </span>
                  <span className="text-xs text-slate-500">
                    Read-only to protect existing financial history
                  </span>
                </div>
              </>
            ) : (
              <>
                <label
                  htmlFor={typeSelectId}
                  className="block text-sm font-medium text-slate-700"
                >
                  Category type
                </label>
                <select
                  id={typeSelectId}
                  name="type"
                  disabled={isSubmitting}
                  value={type}
                  onChange={(e) => setType(e.target.value)}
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

          {/* Optional Color Presets */}
          <div>
            <span className="block text-sm font-medium text-slate-700">
              Color <span className="font-normal text-slate-500">(optional)</span>
            </span>
            <div
              role="group"
              aria-label="Select category color"
              className="mt-2 flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                disabled={isSubmitting}
                aria-pressed={color === null}
                onClick={() => setColor(null)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                  color === null
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                None
              </button>

              {CATEGORY_COLOR_PRESETS.map((preset) => {
                const isSelected =
                  typeof color === 'string' &&
                  color.trim().toUpperCase() === preset.hex.toUpperCase();
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    disabled={isSubmitting}
                    aria-label={`${preset.name} (${preset.hex})`}
                    aria-pressed={isSelected}
                    title={preset.name}
                    onClick={() => setColor(preset.hex)}
                    className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform focus-visible:ring-2 focus-visible:ring-slate-700 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                      isSelected
                        ? 'scale-110 border-slate-900'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  >
                    {isSelected && (
                      <span className="text-xs font-bold text-white" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}

              {hasCustomHexColor && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: color.trim() }}
                    aria-hidden="true"
                  />
                  {color.trim()}
                </span>
              )}
            </div>
            {fieldErrors.color && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.color}</p>
            )}
          </div>

          {/* Optional Icon Label */}
          <div>
            <label
              htmlFor={iconInputId}
              className="block text-sm font-medium text-slate-700"
            >
              Icon label{' '}
              <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <input
              id={iconInputId}
              name="icon"
              type="text"
              maxLength={50}
              disabled={isSubmitting}
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              placeholder="e.g. cart, home, wallet"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100"
            />
            {fieldErrors.icon && (
              <p className="mt-1 text-xs text-red-600">{fieldErrors.icon}</p>
            )}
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
                  : 'Creating...'
                : isEditMode
                  ? 'Save'
                  : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
