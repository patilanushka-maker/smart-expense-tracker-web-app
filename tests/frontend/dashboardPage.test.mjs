import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const frontendDir = path.resolve('src/frontend');
const frontendRequire = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const esbuild = frontendRequire('esbuild');
const React = frontendRequire('react');
const { renderToStaticMarkup } = frontendRequire('react-dom/server');

async function loadDashboardModules() {
  const entryCode = `
    export * as DashboardPageMod from './src/pages/DashboardPage.jsx';
    export { AuthContext } from './src/context/AuthContext.jsx';
    export { MemoryRouter } from 'react-router-dom';
  `;
  const result = await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir: frontendDir,
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    platform: 'browser',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    plugins: [
      {
        name: 'resolve-frontend-react',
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
  return import(
    `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  );
}

const modules = await loadDashboardModules();
const {
  default: DashboardPage,
  DASHBOARD_FEATURE_LINKS,
  getCurrencyLabel,
} = modules.DashboardPageMod;
const { AuthContext, MemoryRouter } = modules;

function renderDashboard(authValue) {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/dashboard'] },
      React.createElement(
        AuthContext.Provider,
        { value: authValue },
        React.createElement(DashboardPage)
      )
    )
  );
}

describe('DashboardPage — Foundation Shell', () => {
  it('renders welcome heading, authenticated account info, base currency, session security, and getting started', () => {
    const html = renderDashboard({
      user: {
        id: 'user-1',
        name: 'Anushka',
        email: 'anushka.very.long.email.address@example.test',
        baseCurrency: 'INR',
      },
      isAuthenticated: true,
      isLoading: false,
    });

    assert.match(html, /Welcome back, Anushka/);
    assert.match(html, /anushka\.very\.long\.email\.address@example\.test/);
    assert.match(
      html,
      /title="anushka\.very\.long\.email\.address@example\.test"/
    );
    assert.match(html, /Base Currency/);
    assert.match(html, />INR</);
    assert.match(html, /INR — Indian Rupee/);
    assert.match(html, /Session Security/);
    assert.match(html, /HTTP-only Cookie Active/);
    assert.match(html, /Protected with CSRF verification/);
    assert.match(html, /Getting started/);

    // Ensure Phase 4 placeholder banner and development copy are completely removed
    assert.doesNotMatch(html, /Phase 4 Foundation Shell/i);
    assert.doesNotMatch(html, /Backend API ready/i);
    assert.doesNotMatch(html, /Coming next/i);
  });

  it('renders React Router links for all five workspace sections', () => {
    const html = renderDashboard({
      user: {
        id: 'user-2',
        name: 'Priya',
        email: 'priya@example.test',
        baseCurrency: 'USD',
      },
      isAuthenticated: true,
      isLoading: false,
    });

    assert.equal(DASHBOARD_FEATURE_LINKS.length, 5);
    for (const route of [
      '/transactions',
      '/categories',
      '/budgets',
      '/recurring',
      '/reports',
    ]) {
      assert.ok(
        html.includes(`href="${route}"`),
        `Expected navigation link to ${route}`
      );
    }

    assert.match(html, /Transactions/);
    assert.match(html, /Categories/);
    assert.match(html, /Budgets/);
    assert.match(html, /Recurring Expenses/);
    assert.match(html, /Reports &amp; Analytics/);
  });

  it('renders a loading state cleanly when auth is still loading', () => {
    const html = renderDashboard({
      user: null,
      isAuthenticated: false,
      isLoading: true,
    });

    assert.match(html, /Loading your workspace\.\.\./);
    assert.doesNotMatch(html, /Welcome back/);
  });

  it('handles missing or partial user data gracefully with safe defaults', () => {
    const htmlMissing = renderDashboard({
      user: null,
      isAuthenticated: true,
      isLoading: false,
    });

    assert.match(htmlMissing, /Welcome back<\/h1>/);
    assert.match(htmlMissing, /Not available/);
    assert.match(htmlMissing, /Authenticated workspace member/);
    assert.match(htmlMissing, />INR</);
    assert.match(htmlMissing, /INR — Indian Rupee/);

    const htmlBlank = renderDashboard({
      user: { name: '   ', email: '', baseCurrency: '  ' },
      isAuthenticated: true,
      isLoading: false,
    });

    assert.match(htmlBlank, /Welcome back<\/h1>/);
    assert.match(htmlBlank, /Not available/);
    assert.match(htmlBlank, />INR</);
  });

  it('resolves known and custom currency labels safely', () => {
    assert.equal(getCurrencyLabel('USD'), 'USD — US Dollar ($)');
    assert.equal(getCurrencyLabel('INR'), 'INR — Indian Rupee (₹)');
    assert.equal(getCurrencyLabel(''), 'INR — Indian Rupee (₹)');
    assert.equal(getCurrencyLabel(undefined), 'INR — Indian Rupee (₹)');
    assert.equal(getCurrencyLabel('CHF'), 'CHF');
  });

  it('enforces responsive overflow-prevention classes and security invariants', () => {
    const dashboardSrc = fs.readFileSync(
      path.join(frontendDir, 'src/pages/DashboardPage.jsx'),
      'utf8'
    );
    const layoutSrc = fs.readFileSync(
      path.join(frontendDir, 'src/layouts/AppLayout.jsx'),
      'utf8'
    );

    // Overflow prevention in DashboardPage and AppLayout
    assert.match(dashboardSrc, /grid-cols-1 gap-4 md:grid-cols-3/);
    assert.match(dashboardSrc, /min-w-0/);
    assert.match(layoutSrc, /overflow-x-hidden/);
    assert.match(layoutSrc, /lg:shrink-0/);
    assert.match(layoutSrc, /<main className="min-w-0 flex-1/);

    // No placeholder component usage or direct network/storage/XSS sinks
    assert.doesNotMatch(dashboardSrc, /PagePlaceholder/);
    assert.doesNotMatch(dashboardSrc, /\bfetch\s*\(/);
    assert.doesNotMatch(dashboardSrc, /localStorage|sessionStorage/);
    assert.doesNotMatch(
      dashboardSrc,
      /dangerouslySetInnerHTML|innerHTML|outerHTML|eval\(/
    );
  });
});
