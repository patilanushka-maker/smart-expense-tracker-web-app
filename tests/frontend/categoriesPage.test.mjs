import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { listCategories } from '../../src/frontend/src/services/categoryService.js';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadJsxModule(relPath) {
  const absPath = path.resolve(frontendDir, relPath);
  const result = await esbuild.build({
    entryPoints: [absPath],
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    platform: 'neutral',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    plugins: [
      {
        name: 'resolve-frontend-deps',
        setup(build) {
          build.onResolve({ filter: /^react(\/.*)?$/ }, (args) => ({
            path: pathToFileURL(frontendRequire.resolve(args.path)).href,
            external: true,
          }));
        },
      },
    ],
  });

  const code = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

describe('Phase 4 Step 2.3 — CategoriesPage Helpers, Render & Concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('Validates category colors strictly, builds exact filter params, and distinguishes deleted vs archived messages', async () => {
    const {
      getSafeCategoryColor,
      buildCategoryFilterParams,
      getDeleteResultMessage,
    } = await loadJsxModule('src/pages/CategoriesPage.jsx');

    // Safe hex color validation prevents arbitrary CSS injection
    assert.equal(getSafeCategoryColor('#10B981'), '#10B981');
    assert.equal(getSafeCategoryColor(' #3b82f6 '), '#3b82f6');
    assert.equal(getSafeCategoryColor('red; background:url(x)'), null);
    assert.equal(getSafeCategoryColor('#fff'), null);
    assert.equal(getSafeCategoryColor(''), null);
    assert.equal(getSafeCategoryColor(null), null);

    // Filter parameter builder matches backend query params
    assert.deepEqual(buildCategoryFilterParams('ALL', false), {
      includeArchived: false,
    });
    assert.deepEqual(buildCategoryFilterParams('EXPENSE', false), {
      type: 'EXPENSE',
      includeArchived: false,
    });
    assert.deepEqual(buildCategoryFilterParams('INCOME', true), {
      type: 'INCOME',
      includeArchived: true,
    });

    // Distinct delete vs archive feedback messages
    const deletedMsg = getDeleteResultMessage({
      action: 'deleted',
      category: { name: 'Snacks' },
    });
    const archivedMsg = getDeleteResultMessage({
      action: 'archived',
      category: { name: 'Rent' },
    });
    assert.ok(deletedMsg.includes('Snacks') && deletedMsg.toLowerCase().includes('deleted'));
    assert.ok(
      archivedMsg.includes('Rent') &&
        archivedMsg.toLowerCase().includes('archived') &&
        archivedMsg.toLowerCase().includes('history')
    );
    assert.notEqual(deletedMsg, archivedMsg);
  });

  it('Renders accessible header, type filters, archived toggle, New Category CTA, and initial loading state', async () => {
    const { default: CategoriesPage } = await loadJsxModule(
      'src/pages/CategoriesPage.jsx'
    );

    const html = renderToStaticMarkup(React.createElement(CategoriesPage));
    assert.ok(html.includes('>Categories</h1>'));
    assert.ok(html.includes('+ New Category'));
    assert.ok(html.includes('aria-label="Filter categories by type"'));
    assert.ok(html.includes('>All</button>'));
    assert.ok(html.includes('>Expense</button>'));
    assert.ok(html.includes('>Income</button>'));
    assert.ok(html.includes('Show archived'));
    assert.ok(html.includes('Loading categories...'));
  });

  it('Cancels stale listCategories requests via AbortController so newer filter results win', async () => {
    globalThis.fetch = async (url, init) => {
      const isExpense = String(url).includes('type=EXPENSE');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  categories: [
                    { id: isExpense ? 'c-exp' : 'c-inc', name: isExpense ? 'Food' : 'Salary' },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }, isExpense ? 60 : 5);

        init.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };

    const staleController = new AbortController();
    const freshController = new AbortController();

    const stalePromise = listCategories(
      { type: 'EXPENSE', includeArchived: false },
      { signal: staleController.signal }
    );
    // User switches filter to INCOME before EXPENSE resolves
    staleController.abort();
    const freshPromise = listCategories(
      { type: 'INCOME', includeArchived: false },
      { signal: freshController.signal }
    );

    await assert.rejects(() => stalePromise, (err) => err.name === 'AbortError');
    const freshResult = await freshPromise;
    assert.equal(freshResult.length, 1);
    assert.equal(freshResult[0].name, 'Salary');
  });

  it('Enforces security invariants, AbortController + requestId guards, and synchronous useRef mutation locks', () => {
    const src = fs.readFileSync(
      path.join(frontendDir, 'src/pages/CategoriesPage.jsx'),
      'utf8'
    );

    assert.equal(/\bfetch\s*\(/.test(src), false, 'CategoriesPage must not call fetch directly');
    assert.equal(src.includes('localStorage'), false);
    assert.equal(src.includes('sessionStorage'), false);
    assert.equal(src.includes('dangerouslySetInnerHTML'), false);
    assert.equal(src.includes('userId'), false);

    assert.ok(src.includes('new AbortController()'));
    assert.ok(src.includes('requestIdRef'));
    assert.ok(src.includes('isDeletingRef = useRef(false)'));
    assert.ok(src.includes('restoringIdsRef = useRef(new Set())'));
  });
});
