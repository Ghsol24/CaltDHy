import React from 'react';
import { formatCurrency, formatPercent } from '../../utils/formatters';
import { WalletOutlineIcon } from '../../components/ui/WalletOutlineIcon';
import { WALLET_TYPE_LABELS } from './wallets/walletLabels';
import { Icon } from '../../components/ui/AppIcons';

// Cột phải (35%) của tab Tổng quan: ví và tài khoản (ví số dư 0 thu gọn) cùng thẻ trạng thái
// chi trả các khoản định kỳ trong tháng.
export function PlanOverviewSideColumn({
  copy,
  wallets,
  isWalletsLoading,
  totalAssets,
  primaryWallets,
  zeroWallets,
  topShareWallet,
  zeroPreviewText,
  coverageStatus,
  onOpenTab,
  onAddWallet,
}) {
  return (
    <div className="plan-col-side">
      {/* Card C: Wallets & Accounts */}
      <section className="plan-column-card">
        <div className="column-card-header">
          <h2 className="column-card-title">Ví & Tài khoản</h2>
          <button
            type="button"
            className="column-card-view-all"
            onClick={() => onOpenTab('wallets')}
          >
            <span>Xem tất cả</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>

        <div className="column-card-body">
          {isWalletsLoading && wallets.length === 0 ? (
            <div className="column-empty-state">
              <span className="spinner spinner--box" />
              <p>Đang tải danh sách ví...</p>
            </div>
          ) : primaryWallets.length === 0 ? (
            <div className="column-empty-state">
              <span className="empty-emoji empty-emoji--layout" aria-hidden="true">
                <WalletOutlineIcon type="credit" size={28} color="currentColor" />
              </span>
              <p>Chưa có tài khoản nào.</p>
            </div>
          ) : (
            <>
              {/* Balance allocation bar */}
              {totalAssets > 0 && topShareWallet && (
                <div className="plan-wallet-alloc">
                  <div className="plan-wallet-alloc-meta">
                    <span>{copy.balanceAllocation}</span>
                    <strong>
                      {topShareWallet.name}{' '}
                      {formatPercent((Number(topShareWallet.currentBalance) / totalAssets) * 100)}
                    </strong>
                  </div>
                  <div className="plan-wallet-alloc-track" aria-hidden="true">
                    {primaryWallets
                      .filter((w) => Number(w.currentBalance) > 0)
                      .map((w, index) => (
                        <span
                          key={w.id}
                          className={`plan-wallet-alloc-seg seg-${Math.min(index, 3)}`}
                          style={{ '--seg-width': `${Math.max(4, (Number(w.currentBalance) / totalAssets) * 100)}%` }}
                        />
                      ))}
                  </div>
                </div>
              )}

              {/* Active wallets flat rows */}
              <div className="plan-flat-list">
                {primaryWallets.map((w) => {
                  const typeLabel = WALLET_TYPE_LABELS[w.type] || 'Ví';
                  const balance = Number(w.currentBalance ?? w.initialBalance ?? 0);
                  const isNegative = balance < 0;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className="plan-wallet-row"
                      onClick={() => onOpenTab('wallets')}
                    >
                      <span className={`plan-row-icon ${w.isDefault ? 'is-brand' : ''}`} aria-hidden="true">
                        <WalletOutlineIcon type={w.type} size={17} color="currentColor" />
                      </span>
                      <span className="wallet-meta-info">
                        <strong className="wallet-name-text" title={w.name}>{w.name}</strong>
                        <span className="wallet-type-text">
                          {typeLabel}
                          {w.isDefault && (
                            <span className="wallet-default-inline">
                              <span aria-hidden="true"> · </span>
                              <span>Mặc định</span>
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="item-box-right">
                        <strong className={`wallet-amount-val ${isNegative ? 'is-negative' : ''}`}>
                          {formatCurrency(balance)}
                        </strong>
                        {!w.isDefault && totalAssets > 0 && balance > 0 && (
                          <span className="wallet-share-note">
                            {formatPercent((balance / totalAssets) * 100)}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Native <details> disclosure for zero-balance wallets (content-first-noise-reduction) */}
              {zeroWallets.length > 0 && (
                <details className="plan-zero-wallets">
                  <summary className="plan-zero-wallets-summary">
                    <span className="plan-zero-wallets-label">
                      <strong>{copy.zeroWalletsSummary(zeroWallets.length)}</strong>{' '}
                      <span className="plan-zero-wallets-preview">{copy.zeroWalletsPreview(zeroPreviewText)}</span>
                    </span>
                    <Icon
                      name="chevronDownAlt"
                      className="plan-zero-wallets-chevron"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </summary>
                  <div className="plan-zero-wallets-list">
                    {zeroWallets.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className="plan-wallet-row plan-wallet-row--zero"
                        onClick={() => onOpenTab('wallets')}
                      >
                        <span className="plan-row-icon" aria-hidden="true">
                          <WalletOutlineIcon type={w.type} size={16} color="currentColor" />
                        </span>
                        <span className="wallet-meta-info">
                          <strong className="wallet-name-text" title={w.name}>{w.name}</strong>
                          <span className="wallet-type-text">{WALLET_TYPE_LABELS[w.type] || 'Ví'}</span>
                        </span>
                        <span className="wallet-amount-val is-zero">{formatCurrency(0)}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </div>

        {!(isWalletsLoading && wallets.length === 0) && primaryWallets.length === 0 && (
          <div className="column-card-footer">
            <button
              type="button"
              className="column-footer-action-btn"
              onClick={onAddWallet}
            >
              <span>+ Thêm ví / tài khoản</span>
            </button>
          </div>
        )}
      </section>

      {/* Card D: Recurring Coverage Context Card */}
      <aside className={`plan-side-status-card is-${coverageStatus.tone}`} aria-label={coverageStatus.title}>
        <span className="plan-side-status-icon" aria-hidden="true">
          <Icon
            name={coverageStatus.icon}
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </span>
        <div className="plan-side-status-copy">
          <strong className="plan-side-status-title">{coverageStatus.title}</strong>
          <p className="plan-side-status-body">{coverageStatus.body}</p>
        </div>
      </aside>
    </div>
  );
}
