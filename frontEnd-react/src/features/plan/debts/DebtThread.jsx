import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { Icon, ArrowUpRightOutlineIcon, ArrowDownLeftOutlineIcon } from '../../../components/ui/AppIcons';
import { MenuPopover } from '../../../components/ui/MenuPopover';
import { formatCurrency, formatDate, formatMonthYear } from '../../../utils/formatters';
import { dueStatus, givenName, initials, openDirections, threadEvents } from './debtModel';
import { debtTitle, dueText } from './debtText';
import { DebtComposer } from './DebtComposer';
import { DebtPaymentSheet } from './DebtPaymentSheet';

function runningText(t, name, balance) {
  const { owedToYou, youOwe } = balance;
  if (owedToYou > 0 && youOwe > 0) {
    return t('debts.run.both', { name, owed: formatCurrency(owedToYou), owe: formatCurrency(youOwe) });
  }
  if (owedToYou > 0) return t('debts.run.owedToYou', { name, amount: formatCurrency(owedToYou) });
  if (youOwe > 0) return t('debts.run.youOwe', { name, amount: formatCurrency(youOwe) });
  return t('debts.run.clear', { name });
}

const glyph = (name, size = 15) => (
  <Icon name={name} width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
);

/**
 * Luồng các khoản và lần trả với một người. Tiền rời khỏi bạn (bạn cho vay, bạn trả) nằm bên
 * phải; tiền tới bạn (họ cho vay, họ trả) nằm bên trái. Dưới mỗi bong bóng là số còn nợ sau sự
 * kiện đó, tính riêng từng chiều.
 *
 * Màn rộng: đầu luồng có số dư hai chiều, ô ghi trả nằm ngay ở chân. Màn hẹp: luồng chiếm cả màn
 * (khung app ẩn đi, xem debts.css), đầu luồng một hàng + dải số dư mảnh, chân luồng chỉ còn nút
 * cho từng chiều đang mở; bấm nút mới mở bottom sheet ghi trả.
 */
