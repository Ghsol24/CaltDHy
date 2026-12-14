import React from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { Icon } from '../../../components/ui/AppIcons';

/** Thẻ đầu trang Cài đặt: ảnh, tên, và lối vào Hồ sơ. */
export function SettingsUserSummary({ user, userInitials, onOpen, triggerRef }) {
  const { t } = useTranslation();
  const avatar = user?.avatar;
  const isImage = avatar && (avatar.startsWith('data:image') || avatar.startsWith('http'));
  return (
    <button ref={triggerRef} type="button" className="settings-user-summary" aria-label={t('settings.viewEditProfile')}
      onClick={(event) => onOpen(event.currentTarget)}>
      <span className="settings-user-avatar" aria-hidden="true">
        {isImage ? <img src={avatar} alt="" /> : avatar || userInitials}
      </span>
      <span className="settings-user-details">
        <strong>{user?.name || 'Người dùng'}</strong>
        <span className="settings-user-email">{user?.email || ''}</span>
        <span className="settings-user-profile-hint">{t('settings.viewEditProfile')}</span>
      </span>
      <Icon name="chevronRightAlt" className="settings-user-chevron" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </button>
  );
}
