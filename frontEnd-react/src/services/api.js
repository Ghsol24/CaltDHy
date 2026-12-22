import { sessionEpoch, assertSession, trackRequest } from './sessionRuntime.js';
import { normalizeLocale, translate } from '../i18n/translations.js';
import { getUserErrorMessage, loadApiErrorMessages } from '../utils/userErrors.js';

/**
 * Lỗi apiFetch ném ra: `code` là mã lỗi của server hoặc mã nội bộ (NETWORK_ERROR, WRITE_UNCONFIRMED,
 * INVALID_RESPONSE), `status` là mã HTTP khi server trả lỗi.
 * @typedef {Error & { code?: string, status?: number }} ApiError
 */

function message(key) {
  let locale = 'vi';
  try { locale = normalizeLocale(localStorage.getItem('caltdhy_lang')); } catch { /* use Vietnamese */ }
  return translate(locale, key);
}
let csrfToken = null;
let csrfEpoch = -1;
let csrfRequest = null;
const pendingWrites = new Map();
/**
 * Thời gian chờ một yêu cầu, tính tới khi đọc xong thân phản hồi. Render gói free ngủ khi vắng khách và
 * mất gần một phút để dậy, nên những lời gọi có thể là lời gọi đầu tiên sau lúc ngủ được chờ lâu hơn.
 */
function timeLimit(endpoint, method) {
  if (/^\/api\/spending\/(import|restore-backup|export)(?:\?|$)/.test(endpoint)) return 120_000;
  if (/^\/api\/auth\/(session|csrf|login|register|registration|oauth)(?:[/?]|$)/.test(endpoint)) return 75_000;
  return ['GET', 'HEAD'].includes(method) ? 20_000 : 30_000;
}
/** Danh mục câu báo lỗi tải theo nhu cầu; mạng treo ngay lúc này thì dùng câu chung chứ không chờ mãi. */
async function loadCatalogBriefly() {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(resolve, 5000); });
  await Promise.race([loadApiErrorMessages(), limit]);
  clearTimeout(timer);
}
// Tăng khi một lệnh ghi tiền bắt đầu và khi nó kết thúc, kể cả lỗi (server có thể đã lưu).
let financeWrites = 0;
/**
 * Đọc dữ liệu tiền; nếu có lệnh ghi xen vào giữa thì đọc lại. Server không bắt lệnh đọc chờ lệnh ghi, nên
 * câu trả lời có thể là sổ trước khi ghi: đưa vào store sẽ làm khoản vừa lưu biến mất khỏi màn hình.
 * Mỗi lần đọc lại ứng với ít nhất một lần ghi, nên vòng lặp luôn dừng.
 * @template T
 * @param {() => Promise<T>} read
 * @returns {Promise<T>}
 */
