import React from 'react';
import './switch-input.css';

/**
 * Công tắc bật/tắt. Đặt trong một <label> để bấm cả hàng cũng đổi được; tên và mô tả truyền qua
 * `aria-labelledby` / `aria-describedby`.
 */
export function SwitchInput({ checked, onChange, disabled = false, ...aria }) {
  return (
    <span className="switch-input">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled}
        onChange={(event) => onChange(event.target.checked)} {...aria} />
      <span className="switch-input__track" aria-hidden="true" />
    </span>
  );
}
