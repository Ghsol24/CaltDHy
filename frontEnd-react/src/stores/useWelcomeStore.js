import { create } from 'zustand';

const closed = { userId: null, origin: null, intro: true, covered: false };

/**
 * Màn Jerry chào đang mở cho tài khoản nào. Gắn với `userId` để đổi tài khoản trên cùng trang thì màn của
 * người trước không hiện ra cho người sau.
 * - origin: ô logo { left, top, size } mà màn hình nở ra từ đó; null = từ logo đang hiển thị của app.
 * - intro: có câu tự giới thiệu của Jerry hay vào thẳng câu 1.
 * - covered: màn đã che kín, lớp phủ đăng nhập phía dưới có thể biến mất.
 * - finishedFor: tài khoản đã xem xong hoặc bỏ qua trong phiên này.
 */
export const useWelcomeStore = create((set, get) => ({
  ...closed,
  finishedFor: null,
  /** @param {string} userId @param {{ origin?: { left: number, top: number, size: number } | null, intro?: boolean }} [options] */
  open: (userId, { origin = null, intro = true } = {}) => set({ userId, origin, intro, covered: false }),
  markCovered: () => { if (get().userId) set({ covered: true }); },
  close: () => set((state) => ({ ...closed, finishedFor: state.userId || state.finishedFor })),
}));
