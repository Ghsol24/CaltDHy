import React, { useId, useMemo, useRef, useState } from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatCurrency, formatDate, getLocalDateString } from '../../../utils/formatters';
import { buildRecurringSlip, pinRow } from './recurringSlipModel';
import { RecurringItemSheet } from './RecurringItemSheet';

// Hai lần chạm sát nhau là một lần: máy chủ trả lời nhanh thì lần chạm thứ hai sẽ rơi vào đồng xu (hoàn tác
// nhầm) hoặc vào kỳ nợ tiếp theo (trả thêm một kỳ).
const DOUBLE_TAP_MS = 700;
// "123.456.789 ₫" trở lên: số tiền lớn xuống hàng riêng, không chen với nút Thêm.
const LONG_AMOUNT = 12;

function DateColumn({ date, copy }) {
  const [, month, day] = (date || '').split('-').map(Number);
  return (
    <span className="rec-slip__date">
      {day || '–'}
      {month && <small>{copy.slip.month(month)}</small>}
    </span>
  );
}

/** Ô tròn của một khoản: trống là chưa trả, đồng xu là đã trả. Chạm một cái là ghi sổ, chạm đồng xu là hoàn tác. */
function CoinTick({ row, label, isBusy, onTap }) {
  const coin = <span className={`rec-slip__coin${row.coin ? ' is-paid' : ''}${row.isFresh ? ' is-fresh' : ''}`} aria-hidden="true"><Icon name="checkPath" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></span>;
  // Lần trả cũ không lưu kỳ thì máy chủ không hoàn tác được; khoản chưa có ngày thì không có kỳ để trả.
  const isReadOnly = row.coin ? !row.canUndo && !isBusy : !row.period;
  if (isReadOnly) return <span className="rec-slip__tick is-static">{coin}</span>;
  return (
    <button type="button" className="rec-slip__tick" aria-label={label} aria-busy={isBusy} aria-disabled={isBusy} onClick={onTap}>
      {coin}
    </button>
  );
}

