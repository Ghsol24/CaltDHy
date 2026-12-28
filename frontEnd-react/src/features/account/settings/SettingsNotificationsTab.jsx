import React, { useEffect, useState } from 'react';
import '../../../i18n/lazyTranslations';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useToastStore } from '../../../stores/useToastStore';
import { authService } from '../../../services/authService';
import { getUserErrorMessage } from '../../../utils/userErrors';
import { formatDate } from '../../../utils/formatters';
import { useTranslation } from '../../../i18n/useTranslation';
import { SwitchInput } from '../../../components/ui/SwitchInput';
import { SettingsGroup } from './SettingsRow';
import { SettingsNavIcon } from './SettingsNavIcon';
import {
  currentPushEndpoint, disablePushOnThisDevice, enablePushOnThisDevice, pushSupport, savePushCopy,
} from '../../../utils/pushClient';

const HOURS = Array.from({ length: 18 }, (_, index) => index + 6); // 06:00 – 23:00
const hourLabel = (hour) => `${String(hour).padStart(2, '0')}:00`;

/** Hàng có công tắc bên phải. `blocked`: chưa bật được (trình duyệt chặn, email chưa xác minh, máy chủ chưa bật) nhưng vẫn tắt được. */
function SwitchRow({ id, icon, title, hint, hintRole, checked, saving, blocked, onChange }) {
  return (
    <label className="settings-row settings-row--switch">
      <span className="settings-row__icon" aria-hidden="true"><SettingsNavIcon type={icon} /></span>
      <span className="settings-row__copy">
        <strong id={`${id}-title`}>{title}</strong>
        <span id={`${id}-hint`} role={hintRole}>{hint}</span>
      </span>
      <SwitchInput checked={checked} disabled={saving || (blocked && !checked)} onChange={onChange}
        aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} />
    </label>
  );
}

