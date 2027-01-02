import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useOverlayHandoff } from '../../hooks/useOverlayHandoff';
import { useTranslation } from '../../i18n/useTranslation';
import { MoneyKeypadSlot } from './money-keypad/MoneyKeypadSlot';
import './bottom-sheet.css';

import { Icon } from './AppIcons';
/**
 * Mobile bottom sheet: slides up over a dimmed page instead of pushing content down.
 * Escape, the backdrop and the close button all call `onClose`; focus is trapped while
 * open and returns to the opener afterwards.
 */
export function BottomSheet({ open, onClose, title, children, footer, className = '', testId }) {
  const { t } = useTranslation();
  const titleId = useId();
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);
  useFocusTrap(sheetRef, open);
  useBodyScrollLock(open);
  useOverlayHandoff(backdropRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div ref={backdropRef} className="calt-sheet-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={sheetRef} className={`calt-sheet ${className}`.trim()} role="dialog" aria-modal="true"
        aria-labelledby={titleId} data-testid={testId}>
        <span className="calt-sheet-handle" aria-hidden="true" />
        <header className="calt-sheet-header">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="calt-sheet-close" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="closeAlt" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </button>
        </header>
        <div className="calt-sheet-body">{children}</div>
        {footer && <footer className="calt-sheet-footer">{footer}</footer>}
        <MoneyKeypadSlot />
      </section>
    </div>,
    document.body
  );
}
