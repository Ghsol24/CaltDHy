import React, { Suspense, lazy } from 'react';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
// CSS nhóm Kế hoạch (đợt 17E). Mỗi tab/hộp thoại tự import file của nó; danh sách
// dưới đây chỉ chốt thứ tự cascade trong chunk theo đúng thứ tự cũ ở main.jsx
// (import CSS trùng chỉ tính lần đầu). plan-mobile.css phải đứng cuối.
import '../../components/ui/list-rows.css';
import './recurring-modal.css';
import './plan-overview.css';
import './wallets.css';
import './wallets-split.css';
import './wallet-dialogs.css';
import './budgets-tab.css';
import './recurring.css';
import './budgets.css';
import './budget-editor.css';
import './recurring/recurring-slip.css';
import './plan-mobile.css';
import { PlanOverviewTab } from './PlanOverviewTab';
import { WalletsTab } from './WalletsTab';
import { BudgetsTab } from './BudgetsTab';
import { RecurringTab } from './RecurringTab';

// Sổ nợ tải riêng khi mở, để các tab Kế hoạch khác không phải tải thêm.
const DebtsTab = lazy(() => import('./debts/DebtsTab').then((module) => ({ default: module.DebtsTab })));

export function PlanView() {
  const planSubTab = useSpendingStore((s) => s.planSubTab);

  return (
    <div className="plan-feature-view">
      {/* Content starts directly with corresponding sub-tab without duplicate top tabs */}
      <div className="plan-tab-content">
        {(planSubTab === 'overview' || !planSubTab) && <PlanOverviewTab />}
        {planSubTab === 'wallets' && <WalletsTab />}
        {planSubTab === 'budgets' && <BudgetsTab />}
        {planSubTab === 'recurring' && <RecurringTab />}
        {planSubTab === 'debts' && (
          <Suspense fallback={<PageSkeleton />}>
            <DebtsTab />
          </Suspense>
        )}
      </div>
    </div>
  );
}
