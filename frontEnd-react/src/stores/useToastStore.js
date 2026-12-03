import { getUserErrorMessage } from '../utils/userErrors.js';
import { create } from 'zustand';

const toastTimers = new Map();

function clearToastTimer(id) {
  const timer = toastTimers.get(id);
  if (timer) clearTimeout(timer);
  toastTimers.delete(id);
}

/**
 * @typedef {Object} ToastInput
 * @property {'success'|'error'|'warning'|'info'} [type='success']
 * @property {string} [message] - Toast lỗi không có message thì bị bỏ qua
 * @property {string} [title]
 * @property {string} [badge]
 * @property {{ label: string, onClick: () => void }} [action] - Nút hành động
 * @property {string} [dedupeKey] - Replace an existing toast with the same key
 * @property {number} [duration=4000] - Thời gian tự ẩn (ms)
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
    const toastObj =
      typeof toast === 'string'
        ? { id, message: toast, type: 'success', duration: 4000 }
        : {
            id,
            title: toast.title || '',
            badge: toast.badge || '',
            message: toast.type === 'error' ? getUserErrorMessage(toast.message) : toast.message || '',
            type: toast.type || 'success',
            action: toast.action || null,
            duration: toast.duration ?? 4000,
            dedupeKey,
          };

    set((state) => ({
      toasts: existing
        ? state.toasts.map((item) => (item.id === id ? toastObj : item))
        : [...state.toasts, toastObj],
    }));

    clearToastTimer(id);
    if (toastObj.duration > 0) {
      const timer = setTimeout(() => {
        get().removeToast(id);
      }, toastObj.duration);
      toastTimers.set(id, timer);
    }

    return id;
  },

  /**
   * Xóa một thông báo toast theo ID
   * @param {string} id
   */
  removeToast: (id) => {
    clearToastTimer(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  /**
   * Xóa toàn bộ toast đang hiển thị
   */
  clearToasts: () => {
    for (const id of toastTimers.keys()) clearToastTimer(id);
    set({ toasts: [] });
  },
}));
