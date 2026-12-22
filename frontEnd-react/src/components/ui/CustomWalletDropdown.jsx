import React, { useState, useRef, useEffect, useId } from 'react';
import { formatCurrency } from '../../utils/formatters';
import { useAnchoredPlacement } from '../../hooks/useAnchoredPlacement';
import { WalletOutlineIcon } from './WalletOutlineIcon';

import { Icon } from './AppIcons';
export function CustomWalletDropdown({
  wallets = [],
  value = '',
  onChange,
  allowNone = false,
  noneLabel = '-- Không đồng bộ ví (chỉ ghi nhận hũ độc lập) --',
  placeholder = 'Chọn ví / tài khoản...',
  disabled = false,
  id: explicitId,
  name,
  ariaLabel,
  className = '',
  // Optional i18n and form wiring. Defaults keep existing call sites unchanged.
  defaultLabel = 'Mặc định',
  balanceLabel = 'Số dư:',
  formatBalance = formatCurrency,
  invalid = false,
  describedBy,
  inputRef,
  // Row look (transaction dialog on computers): "label ……… name · balance ›" in one line.
  rowLabel,
}) {
  const generatedId = useId();
  const triggerId = explicitId || generatedId;
  const listboxId = `${triggerId}-listbox`;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const itemRefs = useRef([]);

  // Compute all available items (including none option if allowed)
  const items = [];
  if (allowNone) {
    items.push({ id: '', isNone: true, name: noneLabel });
  }
  wallets.forEach((w) => items.push(w));

  const selectedIndex = items.findIndex((item) => (item.id === '' ? value === '' : item.id === value));
  const selectedWallet = wallets.find((w) => w.id === value);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
    };
  }, [isOpen]);

  // Fixed to the screen, as wide as the trigger, flipping above when there is no room below:
  // inside a dialog the list can then never be clipped by, or scroll, the dialog body.
  const menuStyle = useAnchoredPlacement(containerRef, menuRef, isOpen, {
    strategy: 'fixed',
    matchWidth: true,
    maxHeight: 240,
    onAnchorHidden: () => setIsOpen(false),
  });

  // Keep the highlighted item visible by scrolling the list only (scrollIntoView would
  // also scroll whatever contains the dropdown).
  useEffect(() => {
    const menu = menuRef.current;
    const item = itemRefs.current[highlightedIndex];
    if (!isOpen || !menu || !item) return;
    if (item.offsetTop < menu.scrollTop) menu.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
    }
  }, [isOpen, highlightedIndex, menuStyle]);

  const openDropdown = () => {
    if (disabled) return;
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setIsOpen(true);
  };

  const closeDropdown = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  // Chỉ nghe chuột khi nó thật sự di chuyển. Mở menu bằng phím mà con trỏ đang nằm sẵn tại đó thì trình duyệt vẫn báo
  // "chuột vào mục này", và mục đó sẽ giành mất lựa chọn vừa đi tới bằng phím.
  const handlePointer = (event, index) => {
    if (event.movementX || event.movementY) setHighlightedIndex(index);
  };

  const handleSelect = (walletId) => {
    onChange?.(walletId);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDropdown();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown();
    } else if (e.key === 'Tab') {
      setIsOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHighlightedIndex(items.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < items.length) {
        handleSelect(items[highlightedIndex].id);
      }
    }
  };

  return (
    <div
      className={`custom-wallet-dropdown ${isOpen ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
      ref={containerRef}
      onKeyDown={handleKeyDown}
    >
      {/* Trigger Button */}
      <button
        ref={(node) => {
          triggerRef.current = node;
          if (typeof inputRef === 'function') inputRef(node);
          else if (inputRef) inputRef.current = node;
        }}
        id={triggerId}
        name={name}
        type="button"
        className="custom-wallet-trigger"
        onClick={() => (isOpen ? closeDropdown() : openDropdown())}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={ariaLabel || (rowLabel
          ? `${rowLabel}: ${selectedWallet ? selectedWallet.name : placeholder}`
          : (selectedWallet ? selectedWallet.name : placeholder))}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      >
        {rowLabel ? (
          <span className="custom-wallet-row" aria-hidden="true">
            <span className="custom-wallet-row__icon">
              <WalletOutlineIcon type={selectedWallet?.type} size={18} color="currentColor" />
            </span>
            <span className="custom-wallet-row__label">{rowLabel}</span>
            <span className="custom-wallet-row__value">
              {selectedWallet ? (
                <>
                  <strong>{selectedWallet.name}</strong>
                  <span className="custom-wallet-row__balance"> · {formatBalance(selectedWallet.currentBalance ?? selectedWallet.initialBalance ?? 0)}</span>
                </>
              ) : placeholder}
            </span>
          </span>
        ) : (
        <div className="custom-wallet-selected-info">
          {selectedWallet ? (
            <>
              <span className="custom-wallet-icon" aria-hidden="true">
                <WalletOutlineIcon type={selectedWallet.type} size={18} color="currentColor" />
              </span>
              <div className="custom-wallet-text-group">
                <span className="custom-wallet-name">
                  {selectedWallet.name}
                  {selectedWallet.isDefault && <span className="custom-wallet-badge">{defaultLabel}</span>}
                </span>
                <span className="custom-wallet-balance">
                  <span className="custom-wallet-balance-label">{balanceLabel}</span> {formatBalance(selectedWallet.currentBalance ?? selectedWallet.initialBalance ?? 0)}
                </span>
              </div>
            </>
          ) : allowNone && value === '' ? (
            <span className="custom-wallet-none-text">{noneLabel}</span>
          ) : (
            <span className="custom-wallet-placeholder">{placeholder}</span>
          )}
        </div>
        )}

        {/* Animated Chevron */}
        <Icon name="chevronDown" className={`custom-wallet-chevron ${isOpen ? 'rotate-180' : ''}`} width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </button>

      {/* Dropdown Menu Popover */}
      {isOpen && (
        <div
          ref={menuRef}
          id={listboxId}
          className="custom-wallet-menu"
          style={menuStyle || undefined}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={highlightedIndex >= 0 ? `${triggerId}-opt-${highlightedIndex}` : undefined}
        >
          {items.map((item, idx) => {
            const isSelected = item.id === '' ? value === '' : item.id === value;
            const isHighlighted = idx === highlightedIndex;

            if (item.isNone) {
              return (
                <div
                  key="__none__"
                  id={`${triggerId}-opt-${idx}`}
                  ref={(el) => (itemRefs.current[idx] = el)}
                  className={`custom-wallet-item custom-wallet-item--none ${isSelected ? 'is-active' : ''} ${
                    isHighlighted ? 'is-highlighted' : ''
                  }`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect('')}
                  onMouseMove={(e) => handlePointer(e, idx)}
                >
                  <div className="custom-wallet-item-content">
                    <span className="custom-wallet-item-none-title">{noneLabel}</span>
                  </div>
                  {isSelected && (
                    <Icon name="check" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="custom-wallet-check" />
                  )}
                </div>
              );
            }

            const balance = item.currentBalance ?? item.initialBalance ?? 0;
            return (
              <div
                key={item.id}
                id={`${triggerId}-opt-${idx}`}
                ref={(el) => (itemRefs.current[idx] = el)}
                className={`custom-wallet-item ${isSelected ? 'is-active' : ''} ${
                  isHighlighted ? 'is-highlighted' : ''
                }`}
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(item.id)}
                onMouseMove={(e) => handlePointer(e, idx)}
              >
                <div className="custom-wallet-item-left">
                  <span className="custom-wallet-item-icon" aria-hidden="true">
                    <WalletOutlineIcon type={item.type} size={18} color="currentColor" />
                  </span>
                  <div className="custom-wallet-item-details">
                    <div className="custom-wallet-item-name-row">
                      <strong className="custom-wallet-item-name">{item.name}</strong>
                      {item.isDefault && <span className="custom-wallet-badge">{defaultLabel}</span>}
                    </div>
                    <span className="custom-wallet-item-balance">
                      <span className="custom-wallet-balance-label">{balanceLabel}</span> <strong>{formatBalance(balance)}</strong>
                    </span>
                  </div>
                </div>

                {isSelected && (
                  <Icon name="check" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="custom-wallet-check" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
