import React from 'react';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useTranslation } from '../../i18n/useTranslation';

const PRIMARY_ITEMS = [
  { id: 'home', labelKey: 'nav.home', icon: <><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></> },
  { id: 'plan', labelKey: 'nav.plan', icon: <><rect width="7" height="9" x="3" y="3" rx="1" /><rect width="7" height="5" x="14" y="3" rx="1" /><rect width="7" height="9" x="14" y="12" rx="1" /><rect width="7" height="5" x="3" y="16" rx="1" /></> },
  { id: 'analytics', labelKey: 'nav.analytics', icon: <><line x1="18" x2="18" y1="20" y2="10" /><line x1="12" x2="12" y1="20" y2="4" /><line x1="6" x2="6" y1="20" y2="14" /></> },
  { id: 'jars', labelKey: 'nav.jarShort', icon: <><path d="M6 5h12" /><path d="M7 5V3a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v2" /><path d="M5 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V9Z" /></> }
];

// The "+" sits between the second and third destination: the middle of the five bar slots.
const ADD_BUTTON_INDEX = 2;

export function MobilePrimaryNavigation() {
  const { t } = useTranslation();
  const activeView = useSpendingStore((state) => state.activeView);
  const navigateTo = useSpendingStore((state) => state.navigateTo);
  const openAddTxnModal = useSpendingStore((state) => state.openAddTxnModal);

  const activate = (id) => {
    navigateTo(id);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <nav className="mobile-primary-nav" aria-label={t('nav.mobileNavigation')}>
      {PRIMARY_ITEMS.map((item, index) => {
        const isActive = activeView === item.id;
        return (
          <React.Fragment key={item.id}>
            {index === ADD_BUTTON_INDEX && (
              <button type="button" className="mobile-primary-nav__add" onClick={openAddTxnModal} aria-label={t('home.addTransaction')}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            )}
            <button type="button" className={`mobile-primary-nav__item ${isActive ? 'is-active' : ''}`} onClick={() => activate(item.id)} aria-current={isActive ? 'page' : undefined}>
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{item.icon}</svg>
              <span>{t(item.labelKey)}</span>
            </button>
          </React.Fragment>
        );
      })}
    </nav>
  );
}
