import React, { useId, useState } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { Icon } from '../../../components/ui/AppIcons';
import { CustomDatePicker } from '../../../components/ui/CustomDatePicker';
import { formatCurrency, formatInputNumber } from '../../../utils/formatters';
import { givenName, openDirections } from './debtModel';
import { debtTitle } from './debtText';
import { useDebtPayment } from './useDebtPayment';

/**
 * Ô ghi lần trả ở chân luồng, trên màn rộng. Chọn chiều khi người này còn khoản mở ở cả hai
 * chiều, chọn khoản khi chiều đó có từ hai khoản mở. Điện thoại dùng DebtActionBar + bottom sheet.
 */
export function DebtComposer({ person, today }) {
  const { t } = useTranslation();
  const baseId = useId();
  const name = givenName(person.name);
  const directions = openDirections(person);
  const [direction, setDirection] = useState(directions[0] || null);
  const activeDirection = directions.includes(direction) ? direction : directions[0] || null;
  const pay = useDebtPayment({ person, direction: activeDirection, today });

  if (!pay.debt) {
    return (
      <div className="debts-composer is-done" role="status">
        <Icon name="check" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <span>{t('debts.composer.settledAll', { name: person.name })}</span>
      </div>
    );
  }

  const amountId = `${baseId}-amount`;
  const errorId = `${baseId}-error`;
  const theyPay = activeDirection === 'lent';

  return (
    <form className="debts-composer" onSubmit={(event) => { event.preventDefault(); pay.submit(); }} noValidate aria-label={t('debts.composer.label')}>
      {(directions.length > 1 || pay.options.length > 1) && (
        <div className="debts-composer-pick">
          {directions.length > 1 && (
            <div className="debts-segment" role="group" aria-label={t('debts.composer.direction')}>
              {directions.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`debts-segment-btn${item === activeDirection ? ' is-on' : ''}`}
                  aria-pressed={item === activeDirection}
                  onClick={() => { setDirection(item); pay.selectDebt(null); }}
                >
                  {item === 'lent' ? t('debts.composer.theyPay', { name }) : t('debts.composer.youPay', { name })}
                </button>
              ))}
            </div>
          )}
          {pay.options.length > 1 && (
            <label className="debts-composer-debt">
              <span className="u-sr-only">{t('debts.composer.debt')}</span>
              <select value={pay.debt.id} onChange={(e) => pay.selectDebt(e.target.value)}>
                {pay.options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {t('debts.composer.debtOption', { note: debtTitle(t, item), amount: formatCurrency(item.remaining) })}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </label>
          )}
        </div>
      )}

      <div className="debts-composer-fields">
        <div className={`debts-composer-amount txn-amount-box${pay.error ? ' has-error' : ''}`}>
          <label htmlFor={amountId} className="u-sr-only">{t('debts.composer.amount')}</label>
          <input
            id={amountId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className="txn-amount-input"
            placeholder="0"
            value={pay.amount}
            onChange={(e) => pay.setAmount(e.target.value)}
            aria-invalid={pay.error ? true : undefined}
            aria-describedby={pay.error ? errorId : undefined}
          />
          <span className="txn-amount-suffix">₫</span>
        </div>
        <CustomDatePicker
          className="debts-composer-date"
          value={pay.date}
          onChange={pay.setDate}
          min={pay.minDate}
          max={pay.maxDate}
          clearable={false}
          ariaLabel={t('debts.composer.date')}
        />
        <input
          type="text"
          className="debts-composer-note"
          value={pay.note}
          maxLength={200}
          placeholder={t('debts.composer.notePlaceholder')}
          aria-label={t('debts.composer.note')}
          onChange={(e) => pay.setNote(e.target.value)}
        />
      </div>

      {pay.error && <p id={errorId} className="form-field-error debts-composer-error" role="alert">{pay.error}</p>}

      <div className="debts-composer-actions">
        <div className="debts-composer-chips">
          {pay.half && (
            <button type="button" className="debts-chip" onClick={() => pay.fill(pay.half)}>
              {t('debts.composer.half', { amount: formatInputNumber(pay.half) })}
            </button>
          )}
          <button type="button" className="debts-chip" onClick={() => pay.fill(pay.full)}>
            {t('debts.composer.full', { amount: formatInputNumber(pay.full) })}
          </button>
        </div>
        <button type="submit" className="debts-composer-submit" disabled={pay.submitting} aria-busy={pay.submitting || undefined}>
          {pay.submitting
            ? <span className="btn-spinner" aria-hidden="true" />
            : <Icon name="check" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
          <span>{theyPay ? t('debts.composer.submitTheyPaid', { name }) : t('debts.composer.submitYouPaid')}</span>
        </button>
      </div>
      <p className="debts-composer-hint">
        <Icon name="info" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <span>{t('debts.composer.hint')}</span>
      </p>
    </form>
  );
}
