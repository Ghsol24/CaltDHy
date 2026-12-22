import { getUserErrorMessage } from '../utils/userErrors.js';
import React, { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAuthStore } from '../stores/useAuthStore';
import { useSignatureLoginStore } from '../stores/useSignatureLoginStore';
import { IndustrialPanel } from '../components/ui/IndustrialPanel';
import { FloatingInput } from '../components/ui/FloatingInput';
import { ClockOutlineIcon, AlertTriangleOutlineIcon } from '../components/ui/AppIcons';
import { useTranslation } from '../i18n/useTranslation';
import { SocialLogin } from '../components/auth/SocialLogin';
import { LegalLinks } from '../components/auth/LegalLinks';
import { OAuthConfirm } from '../components/auth/OAuthConfirm';
import { getSocialCopy, socialErrorText } from '../components/auth/socialLoginCopy';
import { getConnectionCopy } from '../components/auth/connectionLostCopy';
import { getCachedOAuthProviders, hasFreshOAuthProviders, loadOAuthProviders } from '../services/oauthFlow';
import { heldReturnPath, holdReturnPath, safeReturnPath } from '../services/sessionRuntime';
import { prefetchSignupRoute } from '../services/authBootstrap';
import { PublicPageShell } from '../components/layout/PublicPageShell';
import { getPublicNavCopy } from '../components/layout/publicNavCopy';
import './auth.css';

const OFFLINE_COPY = {
  vi: 'Không có kết nối Internet. Hãy kiểm tra mạng rồi đăng nhập lại.',
  en: 'No Internet connection. Check your network, then sign in again.',
  'zh-CN': '没有网络连接。请检查网络后重新登录。'
};
const subscribeOnline = (listener) => {
  window.addEventListener('online', listener); window.addEventListener('offline', listener);
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener); };
};

// Second sign-in step, shown only to accounts that turned two-factor sign-in on.
const TOTP_COPY = {
  vi: { label: 'Mã xác thực 6 số', hint: 'Mở ứng dụng xác thực để lấy mã. Mất điện thoại? Nhập một mã khôi phục.', needed: 'Nhập mã 6 số từ ứng dụng xác thực để tiếp tục.' },
  en: { label: '6-digit verification code', hint: 'Open your authenticator app for the code. Lost your phone? Enter a recovery code.', needed: 'Enter the 6-digit code from your authenticator app to continue.' },
  'zh-CN': { label: '6 位验证码', hint: '请打开身份验证器应用获取验证码。手机丢失？请输入恢复代码。', needed: '请输入身份验证器应用中的 6 位验证码以继续。' }
};

const UNLOCK_COPY = {
  vi: 'Đặt lại mật khẩu để vào ngay',
  en: 'Reset your password to get in now',
  'zh-CN': '重置密码，立即登录'
};
const NOT_REJECTED = { email: false, password: false };

