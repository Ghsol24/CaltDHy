import React from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { SettingsNavIcon } from './SettingsNavIcon';

/** Một nhóm trong trang con của Cài đặt: nhãn nhỏ ở trên, các hàng trong một thẻ. */
export function SettingsGroup({ title, children }) {
  return (
    <section className="settings-group">
      <h4 className="settings-group__title">{title}</h4>
      <div className="settings-preference-list">{children}</div>
    </section>
  );
}

/**
 * Một hàng: biểu tượng, tên, mô tả ngắn, giá trị. Có `onClick` thì cả hàng là nút bấm; có `expanded` thì
 * nút mở phần nội dung ngay bên dưới (SettingsRowPanel).
 */
export function SettingsRow({ icon, leading, title, hint, value, tone, onClick, expanded, disabled, children }) {
  const Tag = onClick ? 'button' : 'div';
  const isToggle = expanded !== undefined;
  return (
    <Tag className={`settings-row${tone ? ` settings-row--${tone}` : ''}`}
      {...(onClick && { type: 'button', onClick, disabled, 'aria-expanded': expanded })}>
      <span className="settings-row__icon" aria-hidden="true">{leading || <SettingsNavIcon type={icon} />}</span>
      <span className="settings-row__copy">
        <strong>{title}</strong>
        {hint && <span>{hint}</span>}
      </span>
      {value && <span className="settings-row__value">{value}</span>}
      {children}
      {onClick && (
        <Icon name="chevronRightAlt" className={`settings-row__chevron${isToggle ? ' is-toggle' : ''}`} width="16" height="16" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      )}
    </Tag>
  );
}

/** Nội dung mở ra dưới một hàng (form, thông báo). */
export function SettingsRowPanel({ as: Tag = 'div', children, ...props }) {
  return <Tag className="settings-row-panel" {...props}>{children}</Tag>;
}
