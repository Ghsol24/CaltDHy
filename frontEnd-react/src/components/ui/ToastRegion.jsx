import React, { useEffect, useRef } from 'react';
import { useToastStore } from '../../stores/useToastStore';
import { useTranslation } from '../../i18n/useTranslation';
import { BrandMark } from './BrandMark';
import { Icon } from './AppIcons';

function ToastIcon({ type }) {
  switch (type) {
    case 'milestone':
      return (
        <span className="toast-milestone-halo" aria-hidden="true">
          <BrandMark variant="full" className="toast-milestone-mark" />
        </span>
      );
    case 'success':
      return (
        <Icon name="checkPath" className="toast-icon toast-icon--success" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      );
    case 'error':
      return (
        <Icon name="xCircle" className="toast-icon toast-icon--danger" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
      );
    case 'warning':
      return (
        <Icon name="alertTriangle" className="toast-icon toast-icon--warning" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      );
    case 'info':
    default:
      return (
        <Icon name="info" className="toast-icon toast-icon--info" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      );
  }
}

export function ToastRegion() {
  const { t } = useTranslation();
  const { toasts, removeToast, pauseToasts, resumeToasts } = useToastStore();
  const regionRef = useRef(null);
  const hoveredRef = useRef(null);
  const isHovered = () => Boolean(hoveredRef.current?.isConnected);
  const hasKeyboardFocus = () => Boolean(regionRef.current?.querySelector(':focus-visible'));

  // Danh sách đổi thì xét lại: còn đang ở trên một toast thì dừng tiếp, toast dưới con trỏ vừa bị thay thì chạy tiếp.
  useEffect(() => {
    if (isHovered() || hasKeyboardFocus()) pauseToasts();
    else resumeToasts();
  }, [toasts, pauseToasts, resumeToasts]);
  useEffect(() => () => resumeToasts(), [resumeToasts]);

  const handlePointerEnter = (event) => {
    if (event.pointerType !== 'mouse') return;
    hoveredRef.current = event.currentTarget;
    pauseToasts();
  };
  const handlePointerLeave = (event) => {
    if (event.pointerType !== 'mouse') return;
    hoveredRef.current = null;
    if (!hasKeyboardFocus()) resumeToasts();
  };
  const handleFocus = (event) => {
    if (event.target.matches(':focus-visible')) pauseToasts();
  };
  const handleBlur = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget) && !isHovered()) resumeToasts();
  };

  if (!toasts || toasts.length === 0) {
    return null;
  }

  return (
    <div
      ref={regionRef}
      className="toast-region"
      aria-label={t('toast.region')}
      tabIndex={-1}
    >
      {toasts.map((toast) => {
        const isAlert = toast.type === 'error' || toast.type === 'warning';
        const isMilestone = toast.type === 'milestone';
        return (
          <div
            key={`${toast.id}-${toast.revision}`}
            className={`toast-item toast-item--${toast.type || 'info'}`}
            role={isAlert ? 'alert' : 'status'}
            aria-live={isAlert ? 'assertive' : 'polite'}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            onFocus={handleFocus}
            onBlur={handleBlur}
          >
            <div className="toast-item__lead">
              <ToastIcon type={toast.type} />
              <div className="toast-item__content">
                {isMilestone && toast.badge && (
                  <span className="toast-milestone-badge">
                    <Icon name="sparkle" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" />
                    <span>{toast.badge}</span>
                  </span>
                )}
                {toast.title && <p className="toast-item__title">{toast.title}</p>}
                <p className="toast-item__message">{toast.message}</p>
              </div>
            </div>

            <div className="toast-item__actions">
              {toast.action && (
                <button
                  type="button"
                  className="toast-item__action-btn"
                  onClick={() => {
                    if (typeof toast.action.onClick === 'function') {
                      toast.action.onClick();
                    }
                    removeToast(toast.id);
                  }}
                >
                  {toast.action.label || t('toast.action')}
                </button>
              )}
              <button
                type="button"
                className="toast-item__close-btn"
                onClick={() => removeToast(toast.id)}
                aria-label={t('toast.close')}
              >
                <Icon name="close" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
