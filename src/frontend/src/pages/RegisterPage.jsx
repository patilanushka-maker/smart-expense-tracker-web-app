import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner';
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../config/env';
import { useAuth } from '../hooks/useAuth';
import { ApiError } from '../services/apiClient';

function mapFieldErrors(errors = []) {
  const mapped = {};
  for (const item of errors) {
    if (item?.field && !mapped[item.field]) {
      mapped[item.field] = item.message;
    }
  }
  return mapped;
}

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [baseCurrency, setBaseCurrency] = useState(DEFAULT_CURRENCY);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalErrors, setGeneralErrors] = useState([]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }
    isSubmittingRef.current = true;
    setErrorMessage('');
    setFieldErrors({});
    setGeneralErrors([]);
    setIsSubmitting(true);

    try {
      // Send only fields accepted by the strict backend Zod registerSchema
      await register({
        name: name.trim(),
        email: email.trim(),
        password,
        baseCurrency,
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        const mapped = mapFieldErrors(err.errors);
        setFieldErrors(mapped);
        setGeneralErrors(
          err.errors.filter(
            (item) =>
              !['name', 'email', 'password', 'baseCurrency'].includes(item?.field)
          )
        );
      } else {
        setErrorMessage('Unable to create your account. Please try again.');
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div>
      <h2 className="text-xl font-semibold text-slate-900">Create account</h2>
      <p className="mt-1 text-sm text-slate-600">
        Start organizing your expenses, budgets, and reports.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
        <ErrorBanner message={errorMessage} errors={generalErrors} />

        <div>
          <label
            htmlFor="register-name"
            className="block text-sm font-medium text-slate-700"
          >
            Full name
          </label>
          <input
            id="register-name"
            name="name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Sharma"
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          />
          {fieldErrors.name && (
            <p className="mt-1 text-xs text-red-600">{fieldErrors.name}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="register-email"
            className="block text-sm font-medium text-slate-700"
          >
            Email address
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          />
          {fieldErrors.email && (
            <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="register-password"
            className="block text-sm font-medium text-slate-700"
          >
            Password
          </label>
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters with a letter & number"
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          />
          {fieldErrors.password ? (
            <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">
              Minimum 8 characters, including at least one letter and one number (max 72 bytes).
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="register-currency"
            className="block text-sm font-medium text-slate-700"
          >
            Base currency
          </label>
          <select
            id="register-currency"
            name="baseCurrency"
            value={baseCurrency}
            onChange={(e) => setBaseCurrency(e.target.value)}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          >
            {SUPPORTED_CURRENCIES.map((currency) => (
              <option key={currency.code} value={currency.code}>
                {currency.label}
              </option>
            ))}
          </select>
          {fieldErrors.baseCurrency && (
            <p className="mt-1 text-xs text-red-600">
              {fieldErrors.baseCurrency}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-slate-600">
        Already have an account?{' '}
        <Link
          to="/login"
          className="font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
