// Chỗ nối giữa kho giao dịch, kho ví và kho hũ. Một thao tác ở kho này thường làm đổi dữ liệu của kho kia
// (chuyển tiền đổi cả hai, trả khoản định kỳ sinh giao dịch), nhưng các kho không import nhau: mỗi kho
// đăng ký việc nó tự làm được ở đây, kho khác gọi qua `ledger`. Cùng kiểu với sessionStores.js.
//
// Kho chưa được tải thì lời gọi không làm gì: chưa màn hình nào dùng nó, và nó tự tải dữ liệu mới khi mở.

/**
 * @typedef {object} LedgerLinks
 * @property {() => Array<any>} transactions Giao dịch đang có trong kho giao dịch.
 * @property {() => Promise<any>} reloadTransactions Tải lại giao dịch; Promise xong khi đã tải xong.
 * @property {() => Promise<any>} reloadBudgets
 * @property {() => Promise<any>} reloadWallets
 * @property {(removed: Array<any>, added: Array<any>) => void} transactionsChanged Vừa ghi/sửa/xóa giao dịch.
 * @property {() => void} transactionsReloaded Danh sách giao dịch vừa được tải lại.
 * @property {() => void} ledgerCleared Người dùng vừa đặt lại toàn bộ dữ liệu.
 */

/** @type {Partial<LedgerLinks>} */
const links = {};

/** @param {Partial<LedgerLinks>} handlers */
export function registerLedgerLinks(handlers) {
  Object.assign(links, handlers);
}

/** @type {LedgerLinks} */
export const ledger = {
  transactions: () => links.transactions?.() ?? [],
  reloadTransactions: () => links.reloadTransactions?.() ?? Promise.resolve(),
  reloadBudgets: () => links.reloadBudgets?.() ?? Promise.resolve(),
  reloadWallets: () => links.reloadWallets?.() ?? Promise.resolve(),
  transactionsChanged: (removed, added) => links.transactionsChanged?.(removed, added),
  transactionsReloaded: () => links.transactionsReloaded?.(),
  ledgerCleared: () => links.ledgerCleared?.(),
};
