export default function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[200px] flex-col items-center justify-center gap-3 p-6 text-slate-600"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-emerald-600" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
