import React, { useRef } from 'react';
import { Icon } from '../../../components/ui/AppIcons';
import { CategoryOutlineIcon } from '../../../utils/categoryIcons';
import { useTranslation } from '../../../i18n/useTranslation';
import { RecurringMenuOption, RecurringMenuRow } from './RecurringMenuRow';

/** Dòng Danh mục; khoản chi còn tạo được danh mục mới ngay trong bảng chọn. */
export function RecurringCategoryRow({
  copy, isIncome, category, categories, setCategory, open, onOpenChange,
  isAddingNewCategory, setIsAddingNewCategory, newCatInputName, setNewCatInputName, handleCreateNewCategory,
}) {
  const { label } = useTranslation();
  const newCatInputRef = useRef(null);
  return (
    <RecurringMenuRow
      icon={<CategoryOutlineIcon name={category} size={18} />}
      label={isIncome ? copy.incomeCategory : copy.category}
      value={category ? label(category) : copy.chooseCategory}
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="modal-dropdown-scroll-list">
        {categories.map((c) => (
          <RecurringMenuOption
            key={c.name}
            selected={c.name.toLowerCase() === category.toLowerCase()}
            icon={<CategoryOutlineIcon name={c.name} size={16} className="dropdown-outline-icon" />}
            label={label(c.name)}
            onSelect={() => { setCategory(c.name); onOpenChange(false); }}
          />
        ))}
      </div>

      {!isIncome && <div className="modal-dropdown-footer-action">
        {!isAddingNewCategory ? (
          <button
            type="button"
            className="dropdown-add-cat-btn"
            onClick={() => {
              setIsAddingNewCategory(true);
              setTimeout(() => newCatInputRef.current?.focus(), 50);
            }}
          >
            <Icon name="plus" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <span>Thêm danh mục mới</span>
          </button>
        ) : (
          <div className="dropdown-add-cat-form">
            <input
              ref={newCatInputRef}
              type="text"
              className="dropdown-add-cat-input"
              placeholder="Tên danh mục mới..."
              aria-label="Tên danh mục mới"
              value={newCatInputName}
              onChange={(e) => setNewCatInputName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateNewCategory();
                } else if (e.key === 'Escape') {
                  setIsAddingNewCategory(false);
                }
              }}
              maxLength={40}
            />
            <div className="dropdown-add-cat-btns">
              <button type="button" className="dropdown-cat-confirm-btn" onClick={handleCreateNewCategory}>
                Lưu
              </button>
              <button type="button" className="dropdown-cat-cancel-btn" onClick={() => setIsAddingNewCategory(false)}>
                Hủy
              </button>
            </div>
          </div>
        )}
      </div>}
    </RecurringMenuRow>
  );
}
