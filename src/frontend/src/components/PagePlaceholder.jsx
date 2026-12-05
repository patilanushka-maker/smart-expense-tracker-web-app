export default function PagePlaceholder({
  title,
  description,
  apiEndpoint,
  children,
}) {
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {title}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{description}</p>
      </div>

      {children}

      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6">
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          Phase 4 Foundation Shell
        </span>
        <p className="mt-3 text-sm text-slate-700">
          This route is authenticated and ready for feature implementation in upcoming Phase 4 steps.
        </p>
        {apiEndpoint && (
          <p className="mt-2 text-xs text-slate-500">
            Backend API ready:{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
              {apiEndpoint}
            </code>
          </p>
        )}
      </div>
    </section>
  );
}