export function DebtThread({ person, today, isSplit, onBack, onAddForPerson, onEditDebt, onDeleteDebt, onDeletePayment }) {
  const { t } = useTranslation();
  const name = givenName(person.name);
  const events = useMemo(() => threadEvents(person.debts), [person.debts]);
  const manyDebts = person.debts.length > 1;
  const urgentDebts = person.debts
    .map((debt) => ({ debt, status: dueStatus(debt, today) }))
    .filter(({ status }) => ['overdue', 'today', 'soon'].includes(status.tone));
  const directions = openDirections(person);

  // Mở luồng và mỗi lần thêm sự kiện: cuộn xuống lần mới nhất, như ứng dụng nhắn tin.
  const scrollRef = useRef(null);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [events.length]);

  const [openMenu, setOpenMenu] = useState(null);
  const menuRef = useRef(null);
  const menuTriggerRef = useRef(null);
  useEffect(() => {
    if (!openMenu) return undefined;
    const close = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpenMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [openMenu]);

  const [sheetDirection, setSheetDirection] = useState(null);
  const sheetTriggerRef = useRef(null);
  const closeSheet = useCallback(() => setSheetDirection(null), []);

  const figures = (
    <>
      {person.owedToYou > 0 && (
        <span className="debts-thread-figure">
          <span className="debts-thread-figure-label">{isSplit ? t('debts.thread.owedToYou') : t('debts.strip.theyOwe', { name })}</span>
          <span className="debts-money is-pos">{isSplit ? '' : '+'}{formatCurrency(person.owedToYou)}</span>
        </span>
      )}
      {person.youOwe > 0 && (
        <span className="debts-thread-figure">
          <span className="debts-thread-figure-label">{isSplit ? t('debts.thread.youOwe') : t('debts.strip.youOwe')}</span>
          <span className="debts-money is-neg">{isSplit ? '' : '−'}{formatCurrency(person.youOwe)}</span>
        </span>
      )}
      {person.settled && <span className="debts-thread-settled">{t('debts.thread.settled')}</span>}
    </>
  );
  let lastMonth = '';

  return (
    <section className="debts-thread" aria-label={t('debts.thread.label', { name: person.name })}>
      {isSplit ? (
        <header className="debts-thread-head">
          <div className="debts-thread-who">
            <h2 className="debts-thread-name">{person.name}</h2>
            <p className="debts-thread-meta">{t('debts.thread.count', { count: person.debts.length, date: formatDate(person.firstDate, 'short') })}</p>
          </div>
          <div className="debts-thread-balance">
            {figures}
            <button type="button" className="debts-thread-add" onClick={onAddForPerson} aria-label={t('debts.thread.addForLabel', { name: person.name })}>
              {glyph('plus', 14)}
              <span>{t('debts.thread.addFor')}</span>
            </button>
          </div>
        </header>
      ) : (
        <>
          <header className="debts-thread-head is-compact">
            <button type="button" className="debts-head-icon" onClick={onBack} aria-label={t('debts.backLabel')} title={t('debts.back')}>
              {glyph('chevronLeft', 20)}
            </button>
            <span className="debts-monogram is-sm" aria-hidden="true">{initials(person.name)}</span>
            <div className="debts-thread-who">
              <h2 className="debts-thread-name">{person.name}</h2>
              <p className="debts-thread-meta">{t('debts.thread.count', { count: person.debts.length, date: formatDate(person.firstDate, 'short') })}</p>
            </div>
            <button
              type="button"
              className="debts-head-icon is-outlined"
              onClick={onAddForPerson}
              aria-label={t('debts.thread.addForLabel', { name: person.name })}
              title={t('debts.thread.addForLabel', { name: person.name })}
            >
              {glyph('plus', 18)}
            </button>
          </header>
          <div className="debts-thread-strip">{figures}</div>
        </>
      )}

      <div ref={scrollRef} className="debts-thread-scroll">
        {events.map((event) => {
          const month = event.date.slice(0, 7);
          const separator = month !== lastMonth ? (
            <div className="debts-month-sep" role="separator">
              <span>{formatMonthYear(`${month}-01`)}</span>
            </div>
          ) : null;
          lastMonth = month;
          const { debt } = event;
          const isLent = debt.direction === 'lent';
          const isDebt = event.kind === 'debt';
          // Bên phải = tiền rời khỏi bạn.
          const mine = isDebt ? isLent : !isLent;
          const amount = isDebt ? debt.amount : event.payment.amount;
          const label = isDebt
            ? (isLent ? t('debts.bubble.youLent') : t('debts.bubble.theyLent', { name }))
            : (isLent ? t('debts.bubble.theyPaid', { name }) : t('debts.bubble.youPaid'));
          const menuKey = event.key;
          const isMenuOpen = openMenu === menuKey;
          const menuLabel = isDebt
            ? t('debts.menu.debtLabel', { amount: formatCurrency(amount) })
            : t('debts.menu.paymentLabel', { amount: formatCurrency(amount) });
          return (
            <React.Fragment key={event.key}>
              {separator}
              <div className={`debts-msg ${mine ? 'is-mine' : 'is-theirs'}`}>
                <div className={`debts-bubble${isDebt ? ' is-debt' : ' is-payment'}${isDebt && debt.settled ? ' is-settled' : ''}`}>
                  <div className="debts-bubble-top">
                    <span className="debts-bubble-label">
                      {isDebt
                        ? (isLent ? <ArrowUpRightOutlineIcon size={13} /> : <ArrowDownLeftOutlineIcon size={13} />)
                        : <Icon name="check" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                      <span>{label}</span>
                    </span>
                    <span className="debts-menu-wrap" ref={isMenuOpen ? menuRef : null}>
                      <button
                        type="button"
                        className="debts-bubble-menu-btn"
                        aria-haspopup="true"
                        aria-expanded={isMenuOpen}
                        aria-label={menuLabel}
                        title={menuLabel}
                        onClick={(e) => { menuTriggerRef.current = e.currentTarget; setOpenMenu(isMenuOpen ? null : menuKey); }}
                      >
                        <Icon name="moreVertical" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                      </button>
                      {isMenuOpen && (
                        <MenuPopover className="debts-menu" label={menuLabel} onClose={() => setOpenMenu(null)} triggerRef={menuTriggerRef}>
                          {isDebt && (
                            <button type="button" role="menuitem" className="actions-dropdown-item" onClick={() => { setOpenMenu(null); onEditDebt(debt); }}>
                              <Icon name="pencil" className="menu-action-icon" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              <span>{t('debts.menu.edit')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            className="actions-dropdown-item text-danger"
                            onClick={() => {
                              setOpenMenu(null);
                              if (isDebt) onDeleteDebt(debt, menuTriggerRef);
                              else onDeletePayment(debt, event.payment, menuTriggerRef);
                            }}
                          >
                            <Icon name="trash" className="menu-action-icon" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            <span>{isDebt ? t('debts.menu.delete') : t('debts.menu.deletePayment')}</span>
                          </button>
                        </MenuPopover>
                      )}
                    </span>
                  </div>
                  <div className={`debts-bubble-amount debts-money${isDebt ? (isLent ? ' is-pos' : ' is-neg') : ''}`}>{formatCurrency(amount)}</div>
                  <div className="debts-bubble-meta">
                    {isDebt && <span className="debts-bubble-note">{debt.note || t('debts.bubble.noNote')}</span>}
                    {!isDebt && event.payment.note && <span className="debts-bubble-note">{event.payment.note}</span>}
                    {!isDebt && manyDebts && <span>{t('debts.bubble.forDebt', { note: debtTitle(t, debt) })}</span>}
                    <span>{formatDate(event.date, 'short')}</span>
                    {isDebt && debt.dueDate && !debt.settled && (
                      <span className="debts-bubble-due">
                        <Icon name="clock" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        {t('debts.bubble.due', { date: formatDate(debt.dueDate, 'short') })}
                      </span>
                    )}
                    {isDebt && debt.settled && <span className="debts-bubble-done">{t('debts.settledTag')}</span>}
                  </div>
                </div>
              </div>
              <p className="debts-running">{runningText(t, name, event.balance)}</p>
            </React.Fragment>
          );
        })}

        {urgentDebts.length > 0 && (
          <div className="debts-due-notices">
            {urgentDebts.map(({ debt, status }) => (
              <p key={debt.id} className={`debts-due-notice is-${status.tone}`}>
                <Icon name="clock" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <span>
                  {manyDebts
                    ? t('debts.thread.dueNoticeFor', { note: debtTitle(t, debt), status: dueText(t, status, debt.dueDate) })
                    : t('debts.thread.dueNotice', { status: dueText(t, status, debt.dueDate) })}
                </span>
              </p>
            ))}
          </div>
        )}
      </div>

      {isSplit ? (
        <DebtComposer person={person} today={today} />
      ) : (
        <div className="debts-action-bar">
          {directions.length === 0 ? (
            <p className="debts-action-done" role="status">
              {glyph('check')}
              <span>{t('debts.composer.settledAll', { name: person.name })}</span>
            </p>
          ) : directions.map((direction) => (
            <button
              key={direction}
              type="button"
              className={`debts-action-btn is-${direction}`}
              onClick={(e) => { sheetTriggerRef.current = e.currentTarget; setSheetDirection(direction); }}
            >
              {direction === 'lent' ? <ArrowDownLeftOutlineIcon size={15} /> : <ArrowUpRightOutlineIcon size={15} />}
              <span>{direction === 'lent' ? t('debts.composer.theyPay', { name }) : t('debts.composer.youPay', { name })}</span>
            </button>
          ))}
        </div>
      )}

      {sheetDirection && (
        <DebtPaymentSheet
          person={person}
          direction={sheetDirection}
          today={today}
          onClose={closeSheet}
          returnFocusRef={sheetTriggerRef}
        />
      )}
    </section>
  );
}
