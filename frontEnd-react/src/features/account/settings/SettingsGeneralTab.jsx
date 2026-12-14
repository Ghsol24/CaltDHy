import React from 'react';
import { LOCALE_META, SUPPORTED_LOCALES } from '../../../i18n/translations';
import { useTranslation } from '../../../i18n/useTranslation';
import { setMoneyKeypadPreference, useMoneyKeypadPreference } from '../../../components/ui/money-keypad/moneyKeypadPref';
import { CurrencyRateNote } from './CurrencyRateNote';

/** Máy tính: ngôn ngữ, tiền hiển thị và bàn phím chung một trang. Điện thoại chọn từng mục trong SettingsHome. */
export function SettingsGeneralTab({ activeTab, displayCurrency, setDisplayCurrency, setLang, usdAvailable }) {
  const { lang, t } = useTranslation();
  const moneyKeypad = useMoneyKeypadPreference();
  if (activeTab !== 'general') return null;
  return (
    <div className="account-tab-pane">
      <div className="account-tab-intro">
        <h3 className="account-tab-intro-title">{t('settings.languageCurrency')}</h3>
      </div>

      <div className="settings-preference-list">
        <div className="settings-preference-row">
          <div>
            <strong>{t('settings.language')}</strong>
          </div>
          <div className="settings-segmented-control" role="group" aria-label={t('settings.language')}>
            {SUPPORTED_LOCALES.map((locale) => (
              <button key={locale} type="button" className={lang === locale ? 'active' : ''}
                aria-pressed={lang === locale} onClick={() => setLang(locale)}>
                {LOCALE_META[locale].label}
              </button>
            ))}
          </div>
        </div>
        <div className="settings-preference-row">
          <div>
            <strong>{t('settings.displayCurrency')}</strong>
            <span>{t('settings.displayCurrencyHint')}</span>
          </div>
          <div className="settings-segmented-control" role="group" aria-label={t('settings.displayCurrency')}>
            {['VND', 'USD'].map((currency) => (
              <button key={currency} type="button" className={displayCurrency === currency ? 'active' : ''}
                aria-pressed={displayCurrency === currency} disabled={currency === 'USD' && !usdAvailable}
                aria-describedby={currency === 'USD' && !usdAvailable ? 'usd-rate-unavailable' : undefined}
                onClick={() => setDisplayCurrency(currency)}>{currency}</button>
            ))}
          </div>
        </div>
        <div className="settings-preference-row">
          <div>
            <strong>{t('settings.moneyKeypad')}</strong>
            <span>{t('settings.moneyKeypadHint')}</span>
          </div>
          <div className="settings-segmented-control" role="group" aria-label={t('settings.moneyKeypad')}>
            {[true, false].map((on) => (
              <button key={String(on)} type="button" className={moneyKeypad === on ? 'active' : ''}
                aria-pressed={moneyKeypad === on} onClick={() => setMoneyKeypadPreference(on)}>
                {t(on ? 'settings.moneyKeypadOwn' : 'settings.moneyKeypadSystem')}
              </button>
            ))}
          </div>
        </div>
      </div>

      <CurrencyRateNote />
    </div>
  );
}