/** Khoản định kỳ trên điện thoại: một tờ phiếu cho cả tháng, mỗi khoản một dòng. Máy tính bảng trở lên dùng RecurringList. */
export function RecurringSlip({ copy, installments, month, monthSummary, monthlyEstimatedCost, pendingActions, wallets, onCreate, onPay, onUndoNow, onUndoAsk, onEdit, onToggle, onDelete }) {
  const { lang } = useTranslation();
  const text = copy.slip;
  const inactiveId = useId();
  const slipRef = useRef(null);
  const lastTapRef = useRef({});
  // Khoản bấm trả trong lượt này, giữ nguyên chỗ tới khi rời trang (recurringSlipModel.js).
  const [pins, setPins] = useState({});
  const [openId, setOpenId] = useState(null);
  const [showInactive, setShowInactive] = useState(false);

  const today = getLocalDateString();
  const { groups, inactive } = useMemo(
    () => buildRecurringSlip(installments, { month, today, pins, pending: pendingActions }),
    [installments, month, today, pins, pendingActions],
  );
  const rows = useMemo(() => new Map(groups.flatMap((group) => group.rows).map((row) => [row.id, row])), [groups]);
  const hintGroup = groups.find((group) => group.rows.some((row) => !row.coin && row.period))?.key;
  const openItem = installments.find((item) => item.id === openId);
  const dateText = (value) => formatDate(value, 'short', { locale: lang });

  const pay = async (item) => {
    const row = rows.get(item.id);
    if (pendingActions[item.id]) return;
    if (row) setPins((current) => ({ ...current, [item.id]: pinRow(row) }));
    await onPay(item);
  };

  const undoNow = async (row) => {
    const period = row.item.history[0].cycleDate;
    const mark = (undoing) => setPins((current) => ({ ...current, [row.id]: { ...current[row.id], undoing } }));
    mark(period);
    await onUndoNow(row.item, period);
    mark(null);
  };

  // Hoàn tác hoặc xóa xong thì dòng đổi nhóm hay biến mất cùng nút đang giữ focus.
  const askThenRefocus = async (ask, id) => {
    await ask;
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const row = [...(slipRef.current?.querySelectorAll('[data-rec-id]') || [])].find((node) => node.dataset.recId === String(id));
      (row?.querySelector('button') || document.querySelector('.recurring-route-heading'))?.focus({ preventScroll: true });
    });
  };
  const undoAsk = (item) => { void askThenRefocus(onUndoAsk(item), item.id); };

  const handleTick = (event, row) => {
    const isRepeat = event.timeStamp - (lastTapRef.current[row.id] ?? -Infinity) < DOUBLE_TAP_MS;
    lastTapRef.current[row.id] = event.timeStamp;
    if (isRepeat || pendingActions[row.id]) return;
    if (!row.coin) void pay(row.item);
    else if (row.isFresh) void undoNow(row);
    else undoAsk(row.item);
  };

  // Đóng bảng trước rồi mới làm việc: mỗi lúc chỉ có một lớp nổi trên trang.
  const fromSheet = (action) => () => { setOpenId(null); void action(openItem); };

  const statusOf = (row) => {
    if (row.coin) return { tone: 'ok', text: text.done(row.isIncome) };
    if (row.daysLeft === null) return { tone: 'muted', text: text.noDate };
    if (row.daysLeft < 0) return { tone: 'late', text: text.overdue(-row.daysLeft) };
    if (row.daysLeft === 0) return { tone: 'soon', text: text.dueToday };
    return { tone: row.daysLeft <= 10 ? 'soon' : 'muted', text: text.daysLeft(row.daysLeft) };
  };
  const extraOf = (row) => {
    if (row.coin) return row.isLastPeriod ? text.lastPeriod : row.nextPeriod && text.nextPeriod(dateText(row.nextPeriod));
    return row.unpaidPeriods > 1 && (row.isIncome ? text.unreceivedPeriods : copy.unpaidPeriods)(row.unpaidPeriods);
  };
  const amountOf = (item, isIncome) => `${isIncome ? '+' : ''}${formatCurrency(item.amount)}${text.cycle[item.cycle] || ''}`;

  const unpaid = formatCurrency(monthSummary.unpaidAmount);
  const hasPaid = monthSummary.paidItems > 0 || monthSummary.paidAmount > 0;
  let heading = text.left;
  if (monthSummary.unpaidItems === 0) heading = hasPaid ? text.allPaid : text.nothingDue;
  const groupTitle = (key) => (key === 'rest' ? text.restOfMonth(Number(month.slice(5))) : text.groups[key]);

  const detailButton = (item, date, amount, status, extra) => (
    <button type="button" className="rec-slip__open" aria-haspopup="dialog" onClick={() => setOpenId(item.id)}
      aria-label={text.open(item.name, date && dateText(date), amount, [status.text, extra].filter(Boolean).join(', '))}>
      <DateColumn date={date} copy={copy} />
      <span className="rec-slip__main">
        <b className="rec-slip__name">{item.name}</b>
        <span className="rec-slip__meta rec-slip__facts">
          <span>
            <strong>{amount}</strong>
            <span className={`rec-slip__status is-${status.tone}`}>{status.text}</span>
            {extra && <span>{extra}</span>}
          </span>
        </span>
      </span>
    </button>
  );

  return (
    <section className="rec-slip" ref={slipRef} aria-label={heading}>
      <div className={`rec-slip__head${unpaid.length > LONG_AMOUNT ? ' is-long' : ''}`}>
        <p className="rec-slip__label">{heading}</p>
        <strong className="rec-slip__total">{unpaid}</strong>
        <button type="button" className="rec-slip__add" onClick={onCreate} aria-label={text.addLabel}>
          <Icon name="plus" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
          {text.add}
        </button>
      </div>
      <p className="rec-slip__sub rec-slip__facts">
        <span>
          <span>{text.paidSoFar(formatCurrency(monthSummary.paidAmount))}</span>{' '}
          <span>{text.estimate(formatCurrency(Math.round(monthlyEstimatedCost)))}</span>
        </span>
      </p>

      {groups.map((group) => (
        <section key={group.key} className="rec-slip__group" data-group={group.key} aria-labelledby={`rec-slip-${group.key}`}>
          <div className="rec-slip__group-head">
            <h2 id={`rec-slip-${group.key}`}>{groupTitle(group.key)}</h2>
            {group.key === hintGroup && <small>{text.tapHint(group.key === 'income')}</small>}
          </div>
          <ul role="list">
            {group.rows.map((row) => {
              const status = statusOf(row);
              return (
                <li key={row.id} className={`rec-slip__row${row.coin ? ' is-paid' : ''}`} data-rec-id={row.id}>
                  {detailButton(row.item, row.period, amountOf(row.item, row.isIncome), status, extraOf(row))}
                  <CoinTick row={row} isBusy={Boolean(pendingActions[row.id])} onTap={(event) => handleTick(event, row)}
                    label={(row.coin ? text.undo : text.pay)(row.item.name, dateText(row.period), row.isIncome)} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {inactive.length > 0 && (
        <div className="rec-slip__group">
          <button type="button" className="rec-slip__fold" aria-expanded={showInactive} aria-controls={inactiveId} onClick={() => setShowInactive((open) => !open)}>
            <span>{text.inactive} ({inactive.length})</span>
            <Icon name="chevronDown" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
          </button>
          <ul role="list" id={inactiveId} hidden={!showInactive}>
            {inactive.map(({ id, item, ended, isIncome, period }) => (
              <li key={id} className="rec-slip__row is-inactive" data-rec-id={id}>
                {detailButton(item, period, amountOf(item, isIncome), { tone: 'muted', text: ended ? text.ended(dateText(period)) : text.paused })}
              </li>
            ))}
          </ul>
        </div>
      )}

      {openItem && (
        <RecurringItemSheet copy={copy} item={openItem} isPending={Boolean(pendingActions[openItem.id])} month={month} wallets={wallets} onClose={() => setOpenId(null)}
          onPay={fromSheet(pay)} onUndo={fromSheet(undoAsk)} onEdit={fromSheet(onEdit)} onToggle={fromSheet(onToggle)}
          onDelete={fromSheet((item) => askThenRefocus(onDelete(item), item.id))} />
      )}
    </section>
  );
}
