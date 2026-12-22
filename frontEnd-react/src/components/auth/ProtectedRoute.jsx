import React from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuthStore } from '../../stores/useAuthStore';
import { useTranslation } from '../../i18n/useTranslation';
import { BrandLoadingState } from '../ui/BrandLoadingState';
import { ConnectionLost } from './ConnectionLost';
import { getConnectionCopy } from './connectionLostCopy';

export function ProtectedRoute({ children }) {
  const status = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.user?.id);
  const { lang } = useTranslation();
  const location = useLocation();
  if (status === 'checking') return <BrandLoadingState slowLabel={getConnectionCopy(lang).waking} />;
  if (status === 'unavailable') return <ConnectionLost />;
  if (status !== 'authenticated') return <Navigate to="/login" state={{ from: location }} replace />;
  return <React.Fragment key={userId}>{children}</React.Fragment>;
}
