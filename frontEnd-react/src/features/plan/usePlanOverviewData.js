import { useMemo } from 'react';
import { useWalletStore } from '../../stores/useWalletStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useJarStore } from '../../stores/useJarStore';
import { BUDGET_WARN_PERCENT, calculateMonthlyStats, getBudgetStatus } from '../../utils/financeMath';
import { formatCurrency, getRecurringTier, getLocalMonthString } from '../../utils/formatters';
import { isInstallmentEnded, isRecurringIncome } from '../../utils/installmentTerm';
import { summarizeRecurringMonth } from '../../utils/recurringPeriod';
import { buildPlanAlerts } from '../../utils/planAlerts';

// Số liệu của tab Tổng quan kế hoạch: ví, ngân sách tháng này, khoản định kỳ và cảnh báo.
// `copy` (getPlanCopy) dùng cho thẻ trạng thái chi trả định kỳ ở cột phải.
export function usePlanOverviewData(copy) {
  const wallets = useWalletStore((state) => state.wallets);
  const isWalletsLoading = useWalletStore((state) => state.isLoading);
  const transactions = useTransactionStore((state) => state.transactions);
  const budgets = useTransactionStore((state) => state.budgets);
  const expenseCategories = useTransactionStore((state) => state.expenseCategories);
  const isTxnsLoading = useTransactionStore((state) => state.isLoading);
  const installments = useJarStore((state) => state.installments);
  const isJarsLoading = useJarStore((state) => state.isLoading);

  // Current month calculation
  const currentMonthStr = getLocalMonthString();
  const [, currentMonthNum] = currentMonthStr.split('-').map(Number);
  const monthlyStats = calculateMonthlyStats(transactions, currentMonthStr);

  // 1. Wallets calculation + smart grouping (non-zero/default first, zero-balance collapsible)
  const activeWallets = useMemo(
    () => (wallets || []).filter((w) => !w.archived),
    [wallets]
  );

  const totalAssets = useMemo(
    () => (wallets || []).reduce((sum, w) => sum + (Number(w.currentBalance) || 0), 0),
    [wallets]
  );

  const { primaryWallets, zeroWallets, positiveWalletsCount, topShareWallet } = useMemo(() => {
    const sorted = [...activeWallets].sort((a, b) => {
      const balA = Number(a.currentBalance) || 0;
      const balB = Number(b.currentBalance) || 0;
      if (balA !== balB) return balB - balA;
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return (a.name || '').localeCompare(b.name || '');
    });
    const positive = sorted.filter((w) => (Number(w.currentBalance) || 0) > 0);
    const nonZero = sorted.filter((w) => (Number(w.currentBalance) || 0) !== 0);
    const zeros = sorted.filter((w) => (Number(w.currentBalance) || 0) === 0);

    // If at least one wallet carries a balance, spotlight active non-zero wallets and fold 0-balance ones cleanly.
    if (nonZero.length > 0) {
      return {
        primaryWallets: nonZero.slice(0, 4),
        zeroWallets: zeros,
        positiveWalletsCount: positive.length,
        topShareWallet: positive[0] || null,
      };
    }
    // Fresh account where every wallet is 0: display directly instead of hiding all under details.
    return {
      primaryWallets: sorted.slice(0, 4),
      zeroWallets: [],
      positiveWalletsCount: 0,
      topShareWallet: null,
    };
  }, [activeWallets]);

  // 2. Budget calculation for current month
  const allCategoryNames = useMemo(() => {
    const activeNames = (expenseCategories || []).map((c) => c.name);
    const set = new Set([
      ...activeNames,
      ...Object.keys(monthlyStats.byCategory || {})
    ]);
    return Array.from(set);
  }, [expenseCategories, monthlyStats.byCategory]);

  let totalBudgetLimit = 0;
  let totalBudgetSpent = 0;
  let hasAnyBudgetLimit = false;

  const categoryBudgets = allCategoryNames.map((catName) => {
    const rawLimit = budgets && budgets[catName] !== undefined ? Number(budgets[catName]) : null;
    const limit = rawLimit && rawLimit > 0 ? rawLimit : null;
    const spent = monthlyStats.byCategory[catName] || 0;
    const status = getBudgetStatus(spent, limit || 0);

    if (limit !== null) {
      totalBudgetLimit += limit;
      totalBudgetSpent += spent;
      hasAnyBudgetLimit = true;
    }

    return {
      category: catName,
      limit,
      spent,
      percent: limit ? status.percent : 0,
      remaining: limit ? status.remaining : null,
      status: status.status,
      isOver: limit ? status.isOver : false,
      hasLimit: limit !== null,
    };
  });

  const totalBudgetRemaining = hasAnyBudgetLimit ? totalBudgetLimit - totalBudgetSpent : null;
  const budgetUsagePercent = totalBudgetLimit > 0 ? (totalBudgetSpent / totalBudgetLimit) * 100 : 0;

  // 3. Recurring calculation + monthly payment coverage
  const activeInstallments = useMemo(
    () => (installments || []).filter((item) => item.active !== false && !isInstallmentEnded(item) && !isRecurringIncome(item)),
    [installments]
  );

  const monthlyEstimatedCost = useMemo(() => activeInstallments.reduce((sum, item) => {
    const amt = Number(item.amount) || 0;
    if (item.cycle === 'yearly') return sum + amt / 12;
    if (item.cycle === 'quarterly') return sum + amt / 3;
    return sum + amt;
  }, 0), [activeInstallments]);

  const {
    paidItems: paidRecurringCount, unpaidItems: unpaidRecurringCount,
    unpaidPeriods: unpaidRecurringPeriods, unpaidAmount: unpaidRecurringTotal,
  } = useMemo(() => summarizeRecurringMonth(activeInstallments, currentMonthStr), [activeInstallments, currentMonthStr]);

  // 4. Alerts for compact actionable strip, most severe first
  const activeAlerts = useMemo(
    () => buildPlanAlerts({ installments: activeInstallments, categoryBudgets, currentMonth: currentMonthStr }),
    [activeInstallments, categoryBudgets, currentMonthStr]
  );

  const topBudgetCategories = useMemo(() => {
    const filtered = categoryBudgets.filter((c) => c.hasLimit || c.spent > 0);
    filtered.sort((a, b) => {
      if (a.hasLimit && !b.hasLimit) return -1;
      if (!a.hasLimit && b.hasLimit) return 1;
      if (a.hasLimit && b.hasLimit) return b.percent - a.percent;
      return b.spent - a.spent;
    });
    return filtered.slice(0, 4);
  }, [categoryBudgets]);

  const topInstallments = useMemo(() => {
    return [...activeInstallments]
      .sort((a, b) => {
        const tierA = getRecurringTier(a, currentMonthStr);
        const tierB = getRecurringTier(b, currentMonthStr);
        if (tierA.isPaidThisMonth !== tierB.isPaidThisMonth) {
          return tierA.isPaidThisMonth ? 1 : -1;
        }
        const dueA = tierA.diffDays ?? 9999;
        const dueB = tierB.diffDays ?? 9999;
        return dueA - dueB;
      })
      .slice(0, 6);
  }, [activeInstallments, currentMonthStr]);

  const hasPlanData = hasAnyBudgetLimit || activeInstallments.length > 0;
  const isOverBudget = hasAnyBudgetLimit && totalBudgetRemaining !== null && totalBudgetRemaining < 0;
  // Vượt hạn mức thì PlanOverviewKpis vẽ bằng .limit-over, không dùng màu này.
  const budgetBarTone = budgetUsagePercent >= BUDGET_WARN_PERCENT ? 'fill-warning' : 'fill-brand';

  // Right-column recurring coverage card state (genuinely new planning insight, no duplication)
  const coverageStatus = useMemo(() => {
    if (activeInstallments.length === 0) {
      return {
        tone: 'neutral',
        icon: 'calendar',
        title: copy.statusNoRecurringTitle,
        body: copy.statusNoRecurringBody,
      };
    }
    if (unpaidRecurringCount === 0) {
      return {
        tone: 'success',
        icon: 'shieldCheck',
        title: paidRecurringCount > 0 ? copy.statusAllPaidTitle(currentMonthNum) : copy.recurringNoneDue(currentMonthNum),
        body: copy.statusAllPaidBody(formatCurrency(totalAssets)),
      };
    }
    if (totalAssets >= unpaidRecurringTotal) {
      return {
        tone: 'success',
        icon: 'shieldCheck',
        title: copy.statusCoveredTitle,
        body: copy.statusCoveredBody(copy.unpaidCount(unpaidRecurringCount, unpaidRecurringPeriods), formatCurrency(unpaidRecurringTotal)),
      };
    }
    return {
      tone: 'warning',
      icon: 'alertTriangle',
      title: copy.statusShortfallTitle,
      body: copy.statusShortfallBody(
        copy.unpaidCount(unpaidRecurringCount, unpaidRecurringPeriods),
        formatCurrency(unpaidRecurringTotal),
        formatCurrency(unpaidRecurringTotal - totalAssets)
      ),
    };
  }, [activeInstallments.length, paidRecurringCount, unpaidRecurringCount, unpaidRecurringPeriods, unpaidRecurringTotal, totalAssets, currentMonthNum, copy]);

  const zeroPreviewText = useMemo(() => {
    if (zeroWallets.length === 0) return '';
    const names = zeroWallets.slice(0, 3).map((w) => w.name).join(', ');
    return zeroWallets.length > 3 ? `${names}…` : names;
  }, [zeroWallets]);

  return {
    wallets,
    isWalletsLoading,
    isTxnsLoading,
    isJarsLoading,
    currentMonthStr,
    currentMonthNum,
    activeWallets,
    totalAssets,
    primaryWallets,
    zeroWallets,
    positiveWalletsCount,
    topShareWallet,
    zeroPreviewText,
    hasAnyBudgetLimit,
    totalBudgetLimit,
    totalBudgetRemaining,
    budgetUsagePercent,
    isOverBudget,
    budgetBarTone,
    topBudgetCategories,
    activeInstallments,
    monthlyEstimatedCost,
    paidRecurringCount,
    unpaidRecurringCount,
    topInstallments,
    activeAlerts,
    hasPlanData,
    coverageStatus,
  };
}
