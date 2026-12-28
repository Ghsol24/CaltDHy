import '../../../i18n/debtTranslations';
import './debts.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDebtStore } from '../../../stores/useDebtStore';
import { useConfirmStore } from '../../../stores/useConfirmStore';
import { useToastStore } from '../../../stores/useToastStore';
import { useTranslation } from '../../../i18n/useTranslation';
import { PageHeader } from '../../../components/ui/PageHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadErrorBanner } from '../../../components/ui/LoadErrorBanner';
import { Icon } from '../../../components/ui/AppIcons';
import { formatCurrency, formatDate, getLocalDateString } from '../../../utils/formatters';
import { getUserErrorMessage } from '../../../utils/userErrors';
import { useCommandRequest } from '../../../hooks/useCommandRequest';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { BREAKPOINTS, useMediaQuery } from '../../../hooks/useMediaQuery';
import { useWalletSplit } from '../wallets/useWalletSplit';
import { bookTotals, filterPeople, groupPeople, personKey } from './debtModel';
import { DebtPeopleList } from './DebtPeopleList';
import { DebtThread } from './DebtThread';
import { DebtModal } from './DebtModal';

/**
 * Sổ nợ, kiểu "hội thoại": danh sách người bên trái, luồng các khoản và lần trả của người đang chọn
 * bên phải (giống trang Ví, đợt 15d). Màn hẹp: một cột, chạm một người thì mở luồng của họ.
 * Người đang chọn nằm trên URL (?person=…) để tải lại hay quay lại vẫn giữ.
 */
