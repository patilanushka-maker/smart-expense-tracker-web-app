export default function ErrorBanner({ message, errors = [] }) {
  if (!message && (!errors || errors.length === 0)) {
    return null;
  }

  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
    >
      {message && <p className="font-medium">{message}</p>}
      {errors && errors.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-red-700">
          {errors.map((err, idx) => (
            <li key={`${err.field || 'error'}-${idx}`}>
              {err.field ? (
                <span className="font-medium">{err.field}: </span>
              ) : null}
              {err.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
