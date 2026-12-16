import React from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { formatCurrency, formatPercent } from '../../../utils/formatters';
import { formatChangePercent } from '../../../utils/compactFormatters';
import { useTranslation } from '../../../i18n/useTranslation';

// The only place the four headline figures appear on the page (the report block keeps
// its own copy for printing only), each with the comparison against the previous month.
function comparison(t, current, previous, previousMonth) {
  if (previous > 0) {
    return t('analytics.kpi.vsMonth', { change: formatChangePercent(((current - previous) / previous) * 100), month: previousMonth });
  }
  return current > 0 ? t('analytics.kpi.noPrevious', { month: previousMonth }) : t('analytics.kpi.none');
}

export function AnalyticsKpiGrid({ monthData, previousData, previousMonth }) {
  const { t } = useTranslation();
  return (
    <div className="analytics-kpi-grid">
      {/* Card 1: Tổng thu nhập */}
      <div className="analytics-kpi-card card-income">
        <div className="kpi-card-header">
          <span className="kpi-card-label">Tổng thu nhập</span>
          <div className="kpi-icon-badge badge-income" aria-hidden="true">
            <Icon name="trendingUp" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </div>
        </div>
        <div className="kpi-card-amount text-success">
          {formatCurrency(monthData.income)}
        </div>
        <div className="kpi-card-meta">
          <span>{comparison(t, monthData.income, previousData.income, previousMonth)}</span>
        </div>
      </div>
    
      {/* Card 2: Tổng chi tiêu */}
      <div className="analytics-kpi-card card-expense">
        <div className="kpi-card-header">
          <span className="kpi-card-label">Tổng chi tiêu</span>
          <div className="kpi-icon-badge badge-expense" aria-hidden="true">
            <Icon name="trendingDown" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </div>
        </div>
        <div className={`kpi-card-amount ${monthData.expense > 0 ? '' : 'text-muted'}`}>
          {formatCurrency(monthData.expense)}
        </div>
        <div className="kpi-card-meta">
          <span>{comparison(t, monthData.expense, previousData.expense, previousMonth)}</span>
        </div>
      </div>
    
      {/* Card 3: Dòng tiền thuần */}
      <div className="analytics-kpi-card card-net">
        <div className="kpi-card-header">
          <span className="kpi-card-label">Dòng tiền thuần</span>
          <div className="kpi-icon-badge badge-net" aria-hidden="true">
            <Icon name="swapHorizontal" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </div>
        </div>
        <div className={`kpi-card-amount ${monthData.net > 0 ? 'text-success' : (monthData.net < 0 ? 'text-danger' : 'text-muted')}`}>
          {formatCurrency(monthData.net)}
        </div>
        <div className="kpi-card-meta">
          <span className={`kpi-status-pill ${monthData.net > 0 ? 'pill-positive' : (monthData.net < 0 ? 'pill-danger' : 'pill-neutral')}`}>
            {t(monthData.net > 0 ? 'analytics.kpi.surplus' : (monthData.net < 0 ? 'analytics.kpi.deficit' : 'analytics.kpi.balanced'))}
          </span>
        </div>
      </div>
    
      {/* Card 4: Tỷ lệ tiết kiệm */}
      <div className="analytics-kpi-card card-savings">
        <div className="kpi-card-header">
          <span className="kpi-card-label">Tỷ lệ tiết kiệm</span>
          <div className="kpi-icon-badge badge-savings" aria-hidden="true">
            <Icon name="heart" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </div>
        </div>
        <div className={`kpi-card-amount ${
          monthData.income <= 0
            ? 'text-muted'
            : monthData.savingsRate >= 20
            ? 'text-success'
            : monthData.savingsRate >= 0
            ? 'text-warning'
            : 'text-danger'
        }`}>
          {monthData.income > 0 ? formatPercent(monthData.savingsRate) : '0%'}
        </div>
        <div className="kpi-card-meta">
          <span className={`kpi-status-pill ${
            monthData.income <= 0
              ? 'pill-neutral'
              : monthData.savingsRate >= 20
              ? 'pill-positive'
              : monthData.savingsRate >= 0
              ? 'pill-warning'
              : 'pill-danger'
          }`}>
            {monthData.income <= 0
              ? 'Chưa có dữ liệu'
              : monthData.savingsRate >= 20
              ? 'Mục tiêu ≥ 20%'
              : monthData.savingsRate >= 0
              ? 'Dưới mục tiêu 20%'
              : 'Chi vượt thu'}
          </span>
        </div>
      </div>
    </div>
  );
}
