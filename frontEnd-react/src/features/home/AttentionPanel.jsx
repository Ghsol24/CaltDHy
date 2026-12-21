import React from 'react';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useJarStore } from '../../stores/useJarStore';
import { BUDGET_WARN_PERCENT, calculateMonthlyStats, getBudgetStatus } from '../../utils/financeMath';
import { formatCurrency, getLocalMonthString, getDueStatus } from '../../utils/formatters';
import { isInstallmentEnded, isRecurringIncome } from '../../utils/installmentTerm';
import { useTranslation } from '../../i18n/useTranslation';
import { HomeOnboardingCard } from './HomeOnboardingCard';
import { useHomeOnboarding } from './useHomeOnboarding';

export const AttentionPanel = React.memo(function AttentionPanel() {
  const navigateTo = useSpendingStore((s) => s.navigateTo);
  const { t, label } = useTranslation();
  const transactions = useTransactionStore((s) => s.transactions);
  const budgets = useTransactionStore((s) => s.budgets);
  const jars = useJarStore((s) => s.jars);
  const onboarding = useHomeOnboarding();

  const currentMonthPrefix = getLocalMonthString();

  // Memoize all expensive aggregate metrics
  const {
    monthlyStats,
    categoryStatusList,
    hasBudgets,
    hasTransactions,
    totalLimit,
    totalBudgetSpent,
    topCategories,
    moreOverCount,
    topJar,
    needsAttention,
    jarsCount
  } = React.useMemo(() => {
    const stats = calculateMonthlyStats(transactions, currentMonthPrefix);


    const catList = [];
    if (budgets && typeof budgets === 'object') {
      Object.entries(budgets).forEach(([category, limit]) => {
        const numLimit = Number(limit) || 0;
        if (numLimit > 0) {
          const spent = stats.byCategory[category] || 0;
          const status = getBudgetStatus(spent, numLimit);
          catList.push({
            category,
            spent,
            limit: numLimit,
            percent: status.percent,
            remaining: status.remaining,
            status: status.status
          });
        }
      });
    }

    catList.sort((a, b) => b.spent - a.spent);

    const hasB = catList.length > 0;
    const hasT = (transactions || []).some(
      (t) => (t.date || '').slice(0, 7) === currentMonthPrefix
    );
    const totLimit = catList.reduce((acc, c) => acc + c.limit, 0);
    const totSpent = catList.reduce((acc, c) => acc + c.spent, 0);
    // Danh mục vượt hạn mức lên trước, rồi tới danh mục sắp chạm, cuối cùng mới theo số đã chi:
    // cảnh báo nằm ngay ở dòng ngân sách, không có thẻ riêng lặp lại.
    const rank = (item) => (item.percent >= 100 ? 0 : item.percent >= BUDGET_WARN_PERCENT ? 1 : 2);
    const overCount = catList.filter((item) => rank(item) === 0).length;
    const topCats = [...catList].sort((a, b) => rank(a) - rank(b) || b.spent - a.spent)
      .slice(0, Math.min(3, Math.max(2, overCount)));
    const tj = jars && jars.length > 0 ? jars[0] : null;

    return {
      monthlyStats: stats,
      categoryStatusList: catList,
      hasBudgets: hasB,
      hasTransactions: hasT,
      totalLimit: totLimit,
      totalBudgetSpent: totSpent,
      topCategories: topCats,
      moreOverCount: Math.max(0, overCount - topCats.length),
      topJar: tj,
      needsAttention: catList.some((item) => rank(item) < 2),
      jarsCount: (jars || []).length
    };
  }, [transactions, budgets, jars, currentMonthPrefix]);

  const handleGoToBudgets = () => {
    navigateTo('plan', 'budgets');
  };

  const handleGoToJars = () => {
    navigateTo('jars');
  };

  // Dynamic context-aware Callout Card configuration
  const netCashFlow = monthlyStats.income - monthlyStats.expense;
  let calloutConfig = {
    title: 'Kế hoạch chi tiêu đang rất ổn',
    body: 'Bạn đang chi tiêu hoàn toàn trong tầm kiểm soát an toàn của tháng.',
    ctaText: 'Xem ngân sách',
    ctaAction: handleGoToBudgets,
    cardClass: 'is-info'
  };

  if (!hasBudgets && !hasTransactions) {
    calloutConfig = {
      title: 'Chưa thiết lập kế hoạch ngân sách',
      isSetupNudge: true,
      body: 'Hãy đặt hạn mức chi tiêu cho các danh mục để CaltDHy đồng hành giúp bạn kiểm soát dòng tiền hiệu quả nhất.',
      ctaText: 'Thiết lập ngân sách ngay',
      ctaAction: handleGoToBudgets,
      cardClass: 'is-info'
    };
  } else if (hasBudgets && !hasTransactions) {
    calloutConfig = {
      title: 'Kế hoạch tháng đã sẵn sàng',
      isSetupNudge: true,
      body: `Bạn đã phân bổ ${formatCurrency(totalLimit)} ngân sách cho ${categoryStatusList.length} danh mục. Hãy ghi giao dịch khi phát sinh chi tiêu.`,
      ctaText: 'Xem chi tiết ngân sách',
      ctaAction: handleGoToBudgets,
      cardClass: 'is-info'
    };
  } else if (!hasBudgets && monthlyStats.expense > 0) {
    calloutConfig = {
      title: 'Nên đặt hạn mức chi tiêu',
      isSetupNudge: true,
      body: `Bạn đã chi tiêu ${formatCurrency(monthlyStats.expense)} trong tháng này. Đặt ngân sách giúp bạn chủ động kiểm soát chi tiêu tốt hơn.`,
      ctaText: 'Tạo ngân sách ngay',
      ctaAction: handleGoToBudgets,
      cardClass: 'is-warning'
    };
  } else if (!hasBudgets) {
    // Income only, no limits yet: still a "set up" nudge, not "your plan looks fine".
    calloutConfig = {
      title: 'Chưa thiết lập kế hoạch ngân sách',
      isSetupNudge: true,
      body: 'Hãy đặt hạn mức chi tiêu cho các danh mục để CaltDHy đồng hành giúp bạn kiểm soát dòng tiền hiệu quả nhất.',
      ctaText: 'Thiết lập ngân sách ngay',
      ctaAction: handleGoToBudgets,
      cardClass: 'is-info'
    };
  } else if (netCashFlow > 0 && monthlyStats.income > monthlyStats.expense * 1.5 && jarsCount > 0) {
    calloutConfig = {
      title: `Tháng này dư ${formatCurrency(netCashFlow)}`,
      body: 'Có thể chuyển một phần vào hũ tiết kiệm để sớm đạt mục tiêu.',
      ctaText: 'Tích luỹ vào hũ tiết kiệm',
      ctaAction: handleGoToJars,
      cardClass: 'is-success'
    };
  } else if (hasBudgets && monthlyStats.expense > 0) {
    const usedPct = totalLimit > 0 ? Math.round((totalBudgetSpent / totalLimit) * 100) : 0;
    calloutConfig = {
      title: `Đã dùng ${usedPct}% tổng ngân sách`,
      body: 'Chưa có danh mục nào vượt hạn mức.',
      ctaText: 'Xem ngân sách',
      ctaAction: handleGoToBudgets,
      cardClass: 'is-success'
    };
  }

  // Thẻ 3 bước đang hiện thì nó đã nói "đặt hạn mức / ghi giao dịch": bỏ lời nhắc trùng ý ở đây.
  const showOnboarding = onboarding.visible;
  // Có danh mục vượt / sắp chạm hạn mức thì dòng ngân sách bên dưới đã nói rồi, không thêm thẻ nào.
  const hideCallout = needsAttention || (showOnboarding && calloutConfig.isSetupNudge);

  const callout = hideCallout ? null : (
    <div className={`home-callout-warning-card ${calloutConfig.cardClass}`}>
      <h2 className="home-callout-title">
        {calloutConfig.title}
      </h2>
      <p className="home-callout-body">
        {calloutConfig.body}
      </p>
      <button
        type="button"
        className="home-callout-link-btn"
        onClick={calloutConfig.ctaAction}
      >
        <span>{calloutConfig.ctaText}</span>
        <span aria-hidden="true"> →</span>
      </button>
    </div>
  );

  // With no limits and no jars, the callout above already asks the user to set a
  // budget; a second empty "plan" card saying the same thing is left out.
  const planIsEmpty = topCategories.length === 0 && !topJar;

  return (
    <aside className="home-sidebar-panel" aria-label="Bảng kế hoạch và cảnh báo">
      {showOnboarding && (
        <HomeOnboardingCard
          steps={onboarding.steps}
          doneCount={onboarding.doneCount}
          onDismiss={onboarding.dismiss}
        />
      )}
      {callout}

      {!planIsEmpty && (
      <div className="home-plan-card">
        <h2 className="home-plan-card-title">Kế hoạch tháng này</h2>

        {topCategories.length > 0 && (
          <div className="home-plan-group">
            <h3 className="home-plan-group-title">Ngân sách</h3>
            <div className="home-plan-items-list">
              {topCategories.map((item, idx) => {
                const isWarning = item.percent >= BUDGET_WARN_PERCENT && item.percent < 100;
                const isDanger = item.percent >= 100;
                const barClass = isDanger ? 'is-danger' : isWarning ? 'is-warning' : 'is-healthy';

                return (
                  <div key={item.category || idx} className="home-plan-item">
                    <div className="home-plan-item-header">
                      <span className="home-plan-item-name">{label(item.category)}</span>
                      <span className="home-plan-item-amounts">
                        {formatCurrency(item.spent)} / {formatCurrency(item.limit)}
                      </span>
                    </div>
                    <div className="home-plan-progress-track">
                      <div
                        className={`home-plan-progress-fill ${barClass} home-plan-progress-fill--box`}
                        style={{ '--home-plan-progress-fill-width': `${Math.min(100, Math.max(4, item.percent))}%` }}
                      />
                    </div>
                    <div className={`home-plan-item-note${item.remaining < 0 ? ' is-over' : ''}`}>
                      <span>
                        {item.remaining < 0 ? t('home.budgetOver', { amount: formatCurrency(-item.remaining) })
                          : item.remaining === 0 ? t('home.budgetReached') : t('home.budgetLeft', { amount: formatCurrency(item.remaining) })}
                      </span>
                      {isDanger && (
                        <button type="button" className="home-plan-adjust" onClick={handleGoToBudgets}
                          aria-label={t('home.budgetAdjustLabel', { category: label(item.category) })}>
                          {t('home.budgetAdjust')} <span aria-hidden="true">→</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {moreOverCount > 0 && <p className="home-plan-more">{t('home.budgetMoreOver', { count: moreOverCount })}</p>}
          </div>
        )}

        {topJar && (
          <div className="home-plan-group">
            <h3 className="home-plan-group-title">Hũ</h3>
            <div className="home-plan-items-list">
              <div className="home-plan-item">
                <div className="home-plan-item-header">
                  <span className="home-plan-item-name">{topJar.name}</span>
                  <span className="home-plan-item-amounts">
                    {formatCurrency(topJar.current)} / {formatCurrency(topJar.target)}
                  </span>
                </div>
                <div className="home-plan-progress-track">
                  <div
                    className="home-plan-progress-fill is-jar home-plan-progress-fill--box"
                    style={{ '--home-plan-progress-fill-width': `${Math.min(100, Math.max(4, Math.round((Number(topJar.current) / Number(topJar.target)) * 100)))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      )}
    </aside>
  );
});

/** Two shortcuts that used to be two count-only cards: recurring items due soon and savings jars. */
export const HomeQuickLinks = React.memo(function HomeQuickLinks() {
  const navigateTo = useSpendingStore((s) => s.navigateTo);
  const jars = useJarStore((s) => s.jars);
  const installments = useJarStore((s) => s.installments);
  const currentMonthPrefix = getLocalMonthString();

  const upcomingCount = React.useMemo(() => (installments || []).filter((item) => {
    if (item.active === false || isInstallmentEnded(item) || isRecurringIncome(item)) return false;

    // 1. Đã thanh toán trong tháng hiện tại chưa
    const isPaidInMonth = Array.isArray(item.history) && item.history.some(
      (h) => h && typeof h.paidDate === 'string' && h.paidDate.startsWith(currentMonthPrefix)
    );
    if (isPaidInMonth) return false;

    // 2. Kiểm tra hạn thanh toán: đến hạn trong tháng này (hoặc quá hạn) hoặc sắp tới hạn trong 7 ngày tới
    const due = getDueStatus(item.nextDueDate);
    const dueMonth = item.nextDueDate ? String(item.nextDueDate).slice(0, 7) : '';
    const isDueThisMonth = dueMonth ? dueMonth <= currentMonthPrefix : true;

    return isDueThisMonth || due.isSoon;
  }).length, [installments, currentMonthPrefix]);
  const jarsCount = (jars || []).length;

  return (
    <div className="home-quick-links">
      <button type="button" className="home-quick-link" onClick={() => navigateTo('plan', 'recurring')}>
        <span>{upcomingCount > 0 ? `${upcomingCount} khoản định kỳ sắp đến hạn` : 'Không có khoản định kỳ sắp đến hạn'}</span>
        <span className="home-quick-link-chevron" aria-hidden="true">›</span>
      </button>
      <button type="button" className="home-quick-link" onClick={() => navigateTo('jars')}>
        <span>{jarsCount > 0 ? `${jarsCount} hũ tiết kiệm` : 'Chưa có hũ tiết kiệm'}</span>
        <span className="home-quick-link-chevron" aria-hidden="true">›</span>
      </button>
    </div>
  );
});
