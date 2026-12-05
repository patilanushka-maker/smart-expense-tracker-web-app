import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  clearCsrfToken,
} from '../../src/frontend/src/services/apiClient.js';
import {
  createCategory,
  deleteCategory,
  listCategories,
  restoreCategory,
  updateCategory,
} from '../../src/frontend/src/services/categoryService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_ID = '11111111-2222-4333-8444-555555555555';
const CSRF_TOKEN = 'f'.repeat(64);

describe('Phase 4 Step 2.1 — Frontend Category Service', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearCsrfToken();
  });

  it('Builds listCategories URLs safely, omits missing/unknown filters, and forwards AbortSignal', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse(200, {
        success: true,
        message: 'Categories retrieved successfully',
        data: { categories: [{ id: SAMPLE_ID, name: 'Groceries', type: 'EXPENSE' }] },
      });
    };

    // 1. No filters -> bare /categories
    const list1 = await listCategories();
    assert.equal(list1.length, 1);
    assert.ok(calls[0].url.endsWith('/api/categories'));
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.credentials, 'include');

    // 2. type filter only (omits includeArchived, ignores userId and unknown keys)
    await listCategories({ type: ' EXPENSE ', userId: 'spoofed', extra: 'ignore' });
    assert.ok(calls[1].url.endsWith('/api/categories?type=EXPENSE'));

    // 3. includeArchived only (omits empty type)
    await listCategories({ type: '   ', includeArchived: true });
    assert.ok(calls[2].url.endsWith('/api/categories?includeArchived=true'));

    // 4. Both filters + AbortController signal forwarded cleanly
    const controller = new AbortController();
    await listCategories(
      { type: 'INCOME', includeArchived: false },
      { signal: controller.signal }
    );
    assert.ok(
      calls[3].url.endsWith('/api/categories?type=INCOME&includeArchived=false')
    );
    assert.equal(calls[3].init.signal, controller.signal);
  });

  it('Sends POST /categories with only allowed fields, trimmed values, and null normalization', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        credentials: init.credentials,
        body: JSON.parse(init.body),
      });
      return jsonResponse(201, {
        success: true,
        message: 'Category created successfully',
        data: {
          category: {
            id: SAMPLE_ID,
            name: 'Groceries',
            type: 'EXPENSE',
            color: null,
            icon: null,
            isArchived: false,
          },
        },
      });
    };

    // Empty/whitespace optional color & icon normalize to null; userId & extra keys stripped
    const created = await createCategory({
      name: '  Groceries  ',
      type: ' EXPENSE ',
      color: '   ',
      icon: '',
      userId: 'spoofed-user',
      isArchived: true,
    });
    assert.equal(created.id, SAMPLE_ID);
    assert.equal(calls[0].method, 'POST');
    assert.ok(calls[0].url.endsWith('/api/categories'));
    assert.equal(calls[0].credentials, 'include');
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      name: 'Groceries',
      type: 'EXPENSE',
      color: null,
      icon: null,
    });

    // Trimmed non-empty color/icon and omitted undefined fields
    await createCategory({
      name: ' Salary ',
      type: 'INCOME',
      color: ' #10B981 ',
      icon: ' wallet ',
    });
    assert.deepEqual(calls[1].body, {
      name: 'Salary',
      type: 'INCOME',
      color: '#10B981',
      icon: 'wallet',
    });

    // Omitted optional fields stay omitted; explicit null preserved
    await createCategory({
      name: 'Rent',
      type: 'EXPENSE',
      color: null,
    });
    assert.deepEqual(calls[2].body, {
      name: 'Rent',
      type: 'EXPENSE',
      color: null,
    });
  });

  it('Sends PATCH /categories/:id with only mutable fields and never leaks type or userId', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        body: JSON.parse(init.body),
      });
      return jsonResponse(200, {
        success: true,
        message: 'Category updated successfully',
        data: {
          category: {
            id: SAMPLE_ID,
            name: 'Supermarket',
            type: 'EXPENSE',
            color: null,
            icon: 'cart',
            isArchived: false,
          },
        },
      });
    };

    const updated = await updateCategory(SAMPLE_ID, {
      name: '  Supermarket  ',
      type: 'INCOME', // immutable — MUST NOT be sent
      userId: 'spoofed-user', // MUST NOT be sent
      color: '   ', // empty -> null
      icon: ' cart ',
      isDefault: true, // unknown — MUST NOT be sent
    });

    assert.equal(updated.name, 'Supermarket');
    assert.equal(calls[0].method, 'PATCH');
    assert.ok(calls[0].url.endsWith(`/api/categories/${SAMPLE_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.deepEqual(calls[0].body, {
      name: 'Supermarket',
      color: null,
      icon: 'cart',
    });
    assert.equal('type' in calls[0].body, false);
    assert.equal('userId' in calls[0].body, false);

    // Partial update preserves explicit null and omits undefined keys
    await updateCategory(SAMPLE_ID, { icon: null });
    assert.deepEqual(calls[1].body, { icon: null });
  });

  it('Sends DELETE /categories/:id and PATCH /categories/:id/restore correctly', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      calls.push({
        url: String(url),
        method: init.method,
        headers: init.headers,
        body: init.body,
      });

      if (init.method === 'DELETE') {
        return jsonResponse(200, {
          success: true,
          message: 'Category is in use and has been archived',
          data: {
            action: 'archived',
            category: { id: SAMPLE_ID, name: 'Travel', isArchived: true },
          },
        });
      }

      return jsonResponse(200, {
        success: true,
        message: 'Category restored successfully',
        data: {
          category: { id: SAMPLE_ID, name: 'Travel', isArchived: false },
        },
      });
    };

    const deleteRes = await deleteCategory(SAMPLE_ID);
    assert.equal(deleteRes.action, 'archived');
    assert.equal(deleteRes.category.isArchived, true);
    assert.equal(calls[0].method, 'DELETE');
    assert.ok(calls[0].url.endsWith(`/api/categories/${SAMPLE_ID}`));
    assert.equal(calls[0].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.equal(calls[0].body, undefined);

    const restored = await restoreCategory(SAMPLE_ID);
    assert.equal(restored.isArchived, false);
    assert.equal(calls[1].method, 'PATCH');
    assert.ok(calls[1].url.endsWith(`/api/categories/${SAMPLE_ID}/restore`));
    assert.equal(calls[1].headers['X-CSRF-Token'], CSRF_TOKEN);
    assert.equal(calls[1].body, undefined);
  });

  it('Preserves backend ApiError status, message, and Zod validation errors', async () => {
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/auth/csrf-token')) {
        return jsonResponse(200, {
          success: true,
          data: { csrfToken: CSRF_TOKEN },
        });
      }
      return jsonResponse(409, {
        success: false,
        message:
          'An archived category with this name and type already exists. Restore it instead.',
        errors: [{ field: 'name', message: 'Duplicate category name' }],
      });
    };

    await assert.rejects(
      () => createCategory({ name: 'Travel', type: 'EXPENSE' }),
      (err) =>
        err instanceof ApiError &&
        err.status === 409 &&
        err.message.includes('Restore it instead') &&
        err.errors.length === 1 &&
        err.errors[0].field === 'name'
    );
  });
});
