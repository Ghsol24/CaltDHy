import { useCallback } from 'react';
import { useSpendingStore } from '../../../stores/useSpendingStore';
import { useTransactionStore } from '../../../stores/useTransactionStore';

// Các cách đóng hộp thoại giao dịch:
// - close: nút đóng/Huỷ và sau khi lưu hoặc xoá xong, đóng ngay và xoá lỗi, tờ chọn đang mở;
// - requestDismiss: bấm ra ngoài hoặc vuốt xuống, bỏ qua khi đang lưu hay đang có hộp xác nhận;
// - handleEscape: Escape đóng tờ chọn trên điện thoại trước, rồi popover danh mục, rồi mới đóng hộp thoại.
export function useModalDismiss({
  isSubmitting,
  confirmationOpen,
  activePicker,
  categoryRowOpen,
  setPicker,
  setCategoryRowOpen,
  setErrorMsg,
  setFieldErrors,
  setAmountError,
}) {
  const closeAddTxnModal = useSpendingStore((s) => s.closeAddTxnModal);
  const closeEditTransaction = useTransactionStore((s) => s.closeEditTransaction);

  const close = useCallback(() => {
    closeAddTxnModal();
    closeEditTransaction();
    setPicker(null);
    setCategoryRowOpen(false);
    setErrorMsg('');
    setFieldErrors({});
    setAmountError('');
  }, [closeAddTxnModal, closeEditTransaction, setPicker, setCategoryRowOpen, setErrorMsg, setFieldErrors, setAmountError]);
  const closePicker = useCallback(() => setPicker(null), [setPicker]);
  const requestDismiss = useCallback(() => {
    if (!isSubmitting && !confirmationOpen) close();
  }, [close, isSubmitting, confirmationOpen]);

  // Escape closes an open phone sheet first, then the modal.
  const handleEscape = () => {
    if (activePicker) setPicker(null);
    else if (categoryRowOpen) setCategoryRowOpen(false);
    else close();
  };

  return { close, closePicker, requestDismiss, handleEscape };
}
