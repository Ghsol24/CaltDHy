import React, { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { TwoFactorPanel, SessionsPanel, CreatePasswordPanel } from './SecurityExtras';
import { LinkedAccountsPanel } from './LinkedAccountsPanel';
import { SettingsGroup, SettingsRow, SettingsRowPanel } from './SettingsRow';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useTranslation } from '../../../i18n/useTranslation';

export function SettingsSecurityTab({ activeTab, confirmPassword, currentPassword, handleChangePassword, isPwdSaving, newPassword, pwdMsg, pwdStrength, setConfirmPassword, setCurrentPassword, setNewPassword, setShowConfirmPwd, setShowCurrentPwd, setShowNewPwd, showConfirmPwd, showCurrentPwd, showNewPwd }) {
  const { t } = useTranslation();
  // Only an explicit false hides the form: accounts created with Google/Facebook have no current password to type.
  const hasPassword = useAuthStore((state) => state.user?.hasPassword !== false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  // Leaving the page folds the form again; a half-typed password keeps it open so a draft is never hidden.
  useEffect(() => { if (activeTab !== 'security') setIsPasswordOpen(false); }, [activeTab]);
  const showPasswordForm = isPasswordOpen || Boolean(currentPassword || newPassword || confirmPassword);
  if (activeTab !== 'security') return null;
  return (
    <div className="account-tab-pane">
      <div className="account-tab-intro">
        <h3 className="account-tab-intro-title">{t('settings.signInSecurity')}</h3>
      </div>

      <SettingsGroup title={t('settings.signInMethods')}>
        {!hasPassword && <CreatePasswordPanel />}
        {hasPassword && <SettingsRow icon="security" title={t('settings.password')} value={t('settings.change')}
          onClick={() => setIsPasswordOpen(!showPasswordForm)} expanded={showPasswordForm} />}
        {hasPassword && showPasswordForm && <SettingsRowPanel as="form" onSubmit={handleChangePassword}>
        <p className="security-text">Mật khẩu cần ít nhất 12 ký tự để bảo vệ tài khoản an toàn</p>

        <div className="account-form-group">
          <label htmlFor="acc-current-password" className="account-label">Mật khẩu hiện tại</label>
          <div className="account-input-box">
            <input
              id="acc-current-password"
              className="account-input has-toggle"
              type={showCurrentPwd ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••••••"
              required
            />
            <button
              type="button"
              className="btn-pwd-text-toggle"
              onClick={() => setShowCurrentPwd((prev) => !prev)}
            >
              {showCurrentPwd ? 'Ẩn' : 'Hiện'}
            </button>
          </div>
        </div>

        <div className="account-form-group">
          <label htmlFor="acc-new-password" className="account-label">Mật khẩu mới</label>
          <div className="account-input-box">
            <input
              id="acc-new-password"
              className="account-input has-toggle"
              type={showNewPwd ? 'text' : 'password'}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••••••"
              required
            />
            <button
              type="button"
              className="btn-pwd-text-toggle"
              onClick={() => setShowNewPwd((prev) => !prev)}
            >
              {showNewPwd ? 'Ẩn' : 'Hiện'}
            </button>
          </div>

          {/* Password Strength Meter */}
          {newPassword && (
            <div className="account-strength-bar">
              <div className="account-strength-segments">
                <div className={`account-strength-seg ${pwdStrength.score >= 1 ? pwdStrength.level : ''}`} />
                <div className={`account-strength-seg ${pwdStrength.score >= 2 ? pwdStrength.level : ''}`} />
                <div className={`account-strength-seg ${pwdStrength.score >= 3 ? pwdStrength.level : ''}`} />
              </div>
              <span className={`account-strength-text ${pwdStrength.level}`}>
                {t(`account.passwordStrength.${pwdStrength.level}`)}
              </span>
            </div>
          )}
        </div>

        <div className="account-form-group">
          <label htmlFor="acc-confirm-password" className="account-label">Xác nhận mật khẩu mới</label>
          <div className="account-input-box">
            <input
              id="acc-confirm-password"
              className="account-input has-toggle"
              type={showConfirmPwd ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              required
            />
            <button
              type="button"
              className="btn-pwd-text-toggle"
              onClick={() => setShowConfirmPwd((prev) => !prev)}
            >
              {showConfirmPwd ? 'Ẩn' : 'Hiện'}
            </button>
          </div>
        </div>

        {pwdMsg.text && (
          <div className={`account-feedback-msg ${pwdMsg.type}`} role={pwdMsg.type === 'error' ? 'alert' : 'status'}>
            {pwdMsg.text}
          </div>
        )}

        <div className="security-actions">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={!currentPassword || !newPassword || !confirmPassword}
            loading={isPwdSaving}
          >
            {isPwdSaving ? 'Đang đổi...' : 'Cập nhật mật khẩu'}
          </Button>
        </div>
        </SettingsRowPanel>}
        <LinkedAccountsPanel />
      </SettingsGroup>

      <SettingsGroup title={t('settings.extraProtection')}>
        <TwoFactorPanel />
      </SettingsGroup>

      <SessionsPanel />
    </div>
  );
}
