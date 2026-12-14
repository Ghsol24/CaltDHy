import { groupIdForView } from './sidebarGroups';

/**
 * Danh sách trang dùng chung: sidebar máy tính, sidebar trượt trên điện thoại và khung chờ tải đều
 * đọc từ đây, nên ba chỗ luôn cùng thứ tự, cùng tên và cùng biểu tượng.
 *
 * - `standalone`: nhóm một mục, không có nhãn nhóm.
 * - `sectionId`: khối của mục đó trên trang dài "Tóm tắt thu chi" ở máy tính (xem SidebarNav).
 */
export const NAV_GROUPS = [
  {
    id: 'group_home', labelKey: 'nav.home', standalone: true,
    items: [{ id: 'home_main', viewId: 'home', labelKey: 'nav.home', icon: 'home' }],
  },
  {
    id: groupIdForView('plan'), labelKey: 'nav.plan',
    items: [
      { id: 'plan_overview', viewId: 'plan', subTabId: 'overview', labelKey: 'nav.overview', icon: 'planOverview' },
      { id: 'plan_wallets', viewId: 'plan', subTabId: 'wallets', labelKey: 'nav.wallets', icon: 'wallets' },
      { id: 'plan_budgets', viewId: 'plan', subTabId: 'budgets', labelKey: 'nav.budgets', icon: 'budgets' },
      { id: 'plan_recurring', viewId: 'plan', subTabId: 'recurring', labelKey: 'nav.recurring', icon: 'recurring' },
      { id: 'plan_debts', viewId: 'plan', subTabId: 'debts', labelKey: 'nav.debts', icon: 'debts' },
    ],
  },
  {
    id: groupIdForView('analytics'), labelKey: 'nav.analytics',
    items: [
      { id: 'analytics_overview', viewId: 'analytics', subTabId: 'overview', labelKey: 'nav.analyticsOverview', icon: 'analyticsOverview' },
      { id: 'analytics_spending', viewId: 'analytics', subTabId: 'spending', labelKey: 'nav.spending', icon: 'spending', sectionId: 'analytics-spending' },
      { id: 'analytics_cashflow', viewId: 'analytics', subTabId: 'cash-flow', labelKey: 'nav.cashFlow', icon: 'cashFlow', sectionId: 'analytics-cashflow' },
      { id: 'analytics_reports', viewId: 'analytics', subTabId: 'reports', labelKey: 'nav.reports', icon: 'reports', sectionId: 'analytics-reports' },
      { id: 'analytics_transactions', viewId: 'analytics', subTabId: 'transactions', labelKey: 'nav.transactionHistory', icon: 'transactions' },
    ],
  },
  {
    id: 'group_jars', labelKey: 'nav.jars', standalone: true, standaloneBottom: true,
    items: [{ id: 'jars_main', viewId: 'jars', labelKey: 'nav.jars', icon: 'jarList' }],
  },
];

/** Mục này có phải trang đang mở không. */
export function isNavItemActive(item, { activeView, planSubTab, analyticsSubTab }) {
  if (item.viewId !== activeView) return false;
  if (!item.subTabId) return true;
  return item.subTabId === ((activeView === 'plan' ? planSubTab : analyticsSubTab) || 'overview');
}
