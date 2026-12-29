import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'caltdhy_season_decor';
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

/** Công tắc "Trang trí theo mùa" của thiết bị này (Cài đặt → Giao diện). Tắt thì Jerry về như ngày thường. */
export function setSeasonDecor(on) {
  cached = Boolean(on);
  try {
    if (on) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, 'off');
  } catch {
    // Không lưu được (chế độ riêng tư…): vẫn áp dụng cho phiên này.
  }
  notify();
}

/** Đọc ngoài React, ví dụ để quyết định có tải trước đồ của hôm nay không. */
export function isSeasonDecorOn() {
  return read();
}

export function useSeasonDecor() {
  return useSyncExternalStore(subscribe, read, () => true);
}
