import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuthStore } from '../../stores/useAuthStore';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { formatDate } from '../../utils/formatters';
import { useTranslation } from '../../i18n/useTranslation';
import { Icon } from '../ui/AppIcons';
import { BrandMark } from '../ui/BrandMark';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { getSpendingRouteMeta } from '../../navigation/spendingRoutes';
import { MobileNavDrawer } from './MobileNavDrawer';

export function Topbar() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const navigateTo = useSpendingStore((s) => s.navigateTo);
  const openSettingsModal = useSpendingStore((s) => s.openSettingsModal);
  const openAddTxnModal = useSpendingStore((s) => s.openAddTxnModal);

  const activeView = useSpendingStore((s) => s.activeView);
  const planSubTab = useSpendingStore((s) => s.planSubTab);
  const analyticsSubTab = useSpendingStore((s) => s.analyticsSubTab);

  // Sidebar trượt của điện thoại: đổi trang (kể cả bằng nút Back) hoặc màn rộng ra thì tự đóng.
  const { pathname } = useLocation();
  const isCompactShell = useIsMobile();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setIsMenuOpen(false), []);
  useEffect(() => { setIsMenuOpen(false); }, [pathname, isCompactShell]);

  const isHome = activeView === 'home';
  const routeMeta = getSpendingRouteMeta({
    view: activeView,
    subTab: { plan: planSubTab, analytics: analyticsSubTab }[activeView] || null,
  });

  // Format initials and display name
  const userName = user?.name || user?.email?.split('@')[0] || t('common.user');
  const userInitials = userName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase() || 'U';

  const today = new Date();
  const todayFull = formatDate(today, 'full');
  const todayStr = formatDate(today, 'weekday-day-month');

  return (
    <header className="topbar" role="banner">
      {/* Chỉ có ở điện thoại (máy tính có logo trong sidebar): ☰ và tên trang. Trang chủ hiện logo —
          cũng là chỗ logo của màn chào đăng nhập bay vào. Tên trang ở đây chỉ để nhìn: trình đọc màn
          hình đọc H1 của trang. */}
      <div className="tb-lead">
        <button type="button" className="tb-menu-btn" onClick={() => setIsMenuOpen(true)}
          aria-label={t('nav.openMenu')} aria-haspopup="dialog" aria-expanded={isMenuOpen}>
          <Icon name="menu" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </button>
        {isHome ? <Link
          to="/spending/home"
          className="tb-logo-link"
          aria-label={t('topbar.home')}
          onClick={() => navigateTo('home')}
        >
          <BrandMark data-brand-mark="" />
          <span className="tb-logo">
            Calt<span className="tb-logo-accent">D</span>Hy
          </span>
        </Link> : <span className="tb-page-title" aria-hidden="true">{t(routeMeta.barTitleKey || routeMeta.titleKey)}</span>}
      </div>
      <MobileNavDrawer isOpen={isMenuOpen} onClose={closeMenu} />

      {/* ── Right Actions ── */}
      <div className="tb-right">
        {/* Add transaction: the one fixed way to record on every page (desktop; phones use the bottom bar). */}
        <button type="button" className="tb-add-btn" onClick={openAddTxnModal}>
          <Icon name="plus" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
          <span>{t('home.addTransaction')}</span>
        </button>

        {/* Date Display */}
        <div className="tb-date" title={todayFull}>
          <Icon name="calendarRounded" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
          <span>{todayStr}</span>
        </div>

        {/* Account and settings share this one entry: phones land on the Settings home (profile card on top),
            wider screens on its first tab. The gear is part of the button, not a second target. */}
        <div className="user-menu-wrapper">
          <button
            type="button"
            className="user-chip"
            onClick={() => openSettingsModal()}
            title={t('topbar.openAccount')}
            aria-label={`${userName} – ${t('topbar.openAccount')}`}
          >
            {user?.avatar ? (
              user.avatar.startsWith('data:image') || user.avatar.startsWith('http') ? (
                <img src={user.avatar} alt={userName} className="user-chip-avatar-img" />
              ) : (
                <span className="user-chip-avatar user-chip-avatar--emoji">{user.avatar}</span>
              )
            ) : (
              <span className="user-chip-avatar">{userInitials}</span>
            )}
            <span className="user-chip-name">{userName}</span>
            <Icon name="settingsGear" className="user-chip-gear" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
