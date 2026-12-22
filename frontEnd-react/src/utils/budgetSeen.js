/**
 * Bản người dùng nhìn thấy lúc mở hộp sửa hạn mức, gửi kèm khi lưu để server chỉ áp phần họ đổi: hạn mức có
 * thể được làm mới ở nền trong khi hộp đang mở.
 * @param {Record<string, number> | undefined} budgets hạn mức của tháng lúc mở
 * @param {{ names: string[], configured: boolean } | undefined} serverCategories danh sách danh mục server đã gửi
 * @param {{ name: string }[]} storeCategories danh mục đang hiện
 */
export function budgetsSeenOnOpen(budgets, serverCategories, storeCategories) {
  return {
    base: { ...budgets },
    // Người dùng đã tự lập danh sách thì server so với chính nó; chưa thì so với những gì đang hiện.
    baseCategories: serverCategories?.configured ? [...serverCategories.names] : storeCategories.map((item) => item.name),
  };
}
