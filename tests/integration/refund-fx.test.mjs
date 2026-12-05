import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const frontendDir = path.resolve('src/frontend');
const backendDir = path.resolve('src/backend');
const frontendReq = createRequire(
  pathToFileURL(path.join(frontendDir, 'package.json'))
);
const backendReq = createRequire(
  pathToFileURL(path.join(backendDir, 'package.json'))
);

backendReq('dotenv').config({ path: path.join(backendDir, '.env') });
const esbuild = frontendReq('esbuild');
const createApp = backendReq('./src/app');
const { getPrismaClient, disconnectDatabase } = backendReq('./src/config/db');

async function loadRefundModalHelpers() {
  const result = await esbuild.build({
    entryPoints: [path.join(frontendDir, 'src/components/RefundModal.jsx')],
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    platform: 'neutral',
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    plugins: [
      {
        name: 'resolve-react',
        setup(build) {
          build.onResolve({ filter: /^react(\/.*)?$/ }, (args) => ({
            path: pathToFileURL(frontendReq.resolve(args.path)).href,
            external: true,
          }));
        },
      },
    ],
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
  );
}

describe('Phase 4 Step 3.2 — RefundModal Cross-Currency Backend Integration', () => {
  let server;
  let baseUrl;
  let userId = null;
  let csrf = null;
  let buildRefundPayload;
  const cookieJar = new Map();

  function captureCookies(res) {
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [];
    for (const raw of setCookies) {
      const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const lower = attrs.map((a) => a.toLowerCase());
      if (value === '' || lower.some((a) => a === 'max-age=0')) {
        cookieJar.delete(name);
      } else {
        cookieJar.set(name, value);
      }
    }
  }

  async function api(route, { method = 'GET', body } = {}) {
    const headers = {
      Origin: 'http://localhost:5173',
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (csrf && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['X-CSRF-Token'] = csrf;
    }
    const cookie = Array.from(cookieJar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    if (cookie) {
      headers.Cookie = cookie;
    }

    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    captureCookies(res);
    const json = await res.json();
    return { status: res.status, json };
  }

  before(async () => {
    ({ buildRefundPayload } = await loadRefundModalHelpers());
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const csrfRes = await api('/api/auth/csrf-token');
    assert.equal(csrfRes.status, 200);
    csrf = csrfRes.json.data.csrfToken;

    const email = `int.refund.fx.${crypto.randomBytes(4).toString('hex')}@example.test`;
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Refund Integration Tester',
        email,
        password: 'SyntheticPass123!',
        baseCurrency: 'INR',
      },
    });
    assert.equal(reg.status, 201);
    userId = reg.json.data.user.id;
  });

  after(async () => {
    if (userId) {
      const prisma = getPrismaClient();
      await prisma.budget.deleteMany({ where: { userId } });
      await prisma.transaction.deleteMany({
        where: { userId, parentTransactionId: { not: null } },
      });
      await prisma.transaction.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Verifies same-currency, cross-currency with FX, cross-currency without FX, incompatible currency rejection, and Budgets/Reports consistency', async () => {
    // A. Same-currency parent (INR/INR) + RefundModal payload
    const parentA = await api('/api/transactions', {
      method: 'POST',
      body: {
        type: 'EXPENSE',
        originalAmount: '500.00',
        originalCurrency: 'INR',
        baseCurrency: 'INR',
        transactionDate: '2026-05-01',
        description: 'Local expense A',
      },
    });
    assert.equal(parentA.status, 201);
    const payloadA = buildRefundPayload(parentA.json.data.transaction, {
      refundAmount: '125.50',
      transactionDate: '2026-05-02',
      description: 'Refund A',
      notes: '',
    });
    const refundA = await api('/api/transactions', {
      method: 'POST',
      body: payloadA,
    });
    assert.equal(refundA.status, 201);
    assert.equal(refundA.json.data.transaction.convertedAmount, '-125.50');
    assert.equal(refundA.json.data.transaction.exchangeRate, '1.00000000');

    // B. Cross-currency parent WITH explicit FX (USD/INR @ 84.25) + RefundModal payload preserving FX
    const parentB = await api('/api/transactions', {
      method: 'POST',
      body: {
        type: 'EXPENSE',
        originalAmount: '300.00',
        originalCurrency: 'USD',
        baseCurrency: 'INR',
        exchangeRate: '84.25000000',
        exchangeRateDate: '2026-05-03',
        transactionDate: '2026-05-03',
        description: 'USD expense B',
      },
    });
    assert.equal(parentB.status, 201);
    const payloadB = buildRefundPayload(parentB.json.data.transaction, {
      refundAmount: '75.50',
      transactionDate: '2026-05-04',
      description: 'Refund B',
      notes: '',
    });
    assert.equal(payloadB.exchangeRate, '84.25000000');
    assert.equal(payloadB.exchangeRateDate, '2026-05-03');
    assert.equal('convertedAmount' in payloadB, false);
    const refundB = await api('/api/transactions', {
      method: 'POST',
      body: payloadB,
    });
    assert.equal(refundB.status, 201);
    assert.equal(refundB.json.data.transaction.convertedAmount, '-6360.88');
    assert.equal(refundB.json.data.transaction.exchangeRate, '84.25000000');

    // C. Cross-currency parent WITHOUT FX (EUR/INR, null FX) + RefundModal payload (unconverted EUR/INR)
    const parentC = await api('/api/transactions', {
      method: 'POST',
      body: {
        type: 'EXPENSE',
        originalAmount: '90.00',
        originalCurrency: 'EUR',
        baseCurrency: 'INR',
        transactionDate: '2026-05-05',
        description: 'Unconverted EUR expense C',
      },
    });
    assert.equal(parentC.status, 201);
    const payloadC = buildRefundPayload(parentC.json.data.transaction, {
      refundAmount: '30.00',
      transactionDate: '2026-05-06',
      description: 'Refund C',
      notes: '',
    });
    assert.equal('exchangeRate' in payloadC, false);
    const refundC = await api('/api/transactions', {
      method: 'POST',
      body: payloadC,
    });
    assert.equal(refundC.status, 201);
    assert.equal(refundC.json.data.transaction.convertedAmount, null);
    assert.equal(refundC.json.data.transaction.exchangeRate, null);

    // Over-refund on unconverted EUR parent C is strictly enforced in EUR (30 + 65 > 90 -> 400)
    const overRefundC = await api('/api/transactions', {
      method: 'POST',
      body: buildRefundPayload(parentC.json.data.transaction, {
        refundAmount: '65.00',
        transactionDate: '2026-05-07',
        description: 'Over-refund C',
        notes: '',
      }),
    });
    assert.equal(overRefundC.status, 400);
    assert.match(overRefundC.json.message, /Cumulative refund amount exceeds/i);

    // D. Different originalCurrency refund without shared converted baseCurrency is rejected with 400
    const refundDiffCurrencyNoFx = await api('/api/transactions', {
      method: 'POST',
      body: {
        type: 'EXPENSE',
        kind: 'REFUND',
        originalAmount: '-10.00',
        originalCurrency: 'GBP',
        baseCurrency: 'INR',
        transactionDate: '2026-05-08',
        description: 'Incompatible GBP refund on USD parent',
        parentTransactionId: parentB.json.data.transaction.id,
      },
    });
    assert.equal(refundDiffCurrencyNoFx.status, 400);
    assert.match(
      refundDiffCurrencyNoFx.json.message,
      /without valid converted amounts in a shared baseCurrency/i
    );

    // Budgets (INR) & Reports (INR + EUR) reconcile consistently:
    // INR eligible: (500.00 - 125.50) + (25275.00 - 6360.88) = 19288.62 INR (4 eligible, 2 EUR excluded)
    // EUR: 90.00 - 30.00 = 60.00 EUR
    const budgetInr = await api('/api/budgets', {
      method: 'POST',
      body: { month: 5, year: 2026, limitAmount: '50000.00', currency: 'INR' },
    });
    assert.equal(budgetInr.status, 201);
    assert.equal(budgetInr.json.data.budget.summary.spentAmount, '19288.62');
    assert.equal(budgetInr.json.data.budget.summary.eligibleTransactionCount, 4);
    assert.equal(budgetInr.json.data.budget.summary.excludedUnconvertedCount, 2);

    const reportInr = await api(
      '/api/reports/summary?startDate=2026-05-01&endDate=2026-05-31&currency=INR'
    );
    assert.equal(reportInr.status, 200);
    assert.equal(reportInr.json.data.totals.totalExpense, '19288.62');
    assert.deepEqual(reportInr.json.data.excludedByCurrency, [
      {
        currency: 'EUR',
        incomeCount: 0,
        expenseCount: 2,
        totalIncomeOriginal: '0.00',
        totalExpenseOriginal: '60.00',
      },
    ]);

    const reportEur = await api(
      '/api/reports/summary?startDate=2026-05-01&endDate=2026-05-31&currency=EUR'
    );
    assert.equal(reportEur.status, 200);
    assert.equal(reportEur.json.data.totals.totalExpense, '60.00');
  });
});
