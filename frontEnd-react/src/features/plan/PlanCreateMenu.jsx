import React, { useState, useRef, useEffect } from 'react';
import { NavIcon } from '../../components/ui/NavIcons';
import { Icon } from '../../components/ui/AppIcons';

// Nút "Lập kế hoạch" ở đầu tab Tổng quan: menu tạo nhanh ví, ngân sách hoặc khoản định kỳ.
export function PlanCreateMenu({ copy, onAddWallet, onAddBudget, onAddRecurring }) {
  // Quick creation dropdown state
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Close dropdown on outside click or Esc
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
      }
    };

    if (isDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen]);

  return (
    <div className="plan-create-menu-wrapper" ref={dropdownRef}>
      <button
        type="button"
        className="plan-btn-create-primary"
        onClick={() => setIsDropdownOpen((prev) => !prev)}
        aria-expanded={isDropdownOpen}
        aria-haspopup="true"
        aria-label="Lập kế hoạch tài chính"
      >
        <Icon name="plus" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        <span className="plan-wide-copy">{copy.create}</span>
        <span className="plan-mobile-copy">{copy.mobileCreate}</span>
        <Icon name="chevronDown" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`dropdown-chevron-icon ${isDropdownOpen ? 'is-open' : ''}`} />
      </button>

      {isDropdownOpen && (
        <div className="plan-create-dropdown" role="menu" aria-label="Lựa chọn loại kế hoạch tạo mới">
          <button
            type="button"
            className="plan-dropdown-item"
            role="menuitem"
            onClick={() => {
              setIsDropdownOpen(false);
              onAddWallet();
            }}
          >
            <div className="dropdown-item-icon-tile dropdown-icon--purple" aria-hidden="true">
              <Icon name="creditCard" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </div>
            <div className="dropdown-item-info">
              <strong className="dropdown-item-title">Ví / Tài khoản</strong>
              <span className="dropdown-item-desc">Thêm ví tiền mặt, ngân hàng hoặc thẻ tín dụng</span>
            </div>
          </button>

          <button
            type="button"
            className="plan-dropdown-item"
            role="menuitem"
            onClick={() => {
              setIsDropdownOpen(false);
              onAddBudget();
            }}
          >
            <div className="dropdown-item-icon-tile dropdown-icon--emerald" aria-hidden="true">
              <NavIcon name="budgets" size={18} />
            </div>
            <div className="dropdown-item-info">
              <strong className="dropdown-item-title">Ngân sách</strong>
              <span className="dropdown-item-desc">Thiết lập hạn mức chi tiêu cho danh mục</span>
            </div>
          </button>

          <button
            type="button"
            className="plan-dropdown-item"
            role="menuitem"
            onClick={() => {
              setIsDropdownOpen(false);
              onAddRecurring();
            }}
          >
            <div className="dropdown-item-icon-tile dropdown-icon--orange" aria-hidden="true">
              <Icon name="calendar" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </div>
            <div className="dropdown-item-info">
              <strong className="dropdown-item-title">Khoản định kỳ</strong>
              <span className="dropdown-item-desc">Thêm khoản chi cố định, hóa đơn hoặc trả góp</span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
