import React from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { setSeasonDecor, useSeasonDecor } from '../../season/seasonPref';

/** Máy tính: công tắc trang trí theo mùa ở cuối trang Giao diện. Điện thoại có hàng riêng trong SettingsHome. */
export function SettingsSeasonRow() {
  const { t } = useTranslation();
  const seasonDecor = useSeasonDecor();
  return (
    <div className="settings-preference-list">
      <div className="settings-preference-row">
        <div>
          <strong>{t('settings.seasonDecor')}</strong>
          <span>{t('settings.seasonDecorHint')}</span>
        </div>
        <div className="settings-segmented-control" role="group" aria-label={t('settings.seasonDecor')}>
          {[true, false].map((on) => (
            <button key={String(on)} type="button" className={seasonDecor === on ? 'active' : ''}
              aria-pressed={seasonDecor === on} onClick={() => setSeasonDecor(on)}>
              {t(on ? 'settings.on' : 'settings.off')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
