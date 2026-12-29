import React, { useState } from 'react';
import { LOCALE_META, SUPPORTED_LOCALES } from '../../../i18n/translations';
import { useTranslation } from '../../../i18n/useTranslation';
import { useLangStore } from '../../../stores/useLangStore';
import { useCurrencyStore } from '../../../stores/useCurrencyStore';
import { Icon } from '../../../components/ui/AppIcons';
import { setMoneyKeypadPreference, useMoneyKeypadPreference } from '../../../components/ui/money-keypad/moneyKeypadPref';
import { setSeasonDecor, useSeasonDecor } from '../../season/seasonPref';
import { THEME_OPTIONS } from '../../../utils/themes';
import { CurrencyRateNote } from './CurrencyRateNote';
import { SettingsChoiceSheet } from './SettingsChoiceSheet';
import { SettingsNavIcon } from './SettingsNavIcon';
import { SettingsUserSummary } from './SettingsUserSummary';
import { settingsGroupsFor } from './settingsSections';

const PHONE_GROUPS = settingsGroupsFor('phone');

/**
 * Trang chính của Cài đặt trên điện thoại: danh sách theo nhóm, mỗi hàng hiện sẵn giá trị đang dùng.
 * Mục có vài lựa chọn mở bảng chọn nhanh ngay tại đây; mục nhiều nội dung mở trang con.
 */
export function SettingsHome({ user, userInitials, theme, onSelectTheme, onOpenSection, onOpenGuide, onLogout, profileTriggerRef }) {
  const { lang, t } = useTranslation();
  const setLang = useLangStore((state) => state.setLang);
  const displayCurrency = useCurrencyStore((state) => state.displayCurrency);
  const setDisplayCurrency = useCurrencyStore((state) => state.setDisplayCurrency);
  const usdAvailable = useCurrencyStore((state) => state.usdAvailable);
  const moneyKeypad = useMoneyKeypadPreference();
  const seasonDecor = useSeasonDecor();
  const [openChoice, setOpenChoice] = useState(null);
  const closeChoice = () => setOpenChoice(null);

  const notifications = user?.preferences?.notifications || {};
  const remindersOn = Boolean(notifications.dailyReminder?.enabled || notifications.dueEmail || notifications.inactivityEmail);
  const themeOption = THEME_OPTIONS.find(({ id }) => id === theme);
  const keypadLabel = (own) => t(own ? 'settings.moneyKeypadOwn' : 'settings.moneyKeypadSystem');
  const values = {
    security: t(user?.twoFactorEnabled ? 'settings.twoFactorOn' : 'settings.twoFactorOff'),
    appearance: themeOption && t(themeOption.labelKey),
    season: t(seasonDecor ? 'settings.on' : 'settings.off'),
    language: LOCALE_META[lang]?.label,
    currency: displayCurrency,
    notifications: t(remindersOn ? 'settings.on' : 'settings.off'),
    keypad: keypadLabel(moneyKeypad),
    about: typeof __APP_VERSION__ === 'string' ? t('settings.version', { version: __APP_VERSION__ }) : undefined,
  };

  const open = (item, trigger) => {
    if (item.choice) setOpenChoice(item.choice);
    else if (item.action === 'guide') onOpenGuide();
    else onOpenSection(item.id, trigger);
  };

  return (
    <>
      <SettingsUserSummary user={user} userInitials={userInitials} triggerRef={profileTriggerRef}
        onOpen={(trigger) => onOpenSection('profile', trigger)} />

      <nav className="settings-center-nav">
        {PHONE_GROUPS.map((group) => (
          <div className="settings-nav-group" key={group.id}>
            <p>{t(group.labelKey)}</p>
            <div className="settings-nav-list">
              {group.items.map((item) => (
                <button key={item.id} type="button" className="settings-nav-item"
                  aria-haspopup={item.choice ? 'dialog' : undefined}
                  onClick={(event) => open(item, event.currentTarget)}>
                  <SettingsNavIcon type={item.icon} />
                  <span className="settings-nav-label">{t(item.labelKey)}</span>
                  {values[item.id] && (
                    <span className="settings-nav-value">
                      {item.id === 'appearance' && <i className="settings-nav-swatch" style={{ background: themeOption.swatch }} />}
                      {values[item.id]}
                    </span>
                  )}
                  <Icon name="chevronRightAlt" className="settings-nav-chevron" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="settings-sidebar-footer">
        <button type="button" className="settings-nav-item settings-nav-logout" onClick={onLogout}>
          <SettingsNavIcon type="logout" />
          <span>{t('settings.logout')}</span>
        </button>
      </div>

      <SettingsChoiceSheet open={openChoice === 'theme'} onClose={closeChoice} keepOpen title={t('settings.appearance')}
        value={theme} onSelect={onSelectTheme}
        options={THEME_OPTIONS.map((option) => ({ id: option.id, label: t(option.labelKey), swatch: option.swatch }))} />
      <SettingsChoiceSheet open={openChoice === 'season'} onClose={closeChoice} title={t('settings.seasonDecor')}
        hint={t('settings.seasonDecorHint')} value={seasonDecor} onSelect={setSeasonDecor}
        options={[true, false].map((on) => ({ id: on, label: t(on ? 'settings.on' : 'settings.off') }))} />
      <SettingsChoiceSheet open={openChoice === 'language'} onClose={closeChoice} title={t('settings.language')}
        value={lang} onSelect={setLang}
        options={SUPPORTED_LOCALES.map((locale) => ({ id: locale, label: LOCALE_META[locale].label }))} />
      <SettingsChoiceSheet open={openChoice === 'currency'} onClose={closeChoice} title={t('settings.displayCurrency')}
        hint={t('settings.displayCurrencyHint')} value={displayCurrency} onSelect={setDisplayCurrency}
        options={['VND', 'USD'].map((currency) => ({ id: currency, label: currency,
          disabled: currency === 'USD' && !usdAvailable,
          describedBy: currency === 'USD' && !usdAvailable ? 'usd-rate-unavailable' : undefined }))}>
        <CurrencyRateNote />
      </SettingsChoiceSheet>
      <SettingsChoiceSheet open={openChoice === 'keypad'} onClose={closeChoice} title={t('settings.moneyKeypad')}
        hint={t('settings.moneyKeypadHint')} value={moneyKeypad} onSelect={setMoneyKeypadPreference}
        options={[true, false].map((own) => ({ id: own, label: keypadLabel(own) }))} />
    </>
  );
}
