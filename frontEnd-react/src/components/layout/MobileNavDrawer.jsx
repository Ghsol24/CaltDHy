import React, { useEffect, useRef } from 'react';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useJarStore } from '../../stores/useJarStore';
import { useTranslation } from '../../i18n/useTranslation';
import { useCloseWatcher } from '../../hooks/useCloseWatcher';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/AppIcons';
import { NavIcon } from '../ui/NavIcons';
import { BrandMark } from '../ui/BrandMark';
import { NAV_GROUPS, isNavItemActive } from './navItems';
import './mobile-nav-drawer.css';

/**
 * Sidebar của điện thoại / máy tính bảng (≤ 900px): trượt từ trái, cùng nhóm, thứ tự và biểu tượng với
 * sidebar máy tính. Nhóm luôn mở vì mục đích là thấy hết các trang; "Cài đặt" ghim ở chân.
 * Dialog lo phần bẫy focus, Esc, chạm nền để đóng và khoá cuộn trang phía sau.
 */
export function MobileNavDrawer({ isOpen, onClose }) {
  const { t } = useTranslation();
  const activeView = useSpendingStore((state) => state.activeView);
  const planSubTab = useSpendingStore((state) => state.planSubTab);
  const analyticsSubTab = useSpendingStore((state) => state.analyticsSubTab);
  const navigateTo = useSpendingStore((state) => state.navigateTo);
  const openSettingsModal = useSpendingStore((state) => state.openSettingsModal);
  const jarsCount = useJarStore((state) => (state.jars || []).length);
  const panelRef = useRef(null);
  useCloseWatcher(isOpen);

  // Máy thấp: danh sách dài hơn màn hình, mục đang xem phải hiện sẵn.
  useEffect(() => {
    if (isOpen) panelRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);

  const openPage = (item) => {
    onClose();
    navigateTo(item.viewId, item.subTabId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  // Đóng trước khi mở Cài đặt: focus về nút ☰, nên đóng Cài đặt cũng trả focus về đúng nút đó.
  const openSettings = () => {
    onClose();
    openSettingsModal();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      label={t('nav.menu')}
      overlayClassName="mobile-drawer-overlay"
      className="mobile-drawer"
      panelRef={panelRef}
      autoFocus="container"
    >
      <div className="mobile-drawer__head">
        <span className="mobile-drawer__brand">
          <BrandMark />
          <span className="tb-logo">Calt<span className="tb-logo-accent">D</span>Hy</span>
        </span>
        <button type="button" className="mobile-drawer__close" onClick={onClose} aria-label={t('nav.closeMenu')}>
          <Icon name="closeAlt" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </button>
      </div>

      <nav className="mobile-drawer__list" aria-label={t('nav.mainNavigation')}>
        {NAV_GROUPS.map((group) => (
          <div key={group.id} role="group" aria-label={t(group.labelKey)}
            className={`mobile-drawer__group${group.standaloneBottom ? ' sidebar-nav-group--standalone-bottom' : ''}`}>
            {!group.standalone && <p className="sidebar-group-label" aria-hidden="true">{t(group.labelKey)}</p>}
            {group.items.map((item) => {
              const isActive = isNavItemActive(item, { activeView, planSubTab, analyticsSubTab });
              return (
                <button key={item.id} type="button" className={`sidebar-nav-item${isActive ? ' active' : ''}`}
                  onClick={() => openPage(item)} aria-current={isActive ? 'page' : undefined}
                  data-badge={item.viewId === 'jars' && jarsCount > 0 ? String(jarsCount) : undefined}>
                  <span className="sidebar-item-icon" aria-hidden="true"><NavIcon name={item.icon} /></span>
                  <span className="sidebar-item-label">{t(item.labelKey)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mobile-drawer__foot">
        <button type="button" className="sidebar-nav-item" onClick={openSettings}>
          <span className="sidebar-item-icon" aria-hidden="true">
            <Icon name="settingsGear" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </span>
          <span className="sidebar-item-label">{t('settings.title')}</span>
        </button>
      </div>
    </Dialog>
  );
}
