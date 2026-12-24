import { getUserErrorMessage } from '../../utils/userErrors';
import React, { useState, useEffect, useRef, useId } from 'react';
import { useWalletStore } from '../../stores/useWalletStore';
import { useToastStore } from '../../stores/useToastStore';
import { FormDialog, DialogBody, DialogFooter } from '../../components/ui/FormDialog';
import { Button } from '../../components/ui/Button';
import { FormErrorBanner } from '../../components/ui/FormErrorBanner';
import { SwitchInput } from '../../components/ui/SwitchInput';
import { WalletOutlineIcon } from '../../components/ui/WalletOutlineIcon';
import { JerryPeek } from '../../components/ui/jerry/JerryPeek';
import { formatCurrency, formatInputNumber } from '../../utils/formatters';
import { useTranslation } from '../../i18n/useTranslation';
import { useRadioArrows } from '../transactions/modal/useRadioArrows';

import { Icon } from '../../components/ui/AppIcons';
import { useMoneyField } from '../../components/ui/money-keypad/useMoneyField';
import './wallet-dialogs.css';
import { focusAfterOpen } from '../../utils/focusAfterOpen';
import { getWalletFormCopy } from './walletFormCopy';

const WALLET_TYPES = ['cash', 'bank', 'credit', 'e-wallet'];
const amountOf = (text) => Number(String(text).replace(/\D/g, '')) || 0;

/** Lỗi nhập nằm ngay trên mặt ví: nền sáng riêng để chữ đỏ đọc được trên mọi màu ví. */
function FaceError({ id, children }) {
  return (
    <p id={id} className="wallet-face__error" role="alert">
      <Icon name="alertCircle" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <span>{children}</span>
    </p>
  );
}

function SwitchRow({ title, hint, checked, onChange }) {
  const id = useId();
  return (
    <label className="wallet-switch-row">
      <span className="wallet-switch-row__copy">
        <strong id={`${id}-title`}>{title}</strong>
        <span id={`${id}-hint`}>{hint}</span>
      </span>
      <SwitchInput checked={checked} onChange={onChange} aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} />
    </label>
  );
}

