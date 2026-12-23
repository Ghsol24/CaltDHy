import { normalizeLocale, translate } from '../i18n/translations.js';

let epoch = 0;
const controllers = new Set();
export const sessionEpoch = () => epoch;
export function sessionChangedError() {
  let locale = 'vi';
  try { locale = normalizeLocale(localStorage.getItem('caltdhy_lang')); } catch { /* use Vietnamese */ }
  /** @type {Error & { code?: string }} */
  const error = new Error(translate(locale, 'error.sessionChanged'));
  error.code = 'SESSION_CHANGED';
  return error;
}
export function assertSession(value) { if (value !== epoch) throw sessionChangedError(); }
export function invalidateSession() {
  epoch += 1;
  for (const controller of controllers) controller.abort();
  controllers.clear();
  return epoch;
}
export function trackRequest(controller) {
  controllers.add(controller);
  return () => controllers.delete(controller);
}
/**
 * Địa chỉ để quay lại sau khi đăng nhập. Chỉ nhận đường dẫn trong app (/spending/kế-hoạch/mục), nên một liên
 * kết lạ không thể mượn trang đăng nhập để đưa người dùng đi nơi khác. Sai dạng thì trả về chuỗi rỗng.
 */
export function safeReturnPath(pathname, search = '') {
  if (typeof pathname !== 'string' || !/^\/spending\/[a-z-]+(?:\/[a-z-]+)?$/.test(pathname)) return '';
  return pathname + (/^\?[^#]*$/.test(search) ? search : '');
}
const RETURN_KEY = 'caltdhy_return_to';
/** Giữ địa chỉ qua lượt sang Google/Facebook rồi về. Chỉ giữ đường dẫn, không giữ bộ lọc; rỗng thì xóa. */
export function holdReturnPath(path) {
  try {
    const clean = safeReturnPath(String(path || '').split('?')[0]);
    if (clean) sessionStorage.setItem(RETURN_KEY, clean); else sessionStorage.removeItem(RETURN_KEY);
  } catch { /* không có sessionStorage thì về Trang chủ */ }
}
export function heldReturnPath() {
  try { return safeReturnPath(sessionStorage.getItem(RETURN_KEY)); } catch { return ''; }
}
export const scopedSet = (value, set) => (...args) => { if (value === epoch) set(...args); };
export const scopedGet = (value, get) => () => { assertSession(value); return get(); };
