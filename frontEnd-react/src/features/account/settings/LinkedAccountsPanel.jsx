import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../../../stores/useAuthStore';
import {
  getCachedOAuthProviders,
  KNOWN_OAUTH_PROVIDERS,
  loadOAuthProviders,
  oauthService,
  takeLinkReturn,
} from '../../../services/oauthFlow';
import { BrandLogo } from '../../../components/auth/BrandLogo';
import { Button } from '../../../components/ui/Button';
import { useTranslation } from '../../../i18n/useTranslation';
import { getUserErrorMessage } from '../../../utils/userErrors';
import { getLinkedAccountsCopy, linkErrorText, PROVIDER_NAMES } from './linkedAccountsCopy';
import { SettingsRow, SettingsRowPanel } from './SettingsRow';
import './security-extras.css';

/**
 * Settings > Sign-in & security: the Google / Facebook rows of "Ways to sign in" (link or unlink).
 * Linking leaves for the provider and comes back to /spending/home?linked=…, which reopens this tab.
 * Accounts with a password confirm it for both actions; the last way to sign in cannot be removed.
 */
export function LinkedAccountsPanel() {
  const { lang } = useTranslation();
  const copy = getLinkedAccountsCopy(lang);
  const user = useAuthStore((state) => state.user);
  const hasPassword = user?.hasPassword !== false;
  const linked = Array.isArray(user?.linkedProviders) ? user.linkedProviders : [];
  const [enabled, setEnabled] = useState(() => getCachedOAuthProviders()); // null while loading
  const [action, setAction] = useState(null); // { provider, kind: 'link' | 'unlink' }
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Result of a link that just came back from the provider, shown once.
  const [notice, setNotice] = useState(() => {
    const result = takeLinkReturn();
    if (!result) return null;
    return result.ok ? { type: 'success', text: copy.done(result.provider) }
      : { type: 'error', text: linkErrorText(copy, result.code, result.provider) };
  });

  useEffect(() => {
    let active = true;
    loadOAuthProviders()
      .then((list) => {
        if (active) setEnabled(list);
      })
      .catch(() => {
        if (active) setEnabled((prev) => prev ?? []);
      });
    const restore = () => setBusy(false);
    window.addEventListener('pageshow', restore);
    return () => { active = false; window.removeEventListener('pageshow', restore); };
  }, []);

  // Show providers that can be linked here, plus any already linked (so they can always be removed).
  const rows = enabled === null ? [] : KNOWN_OAUTH_PROVIDERS.filter((provider) => enabled.includes(provider) || linked.includes(provider));
  const isLast = (provider) => !hasPassword && linked.length === 1 && linked[0] === provider;
  const open = (provider, kind) => { setAction({ provider, kind }); setPassword(''); setError(''); setNotice(null); };
  const close = () => { setAction(null); setPassword(''); setError(''); };

  const submit = async (event) => {
    event.preventDefault();
    if (!action || busy) return;
    if (hasPassword && !password) { setError(copy.needPassword); return; }
    setBusy(true); setError('');
    try {
      if (action.kind === 'link') {
        const data = await oauthService.link(action.provider, hasPassword ? password : '');
        const target = new URL(data.url);
        if (!/^(accounts\.google\.com|www\.facebook\.com)$/.test(target.hostname)) throw new Error('Unexpected address.');
        window.location.assign(target.toString());
        return; // the page is leaving; keep the button busy
      }
      const data = await oauthService.unlink(action.provider, hasPassword ? password : '');
      useAuthStore.setState((state) => (state.user ? { user: { ...state.user, linkedProviders: data.user.linkedProviders,
        hasPassword: data.user.hasPassword } } : state));
      setNotice({ type: 'success', text: copy.unlinked(action.provider) });
      close();
    } catch (cause) {
      setError([400, 404, 409].includes(cause?.status) ? getUserErrorMessage(cause) : copy.failed);
    }
    setBusy(false);
  };

  return (
    <>
      {enabled === null && <SettingsRowPanel><p className="security-text" role="status">{copy.loading}</p></SettingsRowPanel>}
      {rows.map((provider) => {
        const isLinked = linked.includes(provider);
        const last = isLinked && isLast(provider);
        const editing = action?.provider === provider;
        return (
          <React.Fragment key={provider}>
            <SettingsRow leading={<BrandLogo provider={provider} size={20} />} title={PROVIDER_NAMES[provider]}
              hint={last ? copy.lastMethod : undefined} value={isLinked ? copy.linked : copy.notLinked}
              onClick={last ? undefined : () => (editing ? close() : open(provider, isLinked ? 'unlink' : 'link'))}
              expanded={last ? undefined : editing} disabled={busy} />
            {editing && (
              <SettingsRowPanel as="form" onSubmit={submit} noValidate>
                <p className="security-text">{action.kind === 'link'
                  ? (hasPassword ? copy.linkHint : copy.linkHintNoPassword)(provider)
                  : (hasPassword ? copy.unlinkHint : copy.unlinkHintNoPassword)(provider)}</p>
                {hasPassword && (
                  <div className="account-form-group">
                    <label htmlFor={`link-password-${provider}`} className="account-label">{copy.password}</label>
                    <input id={`link-password-${provider}`} className="account-input" type="password" autoComplete="current-password"
                      value={password} onChange={(event) => setPassword(event.target.value)} autoFocus />
                  </div>
                )}
                {error && <div className="account-feedback-msg error" role="alert">{error}</div>}
                <div className="security-actions">
                  <Button type="submit" variant={action.kind === 'link' ? 'primary' : 'danger'} loading={busy}>
                    {busy && action.kind === 'link' ? copy.leaving(provider)
                      : action.kind === 'link' ? copy.confirmLink(provider) : copy.confirmUnlink(provider)}
                  </Button>
                  <Button onClick={close} disabled={busy}>{copy.cancel}</Button>
                </div>
              </SettingsRowPanel>
            )}
          </React.Fragment>
        );
      })}
      {notice && (
        <SettingsRowPanel>
          <div className={`account-feedback-msg ${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>{notice.text}</div>
        </SettingsRowPanel>
      )}
    </>
  );
}
