import React from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { useTranslation } from '../../../i18n/useTranslation';
import { upcomingDueDates } from '../../../utils/recurringPeriod';

const SHOWN_PERIODS = 3;
// Mép dưới răng cưa như hoá đơn xé: 17 răng trên khung 341×12, kéo giãn theo bề ngang tờ giấy.
const EDGE = (() => {
  const step = 338.5 / 17;
  let path = 'M1.25 0V1.5';
  for (let i = 0; i < 17; i += 1) path += `L${(1.25 + step * (i + 0.5)).toFixed(1)} 10L${(1.25 + step * (i + 1)).toFixed(1)} 1.5`;
  return `${path}V0`;
})();

function BillError({ id, children }) {
  return (
    <p id={id} className="form-field-error" role="alert">
      <Icon name="alertCircle" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <span>{children}</span>
    </p>
  );
}

/** Ngày một kỳ, gọn như trên hoá đơn; khoản hằng năm thì ngày tháng nào cũng như nhau nên phải có năm. */
function formatPeriod(iso, { lang, intlLocale, withYear }) {
  const [year, month, day] = iso.split('-');
  if (lang === 'vi') return `${day}/${month}${withYear ? `/${year}` : ''}`;
  return new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
    .format(new Date(Number(year), Number(month) - 1, Number(day)));
}

/** Tờ hoá đơn: tên, số tiền mỗi kỳ và ba kỳ tới (`schedule` là ngày, chu kỳ, ngày gốc, ngày kết thúc đang chọn). */
export function RecurringIdentitySection({ copy, errors, isIncome, name, onNameChange, nameInputRef, amountInputRef, amountInputProps, schedule }) {
  const { lang, intlLocale } = useTranslation();
  const dates = upcomingDueDates(schedule, SHOWN_PERIODS + 1);
  const shown = dates.slice(0, SHOWN_PERIODS);
  return (
    <div className="recurring-bill">
      <div className="recurring-bill__paper">
        <div className="recurring-bill__field">
          <label htmlFor="rec-name">{isIncome ? copy.incomeName : copy.expenseName}</label>
          <input
            id="rec-name"
            ref={nameInputRef}
            type="text"
            autoComplete="off"
            placeholder={isIncome ? copy.incomePlaceholder : copy.expensePlaceholder}
            value={name}
            onChange={onNameChange}
            maxLength={60}
            required
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'rec-name-error' : undefined}
          />
          {errors.name && <BillError id="rec-name-error">{errors.name}</BillError>}
        </div>

        <div className="recurring-bill__field recurring-bill__field--amount">
          <label htmlFor="rec-amount">{copy.amount}</label>
          <span className="recurring-bill__amount">
            <input
              id="rec-amount"
              ref={amountInputRef}
              type="text"
              autoComplete="off"
              placeholder="0"
              {...amountInputProps}
              required
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? 'rec-amount-error' : undefined}
            />
            <b aria-hidden="true">₫</b>
          </span>
          {errors.amount && <BillError id="rec-amount-error">{errors.amount}</BillError>}
        </div>

        {shown.length > 0 ? (
          <ol className={`recurring-bill__periods${dates.length > shown.length ? ' has-more' : ''}`} aria-label={copy.periods}>
            {shown.map((date) => (
              <li key={date}><time dateTime={date}>{formatPeriod(date, { lang, intlLocale, withYear: schedule.cycle === 'yearly' })}</time></li>
            ))}
          </ol>
        ) : <p className="recurring-bill__none">{copy.noPeriods}</p>}
      </div>
      <svg className="recurring-bill__edge" viewBox="0 0 341 12" preserveAspectRatio="none" aria-hidden="true">
        <path d={EDGE} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
