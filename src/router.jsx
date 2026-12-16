import { createBrowserRouter, Navigate } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AlertsPage from './pages/AlertsPage';
import AnalyticsPage from './pages/AnalyticsPage';
import BatchesPage from './pages/BatchesPage';
import DashboardPage from './pages/DashboardPage';
import LoginPage from './pages/LoginPage';
import OnboardingPage from './pages/OnboardingPage';
import PlatformAdminPage from './pages/PlatformAdminPage';
import ProductsPage from './pages/ProductsPage';
import QrStudioPage from './pages/QrStudioPage';
import SettingsPage from './pages/SettingsPage';
import UsersPage from './pages/UsersPage';
import VerificationEventsPage from './pages/VerificationEventsPage';
import VerificationPage from './pages/VerificationPage';

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/verify',
    element: <VerificationPage />,
  },
  {
    path: '/verify/:code',
    element: <VerificationPage />,
  },
  {
    path: '/onboarding',
    element: (
      <ProtectedRoute requireCompany={false}>
        <OnboardingPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/',
    element: <Navigate to="/dashboard" replace />,
  },
  {
    path: '/admin',
    element: <Navigate to="/dashboard/admin" replace />,
  },
  {
    path: '/products',
    element: <Navigate to="/dashboard/products" replace />,
  },
  {
    path: '/batches',
    element: <Navigate to="/dashboard/batches" replace />,
  },
  {
    path: '/qr',
    element: <Navigate to="/dashboard/qr" replace />,
  },
  {
    path: '/events',
    element: <Navigate to="/dashboard/events" replace />,
  },
  {
    path: '/alerts',
    element: <Navigate to="/dashboard/alerts" replace />,
  },
  {
    path: '/users',
    element: <Navigate to="/dashboard/users" replace />,
  },
  {
    path: '/analytics',
    element: <Navigate to="/dashboard/analytics" replace />,
  },
  {
    path: '/settings',
    element: <Navigate to="/dashboard/settings" replace />,
  },
  {
    path: '/dashboard',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      {
        index: true,
        element: <DashboardPage />,
      },
      {
        path: 'admin',
        element: (
          <ProtectedRoute requireCompany={false} requirePlatformAdmin={true}>
            <PlatformAdminPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'products',
        element: <ProductsPage />,
      },
      {
        path: 'batches',
        element: <BatchesPage />,
      },
      {
        path: 'qr',
        element: <QrStudioPage />,
      },
      {
        path: 'events',
        element: <VerificationEventsPage />,
      },
      {
        path: 'alerts',
        element: <AlertsPage />,
      },
      {
        path: 'users',
        element: <UsersPage />,
      },
      {
        path: 'analytics',
        element: <AnalyticsPage />,
      },
      {
        path: 'settings',
        element: <SettingsPage />,
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/dashboard" replace />,
  },
]);
