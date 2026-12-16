import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { Spinner } from '../ui/Spinner';

const ProtectedRoute = ({
  children,
  requireCompany = true,
  requirePlatformAdmin = false,
}) => {
  const { isAuthenticated, isLoading, hasCompany, isPlatformAdmin } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--color-bg-base)',
        }}
      >
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search || ''}`;
    return <Navigate to="/login" state={{ from: redirectTarget }} replace />;
  }

  if (requirePlatformAdmin && !isPlatformAdmin) {
    return <Navigate to={hasCompany ? '/dashboard' : '/onboarding'} replace />;
  }

  if (requireCompany && !hasCompany) {
    if (isPlatformAdmin) {
      if (!location.pathname.includes('/admin')) {
        return <Navigate to="/dashboard/admin" replace />;
      }
      return children;
    }
    return <Navigate to="/onboarding" replace />;
  }

  return children;
};

export default ProtectedRoute;
