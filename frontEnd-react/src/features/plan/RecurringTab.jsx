import { getUserErrorMessage } from '../../utils/userErrors';
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useJarStore } from '../../stores/useJarStore';
import { useWalletStore } from '../../stores/useWalletStore';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { useToastStore } from '../../stores/useToastStore';
import { RecurringModal } from './RecurringModal';
import { formatCurrency, formatDate, getRecurringTier, getLocalMonthString } from '../../utils/formatters';
import { EmptyState } from '../../components/ui/EmptyState';
import { useTranslation } from '../../i18n/useTranslation';
import { isInstallmentEnded, isRecurringIncome } from '../../utils/installmentTerm';
import { summarizeRecurringMonth } from '../../utils/recurringPeriod';
import { getPlanCopy } from './planCopy';
import { PageHeader } from '../../components/ui/PageHeader';

import { Icon } from '../../components/ui/AppIcons';
import { SORT_OPTIONS } from './recurring/recurringOptions';
import { RecurringList } from './recurring/RecurringList';
import { RecurringFilterBar } from './recurring/RecurringFilterBar';
import { RecurringHeaderCard } from './recurring/RecurringHeaderCard';
import { RecurringSlip } from './recurring/RecurringSlip';
import { BREAKPOINTS, useIsMobile } from '../../hooks/useMediaQuery';
import './recurring.css';
export function RecurringTab() {
  const { t, lang } = useTranslation();
  const copy = getPlanCopy(lang);
  // Điện thoại xem phiếu tháng, máy tính bảng và máy tính xem danh sách.
  const isPhone = useIsMobile(BREAKPOINTS.phone);
  const { installments, payInstallment, undoInstallmentPayment, toggleInstallment, deleteInstallment, isLoading } = useJarStore();
  const { wallets } = useWalletStore();
  const { confirm } = useConfirmStore();
  const { addToast } = useToastStore();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);

  // Active filter tab: 'all' | 'soon' | 'today' | 'overdue' | 'ended' ('all' leaves ended items out)
  const [filterTab, setFilterTab] = useState('all');

  // Sort: 'due-asc' | 'amount-desc' | 'name-asc'
  const [sortBy, setSortBy] = useState('due-asc');
  const [isSortDropdownOpen, setIsSortDropdownOpen] = useState(false);
  const sortRef = useRef(null);

  // 3-dots action menu state
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const menuRef = useRef(null);
  // Nút ⋮ đã mở menu: nhận lại focus khi đóng hộp thoại xác nhận (mục menu đã biến mất).
  const menuTriggerRef = useRef(null);

  const [pendingActions, setPendingActions] = useState({});
  const pendingIdsRef = useRef(new Set());

  const beginAction = (id, action) => {
    if (pendingIdsRef.current.has(id)) return false;
    pendingIdsRef.current.add(id);
    setPendingActions((current) => ({ ...current, [id]: action }));
    return true;
  };

  const finishAction = (id) => {
    pendingIdsRef.current.delete(id);
    setPendingActions((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  // Close menus on click outside
  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpenActionMenuId(null);
      }
      if (sortRef.current && !sortRef.current.contains(e.target)) {
        setIsSortDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Trang này không có nút đổi tháng và mọi nhãn đều nói "tháng này", nên luôn là tháng hiện tại như Tổng quan,
  // không theo tháng đang chọn ở Phân tích hay Ngân sách.
  const currentMonthStr = getLocalMonthString();

  // Active items
  const activeItems = useMemo(() => {
    return (installments || []).filter((item) => item.active !== false && !isInstallmentEnded(item));
  }, [installments]);

  // Total monthly estimated cost: obligations only, recurring income is never a cost.
  const monthlyEstimatedCost = useMemo(() => {
    return activeItems.filter((item) => !isRecurringIncome(item)).reduce((sum, item) => {
      const amt = Number(item.amount) || 0;
      if (item.cycle === 'yearly') return sum + amt / 12;
      if (item.cycle === 'quarterly') return sum + amt / 3;
      return sum + amt;
    }, 0);
  }, [activeItems]);

  // Nhóm của từng khoản, dùng cho cả số trên nút lọc lẫn danh sách nên hai nơi không lệch nhau.
  const groupOf = useCallback((item) => {
    if (isInstallmentEnded(item)) return 'ended';
    if (item.active === false) return 'other';
    const tierInfo = getRecurringTier(item, currentMonthStr);
    if (tierInfo.isPaidThisMonth) return 'other';
    if (tierInfo.isOverdue) return 'overdue';
    if (tierInfo.isToday) return 'today';
    return tierInfo.tier === 'danger' || tierInfo.tier === 'warning' ? 'soon' : 'other';
  }, [currentMonthStr]);

  const counts = useMemo(() => {
    const byGroup = { soon: 0, today: 0, overdue: 0, ended: 0, other: 0 };
    installments.forEach((item) => { byGroup[groupOf(item)] += 1; });
    return { ...byGroup, all: installments.length - byGroup.ended };
  }, [installments, groupOf]);

  // Filtered and Sorted list
  const displayItems = useMemo(() => {
    // Ended items only show under their own chip (REC-05).
    const list = installments.filter((item) => (filterTab === 'all' ? groupOf(item) !== 'ended' : groupOf(item) === filterTab));

    // Sort
    list.sort((a, b) => {
      if (sortBy === 'due-asc' && isInstallmentEnded(a) !== isInstallmentEnded(b)) {
        return isInstallmentEnded(a) ? 1 : -1;
      }
      if (sortBy === 'due-asc') {
        const tierA = getRecurringTier(a, currentMonthStr);
        const tierB = getRecurringTier(b, currentMonthStr);
        // Ưu tiên hiển thị khoản chưa thanh toán lên trước, khoản đã trả xếp sau
        if (tierA.isPaidThisMonth !== tierB.isPaidThisMonth) {
          return tierA.isPaidThisMonth ? 1 : -1;
        }
        const dueA = tierA.diffDays ?? 9999;
        const dueB = tierB.diffDays ?? 9999;
        return dueA - dueB;
      }
      if (sortBy === 'amount-desc') {
        return (Number(b.amount) || 0) - (Number(a.amount) || 0);
      }
      if (sortBy === 'name-asc') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return 0;
    });

    return list;
  }, [installments, filterTab, sortBy, currentMonthStr, groupOf]);

  const monthSummary = useMemo(() => summarizeRecurringMonth(installments, currentMonthStr), [installments, currentMonthStr]);

  // Actions
  const handleOpenCreate = () => {
    setItemToEdit(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    setOpenActionMenuId(null);
    setItemToEdit(item);
    setIsModalOpen(true);
  };

  const handlePay = async (item) => {
    setOpenActionMenuId(null);
    if (isInstallmentEnded(item)) return;
    if (!beginAction(item.id, 'pay')) return;
    const period = item.nextDueDate;
    try {
      await payInstallment(item.id);
      addToast({
        type: 'success',
        // Trả liền hai kỳ thì thông báo sau thay thông báo trước: chỉ lần trả gần nhất hoàn tác được.
        // Trả, hoàn tác và lỗi của chúng dùng chung khoá: kết quả mới thay báo lỗi cũ.
        dedupeKey: `recurring-pay-${item.id}`,
        action: { label: t('transaction.undo'), onClick: () => { void undoFromToast(item, period); } },
        message: isRecurringIncome(item)
          ? `Đã ghi nhận khoản thu "${item.name}" (${formatCurrency(item.amount)}).`
          : `Đã đánh dấu đã trả khoản "${item.name}" (${formatCurrency(item.amount)}).`
      });
    } catch (err) {
      addToast({
        type: 'error',
        dedupeKey: `recurring-pay-${item.id}`,
        message: getUserErrorMessage(err, 'error.save')
      });
    } finally {
      finishAction(item.id);
    }
  };

  const undoPayment = async (item, period) => {
    if (!beginAction(item.id, 'pay')) return;
    try {
      await undoInstallmentPayment(item.id, period);
      addToast({ type: 'info', dedupeKey: `recurring-pay-${item.id}`, message: copy.undoDone(item.name, formatDate(period, 'short', { locale: lang }), isRecurringIncome(item)) });
    } finally {
      finishAction(item.id);
    }
  };

  // Vừa bấm nhầm thì hoàn tác ngay, không hỏi lại.
  const undoFromToast = async (item, period) => {
    try {
      await undoPayment(item, period);
    } catch (err) {
      addToast({ type: 'error', dedupeKey: `recurring-pay-${item.id}`, message: getUserErrorMessage(err, 'error.save') });
    }
  };

  const handleUndoPay = (item) => {
    setOpenActionMenuId(null);
    const latest = item.history[0];
    return confirm({
      returnFocusRef: menuTriggerRef,
      title: copy.undoTitle(isRecurringIncome(item)),
      message: copy.undoMessage(item.name, formatDate(latest.cycleDate, 'short', { locale: lang }), formatCurrency(latest.amount), isRecurringIncome(item)),
      confirmText: t('transaction.undo'),
      cancelText: t('home.keep'),
      confirmVariant: 'info',
      // Lỗi (lịch đã sửa, ví đã đóng…) hiện ngay trong hộp thoại.
      onConfirm: () => undoPayment(item, latest.cycleDate),
    });
  };

  const handleToggle = async (item) => {
    setOpenActionMenuId(null);
    if (isInstallmentEnded(item)) return;
    if (!beginAction(item.id, 'toggle')) return;
    try {
      await toggleInstallment(item.id);
      const isNowActive = item.active === false;
      addToast({
        type: 'info',
        dedupeKey: `recurring-toggle-${item.id}`,
        message: isNowActive
          ? `Đã kích hoạt lại khoản "${item.name}".`
          : `Đã tạm dừng theo dõi khoản "${item.name}".`
      });
    } catch (err) {
      addToast({
        type: 'error',
        dedupeKey: `recurring-toggle-${item.id}`,
        message: getUserErrorMessage(err, 'error.save')
      });
    } finally {
      finishAction(item.id);
    }
  };

  const handleDelete = (item) => {
    setOpenActionMenuId(null);
    return confirm({
      returnFocusRef: menuTriggerRef,
      title: 'Xóa khoản định kỳ',
      message: `Bạn có chắc chắn muốn xóa khoản định kỳ "${item.name}" (${formatCurrency(item.amount)}) khỏi hệ thống?`,
      confirmText: 'Xóa khoản',
      cancelText: 'Hủy',
      confirmVariant: 'danger',
      onConfirm: async () => {
        if (!beginAction(item.id, 'delete')) return;
        try {
          await deleteInstallment(item.id);
          addToast({ type: 'success', message: `Đã xóa khoản định kỳ "${item.name}".` });
        } finally {
          finishAction(item.id);
        }
      },
    });
  };

  const currentSortLabel = SORT_OPTIONS.find((s) => s.value === sortBy)?.label || 'Sắp đến hạn gần nhất';

  return (
    <div className="recurring-view-v2-container" role="region" aria-label="Khoản chi định kỳ và trả góp">
      {/* The page's main action sits in the title row, as on every other page (REC-03). */}
      <PageHeader
        icon="recurring"
        className="recurring-page-header"
        title={t('nav.recurring')}
        titleClassName="recurring-route-heading"
        // Trên điện thoại nút thêm nằm ngay trên phiếu.
        actions={!isPhone && (
          <button
            type="button"
            className="recurring-btn-create-primary"
            onClick={handleOpenCreate}
            aria-label="Thêm khoản định kỳ mới"
          >
            <Icon name="plus" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <span>Thêm khoản định kỳ</span>
          </button>
        )}
      />
      {!isPhone && (
        <>
          {/* ── 1. Three numbers for the month (REC-01) ── */}
          <RecurringHeaderCard copy={copy} monthSummary={monthSummary} monthlyEstimatedCost={monthlyEstimatedCost} />

          {/* ── 2. Filter Pills & Custom Themed Sort Dropdown ── */}
          <RecurringFilterBar counts={counts} currentSortLabel={currentSortLabel} filterTab={filterTab} isSortDropdownOpen={isSortDropdownOpen} setFilterTab={setFilterTab} setIsSortDropdownOpen={setIsSortDropdownOpen} setSortBy={setSortBy} sortBy={sortBy} sortRef={sortRef} />
        </>
      )}

      {/* ── 3. Loading State ── */}
      {isLoading && installments.length === 0 && (
        <div className="wallets-loading">
          <span className="spinner spinner--box" />
          <p>Đang tải danh sách khoản định kỳ...</p>
        </div>
      )}

      {/* ── 4. Empty State ── */}
      {!isLoading && installments.length === 0 && (
        <EmptyState
          icon={
            <Icon name="calendarDown" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          }
          title="Chưa có khoản định kỳ nào"
          description="Thêm khoản chi đều đặn như tiền nhà, hoặc khoản thu đều đặn như lương, để theo dõi kỳ hạn."
          actionLabel="Thêm khoản đầu tiên"
          onAction={handleOpenCreate}
        />
      )}

      {/* ── 5. Phone: the month's slip. Wider screens: list of recurring cards ── */}
      {isPhone && installments.length > 0 && (
        <RecurringSlip copy={copy} installments={installments} month={currentMonthStr} monthSummary={monthSummary} monthlyEstimatedCost={monthlyEstimatedCost} pendingActions={pendingActions} wallets={wallets}
          onCreate={handleOpenCreate} onPay={handlePay} onUndoNow={undoFromToast} onUndoAsk={handleUndoPay} onEdit={handleOpenEdit} onToggle={handleToggle} onDelete={handleDelete} />
      )}
      {!isPhone && <RecurringList copy={copy} currentMonthStr={currentMonthStr} displayItems={displayItems} handleDelete={handleDelete} handleOpenEdit={handleOpenEdit} handlePay={handlePay} handleToggle={handleToggle} handleUndoPay={handleUndoPay} isLoading={isLoading} menuRef={menuRef} menuTriggerRef={menuTriggerRef} openActionMenuId={openActionMenuId} pendingActions={pendingActions} setOpenActionMenuId={setOpenActionMenuId} wallets={wallets} />}

      {/* ── Modal Add / Edit Recurring Item ── */}
      {isModalOpen && (
        <RecurringModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setItemToEdit(null);
          }}
          installmentToEdit={itemToEdit}
        />
      )}
    </div>
  );
}
