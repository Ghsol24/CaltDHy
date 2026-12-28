import { getUserErrorMessage } from '../utils/userErrors.js';
import { create } from 'zustand';

const BASE_MS = 4000;
const BASE_CHARS = 40;
const MS_PER_CHAR = 50;
const MAX_MS = 10000;
/** Có nút bấm hoặc là cột mốc: cần thêm thời gian để kịp phản ứng. */
const MIN_ACTION_MS = 8000;
/** Rời chuột ra thì toast còn ở lại ít nhất chừng này, không biến mất ngay dưới mắt. */
const MIN_RESUME_MS = 1500;
/** Lỗi tải dữ liệu: người dùng không mất gì, nên vẫn tự tắt. */
export const LOAD_ERROR_MS = 8000;

/** @type {Map<string, { timer?: ReturnType<typeof setTimeout>, left: number, endsAt: number }>} */
const clocks = new Map();
let paused = false;

function stopClock(id) {
  clearTimeout(clocks.get(id)?.timer);
  clocks.delete(id);
}

function startClock(id, ms) {
  stopClock(id);
  clocks.set(id, {
    left: ms,
    endsAt: performance.now() + ms,
    timer: paused ? undefined : setTimeout(() => useToastStore.getState().removeToast(id), ms),
  });
}

function defaultDuration({ type, title, message, action }) {
  if (type === 'error') return 0;
  const extra = Math.max(0, title.length + message.length - BASE_CHARS) * MS_PER_CHAR;
  const reading = Math.min(BASE_MS + extra, MAX_MS);
  return action || type === 'milestone' ? Math.max(reading, MIN_ACTION_MS) : reading;
}

/**
 * @typedef {Object} ToastInput
 * @property {'success'|'error'|'warning'|'info'|'milestone'} [type='success']
 * @property {string} [message] - Toast lỗi không có message thì bị bỏ qua
 * @property {string} [title]
 * @property {string} [badge]
 * @property {{ label: string, onClick: () => void }} [action] - Nút hành động
 * @property {string} [dedupeKey] - Replace an existing toast with the same key
 * @property {number} [duration] - Thời gian tự ẩn (ms), 0 = không tự ẩn. Bỏ trống: tính theo độ dài chữ,
 *   riêng lỗi ở lại tới khi người dùng đóng
 */

/**
 * Toast Notification Store cho CaltDHy v2.
 * Quản lý danh sách toast notifications hiển thị trên màn hình.
 */
export const useToastStore = create((set, get) => ({
  toasts: [],

  /**
   * Thêm một thông báo toast mới
   * @param {ToastInput|string} toast - Cấu hình toast hoặc chuỗi message
   * @returns {string|null} id của toast; null khi toast lỗi không có message
   */
  addToast: (toast) => {
    const input = typeof toast === 'string' ? { message: toast } : toast;
    if (input?.type === 'error' && !input.message) return null;
    const dedupeKey = input?.dedupeKey || null;
    const existing = dedupeKey
      ? get().toasts.find((item) => item.dedupeKey === dedupeKey)
      : null;
    const id = existing?.id || `toast-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const toastObj = {
      id,
      title: input.title || '',
      badge: input.badge || '',
      message: input.type === 'error' ? getUserErrorMessage(input.message) : input.message || '',
      type: input.type || 'success',
      action: input.action || null,
      dedupeKey,
      // Lỗi ở lại trên màn: làm lại mà vẫn lỗi thì phải hiện lại, nếu không trông như bấm không ăn.
      revision: (existing?.revision || 0) + (input.type === 'error' ? 1 : 0),
    };
    toastObj.duration = input.duration ?? defaultDuration(toastObj);

    // Trùng hệt cái đang hiện: bỏ cái cũ, thêm lại với id mới để hiệu ứng và trình đọc màn hình báo lại.
    if (!dedupeKey && !toastObj.action) {
      const twin = get().toasts.find((item) => !item.dedupeKey && !item.action
        && item.type === toastObj.type && item.title === toastObj.title && item.message === toastObj.message);
      if (twin) get().removeToast(twin.id);
    }

    set((state) => ({
      toasts: existing
        ? state.toasts.map((item) => (item.id === id ? toastObj : item))
        : [...state.toasts, toastObj],
    }));

    if (toastObj.duration > 0) startClock(id, toastObj.duration);
    else stopClock(id);

    return id;
  },

  /**
   * Xóa một thông báo toast theo ID
   * @param {string} id
   */
  removeToast: (id) => {
    stopClock(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
    // Toast bị gỡ ngay dưới con trỏ không phát sự kiện rời chuột: không chạy tiếp thì các toast còn lại kẹt mãi.
    get().resumeToasts();
  },

  /**
   * Gỡ toast theo dedupeKey: thao tác vừa làm lại được mà không có thông báo thành công để thay báo lỗi cũ
   * @param {string} dedupeKey
   */
  dismissToast: (dedupeKey) => {
    const toast = get().toasts.find((item) => item.dedupeKey === dedupeKey);
    if (toast) get().removeToast(toast.id);
  },

  /**
   * Dừng đồng hồ của mọi toast, nhớ thời gian còn lại
   */
  pauseToasts: () => {
    if (paused || get().toasts.length === 0) return;
    paused = true;
    for (const clock of clocks.values()) {
      clearTimeout(clock.timer);
      clock.left = clock.endsAt - performance.now();
    }
  },

  resumeToasts: () => {
    if (!paused) return;
    paused = false;
    for (const [id, clock] of [...clocks]) startClock(id, Math.max(clock.left, MIN_RESUME_MS));
  },

  /**
   * Xóa toàn bộ toast đang hiển thị
   */
  clearToasts: () => set({ toasts: [] }),
}));

// Hết toast bằng đường nào (đóng, clearToasts, đăng xuất đưa kho về ban đầu) cũng không để lại đồng hồ cũ.
useToastStore.subscribe(({ toasts }) => {
  if (toasts.length > 0) return;
  for (const id of [...clocks.keys()]) stopClock(id);
  paused = false;
});
