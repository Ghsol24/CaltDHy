import React from 'react';
import { TransactionItem } from '../../transactions/TransactionItem';
import { useWalletStore } from '../../../stores/useWalletStore';
import { useJarStore } from '../../../stores/useJarStore';
import { isJarTransaction, splitTitle, transactionParties } from '../../../utils/transactionTitle';
import { isLockedTransaction } from '../../transactions/useDeleteTransaction';
import { Icon, JarOutlineIcon } from '../../../components/ui/AppIcons';
import { formatCurrency, formatRelativeDate } from '../../../utils/formatters';
import { useTranslation } from '../../../i18n/useTranslation';
import { walletDelta } from './walletDetailData';

/**
 * Danh sách giao dịch gọn trong khung chi tiết ví (đợt 15d), cùng dòng với "Giao dịch gần đây"
 * ở Trang chủ. Có `walletId`: số tiền mang dấu theo ví đó (chuyển đi là −, nhận về là +).
 * Không có: số tiền như ở Lịch sử (chuyển giữa các ví không mang dấu).
 */
export function WalletTxnList({ transactions, walletId, walletMap, onOpen }) {
  const { t, label, lang } = useTranslation();
  const archivedWallets = useWalletStore((state) => state.archivedWallets);
  const jars = useJarStore((state) => state.jars);
  const parties = transactionParties({ wallets: Object.values(walletMap), archivedWallets, jars, lang });

  return (
    <div className="wallet-pane-txns">
      {transactions.map((tx, index) => {
        const isTransfer = tx.type === 'transfer';
        const isLocked = isLockedTransaction(tx);
        const isJar = isJarTransaction(tx);
        const [fromName, toName] = parties.jarRoute(tx)
          || [parties.wallet(tx.walletId), isTransfer ? parties.wallet(tx.toWalletId) : ''];

        let signed;
        if (walletId) signed = walletDelta(tx, walletId);
        else if (tx.type === 'income') signed = Number(tx.amount) || 0;
        else if (tx.type === 'expense') signed = -((Number(tx.amount) || 0) + (Number(tx.fee) || 0));
        else signed = null;

        const amountText = signed === null
          ? `⇄ ${formatCurrency(tx.amount)}`
          : `${signed >= 0 ? '+' : '−'}${formatCurrency(Math.abs(signed))}`;
        const tone = isTransfer ? 'transfer' : tx.type === 'income' ? 'income' : 'expense';

        let direction = null;
        if (isTransfer) {
          if (!walletId) direction = `${fromName} → ${toName}`;
          else direction = tx.walletId === walletId ? `Chuyển đến ${toName}` : `Nhận từ ${fromName}`;
        }
        const shown = splitTitle(tx, lang);
        const title = shown.title || direction || label(tx.category);
        const meta = isTransfer
          ? [tx.desc ? direction : label(tx.category || 'Chuyển tiền'), formatRelativeDate(tx.date)]
          : [shown.kind, label(tx.category), walletId ? null : parties.wallet(tx.walletId, tx.walletName), formatRelativeDate(tx.date)];

        return (
          <TransactionItem
            key={tx.id || index}
            icon={isJar ? <JarOutlineIcon size={18} /> : undefined}
            markName={isTransfer ? 'transfer' : tx.category}
            tone={tone}
            className={isJar || shown.kind ? 'has-split-title' : ''}
            title={title}
            hint={tx.desc}
            meta={meta}
            amount={<span className={`txn-item__amount is-${tone}`}>{amountText}</span>}
            onOpen={isLocked ? undefined : () => onOpen(tx)}
            ariaLabel={t('home.transactionAria', { name: title, amount: amountText })}
            lockedHint={isLocked && (isJar || tx.installmentId) ? (
              <span className="txn-item__locked wallet-pane-locked" title={t(isJar ? 'home.jarLocked' : 'home.recurringLocked')}>
                <Icon name="lock" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <span>{t(isJar ? 'nav.jarShort' : 'nav.recurring')}</span>
              </span>
            ) : undefined}
          />
        );
      })}
    </div>
  );
}
