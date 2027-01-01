import { getUserErrorMessage } from '../utils/userErrors.js';
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { authService } from '../services/authService';
import { IndustrialPanel } from '../components/ui/IndustrialPanel';
import { FloatingInput } from '../components/ui/FloatingInput';
import { AlertTriangleOutlineIcon, CheckOutlineIcon } from '../components/ui/AppIcons';
import { useTranslation } from '../i18n/useTranslation';
import { PublicPageShell } from '../components/layout/PublicPageShell';
import { getPublicNavCopy } from '../components/layout/publicNavCopy';
import './auth.css';

const COPY = {
  vi: {
    // Không khẳng định đã gửi hay có tài khoản: câu này cố ý không tiết lộ điều đó.
    sent: 'Nếu email này có tài khoản, thư sẽ tới trong vài phút. Hãy xem cả mục Spam. Liên kết có hạn 15 phút. Muốn gửi lại, bạn chờ 1 phút nhé.',
    expired: 'Liên kết này đã hết hạn hoặc đã được dùng. Mật khẩu bạn vừa nhập chưa được lưu.',
    recipient: 'Email nhận thư:', resend: 'Gửi liên kết mới',
  },
  en: {
    sent: 'If this email has an account, the message will arrive within a few minutes. Check your Spam folder too. The link lasts 15 minutes. To send it again, wait 1 minute.',
    expired: 'This link has expired or has already been used. The password you just typed was not saved.',
    recipient: 'Send to:', resend: 'Send a new link',
  },
  'zh-CN': {
    sent: '如果此邮箱已注册账户，邮件将在几分钟内送达。请同时查看垃圾邮件文件夹。链接有效期为 15 分钟。如需重新发送，请等待 1 分钟。',
    expired: '此链接已过期或已被使用。您刚输入的密码尚未保存。',
    recipient: '收件邮箱：', resend: '发送新链接',
  },
};

// Dùng làm ref: phần vừa thay vào nhận con trỏ bàn phím, không để nó rơi về đầu trang.
const focusOnMount = (node) => node?.focus();

