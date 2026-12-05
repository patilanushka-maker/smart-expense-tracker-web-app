import { apiClient } from './apiClient.js';

const VALID_FREQUENCIES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

const RECURRING_EXPENSE_ALLOWED_FIELDS = [
  'title',
  'description',
  'amount',
  'currency',
  'frequency',
  'startDate',
  'endDate',
  'nextDueDate',
  'categoryId',
  'isActive',
];

const NULLABLE_OPTIONAL_FIELDS = new Set([
  'description',
  'endDate',
  'categoryId',
]);

/**
 * Builds a strict allowlisted POST/PATCH body for /api/recurring-expenses:
 * - Never sends userId or unknown fields.
 * - Omitted (undefined) fields are never included (preserving PATCH omission semantics).
 * - Explicit null values are preserved for nullable fields (description, endDate, categoryId),
 *   and blank strings on those nullable fields normalize cleanly to null.
 * - amount remains an exact trimmed decimal string (never JS float arithmetic).
 * - isActive is preserved as a boolean without silent coercion.
 */
function buildRecurringExpenseBody(payload = {}) {
  const body = {};

  for (const key of RECURRING_EXPENSE_ALLOWED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) {
      continue;
    }

    const value = payload[key];
    if (value === undefined) {
      continue;
    }

    if (key === 'amount') {
      body.amount = typeof value === 'string' ? value.trim() : value;
      continue;
    }

    if (key === 'isActive') {
      body.isActive = value;
      continue;
    }

    if (NULLABLE_OPTIONAL_FIELDS.has(key)) {
      if (value === null) {
        body[key] = null;
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        body[key] = trimmed === '' ? null : trimmed;
      } else {
        body[key] = value;
      }
      continue;
    }

    body[key] = typeof value === 'string' ? value.trim() : value;
  }

  return body;
}

/**
 * Lists recurring expenses owned by the authenticated user via
 * GET /api/recurring-expenses.
 * Supports optional { frequency, isActive, categoryId } filters and forwards
 * request options (such as { signal } from AbortController).
 * Returns the array of serialized recurring expense objects.
 */
export async function listRecurringExpenses(filters = {}, options = {}) {
  const params = new URLSearchParams();

  if (typeof filters?.frequency === 'string') {
    const trimmedFreq = filters.frequency.trim();
    if (VALID_FREQUENCIES.has(trimmedFreq)) {
      params.set('frequency', trimmedFreq);
    }
  }

  if (typeof filters?.isActive === 'boolean') {
    params.set('isActive', String(filters.isActive));
  } else if (typeof filters?.isActive === 'string') {
    const trimmedActive = filters.isActive.trim();
    if (trimmedActive === 'true' || trimmedActive === 'false') {
      params.set('isActive', trimmedActive);
    }
  }

  if (
    typeof filters?.categoryId === 'string' &&
    filters.categoryId.trim() !== ''
  ) {
    params.set('categoryId', filters.categoryId.trim());
  }

  const query = params.toString();
  const endpoint = query
    ? `/recurring-expenses?${query}`
    : '/recurring-expenses';
  const data = await apiClient.get(endpoint, options);
  return data.recurringExpenses;
}

/**
 * Creates a recurring expense via POST /api/recurring-expenses sending only
 * allowlisted fields (never userId or unknown properties).
 * Returns the created recurring expense.
 */
export async function createRecurringExpense(payload = {}, options = {}) {
  const body = buildRecurringExpenseBody(payload);
  const data = await apiClient.post('/recurring-expenses', body, options);
  return data.recurringExpense;
}

/**
 * Partially updates a recurring expense via PATCH /api/recurring-expenses/:id.
 * Preserves omission semantics for undefined fields and explicit null for
 * clearing nullable fields (description, endDate, categoryId). Never sends userId.
 * Returns the updated recurring expense.
 */
export async function updateRecurringExpense(id, payload = {}, options = {}) {
  const body = buildRecurringExpenseBody(payload);
  const data = await apiClient.patch(
    `/recurring-expenses/${encodeURIComponent(id)}`,
    body,
    options
  );
  return data.recurringExpense;
}

/**
 * Deletes an unused recurring expense or deactivates a linked recurring expense
 * via DELETE /api/recurring-expenses/:id.
 * Preserves and returns { action: 'deleted' | 'deactivated', recurringExpense }.
 */
export async function deleteRecurringExpense(id, options = {}) {
  return apiClient.delete(
    `/recurring-expenses/${encodeURIComponent(id)}`,
    options
  );
}
