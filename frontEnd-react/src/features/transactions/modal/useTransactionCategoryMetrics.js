import { useEffect, useMemo, useState } from 'react';
import { useTransactionStore } from '../../../stores/useTransactionStore';
import { spendingService } from '../../../services/spendingService';
import { previewCategoryBudgets, transactionMonth } from '../../../utils/transactionEditing';
import { describeBudgetMetrics } from './transactionModalHelpers';

// Ngân sách theo danh mục cho kỳ (tháng) của ngày đang chọn trong form giao dịch: tải ngân sách
// và giao dịch của tháng đó nếu chưa có, tính hạn mức còn lại trước và sau khi lưu bản nháp,
// và xếp danh mục có hạn mức lên trước.
export function useTransactionCategoryMetrics({
  isOpen,
  type,
  date,
  category,
  draftAmount,
  editingTransaction,
  transactions,
  categories,
  activeExpenseCats,
  t,
}) {
  const budgets = useTransactionStore((s) => s.budgets);
  const budgetMonth = useTransactionStore((s) => s.budgetMonth);
  const [periodBudgets, setPeriodBudgets] = useState({ month: '', data: {}, error: false });
  const [budgetRetry, setBudgetRetry] = useState(0);

  const selectedPeriod = transactionMonth({ date });
  // Giao dịch chỉ được tải theo khoảng tháng: ngày ở tháng cũ chưa tải thì tải tháng đó trước khi
  // tính "còn lại bao nhiêu" cho dòng ngân sách, kẻo tưởng tháng đó chưa chi gì.
  const periodCovered = useTransactionStore((s) => !selectedPeriod || s.coversMonth(selectedPeriod));
  const ensureFrom = useTransactionStore((s) => s.ensureFrom);
  useEffect(() => {
    if (isOpen && type === 'expense' && selectedPeriod && !periodCovered) void ensureFrom(selectedPeriod);
  }, [isOpen, type, selectedPeriod, periodCovered, ensureFrom]);
  const budgetReady = selectedPeriod && periodCovered && (budgetMonth === selectedPeriod || periodBudgets.month === selectedPeriod);
  const applicableBudgets = budgetMonth === selectedPeriod ? budgets : periodBudgets.data;
  const budgetError = budgetMonth !== selectedPeriod && periodBudgets.error && periodBudgets.month === selectedPeriod;

  // The modal owns its period data so editing a past entry never changes the dashboard month.
  useEffect(() => {
    if (!isOpen || type !== 'expense' || !selectedPeriod || budgetMonth === selectedPeriod) return undefined;
    let active = true;
    setPeriodBudgets({ month: '', data: {}, error: false });
    spendingService.getBudgets(selectedPeriod).then((response) => {
      if (!response.success) throw new Error('budget');
      if (active) setPeriodBudgets({ month: selectedPeriod, data: response.data || {}, error: false });
    }).catch(() => {
      if (active) setPeriodBudgets({ month: selectedPeriod, data: {}, error: true });
    });
    return () => { active = false; };
  }, [isOpen, type, selectedPeriod, budgetMonth, budgetRetry]);

  const categoryMetrics = useMemo(() => {
    if (type !== 'expense' || !budgetReady || budgetError) return {};
    const metrics = previewCategoryBudgets({ transactions, budgets: applicableBudgets,
      categories: activeExpenseCats, month: selectedPeriod, editingId: editingTransaction?.id,
      draft: { type, amount: draftAmount, category, date, fee: editingTransaction?.fee || 0 } });
    return describeBudgetMetrics(metrics, t);
  }, [type, draftAmount, category, date, selectedPeriod, transactions, applicableBudgets,
      activeExpenseCats, editingTransaction, budgetReady, budgetError, t]);

  // The budget line compares "left now" with "left after saving" (and tells apart a category that was
  // already over from one this entry pushes over), so it also needs the budgets without the draft.
  const baselineMetrics = useMemo(() => {
    if (type !== 'expense' || !budgetReady || budgetError) return {};
    const metrics = previewCategoryBudgets({ transactions, budgets: applicableBudgets,
      categories: activeExpenseCats, month: selectedPeriod, editingId: editingTransaction?.id, draft: null });
    return describeBudgetMetrics(metrics, t);
  }, [type, selectedPeriod, transactions, applicableBudgets, activeExpenseCats,
      editingTransaction, budgetReady, budgetError, t]);

  // Sắp xếp danh mục: Ưu tiên có hạn mức trước, sau đó là chưa đặt hạn mức (giữ nguyên trật tự cấu hình)
  const sortedCategories = useMemo(() => {
    if (type !== 'expense') return categories;
    return [...categories].sort((a, b) => {
      const mA = categoryMetrics[a.name];
      const mB = categoryMetrics[b.name];
      if (mA?.hasLimit && !mB?.hasLimit) return -1;
      if (!mA?.hasLimit && mB?.hasLimit) return 1;
      return 0;
    });
  }, [type, categories, categoryMetrics]);

  return {
    selectedPeriod,
    budgetReady,
    budgetError,
    setBudgetRetry,
    categoryMetrics,
    baselineMetrics,
    sortedCategories,
  };
}
