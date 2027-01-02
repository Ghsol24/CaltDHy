import React from 'react';
import { BottomSheet } from '../../../components/ui/BottomSheet';
import { Icon } from '../../../components/ui/AppIcons';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatCurrency, formatDate, getRecurringTier, parseDate } from '../../../utils/formatters';
import { isInstallmentEnded, isRecurringIncome } from '../../../utils/installmentTerm';
import { detectBrandInfo } from '../../../utils/brandDetection';

const HISTORY_LIMIT = 6;
const LINE_ICON = { width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

/** Bảng của một khoản: thông tin, các lần trả gần đây và đủ các việc của menu ⋮ trên máy tính, cùng điều kiện khóa. */
export function RecurringItemSheet({ copy, item, isPending, month, wallets, onClose, onPay, onUndo, onEdit, onToggle, onDelete }) {
  const { label, lang } = useTranslation();
  const text = copy.slip.sheet;
  const isIncome = isRecurringIncome(item);
  const isEnded = isInstallmentEnded(item);
  const isActive = item.active !== false;
  const due = parseDate(item.nextDueDate);
  const dateText = (value) => formatDate(value, 'short', { locale: lang });
  const isPaidThisMonth = getRecurringTier(item, month).isPaidThisMonth;
  const wallet = wallets.find((entry) => String(entry.id) === String(item.walletId)) || (item.walletId ? null : wallets[0]);
  const history = (item.history || []).slice(0, HISTORY_LIMIT);
  const category = item.category || (isIncome ? 'Salary' : detectBrandInfo(item.name).categoryDefault);
  const hintId = `rec-sheet-hint-${item.id}`;

  const facts = [
    [text.amount, (text.perCycle[item.cycle] || text.perCycle.monthly)(formatCurrency(item.amount))],
    due && [text.schedule, (text.onDay[item.cycle] || text.onDay.monthly)(item.dueDay || due.getDate(), due.getMonth() + 1)],
    due && !isEnded && [isIncome ? text.nextIn : text.nextOut, dateText(item.nextDueDate)],
    [isIncome ? text.walletIn : text.walletOut, wallet?.name || (item.walletId ? text.archivedWallet : text.noWallet)],
    [text.category, label(category)],
    item.endDate && [text.endDate, dateText(item.endDate)],
    item.note && [text.note, item.note],
  ].filter(Boolean);

  const actions = [
    { key: 'pay', icon: 'check', label: (isPaidThisMonth ? text.markNext : text.markThis)(dateText(item.nextDueDate), isIncome), onClick: onPay, locked: isEnded },
    item.history?.[0]?.cycleDate && { key: 'undo', icon: 'history', label: copy.undoLatest(isIncome), onClick: onUndo },
    { key: 'edit', icon: 'pencil', label: text.edit, onClick: onEdit },
    { key: 'toggle', icon: isActive ? 'pause' : 'play', label: isActive ? text.pause : text.resume, onClick: onToggle, locked: isEnded },
    { key: 'delete', icon: 'trash', label: text.remove, onClick: onDelete, danger: true },
  ].filter(Boolean);

  return (
    <BottomSheet open onClose={onClose} title={item.name} className="rec-slip-sheet" testId="recurring-item-sheet">
      <dl className="rec-slip-sheet__facts">
        {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>

      <div className="rec-slip-sheet__actions">
        {actions.map((action) => (
          <button key={action.key} type="button" className={action.danger ? 'is-danger' : undefined} onClick={action.onClick}
            disabled={isPending || action.locked} aria-describedby={action.locked ? hintId : undefined}>
            <Icon name={action.icon} {...LINE_ICON} />
            <span>{action.label}</span>
          </button>
        ))}
      </div>
      {isEnded && <p id={hintId} className="rec-slip-sheet__hint">{text.endedHint}</p>}

      <h4 className="rec-slip-sheet__history-title">{text.history(isIncome)}</h4>
      {history.length === 0 ? <p className="rec-slip-sheet__hint">{text.noHistory(isIncome)}</p> : (
        <ul className="rec-slip-sheet__history">
          {history.map((entry, index) => (
            <li key={entry.id || index}>
              <span>
                {entry.cycleDate && <b>{text.historyPeriod(dateText(entry.cycleDate))}</b>}
                <small>{text.historyPaid(dateText(entry.paidDate), isIncome)}</small>
              </span>
              <strong>{isIncome ? '+' : ''}{formatCurrency(entry.amount)}</strong>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
