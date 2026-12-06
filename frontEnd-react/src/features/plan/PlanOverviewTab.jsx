import React, { useState } from 'react';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { WalletModal } from './WalletModal';
import { BudgetEditModal } from './BudgetEditModal';
import { RecurringModal } from './RecurringModal';
import { useTranslation } from '../../i18n/useTranslation';
import { getPlanCopy } from './planCopy';
import { PlanAttentionBar } from './PlanAttentionBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { usePlanOverviewData } from './usePlanOverviewData';
import { PlanCreateMenu } from './PlanCreateMenu';
import { PlanOverviewKpis } from './PlanOverviewKpis';
import { PlanOverviewMainColumn } from './PlanOverviewMainColumn';
import { PlanOverviewSideColumn } from './PlanOverviewSideColumn';
import './plan-overview.css';

export function PlanOverviewTab() {
  const { label, lang } = useTranslation();
  const copy = getPlanCopy(lang);
  const setPlanSubTab = useSpendingStore((s) => s.setPlanSubTab);
  const overview = usePlanOverviewData(copy);

  // Modals state for in-place Quick Creation
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [isRecurringModalOpen, setIsRecurringModalOpen] = useState(false);
  const openWalletModal = () => setIsWalletModalOpen(true);
  const openBudgetModal = () => setIsBudgetModalOpen(true);
  const openRecurringModal = () => setIsRecurringModalOpen(true);

  return (
    <div className="plan-overview-container" role="region" aria-label="Tổng quan kế hoạch tài chính">
      {/* ── 1. Page Header: title + secondary "Lập kế hoạch" dropdown ── */}
      <PageHeader
        icon="planOverview"
        className="plan-overview-header"
        titleClassName="plan-overview-title"
        title={(
          <>
            <span className="plan-wide-copy">{copy.overview}</span>
            <span className="plan-mobile-copy">{copy.mobileOverview}</span>
          </>
        )}
        actions={(
          <PlanCreateMenu
            copy={copy}
            onAddWallet={openWalletModal}
            onAddBudget={openBudgetModal}
            onAddRecurring={openRecurringModal}
          />
        )}
      />

      {/* ── 2. UNIFIED KPI SUMMARY STRIP (1 calm surface, 3 hairline-divided metrics) ── */}
      <PlanOverviewKpis copy={copy} {...overview} />

      {/* ── 3. COMPACT ACTIONABLE ALERT STRIP (replaces 4-card wall + bottom blue banner) ── */}
      <PlanAttentionBar
        alerts={overview.activeAlerts}
        hasPlanData={overview.hasPlanData}
        copy={copy}
        label={label}
        onOpen={setPlanSubTab}
      />

      {/* ── 4. ASYMMETRIC 65/35 MAIN CONTENT (Focus & Breathe) ── */}
      <div className="plan-overview-grid">
        {/* ── LEFT COLUMN (65%): Budgets + Recurring ── */}
        <PlanOverviewMainColumn
          copy={copy}
          label={label}
          onOpenTab={setPlanSubTab}
          onAddBudget={openBudgetModal}
          onAddRecurring={openRecurringModal}
          {...overview}
        />

        {/* ── RIGHT COLUMN (35%): Wallets (smart collapsed) + Recurring Coverage Status ── */}
        <PlanOverviewSideColumn
          copy={copy}
          onOpenTab={setPlanSubTab}
          onAddWallet={openWalletModal}
          {...overview}
        />
      </div>

      {/* ── 5. In-Place Modals for Quick Creation ── */}
      {isWalletModalOpen && (
        <WalletModal
          isOpen={isWalletModalOpen}
          onClose={() => setIsWalletModalOpen(false)}
          walletToEdit={null}
        />
      )}

      {isBudgetModalOpen && (
        <BudgetEditModal
          isOpen={isBudgetModalOpen}
          onClose={() => setIsBudgetModalOpen(false)}
          initialCategory={null}
        />
      )}

      {isRecurringModalOpen && (
        <RecurringModal
          isOpen={isRecurringModalOpen}
          onClose={() => setIsRecurringModalOpen(false)}
        />
      )}
    </div>
  );
}
