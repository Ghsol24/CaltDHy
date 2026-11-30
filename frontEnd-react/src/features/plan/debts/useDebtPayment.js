import { useState } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { useDebtStore } from '../../../stores/useDebtStore';
import { useToastStore } from '../../../stores/useToastStore';
import { formatCurrency, formatInputNumber } from '../../../utils/formatters';
import { getUserErrorMessage } from '../../../utils/userErrors';
import { openDebtsFor, quickAmounts } from './debtModel';

const parseAmount = (text) => {
  const digits = String(text).replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

/**
 * Trạng thái và thao tác ghi một lần trả, dùng chung cho ô ghi trả ở chân luồng (máy tính) và
 * bottom sheet (điện thoại). Mỗi lần ghi nhắm vào đúng một khoản của một chiều: một request,
 * không rải tiền qua nhiều khoản. Ô số tiền bắt đầu trống để không lỡ tay tất toán.
 */
export function useDebtPayment({ person, direction, today }) {
  const { t } = useTranslation();
  const addPayment = useDebtStore((s) => s.addPayment);
  const { addToast } = useToastStore();

  const options = direction ? openDebtsFor(person, direction) : [];
  const [debtId, setDebtId] = useState(null);
  const debt = options.find((item) => item.id === debtId) || options[0] || null;
  const [amount, setAmountText] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Ngày trả: không trước ngày bắt đầu khoản, không sau hôm nay (khoản bắt đầu trong tương lai thì lấy chính ngày đó).
  const minDate = debt?.startDate || today;
  const maxDate = minDate > today ? minDate : today;
  const payDate = date < minDate ? minDate : date > maxDate ? maxDate : date;
  const { half, full } = quickAmounts(debt?.remaining || 0);
  const value = parseAmount(amount);

  const setAmount = (text) => { setAmountText(formatInputNumber(text)); setError(''); };
  const fill = (next) => setAmount(String(next));
  const selectDebt = (id) => { setDebtId(id); setError(''); };
  const reset = () => { setAmountText(''); setNote(''); setDebtId(null); setError(''); };

  /** Ghi lần trả; trả về true khi máy chủ đã nhận. */
  const submit = async () => {
    if (!debt || submitting) return false;
    if (value <= 0) { setError(t('debts.composer.invalid')); return false; }
    if (value > debt.remaining) { setError(t('debts.composer.max', { amount: formatCurrency(debt.remaining) })); return false; }
    setSubmitting(true);
    setError('');
    try {
      await addPayment(debt.id, { amount: value, date: payDate, note: note.trim() });
      const settlesPerson = value === debt.remaining && person.openCount === 1;
      addToast({
        type: 'success',
        message: settlesPerson ? t('debts.toast.settled', { name: person.name }) : t('debts.toast.paid', { amount: formatCurrency(value) }),
        duration: 3500,
      });
      reset();
      return true;
    } catch (err) {
      setError(getUserErrorMessage(err, 'error.save'));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  return {
    options, debt, selectDebt, amount, setAmount, fill, half, full,
    date: payDate, setDate: (next) => setDate(next || today), minDate, maxDate,
    note, setNote, error, submitting, submit,
  };
}
