import { getUserErrorMessage } from '../utils/userErrors.js';
import { create } from 'zustand';
import { authService } from '../services/authService';
import { apiFetch, clearApiSession } from '../services/api';
import { invalidateSession, sessionEpoch, assertSession, sessionChangedError } from '../services/sessionRuntime';
import { consumeOAuthSignIn } from '../services/oauthReturn.js';
import { normalizeCashFlowPreferences, isCashFlowView } from '../utils/cashFlowPreferences';
import { normalizePinnedGroups } from '../components/layout/sidebarGroups';
import { resetSessionStores } from './sessionStores';
import { useSpendingStore } from './useSpendingStore';
import { useToastStore } from './useToastStore';
import { useConfirmStore } from './useConfirmStore';

const EVENT_KEY = 'caltdhy_session_event';
const LOGOUT_KEY = 'caltdhy_logout_pending';
/** @type {Promise<unknown>} Hàng đợi lưu tuỳ chọn; mỗi lần lưu nối vào sau lần trước. */
let preferencesQueue = Promise.resolve();
const storage = {
  get: key => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch {} },
  remove: key => { try { localStorage.removeItem(key); } catch {} }
};
function hydrateUserPreferences(user) {
  useSpendingStore.getState().hydrateAnalyticsExcludeRecurring(
    user?.preferences?.analyticsExcludeRecurring
  );
}
function clearPrivateState() {
  invalidateSession(); clearApiSession();
  preferencesQueue = Promise.resolve();
  try {
    for (const key of Object.keys(localStorage)) {
      // Device-level display choices (theme, language, currency, sidebar
      // width, phone number pad) hold no account data, so they survive page
      // loads and sign-out.
      if (key.startsWith('caltdhy_') && !['caltdhy_theme', 'caltdhy_lang', 'caltdhy_curr',
        'caltdhy_sidebar_width', 'caltdhy_money_keypad', 'caltdhy_oauth_providers', EVENT_KEY, LOGOUT_KEY].includes(key)) {
        localStorage.removeItem(key);
      }
    }
  } catch {}
  useConfirmStore.getState().closeConfirm();
  // Giao dịch, ví, hũ: các store đã tải tự đăng ký (sessionStores.js).
  resetSessionStores();
  for (const store of [useSpendingStore, useToastStore, useConfirmStore]) {
    store.setState(store.getInitialState(), true);
  }
}
const broadcast = () => storage.set(EVENT_KEY, crypto.randomUUID());
let initialization;
export const useAuthStore = create((set, get) => ({
  // status: checking | authenticated | anonymous | unavailable. `unavailable` = chưa hỏi được máy chủ là phiên
  // còn hạn hay không (mất mạng, hết giờ, 5xx, 429); chỉ câu trả lời 401 mới có nghĩa là chưa đăng nhập.
  user: null, isAuthenticated: false, isLoading: false, status: 'checking', error: null,
  initialize: async () => {
    const epoch = sessionEpoch();
    if (initialization?.epoch === epoch) return initialization.promise;
    const current = { epoch };
    current.promise = (async () => {
      try {
        // Returning from a Google/Facebook sign-in this tab started is a deliberate login,
        // so it lifts the logout barrier exactly like a successful password login does.
        const signedInElsewhere = consumeOAuthSignIn();
        if (signedInElsewhere) storage.remove(LOGOUT_KEY);
        if (storage.get(LOGOUT_KEY)) {
          await apiFetch('/api/auth/logout', { method: 'POST' });
          assertSession(epoch);
          set({ status: 'anonymous', user: null, isAuthenticated: false });
          return;
        }
        const data = await apiFetch('/api/auth/session');
        assertSession(epoch);
        hydrateUserPreferences(data.user);
        set({ user: data.user, isAuthenticated: true, status: 'authenticated', error: null });
        if (signedInElsewhere) broadcast();
      } catch (error) {
        if (sessionEpoch() !== epoch) return;
        const refused = error.status === 401;
        if (refused) hydrateUserPreferences(null);
        // Đã bấm đăng xuất mà chưa báo được máy chủ thì ở máy này vẫn là đã đăng xuất.
        const signedOut = refused || Boolean(storage.get(LOGOUT_KEY));
        set({ user: null, isAuthenticated: false, status: signedOut ? 'anonymous' : 'unavailable',
          error: refused ? null : getUserErrorMessage(error, 'error.generic') });
      } finally { if (initialization === current) initialization = null; }
    })();
    initialization = current;
    return current.promise;
  },
  /**
   * @param {string} email
   * @param {string} password
   * @param {{ signal?: AbortSignal, totpCode?: string }} [options]
   */
  login: (email, password, { signal, totpCode } = {}) => get().signIn(
    () => authService.login(totpCode ? { email, password, totpCode } : { email, password }, { signal }), signal),
  // Second half of a Google/Facebook sign-in that needed confirmation: the CaltDHy password
  // (linking to an existing account) and/or a two-factor code.
  completeOAuth: (credentials) => get().signIn(
    () => apiFetch('/api/auth/oauth/complete', { method: 'POST', body: JSON.stringify(credentials) })),
  signIn: async (request, signal) => {
    clearPrivateState();
    const epoch = sessionEpoch();
    set({ user: null, isAuthenticated: false, status: 'checking', isLoading: true, error: null });
    try {
      const data = await request();
      assertSession(epoch);
      if (signal?.aborted) throw new DOMException('Login cancelled', 'AbortError');
      storage.remove(LOGOUT_KEY);
      hydrateUserPreferences(data.user);
      set({ user: data.user, isAuthenticated: true, status: 'authenticated', isLoading: false });
      broadcast();
      return { success: true, user: data.user };
    } catch (error) {
      if (epoch === sessionEpoch()) set({ status: 'anonymous', isLoading: false, error: getUserErrorMessage(error, 'error.generic') });
      throw error;
    }
  },
  register: async (name, email, password, inviteToken, locale) => {
    clearPrivateState();
    const epoch = sessionEpoch();
    set({ user: null, isAuthenticated: false, status: 'checking', isLoading: true });
    try {
      const data = await authService.register({ name, email, password, inviteToken, locale });
      assertSession(epoch);
      storage.remove(LOGOUT_KEY);
      hydrateUserPreferences(data.user);
      set({ user: data.user, isAuthenticated: true, status: 'authenticated', isLoading: false });
      broadcast();
      return { success: true, user: data.user };
    } catch (error) {
      if (epoch === sessionEpoch()) set({ status: 'anonymous', isLoading: false, error: getUserErrorMessage(error, 'error.generic') });
      throw error;
    }
  },
  logout: async () => {
    storage.set(LOGOUT_KEY, '1');
    clearPrivateState();
    initialization = null;
    const epoch = sessionEpoch();
    set({ user: null, isAuthenticated: false, status: 'anonymous', isLoading: false, error: null });
    broadcast();
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); }
    catch {
      if (sessionEpoch() === epoch) {
        set({ error: getUserErrorMessage(null, 'error.logoutPending') });
      }
    }
    // Keep the local logout barrier until a deliberate, successful login.
  },
  expire: () => {
    clearPrivateState();
    initialization = null;
    set({ user: null, isAuthenticated: false, status: 'anonymous', isLoading: false });
  },
  updateProfile: async profileData => {
    const epoch = sessionEpoch();
    set({ isLoading: true });
    try {
      const data = await authService.updateProfile(profileData);
      assertSession(epoch);
      set({ user: data.user, isLoading: false });
      broadcast();
      return { success: true, user: data.user };
    } catch (error) {
      if (epoch === sessionEpoch()) set({ isLoading: false });
      throw error;
    }
  },
  updatePreferences: preferencesUpdate => {
    const epoch = sessionEpoch();
    const userId = get().user?.id;
    const update = structuredClone(preferencesUpdate);
    const operation = preferencesQueue.catch(() => {}).then(async () => {
      assertSession(epoch);
      if (!userId || get().user?.id !== userId) throw sessionChangedError();
      const data = await authService.updatePreferences(update);
      assertSession(epoch);
      if (get().user?.id !== userId) throw sessionChangedError();
      const received = data.preferences;
      const cashFlow = received?.cashFlow;
      const pinned = received?.sidebarPinnedGroups;
      if (typeof received?.analyticsExcludeRecurring !== 'boolean' ||
          (pinned !== undefined && (!Array.isArray(pinned) || new Set(pinned).size !== pinned.length ||
            normalizePinnedGroups(pinned).length !== pinned.length)) ||
          (cashFlow !== undefined && (!cashFlow || Array.isArray(cashFlow) ||
            Object.keys(cashFlow).length !== 2 ||
            !Object.prototype.hasOwnProperty.call(cashFlow, 'lastUsed') ||
            !Object.prototype.hasOwnProperty.call(cashFlow, 'pinnedDefault') ||
            (cashFlow.lastUsed !== null && !isCashFlowView(cashFlow.lastUsed)) ||
            (cashFlow.pinnedDefault !== null && !isCashFlowView(cashFlow.pinnedDefault))))) {
        throw new Error('Invalid preferences response.');
      }
      const preferences = { ...(get().user?.preferences || {}), ...received,
        ...(pinned !== undefined ? { sidebarPinnedGroups: normalizePinnedGroups(pinned) } : {}),
        ...(cashFlow !== undefined ? { cashFlow: normalizeCashFlowPreferences(cashFlow) } : {}) };
      set((state) => state.user?.id === userId ? { user: { ...state.user, preferences } } : state);
      hydrateUserPreferences({ preferences });
      return { success: true, preferences };
    });
    preferencesQueue = operation;
    return operation;
  }
}));
clearPrivateState();
window.addEventListener('storage', event => {
  if (![EVENT_KEY, LOGOUT_KEY].includes(event.key)) return;
  useAuthStore.getState().expire();
  if (!storage.get(LOGOUT_KEY)) {
    useAuthStore.setState({ status: 'checking' });
    void useAuthStore.getState().initialize();
  }
});
