import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import LoadingSpinner from './LoadingSpinner';

export default function PublicOnlyRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <LoadingSpinner label="Checking your session..." />
      </div>
    );
  }

  if (isAuthenticated) {
    const redirectTo =
      typeof location.state?.from === 'string' &&
      location.state.from.startsWith('/') &&
      !location.state.from.startsWith('//')
        ? location.state.from
        : '/dashboard';
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}
