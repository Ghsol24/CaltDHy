import { getUserErrorMessage } from '../utils/userErrors.js';
import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuthStore } from '../stores/useAuthStore';
import { useSignatureLoginStore } from '../stores/useSignatureLoginStore';
import { IndustrialPanel } from '../components/ui/IndustrialPanel';
import { FloatingInput } from '../components/ui/FloatingInput';
import { AlertTriangleOutlineIcon, ClockOutlineIcon } from '../components/ui/AppIcons';
import { useTranslation } from '../i18n/useTranslation';
import { SocialLogin } from '../components/auth/SocialLogin';
import { LegalLinks } from '../components/auth/LegalLinks';
import { getConnectionCopy } from '../components/auth/connectionLostCopy';
import { getCachedOAuthProviders, hasFreshOAuthProviders, loadOAuthProviders } from '../services/oauthFlow';
import { getCachedRegistrationStatus, loadRegistrationStatus, prefetchLoginRoute } from '../services/authBootstrap';
import { PublicPageShell } from '../components/layout/PublicPageShell';
import { getPublicNavCopy } from '../components/layout/publicNavCopy';
import './auth.css';

function getPasswordStrength(pw, t) {
  if (!pw) return { level: 0, label: '—', cls: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { level: 1, label: t('auth.weak'), cls: 'pw-weak' };
  if (score <= 2) return { level: 2, label: t('auth.medium'), cls: 'pw-medium' };
  return { level: 3, label: t('auth.strong'), cls: 'pw-strong' };
}

export const SignupPage = () => {
  const { t, lang } = useTranslation();
  const navCopy = getPublicNavCopy(lang);
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite') || '';
  const invitedEmail = searchParams.get('email') || '';
  const validInviteLink = /^[a-f0-9]{64}$/.test(inviteToken);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(invitedEmail);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWaking, setIsWaking] = useState(false);
  const [registrationStatus, setRegistrationStatus] = useState(() => getCachedRegistrationStatus() || 'checking');
  const [socialProviders, setSocialProviders] = useState(() => getCachedOAuthProviders());
  const [ready, setReady] = useState(
    () => (getCachedRegistrationStatus() !== null && getCachedOAuthProviders() !== null) || navigator.onLine === false,
  );

  const register = useAuthStore((state) => state.register);
  const authStatus = useAuthStore((state) => state.status);
  const beginSignature = useSignatureLoginStore((state) => state.begin);
  const succeedSignature = useSignatureLoginStore((state) => state.succeed);
  const failSignature = useSignatureLoginStore((state) => state.fail);
  const signatureState = useSignatureLoginStore((state) => state.state);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const needsFreshRegistration = getCachedRegistrationStatus() === null;
    const needsFreshProviders = !hasFreshOAuthProviders();

    if (!needsFreshRegistration && !needsFreshProviders) {
      setRegistrationStatus(getCachedRegistrationStatus());
      setSocialProviders(getCachedOAuthProviders() || []);
      setReady(true);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      if (active) setReady(true);
    }, 450);

    const tasks = [];
    if (needsFreshRegistration) {
      tasks.push(
        loadRegistrationStatus()
          .then((status) => {
            if (active) setRegistrationStatus(status);
          })
          .catch(() => {
            if (active) setRegistrationStatus('error');
          }),
      );
    }
    if (needsFreshProviders) {
      tasks.push(
        loadOAuthProviders()
          .then((list) => {
            if (active) setSocialProviders(list);
          })
          .catch(() => { /* keep cached or empty social providers */ }),
      );
    }

    Promise.allSettled(tasks).finally(() => {
      window.clearTimeout(timer);
      if (active) setReady(true);
    });

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => { if (invitedEmail) setEmail(invitedEmail); }, [invitedEmail]);

  const isNameValid = name.trim().length >= 2;
  const isEmailValid = /\S+@\S+\.\S+/.test(email.trim());
  const pwStrength = getPasswordStrength(password, t);
  const isPwValid = password.length >= 12 && new TextEncoder().encode(password).length <= 72;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError(t('auth.enterName'));
      return;
    }
    if (!isEmailValid) {
      setError(t('auth.invalidEmail'));
      return;
    }
    if (password.length < 12) {
      setError(t('auth.passwordMin'));
      return;
    }

    setIsSubmitting(true);
    // Same welcome as signing in: coin rain, then the wallet flies into the app logo.
    const id = beginSignature('signup');
    void import('./SpendingPage').catch(() => {});
    void import('../features/welcome/WelcomeWallet').catch(() => {});
    // A slow server (cold start) must not keep the full-screen welcome up forever.
    // The request itself is not aborted: the account may already exist server-side.
    const slow = window.setTimeout(() => { failSignature(id); setIsWaking(true); }, 25000);

    try {
      await register(name.trim(), email.trim(), password, inviteToken, lang);
      window.clearTimeout(slow);
      const signature = useSignatureLoginStore.getState();
      if (signature.attemptId === id && signature.state === 'pending') succeedSignature(id);
      else navigate('/spending/home', { replace: true });
    } catch (err) {
      window.clearTimeout(slow);
      failSignature(id);
      setIsWaking(false);
      setError(getUserErrorMessage(err, 'error.generic'));
      setIsSubmitting(false);
    }
  };

  // Already signed in: skip the form (not while this page's own welcome animation runs).
  if (authStatus === 'authenticated' && !isSubmitting && signatureState === 'idle') {
    return <Navigate to="/spending/home" replace />;
  }

  if (!ready) {
    return <PublicPageShell ariaBusy />;
  }

  return (
    <PublicPageShell>
      <IndustrialPanel
        showBrandMark
        title={navCopy.auth.signupCardTitle}
        subtitle={navCopy.auth.signupCardSub}
      >
        {registrationStatus === 'checking' && (
          <p className="signup-invite-message" role="status">{t('auth.registrationChecking')}</p>
        )}
        {registrationStatus === 'error' && (
          <p className="signup-invite-message" role="alert">{t('auth.registrationUnavailable')}</p>
        )}
        {registrationStatus === 'invite' && !validInviteLink && (
          <p className="signup-invite-message" role="status">{t('auth.inviteRequired')}</p>
        )}
        {(registrationStatus === 'open' || (registrationStatus === 'invite' && validInviteLink)) && (
          <form id="signupForm" onSubmit={handleSubmit} noValidate>
            {registrationStatus === 'invite' && (
              <p className="signup-invite-message">{t('auth.inviteEmail')}</p>
            )}
            <FloatingInput
              id="fullName"
              type="text"
              label={t('auth.fullName')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              isValid={isNameValid}
              autoComplete="name"
              required
            />

            <FloatingInput
              id="emailIn"
              type="email"
              label={t('auth.email')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              isValid={isEmailValid}
              autoComplete="email"
              required
              readOnly={registrationStatus === 'invite' && Boolean(invitedEmail)}
            />

            <FloatingInput
              id="pwIn"
              type="password"
              label={t('auth.password12')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              isValid={isPwValid}
              autoComplete="new-password"
              required
            />

            {password && (
              <div id="pwStrength" className={`pw-strength ${pwStrength.cls}`}>
                <div className="pw-bar-wrap">
                  <div className="pw-bar"></div>
                </div>
                <span className="pw-txt" id="pwLabel">
                  {pwStrength.label}
                </span>
              </div>
            )}

            {isWaking && (
              <div className="form-err form-err--warning form-err--icon show" role="status">
                <ClockOutlineIcon size={14} /> {getConnectionCopy(lang).waking}
              </div>
            )}

            {error && (
              <div id="formErr" className="form-err form-err--icon show" role="alert">
                <AlertTriangleOutlineIcon size={14} /> {error}
              </div>
            )}

            <button type="submit" className={`btn-cta ${isSubmitting ? 'loading' : ''}`} disabled={isSubmitting}>
              <span className="spinner" aria-hidden="true"></span>
              <span className="btn-text">{isSubmitting ? t('auth.creating') : t('auth.createAccount')}</span>
            </button>
          </form>
        )}

        {(registrationStatus === 'open' || (registrationStatus === 'invite' && validInviteLink)) && (
          <SocialLogin inviteToken={validInviteLink ? inviteToken : ''} providers={socialProviders || []} />
        )}

        <p className="mod-footer">
          {t('auth.haveAccount')}{' '}
          <Link to="/login" className="lnk" onPointerEnter={prefetchLoginRoute} onFocus={prefetchLoginRoute}>
            {t('auth.login')}
          </Link>
        </p>
        <LegalLinks />
      </IndustrialPanel>
    </PublicPageShell>
  );
};