export const LoginPage = () => {
  const { t, lang } = useTranslation();
  const navCopy = getPublicNavCopy(lang);
  const totpCopy = TOTP_COPY[lang] || (String(lang).startsWith('zh') ? TOTP_COPY['zh-CN'] : TOTP_COPY.vi);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine !== false, () => true);
  const offlineText = OFFLINE_COPY[lang] || (String(lang).startsWith('zh') ? OFFLINE_COPY['zh-CN'] : OFFLINE_COPY.vi);
  const [searchParams, setSearchParams] = useSearchParams();
  const isExpired = searchParams.get('expired') === '1';
  const socialCopy = getSocialCopy(lang);
  const oauthStep = searchParams.get('oauth');
  const oauthErrorCode = searchParams.get('oauth_error');
  const oauthKind = searchParams.get('new') === '1' ? 'signup' : 'login';
  const authStatus = useAuthStore((state) => state.status);
  // Trang đang xem lúc hết phiên (ProtectedRoute gửi kèm). Sang Google/Facebook rồi về thì trang này tải lại từ
  // đầu, nên đường dẫn được giữ thêm trong sessionStorage.
  const { state: cameWith } = useLocation();
  const [cameFrom] = useState(() => ({
    path: safeReturnPath(cameWith?.from?.pathname) || (oauthStep || oauthErrorCode ? heldReturnPath() : ''),
    search: cameWith?.from?.search || '',
    userId: cameWith?.userId || null,
  }));
  useEffect(() => { holdReturnPath(cameFrom.path); }, [cameFrom]);
  const planReturn = useEffectEvent(() => {
    const { path, search, userId } = cameFrom;
    // Tài khoản mới, hoặc vốn ở Trang chủ: cứ vào Trang chủ. Bộ lọc trên địa chỉ có thể chứa tên người, nên
    // người khác đăng nhập thì chỉ mở đúng trang, không kèm bộ lọc.
    if (!path || path === '/spending/home' || oauthKind === 'signup') return;
    const sameUser = !userId || userId === useAuthStore.getState().user?.id;
    useAuthStore.setState({ returnTo: safeReturnPath(path, sameUser ? search : '') });
  });
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    planReturn();
    holdReturnPath('');
  }, [authStatus]);
  const leaveOAuthStep = () => setSearchParams({}, { replace: true });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  // Máy chủ vừa từ chối cặp email và mật khẩu này: ô nào chưa sửa thì thôi viền xanh và dấu tích.
  const [rejected, setRejected] = useState(NOT_REJECTED);
  const [isLocked, setIsLocked] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWaking, setIsWaking] = useState(false);
  const navigate = useNavigate();
  const [socialProviders, setSocialProviders] = useState(() => getCachedOAuthProviders());
  const [providersSettled, setProvidersSettled] = useState(
    () => getCachedOAuthProviders() !== null || navigator.onLine === false,
  );

  const login = useAuthStore((state) => state.login);
  const beginSignature = useSignatureLoginStore((state) => state.begin);
  const succeedSignature = useSignatureLoginStore((state) => state.succeed);
  const failSignature = useSignatureLoginStore((state) => state.fail);
  const signatureState = useSignatureLoginStore((state) => state.state);
  const attemptRef = useRef(null);
  // Màn chào của lượt Google/Facebook vừa quay về (?oauth=done); 0 khi chưa mở.
  const oauthSignatureRef = useRef(0);

  useEffect(() => {
    if (oauthStep === 'link' || oauthStep === 'verify' || oauthStep === 'done') return undefined;
    if (hasFreshOAuthProviders()) {
      setSocialProviders(getCachedOAuthProviders());
      setProvidersSettled(true);
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) setProvidersSettled(true);
    }, 450);
    loadOAuthProviders()
      .then((list) => {
        if (!active) return;
        setSocialProviders(list);
        setProvidersSettled(true);
      })
      .catch(() => {
        if (active) setProvidersSettled(true);
      })
      .finally(() => {
        window.clearTimeout(timer);
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [oauthStep]);

  useEffect(() => () => {
    const attempt = attemptRef.current;
    if (!attempt) return;
    attemptRef.current = null;
    window.clearTimeout(attempt.slow);
    attempt.controller.abort();
    failSignature(attempt.id);
  }, [failSignature]);

  // Máy chủ đã đăng nhập xong ở bước chuyển hướng: mở màn chào "Mưa xu" ngay, rồi để chính màn chào
  // đưa người dùng vào Trang chủ khi phiên được xác nhận, giống đăng nhập bằng email.
  useEffect(() => {
    if (oauthStep !== 'done') return;
    if (!oauthSignatureRef.current) {
      oauthSignatureRef.current = beginSignature(oauthKind);
      void import('./SpendingPage').catch(() => {});
      if (oauthKind === 'signup') void import('../features/welcome/WelcomeWallet').catch(() => {});
    }
    const id = oauthSignatureRef.current;
    if (authStatus === 'authenticated') succeedSignature(id);
    else if (authStatus === 'anonymous') {
      oauthSignatureRef.current = 0;
      failSignature(id);
      setSearchParams({ oauth_error: 'failed' }, { replace: true });
    } else if (authStatus === 'unavailable') {
      // Đăng nhập đã xong ở máy chủ, chỉ là chưa hỏi lại được: vào app, màn mất kết nối ở đó lo phần còn lại.
      oauthSignatureRef.current = 0;
      failSignature(id);
      planReturn();
      navigate('/spending/home', { replace: true });
    }
  }, [oauthStep, oauthKind, authStatus, beginSignature, succeedSignature, failSignature, setSearchParams, navigate]);

  const isEmailValid = /\S+@\S+\.\S+/.test(email.trim());
  const isPwValid = password.length >= 1;
  const oauthError = oauthErrorCode && !error && !isSubmitting ? socialErrorText(socialCopy, oauthErrorCode) : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError('');
    setIsLocked(false);

    if (!isEmailValid) {
      setError(t('auth.invalidEmail'));
      return;
    }
    if (!password) {
      setError(t('auth.enterPassword'));
      return;
    }
    if (needsCode && !totpCode.trim()) {
      setError(totpCopy.needed);
      return;
    }

    setIsSubmitting(true);
    const id = beginSignature();
    const controller = new AbortController();
    const attempt = { id, controller, slow: null };
    attemptRef.current = attempt;
    // Máy chủ ngủ dậy mất gần một phút: quá 25 giây thì cất màn chào và nói rõ đang chờ gì. Yêu cầu vẫn chạy
    // tiếp tới hạn của api.js; cắt ngang ở đây thì bấm lại cũng chỉ chờ lại từ đầu.
    attempt.slow = window.setTimeout(() => {
      failSignature(id);
      setIsWaking(true);
    }, 25000);
    void import('./SpendingPage').catch(() => {});

    try {
      await login(email.trim(), password, { signal: controller.signal, totpCode: needsCode ? totpCode.trim() : undefined });
      if (attemptRef.current !== attempt) return;
      window.clearTimeout(attempt.slow);
      attemptRef.current = null;
      const signature = useSignatureLoginStore.getState();
      if (signature.attemptId === id && signature.state === 'pending') succeedSignature(id);
      else navigate('/spending/home', { replace: true });
    } catch (err) {
      if (attemptRef.current !== attempt) return;
      window.clearTimeout(attempt.slow);
      attemptRef.current = null;
      failSignature(id);
      setIsWaking(false);
      if (err?.code === 'TOTP_REQUIRED') { setNeedsCode(true); setError(''); }
      else {
        setError(getUserErrorMessage(err, 'error.generic'));
        // Sai mã 2 lớp không có nghĩa là sai mật khẩu; đặt lại mật khẩu cũng không mở được khóa của mã đó.
        const wrongPassword = err?.status === 401 && err.code !== 'TOTP_INVALID';
        const locked = err?.code === 'TOO_MANY_ATTEMPTS' && !needsCode;
        if (wrongPassword || locked) setRejected({ email: true, password: true });
        setIsLocked(locked);
      }
      setIsSubmitting(false);
    }
  };

  // Already signed in (another tab, back button, bookmark): skip the form. Not
  // while this page's own sign-in animation runs; that one navigates by itself.
  if (authStatus === 'authenticated' && !oauthStep && !isSubmitting && signatureState === 'idle') {
    return <Navigate to="/spending/home" replace />;
  }

  if (oauthStep === 'link' || oauthStep === 'verify') {
    return (
      <PublicPageShell pageTitle={navCopy.auth.accountHeading}>
        <OAuthConfirm onExit={leaveOAuthStep} />
      </PublicPageShell>
    );
  }
  if (oauthStep === 'done') {
    return (
      <PublicPageShell pageTitle={navCopy.auth.accountHeading}>
        <IndustrialPanel>
          <p className="oauth-note" role="status" aria-live="polite">{socialCopy.finishing}</p>
        </IndustrialPanel>
      </PublicPageShell>
    );
  }
  if (!providersSettled) {
    return <PublicPageShell ariaBusy />;
  }

  return (
    <PublicPageShell>
      <IndustrialPanel
        showBrandMark
        title={navCopy.auth.loginCardTitle}
        subtitle={navCopy.auth.loginCardSub}
      >
        <form id="loginForm" onSubmit={handleSubmit} noValidate>
          <FloatingInput
            id="emailIn"
            type="email"
            label={t('auth.email')}
            value={email}
            onChange={(e) => { setEmail(e.target.value); setRejected((was) => ({ ...was, email: false })); }}
            isValid={isEmailValid && !rejected.email}
            autoComplete="email"
            required
          />

          <FloatingInput
            id="pwIn"
            type="password"
            label={t('auth.password')}
            value={password}
            onChange={(e) => { setPassword(e.target.value); setRejected((was) => ({ ...was, password: false })); }}
            isValid={isPwValid && !rejected.password}
            autoComplete="current-password"
            required
          />

          {needsCode && (
            <div className="totp-step">
              <FloatingInput
                id="totpIn"
                type="text"
                label={totpCopy.label}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                isValid={totpCode.trim().length >= 6}
                autoComplete="one-time-code"
                required
              />
              <p className="totp-hint" role="status">{totpCopy.hint}</p>
            </div>
          )}

          {!isLocked && (
            <div className="forgot-row">
              <Link to="/reset-password" className="forgot-lnk">
                {t('auth.forgotPassword')}
              </Link>
            </div>
          )}

          {!online && !error && (
            <div className="form-err form-err--warning form-err--icon show" role="status">
              <AlertTriangleOutlineIcon size={14} /> {offlineText}
            </div>
          )}

          {isWaking && (
            <div className="form-err form-err--warning form-err--icon show" role="status">
              <ClockOutlineIcon size={14} /> {getConnectionCopy(lang).waking}
            </div>
          )}

          {isExpired && online && !error && !isWaking && (
            <div className="form-err form-err--warning form-err--icon show" role="status">
              <ClockOutlineIcon size={14} /> {t('error.authExpired')}
            </div>
          )}

          {error && (
            <div id="formErr" className="form-err form-err--icon show" role="alert">
              <AlertTriangleOutlineIcon size={14} /> {error}
            </div>
          )}

          {isLocked && <Link to="/reset-password" className="btn-ghost forgot-unlock">{UNLOCK_COPY[lang] || UNLOCK_COPY.vi}</Link>}

          {oauthError && (
            <div id="oauthErr" className="form-err form-err--icon show" role="alert">
              <AlertTriangleOutlineIcon size={14} /> {oauthError}
            </div>
          )}

          <button type="submit" className={`btn-cta ${isSubmitting ? 'loading' : ''}`} disabled={isSubmitting}>
            <span className="spinner" aria-hidden="true"></span>
            <span className="btn-text">{isSubmitting ? t('auth.loggingIn') : t('auth.login')}</span>
          </button>
        </form>

        <SocialLogin providers={socialProviders || []} />

        <p className="mod-footer">
          {t('auth.noAccount')}{' '}
          <Link to="/signup" className="lnk" onPointerEnter={prefetchSignupRoute} onFocus={prefetchSignupRoute}>
            {t('auth.signup')}
          </Link>
        </p>
        <LegalLinks />
      </IndustrialPanel>
    </PublicPageShell>
  );
};
