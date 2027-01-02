import { useLayoutEffect } from 'react';

// Đóng tấm này rồi mở ngay tấm kia (chi tiết hũ → Rút tiền): mỗi tấm có lớp nền tối riêng, nên nền đang tối
// thì sáng bừng rồi tối lại. Tấm mở ngay sau khi một tấm vừa đóng thì hiện nền tối luôn, không tối dần nữa.
const GAP_MS = 100;
let justClosed = null; // lớp phủ vừa đóng
let timer = 0;

/** Gắn `data-handoff` lên lớp phủ khi nó tiếp nối một lớp phủ vừa đóng (base.css tắt hiệu ứng mờ dần). */
export function useOverlayHandoff(overlayRef, isOpen) {
  // React dọn tấm cũ trước khi chạy layout effect của tấm mới, cả hai đều trước lúc trình duyệt vẽ.
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!isOpen || !overlay) return undefined;
    // So với chính nó: StrictMode ở bản dev gỡ ra gắn lại cùng một lớp phủ, không phải đổi tấm.
    if (justClosed && justClosed !== overlay) overlay.dataset.handoff = '';
    return () => {
      // Hẹn giờ thay vì so đồng hồ: máy chậm dựng tấm mới lâu hơn GAP_MS thì hẹn giờ vẫn chưa kịp chạy.
      justClosed = overlay;
      clearTimeout(timer);
      timer = setTimeout(() => { justClosed = null; }, GAP_MS);
    };
  }, [overlayRef, isOpen]);
}
