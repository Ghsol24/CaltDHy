import { useSyncExternalStore } from 'react';

/**
 * Ô tiền nào đang dùng bàn phím số. Cả ứng dụng chỉ có một ô giữ focus tại một thời điểm,
 * nên một biến chung là đủ (không cần provider): ô gọi useMoneyField ở bất kỳ tầng nào.
 */
let activeId = null;
const listeners = new Set();

const TEXT_INPUT_EXCLUDED = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden']);

/** Phần tử cần bàn phím của máy: ô chữ, textarea, contenteditable — trừ chính các ô tiền. */
export function needsSystemKeyboard(element) {
  if (!element || typeof element.closest !== 'function') return false;
  if (element.closest('[data-money-field]')) return false;
  if (element.isContentEditable) return true;
  if (element.tagName === 'TEXTAREA') return true;
  return element.tagName === 'INPUT' && !TEXT_INPUT_EXCLUDED.has(String(element.type || 'text').toLowerCase());
}

// Focus sang một ô chữ khác (Ghi chú, Tên…) thì bàn phím của máy lên, bàn phím số thu lại.
function onFocusIn(event) {
  if (needsSystemKeyboard(event.target)) setActiveMoneyField(null);
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function setActiveMoneyField(id) {
  if (activeId === id) return;
  const wasActive = activeId !== null;
  activeId = id;
  if (typeof document !== 'undefined') {
    if (activeId !== null && !wasActive) document.addEventListener('focusin', onFocusIn);
    if (activeId === null && wasActive) document.removeEventListener('focusin', onFocusIn);
  }
  notify();
}

/** Ô `id` thôi dùng bàn phím (đóng hộp thoại, bỏ ô) — không đụng tới ô khác đang mở. */
export function releaseMoneyField(id) {
  if (activeId === id) setActiveMoneyField(null);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getActive = () => activeId;

export function useActiveMoneyField() {
  return useSyncExternalStore(subscribe, getActive, () => null);
}
