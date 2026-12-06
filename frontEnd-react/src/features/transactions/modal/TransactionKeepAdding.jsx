import React, { useId } from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatCurrency, formatDate } from '../../../utils/formatters';

/**
 * Ghi bù: ô "Thêm tiếp" giữ form mở sau khi lưu. Máy tính là ô tick cạnh nút Lưu (variant "footer"),
 * điện thoại là dòng công tắc ở cuối form (variant "row"). Luôn tắt mỗi lần mở form.
 */
export function KeepAddingToggle({ variant = 'footer', checked, onChange, copy, disabled = false }) {
  const titleId = useId();
  const hintId = useId();
  const handleChange = (event) => onChange(event.target.checked);
  if (variant === 'row') {
    return (
      <label className="txn-keep-adding-row">
        <span className="txn-keep-adding-row__copy">
          <strong id={titleId}>{copy.keepAddingRow}</strong>
          <span id={hintId}>{copy.keepAddingHint}</span>
        </span>
        <input type="checkbox" role="switch" checked={checked} onChange={handleChange} disabled={disabled}
          aria-labelledby={titleId} aria-describedby={hintId} />
        <span className="txn-keep-adding-row__switch" aria-hidden="true" />
      </label>
    );
  }
  // Gợi ý nằm ngoài <label> để tên của ô chỉ là "Thêm tiếp"; gợi ý đọc như mô tả.
  return (
    <>
      <label className="txn-keep-adding" title={copy.keepAddingHint}>
        <input type="checkbox" checked={checked} onChange={handleChange} disabled={disabled} aria-describedby={hintId} />
        <span>{copy.keepAdding}</span>
      </label>
      <span id={hintId} className="u-sr-only">{copy.keepAddingHint}</span>
    </>
  );
}

/** Một dòng xác nhận sau mỗi lần lưu ở chế độ "Thêm tiếp", kèm Hoàn tác cho khoản vừa lưu. */
export function SavedRunStatus({ run, copy, onUndo, disabled = false }) {
  const { t, label, lang } = useTranslation();
  if (!run.last || (run.count === 0 && !run.undone)) return null;
  const { last } = run;
  const sign = last.type === 'income' ? '+' : '−';
  const detail = run.undone ? copy.runUndone : copy.runLast({
    category: label(last.category),
    amount: `${sign}${formatCurrency(last.amount)}`,
    date: formatDate(last.date, 'short', { locale: lang })
  });
  const text = run.count > 0 ? `${copy.runSaved(run.count)} · ${detail}` : detail;
  return (
    <div className="txn-run-status" role="status">
      <Icon name="check" className="txn-run-status__icon" width="16" height="16" fill="none" stroke="currentColor"
        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      <span className="txn-run-status__text" title={text}>{text}</span>
      {!run.undone && last.id && (
        <button type="button" className="txn-run-status__undo" onClick={onUndo} disabled={disabled}>
          {t('transaction.undo')}
        </button>
      )}
    </div>
  );
}
