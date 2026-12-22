import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { FormDialog, DialogBody, DialogFooter } from '../../../components/ui/FormDialog';
import { FormField } from '../../../components/ui/FormField';
import { Button } from '../../../components/ui/Button';
import { FormErrorBanner } from '../../../components/ui/FormErrorBanner';
import { Icon } from '../../../components/ui/AppIcons';
import { CustomDatePicker } from '../../../components/ui/CustomDatePicker';
import { formatCurrency, formatInputNumber } from '../../../utils/formatters';
import { givenName } from './debtModel';
import { debtTitle } from './debtText';
import { useDebtPayment } from './useDebtPayment';
import { useMoneyField } from '../../../components/ui/money-keypad/useMoneyField';
import { getMoneyKeypadCopy } from '../../../components/ui/money-keypad/moneyKeypadCopy';

/**
 * Ghi lần trả trên màn hẹp: mở từ nút chiều ở đáy luồng, chiều đã chọn sẵn theo nút đó (bấm nhầm
 * thì đóng rồi bấm nút kia). FormDialog thành bottom sheet trên điện thoại, kéo xuống để đóng, và
 * bám theo bàn phím ảo nên nút xác nhận không bị che.
 */
export function DebtPaymentSheet({ person, direction, today, onClose, returnFocusRef }) {
  const { t, lang } = useTranslation();
  const baseId = useId();
  const amountRef = useRef(null);
  const name = givenName(person.name);
  const theyPay = direction === 'lent';
  const pay = useDebtPayment({ person, direction, today });
  // Điện thoại: chip Một nửa / Toàn bộ lên dải gợi ý của bàn phím số. Ô tiền mở ra trống và bàn phím
  // chỉ mở khi chạm ô, để không lỡ tay tất toán.
  const amountField = useMoneyField({
    inputRef: amountRef,
    value: pay.amount,
    onValueChange: (formatted) => pay.setAmount(formatted),
    action: 'submit',
    actionLabel: getMoneyKeypadCopy(lang).save,
    suggestions: [
      ...(pay.half ? [{ value: pay.half, label: t('debts.composer.half', { amount: formatInputNumber(pay.half) }) }] : []),
      ...(pay.full ? [{ value: pay.full, label: t('debts.composer.full', { amount: formatInputNumber(pay.full) }) }] : []),
    ],
  });

  // Khoản vừa được tất toán ở nơi khác: không còn gì để ghi.
  const nothingLeft = !pay.debt;
  useEffect(() => { if (nothingLeft) onClose(); }, [nothingLeft, onClose]);
  if (nothingLeft) return null;

  // useDebtPayment trả một chuỗi lỗi cho cả hai việc. Số đang nhập không hợp lệ thì đó là lỗi của ô
  // Số tiền; số hợp lệ mà vẫn có lỗi thì là lỗi lưu, hiện ở cuối form như các form khác.
  const value = Number(String(pay.amount).replace(/\D/g, ''));
  const amountInvalid = value <= 0 || value > pay.debt.remaining;

  const submit = async (event) => {
    event.preventDefault();
    if (await pay.submit()) onClose();
  };

  return (
    <FormDialog
      onClose={onClose}
      busy={pay.submitting}
      className={`debts-pay-sheet is-${direction}`}
      title={theyPay ? t('debts.composer.theyPay', { name }) : t('debts.composer.youPay', { name })}
      subtitle={t('debts.composer.hint')}
      autoFocus="container"
      returnFocusRef={returnFocusRef}
    >
      <form onSubmit={submit} noValidate>
        <DialogBody>
          <FormField label={t('debts.composer.debt')} htmlFor={pay.options.length > 1 ? `${baseId}-debt` : undefined}>
            {pay.options.length > 1 ? (
              <select
                id={`${baseId}-debt`}
                className="txn-input modal-themed-input debts-pay-select"
                value={pay.debt.id}
                onChange={(e) => pay.selectDebt(e.target.value)}
              >
                {pay.options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {t('debts.composer.debtOption', { note: debtTitle(t, item), amount: formatCurrency(item.remaining) })}
                  </option>
                ))}
              </select>
            ) : (
              <p className="debts-pay-debt">
                <span>{debtTitle(t, pay.debt)}</span>
                <span className={`debts-money ${theyPay ? 'is-pos' : 'is-neg'}`}>
                  {t('debts.sheet.left', { amount: formatCurrency(pay.debt.remaining) })}
                </span>
              </p>
            )}
          </FormField>

          <FormField
            label={theyPay ? t('debts.sheet.amountTheyPaid') : t('debts.sheet.amountYouPaid')}
            htmlFor={`${baseId}-amount`}
            error={amountInvalid ? pay.error : ''}
          >
            {({ describedBy, invalid }) => (
              <div className={`txn-amount-box${invalid ? ' has-error' : ''}`}>
                <input
                  id={`${baseId}-amount`}
                  ref={amountRef}
                  type="text"
                  autoComplete="off"
                  className="txn-amount-input"
                  placeholder="0"
                  {...amountField.inputProps}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                />
                <span className="txn-amount-suffix">₫</span>
              </div>
            )}
          </FormField>

          {!amountField.enabled && <div className="debts-pay-chips">
            {pay.half && (
              <button type="button" className="debts-chip" onClick={() => pay.fill(pay.half)}>
                {t('debts.composer.half', { amount: formatInputNumber(pay.half) })}
              </button>
            )}
            <button type="button" className="debts-chip" onClick={() => pay.fill(pay.full)}>
              {t('debts.composer.full', { amount: formatInputNumber(pay.full) })}
            </button>
          </div>}

          <div className="debts-pay-grid">
            <FormField label={t('debts.composer.date')} htmlFor={`${baseId}-date`}>
              <CustomDatePicker
                id={`${baseId}-date`}
                inputClassName="txn-input"
                value={pay.date}
                onChange={pay.setDate}
                min={pay.minDate}
                max={pay.maxDate}
                clearable={false}
              />
            </FormField>
            <FormField label={t('debts.modal.note')} htmlFor={`${baseId}-note`} optional>
              <input
                id={`${baseId}-note`}
                type="text"
                className="txn-input modal-themed-input"
                value={pay.note}
                maxLength={200}
                placeholder={t('debts.composer.notePlaceholder')}
                onChange={(e) => pay.setNote(e.target.value)}
              />
            </FormField>
          </div>
          <FormErrorBanner message={amountInvalid ? '' : pay.error} icon={<Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />} />
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" size="lg" className="txn-btn-cancel" onClick={onClose} disabled={pay.submitting}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" size="lg" className="txn-btn-submit" loading={pay.submitting}>
            {theyPay ? t('debts.sheet.confirmTheyPaid', { name }) : t('debts.sheet.confirmYouPaid')}
          </Button>
        </DialogFooter>
      </form>
      {amountField.keypad}
    </FormDialog>
  );
}
