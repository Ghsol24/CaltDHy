import { useSyncExternalStore } from 'react';
import { BREAKPOINTS, useMediaQuery } from '../../../hooks/useMediaQuery';

/**
 * Bàn phím số riêng chỉ dùng trên điện thoại cảm ứng (cùng mốc ≤599px với sheet của FormDialog).
 * Màn ngang của điện thoại rộng hơn 599px nên vẫn dùng bàn phím của máy.
 */
export const MONEY_KEYPAD_QUERY = `(max-width: ${BREAKPOINTS.phone}px) and (pointer: coarse)`;

const STORAGE_KEY = 'caltdhy_money_keypad';
const listeners = new Set();
let cached;

function read() {
  if (cached !== undefined) return cached;
  try {
    cached = localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    cached = true;
  }
  return cached;
}

function notify() {
  listeners.forEach((listener) => listener());
}

function onStorage(event) {
  if (event.key !== STORAGE_KEY) return;
  cached = undefined;
  notify();
}

function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Công tắc theo thiết bị (Cài đặt → Chung): tắt thì mọi ô tiền dùng lại bàn phím của máy. */
export function setMoneyKeypadPreference(on) {
  cached = Boolean(on);
  try {
    if (on) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, 'off');
  } catch {
    // Không lưu được (chế độ riêng tư…): vẫn áp dụng cho phiên này.
  }
  notify();
}

export function useMoneyKeypadPreference() {
  return useSyncExternalStore(subscribe, read, () => true);
}

/** Bàn phím riêng đang dùng được: điện thoại cảm ứng và người dùng chưa tắt. */
export function useMoneyKeypadEnabled() {
  const fits = useMediaQuery(MONEY_KEYPAD_QUERY);
  const preferred = useMoneyKeypadPreference();
  return fits && preferred;
}