export function DebtsTab() {
  const { t } = useTranslation();
  const debts = useDebtStore((s) => s.debts);
  const isLoading = useDebtStore((s) => s.isLoading);
  const hasLoaded = useDebtStore((s) => s.hasLoaded);
  const loadFailed = useDebtStore((s) => s.loadFailed);
  const fetchDebts = useDebtStore((s) => s.fetchDebts);
  const deleteDebt = useDebtStore((s) => s.deleteDebt);
  const deletePayment = useDebtStore((s) => s.deletePayment);
  const { confirm } = useConfirmStore();
  const { addToast } = useToastStore();
  const navigate = useNavigate();

  useEffect(() => { fetchDebts(); }, [fetchDebts]);

  const today = getLocalDateString();
  const people = useMemo(() => groupPeople(debts, today), [debts, today]);
  const totals = useMemo(() => bookTotals(people), [people]);
  const [tab, setTab] = useState('open');
  const [query, setQuery] = useState('');
  const visiblePeople = useMemo(() => filterPeople(people, tab, query), [people, tab, query]);

  const containerRef = useRef(null);
  const isSplit = useWalletSplit(containerRef);
  const [searchParams, setSearchParams] = useSearchParams();
  const selected = people.find((person) => person.key === searchParams.get('person')) || null;
  // Màn rộng luôn có một người đang mở; màn hẹp chỉ mở khi đã chạm vào ai đó.
  const active = selected || (isSplit ? visiblePeople[0] || people[0] || null : null);

  const selectPerson = (key, { replace = isSplit } = {}) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (key) next.set('person', key);
      else next.delete('person');
      return next;
    }, { replace });
  };
  // Màn rộng tự mở người đứng đầu danh sách: ghim luôn người đó lên URL, để khi danh sách sắp xếp
  // lại (vừa ghi trả xong, hết quá hạn) luồng đang xem không nhảy sang người khác.
  const implicitKey = !selected && isSplit ? active?.key : null;
  useEffect(() => {
    if (!implicitKey) return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('person', implicitKey);
      return next;
    }, { replace: true });
  }, [implicitKey, setSearchParams]);
  // Nút "← Sổ nợ" trên điện thoại: lùi một bước nếu chính màn này đã mở luồng, không thì về danh sách.
  const closeThread = () => {
    if (window.history.state?.idx > 0) navigate(-1);
    else selectPerson(null, { replace: true });
  };

  const [modal, setModal] = useState(null);
  const openCreate = (presetPerson = '') => setModal({ mode: 'create', presetPerson });
  const openEdit = (debt) => setModal({ mode: 'edit', debt });
  useCommandRequest('addDebt', () => openCreate());

  const handleDeleteDebt = (debt, returnFocusRef) => {
    confirm({
      returnFocusRef,
      title: t('debts.confirm.deleteTitle'),
      message: t('debts.confirm.deleteBody', { amount: formatCurrency(debt.amount), name: debt.person }),
      confirmText: t('debts.confirm.deleteAction'),
      cancelText: t('common.cancel'),
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDebt(debt.id);
          addToast({ type: 'success', dedupeKey: `debt-delete-${debt.id}`, message: t('debts.toast.deleted') });
        } catch (error) {
          addToast({ type: 'error', dedupeKey: `debt-delete-${debt.id}`, message: getUserErrorMessage(error, 'error.save') });
        }
      },
    });
  };

  const handleDeletePayment = (debt, payment, returnFocusRef) => {
    confirm({
      returnFocusRef,
      title: t('debts.confirm.paymentTitle'),
      message: t('debts.confirm.paymentBody', { amount: formatCurrency(payment.amount), date: formatDate(payment.date, 'short') }),
      confirmText: t('debts.confirm.paymentAction'),
      cancelText: t('common.cancel'),
      confirmVariant: 'danger',
      onConfirm: async () => {
        try {
          await deletePayment(debt.id, payment.id);
          addToast({ type: 'success', dedupeKey: `debt-payment-delete-${payment.id}`, message: t('debts.toast.paymentDeleted') });
        } catch (error) {
          addToast({ type: 'error', dedupeKey: `debt-payment-delete-${payment.id}`, message: getUserErrorMessage(error, 'error.save') });
        }
      },
    });
  };

  const personNames = useMemo(() => people.map((person) => person.name), [people]);
  const showList = isSplit || !active;
  // Màn hẹp đang mở luồng: luồng cần cả chiều cao, nên tiêu đề trang chỉ còn cho trình đọc màn hình.
  const threadOnPhone = Boolean(active) && !isSplit;
  // Điện thoại / máy tính bảng (khung app có thanh đáy): luồng chiếm cả màn như một màn con, khung app
  // ẩn đi (debts.css), trang phía sau không được cuộn theo.
  const isCompactShell = useMediaQuery(`(max-width: ${BREAKPOINTS.nav}px)`);
  useBodyScrollLock(threadOnPhone && isCompactShell);
  const isEmpty = hasLoaded && debts.length === 0;

  return (
    <div ref={containerRef} className={`debts-view${isSplit ? ' is-split' : ''}${threadOnPhone ? ' is-thread-open' : ''}`}>
      <PageHeader
        icon="debts"
        className="debts-page-header"
        title={t('nav.debts')}
        titleClassName="debts-route-heading"
        hideTitle={threadOnPhone}
        meta={threadOnPhone ? null : (
          <span className="debts-memo-chip" title={t('debts.chipHint')}>
            <Icon name="info" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <span>{t('debts.chip')}</span>
            <span className="u-sr-only">{t('debts.chipHint')}</span>
          </span>
        )}
        actions={threadOnPhone ? null : (
          <button type="button" className="debts-add-btn" onClick={() => openCreate()}>
            <Icon name="plus" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <span className="plan-wide-copy">{t('debts.add')}</span>
            <span className="plan-mobile-copy">{t('debts.addShort')}</span>
          </button>
        )}
      />

      {loadFailed && debts.length === 0 ? (
        <LoadErrorBanner onRetry={fetchDebts} retrying={isLoading} />
      ) : !hasLoaded ? (
        <div className="wallets-loading" role="status">
          <span className="spinner spinner--box" />
          <p>{t('debts.loading')}</p>
        </div>
      ) : isEmpty ? (
        <EmptyState
          icon={<Icon name="fileText" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
          title={t('debts.emptyTitle')}
          description={t('debts.emptyBody')}
          actionLabel={t('debts.emptyAction')}
          onAction={() => openCreate()}
        />
      ) : (
        <div className="debts-layout">
          {showList && (
            <DebtPeopleList
              people={visiblePeople}
              totalPeople={people.length}
              totals={totals}
              tab={tab}
              onTabChange={setTab}
              query={query}
              onQueryChange={setQuery}
              activeKey={isSplit ? active?.key : null}
              onSelect={(key) => selectPerson(key)}
              today={today}
            />
          )}
          {active && (
            <DebtThread
              key={active.key}
              person={active}
              today={today}
              isSplit={isSplit}
              onBack={closeThread}
              onAddForPerson={() => openCreate(active.name)}
              onEditDebt={openEdit}
              onDeleteDebt={handleDeleteDebt}
              onDeletePayment={handleDeletePayment}
            />
          )}
        </div>
      )}

      {modal && (
        <DebtModal
          debt={modal.mode === 'edit' ? modal.debt : null}
          presetPerson={modal.presetPerson}
          personNames={personNames}
          onClose={() => setModal(null)}
          onSaved={(saved) => {
            // Thêm khoản mới thì mở luồng của người đó, để thấy ngay khoản vừa ghi.
            if (modal.mode === 'create') {
              setTab(saved.settled ? 'settled' : 'open');
              setQuery('');
              selectPerson(personKey(saved.person), { replace: true });
            }
          }}
        />
      )}
    </div>
  );
}
