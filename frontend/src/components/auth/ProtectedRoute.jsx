import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function ProtectedRoute() {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#F5F9F7]">
        <div
          className="h-8 w-8 animate-spin rounded-full border-3 border-[#157A62]/25 border-t-[#157A62]"
          aria-label="Memuat sesi"
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}

