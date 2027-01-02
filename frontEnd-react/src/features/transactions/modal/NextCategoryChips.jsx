import React from 'react';
import { CategoryMark } from '../../../components/ui/CategoryMark';
import { useTranslation } from '../../../i18n/useTranslation';
import './next-category-chips.css';

// Giữ focus ở ô số tiền để bàn phím số vẫn mở khi chạm chip (như chip số tiền trên bàn phím số).
const keepFocus = (event) => event.preventDefault();

/** Gợi ý danh mục cho khoản kế tiếp khi "Thêm tiếp": chạm chỉ đổi danh mục, không điền tiền, không lưu. */
export function NextCategoryChips({ categories, selected, onPick, groupLabel }) {
  const { label } = useTranslation();
  const selectedKey = String(selected || '').toLowerCase();
  return (
    <div className="txn-next" role="group" aria-label={groupLabel}>
      {categories.map((cat) => {
        const name = label(cat.name);
        return (
          <button
            key={cat.name}
            type="button"
            className="txn-next__chip"
            aria-pressed={cat.name.toLowerCase() === selectedKey}
            title={name}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            onClick={() => onPick(cat.name)}
          >
            <span className="txn-next__icon" aria-hidden="true"><CategoryMark name={cat.name} size={16} /></span>
            <span className="txn-next__name">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
