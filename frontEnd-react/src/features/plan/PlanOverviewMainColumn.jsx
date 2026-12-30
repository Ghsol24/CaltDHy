import React from 'react';
import { CategoryMark } from '../../components/ui/CategoryMark';
import { BUDGET_WARN_PERCENT, limitMark } from '../../utils/financeMath';
import { formatCurrency, formatPercent, getRecurringTier, getCalendarDateParts } from '../../utils/formatters';
import { RefreshOutlineIcon } from '../../utils/categoryIcons';
import { NavIcon } from '../../components/ui/NavIcons';
import { Icon } from '../../components/ui/AppIcons';

// Cột trái (65%) của tab Tổng quan: ngân sách tháng này và các khoản định kỳ sắp tới.
export function PlanOverviewMainColumn({
  copy,
  label,
  currentMonthStr,
  currentMonthNum,
  isTxnsLoading,
  isJarsLoading,
  hasAnyBudgetLimit,
  topBudgetCategories,
  topInstallments,
  onOpenTab,
  onAddBudget,
  onAddRecurring,
}) {
  return (
    <div className="plan-col-main">
      {/* Card A: Monthly Budgets — flat hairline rows */}
      <section className="plan-column-card">
        <div className="column-card-header">
          <h2 className="column-card-title">{copy.budgetMonthTitle(currentMonthNum)}</h2>
          <button
            type="button"
            className="column-card-view-all"
            onClick={() => onOpenTab('budgets')}
          >
            <span>Xem tất cả</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>

        <div className="column-card-body">
          {isTxnsLoading && topBudgetCategories.length === 0 ? (
            <div className="column-empty-state">
              <span className="spinner spinner--box" />
              <p>Đang tải dữ liệu ngân sách...</p>
            </div>
          ) : topBudgetCategories.length === 0 || !hasAnyBudgetLimit ? (
            <div className="column-empty-state">
              <span className="empty-emoji empty-emoji--layout" aria-hidden="true">
                <NavIcon name="budgets" size={28} />
              </span>
              <p>Chưa có ngân sách nào được thiết lập trong tháng này.</p>
            </div>
          ) : (
            <div className="plan-flat-list">
              {topBudgetCategories.map((cat) => {
                const percent = cat.hasLimit ? cat.percent : 0;
                const isDanger = percent >= 100;
                const isWarning = percent >= BUDGET_WARN_PERCENT && percent < 100;
                const barWidth = Math.min(100, percent);
                const limitAt = limitMark(cat.spent, cat.limit);

                return (
                  <button
                    key={cat.category}
                    type="button"
                    className="plan-budget-row"
                    onClick={() => onOpenTab('budgets')}
                  >
                    <span className="plan-budget-cat">
                      <span className="plan-row-icon" aria-hidden="true">
                        <CategoryMark name={cat.category} size={16} />
                      </span>
                      <strong className="budget-item-name" title={label(cat.category)}>
                        {label(cat.category)}
                      </strong>
                    </span>

                    <span className="plan-budget-track-wrap" aria-hidden="true">
                      {cat.hasLimit && (
                        <span className="budget-mini-track">
                          <span
                            className={`budget-mini-fill ${
                              limitAt ? 'limit-over' : percent >= BUDGET_WARN_PERCENT ? 'fill-warning' : 'fill-brand'
                            } budget-mini-fill--box`}
                            style={{ '--budget-mini-fill-width': `${barWidth}%`, '--limit-at': limitAt }}
                          />
                        </span>
                      )}
                    </span>

                    <span className="budget-item-amounts">
                      <strong>{formatCurrency(cat.spent)}</strong>
                      {cat.hasLimit && (
                        <span className="budget-item-limit"> / {formatCurrency(cat.limit)}</span>
                      )}
                    </span>

                    <span className="plan-budget-pill-col">
                      {cat.hasLimit && (
                        <span className={`budget-percent-pill ${isDanger ? 'pill-danger' : isWarning ? 'pill-warning' : 'pill-brand'}`}>
                          {formatPercent(percent)}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {!isTxnsLoading && (topBudgetCategories.length === 0 || !hasAnyBudgetLimit) && (
          <div className="column-card-footer">
            <button
              type="button"
              className="column-footer-action-btn"
              onClick={onAddBudget}
            >
              <span>+ Thiết lập ngân sách</span>
            </button>
          </div>
        )}
      </section>

      {/* Card B: Monthly Recurring — spacious horizontal tiles (no truncation, no fake 3-dots) */}
      <section className="plan-column-card">
        <div className="column-card-header">
          <h2 className="column-card-title">{copy.recurringMonthTitle(currentMonthNum)}</h2>
          <button
            type="button"
            className="column-card-view-all"
            onClick={() => onOpenTab('recurring')}
          >
            <span>Xem tất cả</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>

        <div className="column-card-body">
          {isJarsLoading && topInstallments.length === 0 ? (
            <div className="column-empty-state">
              <span className="spinner spinner--box" />
              <p>Đang tải danh sách định kỳ...</p>
            </div>
          ) : topInstallments.length === 0 ? (
            <div className="column-empty-state">
              <span className="empty-emoji empty-emoji--layout" aria-hidden="true">
                <RefreshOutlineIcon size={28} color="currentColor" />
              </span>
              <p>Bạn chưa theo dõi khoản định kỳ nào.</p>
            </div>
          ) : (
            <div className="plan-rec-grid">
              {topInstallments.map((item) => {
                const tierInfo = getRecurringTier(item, currentMonthStr);
                const dateParts = getCalendarDateParts(item.nextDueDate);
                const cycleSuffix = item.cycle === 'yearly' ? '/ năm' : item.cycle === 'quarterly' ? '/ quý' : '/ tháng';

                return (
                  <button
                    key={item.id}
                    type="button"
                    className="plan-rec-tile"
                    onClick={() => onOpenTab('recurring')}
                  >
                    <span className="plan-rec-tile-top">
                      <span className={`plan-rec-date-chip is-${tierInfo.tier}`}>
                        {dateParts.weekdayShort} · {dateParts.day}
                      </span>
                      <span className={`recurring-pill-badge pill-${tierInfo.tier}`}>
                        {tierInfo.tier === 'paid' && (
                          <Icon name="check" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="plan-icon-gap" />
                        )}
                        {tierInfo.shortText}
                      </span>
                    </span>

                    <strong className="plan-rec-name" title={item.name}>{item.name}</strong>
                    <span className="plan-rec-amount">
                      {formatCurrency(item.amount)} {cycleSuffix}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {!(isJarsLoading && topInstallments.length === 0) && topInstallments.length === 0 && (
          <div className="column-card-footer">
            <button
              type="button"
              className="column-footer-action-btn"
              onClick={onAddRecurring}
            >
              <span>+ Thêm khoản định kỳ</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
