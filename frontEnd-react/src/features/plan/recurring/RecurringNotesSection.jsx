import React from 'react';
import { Icon } from '../../../components/ui/AppIcons';

export function RecurringNotesSection({ copy, note, setNote }) {
  return (
    <div className="txn-row txn-row--note input-shell">
      <span className="txn-row__icon" aria-hidden="true">
        <Icon name="pencil" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </span>
      <label className="txn-row__label" htmlFor="rec-note">{copy.note}</label>
      <input
        id="rec-note"
        type="text"
        autoComplete="off"
        className="txn-row__input txn-row__input--note"
        placeholder={copy.notePlaceholder}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={100}
      />
    </div>
  );
}
