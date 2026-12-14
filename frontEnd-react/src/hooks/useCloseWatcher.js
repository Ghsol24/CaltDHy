import { useEffect, useState } from 'react';

// Đi đúng đường của phím Esc, nên lớp đang nằm trên cùng (bảng chọn, hộp xác nhận…) tự xử lý trước.
const pressEscape = () => {
  (document.activeElement || document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};

/**
 * Nút / cử chỉ Back của Android khi một lớp phủ đang mở: lùi một lớp như phím Esc thay vì rời trang.
 * Dùng API CloseWatcher của Chrome; trình duyệt không có thì Back giữ nguyên như cũ. Chỉ bật trên máy cảm
 * ứng, vì trên máy tính phím Esc thật đã có useFocusTrap xử lý.
 */
export function useCloseWatcher(active) {
  // Mỗi watcher chỉ dùng được một lần, nên lắp cái mới sau mỗi lần Back (trang con → trang chính → đóng).
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!active || typeof window.CloseWatcher !== 'function' || !window.matchMedia('(pointer: coarse)').matches) return undefined;
    const watcher = new window.CloseWatcher();
    watcher.onclose = () => {
      pressEscape();
      setRound((value) => value + 1);
    };
    return () => watcher.destroy();
  }, [active, round]);
}
