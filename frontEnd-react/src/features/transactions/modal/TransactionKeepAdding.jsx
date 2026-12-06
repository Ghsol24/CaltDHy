import React, { useId } from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { Button } from '../../../components/ui/Button';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatCurrency, formatDate } from '../../../utils/formatters';

/**
 * Ghi bù: "Thêm tiếp" giữ form mở sau khi lưu. Máy tính là nút bật/tắt cạnh nút Lưu (variant "footer"),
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
  // Máy tính: nút bật/tắt cùng họ với nút Lưu (btn--lg) nhưng kiểu phụ, chỉ rộng vừa chữ.
  return (
    <>
      <Button size="lg" className="txn-keep-adding" aria-pressed={checked} disabled={disabled}
        onClick={() => onChange(!checked)} title={copy.keepAddingHint} aria-describedby={hintId}>
        <Icon name={checked ? 'check' : 'plus'} width="16" height="16" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <span>{copy.keepAdding}</span>
      </Button>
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
