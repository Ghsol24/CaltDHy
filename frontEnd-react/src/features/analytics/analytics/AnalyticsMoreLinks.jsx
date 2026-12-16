import React from 'react';
import { NavIcon } from '../../../components/ui/NavIcons';
import { Icon } from '../../../components/ui/AppIcons';
import { useSpendingStore } from '../../../stores/useSpendingStore';
import { useTranslation } from '../../../i18n/useTranslation';

const PAGES = [
  { subTab: 'reports', icon: 'reports', labelKey: 'nav.reports' },
  { subTab: 'transactions', icon: 'transactions', labelKey: 'nav.transactionHistory' },
];

/** Cuối trang "Tóm tắt thu chi" trên điện thoại: hai trang còn lại của Phân tích, khỏi phải mở ☰. */
export function AnalyticsMoreLinks() {
  const { t } = useTranslation();
  const navigateTo = useSpendingStore((state) => state.navigateTo);
  const open = (subTab) => {
    navigateTo('analytics', subTab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  return (
    <nav className="analytics-more" aria-label={t('nav.analytics')}>
      {PAGES.map(({ subTab, icon, labelKey }) => (
        <button key={subTab} type="button" className="analytics-more__row" onClick={() => open(subTab)}>
          <NavIcon name={icon} size={20} />
          <span>{t(labelKey)}</span>
          <Icon name="chevronRight" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}
