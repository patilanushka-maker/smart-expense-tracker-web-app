import { apiClient } from './apiClient.js';

// Positive unsigned DECIMAL(14,2) string: 1-12 integer digits, optional 1-2 decimal places
const POSITIVE_REFUND_DECIMAL_REGEX = /^\d{1,12}(\.\d{1,2})?$/;

const CREATE_ALLOWED_FIELDS = [
  'type',
  'kind',
  'originalAmount',
  'originalCurrency',
  'baseCurrency',
  'exchangeRate',
  'convertedAmount',
  'exchangeRateDate',
  'transactionDate',
  'description',
  'notes',
  'paymentMethod',
  'categoryId',
  'recurringExpenseId',
  'parentTransactionId',
];

const UPDATE_ALLOWED_FIELDS = [...CREATE_ALLOWED_FIELDS];

const FINANCIAL_STRING_FIELDS = new Set([
  'originalAmount',
  'exchangeRate',
  'convertedAmount',
]);

const NULLABLE_OPTIONAL_TEXT_FIELDS = new Set([
  'notes',
  'paymentMethod',
  'categoryId',
  'recurringExpenseId',
  'parentTransactionId',
  'exchangeRateDate',
]);

/**
 * Converts a validated positive refund amount string (e.g. "50.25") into a
 * negative decimal string ("-50.25") using pure string validation with zero
 * JavaScript floating-point arithmetic.
 * @param {string} amountStr
 * @returns {string}
 */
export function toNegativeRefundAmountString(amountStr) {
  if (typeof amountStr !== 'string') {
    throw new Error('Refund amount must be a positive decimal string');
  }

  const trimmed = amountStr.trim();
  if (!POSITIVE_REFUND_DECIMAL_REGEX.test(trimmed)) {
    throw new Error(
      'Refund amount must be a positive decimal string with up to 12 integer digits and 2 decimal places'
    );
  }

  if (!/[1-9]/.test(trimmed)) {
    throw new Error('Refund amount must be greater than 0');
  }

  return `-${trimmed}`;
}

/**
 * Builds a strict allowlisted request body for POST/PATCH transaction calls.
 * - Omitted (undefined) fields are never added (preserving PATCH omission semantics).
 * - Explicit null values are preserved for clearing nullable backend fields.
 * - Financial strings are trimmed only and never converted to JS numbers or silently altered.
 */
function buildTransactionBody(payload = {}, allowedFields) {
  const body = {};

  for (const key of allowedFields) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) {
      continue;
    }

    const value = payload[key];
    if (value === undefined) {
      continue;
    }

    if (value === null) {
      body[key] = null;
      continue;
    }

    if (FINANCIAL_STRING_FIELDS.has(key)) {
      body[key] = typeof value === 'string' ? value.trim() : value;
      continue;
    }

    if (NULLABLE_OPTIONAL_TEXT_FIELDS.has(key)) {
      if (typeof value === 'string') {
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
 * Lists transactions owned by the authenticated user via GET /api/transactions.
 * Strictly allowlists supported pagination, sort, and filter query parameters
 * and forwards request options (such as { signal } from AbortController).
 * Returns { transactions, pagination }.
 */
export async function listTransactions(filters = {}, options = {}) {
  const params = new URLSearchParams();

  if (filters?.page !== undefined && filters?.page !== null && String(filters.page).trim() !== '') {
    params.set('page', String(filters.page).trim());
  }

  if (filters?.limit !== undefined && filters?.limit !== null && String(filters.limit).trim() !== '') {
    params.set('limit', String(filters.limit).trim());
  }

  if (typeof filters?.sortOrder === 'string' && filters.sortOrder.trim() !== '') {
    params.set('sortOrder', filters.sortOrder.trim());
  }

  if (typeof filters?.type === 'string' && filters.type.trim() !== '') {
    params.set('type', filters.type.trim());
  }

  if (typeof filters?.kind === 'string' && filters.kind.trim() !== '') {
    params.set('kind', filters.kind.trim());
  }

  if (typeof filters?.categoryId === 'string' && filters.categoryId.trim() !== '') {
    params.set('categoryId', filters.categoryId.trim());
  }

  if (typeof filters?.startDate === 'string' && filters.startDate.trim() !== '') {
    params.set('startDate', filters.startDate.trim());
  }

  if (typeof filters?.endDate === 'string' && filters.endDate.trim() !== '') {
    params.set('endDate', filters.endDate.trim());
  }

  const query = params.toString();
  const endpoint = query ? `/transactions?${query}` : '/transactions';
  return apiClient.get(endpoint, options);
}

/**
 * Creates a transaction via POST /api/transactions sending only allowlisted fields
 * (never userId or unsupported properties). Returns the created transaction.
 */
export async function createTransaction(payload = {}, options = {}) {
  const body = buildTransactionBody(payload, CREATE_ALLOWED_FIELDS);
  const data = await apiClient.post('/transactions', body, options);
  return data.transaction;
}

/**
 * Partially updates a transaction via PATCH /api/transactions/:id.
 * Preserves omission semantics for undefined fields and preserves explicit null
 * values when intentionally clearing nullable fields. Never sends userId.
 */
export async function updateTransaction(id, payload = {}, options = {}) {
  const body = buildTransactionBody(payload, UPDATE_ALLOWED_FIELDS);
  const data = await apiClient.patch(
    `/transactions/${encodeURIComponent(id)}`,
    body,
    options
  );
  return data.transaction;
}

/**
 * Deletes a transaction via DELETE /api/transactions/:id.
 * Returns the deleted transaction record or propagates backend ApiError (e.g. 409).
 */
export async function deleteTransaction(id, options = {}) {
  const data = await apiClient.delete(
    `/transactions/${encodeURIComponent(id)}`,
    options
  );
  return data.transaction;
}
