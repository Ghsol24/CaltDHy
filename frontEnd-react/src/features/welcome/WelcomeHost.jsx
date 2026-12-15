import React, { Suspense, lazy, useEffect } from 'react';
import { useAuthStore } from '../../stores/useAuthStore';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useWelcomeStore } from '../../stores/useWelcomeStore';
import { getLocalMonthString } from '../../utils/formatters';

const WelcomeWallet = lazy(() => import('./WelcomeWallet').then((module) => ({ default: module.WelcomeWallet })));

// Màn chào là phần thêm: tải hỏng hay lỗi vẽ thì bỏ qua, không được chặn người dùng vào app.
class QuietBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('Welcome screen failed:', error);
    this.props.onFail();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mở màn Jerry chào cho tài khoản vừa tạo (cờ `welcomePending`), hoặc khi Trang chủ yêu cầu. */
export function WelcomeHost() {
  const userId = useAuthStore((state) => state.user?.id);
  const pending = useAuthStore((state) => state.user?.preferences?.welcomePending === true);
  const activeView = useSpendingStore((state) => state.activeView);
  const budgets = useTransactionStore((state) => state.budgets);
  const budgetMonth = useTransactionStore((state) => state.budgetMonth);
  const { userId: openFor, finishedFor, origin, intro, open, close, markCovered } = useWelcomeStore();

  const budgetsReady = budgetMonth === getLocalMonthString();
  const hasLimits = Object.values(budgets || {}).some((limit) => Number(limit) > 0);

  useEffect(() => {
    // Đã tự đặt hạn mức (ở máy khác) thì không cần chào nữa.
    if (!pending || !userId || openFor === userId || finishedFor === userId || activeView !== 'home' || !budgetsReady || hasLimits) return;
    open(userId);
  }, [pending, userId, openFor, finishedFor, activeView, budgetsReady, hasLimits, open]);

  if (!userId || openFor !== userId) return null;
  return (
    <QuietBoundary onFail={close}>
      <Suspense fallback={null}>
        <WelcomeWallet origin={origin} intro={intro} onCovered={markCovered} onClose={close} />
      </Suspense>
    </QuietBoundary>
  );
}
