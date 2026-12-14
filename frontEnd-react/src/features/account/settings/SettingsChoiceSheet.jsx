import React from 'react';
import { BottomSheet } from '../../../components/ui/BottomSheet';
import { Icon } from '../../../components/ui/AppIcons';
import './settings-choice-sheet.css';

/**
 * Bảng chọn nhanh trên điện thoại cho những lựa chọn chỉ có vài giá trị (giao diện, ngôn ngữ, tiền, bàn
 * phím): chọn ngay tại chỗ, không phải vào thêm một trang. `keepOpen` để thử vài giá trị liền nhau.
 */
export function SettingsChoiceSheet({ open, title, hint, options, value, onSelect, onClose, keepOpen = false, children }) {
  const select = (id) => {
    onSelect(id);
    if (!keepOpen) onClose();
  };
  return (
    <BottomSheet open={open} onClose={onClose} title={title} className="settings-choice-sheet">
      {hint && <p className="settings-choice-sheet__hint">{hint}</p>}
      <div className="settings-choice-sheet__options" role="group" aria-label={title}>
        {options.map((option) => (
          <button key={option.id} type="button" className="settings-choice" aria-pressed={value === option.id}
            disabled={option.disabled} aria-describedby={option.describedBy} onClick={() => select(option.id)}>
            {option.swatch && <span className="settings-choice__swatch" style={{ background: option.swatch }} aria-hidden="true" />}
            <span className="settings-choice__label">{option.label}</span>
            {value === option.id && (
              <Icon name="checkPath" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
            )}
          </button>
        ))}
      </div>
      {children}
    </BottomSheet>
  );
}