export function WalletModal({ isOpen, onClose, walletToEdit = null, returnFocusRef }) {
  const formId = useId();
  const { lang } = useTranslation();
  const copy = getWalletFormCopy(lang);
  const { createWallet, updateWallet } = useWalletStore();
  const { addToast } = useToastStore();

  const isEditing = Boolean(walletToEdit);

  const [name, setName] = useState('');
  const [type, setType] = useState('cash');
  const [balance, setBalance] = useState('');
  // Chưa chạm vào ô số dư thì khi lưu không gửi số dư: ví giữ nguyên con số cũ, kể cả số âm.
  const [balanceTouched, setBalanceTouched] = useState(false);
  // Thẻ cũ lưu nợ thành số dương: chỉ đổi dấu khi người dùng bấm "Đổi thành đang nợ".
  const [surplusToDebt, setSurplusToDebt] = useState(false);
  const [creditLimit, setCreditLimit] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [isExcludedFromTotal, setIsExcludedFromTotal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [nameError, setNameError] = useState('');
  // Bấm lưu mà nợ vượt hạn mức thì hiện lỗi; sửa đúng số là lỗi tự mất.
  const [checksCredit, setChecksCredit] = useState(false);

  const nameInputRef = useRef(null);
  const balanceInputRef = useRef(null);
  const limitInputRef = useRef(null);
  const { groupRef: typeGroupRef, onKeyDown: onTypeKeyDown } = useRadioArrows();
  // Điện thoại: Số dư và Hạn mức dùng bàn phím số riêng; "Xong" thu bàn phím để về các ô còn lại.
  const balanceField = useMoneyField({
    inputRef: balanceInputRef,
    value: balance,
    onValueChange: (formatted) => { setBalance(formatted); setBalanceTouched(true); },
  });
  const limitField = useMoneyField({ inputRef: limitInputRef, value: creditLimit, onValueChange: (formatted) => setCreditLimit(formatted) });

  useEffect(() => {
    if (!isOpen) return;
    setName(walletToEdit?.name || '');
    setType(walletToEdit?.type || 'cash');
    setBalance(walletToEdit ? formatInputNumber(walletToEdit.initialBalance) : '');
    setBalanceTouched(false);
    setSurplusToDebt(false);
    setCreditLimit(walletToEdit?.creditLimit > 0 ? formatInputNumber(walletToEdit.creditLimit) : '');
    setIsDefault(Boolean(walletToEdit?.isDefault));
    setIsExcludedFromTotal(Boolean(walletToEdit?.isExcludedFromTotal));
    setErrorMsg('');
    setNameError('');
    setChecksCredit(false);

    return focusAfterOpen(nameInputRef);
  }, [isOpen, walletToEdit]);

  if (!isOpen) return null;

  const isCredit = type === 'credit';
  const savedBalance = Number(walletToEdit?.initialBalance) || 0;
  const wasSurplus = isCredit && savedBalance > 0;
  // Thẻ tín dụng nợ thì số dư âm (máy chủ nhận tới -creditLimit). Người dùng nhập số nợ, form tự thêm dấu.
  const isDebt = isCredit && (!wasSurplus || surplusToDebt);
  const keepsSavedBalance = isEditing && !balanceTouched && !(wasSurplus && surplusToDebt);
  const typedAmount = amountOf(balance);
  const nextBalance = keepsSavedBalance ? savedBalance : isDebt && typedAmount ? -typedAmount : typedAmount;
  const limit = isCredit ? amountOf(creditLimit) : 0;

  // Cùng phép so với máy chủ: số dư sau khi lưu (gồm cả giao dịch đã ghi) không được thấp hơn -hạn mức.
  const recorded = isEditing ? (Number(walletToEdit.currentBalance ?? savedBalance) || 0) - savedBalance : 0;
  const debtAfterSave = Math.max(0, -(nextBalance + recorded));
  const changesDebtOrLimit = !isEditing || nextBalance !== savedBalance
    || limit !== (Number(walletToEdit.creditLimit) || 0) || walletToEdit.type !== 'credit';
  const overLimit = isCredit && changesDebtOrLimit && debtAfterSave > limit;
  const creditError = checksCredit && overLimit
    ? (limit ? copy.overLimit(formatCurrency(debtAfterSave), formatCurrency(limit)) : copy.limitRequired) : '';
  const creditErrorOnLimit = !limit || keepsSavedBalance;
  const creditErrorProps = { 'aria-invalid': true, 'aria-describedby': `${formId}-credit-error` };

  const savedMessage = (walletName) => {
    if (isDebt && !keepsSavedBalance) {
      const debt = formatCurrency(typedAmount);
      return isEditing ? copy.cardUpdated(walletName, debt) : copy.cardCreated(walletName, typedAmount ? debt : '');
    }
    return isEditing ? copy.updated(walletName) : copy.created(walletName, formatCurrency(nextBalance));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!name.trim()) {
      setNameError(copy.nameRequired);
      nameInputRef.current?.focus();
      return;
    }

    if (overLimit) {
      setChecksCredit(true);
      (creditErrorOnLimit ? limitInputRef : balanceInputRef).current?.focus();
      return;
    }

    const payload = {
      name: name.trim(),
      type,
      ...(keepsSavedBalance ? {} : { initialBalance: nextBalance }),
      creditLimit: limit,
      isDefault,
      isExcludedFromTotal,
    };

    setIsSubmitting(true);
    try {
      if (isEditing) await updateWallet(walletToEdit.id, payload);
      else await createWallet(payload);
      setIsSubmitting(false);
      onClose();
      addToast({
        type: 'success',
        message: savedMessage(payload.name),
        duration: 4000,
      });
    } catch (err) {
      setIsSubmitting(false);
      setErrorMsg(getUserErrorMessage(err, 'error.save'));
    }
  };

  const balanceLabel = isDebt
    ? (isEditing ? copy.owedAtStart : copy.owedNow)
    : (isEditing ? copy.balanceAtStart : copy.balanceNow);
  // Ô tiền chỉ nhận chữ số; số âm đã lưu của ví thường vẫn phải hiện dấu trừ cho tới khi người dùng sửa số.
  const balanceProps = { ...balanceField.inputProps };
  if (!isDebt && keepsSavedBalance && savedBalance < 0) balanceProps.value = `−${balanceProps.value}`;

  return (
    <FormDialog
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      busy={isSubmitting}
      titleId="wallet-modal-title"
      title={isEditing ? copy.editTitle : copy.createTitle}
    >
        <form onSubmit={handleSubmit} noValidate>
          <DialogBody>
            <div className="jerry-peek-wrap wallet-face-wrap">
              <JerryPeek />
              <div className={`jerry-peek-card wallet-face${isCredit ? ' wallet-face--credit' : ''}`}>
                <div className="wallet-face__field">
                  <label htmlFor="wallet-name">{copy.name}</label>
                  <input
                    id="wallet-name"
                    ref={nameInputRef}
                    type="text"
                    autoComplete="off"
                    placeholder={copy.namePlaceholder}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (nameError) setNameError('');
                    }}
                    maxLength={40}
                    required
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? `${formId}-name-error` : undefined}
                  />
                  {nameError && <FaceError id={`${formId}-name-error`}>{nameError}</FaceError>}
                </div>

                <div className="wallet-face__money">
                  <div className="wallet-face__field">
                    <label htmlFor="wallet-balance">{balanceLabel}</label>
                    <span className="wallet-face__amount">
                      <input id="wallet-balance" ref={balanceInputRef} type="text" autoComplete="off" placeholder="0" {...balanceProps}
                        {...(creditError && !creditErrorOnLimit ? creditErrorProps : {})} />
                      <b aria-hidden="true">₫</b>
                    </span>
                  </div>
                  {isCredit && (
                    <div className="wallet-face__field">
                      <label htmlFor="wallet-limit">{copy.creditLimit}</label>
                      <span className="wallet-face__amount">
                        <input id="wallet-limit" ref={limitInputRef} type="text" autoComplete="off" placeholder="0" {...limitField.inputProps}
                          {...(creditError && creditErrorOnLimit ? creditErrorProps : {})} />
                        <b aria-hidden="true">₫</b>
                      </span>
                    </div>
                  )}
                  {creditError && <FaceError id={`${formId}-credit-error`}>{creditError}</FaceError>}
                </div>
                {!isCredit && <span className="wallet-face__clasp" aria-hidden="true" />}
              </div>
            </div>

            {wasSurplus && (
              <div className="wallet-surplus-note">
                <span role="status">{(surplusToDebt ? copy.willCountAsDebt : copy.countedAsSurplus)(formatCurrency(typedAmount))}</span>
                <Button variant="secondary" onClick={() => setSurplusToDebt((value) => !value)}>
                  {surplusToDebt ? copy.keepSurplus : copy.switchToDebt}
                </Button>
              </div>
            )}

            <div className="txn-field-group">
              <div className="txn-label" id={`${formId}-type`}>{copy.type}</div>
              <div className="wallet-type-grid" role="radiogroup" aria-labelledby={`${formId}-type`} ref={typeGroupRef} onKeyDown={onTypeKeyDown}>
                {WALLET_TYPES.map((id, index) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={type === id}
                    tabIndex={type === id || (index === 0 && !WALLET_TYPES.includes(type)) ? 0 : -1}
                    className="wallet-type-card"
                    onClick={() => setType(id)}
                  >
                    <WalletOutlineIcon type={id} size={20} />
                    <span>{copy.types[id]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="wallet-switches">
              <SwitchRow title={copy.setDefault} hint={copy.setDefaultHint} checked={isDefault} onChange={setIsDefault} />
              <SwitchRow title={copy.exclude} hint={copy.excludeHint} checked={isExcludedFromTotal} onChange={setIsExcludedFromTotal} />
            </div>

            {/* Lỗi lưu từ máy chủ; lỗi nhập nằm dưới từng ô */}
            <FormErrorBanner message={errorMsg} icon={<Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />} />
          </DialogBody>

          <DialogFooter>
            <Button variant="secondary" size="lg" className="txn-btn-cancel" onClick={onClose} disabled={isSubmitting}>
              {copy.cancel}
            </Button>
            <Button type="submit" variant="primary" size="lg" className="txn-btn-submit" loading={isSubmitting}>
              {isSubmitting ? copy.saving : isEditing ? copy.update : copy.create}
            </Button>
          </DialogFooter>
        </form>
        {balanceField.keypad}
        {limitField.keypad}
    </FormDialog>
  );
}
