import { formatDate } from '../../../utils/formatters';

/** Lời cho tình trạng hạn ("Quá hạn 2 ngày", "Còn 3 ngày", "Hạn 20/12"); rỗng khi không có hạn. */
export function dueText(t, status, dueDate) {
  if (status.tone === 'overdue') return t('debts.due.overdue', { days: -status.days });
  if (status.tone === 'today') return t('debts.due.today');
  if (status.tone === 'soon') return t('debts.due.soon', { days: status.days });
  if (status.tone === 'later') return t('debts.due.on', { date: formatDate(dueDate, 'short') });
  return '';
}

/** Tên gọi của một khoản: ghi chú của nó, không có thì "Khoản ngày 15/10". */
export function debtTitle(t, debt) {
  return debt.note || t('debts.untitled', { date: formatDate(debt.startDate, 'short') });
}
