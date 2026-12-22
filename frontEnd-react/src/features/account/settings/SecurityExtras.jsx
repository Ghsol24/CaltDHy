import React, { useCallback, useEffect, useState } from 'react';
import { securityService as authService } from '../../../services/securityService';
import { authService as accountService } from '../../../services/authService';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatRelativeDateTime } from '../../../utils/formatters';
import { getUserErrorMessage } from '../../../utils/userErrors';
import { AlertTriangleOutlineIcon, CheckOutlineIcon } from '../../../components/ui/AppIcons';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { getSecurityCopy } from './securityCopy';
import { SettingsGroup, SettingsRow, SettingsRowPanel } from './SettingsRow';
import './security-extras.css';

const problem = (error, copy) => ([400, 404, 409, 429].includes(error?.status) ? getUserErrorMessage(error) : copy.failed);
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
function describeDevice(userAgent, copy) {
  const ua = userAgent || '';
  if (!ua) return copy.unknownDevice;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return browser && os ? copy.deviceOn(browser, os) : browser || os || ua.slice(0, 40);
}

/** Turn two-factor sign-in on (password → authenticator → code → recovery codes) or off. */
export function TwoFactorPanel() {
  const { lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const enabled = useAuthStore((state) => Boolean(state.user?.twoFactorEnabled));
  const [step, setStep] = useState(null); // 'password' | 'verify' | 'recovery' | 'disable'
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');

  const setEnabled = (value) => useAuthStore.setState((state) => (state.user ? { user: { ...state.user, twoFactorEnabled: value } } : state));
  const reset = () => { setStep(null); setPassword(''); setCode(''); setSetup(null); setRecoveryCodes([]); setError(''); };
  const run = async (action) => {
    setBusy(true); setError('');
    try { await action(); } catch (cause) { setError(problem(cause, copy)); } finally { setBusy(false); }
  };
  const start = (event) => { event.preventDefault(); return run(async () => {
    const response = await authService.setupTwoFactor(password);
    setSetup({ secret: response.secret, uri: response.otpauthUri }); setPassword(''); setStep('verify');
  }); };
  const verify = (event) => { event.preventDefault(); return run(async () => {
    const response = await authService.enableTwoFactor(code.replace(/\s/g, ''));
    setRecoveryCodes(response.recoveryCodes || []); setEnabled(true); setCode(''); setSetup(null); setStep('recovery');
  }); };
  const disable = (event) => { event.preventDefault(); return run(async () => {
    await authService.disableTwoFactor(password, code.trim());
    setEnabled(false); reset(); setNotice(copy.tfaDisabled);
  }); };
  const mark = async (key, text) => { if (await copyText(text)) { setCopied(key); setTimeout(() => setCopied(''), 1800); } };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`CaltDHy recovery codes\n\n${recoveryCodes.join('\n')}\n`], { type: 'text/plain' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'caltdhy-recovery-codes.txt';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const passwordField = <div className="account-form-group">
    <label htmlFor="tfa-password" className="account-label">{copy.password}</label>
    <input id="tfa-password" className="account-input" type="password" autoComplete="current-password" value={password}
      onChange={(event) => setPassword(event.target.value)} required />
  </div>;
  const errorBox = error && <div className="account-feedback-msg error" role="alert">{error}</div>;

  // Once the key or the recovery codes are on screen the row stops toggling: closing it would lose them.
  const canToggle = !step || step === 'password' || step === 'disable';
  const toggle = () => {
    if (step) { reset(); return; }
    setNotice(''); setStep(enabled ? 'disable' : 'password');
  };
  return <>
    <SettingsRow icon="shield" title={copy.tfaTitle} hint={copy.tfaHint} value={enabled ? copy.tfaOn : copy.tfaOff}
      onClick={canToggle ? toggle : undefined} expanded={Boolean(step)} disabled={busy} />
    {notice && !step && <SettingsRowPanel><div className="account-feedback-msg success" role="status">{notice}</div></SettingsRowPanel>}

    {step === 'password' && <SettingsRowPanel as="form" onSubmit={start}>
      <p className="security-text">{copy.tfaIntro}</p>
      {passwordField}{errorBox}
      <div className="security-actions">
        <Button onClick={reset} disabled={busy}>{copy.cancel}</Button>
        <Button variant="primary" type="submit" loading={busy} disabled={!password}>{copy.continue}</Button>
      </div>
    </SettingsRowPanel>}

    {step === 'verify' && setup && <SettingsRowPanel as="form" onSubmit={verify}>
      <strong className="security-step">{copy.tfaStep1}</strong>
      <a className="btn btn--secondary security-link" href={setup.uri}>{copy.tfaOpenApp}</a>
      <p className="security-text">{copy.tfaManual}</p>
      <div className="security-secret">
        <code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
        <Button size="sm" onClick={() => mark('secret', setup.secret)}>{copied === 'secret' ? copy.copied : copy.copy}</Button>
      </div>
      <strong className="security-step">{copy.tfaStep2}</strong>
      <div className="account-form-group">
        <label htmlFor="tfa-code" className="account-label">{copy.code}</label>
        <input id="tfa-code" className="account-input security-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
          placeholder="123456" value={code} onChange={(event) => setCode(event.target.value.replace(/[^\d\s]/g, ''))} />
      </div>
      {errorBox}
      <div className="security-actions">
        <Button onClick={reset} disabled={busy}>{copy.cancel}</Button>
        <Button variant="primary" type="submit" loading={busy} disabled={code.replace(/\s/g, '').length !== 6}>{copy.confirm}</Button>
      </div>
    </SettingsRowPanel>}

    {step === 'recovery' && <SettingsRowPanel>
      <strong className="security-step">{copy.tfaRecoveryTitle}</strong>
      <p className="security-text">{copy.tfaRecoveryBody}</p>
      <ul className="security-recovery">{recoveryCodes.map((item) => <li key={item}><code>{item}</code></li>)}</ul>
      <p className="security-text">{copy.tfaEnabledNote}</p>
      <div className="security-actions">
        <Button onClick={() => mark('codes', recoveryCodes.join('\n'))}>{copied === 'codes' ? copy.copied : copy.copy}</Button>
        <Button onClick={download}>{copy.download}</Button>
        <Button variant="primary" onClick={reset}>{copy.done}</Button>
      </div>
    </SettingsRowPanel>}

    {step === 'disable' && <SettingsRowPanel as="form" onSubmit={disable}>
      <p className="security-text">{copy.tfaDisableBody}</p>
      {passwordField}
      <div className="account-form-group">
        <label htmlFor="tfa-disable-code" className="account-label">{copy.codeOrRecovery}</label>
        <input id="tfa-disable-code" className="account-input security-code" autoComplete="one-time-code" maxLength={20}
          value={code} onChange={(event) => setCode(event.target.value)} />
      </div>
      {errorBox}
      <div className="security-actions">
        <Button onClick={reset} disabled={busy}>{copy.cancel}</Button>
        <Button variant="danger" type="submit" loading={busy} disabled={!password || !code.trim()}>{copy.tfaDisable}</Button>
      </div>
    </SettingsRowPanel>}
  </>;
}

/** Every device signed in to the account, with remote sign-out. */
export function SessionsPanel() {
  const { lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const [sessions, setSessions] = useState([]);
  const [status, setStatus] = useState('loading');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const load = useCallback(() => {
    setStatus('loading');
    authService.listSessions().then((response) => { setSessions(response.data || []); setStatus('ready'); })
      .catch(() => setStatus('error'));
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (key, action, done) => {
    setBusy(key); setMessage(null);
    try { const response = await action(); setMessage({ type: 'success', text: done(response) }); load(); }
    catch (cause) { setMessage({ type: 'error', text: problem(cause, copy) }); }
    finally { setBusy(''); }
  };
  const when = (value) => formatRelativeDateTime(value, { locale: lang });
  const others = sessions.filter((session) => !session.current);

  return <SettingsGroup title={copy.sessionsTitle}>
    {status === 'loading' && sessions.length === 0 && <SettingsRowPanel><p className="security-text" role="status">{copy.sessionsLoading}</p></SettingsRowPanel>}
    {status === 'error' && <SettingsRowPanel><p className="security-text" role="alert">{copy.sessionsFailed} <Button size="sm" onClick={load}>{copy.retry}</Button></p></SettingsRowPanel>}
    <ul className="security-sessions">
      {sessions.map((session) => <li key={session.id}><SettingsRow icon="device" title={describeDevice(session.userAgent, copy)}
        hint={`${copy.lastSeen(when(session.lastSeenAt))} · ${copy.signedIn(when(session.createdAt))}`}>
        {session.current
          ? <span className="account-session-badge">{copy.thisDevice}</span>
          : <Button size="sm" variant="danger-outline" loading={busy === session.id} disabled={Boolean(busy)}
            onClick={() => act(session.id, () => authService.revokeSession(session.id), () => copy.revoked)}>{copy.signOut}</Button>}
      </SettingsRow></li>)}
    </ul>
    {status === 'ready' && others.length === 0 && <SettingsRowPanel><p className="security-text">{copy.onlyThis}</p></SettingsRowPanel>}
    {message && <SettingsRowPanel><div className={`account-feedback-msg ${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</div></SettingsRowPanel>}
    {others.length > 1 && <SettingsRowPanel>
      <Button variant="danger-outline" loading={busy === 'others'} disabled={Boolean(busy)}
        onClick={() => act('others', () => authService.revokeOtherSessions(), (response) => copy.revokedOthers(response.revoked || 0))}>
        {copy.signOutOthers}</Button>
    </SettingsRowPanel>}
  </SettingsGroup>;
}

/**
 * Replaces the change-password form for an account created with Google / Facebook, which has no
 * current password to type. The first password is created through the emailed reset link, so it
 * takes control of the mailbox, not just an open session, to add a password to the account.
 */
export function CreatePasswordPanel() {
  const { lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const email = useAuthStore((state) => state.user?.email || '');
  const emailVerified = useAuthStore((state) => state.user?.emailVerified === true);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true); setError('');
    try { await accountService.forgotPassword({ email }); setSent(true); }
    catch (cause) { setError([503].includes(cause?.status) ? getUserErrorMessage(cause) : problem(cause, copy)); }
    finally { setBusy(false); }
  };
  return <>
    <SettingsRow icon="security" title={copy.noPasswordTitle} hint={copy.noPasswordBody} />
    <SettingsRowPanel>
    {!emailVerified && <p className="security-text">{copy.noPasswordUnverified}</p>}
    {error && <div className="account-feedback-msg error" role="alert">{error}</div>}
    {sent && <div className="account-feedback-msg success" role="status">{copy.noPasswordSent(email)}</div>}
    <div><Button type="button" variant="primary" size="lg" onClick={send} loading={busy} disabled={busy || sent}>
      {busy ? copy.noPasswordSending : copy.noPasswordSend}
    </Button></div>
    </SettingsRowPanel>
  </>;
}

/**
 * The address a member asked to switch to, until the link sent there is opened. That usually happens in
 * another tab, so the profile is read again when this one becomes visible.
 */
export function PendingEmailNotice() {
  const { lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const pendingEmail = useAuthStore((state) => state.user?.pendingEmail || '');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (!pendingEmail) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      accountService.getProfile().then(({ user }) => useAuthStore.setState((state) => (state.user?.id === user.id
        ? { user: { ...state.user, email: user.email, emailVerified: user.emailVerified, pendingEmail: user.pendingEmail } } : state)))
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [pendingEmail]);

  if (!pendingEmail) return null;
  const run = async (key, action) => {
    setBusy(key); setMessage(null);
    try { await action(); } catch (cause) {
      setMessage({ type: 'error', text: cause?.status === 503 ? getUserErrorMessage(cause) : problem(cause, copy) });
    } finally { setBusy(''); }
  };
  const resend = () => run('resend', async () => {
    await accountService.resendEmailChange();
    setMessage({ type: 'success', text: copy.pendingEmailResent });
  });
  const cancel = () => run('cancel', async () => {
    await accountService.cancelEmailChange();
    useAuthStore.setState((state) => (state.user ? { user: { ...state.user, pendingEmail: null } } : state));
  });
  return <div className="settings-info-note settings-row-panel" role="group" aria-label={copy.pendingEmail(pendingEmail)}>
    <strong className="security-step" style={{ overflowWrap: 'anywhere' }} role="status">{copy.pendingEmail(pendingEmail)}</strong>
    <p className="security-text">{copy.pendingEmailHint}</p>
    {message && <div className={`account-feedback-msg ${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</div>}
    <div className="security-actions">
      <Button size="sm" onClick={resend} loading={busy === 'resend'} disabled={Boolean(busy)}>{copy.pendingEmailResend}</Button>
      <Button size="sm" onClick={cancel} loading={busy === 'cancel'} disabled={Boolean(busy)}>{copy.pendingEmailCancel}</Button>
    </div>
  </div>;
}

/**
 * Settings > Data & backup > Danger zone > Delete account. Same shell as ResetDataDialog. Once the server has
 * deleted the account the dialog says so and stays until dismissed; `onDeleted` then leaves the app.
 */
export function DeleteAccountDialog({ onClose, onCreatePassword, onDeleted, onDownloadBackup }) {
  const { lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const hasPassword = useAuthStore((state) => state.user?.hasPassword !== false);
  const twoFactorEnabled = useAuthStore((state) => state.user?.twoFactorEnabled === true);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [backup, setBackup] = useState(''); // 'busy' | 'done'
  const [busy, setBusy] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [error, setError] = useState('');

  const downloadBackup = async () => {
    setBackup('busy'); setError('');
    const problemText = await onDownloadBackup();
    setBackup(problemText ? '' : 'done');
    if (problemText) setError(problemText);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (typed.trim() !== 'DELETE' || busy) return;
    setBusy(true); setError('');
    try {
      await accountService.deleteAccount({ currentPassword: password, confirm: 'DELETE', ...(twoFactorEnabled ? { code: code.trim() } : {}) });
      setIsDone(true);
    } catch (cause) { setError(problem(cause, copy)); }
    setBusy(false);
  };
  const ready = typed.trim() === 'DELETE' && Boolean(password) && (!twoFactorEnabled || Boolean(code.trim()));

  return (
    <Dialog isOpen onClose={isDone ? onDeleted : onClose} busy={busy} closeOnBackdrop={false} portal={false}
      overlayClassName="account-reset-dialog-overlay" className="account-reset-dialog"
      label={isDone ? copy.deleteDone : copy.deleteTitle} autoFocus="container" panelProps={{ role: 'alertdialog', tabIndex: -1 }}>
      {isDone
        ? <h3 className="account-reset-title" style={{ color: 'var(--color-text)' }}><CheckOutlineIcon size={18} />{copy.deleteDone}</h3>
        : <h3 className="account-reset-title"><AlertTriangleOutlineIcon size={18} />{copy.deleteTitle}</h3>}
      {isDone && <>
        <p className="account-reset-dialog__p--box" role="status">{copy.deleteDoneBody}</p>
        <div className="account-reset-actions"><Button variant="primary" size="lg" onClick={onDeleted}>{copy.deleteDoneAction}</Button></div>
      </>}
      {!isDone && !hasPassword && <>
        <p className="account-reset-dialog__p--box">{copy.deleteNoPassword}</p>
        <div className="account-reset-actions">
          <Button size="lg" onClick={onClose}>{copy.cancel}</Button>
          <Button variant="primary" size="lg" onClick={onCreatePassword}>{copy.deleteCreatePassword}</Button>
        </div>
      </>}
      {!isDone && hasPassword && <form onSubmit={submit} style={{ display: 'contents' }}>
        <p className="account-reset-dialog__p--box">{copy.deleteIntro}</p>
        <ul className="account-reset-list">{copy.deleteItems.map((item) => <li key={item}>{item}</li>)}</ul>
        <p className="account-danger-note">{copy.deleteNote}</p>
        <Button onClick={downloadBackup} loading={backup === 'busy'} disabled={busy}>
          {backup === 'busy' ? copy.deleteBackupBusy : backup === 'done' ? copy.deleteBackupDone : copy.deleteBackup}
        </Button>
        <div className="account-form-group">
          <label htmlFor="delete-password" className="account-label">{copy.password}</label>
          <input id="delete-password" className="account-input" type="password" autoComplete="current-password" value={password}
            onChange={(event) => setPassword(event.target.value)} required />
        </div>
        {twoFactorEnabled && <div className="account-form-group">
          <label htmlFor="delete-code" className="account-label">{copy.codeOrRecovery}</label>
          <input id="delete-code" className="account-input security-code" autoComplete="one-time-code" maxLength={20} value={code}
            onChange={(event) => setCode(event.target.value)} required />
        </div>}
        <div className="account-reset-confirm-box">
          <label htmlFor="delete-keyword">{copy.deleteType}</label>
          <input id="delete-keyword" className="account-reset-input" value={typed} onChange={(event) => setTyped(event.target.value)}
            placeholder="DELETE" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </div>
        {error && <div className="account-feedback-msg error" role="alert">{error}</div>}
        <div className="account-reset-actions">
          <Button size="lg" onClick={onClose} disabled={busy}>{copy.cancel}</Button>
          <Button type="submit" variant="danger" size="lg" loading={busy} disabled={!ready}>{busy ? copy.deleting : copy.deleteConfirm}</Button>
        </div>
      </form>}
    </Dialog>
  );
}
