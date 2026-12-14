import React from 'react';
import { formatDate, formatNumber } from '../../../utils/formatters';
import { useTranslation } from '../../../i18n/useTranslation';
import { APP_TIMEZONE } from '../../../utils/appTimezone';
import { BrandMark } from '../../../components/ui/BrandMark';

/** Giới thiệu: phiên bản app và những thông tin chỉ để xem (mã tài khoản, ngày tham gia, số liệu, múi giờ). */
export function SettingsAboutTab({ activeTab, user, budgets, transactionCount = 0, copyError, copySuccess, handleCopyUid }) {
  const { lang, t } = useTranslation();
  if (activeTab !== 'about') return null;
  const number = (value) => formatNumber(value, { locale: lang });
  const rows = [
    user?.createdAt && [t('settings.joined'), formatDate(user.createdAt, 'short', { locale: lang })],
    [t('settings.savedTransactions'), number(transactionCount)],
    [t('settings.budgetLimits'), number(Object.keys(budgets || {}).length)],
  ].filter(Boolean);
  return (
    <div className="account-tab-pane">
      <div className="account-tab-intro">
        <h3 className="account-tab-intro-title">{t('settings.about')}</h3>
      </div>

      <div className="settings-about-brand">
        <BrandMark variant="full" className="settings-about-brand__mark" />
        <div>
          <strong>CaltDHy</strong>
          {typeof __APP_VERSION__ === 'string' && <span>{t('settings.version', { version: __APP_VERSION__ })}</span>}
        </div>
      </div>

      <div className="settings-preference-list">
        <div className="settings-preference-row settings-preference-row--inline">
          <div>
            <strong>{t('settings.accountId')}</strong>
            <span className="settings-about-uid">{user?.id ? `${user.id.substring(0, 8)}...` : '—'}</span>
          </div>
          <button type="button" className="btn-avatar-action btn-avatar-preset" onClick={handleCopyUid} disabled={!user?.id}>
            {t(copySuccess ? 'settings.copied' : 'settings.copy')}
          </button>
        </div>
        {rows.map(([label, value]) => (
          <div key={label} className="settings-preference-row settings-preference-row--inline">
            <div><strong>{label}</strong></div>
            <span className="settings-about-value">{value}</span>
          </div>
        ))}
        <div className="settings-preference-row">
          <div>
            <strong>{t('settings.timeZone')}</strong>
            <span>{t('settings.timeZoneHint')}</span>
          </div>
          <span className="settings-readonly-value">{Intl.DateTimeFormat().resolvedOptions().timeZone || APP_TIMEZONE}</span>
        </div>
      </div>
      {copyError && <div className="account-feedback-msg error" role="alert">{copyError}</div>}
    </div>
  );
}