export function SettingsNotificationsTab({ activeTab }) {
  const { lang, t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const updatePreferences = useAuthStore((state) => state.updatePreferences);
  const addToast = useToastStore((state) => state.addToast);
  const dismissToast = useToastStore((state) => state.dismissToast);
  const [saving, setSaving] = useState('');
  const [support, setSupport] = useState(() => pushSupport());
  const [deviceOn, setDeviceOn] = useState(false);
  const [pushNote, setPushNote] = useState('');
  // null: chưa hỏi được máy chủ, coi như mọi thứ dùng được để không báo nhầm.
  const [server, setServer] = useState(null);

  const isActive = activeTab === 'notifications';
  useEffect(() => {
    if (!isActive) return undefined;
    let cancelled = false;
    setSupport(pushSupport());
    currentPushEndpoint().then((endpoint) => { if (!cancelled) setDeviceOn(Boolean(endpoint)); }).catch(() => {});
    authService.getPushConfig().then((config) => {
      if (cancelled || !config?.success) return;
      setServer({ emailOff: config.emailReminders === false, pushOff: !config.publicKey });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isActive]);

  if (!isActive) return null;

  const settings = user?.preferences?.notifications || {};
  const daily = settings.dailyReminder || { enabled: false, hour: 21 };
  const emailVerified = user?.emailVerified === true;
  const pausedUntil = settings.emailPausedUntil;
  const pushCopy = { title: t('notify.pushTitle'), body: t('notify.pushBody') };

  const save = async (key, notifications) => {
    if (saving) return false;
    setSaving(key);
    // Lưu kèm ngôn ngữ đang dùng để email nhắc gửi đúng ngôn ngữ đó.
    try {
      await updatePreferences({ notifications: { ...notifications, locale: lang } });
      dismissToast('notification-settings');
      return true;
    }
    catch (error) { addToast({ type: 'error', dedupeKey: 'notification-settings', message: getUserErrorMessage(error, 'error.save') }); return false; }
    finally { setSaving(''); }
  };

  const setDaily = async (enabled) => {
    setPushNote('');
    if (!enabled) {
      setSaving('daily');
      try { await disablePushOnThisDevice(); setDeviceOn(false); }
      catch { /* turning the account switch off below still stops the reminder */ }
      finally { setSaving(''); }
      await save('daily', { dailyReminder: { enabled: false, hour: daily.hour } });
      return;
    }
    setSaving('daily');
    let outcome;
    try { outcome = await enablePushOnThisDevice(pushCopy); }
    catch (error) { addToast({ type: 'error', dedupeKey: 'notification-settings', message: getUserErrorMessage(error, 'error.save') }); outcome = 'error'; }
    finally { setSaving(''); }
    setSupport(pushSupport());
    if (outcome !== 'enabled') {
      if (outcome === 'unconfigured' || outcome === 'unavailable') setPushNote(t('notify.pushUnavailable'));
      if (outcome === 'dismissed') setPushNote(t('notify.pushDismissed'));
      return;
    }
    setDeviceOn(true);
    await save('daily', { dailyReminder: { enabled: true, hour: daily.hour } });
  };

  const setHour = async (hour) => {
    if (await save('hour', { dailyReminder: { enabled: daily.enabled, hour } })) await savePushCopy(pushCopy);
  };

  const emailOff = server?.emailOff === true;
  const pushOff = server?.pushOff === true;
  const pushBlocked = support !== 'ready' || pushOff;
  const pushHint = support === 'denied' ? t('notify.pushDenied')
    : support === 'needs-install' ? t('notify.pushNeedsInstall')
      : support === 'unsupported' ? t('notify.pushUnsupported')
        : pushOff ? t('notify.pushUnavailable')
          : daily.enabled && !deviceOn ? t('notify.pushOtherDevice')
            : t('notify.dailyHint');
  const dailyOnHere = daily.enabled && deviceOn;

  return (
    <div className="account-tab-pane">
      <div className="account-tab-intro">
        <h3 className="account-tab-intro-title">{t('notify.title')}</h3>
        <p className="settings-theme-hint">{t('notify.intro')}</p>
      </div>

      <SettingsGroup title={t('notify.deviceHeading')}>
        <SwitchRow id="notify-daily" icon="notifications" title={t('notify.daily')} hint={pushHint} hintRole={pushBlocked ? 'note' : undefined}
          checked={dailyOnHere} saving={Boolean(saving)} blocked={pushBlocked} onChange={setDaily} />
        <label className="settings-row">
          <span className="settings-row__icon" aria-hidden="true"><SettingsNavIcon type="clock" /></span>
          <span className="settings-row__copy">
            <strong id="notify-hour-title">{t('notify.dailyTime')}</strong>
            <span id="notify-hour-hint">{t('notify.dailyTimeHint')}</span>
          </span>
          <select id="notify-daily-hour" className="settings-notify-select" value={daily.hour}
            aria-labelledby="notify-hour-title" aria-describedby="notify-hour-hint"
            disabled={Boolean(saving) || !daily.enabled} onChange={(event) => setHour(Number(event.target.value))}>
            {HOURS.map((hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}
          </select>
        </label>
      </SettingsGroup>
      {pushNote && <div className="settings-info-note" role="status">{pushNote}</div>}

      <SettingsGroup title={t('notify.emailHeading')}>
        <SwitchRow id="notify-due" icon="calendar" title={t('notify.dueEmail')} hint={t('notify.dueEmailHint')}
          checked={settings.dueEmail === true} saving={Boolean(saving)} blocked={!emailVerified || emailOff} onChange={(value) => save('due', { dueEmail: value })} />
        <SwitchRow id="notify-inactive" icon="mail" title={t('notify.inactivityEmail')} hint={t('notify.inactivityEmailHint')}
          checked={settings.inactivityEmail === true} saving={Boolean(saving)} blocked={!emailVerified || emailOff} onChange={(value) => save('inactive', { inactivityEmail: value })} />
      </SettingsGroup>
      {(emailOff || !emailVerified) && (
        <div className="settings-info-note" role="note">{t(emailOff ? 'notify.emailUnavailable' : 'notify.emailUnverified')}</div>
      )}
      {pausedUntil && (
        <div className="settings-info-note settings-notify-paused" role="status">
          <span>{t('notify.emailPaused', { date: formatDate(pausedUntil, 'short', { locale: lang }) })}</span>
          <button type="button" className="btn-avatar-action btn-avatar-preset" disabled={Boolean(saving)}
            onClick={() => save('resume', { emailPausedUntil: null })}>{t('notify.emailResume')}</button>
        </div>
      )}
    </div>
  );
}
