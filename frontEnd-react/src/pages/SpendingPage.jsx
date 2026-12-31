import React, { Suspense, lazy, useEffect } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { useSpendingStore } from '../stores/useSpendingStore';
import { useTransactionStore } from '../stores/useTransactionStore';
import { useWalletStore } from '../stores/useWalletStore';
import { useJarStore } from '../stores/useJarStore';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { MoneyDisplayGuard } from '../components/ui/MoneyDisplayGuard';
import { PageSkeleton } from '../components/ui/PageSkeleton';
import { LoadErrorBanner } from '../components/ui/LoadErrorBanner';
import { getLocalMonthString } from '../utils/formatters';
import { SpendingRouteSync } from '../components/layout/SpendingRouteSync';
import { useLangStore } from '../stores/useLangStore';
import { useCurrencyStore } from '../stores/useCurrencyStore';
import { WelcomeHost } from '../features/welcome/WelcomeHost';

const lazyNamed = (loader, name) => lazy(() => loader().then((module) => ({ default: module[name] })));
const LOAD_VIEW = {
  home: () => import('../features/home/HomeView'),
  plan: () => import('../features/plan/PlanView'),
  analytics: () => import('../features/analytics/AnalyticsView'),
  transactions: () => import('../features/transactions/TransactionHistoryView'),
  jars: () => import('../features/jars/JarsView'),
};
const HomeView = lazyNamed(LOAD_VIEW.home, 'HomeView');
const PlanView = lazyNamed(LOAD_VIEW.plan, 'PlanView');
const AnalyticsView = lazyNamed(LOAD_VIEW.analytics, 'AnalyticsView');
const TransactionHistoryView = lazyNamed(LOAD_VIEW.transactions, 'TransactionHistoryView');
const JarsView = lazyNamed(LOAD_VIEW.jars, 'JarsView');
const TransactionModal = lazyNamed(() => import('../features/transactions/TransactionModal'), 'TransactionModal');
const AppUtilities = lazyNamed(() => import('../components/ui/AppUtilities'), 'AppUtilities');

export function SpendingPage() {
  const lang = useLangStore((state) => state.lang);
  const displayCurrency = useCurrencyStore((state) => state.displayCurrency);
  const activeView = useSpendingStore((s) => s.activeView);
  const analyticsSubTab = useSpendingStore((s) => s.analyticsSubTab);
  const planSubTab = useSpendingStore((s) => s.planSubTab);
  const fetchTransactions = useTransactionStore((s) => s.fetchTransactions);
  const fetchBudgets = useTransactionStore((s) => s.fetchBudgets);
  const fetchWallets = useWalletStore((s) => s.fetchWallets);
  const fetchJarData = useJarStore((s) => s.fetchData);
  const isTxnsLoading = useTransactionStore((s) => s.isLoading);
  const hasLoadedTransactions = useTransactionStore((s) => s.hasLoadedTransactions);
  const hasLoadedWallets = useWalletStore((s) => s.hasLoaded);
  // Không xét isTxnsLoading: ở nhịp vẽ đầu nó còn false, nên trang từng được dựng rồi bỏ ngay. Tải lỗi cũng
  // tính là đã tải, và LoadErrorBanner được xét trước. Đợi cả ví: sổ về trước ví thì số dư cộng ra 0 ₫, và tờ
  // dự báo báo nhầm "Tiền có thể chi đã hết".
  const isInitialLoading = !hasLoadedTransactions || !hasLoadedWallets;
  const txnsFailed = useTransactionStore((s) => s.loadFailed);
  const walletsFailed = useWalletStore((s) => s.loadFailed);
  const jarsFailed = useJarStore((s) => s.loadFailed);
  const isWalletsLoading = useWalletStore((s) => s.isLoading);
  const isJarsLoading = useJarStore((s) => s.isLoading);
  // Any failed base load hides the numbers: a balance computed without its
  // transactions or wallets would be wrong, not merely incomplete.
  const loadFailed = txnsFailed || walletsFailed || jarsFailed;
  const isRetrying = loadFailed && (isTxnsLoading || isWalletsLoading || isJarsLoading);
  const retryFailedLoads = () => {
    if (txnsFailed) fetchTransactions();
    if (walletsFailed) fetchWallets();
    if (jarsFailed) fetchJarData();
  };

  useEffect(() => {
    // Trang chờ sổ tải xong mới dựng; tải sẵn mã của đúng trang đang mở để hai việc chạy song song.
    // SpendingRouteSync là con nên đã đưa địa chỉ vào store trước hiệu ứng này.
    const { activeView: view, analyticsSubTab: tab } = useSpendingStore.getState();
    const load = LOAD_VIEW[view === 'analytics' && tab === 'transactions' ? 'transactions' : view];
    if (load) void load().catch(() => {});
    const currentMonth = getLocalMonthString();
    fetchTransactions();
    fetchWallets();
    fetchBudgets(currentMonth);
    fetchJarData();
  }, [fetchTransactions, fetchWallets, fetchBudgets, fetchJarData]);

  return (
    <>
      <SpendingRouteSync />
      <AppShell>
      {/* Đổi ngôn ngữ/tiền tệ chỉ dựng lại nội dung trang (nhiều thẻ còn đọc formatter mà không
          subscribe). Shell và modal toàn cục giữ nguyên, nên Cài đặt không mất bản nháp hay focus. */}
      <React.Fragment key={`${lang}-${displayCurrency}`}>
      <ErrorBoundary resetKey={`${activeView}:${analyticsSubTab}:${planSubTab}`}>
        <MoneyDisplayGuard>
        {loadFailed ? (
          <>
            <LoadErrorBanner onRetry={retryFailedLoads} retrying={isRetrying} />
            <PageSkeleton decorative />
          </>
        ) : isInitialLoading ? (
          <PageSkeleton />
        ) : (
          <Suspense fallback={<PageSkeleton />}>
            {/* ── VIEW 1: HOME (DASHBOARD TỔNG QUAN & TIMELINE) ── */}
            {activeView === 'home' && <HomeView />}

            {/* ── VIEW 2: PLAN (VÍ TIỀN, HẠN MỨC NGÂN SÁCH & ĐỊNH KỲ) ── */}
            {activeView === 'plan' && <PlanView />}

            {/* ── VIEW 3: ANALYTICS (PHÂN TÍCH THU CHI) ── */}
            {activeView === 'analytics' && (analyticsSubTab === 'transactions'
              ? <TransactionHistoryView /> : <AnalyticsView />)}

            {/* ── VIEW 4: JARS (HŨ CHI TIÊU & TIẾT KIỆM) ── */}
            {activeView === 'jars' && <JarsView />}
          </Suspense>
        )}
        </MoneyDisplayGuard>
      </ErrorBoundary>
      </React.Fragment>

      {/* Global Modals */}
      <Suspense fallback={null}>
        <TransactionModal />
        <AppUtilities />
      </Suspense>
      </AppShell>
      <WelcomeHost />
    </>
  );
}
