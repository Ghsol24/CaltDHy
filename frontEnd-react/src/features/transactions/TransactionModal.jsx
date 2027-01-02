import { getUserErrorMessage } from '../../utils/userErrors.js';
import React, { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import '../../i18n/lazyTranslations';
// CSS riêng của hộp thoại giao dịch (đợt 17E); ô nhập dùng chung nằm ở components/ui/txn-fields.css.
import '../../components/ui/list-rows.css';
import './transaction-modal.css';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useWalletStore } from '../../stores/useWalletStore';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { TransactionRevisionHistory } from './TransactionRevisionHistory';
import { isLockedTransaction, useDeleteTransaction } from './useDeleteTransaction';
import { requiresHistoricalConfirmation, transactionMonth } from '../../utils/transactionEditing';
import { historicalImpactMessage } from '../../utils/transactionMessages';
import { useToastStore } from '../../stores/useToastStore';
import { FormDialog, DialogBody } from '../../components/ui/FormDialog';
import { FormField } from '../../components/ui/FormField';
import { FormErrorBanner } from '../../components/ui/FormErrorBanner';
import { DEFAULT_INCOME_CATEGORIES } from '../../utils/categories';
import { ArrowUpRightOutlineIcon, ArrowDownLeftOutlineIcon } from '../../utils/categoryIcons';
import { formatCurrency, formatInputNumber, formatDate, getLocalDateString, getLocalMonthString } from '../../utils/formatters';
import { CustomWalletDropdown } from '../../components/ui/CustomWalletDropdown';
import { useTranslation } from '../../i18n/useTranslation';
import { BREAKPOINTS, useMediaQuery } from '../../hooks/useMediaQuery';
import { CategoryPickerList, DateSheetContent, TransactionSheet } from './TransactionMobileFields';

import { Icon } from '../../components/ui/AppIcons';
import { defaultCategoryName, pickFrequentAmounts, pickQuickCategories } from './modal/transactionModalHelpers';
import { useMoneyField } from '../../components/ui/money-keypad/useMoneyField';
import { getMoneyKeypadCopy } from '../../components/ui/money-keypad/moneyKeypadCopy';
import { useTransactionCategoryMetrics } from './modal/useTransactionCategoryMetrics';
import { useModalDismiss } from './modal/useModalDismiss';
import { TransactionHero } from './modal/TransactionHero';
import { TransactionCategoryRow, TransactionDateRow, TransactionNoteRow, TransactionQuickChips, TransactionWalletRow } from './modal/TransactionListRows';
import { getTransactionFormCopy } from './modal/transactionFormCopy';
import { TransactionFooterActions } from './modal/TransactionFooterActions';
import { TransactionDateField } from './modal/TransactionDateField';
import { TransactionCategoryField } from './modal/TransactionCategoryField';
import { TransactionAmountField } from './modal/TransactionAmountField';
import { KeepAddingToggle, SavedRunStatus } from './modal/TransactionKeepAdding';
import { useTransactionDraft } from './modal/useTransactionDraft';
import { pickNextCategories } from './modal/nextCategories';
import { NextCategoryChips } from './modal/NextCategoryChips';
import { focusAfterOpen } from '../../utils/focusAfterOpen';
const EMPTY_EXPENSE_CATS = [];
const EMPTY_SAVED_RUN = Object.freeze({ count: 0, last: null, undone: false });
// Matches the CSS breakpoint where the dialog becomes a bottom sheet.
const PHONE_QUERY = `(max-width: ${BREAKPOINTS.phone}px)`;
// Touch screens, whose on-screen keyboard would cover the form if a field took focus.
const TOUCH_QUERY = '(pointer: coarse)';

