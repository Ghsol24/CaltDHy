import React, { useEffect, useId } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { FormDialog, DialogBody, DialogFooter } from '../../../components/ui/FormDialog';
import { FormField } from '../../../components/ui/FormField';
import { Button } from '../../../components/ui/Button';
import { CustomDatePicker } from '../../../components/ui/CustomDatePicker';
import { formatCurrency, formatInputNumber } from '../../../utils/formatters';
import { givenName } from './debtModel';
import { debtTitle } from './debtText';
import { useDebtPayment } from './useDebtPayment';

/**
 * Ghi lần trả trên màn hẹp: mở từ nút chiều ở đáy luồng, chiều đã chọn sẵn theo nút đó (bấm nhầm
 * thì đóng rồi bấm nút kia). FormDialog thành bottom sheet trên điện thoại, kéo xuống để đóng, và
 * bám theo bàn phím ảo nên nút xác nhận không bị che.
 */
export function DebtPaymentSheet({ person, direction, today, onClose, returnFocusRef }) {
  const { t } = useTranslation();
  const baseId = useId();
  const name = givenName(person.name);
  const theyPay = direction === 'lent';
  const pay = useDebtPayment({ person, direction, today });

  // Khoản vừa được tất toán ở nơi khác: không còn gì để ghi.
  const nothingLeft = !pay.debt;
  useEffect(() => { if (nothingLeft) onClose(); }, [nothingLeft, onClose]);
  if (nothingLeft) return null;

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
            error={pay.error}
          >
            {({ describedBy, invalid }) => (
              <div className={`txn-amount-box${invalid ? ' has-error' : ''}`}>
                <input
                  id={`${baseId}-amount`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  className="txn-amount-input"
                  placeholder="0"
                  value={pay.amount}
                  onChange={(e) => pay.setAmount(e.target.value)}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                />
                <span className="txn-amount-suffix">₫</span>
              </div>
            )}
          </FormField>

          <div className="debts-pay-chips">
            {pay.half && (
              <button type="button" className="debts-chip" onClick={() => pay.fill(pay.half)}>
                {t('debts.composer.half', { amount: formatInputNumber(pay.half) })}
              </button>
            )}
            <button type="button" className="debts-chip" onClick={() => pay.fill(pay.full)}>
              {t('debts.composer.full', { amount: formatInputNumber(pay.full) })}
            </button>
          </div>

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
    </FormDialog>
  );
}
