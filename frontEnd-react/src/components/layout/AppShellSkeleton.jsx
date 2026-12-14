import React from 'react';
import { useLocation } from 'react-router';
import { PageSkeleton } from '../ui/PageSkeleton';
import { useTranslation } from '../../i18n/useTranslation';
import { useAuthStore } from '../../stores/useAuthStore';
import { readSidebarWidth } from './sidebarWidth';
import { groupIdForView, normalizePinnedGroups } from './sidebarGroups';
import { NAV_GROUPS } from './navItems';
import { Icon } from '../ui/AppIcons';
import { BrandMark } from '../ui/BrandMark';

// Cùng khung với AppShell (đợt 15b): logo trong sidebar, tấm nội dung bo góc, viên kính góc
// trên-phải trên máy tính; điện thoại là thanh đầu trang có ☰. Tải xong không nhảy bố cục.
export function AppShellSkeleton() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const pinnedGroups = normalizePinnedGroups(useAuthStore.getState().user?.preferences?.sidebarPinnedGroups);
  const activeView = pathname.split('/')[2];
  const activeGroupId = groupIdForView(activeView);
  const brand = (
    <>
      <BrandMark />
      <span className="tb-logo">
        Calt<span className="tb-logo-accent">D</span>Hy
      </span>
    </>
  );
  return (
    <div className="app-shell" aria-busy="true" aria-label={t('common.loading')}>
      <div className="app-body-container">
        {/* Cùng độ rộng người dùng đã kéo, để tải xong sidebar không đổi cỡ. */}
        <aside
          className="app-sidebar-nav"
          style={{ '--sidebar-width': `${readSidebarWidth()}px` }}
          aria-label={t('common.loading')}
        >
          <div className="sidebar-brand">
            <div className="sidebar-brand__link">{brand}</div>
          </div>
          <div className="sidebar-scrollable-content sidebar-scrollable-content--box">
            {NAV_GROUPS.map((group) => {
              const isOpen = group.standalone || pinnedGroups.includes(group.id) || activeGroupId === group.id;
              return (
                <div
                  key={group.id}
                  className={`sidebar-nav-group sidebar-nav-group--box${isOpen ? '' : ' is-group-collapsed'}`}
                >
                  {/* "Trang chủ" đứng một mình, không có nhãn nhóm — như sidebar thật. */}
                  {!group.standalone && (
                    <div className="sidebar-group-label sidebar-group-label--box">{t(group.labelKey)}</div>
                  )}
                  {isOpen && (
                    <div className="sidebar-group-items">
                      {group.items.map((item) => (
                        <div key={item.id} className="sidebar-nav-item sidebar-nav-item--box">
                          <div className="skeleton-item skeleton-avatar skeleton-avatar--xs skeleton-item--shell-icon" />
                          <div className="skeleton-item skeleton-text skeleton-item--shell-label" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        <div className="app-column">
          <header className="topbar" role="banner">
            <div className="tb-lead">
              <span className="tb-menu-btn"><Icon name="menu" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></span>
              {activeView === 'home' || !activeView ? brand
                : <div className="skeleton-item skeleton-text skeleton-item--shell-title" />}
            </div>
            <div className="tb-right tb-right--layout">
              <div className="skeleton-item skeleton-text skeleton-item--shell-title" />
              <div className="skeleton-item skeleton-avatar skeleton-avatar--sm" />
            </div>
          </header>

          <main className="app-main" role="main">
            <div className="app-container">
              <PageSkeleton />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
