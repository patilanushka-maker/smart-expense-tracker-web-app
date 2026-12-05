import { Link } from 'react-router-dom';
import LoadingSpinner from '../components/LoadingSpinner.jsx';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env.js';
import { useAuth } from '../hooks/useAuth.js';

export const DASHBOARD_FEATURE_LINKS = [
  {
    to: '/transactions',
    title: 'Transactions',
    description:
      'Record income, expenses, refunds, and signed adjustments with calendar-date filters and multi-currency support.',
    cta: 'Open Transactions',
  },
  {
    to: '/categories',
    title: 'Categories',
    description:
      'Organize your ledger with custom income and expense categories, colors, labels, archiving, and restore.',
    cta: 'Manage Categories',
  },
  {
    to: '/budgets',
    title: 'Budgets',
    description:
      'Set monthly category and overall spending limits with live backend progress tracking and threshold alerts.',
    cta: 'View Budgets',
  },
  {
    to: '/recurring',
    title: 'Recurring Expenses',
    description:
      'Keep track of daily, weekly, monthly, and yearly bills and subscriptions with active/inactive scheduling.',
    cta: 'Manage Recurring',
  },
  {
    to: '/reports',
    title: 'Reports & Analytics',
    description:
      'Review monthly income, expenses, category breakdowns, and 12-month cashflow trends in your chosen currency.',
    cta: 'Explore Reports',
  },
];

/**
 * Resolves a human-readable currency description from SUPPORTED_CURRENCIES
 * without modifying the currency code.
 */
export function getCurrencyLabel(code) {
  const safeCode =
    typeof code === 'string' && code.trim() !== ''
      ? code.trim()
      : DEFAULT_CURRENCY;
  const match = SUPPORTED_CURRENCIES.find((c) => c.code === safeCode);
  return match ? match.label : safeCode;
}

export default function DashboardPage() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white">
        <LoadingSpinner label="Loading your workspace..." />
      </div>
    );
  }

  const displayName =
    typeof user?.name === 'string' && user.name.trim() !== ''
      ? user.name.trim()
      : '';
  const displayEmail =
    typeof user?.email === 'string' && user.email.trim() !== ''
      ? user.email.trim()
      : 'Not available';
  const baseCurrency =
    typeof user?.baseCurrency === 'string' && user.baseCurrency.trim() !== ''
      ? user.baseCurrency.trim()
      : DEFAULT_CURRENCY;
  const currencyLabel = getCurrencyLabel(baseCurrency);

  return (
    <section className="min-w-0 space-y-6">
      {/* Welcome header */}
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight text-slate-900">
          {displayName ? `Welcome back, ${displayName}` : 'Welcome back'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your personal income, expenses, custom categories, monthly
          budgets, recurring schedules, and spending reports in one workspace.
        </p>
      </div>

      {/* Authenticated account & workspace information cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Account
          </p>
          <p
            title={displayEmail}
            className="mt-2 truncate text-base font-semibold text-slate-900"
          >
            {displayEmail}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {displayName || 'Authenticated workspace member'}
          </p>
        </article>

        <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Base Currency
          </p>
          <p className="mt-2 text-base font-semibold text-slate-900">
            {baseCurrency}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {currencyLabel}
          </p>
        </article>

        <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Session Security
          </p>
          <p className="mt-2 text-base font-semibold text-emerald-700">
            HTTP-only Cookie Active
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Protected with CSRF verification
          </p>
        </article>
      </div>

      {/* Getting started & feature navigation */}
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="max-w-3xl">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Getting started
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Start by setting up your own income and expense categories, then log
            transactions, define monthly budgets, record recurring bills, and
            inspect reports. All entries are manually managed with no bank
            account connection required.
          </p>
        </div>

        <nav
          aria-label="Workspace features"
          className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {DASHBOARD_FEATURE_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="group flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/40 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 group-hover:text-emerald-800">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {item.description}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center text-xs font-semibold text-emerald-700 group-hover:text-emerald-800">
                {item.cta} →
              </span>
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
