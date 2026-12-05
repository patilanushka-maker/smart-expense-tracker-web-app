import { apiClient } from './apiClient.js';

/**
 * Trims optional string fields and normalizes empty/whitespace-only strings to null,
 * while preserving explicit null values supported by the backend Zod schemas.
 * @param {string | null | undefined} value
 * @returns {string | null | undefined}
 */
function normalizeOptionalText(value) {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return value;
}

/**
 * Lists categories owned by the authenticated user via GET /api/categories.
 * Supports optional { type, includeArchived } filters and forwards request options
 * (such as { signal } from AbortController).
 * @param {{ type?: 'INCOME' | 'EXPENSE', includeArchived?: boolean }} [filters]
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function listCategories(filters = {}, options = {}) {
  const params = new URLSearchParams();

  if (typeof filters?.type === 'string' && filters.type.trim() !== '') {
    params.set('type', filters.type.trim());
  }

  if (typeof filters?.includeArchived === 'boolean') {
    params.set('includeArchived', String(filters.includeArchived));
  }

  const query = params.toString();
  const endpoint = query ? `/categories?${query}` : '/categories';
  const data = await apiClient.get(endpoint, options);
  return data.categories;
}

/**
 * Creates a category via POST /api/categories sending only backend-accepted fields:
 * name, type, and optional color/icon (never userId or extra keys).
 * @param {{ name: string, type: 'INCOME' | 'EXPENSE', color?: string | null, icon?: string | null }} payload
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function createCategory(payload = {}, options = {}) {
  const body = {
    name: typeof payload.name === 'string' ? payload.name.trim() : payload.name,
    type: typeof payload.type === 'string' ? payload.type.trim() : payload.type,
  };

  if (payload.color !== undefined) {
    body.color = normalizeOptionalText(payload.color);
  }

  if (payload.icon !== undefined) {
    body.icon = normalizeOptionalText(payload.icon);
  }

  const data = await apiClient.post('/categories', body, options);
  return data.category;
}

/**
 * Partially updates an existing category via PATCH /api/categories/:id.
 * Sends only backend-accepted mutable fields (name, color, icon) and never sends
 * immutable type or userId.
 * @param {string} id
 * @param {{ name?: string, color?: string | null, icon?: string | null }} payload
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function updateCategory(id, payload = {}, options = {}) {
  const body = {};

  if (payload.name !== undefined) {
    body.name =
      typeof payload.name === 'string' ? payload.name.trim() : payload.name;
  }

  if (payload.color !== undefined) {
    body.color = normalizeOptionalText(payload.color);
  }

  if (payload.icon !== undefined) {
    body.icon = normalizeOptionalText(payload.icon);
  }

  const data = await apiClient.patch(
    `/categories/${encodeURIComponent(id)}`,
    body,
    options
  );
  return data.category;
}

/**
 * Deletes an unused category or archives an in-use category via DELETE /api/categories/:id.
 * Returns { action: 'deleted' | 'archived', category }.
 * @param {string} id
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function deleteCategory(id, options = {}) {
  return apiClient.delete(`/categories/${encodeURIComponent(id)}`, options);
}

/**
 * Restores an archived category via PATCH /api/categories/:id/restore.
 * @param {string} id
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function restoreCategory(id, options = {}) {
  const data = await apiClient.patch(
    `/categories/${encodeURIComponent(id)}/restore`,
    undefined,
    options
  );
  return data.category;
}
