import { useEffect } from 'react';
import { useAuthStore } from '../../../stores/useAuthStore';
import { useSpendingStore } from '../../../stores/useSpendingStore';
import { dropTransactionDraft, keepTransactionDraft, takeTransactionDraft } from '../transactionDraft';

// Đăng xuất chủ động dựng rào này trong localStorage trước khi xoá phiên (useAuthStore); hết phiên thì
// không. Đăng xuất ở tab khác cũng đi qua đây, vì tab này nhận sự kiện storage rồi bỏ phiên.
const signedOutOnPurpose = () => {
  try { return Boolean(localStorage.getItem('caltdhy_logout_pending')); } catch { return false; }
};
useAuthStore.subscribe((state) => {
  if (!state.user && signedOutOnPurpose()) dropTransactionDraft();
});

/**
 * Giữ khoản đang thêm qua lúc hết phiên: chép `fields` mỗi khi form đổi (`active` = đang thêm mới),
 * và khi màn chi tiêu dựng lại sau khi đăng nhập đúng tài khoản thì mở lại form với dữ liệu đó.
 * Đóng form chủ động hay lưu xong thì useModalDismiss xoá bản nháp.
 */
export function useTransactionDraft(active, fields) {
  const { type, amount, category, walletId, date, desc, keepAdding, title } = fields;

  useEffect(() => {
    const kept = takeTransactionDraft(useAuthStore.getState().user?.id);
    const spending = useSpendingStore.getState();
    if (kept && !spending.isAddTxnOpen) spending.openAddTxnModal({ ...kept, restored: true });
  }, []);

  useEffect(() => {
    if (!active) return;
    keepTransactionDraft(useAuthStore.getState().user?.id,
      { type, amount, category, walletId, date, desc, keepAdding, title });
  }, [active, type, amount, category, walletId, date, desc, keepAdding, title]);
}
