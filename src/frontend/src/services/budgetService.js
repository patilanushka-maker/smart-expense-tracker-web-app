import { apiClient } from './apiClient.js';

const BUDGET_ALLOWED_FIELDS = [
  'month',
  'year',
  'limitAmount',
  'categoryId',
  'currency',
  'alertThresholdPercent',
];

const INTEGER_FIELDS = new Set(['month', 'year', 'alertThresholdPercent']);
const UNSIGNED_INT_REGEX = /^\d+$/;
const VALID_SCOPES = new Set(['overall', 'category']);

/**
 * Converts clean integer inputs (JSON integer or unsigned digit string) to a
 * JSON integer without silently truncating floats or coercing invalid strings.
 */
function normalizeStrictInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && UNSIGNED_INT_REGEX.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  // Preserve invalid values unchanged so backend validation rejects them cleanly
  return value;
}

/**
 * Parses a valid bounded integer filter for GET query construction, returning
 * null when absent or invalid so invalid filters are omitted.
 */
function parseBoundedQueryInt(value, min, max) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= min && value <= max
      ? String(value)
      : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!UNSIGNED_INT_REGEX.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return parsed >= min && parsed <= max ? String(parsed) : null;
  }
  return null;
}

/**
 * Builds a strict allowlisted POST/PATCH body for /api/budgets:
 * - Omitted (undefined) fields are never included (preserving PATCH omission semantics).
 * - Explicit categoryId: null is preserved (overall monthly budget).
 * - limitAmount remains an exact trimmed decimal string (never JS float math).
 * - month, year, and alertThresholdPercent are sent as JSON integers.
 */
function buildBudgetBody(payload = {}) {
  const body = {};

  for (const key of BUDGET_ALLOWED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) {
      continue;
    }

    const value = payload[key];
    if (value === undefined) {
      continue;
    }

    if (key === 'categoryId') {
      if (value === null) {
        body.categoryId = null;
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        body.categoryId = trimmed === '' ? null : trimmed;
      } else {
        body.categoryId = value;
      }
      continue;
    }

    if (key === 'limitAmount') {
      body.limitAmount = typeof value === 'string' ? value.trim() : value;
      continue;
    }

    if (INTEGER_FIELDS.has(key)) {
      body[key] = normalizeStrictInteger(value);
      continue;
    }

    body[key] = typeof value === 'string' ? value.trim() : value;
  }

  return body;
}

/**
 * Lists budgets owned by the authenticated user via GET /api/budgets.
 * Supports optional { month, year, categoryId, scope } filters and forwards
 * request options (such as { signal } from AbortController).
 * Returns the array of budget objects with backend-computed summaries.
 */
export async function listBudgets(filters = {}, options = {}) {
  const params = new URLSearchParams();

  const validMonth = parseBoundedQueryInt(filters?.month, 1, 12);
  if (validMonth !== null) {
    params.set('month', validMonth);
  }

  const validYear = parseBoundedQueryInt(filters?.year, 2000, 2100);
  if (validYear !== null) {
    params.set('year', validYear);
  }

  if (typeof filters?.categoryId === 'string' && filters.categoryId.trim() !== '') {
    params.set('categoryId', filters.categoryId.trim());
  }

  if (typeof filters?.scope === 'string') {
    const trimmedScope = filters.scope.trim();
    if (VALID_SCOPES.has(trimmedScope)) {
      params.set('scope', trimmedScope);
    }
  }

  const query = params.toString();
  const endpoint = query ? `/budgets?${query}` : '/budgets';
  const data = await apiClient.get(endpoint, options);
  return data.budgets;
}

/**
 * Creates a monthly budget via POST /api/budgets sending only allowlisted fields
 * (never userId or unknown properties). Returns the created budget with summary.
 */
export async function createBudget(payload = {}, options = {}) {
  const body = buildBudgetBody(payload);
  const data = await apiClient.post('/budgets', body, options);
  return data.budget;
}

/**
 * Partially updates a monthly budget via PATCH /api/budgets/:id.
 * Preserves omission semantics for undefined fields and preserves explicit
 * categoryId: null for overall budgets. Never sends userId.
 */
export async function updateBudget(id, payload = {}, options = {}) {
  const body = buildBudgetBody(payload);
  const data = await apiClient.patch(
    `/budgets/${encodeURIComponent(id)}`,
    body,
    options
  );
  return data.budget;
}

/**
 * Deletes an owned monthly budget via DELETE /api/budgets/:id.
 */
export async function deleteBudget(id, options = {}) {
  const data = await apiClient.delete(
    `/budgets/${encodeURIComponent(id)}`,
    options
  );
  return data.budget;
}
