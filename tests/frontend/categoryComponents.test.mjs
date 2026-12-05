import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(pathToFileURL(path.join(frontendDir, 'package.json')));
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

/**
 * Bundles a JSX component in memory using Vite's existing esbuild (externalizing
 * React so the same React runtime renders it with renderToStaticMarkup).
 */
async function loadJsxComponent(relPath) {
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

describe('Phase 4 Step 2.2 — ConfirmDialog & CategoryFormModal', () => {
  it('ConfirmDialog renders accessible dialog semantics, destructive variant, processing state, and error alert', async () => {
    const { default: ConfirmDialog } = await loadJsxComponent(
      'src/components/ConfirmDialog.jsx'
    );

    // Closed returns empty markup
    assert.equal(
      renderToStaticMarkup(React.createElement(ConfirmDialog, { isOpen: false })),
      ''
    );

    // Open destructive dialog with custom text and error banner
    const html = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        isOpen: true,
        title: 'Delete category',
        message: 'Unused categories are deleted; used categories are archived.',
        confirmLabel: 'Delete',
        cancelLabel: 'Keep',
        variant: 'destructive',
        isProcessing: true,
        processingLabel: 'Deleting...',
        errorMessage: 'Unable to delete category',
      })
    );

    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes('aria-modal="true"'));
    assert.ok(html.includes('Delete category'));
    assert.ok(html.includes('Unused categories are deleted'));
    assert.ok(html.includes('bg-red-600'));
    assert.ok(html.includes('Deleting...'));
    assert.ok(html.includes('Keep'));
    assert.ok(html.includes('disabled=""'));
    assert.ok(html.includes('role="alert"'));
    assert.ok(html.includes('Unable to delete category'));
  });

  it('CategoryFormModal renders Create mode and Edit mode (read-only type) with accessible markup', async () => {
    const { default: CategoryFormModal, CATEGORY_COLOR_PRESETS } =
      await loadJsxComponent('src/components/CategoryFormModal.jsx');

    assert.ok(CATEGORY_COLOR_PRESETS.length >= 6);

    // Closed returns empty markup
    assert.equal(
      renderToStaticMarkup(React.createElement(CategoryFormModal, { isOpen: false })),
      ''
    );

    // Create mode: selectable EXPENSE/INCOME type + Create button
    const createHtml = renderToStaticMarkup(
      React.createElement(CategoryFormModal, {
        isOpen: true,
        mode: 'create',
      })
    );
    assert.ok(createHtml.includes('role="dialog"'));
    assert.ok(createHtml.includes('aria-modal="true"'));
    assert.ok(createHtml.includes('Create category'));
    assert.ok(createHtml.includes('<select'));
    assert.ok(createHtml.includes('value="EXPENSE"'));
    assert.ok(createHtml.includes('value="INCOME"'));
    assert.ok(createHtml.includes('>Create</button>'));
    assert.ok(createHtml.includes('>Cancel</button>'));

    // Edit mode: no <select name="type">, read-only type explanation, Save button
    const editHtml = renderToStaticMarkup(
      React.createElement(CategoryFormModal, {
        isOpen: true,
        mode: 'edit',
        category: {
          id: '11111111-2222-4333-8444-555555555555',
          name: 'Groceries',
          type: 'EXPENSE',
          color: '#10B981',
          icon: 'cart',
        },
      })
    );
    assert.ok(editHtml.includes('Edit category'));
    assert.equal(editHtml.includes('name="type"'), false);
    assert.ok(editHtml.includes('Read-only to protect existing financial history'));
    assert.ok(editHtml.includes('>Save</button>'));
  });

  it('Both components avoid unsafe APIs and CategoryFormModal uses synchronous useRef lock', () => {
    const modalSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/CategoryFormModal.jsx'),
      'utf8'
    );
    const dialogSrc = fs.readFileSync(
      path.join(frontendDir, 'src/components/ConfirmDialog.jsx'),
      'utf8'
    );

    for (const [name, src] of [
      ['CategoryFormModal.jsx', modalSrc],
      ['ConfirmDialog.jsx', dialogSrc],
    ]) {
      assert.equal(src.includes('dangerouslySetInnerHTML'), false, `${name} must not use dangerouslySetInnerHTML`);
      assert.equal(src.includes('localStorage'), false, `${name} must not use localStorage`);
      assert.equal(src.includes('sessionStorage'), false, `${name} must not use sessionStorage`);
      assert.equal(/\bfetch\s*\(/.test(src), false, `${name} must not call fetch directly`);
    }

    assert.ok(modalSrc.includes('isSubmittingRef = useRef(false)'));
    assert.ok(modalSrc.includes('if (isSubmittingRef.current)'));
    assert.ok(modalSrc.includes('isSubmittingRef.current = false'));
  });
});
