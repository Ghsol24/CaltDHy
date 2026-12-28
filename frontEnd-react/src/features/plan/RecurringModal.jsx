import { getUserErrorMessage } from '../../utils/userErrors';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useJarStore } from '../../stores/useJarStore';
import { useWalletStore } from '../../stores/useWalletStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useToastStore } from '../../stores/useToastStore';
import { FormDialog, DialogBody, DialogFooter } from '../../components/ui/FormDialog';
import { Button } from '../../components/ui/Button';
import { FormErrorBanner } from '../../components/ui/FormErrorBanner';
import { formatCurrency, formatInputNumber, getLocalDateString } from '../../utils/formatters';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, getCategoryIcon } from '../../utils/categories';
import { ArrowUpRightOutlineIcon, ArrowDownLeftOutlineIcon } from '../../utils/categoryIcons';
import { detectBrandInfo } from '../../utils/brandDetection';
import { useTranslation } from '../../i18n/useTranslation';
import { translateLegacyText } from '../../i18n/legacyTranslations';
import { isInstallmentEnded, isValidInstallmentEndDate } from '../../utils/installmentTerm';

import { Icon } from '../../components/ui/AppIcons';
import { getRecurringFormCopy } from './recurring/recurringFormCopy';
import { RecurringCategoryRow } from './recurring/RecurringCategoryRow';
import { RecurringNotesSection } from './recurring/RecurringNotesSection';
import { RecurringScheduleSection } from './recurring/RecurringScheduleSection';
import { useMoneyField } from '../../components/ui/money-keypad/useMoneyField';
import { RecurringIdentitySection } from './recurring/RecurringIdentitySection';
import '../../components/ui/list-rows.css';
import './recurring-modal.css';
import { focusAfterOpen } from '../../utils/focusAfterOpen';

