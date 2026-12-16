import React, { useEffect, useRef } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { buildSpendingPath, getSpendingRouteMeta, parseSpendingPath } from '../../navigation/spendingRoutes';
import { useTranslation } from '../../i18n/useTranslation';

const canonicalPathOf = (route) => buildSpendingPath({
  activeView: route.view,
  planSubTab: route.view === 'plan' ? route.subTab : 'overview',
  analyticsSubTab: route.view === 'analytics' ? route.subTab : 'overview',
});

const isModalOpen = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
const isFocusLost = () => {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
};

function focusRouteContent(route) {
  const { focus } = getSpendingRouteMeta(route);
  const startedAt = performance.now();
  let frameId;
  let timerId;

  // Lệnh từ bảng Ctrl+K (Nạp tiền, Chuyển tiền, Thêm khoản nợ, Sửa hạn mức) mở hộp thoại ngay khi
  // màn tải xong, thường trước khi tìm thấy tiêu đề. Hộp thoại giữ focus; tiêu đề chỉ nhận focus
  // sau khi hộp thoại đóng mà không trả focus về đâu (người mở là bảng lệnh, đã biến mất).
  const focusAfterModal = (heading) => {
    if (isModalOpen()) {
      timerId = window.setTimeout(() => focusAfterModal(heading), 150);
      return;
    }
    if (heading.isConnected && isFocusLost()) heading.focus({ preventScroll: true });
  };

  const findAndFocus = () => {
    const target = document.querySelector(focus);
    if (target) {
      // Focus lands on the section's heading, not the whole block, so screen
      // readers announce the new page without a ring drawn around it (NAV-06).
      const heading = target.matches('h1, h2, h3') ? target : target.querySelector('h1, h2, h3') || target;
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      // Every menu item is a screen of its own (NAV-05), so each one starts at the top.
      window.scrollTo({
        top: 0,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
      });
      if (isModalOpen()) focusAfterModal(heading);
      else heading.focus({ preventScroll: true });
      return;
    }
    if (performance.now() - startedAt < 2000) frameId = requestAnimationFrame(findAndFocus);
  };

  frameId = requestAnimationFrame(findAndFocus);
  return () => {
    cancelAnimationFrame(frameId);
    window.clearTimeout(timerId);
  };
}

export function SpendingRouteSync() {
  const { t, lang } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const route = parseSpendingPath(location.pathname);
  const routeRevision = useSpendingStore((state) => state.routeRevision);
  const syncFromRoute = useSpendingStore((state) => state.syncFromRoute);
  const applyingLocation = useRef(false);

  useEffect(() => {
    // Parsed from the pathname here (not the per-render `route`), so the effect depends only on stable values.
    const route = parseSpendingPath(location.pathname);
    if (!route) return undefined;
    const canonicalPath = canonicalPathOf(route);
    if (canonicalPath !== location.pathname) {
      const nextSearch = route.openDrawer === 'history'
        ? '?drawer=history'
        : location.search;
      navigate(`${canonicalPath}${nextSearch}`, { replace: true });
      return undefined;
    }
    applyingLocation.current = true;
    syncFromRoute(route.view, route.subTab);
    const meta = getSpendingRouteMeta(route);
    document.title = meta.groupKey
      ? `${t(meta.groupKey)} · ${t(meta.titleKey)} – CaltDHy`
      : `${t(meta.titleKey)} – CaltDHy`;
    const timerId = window.setTimeout(() => { applyingLocation.current = false; }, 0);
    return () => {
      window.clearTimeout(timerId);
      applyingLocation.current = false;
    };
  }, [location.pathname, location.search, navigate, syncFromRoute, t, lang]);

  // Back tới trước khi React kịp vẽ trang vừa mở: pathname đi rồi về trong cùng một lượt vẽ nên effect
  // trên không chạy lại, và store vẫn giữ trang mới. Chỉ khi đó mới đồng bộ ở đây.
  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname !== location.pathname) return;
      const current = parseSpendingPath(location.pathname);
      if (!current || canonicalPathOf(current) !== location.pathname) return;
      if (buildSpendingPath(useSpendingStore.getState()) !== location.pathname) syncFromRoute(current.view, current.subTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [location.pathname, syncFromRoute]);

  // Mỗi màn (pathname) bắt đầu ở đầu trang, focus ở tiêu đề. Chỉ đổi query string — mở/đóng ngăn
  // Lịch sử hũ (?drawer=history), xóa bộ lọc Lịch sử giao dịch — thì giữ nguyên vị trí cuộn và
  // focus: trước đây cũng bị kéo về đầu trang, và focus rời nút vừa đóng ngăn.
  useEffect(() => {
    const current = parseSpendingPath(location.pathname);
    if (!current || canonicalPathOf(current) !== location.pathname) return undefined;
    return focusRouteContent(current);
  }, [location.pathname]);

  useEffect(() => {
    if (applyingLocation.current || routeRevision === 0) return;
    const state = useSpendingStore.getState();
    const nextPath = buildSpendingPath(state);
    if (nextPath !== location.pathname) {
      navigate(nextPath, { replace: state.routeMode === 'replace' });
    }
  }, [routeRevision, location.pathname, navigate]);

  if (!route) return <Navigate to="/spending/home" replace />;
  return null;
}
