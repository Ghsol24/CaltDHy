import { getUserErrorMessage } from '../utils/userErrors.js';
import { create } from 'zustand';

/** An imperative confirmation that keeps async work inside the dialog. */
export const useConfirmStore = create((set, get) => ({
  isOpen: false,
  isConfirming: false,
  error: null,
  title: '',
  message: '',
  confirmText: '',
  cancelText: '',
  confirmVariant: 'danger',
  // Ref tới nút nhận lại focus khi đóng, dùng khi nút đã mở hộp thoại không còn
  // trong DOM (mục của menu ⋮ đã đóng) — xem useFocusTrap.
  returnFocusRef: null,
  _resolver: null,
  _onConfirm: null,
  _onCancel: null,

  /**
   * Mở hộp thoại xác nhận. Resolve `true` khi người dùng xác nhận (và `onConfirm` xong), `false` khi huỷ.
   * @param {{ title?: string, message?: string, confirmText?: string, cancelText?: string,
   *   confirmVariant?: string, returnFocusRef?: { current: HTMLElement | null } | null,
   *   onConfirm?: () => unknown, onCancel?: () => void }} [options]
   * @returns {Promise<boolean>}
   */
  confirm: ({
    title = '',
    message = '',
    confirmText = '',
    cancelText = '',
    confirmVariant = 'danger',
    returnFocusRef = null,
    onConfirm,
    onCancel,
  } = {}) => {
    // Do not replace an unresolved confirmation or orphan its caller.
    if (get().isOpen) return Promise.resolve(false);
    return new Promise((resolve) => {
      set({
        isOpen: true,
        isConfirming: false,
        error: null,
        title,
        message,
        confirmText,
        cancelText,
        confirmVariant,
        returnFocusRef,
        _resolver: resolve,
        _onConfirm: onConfirm || null,
        _onCancel: onCancel || null,
      });
    });
  },

  handleConfirm: async () => {
    const request = get();
    if (!request.isOpen || request.isConfirming) return false;
    set({ isConfirming: true, error: null });
    try {
      if (request._onConfirm) await request._onConfirm();
      if (get()._resolver !== request._resolver) return false;
      set({ isOpen: false, isConfirming: false, error: null, _resolver: null, _onConfirm: null, _onCancel: null });
      request._resolver?.(true);
      return true;
    } catch (error) {
      if (get()._resolver === request._resolver) {
        set({ isConfirming: false, error: getUserErrorMessage(error, 'error.generic') });
      }
      return false;
    }
  },

  handleCancel: () => {
    const request = get();
    if (!request.isOpen || request.isConfirming) return;
    set({ isOpen: false, isConfirming: false, error: null, _resolver: null, _onConfirm: null, _onCancel: null });
    try { request._onCancel?.(); } finally { request._resolver?.(false); }
  },

  closeConfirm: () => get().handleCancel(),
}));