export const ResetPasswordPage = () => {
  const { t, lang } = useTranslation();
  const navCopy = getPublicNavCopy(lang);
  const copy = COPY[lang] || COPY.vi;
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const emailParam = searchParams.get('email');

  const isResetMode = !!(token && emailParam);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [isForgotSent, setIsForgotSent] = useState(false);
  const [isForgotSubmitting, setIsForgotSubmitting] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');
  const [isResetSubmitting, setIsResetSubmitting] = useState(false);

  const [isLinkExpired, setIsLinkExpired] = useState(false);
  const [resendError, setResendError] = useState('');
  const [isResent, setIsResent] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const isForgotEmailValid = /\S+@\S+\.\S+/.test(forgotEmail.trim());

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setForgotError('');
    setIsForgotSent(false);

    if (!isForgotEmailValid) {
      setForgotError(t('auth.invalidEmail'));
      return;
    }

    setIsForgotSubmitting(true);

    try {
      const data = await authService.forgotPassword({ email: forgotEmail.trim() });
      if (data.success) {
        setIsForgotSent(true);
      } else {
        setForgotError(getUserErrorMessage(data, 'auth.requestError'));
      }
    } catch (err) {
      setForgotError(getUserErrorMessage(err, 'error.generic'));
    } finally {
      setIsForgotSubmitting(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');

    if (newPassword.length < 12) {
      setResetError(t('auth.passwordMin'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError(t('auth.passwordMismatch'));
      return;
    }

    setIsResetSubmitting(true);

    try {
      const data = await authService.resetPassword({
        token,
        email: emailParam,
        newPassword
      });

      if (data.success) {
        setResetSuccess(data.message || t('auth.resetSuccess'));
      } else {
        setResetError(getUserErrorMessage(data));
        setIsResetSubmitting(false);
      }
    } catch (err) {
      if (err?.code === 'LINK_INVALID') setIsLinkExpired(true);
      else setResetError(getUserErrorMessage(err, 'error.generic'));
      setIsResetSubmitting(false);
    }
  };

  const handleResend = async () => {
    setResendError('');
    setIsResending(true);
    try {
      const data = await authService.forgotPassword({ email: emailParam });
      if (data.success) setIsResent(true);
      else setResendError(getUserErrorMessage(data, 'auth.requestError'));
    } catch (err) {
      setResendError(getUserErrorMessage(err, 'error.generic'));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <PublicPageShell pageTitle={navCopy.auth.resetHeading}>
      <IndustrialPanel
        showBrandMark
        title={t(isResetMode ? 'auth.resetTitle' : 'auth.forgotTitle')}
        subtitle={resetSuccess || isLinkExpired ? '' : isResetMode ? t('auth.resetHint') : t('auth.forgotHint')}
        headingLevel="h2"
      >
        {!isResetMode ? (
          <form id="forgotForm" onSubmit={handleForgotSubmit} noValidate>
            <FloatingInput
              id="emailForgot"
              type="email"
              label={t('auth.email')}
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              isValid={isForgotEmailValid}
              autoComplete="email"
              required
            />

            {forgotError && (
              <div id="forgotError" className="form-err form-err--icon show" role="alert">
                <AlertTriangleOutlineIcon size={14} /> {forgotError}
              </div>
            )}

            {isForgotSent && (
              <div id="forgotSuccess" className="form-success show form-success--layout" role="alert">
                <CheckOutlineIcon size={14} /> {copy.sent}
              </div>
            )}

            <button type="submit" className={`btn-cta ${isForgotSubmitting ? 'loading' : ''}`} disabled={isForgotSubmitting}>
              <span className="spinner" aria-hidden="true"></span>
              <span className="btn-text">{isForgotSubmitting ? t('auth.sendingRequest') : t('auth.sendRequest')}</span>
            </button>
          </form>
        ) : resetSuccess ? (
          // Thông báo có thể dài (đã gỡ Google/Facebook, xác thực hai lớp…): ở lại cho tới khi người dùng bấm.
          <>
            <div id="resetSuccess" className="form-success show form-success--layout" role="alert">
              <CheckOutlineIcon size={14} /> {resetSuccess}
            </div>
            <Link to="/login" replace className="btn-cta reset-done">{t('auth.login')}</Link>
          </>
        ) : isLinkExpired ? (
          <>
            <div id="linkExpired" className="form-err form-err--icon show" role="alert" tabIndex={-1} ref={focusOnMount}>
              <AlertTriangleOutlineIcon size={14} /> {copy.expired}
            </div>
            <p className="auth-page__p--verify" style={{ overflowWrap: 'anywhere' }}>
              {copy.recipient} <strong>{emailParam}</strong>
            </p>
            {isResent ? (
              <div id="resendSuccess" className="form-success show form-success--layout" role="status" tabIndex={-1} ref={focusOnMount}>
                <CheckOutlineIcon size={14} /> {copy.sent}
              </div>
            ) : (
              <>
                {resendError && (
                  <div id="resendError" className="form-err form-err--icon show" role="alert" tabIndex={-1} ref={focusOnMount}>
                    <AlertTriangleOutlineIcon size={14} /> {resendError}
                  </div>
                )}
                <button type="button" className={`btn-cta ${isResending ? 'loading' : ''}`} onClick={handleResend} disabled={isResending}>
                  <span className="spinner" aria-hidden="true"></span>
                  <span className="btn-text">{isResending ? t('auth.sendingRequest') : copy.resend}</span>
                </button>
              </>
            )}
          </>
        ) : (
          <form id="resetForm" onSubmit={handleResetSubmit} noValidate>
            <FloatingInput
              id="newPass"
              type="password"
              label={t('auth.newPassword')}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              isValid={newPassword.length >= 12}
              autoComplete="new-password"
              required
            />

            <FloatingInput
              id="confirmPass"
              type="password"
              label={t('auth.confirmPassword')}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              isValid={confirmPassword.length >= 12 && confirmPassword === newPassword}
              autoComplete="new-password"
              required
            />

            {resetError && (
              <div id="resetError" className="form-err form-err--icon show" role="alert">
                <AlertTriangleOutlineIcon size={14} /> {resetError}
              </div>
            )}

            <button type="submit" className={`btn-cta ${isResetSubmitting ? 'loading' : ''}`} disabled={isResetSubmitting}>
              <span className="spinner" aria-hidden="true"></span>
              <span className="btn-text">{isResetSubmitting ? t('auth.resetting') : t('auth.resetPassword')}</span>
            </button>
          </form>
        )}

        {!resetSuccess && (
          <p className="mod-footer">
            <Link to="/login" className="lnk">{t('auth.backLogin')}</Link>
          </p>
        )}
      </IndustrialPanel>
    </PublicPageShell>
  );
};