export function RecurringModal({ isOpen, onClose, installmentToEdit = null }) {
  const { lang } = useTranslation();
  const copy = getRecurringFormCopy(lang);
  const { createInstallment, updateInstallment } = useJarStore();
  const { wallets } = useWalletStore();
  const { expenseCategories, incomeCategories, budgets, transactions, setExpenseCategories } = useTransactionStore();
  const { addToast } = useToastStore();

  // 1. Đồng bộ hoàn chỉnh danh mục từ thiết lập của người dùng
  const syncedExpenseCategories = useMemo(() => {
    const map = new Map();

    // Lấy từ expenseCategories được user cấu hình trong store & localStorage
    if (Array.isArray(expenseCategories) && expenseCategories.length > 0) {
      expenseCategories.forEach((c) => {
        if (c && c.name && !map.has(c.name.toLowerCase())) {
          map.set(c.name.toLowerCase(), { name: c.name, icon: c.icon || getCategoryIcon(c.name, 'expense') });
        }
      });
    }

    // Lấy thêm từ budgets nếu user có tạo hạn mức ngân sách tùy chỉnh
    if (budgets && typeof budgets === 'object') {
      Object.keys(budgets).forEach((bName) => {
        if (bName && !map.has(bName.toLowerCase())) {
          map.set(bName.toLowerCase(), { name: bName, icon: getCategoryIcon(bName, 'expense') });
        }
      });
    }

    // Lấy thêm từ transactions nếu có danh mục tùy biến từ giao dịch chi tiêu
    if (Array.isArray(transactions)) {
      transactions.forEach((t) => {
        if (t.type === 'expense' && t.category && !map.has(t.category.toLowerCase())) {
          map.set(t.category.toLowerCase(), { name: t.category, icon: getCategoryIcon(t.category, 'expense') });
        }
      });
    }

    // Fallback danh mục mặc định nếu rỗng
    if (map.size === 0) {
      DEFAULT_EXPENSE_CATEGORIES.forEach((d) => {
        map.set(d.name.toLowerCase(), { name: d.name, icon: d.icon });
      });
    }

    return Array.from(map.values());
  }, [expenseCategories, budgets, transactions]);

  // Loại khoản định kỳ chỉ chọn được lúc tạo; backend không cho đổi sau đó.
  const [type, setType] = useState(installmentToEdit?.type === 'income' ? 'income' : 'expense');
  const isIncome = type === 'income';

  const syncedIncomeCategories = useMemo(() => {
    const map = new Map();
    const add = (categoryName) => {
      if (categoryName && !map.has(categoryName.toLowerCase())) {
        map.set(categoryName.toLowerCase(), { name: categoryName, icon: getCategoryIcon(categoryName, 'income') });
      }
    };
    (Array.isArray(incomeCategories) ? incomeCategories : []).forEach((c) => add(c?.name));
    (Array.isArray(transactions) ? transactions : []).forEach((txn) => {
      if (txn.type === 'income' && !txn.jarId) add(txn.category);
    });
    DEFAULT_INCOME_CATEGORIES.forEach((c) => add(c.name));
    return Array.from(map.values());
  }, [incomeCategories, transactions]);
  const activeCategories = isIncome ? syncedIncomeCategories : syncedExpenseCategories;
  const defaultCategoryFor = (nextType) => {
    const list = nextType === 'income' ? syncedIncomeCategories : syncedExpenseCategories;
    const preferred = nextType === 'income' ? 'Salary' : 'Housing & Bills';
    return list.some((c) => c.name === preferred) ? preferred : (list[0]?.name || preferred);
  };

  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [walletId, setWalletId] = useState('');
  const [amount, setAmount] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [nextDueDate, setNextDueDate] = useState(() => getLocalDateString());
  const [hasEndDate, setHasEndDate] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // Lỗi nhập gắn vào từng ô (name / amount / date / endDate / wallet); errorMsg chỉ còn cho lỗi lưu.
  const [fieldErrors, setFieldErrors] = useState({});

  // Mỗi lúc chỉ một bảng chọn mở: 'category' | 'wallet' | 'cycle' | null
  const [openMenu, setOpenMenu] = useState(null);

  // Quick Inline Category Creation
  const [isAddingNewCategory, setIsAddingNewCategory] = useState(false);
  const [newCatInputName, setNewCatInputName] = useState('');

  const nameInputRef = useRef(null);
  const amountInputRef = useRef(null);
  // Điện thoại: Số tiền mỗi kỳ dùng bàn phím số riêng; "Xong" thu bàn phím.
  const amountField = useMoneyField({
    inputRef: amountInputRef,
    value: amount,
    onValueChange: (formatted) => {
      setFieldErrors((prev) => (prev.amount ? { ...prev, amount: undefined } : prev));
      setAmount(formatted);
    },
  });


  // Đổi ngày / ví thì lỗi của các ô đó không còn đúng nữa.
  useEffect(() => {
    setFieldErrors((prev) => (prev.date || prev.endDate || prev.wallet
      ? { ...prev, date: undefined, endDate: undefined, wallet: undefined }
      : prev));
  }, [nextDueDate, endDate, hasEndDate, walletId]);

  const toggleMenu = useCallback((menu, open) => {
    setOpenMenu(open ? menu : null);
    setIsAddingNewCategory(false);
  }, []);
  const menuToggle = useMemo(() => ({
    category: (open) => toggleMenu('category', open),
    wallet: (open) => toggleMenu('wallet', open),
    cycle: (open) => toggleMenu('cycle', open),
  }), [toggleMenu]);

  useEffect(() => {
    if (!isOpen) return;

    const initialType = installmentToEdit?.type === 'income' ? 'income' : 'expense';
    const defaultCatName = defaultCategoryFor(initialType);
    setType(initialType);

    if (installmentToEdit) {
      setName(installmentToEdit.name || '');
      setCategory(installmentToEdit.category || defaultCatName);
      const savedWalletId = installmentToEdit.walletId ? String(installmentToEdit.walletId) : '';
      setWalletId(wallets.some((wallet) => String(wallet.id) === savedWalletId)
        ? savedWalletId : '');
      setAmount(installmentToEdit.amount ? formatInputNumber(installmentToEdit.amount) : '');
      setCycle(installmentToEdit.cycle || 'monthly');
      setNextDueDate(installmentToEdit.nextDueDate ? String(installmentToEdit.nextDueDate).slice(0, 10) : getLocalDateString());
      setHasEndDate(Boolean(installmentToEdit.endDate));
      setEndDate(installmentToEdit.endDate ? String(installmentToEdit.endDate).slice(0, 10) : '');
      setNote(installmentToEdit.note || installmentToEdit.desc || '');
    } else {
      setName('');
      setCategory(defaultCatName);
      setWalletId(wallets[0]?.id || '');
      setAmount('');
      setCycle('monthly');
      setNextDueDate(getLocalDateString());
      setHasEndDate(false);
      setEndDate('');
      setNote('');
    }

    setOpenMenu(null);
    setIsAddingNewCategory(false);
    setNewCatInputName('');
    setErrorMsg('');
    setFieldErrors({});

    return focusAfterOpen(nameInputRef);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- category lists only seed the form when it opens
  }, [isOpen, installmentToEdit, wallets]);

  // Khi người dùng gõ tên khoản chi, tự động gợi ý danh mục và ghi chú thông minh
  const handleNameChange = (e) => {
    const val = e.target.value;
    setName(val);
    setFieldErrors((prev) => (prev.name ? { ...prev, name: undefined } : prev));

    if (!installmentToEdit && !isIncome) {
      const brand = detectBrandInfo(val);
      if (brand.brandKey !== 'default') {
        // Tìm xem danh mục gợi ý có khớp với danh mục của user không
        const matchedUserCat = syncedExpenseCategories.find(
          (c) => c.name.toLowerCase() === brand.categoryDefault.toLowerCase()
        );
        if (matchedUserCat) {
          setCategory(matchedUserCat.name);
        } else {
          setCategory(brand.categoryDefault);
        }
        if (!note && brand.noteDefault) {
          setNote(translateLegacyText(lang, brand.noteDefault));
        }
      }
    }
  };

  // Tạo nhanh danh mục mới trực tiếp trong dropdown
  const handleCreateNewCategory = async (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    const trimmed = newCatInputName.trim();
    if (!trimmed) return;

    const existing = syncedExpenseCategories.find(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
    );

    if (existing) {
      setCategory(existing.name);
    } else {
      const newCategoryObj = {
        name: trimmed,
        icon: getCategoryIcon(trimmed, 'expense')
      };
      const updatedList = [...syncedExpenseCategories, newCategoryObj];
      try { await setExpenseCategories(updatedList); }
      catch (error) {
        addToast({ type: 'error', dedupeKey: 'recurring-add-category', message: getUserErrorMessage(error, 'error.save') });
        return;
      }
      setCategory(trimmed);
      addToast({
        type: 'success',
        dedupeKey: 'recurring-add-category',
        message: `Đã thêm danh mục mới "${trimmed}" vào hệ thống.`
      });
    }

    setIsAddingNewCategory(false);
    setNewCatInputName('');
    setOpenMenu(null);
  };

  if (!isOpen) return null;

  // Trên điện thoại, dòng vừa hiện ra có thể nằm dưới chân form.
  const revealRow = (id) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'nearest' }));
  const failRow = (field, message) => {
    setFieldErrors({ [field]: message });
    revealRow({ date: 'rec-date-error', endDate: 'rec-end-date-error', wallet: 'rec-wallet-error' }[field]);
  };
  const handleHasEndDateChange = (checked) => {
    setHasEndDate(checked);
    if (checked) revealRow('rec-term-date');
  };

  const handleTypeChange = (nextType) => {
    if (nextType === type) return;
    setType(nextType);
    setCategory(defaultCategoryFor(nextType));
    setOpenMenu(null);
    setIsAddingNewCategory(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setFieldErrors({});

    if (!name.trim()) {
      setFieldErrors({ name: isIncome ? 'Vui lòng nhập tên khoản thu định kỳ.' : 'Vui lòng nhập tên khoản định kỳ hoặc trả góp.' });
      nameInputRef.current?.focus();
      return;
    }

    const cleanAmount = parseInt(String(amount).replace(/\D/g, ''), 10);
    if (!cleanAmount || cleanAmount <= 0) {
      setFieldErrors({ amount: 'Vui lòng nhập số tiền hợp lệ (> 0).' });
      document.getElementById('rec-amount')?.focus();
      return;
    }

    if (!nextDueDate) {
      failRow('date', isIncome ? 'Vui lòng chọn ngày nhận tiền.' : 'Vui lòng chọn ngày đến hạn thanh toán.');
      return;
    }

    if (hasEndDate && !isValidInstallmentEndDate(endDate)) {
      failRow('endDate', 'Vui lòng chọn ngày kết thúc hợp lệ.');
      return;
    }

    if (!installmentToEdit && hasEndDate && endDate < nextDueDate) {
      failRow('endDate', 'Ngày kết thúc không được trước ngày đến hạn đầu tiên.');
      return;
    }

    const savedWalletUnavailable = Boolean(installmentToEdit?.walletId)
      && !wallets.some((wallet) => String(wallet.id) === String(installmentToEdit.walletId));
    const willBeEnded = isInstallmentEnded({ nextDueDate, endDate: hasEndDate ? endDate : null });
    if (savedWalletUnavailable && !walletId && !willBeEnded) {
      failRow('wallet', 'Vui lòng chọn ví đang hoạt động trước khi tiếp tục khoản định kỳ.');
      return;
    }

    const brand = isIncome ? { brandKey: 'default' } : detectBrandInfo(name.trim());
    const finalCategory = category || brand.categoryDefault || defaultCategoryFor(type);

    const payload = {
      ...(installmentToEdit ? {} : { type }),
      name: name.trim(),
      category: finalCategory,
      ...((savedWalletUnavailable && !walletId) ? {} : { walletId: walletId || wallets[0]?.id || null }),
      amount: cleanAmount,
      cycle,
      nextDueDate,
      endDate: hasEndDate ? endDate : null,
      note: note.trim(),
      brandKey: brand.brandKey
    };

    setIsSubmitting(true);
    try {
      if (installmentToEdit) {
        await updateInstallment(installmentToEdit.id, payload);
        addToast({
          type: 'success',
          message: `Đã cập nhật khoản định kỳ "${name.trim()}".`
        });
      } else {
        await createInstallment(payload);
        addToast({
          type: 'success',
          message: `Đã tạo khoản ${isIncome ? 'thu ' : ''}định kỳ "${name.trim()}" (${formatCurrency(cleanAmount)}/${cycle === 'yearly' ? 'năm' : cycle === 'quarterly' ? 'quý' : 'tháng'}).`
        });
      }

      setIsSubmitting(false);
      onClose();
    } catch (err) {
      setIsSubmitting(false);
      setErrorMsg(getUserErrorMessage(err, 'error.save'));
    }
  };

  const selectedWallet = wallets.find((w) => String(w.id) === String(walletId))
    || (installmentToEdit ? null : wallets[0]);
  const hasArchivedWallet = Boolean(installmentToEdit?.walletId)
    && !wallets.some((wallet) => String(wallet.id) === String(installmentToEdit.walletId))
    && !walletId;
  const originalDueDate = installmentToEdit?.nextDueDate ? String(installmentToEdit.nextDueDate).slice(0, 10) : '';
  const schedule = {
    nextDueDate,
    cycle,
    endDate: hasEndDate ? endDate : '',
    // Cùng quy tắc với máy chủ: giữ ngày gốc của khoản cho tới khi người dùng chọn ngày khác.
    dueDay: nextDueDate === originalDueDate ? installmentToEdit?.dueDay : undefined,
  };

  return (
    <FormDialog
      onClose={onClose}
      busy={isSubmitting}
      className="recurring-modal-dialog"
      titleId="recurring-modal-title"
      title={installmentToEdit ? 'Chỉnh sửa khoản định kỳ' : 'Thêm khoản định kỳ'}
    >
        <form onSubmit={handleSubmit} noValidate>
          <DialogBody>
            {/* Loại khoản định kỳ: chỉ chọn khi tạo mới */}
            {!installmentToEdit && (
              <div className="txn-type-toggle recurring-modal-type-toggle" role="group" aria-label="Loại khoản định kỳ">
                <button type="button" className={`txn-type-btn txn-type-btn--expense ${!isIncome ? 'active' : ''}`} onClick={() => handleTypeChange('expense')} aria-pressed={!isIncome}>
                  <ArrowUpRightOutlineIcon size={16} />
                  <span>Khoản chi</span>
                </button>
                <button type="button" className={`txn-type-btn txn-type-btn--income ${isIncome ? 'active' : ''}`} onClick={() => handleTypeChange('income')} aria-pressed={isIncome}>
                  <ArrowDownLeftOutlineIcon size={16} />
                  <span>Khoản thu</span>
                </button>
              </div>
            )}
            <RecurringIdentitySection copy={copy} errors={fieldErrors} isIncome={isIncome} name={name} onNameChange={handleNameChange} nameInputRef={nameInputRef}
              amountInputRef={amountInputRef} amountInputProps={amountField.inputProps} schedule={schedule} />

            <div className="txn-list-group recurring-rows">
              <RecurringCategoryRow copy={copy} isIncome={isIncome} category={category} categories={activeCategories} setCategory={setCategory}
                open={openMenu === 'category'} onOpenChange={menuToggle.category}
                isAddingNewCategory={isAddingNewCategory} setIsAddingNewCategory={setIsAddingNewCategory}
                newCatInputName={newCatInputName} setNewCatInputName={setNewCatInputName} handleCreateNewCategory={handleCreateNewCategory} />
              <RecurringScheduleSection copy={copy} errors={fieldErrors} isIncome={isIncome} wallets={wallets} selectedWallet={selectedWallet}
                setWalletId={setWalletId} hasArchivedWallet={hasArchivedWallet} cycle={cycle} setCycle={setCycle}
                nextDueDate={nextDueDate} setNextDueDate={setNextDueDate} hasEndDate={hasEndDate} onHasEndDateChange={handleHasEndDateChange}
                endDate={endDate} setEndDate={setEndDate} endDateMin={installmentToEdit ? undefined : nextDueDate}
                openMenu={openMenu} menuToggle={menuToggle} />
              <RecurringNotesSection copy={copy} note={note} setNote={setNote} />
            </div>

            {/* Lỗi lưu từ máy chủ; lỗi nhập nằm dưới từng ô */}
            <FormErrorBanner message={errorMsg} icon={<Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />} />
          </DialogBody>

          <DialogFooter>
            <Button variant="secondary" size="lg" className="txn-btn-cancel" onClick={onClose} disabled={isSubmitting}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" size="lg" className="txn-btn-submit" loading={isSubmitting}>
              {isSubmitting ? 'Đang lưu...' : installmentToEdit ? 'Lưu thay đổi' : 'Tạo khoản định kỳ'}
            </Button>
          </DialogFooter>
        </form>
        {amountField.keypad}
    </FormDialog>
  );
}
