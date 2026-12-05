import { Outlet } from 'react-router-dom';

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold text-white shadow-sm">
            SE
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Smart Expense Tracker
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Personal finance tracking with synthetic data
          </p>
        </div>

        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <Outlet />
        </main>

        <p className="mt-6 text-center text-xs text-slate-500">
          Sessions are secured with HTTP-only cookies and CSRF protection.
        </p>
      </div>
    </div>
  );
}