export function TransactionModal() {
  const { t, label, lang, intlLocale } = useTranslation();
  const isAddTxnOpen = useSpendingStore((s) => s.isAddTxnOpen);
  const addTxnInitialState = useSpendingStore((s) => s.addTxnInitialState);
  const navigateTo = useSpendingStore((s) => s.navigateTo);

  const addTransaction = useTransactionStore((s) => s.addTransaction);
  const updateTransaction = useTransactionStore((s) => s.updateTransaction);
  const undoAddTransaction = useTransactionStore((s) => s.undoAddTransaction);
  const deleteTransaction = useTransactionStore((s) => s.deleteTransaction);
  const editingTransaction = useTransactionStore((s) => s.editingTransaction);
  const openEditTransaction = useTransactionStore((s) => s.openEditTransaction);
  const expenseCategories = useTransactionStore((s) => s.expenseCategories);
  const incomeCategories = useTransactionStore((s) => s.incomeCategories);
  const transactions = useTransactionStore((s) => s.transactions);

  const wallets = useWalletStore((s) => s.wallets);
  const archivedWallets = useWalletStore((s) => s.archivedWallets);
  const fetchWallets = useWalletStore((s) => s.fetchWallets);
  const confirm = useConfirmStore((s) => s.confirm);
  const confirmationOpen = useConfirmStore((s) => s.isOpen);
  const addToast = useToastStore((s) => s.addToast);

  const isOpen = Boolean(isAddTxnOpen || editingTransaction);
  const isEditing = Boolean(editingTransaction);
  const requestDelete = useDeleteTransaction();
  const canDelete = isEditing && !isLockedTransaction(editingTransaction);

  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [walletId, setWalletId] = useState('');
  const [date, setDate] = useState(() => getLocalDateString());
  const maxDate = getLocalDateString();
  const [desc, setDesc] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // Câu lỗi nào đang đi kèm nút "Xem bản mới" (thiết bị khác vừa sửa đúng khoản đang mở).
  const [conflictMsg, setConflictMsg] = useState('');
  const [isReloading, setIsReloading] = useState(false);
  // Lỗi nhập gắn vào ô (date / category); errorMsg chỉ còn cho lỗi lưu.
  const [fieldErrors, setFieldErrors] = useState({});
  const [amountError, setAmountError] = useState('');
  const [picker, setPicker] = useState(null); // phones: 'category' | 'date' | null
  // Máy tính: popover danh mục của danh sách nhóm đang mở.
  const [categoryRowOpen, setCategoryRowOpen] = useState(false);
  // Ghi bù: "Thêm tiếp" giữ form mở sau khi lưu (luôn tắt khi mở form); savedRun là dòng xác nhận + Hoàn tác.
  const [keepAdding, setKeepAdding] = useState(false);
  const [savedRun, setSavedRun] = useState(EMPTY_SAVED_RUN);
  const [isUndoing, setIsUndoing] = useState(false);
  const savedCountRef = useRef(0);
  // Tháng cũ đã xác nhận một lần trong lượt mở form này thì các khoản sau cùng tháng không hỏi lại.
  const confirmedMonthsRef = useRef(new Set());
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isTouch = useMediaQuery(TOUCH_QUERY);
  // Điện thoại: tờ chọn ngày và danh mục; desktop: tờ chọn danh mục đầy đủ từ chip "Thêm…".
  const activePicker = isOpen ? picker : null;

  const modalRef = useRef(null);
  const amountInputRef = useRef(null);
  const prevOpenRef = useRef(false);
  const prevEditIdRef = useRef(null);

  // Số tiền đã định dạng (50000 → 50.000) từ bàn phím số riêng hoặc bàn phím của máy (useMoneyField).
  const setAmountValue = useCallback((formatted, num) => {
    setAmount(formatted);
    if (num > 0) {
      setAmountError('');
      setErrorMsg('');
      setFieldErrors({});
    }
  }, []);
  // Điện thoại: dải gợi ý trên bàn phím số là các số tiền hay dùng của danh mục đang chọn.
  const frequentAmounts = useMemo(
    () => (isPhone ? pickFrequentAmounts(transactions, { type, category }).map((value) => ({ value })) : []),
    [isPhone, transactions, type, category]
  );
  const keypadCopy = getMoneyKeypadCopy(lang);
  const amountField = useMoneyField({
    inputRef: amountInputRef,
    value: amount,
    onValueChange: setAmountValue,
    action: 'submit',
    actionLabel: isEditing ? keypadCopy.update : keypadCopy.save,
    actionTone: type === 'income' ? 'income' : undefined,
    suggestions: frequentAmounts,
    suggestionsLabel: keypadCopy.suggestions(category ? label(category) : ''),
    // Thêm mới trên điện thoại: bàn phím số mở sẵn; sửa thì chỉ mở khi chạm ô số tiền.
    autoOpen: isOpen && !isEditing,
  });


  useTransactionDraft(isOpen && !isEditing, {
    type, amount: String(amount).replace(/\D/g, ''), category, walletId, date, desc, keepAdding,
    title: addTxnInitialState?.title,
  });

  // Fetch wallets if list is empty
  useEffect(() => {
    if (isOpen && wallets.length === 0) {
      fetchWallets();
    }
  }, [isOpen, wallets.length, fetchWallets]);

  // Khoản đang sửa, hay khoản nháp vừa mở lại (danh mục có thể chưa tải xong), giữ được danh mục của nó.
  const restored = !isEditing && Boolean(addTxnInitialState?.restored);
  const carried = editingTransaction || (restored ? addTxnInitialState : null);
  const carriedCategory = carried?.type === 'expense' ? carried.category : null;

  // Categories list based on selected transaction type
  const activeExpenseCats = useMemo(() => {
    const list = expenseCategories || EMPTY_EXPENSE_CATS;
    if (!carriedCategory || list.some((cat) => cat.name === carriedCategory)) return list;
    return [...list, { name: carriedCategory }];
  }, [expenseCategories, carriedCategory]);
  const activeIncomeCats = incomeCategories && incomeCategories.length > 0
    ? incomeCategories
    : DEFAULT_INCOME_CATEGORIES;

  const categories = type === 'expense' ? activeExpenseCats : activeIncomeCats;

  // "Thêm tiếp" trên điện thoại: danh mục hay đi cùng ngày với khoản vừa ghi. Không phụ thuộc danh mục đang chọn.
  const suggestNext = isPhone && !isEditing && keepAdding && type === 'expense'
    && savedRun.count > 0 && !savedRun.undone && savedRun.last?.type === 'expense';
  const nextCategories = useMemo(
    () => (suggestNext
      ? pickNextCategories(transactions, activeExpenseCats, { date, justSaved: savedRun.last.category })
      : []),
    [suggestNext, transactions, activeExpenseCats, date, savedRun]
  );

  const draftAmount = Number(String(amount).replace(/\D/g, ''));
  const {
    selectedPeriod, budgetReady, budgetError, setBudgetRetry, categoryMetrics, baselineMetrics, sortedCategories,
  } = useTransactionCategoryMetrics({
    isOpen, type, date, category, draftAmount, editingTransaction, transactions, categories, activeExpenseCats, t,
  });
  const originalPeriod = transactionMonth(editingTransaction);
  const historicalPeriod = [originalPeriod, selectedPeriod].filter((month) => month && month < getLocalMonthString());
  // Thu nhập mới: cho thấy trước số dư ví sau khi nhận, để người dùng kiểm tra đúng ví và đúng số.
  const incomeWallet = type === 'income' && !editingTransaction
    ? wallets.find((wallet) => String(wallet.id) === String(walletId)) : null;
  const incomeBalanceAfter = incomeWallet && draftAmount > 0 && Number.isSafeInteger(draftAmount)
    ? (incomeWallet.currentBalance ?? incomeWallet.initialBalance ?? 0) + draftAmount : null;

  // Initialize or reset form values only when modal is opened or target editing transaction changes
  useEffect(() => {
    if (!isOpen) {
      prevOpenRef.current = false;
      prevEditIdRef.current = null;
      return;
    }

    const isFirstOpen = !prevOpenRef.current && isOpen;
    const isEditTargetChanged = prevEditIdRef.current !== (editingTransaction?.id || null);

    if (isFirstOpen || isEditTargetChanged) {
      prevOpenRef.current = true;
      prevEditIdRef.current = editingTransaction?.id || null;
      setKeepAdding(!editingTransaction && Boolean(addTxnInitialState?.keepAdding));
      setSavedRun(EMPTY_SAVED_RUN);
      savedCountRef.current = 0;
      confirmedMonthsRef.current = new Set();

      if (editingTransaction) {
        setType(editingTransaction.type || 'expense');
        setAmount(
          editingTransaction.amount
            ? formatInputNumber(editingTransaction.amount)
            : ''
        );
        setCategory(editingTransaction.category || '');
        setWalletId(editingTransaction.walletId || '');
        setDate(
          editingTransaction.date
            ? typeof editingTransaction.date === 'string'
              ? editingTransaction.date.slice(0, 10)
              : getLocalDateString(editingTransaction.date)
            : getLocalDateString()
        );
        setDesc(editingTransaction.desc || '');
        setErrorMsg('');
        setFieldErrors({});
        setAmountError('');
      } else {
        // New transaction default state
        const targetType = addTxnInitialState?.type === 'income' ? 'income' : 'expense';
        setType(targetType);
        setAmount(
          addTxnInitialState?.amount
            ? formatInputNumber(addTxnInitialState.amount)
            : ''
        );
        // `sortedCategories` đi theo `type` hiện tại của form (form vẫn mounted giữa các lần mở),
        // nên chỉ dùng khi type đang là chi tiêu; ngược lại sẽ lấy nhầm danh mục thu nhập.
        const initialCats =
          targetType === 'income'
            ? activeIncomeCats
            : (type === 'expense' && sortedCategories.length > 0 ? sortedCategories : activeExpenseCats);
        // Phone: the category used last; desktop: the first quick chip (used most), not the first in the list.
        const preferredCat = defaultCategoryName(transactions, targetType, initialCats, isPhone);
        const defaultCat = addTxnInitialState?.category || preferredCat || initialCats[0]?.name || '';
        setCategory(defaultCat);
        setPicker(null);
        setDate(addTxnInitialState?.date || getLocalDateString());
        setDesc(addTxnInitialState?.desc || '');
        setErrorMsg('');
        setFieldErrors({});
        setAmountError('');

        // Preselect wallet: prioritize addTxnInitialState.walletId, then default wallet, then first wallet
        const targetWalletId = addTxnInitialState?.walletId;
        const targetWallet = targetWalletId ? wallets.find((w) => w.id === targetWalletId) : null;
        const defWallet = targetWallet || wallets.find((w) => w.isDefault) || wallets[0];
        if (defWallet) {
          setWalletId(defWallet.id);
        }
      }
    }
  }, [isOpen, editingTransaction, categories, wallets, sortedCategories, addTxnInitialState, activeIncomeCats, activeExpenseCats, isPhone, transactions, type]);

  // Lưới an toàn: danh mục đang chọn phải thuộc loại (chi tiêu/thu nhập) hiện tại, nếu không thì đặt lại.
  useEffect(() => {
    if (!isOpen || isEditing || !category) return;
    const list = type === 'expense'
      ? (sortedCategories.length > 0 ? sortedCategories : activeExpenseCats)
      : activeIncomeCats;
    if (list.length === 0) return;
    const lower = category.toLowerCase();
    if (list.some((c) => c.name.toLowerCase() === lower)) return;
    setCategory(defaultCategoryName(transactions, type, list, isPhone) || list[0]?.name || '');
  }, [isOpen, isEditing, category, type, sortedCategories, activeExpenseCats, activeIncomeCats, isPhone, transactions]);

  // Preselect category if empty when categories load
  useEffect(() => {
    if (isOpen && !isEditing && !category) {
      const list = type === 'expense' ? sortedCategories : activeIncomeCats;
      if (list.length > 0) {
        setCategory(defaultCategoryName(transactions, type, list, isPhone) || list[0]?.name || '');
      }
    }
  }, [isOpen, isEditing, category, type, sortedCategories, activeIncomeCats, isPhone, transactions]);

  // Preselect wallet if walletId is empty when wallets load
  useEffect(() => {
    if (isOpen && !isEditing && !walletId && wallets.length > 0) {
      const targetWalletId = addTxnInitialState?.walletId;
      const targetWallet = targetWalletId ? wallets.find((w) => w.id === targetWalletId) : null;
      const defWallet = targetWallet || wallets.find((w) => w.isDefault) || wallets[0];
      if (defWallet) {
        setWalletId(defWallet.id);
      }
    }
  }, [isOpen, isEditing, walletId, wallets, addTxnInitialState]);

  // The on-screen keyboard never opens by itself: on touch screens neither adding
  // nor editing focuses a field, so the form stays visible until a field is tapped.
  // With a mouse and keyboard (no on-screen keyboard), adding still starts in the
  // amount field. The focus trap moves focus into the dialog in every case.
  useEffect(() => {
    if (isOpen && !isEditing && !isTouch && amountInputRef.current) {
      return focusAfterOpen(amountInputRef);
    }
  }, [isOpen, isEditing, isTouch]);

  // Đóng mà không lưu (X, Esc, nền, vuốt, Hủy): nếu vừa ghi bù vài khoản thì báo tổng một lần.
  // Toast nằm dưới lớp phủ của hộp thoại nên chỉ báo sau khi đóng.
  const announceSavedRun = useCallback(() => {
    const saved = savedCountRef.current;
    savedCountRef.current = 0;
    if (saved > 0) {
      addToast({ type: 'success', message: getTransactionFormCopy(lang).runSummary(saved), dedupeKey: 'txn-keep-adding' });
    }
  }, [addToast, lang]);
  const { close, dismiss, closePicker, requestDismiss, handleEscape } = useModalDismiss({
    isSubmitting: isSubmitting || isUndoing, confirmationOpen, activePicker, categoryRowOpen,
    setPicker, setCategoryRowOpen, setErrorMsg, setFieldErrors, setAmountError, onDismiss: announceSavedRun,
  });
  // Deletes the saved entry (not the draft); the modal closes only once it is gone.
  const handleDelete = () => {
    if (!canDelete || isSubmitting || confirmationOpen) return;
    void requestDelete(editingTransaction, { onDeleted: close });
  };
  // Đổi ngày / danh mục thì lỗi của ô đó không còn đúng nữa.
  useEffect(() => {
    setFieldErrors((prev) => (prev.date || prev.category ? {} : prev));
  }, [date, category]);

  // Sau khi lưu ở chế độ "Thêm tiếp": chuột/bàn phím thì về ô số tiền; màn cảm ứng không tự bật bàn phím
  // của máy, chỉ cuộn form lên đầu để thấy dòng xác nhận và ô số tiền — có bàn phím số riêng thì giữ nó mở
  // để gõ ngay khoản kế tiếp.
  const focusNextEntry = () => {
    if (!isTouch) {
      amountInputRef.current?.focus();
      return;
    }
    if (amountField.enabled) {
      amountInputRef.current?.focus({ preventScroll: true });
      amountField.open();
    }
    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    modalRef.current?.querySelector('.txn-modal-body')?.scrollTo?.({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  // Giữ loại, ví, ngày, danh mục; xóa số tiền và ghi chú cho khoản kế tiếp.
  const continueAfterSave = (created, data) => {
    savedCountRef.current += 1;
    setSavedRun({ count: savedCountRef.current, undone: false, last: { id: created?.id || null, type: data.type,
      amount: data.amount, category: data.category, walletId: data.walletId, date: data.date, desc: data.desc } });
    setAmount('');
    setDesc('');
    setAmountError('');
    setFieldErrors({});
    setErrorMsg('');
    setPicker(null);
    setCategoryRowOpen(false);
    focusNextEntry();
  };

  // Hoàn tác khoản vừa lưu; nếu ô số tiền đang trống thì đưa khoản đó lại vào form để sửa rồi lưu lại.
  const handleUndoLast = async () => {
    const last = savedRun.last;
    if (!last?.id || savedRun.undone || isSubmitting || isUndoing || confirmationOpen) return;
    setIsUndoing(true);
    setErrorMsg('');
    try {
      await deleteTransaction(last.id);
      savedCountRef.current = Math.max(0, savedCountRef.current - 1);
      setSavedRun({ count: savedCountRef.current, last, undone: true });
      if (!String(amount).replace(/\D/g, '')) {
        setType(last.type);
        setAmount(formatInputNumber(last.amount));
        setCategory(last.category);
        if (last.walletId) setWalletId(last.walletId);
        setDate(last.date);
        setDesc(last.desc || '');
      }
      if (!isTouch) amountInputRef.current?.focus();
    } catch (err) {
      setErrorMsg(getUserErrorMessage(err, 'error.save'));
    } finally {
      setIsUndoing(false);
    }
  };

  // Switch type (expense <-> income) & preserve or reset category
  const handleTypeChange = (newType) => {
    if (type === newType) return;
    setType(newType);
    const newCategories = newType === 'expense' ? activeExpenseCats : activeIncomeCats;
    const exists = newCategories.some((c) => c.name.toLowerCase() === category.toLowerCase());
    if (!exists) {
      setCategory(defaultCategoryName(transactions, newType, newCategories, isPhone) || newCategories[0]?.name || '');
    }
  };


  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || isUndoing || confirmationOpen) return;
    setErrorMsg('');
    setFieldErrors({});
    setAmountError('');

    const cleanAmountStr = String(amount).replace(/\D/g, '');
    const numAmount = parseInt(cleanAmountStr, 10);

    if (!numAmount || numAmount <= 0) {
      setAmountError(t('transaction.amountPositive'));
      amountInputRef.current?.focus();
      amountField.open();
      return;
    }

    if (!Number.isSafeInteger(numAmount)) {
      setAmountError(t('transaction.amountRange'));
      return;
    }
    if (!selectedPeriod || !date) {
      setFieldErrors({ date: t('transaction.dateRequired') });
      return;
    }
    if (date > maxDate && date !== editingTransaction?.date?.slice?.(0, 10)) {
      setFieldErrors({ date: t('transaction.dateFuture') });
      return;
    }

    if (!category) {
      setFieldErrors({ category: t('transaction.chooseCategory') });
      return;
    }

    // Fallback wallet if none selected
    let targetWalletId = walletId;
    if (!isEditing && !targetWalletId && wallets.length > 0) {
      const defWallet = wallets.find((w) => w.isDefault) || wallets[0];
      targetWalletId = defWallet ? defWallet.id : null;
    }

    const transactionData = {
      type, amount: numAmount, category, walletId: targetWalletId || null, date, desc: desc.trim()
    };
    // Legacy entries can have no wallet. A note edit must not silently assign a default wallet.
    if (isEditing && (walletId || null) === (editingTransaction.walletId || null)) {
      delete transactionData.walletId;
    }
    const persist = async () => {
      if (isEditing) {
        const res = await updateTransaction(editingTransaction.id, transactionData);
        if (res?.success) {
          close();
          addToast({
            type: 'success',
            message: t('transaction.updated', { category: label(category), amount: formatCurrency(numAmount) })
          });
        }
      } else {
        const res = await addTransaction(transactionData);
        if (res?.success) {
          const createdTxn = res.data;
          if (keepAdding) {
            continueAfterSave(createdTxn, transactionData);
            return;
          }
          close();
          addToast({
            type: 'success',
            message: t('transaction.saved', { type: t(`type.${type}`).toLocaleLowerCase(intlLocale), amount: formatCurrency(numAmount), category: label(category) }),
            action: createdTxn?.id
              ? {
                  label: t('transaction.undo'),
                  onClick: () => {
                    undoAddTransaction(createdTxn.id);
                  }
                }
              : null
          });
        }
      }
    };
    setIsSubmitting(true);
    try {
      const preview = { ...editingTransaction, ...transactionData };
      if (preview.type !== 'transfer') preview.toWalletId = null;
      const month = transactionMonth(transactionData);
      if (requiresHistoricalConfirmation(editingTransaction, preview, getLocalMonthString())
        && (isEditing || !confirmedMonthsRef.current.has(month))) {
        await confirm({
          title: t('transaction.confirmHistorical'),
          message: historicalImpactMessage(editingTransaction, preview,
            { t, wallets: [...wallets, ...archivedWallets], locale: lang }),
          confirmText: t('transaction.confirmSave'), cancelText: t('common.cancel'),
          confirmVariant: 'primary',
          onConfirm: async () => {
            if (!isEditing) confirmedMonthsRef.current.add(month);
            try {
              await persist();
            } catch (err) {
              // Khoản đã đổi ở nơi khác thì xác nhận lại cũng vô ích: đóng hộp hỏi, báo ngay trên form.
              if (err?.code !== 'TRANSACTION_CHANGED') throw err;
              showSaveError(err);
            }
          }
        });
      } else {
        await persist();
      }
    } catch (err) {
      showSaveError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const showSaveError = (err) => {
    const changed = isEditing && err?.code === 'TRANSACTION_CHANGED';
    const message = changed ? formCopy.conflict : getUserErrorMessage(err, 'error.save');
    setConflictMsg(changed ? message : '');
    setErrorMsg(message);
  };

  // Bấm Lưu lại với bản cũ sẽ bị từ chối mãi: nạp bản mới vào form, không tự ghi đè, không tự đóng.
  const viewLatest = async () => {
    const id = editingTransaction.id;
    setIsReloading(true);
    const result = await useTransactionStore.getState().fetchTransactions();
    setIsReloading(false);
    const { editingTransaction: stillOpen, transactions: fresh } = useTransactionStore.getState();
    if (stillOpen?.id !== id) return;
    if (!result?.success) {
      setConflictMsg(result?.error || '');
      setErrorMsg(result?.error || '');
      return;
    }
    const latest = fresh.find((item) => item.id === id);
    if (!latest) {
      setConflictMsg('');
      setErrorMsg(formCopy.conflictGone);
      return;
    }
    // Cùng id nên form không tự nạp lại: quên id đang giữ rồi mở bản mới.
    prevEditIdRef.current = null;
    openEditTransaction(latest);
  };

  const formCopy = getTransactionFormCopy(lang);
  const errorAction = isEditing && errorMsg && errorMsg === conflictMsg
    ? { label: formCopy.viewLatest, onClick: viewLatest, disabled: isReloading }
    : null;
  const quickCategories = useMemo(
    () => pickQuickCategories(type === 'expense' ? sortedCategories : activeIncomeCats, transactions, type, category),
    [type, sortedCategories, activeIncomeCats, transactions, category]
  );
  const incomeWalletNow = type === 'income' ? wallets.find((wallet) => String(wallet.id) === String(walletId)) : null;
  const incomeLine = incomeBalanceAfter !== null
    ? formCopy.balanceAfter({ wallet: incomeWallet.name, amount: formatCurrency(incomeBalanceAfter) })
    : incomeWalletNow
      ? formCopy.balanceNow({ wallet: incomeWalletNow.name, amount: formatCurrency(incomeWalletNow.currentBalance ?? incomeWalletNow.initialBalance ?? 0) })
      : '';

  if (!isOpen) return null;

  return (
    <FormDialog
      className={isPhone ? undefined : 'txn-modal-card--pinned'}
      onClose={requestDismiss}
      onCloseButton={dismiss}
      closeDisabled={confirmationOpen}
      onEscape={handleEscape}
      busy={isSubmitting || isUndoing}
      panelRef={modalRef}
      titleId="txn-modal-title"
      swipeToClose={!activePicker}
      headerInert={Boolean(activePicker)}
      title={isEditing
        ? t('transaction.edit')
        : addTxnInitialState?.title && type === addTxnInitialState?.type
          ? addTxnInitialState.title
          : type === 'income'
            ? t('transaction.addIncome')
            : t('transaction.add')}
    >
        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate inert={activePicker ? true : undefined}>
          <DialogBody className={`txn-modal-body--transaction${isPhone ? '' : ' txn-p3'}`}>
          {restored && savedRun.count === 0 && <div className="txn-period-notice" role="status">
            <span>{formCopy.draftRestored}</span>
          </div>}
          {!isEditing && <SavedRunStatus run={savedRun} copy={formCopy} onUndo={handleUndoLast}
            disabled={isSubmitting || isUndoing || confirmationOpen} />}
          {isPhone ? (<>
            {historicalPeriod.length > 0 && <div className="txn-period-notice" role="status">
              <strong>{t('transaction.historicalPeriod', { month: formatDate(`${historicalPeriod[0]}-01`, 'month', { locale: lang }) })}</strong>
              <span>{t('transaction.historicalHint')}</span>
            </div>}
            {/* 1. Type toggle */}
            <div className="txn-type-toggle" role="group" aria-label={t('transaction.type')}>
              <button
                type="button"
                className={`txn-type-btn txn-type-btn--expense ${type === 'expense' ? 'active' : ''}`}
                onClick={() => handleTypeChange('expense')}
                aria-pressed={type === 'expense'}
              >
                <ArrowUpRightOutlineIcon size={16} />
                <span>{t('type.expense')}</span>
              </button>
              <button
                type="button"
                className={`txn-type-btn txn-type-btn--income ${type === 'income' ? 'active' : ''}`}
                onClick={() => handleTypeChange('income')}
                aria-pressed={type === 'income'}
              >
                <ArrowDownLeftOutlineIcon size={16} />
                <span>{t('type.income')}</span>
              </button>
            </div>

            {/* 2. Amount field */}
            <TransactionAmountField type={type} amountError={amountError} amountInputRef={amountInputRef} inputProps={amountField.inputProps} />

            {/* 3. Smart Category Selection Grid */}
            <TransactionCategoryField aside={nextCategories.length > 0 ? (
              <NextCategoryChips categories={nextCategories} selected={category} onPick={setCategory} groupLabel={formCopy.nextCategories} />
            ) : null} error={fieldErrors.category} baselineMetrics={baselineMetrics} budgetError={budgetError} budgetReady={budgetReady} category={category} categoryMetrics={categoryMetrics} close={dismiss} draftAmount={draftAmount} isPhone={isPhone} navigateTo={navigateTo} selectedPeriod={selectedPeriod} setBudgetRetry={setBudgetRetry} setCategory={setCategory} setPicker={setPicker} sortedCategories={sortedCategories} type={type} />

            {/* 4. Ví và 5. Ngày: chung một hàng trên desktop (hộp thoại ~600px), xếp dọc trên điện thoại */}
            <div className="txn-field-row">
            <FormField label={t(type === 'expense' ? 'transaction.expenseWallet' : 'transaction.incomeWallet')} htmlFor="txn-wallet-select">
              <CustomWalletDropdown
                id="txn-wallet-select"
                wallets={wallets}
                value={walletId}
                onChange={setWalletId}
                placeholder={t('transaction.chooseWallet')}
              />
              {incomeBalanceAfter !== null && (
                <p className="txn-field-hint txn-field-hint--income" aria-live="polite">
                  {t('transaction.balanceAfterIncome', { amount: formatCurrency(incomeBalanceAfter) })}
                </p>
              )}
            </FormField>

            <TransactionDateField error={fieldErrors.date} date={date} isPhone={isPhone} maxDate={maxDate} setDate={setDate} setPicker={setPicker} />
            </div>

            {/* 6. Description Note */}
            <FormField label={t('transaction.note')} htmlFor="txn-desc-input" optional>
              <input
                id="txn-desc-input"
                type="text"
                className="txn-input"
                placeholder={t('transaction.notePlaceholder')}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                maxLength={100}
              />
            </FormField>

            {!isEditing && <KeepAddingToggle variant="row" checked={keepAdding} onChange={setKeepAdding} copy={formCopy} />}

            {isEditing && <TransactionRevisionHistory key={editingTransaction.id}
              transactionId={editingTransaction.id} wallets={[...wallets, ...archivedWallets]} />}

            {/* Lỗi lưu từ máy chủ; lỗi nhập nằm dưới từng ô */}
            <FormErrorBanner message={errorMsg} action={errorAction} icon={<Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />} />
          </>) : (<>
            {/* Máy tính, "Phương án 3": số tiền lớn → chip nhanh → danh sách nhóm. Điện thoại giữ bố cục cũ. */}
            <div className="txn-type-toggle txn-type-toggle--segmented" role="group" aria-label={t('transaction.type')}>
              <button
                type="button"
                className={`txn-type-btn txn-type-btn--expense ${type === 'expense' ? 'active' : ''}`}
                onClick={() => handleTypeChange('expense')}
                aria-pressed={type === 'expense'}
              >
                <span>{t('type.expense')}</span>
              </button>
              <button
                type="button"
                className={`txn-type-btn txn-type-btn--income ${type === 'income' ? 'active' : ''}`}
                onClick={() => handleTypeChange('income')}
                aria-pressed={type === 'income'}
              >
                <span>{t('type.income')}</span>
              </button>
            </div>

            <TransactionHero
              type={type} amount={amount} amountError={amountError} amountInputRef={amountInputRef}
              handleAmountChange={amountField.inputProps.onChange} category={category} categoryMetrics={categoryMetrics}
              baselineMetrics={baselineMetrics} budgetReady={budgetReady} budgetError={budgetError}
              selectedPeriod={selectedPeriod} draftAmount={draftAmount} setBudgetRetry={setBudgetRetry}
              onSetLimit={() => { dismiss(); navigateTo('plan', 'budgets'); }}
              incomeLine={incomeLine}
              periodNotice={historicalPeriod.length > 0 && <div className="txn-period-notice" role="status">
                <strong>{t('transaction.historicalPeriod', { month: formatDate(`${historicalPeriod[0]}-01`, 'month', { locale: lang }) })}</strong>
                <span>{t('transaction.historicalHint')}</span>
              </div>}
            />

            <TransactionQuickChips categories={quickCategories} category={category} setCategory={setCategory}
              ariaLabel={formCopy.quickCategories} />

            {type === 'expense' && sortedCategories.length === 0 && (
              <div className="txn-empty-categories" role="status">
                <h4 className="txn-empty-title">{t('transaction.noCategory')}</h4>
                <p className="txn-empty-desc">{t('transaction.noCategoryHint')}</p>
                <button type="button" className="txn-empty-cta-btn" onClick={() => { dismiss(); navigateTo('plan', 'budgets'); }}>
                  {t('transaction.setupCategory')}
                </button>
              </div>
            )}

            <div className="txn-list-group">
              <TransactionCategoryRow type={type} category={category} categories={sortedCategories}
                metrics={baselineMetrics} setCategory={setCategory} open={categoryRowOpen} setOpen={setCategoryRowOpen}
                invalid={Boolean(fieldErrors.category)} describedBy={fieldErrors.category ? 'txn-list-error' : undefined}
                copy={formCopy} />
              <TransactionWalletRow type={type} wallets={wallets} walletId={walletId} setWalletId={setWalletId}
                placeholder={t('transaction.chooseWallet')} copy={formCopy} />
              <TransactionDateRow date={date} setDate={setDate} maxDate={maxDate}
                invalid={Boolean(fieldErrors.date)} describedBy={fieldErrors.date ? 'txn-list-error' : undefined}
                copy={formCopy} />
              <TransactionNoteRow desc={desc} setDesc={setDesc} copy={formCopy} />
            </div>
            {(fieldErrors.category || fieldErrors.date) && (
              <p id="txn-list-error" className="form-field-error" role="alert">
                <Icon name="alertCircle" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                <span>{fieldErrors.category || fieldErrors.date}</span>
              </p>
            )}

            {isEditing && <TransactionRevisionHistory key={editingTransaction.id}
              transactionId={editingTransaction.id} wallets={[...wallets, ...archivedWallets]} />}

            <FormErrorBanner message={errorMsg} action={errorAction} icon={<Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />} />
          </>)}
          </DialogBody>

          {/* 7. Footer CTA Actions */}
          <TransactionFooterActions canDelete={canDelete} close={dismiss} draftAmount={draftAmount} handleDelete={handleDelete} isEditing={isEditing} isPhone={isPhone} isSubmitting={isSubmitting || isUndoing} type={type}
            keepAdding={keepAdding} setKeepAdding={setKeepAdding} />
        </form>
        {amountField.keypad}

        {activePicker === 'category' && (
          <TransactionSheet title={t('transaction.chooseCategory')} onClose={closePicker}>
            <CategoryPickerList
              type={type}
              categories={sortedCategories}
              selected={category}
              metrics={baselineMetrics}
              onPick={(name) => { setCategory(name); closePicker(); }}
            />
          </TransactionSheet>
        )}
        {activePicker === 'date' && (
          <TransactionSheet title={t('transaction.pickDate')} onClose={closePicker}>
            <DateSheetContent
              value={date}
              todayIso={maxDate}
              onPick={(iso) => { setDate(iso); closePicker(); }}
              onEscape={closePicker}
            />
          </TransactionSheet>
        )}
    </FormDialog>
  );
}
