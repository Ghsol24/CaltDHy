import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuthStore } from '../../stores/useAuthStore';
import { useTranslation } from '../../i18n/useTranslation';
import { BrandLoadingState } from '../ui/BrandLoadingState';
import { ConnectionLost } from './ConnectionLost';
import { getConnectionCopy } from './connectionLostCopy';

export function ProtectedRoute({ children }) {
  const status = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.user?.id);
  const ended = useAuthStore((state) => state.ended);
  const returnTo = useAuthStore((state) => state.returnTo);
  const { lang } = useTranslation();
  const location = useLocation();
  // Mọi đường đăng nhập (màn chào Mưa xu, Google/Facebook, dự phòng) đều vào Trang chủ. Có trang đang xem dở
  // thì rẽ tới đó ngay tại đây, trước khi Trang chủ kịp dựng.
  const detour = status === 'authenticated' && location.pathname === '/spending/home' ? returnTo : '';
  useEffect(() => {
    if (status === 'authenticated' && returnTo && !detour) useAuthStore.setState({ returnTo: '' });
  }, [status, returnTo, detour]);
  if (status === 'checking') return <BrandLoadingState slowLabel={getConnectionCopy(lang).waking} />;
  if (status === 'unavailable') return <ConnectionLost />;
  if (status !== 'authenticated') {
    // Nơi duy nhất chuyển sang trang đăng nhập, nên ?expired=1 không bị một lệnh chuyển trang khác đè mất.
    // Tự đăng xuất thì lần đăng nhập sau bắt đầu ở Trang chủ, có thể là người khác.
    return <Navigate to={ended?.reason === 'expired' ? '/login?expired=1' : '/login'} replace
      state={ended?.reason === 'logout' ? null : { from: location, userId: ended?.userId || null }} />;
  }
  if (detour) return <Navigate to={detour} replace />;
  return <React.Fragment key={userId}>{children}</React.Fragment>;
}
