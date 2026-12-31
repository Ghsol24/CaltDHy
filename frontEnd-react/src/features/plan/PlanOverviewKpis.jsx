import React from 'react';
import { BUDGET_WARN_PERCENT, limitMark } from '../../utils/financeMath';
import { formatCurrency } from '../../utils/formatters';
import { Icon } from '../../components/ui/AppIcons';

// Dải ba chỉ số đầu tab Tổng quan: tổng số dư ví, ngân sách tháng này, chi định kỳ mỗi tháng.
export function PlanOverviewKpis({
  copy,
  wallets,
  activeWallets,
  totalAssets,
  positiveWalletsCount,
  currentMonthNum,
  hasAnyBudgetLimit,
  isOverBudget,
  totalBudgetRemaining,
  totalBudgetLimit,
  budgetBarTone,
  budgetUsagePercent,
  monthlyEstimatedCost,
  activeInstallments,
  paidRecurringCount,
  unpaidRecurringCount,
}) {
  const limitAt = limitMark(budgetUsagePercent, 100);
  return (
    <section className="plan-metrics-grid" aria-label={copy.metricsRegion}>
      {/* Metric 1: Wallets */}
      <div className="plan-metric-card">
        <div className="metric-titles">
          <span className="plan-metric-label">Tổng số dư các ví</span>
          <strong className="plan-metric-value">{formatCurrency(totalAssets)}</strong>
        </div>
        <div className="metric-card-bottom-row">
          <span className="metric-sub-left">
            {positiveWalletsCount > 0
              ? copy.walletsSummary(wallets.length, positiveWalletsCount)
              : copy.walletsActiveSummary(wallets.length, activeWallets.length)}
          </span>
        </div>
      </div>

      {/* Metric 2: Monthly Budget */}
      <div className="plan-metric-card">
        <div className="metric-titles">
          <span className="plan-metric-label">{copy.budgetMonthTitle(currentMonthNum)}</span>
          <strong className={`plan-metric-value ${!hasAnyBudgetLimit ? 'is-unset' : isOverBudget ? 'text-danger' : ''}`}>
            {hasAnyBudgetLimit
              ? isOverBudget
                ? `${copy.overBudgetPrefix}${formatCurrency(Math.abs(totalBudgetRemaining))}`
                : formatCurrency(totalBudgetRemaining)
              : copy.unsetBudget}
          </strong>
        </div>
        <div className="metric-card-bottom-row">
          {hasAnyBudgetLimit && totalBudgetLimit > 0 ? (
            <span className="metric-budget-progress">
              <span className="metric-mini-track" aria-hidden="true">
                <span
                  className={`metric-mini-fill ${limitAt ? 'limit-over' : budgetBarTone}`}
                  style={{ '--metric-mini-fill-width': `${Math.min(100, Math.round(budgetUsagePercent))}%`, '--limit-at': limitAt }}
                />
              </span>
              <span className={`metric-sub-trend ${budgetUsagePercent >= 100 ? 'trend-down' : budgetUsagePercent >= BUDGET_WARN_PERCENT ? 'plan-trend-warning' : 'trend-positive'}`}>
                {Math.round(budgetUsagePercent)}% <span className="trend-note">{copy.usedLabel}</span>
              </span>
            </span>
          ) : (
            <span className="metric-sub-left">{copy.unsetBudget}</span>
          )}
        </div>
      </div>

      {/* Metric 3: Recurring */}
      <div className="plan-metric-card">
        <div className="metric-titles">
          <span className="plan-metric-label">
            <span className="plan-wide-copy">{copy.recurringTitle}</span>
            <span className="plan-mobile-copy">{copy.recurringTitleShort}</span>
          </span>
          <strong className="plan-metric-value">
            {`~${formatCurrency(Math.round(monthlyEstimatedCost))}`}
            <span className="plan-metric-unit plan-wide-copy"> / tháng</span>
          </strong>
        </div>
        <div className="metric-card-bottom-row">
          {activeInstallments.length === 0 ? (
            <span className="metric-sub-left">{copy.recurringNone}</span>
          ) : unpaidRecurringCount === 0 && paidRecurringCount === 0 ? (
            <span className="metric-sub-left">{copy.recurringNoneDue(currentMonthNum)}</span>
          ) : unpaidRecurringCount === 0 ? (
            <span className="metric-sub-trend trend-positive">
              <Icon name="check" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              <span>{copy.recurringPaidAll(paidRecurringCount)}</span>
            </span>
          ) : (
            <span className="metric-sub-left">
              {copy.recurringPending(unpaidRecurringCount, activeInstallments.length)}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
