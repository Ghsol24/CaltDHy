import React, { useId, useRef, useState } from 'react';
import { useMoneyField } from '../../../components/ui/money-keypad/useMoneyField';
import { useTranslation } from '../../../i18n/useTranslation';
import { useDebtStore } from '../../../stores/useDebtStore';
import { useToastStore } from '../../../stores/useToastStore';
import { FormDialog, DialogBody, DialogFooter } from '../../../components/ui/FormDialog';
import { FormField } from '../../../components/ui/FormField';
import { Button } from '../../../components/ui/Button';
import { Icon, ArrowUpRightOutlineIcon, ArrowDownLeftOutlineIcon } from '../../../components/ui/AppIcons';
import { CustomDatePicker } from '../../../components/ui/CustomDatePicker';
import { formatCurrency, formatInputNumber, getLocalDateString } from '../../../utils/formatters';
import { getUserErrorMessage } from '../../../utils/userErrors';

const MAX_AMOUNT = 100000000000;
const parseAmount = (text) => {
  const digits = String(text).replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

/** Thêm hoặc sửa một khoản nợ. Kiểm tra giống hệt backend (routes/debts.js). */
export function DebtModal({ debt, presetPerson = '', personNames, onClose, onSaved }) {
  const { t } = useTranslation();
  const createDebt = useDebtStore((s) => s.createDebt);
  const updateDebt = useDebtStore((s) => s.updateDebt);
  const { addToast } = useToastStore();
  const isEdit = Boolean(debt);
  const baseId = useId();
  const personRef = useRef(null);

  const [direction, setDirection] = useState(debt?.direction || 'lent');
  const [person, setPerson] = useState(debt?.person || presetPerson);
  const [amount, setAmount] = useState(debt ? formatInputNumber(debt.amount) : '');
  const amountRef = useRef(null);
  const [startDate, setStartDate] = useState(debt?.startDate || getLocalDateString());
  const [hasDue, setHasDue] = useState(Boolean(debt?.dueDate));
  const [dueDate, setDueDate] = useState(debt?.dueDate || '');
  const [note, setNote] = useState(debt?.note || '');
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  const validate = () => {
    const next = {};
    const cleanPerson = person.normalize('NFC').replace(/\s+/g, ' ').trim();
    const value = parseAmount(amount);
    if (!cleanPerson || cleanPerson.length > 60) next.person = t('debts.err.person');
    if (value < 1 || value > MAX_AMOUNT) next.amount = t('debts.err.amount');
    else if (isEdit && value < debt.paid) next.amount = t('debts.err.amountBelowPaid', { amount: formatCurrency(debt.paid) });
    if (!startDate) next.startDate = t('debts.err.startDate');
    if (hasDue && (!dueDate || (startDate && dueDate < startDate))) next.dueDate = t('debts.err.dueDate');
    if (note.trim().length > 500) next.note = t('debts.err.note');
    return { next, cleanPerson, value };
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const { next, cleanPerson, value } = validate();
    setErrors(next);
    if (Object.keys(next).length) {
      const first = ['person', 'amount', 'startDate', 'dueDate', 'note'].find((key) => next[key]);
      document.getElementById(`${baseId}-${first}`)?.focus();
      return;
    }
    const payload = { person: cleanPerson, amount: value, startDate, dueDate: hasDue ? dueDate : null, note: note.trim() };
    setSaving(true);
    setSaveError('');
    try {
      const saved = isEdit ? await updateDebt(debt.id, payload) : await createDebt({ ...payload, direction });
      addToast({
        type: 'success',
        message: isEdit ? t('debts.toast.updated') : t('debts.toast.created', { name: saved.person }),
        duration: 3500,
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      setSaveError(getUserErrorMessage(error, 'error.save'));
      setSaving(false);
    }
  };

  const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  // Điện thoại: Số tiền nợ dùng bàn phím số riêng; "Xong" thu bàn phím để điền tiếp ngày, ghi chú.
  const amountField = useMoneyField({
    inputRef: amountRef,
    value: amount,
    onValueChange: (formatted) => { setAmount(formatted); clearError('amount'); },
  });
  const datalistId = `${baseId}-people`;

  return (
    <FormDialog
      onClose={onClose}
      busy={saving}
      className="debts-modal-dialog"
      title={isEdit ? t('debts.modal.editTitle') : t('debts.modal.addTitle')}
      initialFocusRef={isEdit ? undefined : personRef}
    >
      <form onSubmit={submit} noValidate>
        <DialogBody>
          <div className="debts-direction" role="group" aria-label={t('debts.modal.directionLabel')}>
            {['lent', 'borrowed'].map((item) => {
              const on = direction === item;
              return (
                <button
                  key={item}
                  type="button"
                  className={`debts-direction-btn is-${item}${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  disabled={isEdit && !on}
                  onClick={() => !isEdit && setDirection(item)}
                >
                  {item === 'lent' ? <ArrowUpRightOutlineIcon size={16} /> : <ArrowDownLeftOutlineIcon size={16} />}
                  <span className="debts-direction-copy">
                    <strong>{t(`debts.modal.${item}`)}</strong>
                    <span>{t(`debts.modal.${item}Hint`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {isEdit && <p className="txn-field-hint debts-direction-locked">{t('debts.modal.directionLocked')}</p>}

          <FormField label={t('debts.modal.person')} htmlFor={`${baseId}-person`} error={errors.person}>
            {({ describedBy, invalid }) => (
              <>
                <input
                  ref={personRef}
                  id={`${baseId}-person`}
                  type="text"
                  className="txn-input modal-themed-input"
                  value={person}
                  maxLength={80}
                  list={datalistId}
                  autoComplete="off"
                  placeholder={t('debts.modal.personPlaceholder')}
                  onChange={(e) => { setPerson(e.target.value); clearError('person'); }}
                  aria-invalid={invalid || undefined}
                  aria-describedby={describedBy}
                />
                <datalist id={datalistId}>
                  {personNames.map((name) => <option key={name} value={name} />)}
                </datalist>
              </>
            )}
          </FormField>

          <FormField
            label={t('debts.modal.amount')}
            htmlFor={`${baseId}-amount`}
            error={errors.amount}
            hint={isEdit && debt.paid > 0 ? t('debts.modal.paidHint', { amount: formatCurrency(debt.paid) }) : undefined}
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

          <div className="debts-modal-dates">
            <FormField label={t('debts.modal.startDate')} htmlFor={`${baseId}-startDate`} error={errors.startDate}>
              <CustomDatePicker
                id={`${baseId}-startDate`}
                inputClassName="txn-input"
                value={startDate}
                onChange={(next) => { setStartDate(next); clearError('startDate'); clearError('dueDate'); }}
                clearable={false}
                required
                invalid={Boolean(errors.startDate)}
              />
            </FormField>
            {hasDue && (
              <FormField label={t('debts.modal.dueDate')} htmlFor={`${baseId}-dueDate`} error={errors.dueDate}>
                <CustomDatePicker
                  id={`${baseId}-dueDate`}
                  inputClassName="txn-input"
                  value={dueDate}
                  min={startDate || undefined}
                  onChange={(next) => { setDueDate(next); clearError('dueDate'); }}
                  invalid={Boolean(errors.dueDate)}
                />
              </FormField>
            )}
          </div>
          <label className="debts-due-toggle">
            <input
              type="checkbox"
              checked={hasDue}
              onChange={(e) => { setHasDue(e.target.checked); clearError('dueDate'); }}
            />
            <span>{t('debts.modal.hasDue')}</span>
          </label>

          <FormField label={t('debts.modal.note')} htmlFor={`${baseId}-note`} optional error={errors.note}>
            {({ describedBy, invalid }) => (
              <input
                id={`${baseId}-note`}
                type="text"
                className="txn-input modal-themed-input"
                value={note}
                maxLength={500}
                placeholder={t('debts.modal.notePlaceholder')}
                onChange={(e) => { setNote(e.target.value); clearError('note'); }}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
              />
            )}
          </FormField>

          {saveError && (
            <div className="txn-error-banner" role="alert">
              <Icon name="alertCircle" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              <span>{saveError}</span>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" size="lg" className="txn-btn-cancel" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" size="lg" className="txn-btn-submit" loading={saving}>
            {saving ? t('debts.modal.saving') : isEdit ? t('debts.modal.save') : t('debts.modal.create')}
          </Button>
        </DialogFooter>
      </form>
      {amountField.keypad}
    </FormDialog>
  );
}
