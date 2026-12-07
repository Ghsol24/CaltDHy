import React from 'react';

/**
 * Chỗ bàn phím số gắn vào, ở đáy một hộp thoại / sheet (FormDialog, sheet Ngân sách, sheet Bộ lọc).
 * Ô tiền nào đang mở bàn phím thì portal bàn phím vào slot gần nhất phía trên nó. Slot trống thì
 * không chiếm chỗ; có bàn phím thì footer của hộp thoại tạm ẩn (money-keypad.css).
 * `inert` khi một sheet con (chọn danh mục, chọn ngày) đang phủ lên form.
 */
export function MoneyKeypadSlot({ inert = false }) {
  return <div className="money-keypad-slot" inert={inert ? true : undefined} />;
}
