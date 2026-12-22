import React, { useEffect, useRef } from 'react';
import { useWalletStore } from '../../stores/useWalletStore';
import { useJarStore } from '../../stores/useJarStore';
import { isJarTransaction, splitTitle, transactionParties } from '../../utils/transactionTitle';
import { useTranslation } from '../../i18n/useTranslation';
import { formatCurrency, formatDate, formatRelativeDate } from '../../utils/formatters';
import { transactionTotal } from '../../utils/transactionInsights';
import { Icon, JarOutlineIcon } from '../../components/ui/AppIcons';
import { CategoryMark } from '../../components/ui/CategoryMark';
import { WalletOutlineIcon } from '../../components/ui/WalletOutlineIcon';
import './transaction-inspection.css';
import { TransactionItem } from './TransactionItem';

export function TransactionRows({ transactions, onEdit, onManage, showDate = false, variant = 'cards', emptyState = null }) {
  const { t, label, lang } = useTranslation();
  const wallets = useWalletStore((state) => state.wallets);
  const archivedWallets = useWalletStore((state) => state.archivedWallets);
  const jars = useJarStore((state) => state.jars);
  const parties = transactionParties({ wallets, archivedWallets, jars, lang });

  if (transactions.length === 0) return <div className={variant === 'ledger' ? 'transaction-ledger-table' : undefined}>
    {emptyState || <p className="transaction-inspection-empty">{t('history.empty')}</p>}
  </div>;

  if (variant === 'ledger') return <LedgerDays transactions={transactions} onEdit={onEdit} onManage={onManage} parties={parties} />;

  return <div className="transaction-inspection-list">
    {transactions.map((transaction) => {
      const isWalletCreation = transaction.type === 'wallet_created';
      const locked = Boolean(isWalletCreation || transaction.systemGenerated || transaction.jarId || transaction.installmentId);
      const source = transaction.jarId ? 'jars' : transaction.installmentId ? 'recurring' : null;
      const action = locked ? (source && onManage ? () => onManage(source) : null) : () => onEdit(transaction);
      const amount = transaction.type === 'expense' ? transactionTotal(transaction) : Number(transaction.amount) || 0;
      const walletName = parties.jarRoute(transaction)?.join(' → ')
        || parties.wallet(transaction.walletId, transaction.walletName);
      const shown = splitTitle(transaction, lang);
      const description = shown.title || label(transaction.category);
      const categoryIcon = <span className={`transaction-inspection-icon is-${transaction.type}`} aria-hidden="true">
        {isWalletCreation ? <WalletOutlineIcon size={19} />
          : isJarTransaction(transaction) ? <JarOutlineIcon size={19} />
            : <CategoryMark name={transaction.category || transaction.type} size={19} />}
      </span>;
      const walletBadge = <span className="transaction-inspection-wallet">
        <Icon name="walletAlt" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />{walletName}
      </span>;
      const amountLabel = isWalletCreation ? <span className="transaction-inspection-amount">
        <small>{t('history.openingBalance')}</small>{' '}
        <strong>{formatCurrency(transaction.initialBalance)}</strong>
      </span> : <strong className={`transaction-inspection-amount is-${transaction.type}`}>
        {transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '−' : '↔ '}{formatCurrency(amount)}
      </strong>;
      const content = <>
        {categoryIcon}
        <span className="transaction-inspection-main">
          <strong title={transaction.desc || undefined}>{description}</strong>
          <span className="transaction-inspection-meta">
            {shown.kind && <span>{shown.kind}</span>}
            {!isJarTransaction(transaction) && <span>{label(transaction.category)}</span>}
            {showDate && <time dateTime={transaction.date}>{formatDate(transaction.date, 'short', { locale: lang })}</time>}
          </span>
          {walletBadge}
          {Number(transaction.fee) > 0 && <small>{t('history.fee', { amount: formatCurrency(transaction.fee) })}</small>}
          {locked && !isWalletCreation && <small>{t(transaction.jarId ? 'history.lockedJar'
            : transaction.installmentId ? 'history.lockedRecurring' : 'history.lockedGeneric')}</small>}
        </span>
        {amountLabel}
      </>;
      const className = 'transaction-inspection-row';
      return action
        ? <button type="button" className={className} key={transaction.id} onClick={action}>{content}</button>
        : <div className={className} key={transaction.id}>{content}</div>;
    })}
  </div>;
}

/**
 * Đánh dấu `data-stuck` trên tiêu đề ngày đang dính dưới viên kính (đợt 15b). Trên máy tính
 * không còn topbar che phía trên, nên transaction-item.css dùng dấu này để che khoảng trống
 * phía trên tiêu đề — các dòng đã cuộn qua không lộ lên trên nó.
 */
