import React from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { WalletOutlineIcon } from '../../../components/ui/WalletOutlineIcon';
import { CustomDatePicker } from '../../../components/ui/CustomDatePicker';
import { SwitchInput } from '../../../components/ui/SwitchInput';
import { formatCurrency } from '../../../utils/formatters';
import { RecurringMenuOption, RecurringMenuRow } from './RecurringMenuRow';

const CYCLES = ['monthly', 'quarterly', 'yearly'];

const rowIcon = (name) => (
  <Icon name={name} width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
);

/** Lỗi của một dòng, nằm ngay dưới dòng đó. */
function RowError({ id, children }) {
  return (
    <p id={id} className="form-field-error recurring-row-note" role="alert">
      <Icon name="alertCircle" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <span>{children}</span>
    </p>
  );
}

function DateRow({ id, rowId, icon, label, value, onChange, min, error, hint }) {
  const noteId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <>
      <div id={rowId} className="txn-row txn-row--date input-shell">
        <span className="txn-row__icon" aria-hidden="true">{rowIcon(icon)}</span>
        <label className="txn-row__label" htmlFor={id}>{label}</label>
        <CustomDatePicker
          id={id}
          className="calt-date-picker--row"
          inputClassName="txn-row__input"
          value={value}
          min={min}
          onChange={onChange}
          required
          invalid={Boolean(error)}
          ariaDescribedBy={noteId}
          toggleIconName="chevronDown"
        />
      </div>
      {error ? <RowError id={noteId}>{error}</RowError> : hint && <p id={noteId} className="recurring-row-note">{hint}</p>}
    </>
  );
}

export function RecurringScheduleSection({
  copy, errors, isIncome, wallets, selectedWallet, setWalletId, hasArchivedWallet, cycle, setCycle,
  nextDueDate, setNextDueDate, hasEndDate, onHasEndDateChange, endDate, setEndDate, endDateMin, openMenu, menuToggle,
}) {
  const walletNote = errors.wallet ? 'rec-wallet-error' : hasArchivedWallet ? 'rec-wallet-hint' : undefined;
  return (
    <>
      <RecurringMenuRow
        icon={<WalletOutlineIcon type={selectedWallet?.type} size={18} />}
        label={isIncome ? copy.incomeWallet : copy.expenseWallet}
        value={selectedWallet?.name || copy.chooseWallet}
        open={openMenu === 'wallet'}
        onOpenChange={menuToggle.wallet}
        invalid={Boolean(errors.wallet)}
        describedBy={walletNote}
      >
        {wallets.map((w) => (
          <RecurringMenuOption
            key={w.id}
            selected={String(w.id) === String(selectedWallet?.id || '')}
            icon={<WalletOutlineIcon type={w.type} size={16} className="dropdown-outline-icon" />}
            label={w.name}
            detail={formatCurrency(w.currentBalance ?? 0)}
            onSelect={() => { setWalletId(w.id); menuToggle.wallet(false); }}
          />
        ))}
      </RecurringMenuRow>
      {errors.wallet ? <RowError id={walletNote}>{errors.wallet}</RowError>
        : hasArchivedWallet && <p id={walletNote} className="recurring-row-note">{copy.archivedWallet}</p>}

      <RecurringMenuRow
        icon={rowIcon('rotateCw')}
        label={copy.repeat}
        value={copy.cycles[cycle] || copy.cycles.monthly}
        open={openMenu === 'cycle'}
        onOpenChange={menuToggle.cycle}
      >
        {CYCLES.map((value) => (
          <RecurringMenuOption
            key={value}
            selected={value === cycle}
            label={copy.cycles[value]}
            onSelect={() => { setCycle(value); menuToggle.cycle(false); }}
          />
        ))}
      </RecurringMenuRow>

      <DateRow id="rec-date" icon="calendarCompact" label={copy.nextDue} value={nextDueDate} onChange={setNextDueDate} error={errors.date} />

      <label className="txn-row recurring-term-toggle" htmlFor="rec-has-end-date">
        <span className="txn-row__icon" aria-hidden="true">{rowIcon('clock')}</span>
        <span className="txn-row__label recurring-term-copy"><strong>{copy.hasEnd}</strong></span>
        <SwitchInput id="rec-has-end-date" checked={hasEndDate} onChange={onHasEndDateChange} aria-controls="rec-term-date" />
      </label>
      {hasEndDate && (
        <DateRow id="rec-end-date" rowId="rec-term-date" icon="flag" label={copy.endDate} value={endDate} min={endDateMin}
          onChange={setEndDate} error={errors.endDate} hint={copy.endHint} />
      )}
    </>
  );
}
