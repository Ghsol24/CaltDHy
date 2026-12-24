import React, { useEffect, useRef } from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { AnchoredMenu } from '../../../components/ui/AnchoredMenu';

/** Một dòng của danh sách nhóm, bấm vào thì mở bảng chọn neo theo dòng (Danh mục, Ví, Lặp lại). */
export function RecurringMenuRow({ icon, label, value, open, onOpenChange, describedBy, invalid, children }) {
  const rowRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rowRef.current?.contains(event.target)) onOpenChange(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, [open, onOpenChange]);

  return (
    <div className="txn-row" ref={rowRef}>
      <button
        type="button"
        className={`txn-row__trigger modal-custom-dropdown-btn${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => onOpenChange(!open)}
      >
        <span className="txn-row__icon" aria-hidden="true">{icon}</span>
        <span className="txn-row__label">{label}</span>
        <span className="txn-row__value">{value}</span>
        <Icon name={open ? 'chevronUpAlt' : 'chevronDown'} className="txn-row__chevron" width="16" height="16" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      </button>
      {open && (
        <AnchoredMenu anchorRef={rowRef} onAnchorHidden={() => onOpenChange(false)}
          className="modal-custom-dropdown-menu" role="listbox" aria-label={label}>
          {children}
        </AnchoredMenu>
      )}
    </div>
  );
}

export function RecurringMenuOption({ selected, onSelect, icon, label, detail }) {
  return (
    <button type="button" className={`modal-dropdown-item${selected ? ' is-selected' : ''}`} role="option" aria-selected={selected} onClick={onSelect}>
      <span className="dropdown-item-left">
        {icon}
        <span className="dropdown-item-text">
          <span className="dropdown-item-label">{label}</span>
          {detail && <span className="dropdown-item-sub">{detail}</span>}
        </span>
      </span>
      {selected && (
        <Icon name="check" className="dropdown-item-check" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </button>
  );
}