function useStuckDayHeaders(ref, transactions) {
  useEffect(() => {
    const headers = [...(ref.current?.querySelectorAll('.txn-day__header') || [])];
    if (!headers.length || typeof IntersectionObserver === 'undefined') return undefined;
    const top = parseFloat(getComputedStyle(headers[0]).top) || 0;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const stuck = entry.intersectionRatio < 1 && entry.boundingClientRect.top <= top + 1;
        if (stuck) entry.target.dataset.stuck = '';
        else delete entry.target.dataset.stuck;
      }
    }, { rootMargin: `-${Math.ceil(top) + 1}px 0px 0px 0px`, threshold: [0, 1] });
    headers.forEach((header) => observer.observe(header));
    return () => observer.disconnect();
  }, [ref, transactions]);
}

/** History: transactions grouped by day, each day with its net total, built on the shared row. */
function LedgerDays({ transactions, onEdit, onManage, parties }) {
  const { t, label, lang } = useTranslation();
  const tableRef = useRef(null);
  useStuckDayHeaders(tableRef, transactions);
  const groups = [];
  for (const transaction of transactions) {
    const last = groups[groups.length - 1];
    if (last && last.date === transaction.date) last.rows.push(transaction);
    else groups.push({ date: transaction.date, rows: [transaction] });
  }
  const signed = (value) => `${value < 0 ? '−' : value > 0 ? '+' : ''}${formatCurrency(Math.abs(value))}`;
  const netOf = (rows) => rows.reduce((sum, row) => (row.type === 'income' ? sum + (Number(row.amount) || 0)
    : row.type === 'expense' ? sum - transactionTotal(row) : sum), 0);

  return <div className="transaction-ledger-table" ref={tableRef}>
    {groups.map((group) => {
      const relative = formatRelativeDate(group.date, { locale: lang });
      const short = formatDate(group.date, 'short', { locale: lang });
      return <section className="txn-day" key={group.date} aria-label={relative === short ? short : `${relative}, ${short}`}>
        <h2 className="txn-day__header">
          <span><time dateTime={group.date}>{relative === short ? short : <><span>{relative}</span><span aria-hidden="true"> · </span><span>{short}</span></>}</time></span>
          <span className="txn-day__total">{signed(netOf(group.rows))}</span>
        </h2>
        {group.rows.map((transaction) => {
          const isWalletCreation = transaction.type === 'wallet_created';
          const locked = Boolean(isWalletCreation || transaction.systemGenerated || transaction.jarId || transaction.installmentId);
          const source = transaction.jarId ? 'jars' : transaction.installmentId ? 'recurring' : null;
          const action = locked ? (source && onManage ? () => onManage(source) : null) : () => onEdit(transaction);
          const amount = transaction.type === 'expense' ? transactionTotal(transaction) : Number(transaction.amount) || 0;
          const route = parties.jarRoute(transaction)
            || (transaction.toWalletId ? [parties.wallet(transaction.walletId), parties.wallet(transaction.toWalletId)] : null);
          const place = route ? route.join(' → ') : parties.wallet(transaction.walletId, transaction.walletName);
          const tone = isWalletCreation ? 'neutral' : transaction.type;
          const isJar = isJarTransaction(transaction);
          const shown = splitTitle(transaction, lang);
          const lockedNote = locked && !isWalletCreation && t(transaction.jarId ? 'history.lockedJar'
            : transaction.installmentId ? 'history.lockedRecurring' : 'history.lockedGeneric');
          return <TransactionItem
            key={transaction.id}
            className={`transaction-ledger-row${isJar || shown.kind ? ' has-split-title' : ''}`}
            tone={tone}
            icon={isWalletCreation ? <WalletOutlineIcon size={19} /> : isJar ? <JarOutlineIcon size={18} /> : undefined}
            markName={transaction.category || transaction.type}
            title={shown.title || label(transaction.category)}
            hint={transaction.desc}
            meta={[shown.kind, isJar ? null : label(transaction.category), place]}
            extra={<>
              {Number(transaction.fee) > 0 && <small className="txn-item__note">{t('history.fee', { amount: formatCurrency(transaction.fee) })}</small>}
              {lockedNote && <small className="txn-item__note">{lockedNote}</small>}
            </>}
            amount={isWalletCreation
              ? <span className="txn-item__amount"><small>{t('history.openingBalance')}</small><strong>{formatCurrency(transaction.initialBalance)}</strong></span>
              : <strong className={`txn-item__amount is-${transaction.type}`}>
                {transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '−' : '↔ '}{formatCurrency(amount)}
              </strong>}
            onOpen={action || undefined}
          />;
        })}
      </section>;
    })}
  </div>;
}