export async function readFresh(read) {
  for (;;) {
    const before = financeWrites;
    const result = await read();
    if (before === financeWrites) return result;
  }
}
export function clearApiSession() {
  csrfToken = null; csrfEpoch = -1; csrfRequest = null; pendingWrites.clear();
}
function ensureCsrf(epoch, refresh = false, signal) {
  assertSession(epoch);
  if (!refresh && csrfToken && csrfEpoch === epoch) return Promise.resolve();
  if (csrfRequest?.epoch === epoch) return csrfRequest.promise;
  const current = { epoch };
  current.promise = request('/api/auth/csrf', { signal }, epoch).finally(() => {
    if (csrfRequest === current) csrfRequest = null;
  });
  csrfRequest = current;
  return current.promise;
}
async function request(endpoint, options, epoch) {
  const controller = new AbortController();
  const release = trackRequest(controller);
  const abort = () => controller.abort();
  const method = (options.method || 'GET').toUpperCase();
  const read = ['GET', 'HEAD'].includes(method);
  // Không có câu trả lời: đọc thì chỉ là mất kết nối, ghi thì server có thể đã lưu nên chưa kết luận được.
  const unanswered = (cause) => {
    /** @type {ApiError} */
    const error = new Error(message(read ? 'error.network' : 'error.writeUnconfirmed'), { cause });
    error.code = read ? 'NETWORK_ERROR' : 'WRITE_UNCONFIRMED';
    return error;
  };
  // Đã bị người gọi hay việc đổi phiên hủy trước thì không tính là hết giờ.
  let timedOut = false;
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true; controller.abort();
  }, timeLimit(endpoint, method));
  const assertActive = () => {
    assertSession(epoch);
    if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
  };
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  try {
    const fetchOptions = {
      ...options,
      credentials: 'include',
      signal: controller.signal
    };
    if (!read) {
      fetchOptions.cache = 'no-store';
    }
    let response;
    try {
      response = await fetch(endpoint, fetchOptions);
    } catch (cause) {
      if (cause?.name === 'AbortError') throw cause;
      throw unanswered(cause);
    }
    const data = await response.json().catch((cause) => {
      if (cause?.name === 'AbortError') throw cause;
      return null;
    });
    clearTimeout(timer);
    assertActive();
    if (!response.ok) {
      await loadCatalogBriefly();
      assertActive();
      /** @type {ApiError} */
      const error = new Error(getUserErrorMessage({
        message: data?.message, status: response.status, code: data?.code,
        context: /^\/api\/auth\/(login|oauth\/complete)(?:\?|$)/.test(endpoint) ? 'login' : undefined,
      }, 'error.requestFailed'));
      error.status = response.status; error.code = data?.code;
      if (response.status === 401 && !/^\/api\/auth\/(login|session|oauth\/complete)(?:\?|$)/.test(endpoint)) {
        window.dispatchEvent(new CustomEvent('caltdhy:auth-expired'));
      }
      throw error;
    }
    const sessionResponse = /^\/api\/auth\/(login|register|session|profile|oauth\/complete)(?:\?|$)/.test(endpoint);
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.success !== true ||
      (sessionResponse && (!data.user || !/^[a-f\d]{24}$/i.test(data.user.id || '')))) {
      /** @type {ApiError} */
      const error = new Error(message(read ? 'error.invalidResponse' : 'error.writeUnconfirmed'));
      error.code = read ? 'INVALID_RESPONSE' : 'WRITE_UNCONFIRMED';
      throw error;
    }
    if (data.csrfToken) { csrfToken = data.csrfToken; csrfEpoch = epoch; }
    return data;
  } catch (error) {
    assertSession(epoch);
    if (timedOut && error?.name === 'AbortError') throw unanswered(error);
    throw error;
  } finally {
    clearTimeout(timer); release(); options.signal?.removeEventListener('abort', abort);
  }
}
export async function apiFetch(endpoint, options = {}) {
  if (!endpoint.startsWith('/api/')) throw new Error(message('error.sameAppApi'));
  const epoch = sessionEpoch();
  const method = (options.method || 'GET').toUpperCase();
  const write = !['GET', 'HEAD'].includes(method);
  const finance = /^\/api\/(wallets|jars|spending|debts)(?:\/|\?|$)/.test(endpoint);
  const intent = epoch + ':' + method + ':' + endpoint + ':' + (options.body || '');
  let entry = pendingWrites.get(intent);
  if (write && finance && entry?.promise) return entry.promise;
  if (!entry) entry = { key: crypto.randomUUID() };
  if (write && finance) pendingWrites.set(intent, entry);
  const execute = async () => {
    if (write && finance) financeWrites += 1;
    try {
      if (write && (!csrfToken || csrfEpoch !== epoch)) {
        await ensureCsrf(epoch, false, options.signal);
      }
      assertSession(epoch);
      let locale = 'vi';
      try { locale = localStorage.getItem('caltdhy_lang') || 'vi'; } catch { /* use default */ }
      const headers = { 'Content-Type': 'application/json', 'Accept-Language': locale, ...options.headers };
      if (write) headers['X-CSRF-Token'] = csrfToken;
      if (write && finance) headers['Idempotency-Key'] = entry.key;
      let result;
      try { result = await request(endpoint, { ...options, method, headers }, epoch); }
      catch (error) {
        if (error.code !== 'CSRF_INVALID') throw error;
        await ensureCsrf(epoch, true, options.signal);
        headers['X-CSRF-Token'] = csrfToken;
        result = await request(endpoint, { ...options, method, headers }, epoch);
      }
      pendingWrites.delete(intent);
      return result;
    } catch (error) {
      // Retain the same key after ambiguous network/server failure.
      if (error.status && error.status < 500) pendingWrites.delete(intent);
      throw error;
    } finally {
      entry.promise = null;
      if (write && finance) financeWrites += 1;
    }
  };
  entry.promise = execute();
  return entry.promise;
}
export const api = {
  get: (endpoint, options = {}) => apiFetch(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'POST', body: JSON.stringify(body) }),
  put: (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'PUT', body: JSON.stringify(body) }),
  patch: (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'PATCH', body: JSON.stringify(body) }),
  delete: (endpoint, options = {}) => apiFetch(endpoint, { ...options, method: 'DELETE' })
};
