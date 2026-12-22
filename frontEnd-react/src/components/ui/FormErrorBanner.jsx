import React, { useEffect, useRef } from 'react';
import './form-error-banner.css';

/**
 * Dòng lỗi LƯU của một form. Trên điện thoại bàn phím số chiếm chỗ thật ở đáy hộp thoại, thân form
 * ngắn lại và dòng lỗi ở cuối thân bị khuất; nên mỗi lần lỗi hiện ra thì cuộn nó vào tầm nhìn.
 * Các form xoá lỗi trước mỗi lần lưu, nên cùng một câu lặp lại vẫn là một lần hiện mới.
 * Kiểu nhìn là của từng form: `className`, `icon` và thẻ `as` giữ nguyên như khối lỗi cũ.
 * `action` ({ label, onClick, disabled }) là lối thoát ngay trong dòng lỗi, khi bấm Lưu lại không giải quyết được.
 */
export function FormErrorBanner({ message, action = null, icon = null, className = 'txn-error-banner', as: Element = 'div' }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!message) return undefined;
    // Chờ một khung hình để nút Lưu rời trạng thái đang lưu và hộp thoại xếp xong chỗ.
    const frame = requestAnimationFrame(() => {
      const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      ref.current?.scrollIntoView?.({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [message]);

  if (!message) return null;
  return <Element ref={ref} className={`${className} form-error-banner`} role="alert">
    {icon}<span>{message}</span>
    {action && <button type="button" className="form-error-banner__action" onClick={action.onClick} disabled={action.disabled}>{action.label}</button>}
  </Element>;
}
