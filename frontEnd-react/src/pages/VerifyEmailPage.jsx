import { getUserErrorMessage } from '../utils/userErrors.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { authService } from '../services/authService';
import { useAuthStore } from '../stores/useAuthStore';
import { IndustrialPanel } from '../components/ui/IndustrialPanel';
import { useTranslation } from '../i18n/useTranslation';
import { PublicPageShell } from '../components/layout/PublicPageShell';
import { getPublicNavCopy } from '../components/layout/publicNavCopy';
import './auth.css';

const CHANGE_COPY = {
  vi: {
    ask: (email) => `Dùng ${email} làm email đăng nhập CaltDHy? Chỉ xác nhận khi chính bạn vừa yêu cầu đổi email. Nếu không phải bạn, hãy đóng trang này.`,
    confirm: 'Xác nhận đổi email', backApp: 'Về CaltDHy',
  },
  en: {
    ask: (email) => `Use ${email} as your CaltDHy sign-in email? Confirm only if you just asked for this change. If it was not you, close this page.`,
    confirm: 'Confirm email change', backApp: 'Back to CaltDHy',
  },
  'zh-CN': {
    ask: (email) => `将 ${email} 用作 CaltDHy 登录邮箱？仅当您本人刚刚请求更改时才确认。如果不是您本人，请关闭此页面。`,
    confirm: '确认更改邮箱', backApp: '返回 CaltDHy',
  },
};

export function VerifyEmailPage() {
  const { t, lang } = useTranslation();
  const navCopy = getPublicNavCopy(lang);
  const copy = CHANGE_COPY[lang] || CHANGE_COPY.vi;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isSignedIn = useAuthStore((state) => state.isAuthenticated);
  const email = searchParams.get('email') || '';
  const token = searchParams.get('token') || '';
  // A link that changes the sign-in email asks first: it can land in the mailbox of someone who never requested it.
  const isChange = searchParams.get('change') === '1' && Boolean(token && email);
  const [message, setMessage] = useState('');
  const [canResend, setCanResend] = useState(!token && Boolean(email));
  const [isSending, setIsSending] = useState(false);
  const [canConfirm, setCanConfirm] = useState(isChange);
  const startedToken = useRef('');

  const verify = useCallback(async () => {
    setIsSending(true);
    try {
      const data = await authService.verifyEmail({ email, token });
      setMessage(data.message || t('auth.verified'));
      setCanConfirm(false);
      if (!isChange) setTimeout(() => navigate('/login', { replace: true }), 1500);
      else if (useAuthStore.getState().user) {
        // Signed in here: show the new address without waiting for the next visit.
        authService.getProfile().then(({ user }) => useAuthStore.setState((state) => (state.user?.id === user.id ? { user } : state)))
          .catch(() => {});
      }
    } catch (error) {
      setMessage(getUserErrorMessage(error, 'error.load'));
      // Refused by the server: this link will never work. Anything else (no connection) can be tried again.
      const refused = [400, 409].includes(error?.status);
      if (refused) setCanConfirm(false);
      setCanResend(refused ? error.code !== 'EMAIL_TAKEN' : !isChange);
    } finally {
      setIsSending(false);
    }
  }, [email, isChange, navigate, t, token]);

  useEffect(() => {
    // The token works once, so switching language must not send it again.
    if (!token || !email || isChange || startedToken.current === token) return;
    startedToken.current = token;
    void verify();
  }, [email, isChange, token, verify]);

  const resend = async () => {
    setIsSending(true);
    try {
      const data = await authService.resendVerification(email, isChange ? token : undefined);
      setMessage(data.message || t('auth.resendDone'));
    } catch (error) {
      setMessage(getUserErrorMessage(error, 'error.load'));
    } finally {
      setIsSending(false);
    }
  };

  const prompt = !token || !email ? t('auth.verifyPrompt') : isChange ? copy.ask(email) : t('auth.verifying');
  return (
    <PublicPageShell pageTitle={navCopy.auth.verifyHeading}>
      <IndustrialPanel title={t('auth.verifyEmail')} headingLevel="h2">
        <p className="auth-page__p--verify" style={{ overflowWrap: 'anywhere' }} role="status">{message || prompt}</p>
        {canConfirm && (
          <button className="btn-cta" type="button" onClick={verify} disabled={isSending}>
            {isSending ? t('auth.verifying') : copy.confirm}
          </button>
        )}
        {canResend && (
          <button className="btn-cta" type="button" onClick={resend} disabled={isSending}>
            {isSending ? t('auth.sending') : t('auth.resend')}
          </button>
        )}
        <p className="mod-footer">{isSignedIn
          ? <Link to="/spending/home" className="lnk">{copy.backApp}</Link>
          : <Link to="/login" className="lnk">{t('auth.backLogin')}</Link>}</p>
      </IndustrialPanel>
    </PublicPageShell>
  );
}
