'use strict';
/**
 * Danh sách DUY NHẤT các loại dữ liệu của app. Sao lưu, khôi phục và đặt lại dữ liệu
 * (routes/spending/backup.js) đọc từ đây, nên thêm một model mới thì khai báo một dòng ở đây là đủ để nó
 * đi qua cả ba, và để việc xóa tài khoản (deleteUserData) dọn sạch nó. tests/user-data.test.js báo lỗi khi một model chưa được khai báo, hoặc khi danh sách dọn
 * dẹp của scripts/cleanup-users.js không khớp.
 *
 * @typedef {import('mongoose').Model<any>} AnyModel
 */
/** @param {unknown} model @returns {AnyModel} */
const asModel = model => /** @type {AnyModel} */ (model);

/**
 * Dữ liệu tài chính của người dùng: có trong file sao lưu.
 * - backupKey: tên mục trong file sao lưu. Không đổi tên, các file đã xuất dùng tên này.
 * - limit: số bản ghi tối đa nhận khi khôi phục; null = không phải danh sách bản ghi (tự xử lý riêng).
 * - reset: khi người dùng đặt lại dữ liệu thì xóa hết ('delete'), giữ nguyên ('keep'), hay giữ bản ghi
 *   và đưa các trường trong `zero` về ban đầu ('zero').
 * Model nào trỏ tới ID của model khác (ví, hũ, khoản định kỳ, giao dịch) phải được nối lại ID trong
 * restore-backup; model không trỏ đi đâu thì không cần làm gì thêm.
 * @type {ReadonlyArray<{ model: AnyModel, backupKey: string, limit: number | null,
 *   reset: 'delete' | 'keep' | 'zero', zero?: Record<string, unknown> }>}
 */
const FINANCIAL_DATA = Object.freeze([
    { model: asModel(require('../models/Transaction')), backupKey: 'transactions', limit: 20000, reset: 'delete' },
    { model: asModel(require('../models/Budget')), backupKey: 'budgets', limit: 5000, reset: 'delete' },
    { model: asModel(require('../models/Wallet')), backupKey: 'wallets', limit: 200, reset: 'keep' },
    { model: asModel(require('../models/Category')), backupKey: 'categories', limit: 500, reset: 'keep' },
    { model: asModel(require('../models/Jar')), backupKey: 'jars', limit: 200, reset: 'zero',
        zero: { current: 0, history: [] } },
    { model: asModel(require('../models/Installment')), backupKey: 'installments', limit: 500, reset: 'zero',
        zero: { totalPaid: 0, history: [] } },
    { model: asModel(require('../models/ExpectedHighSpendDay')), backupKey: 'expectedHighSpendDays', limit: 5000, reset: 'delete' },
    { model: asModel(require('../models/TransactionRevision')), backupKey: 'transactionRevisions', limit: 20000, reset: 'delete' },
    { model: asModel(require('../models/WalletActivity')), backupKey: 'walletHistory', limit: 1000, reset: 'delete' },
    // Sổ nợ là sổ ghi nhớ, không phải giao dịch: đặt lại dữ liệu chi tiêu không xóa nó.
    { model: asModel(require('../models/Debt')), backupKey: 'debts', limit: 1000, reset: 'keep' },
    // Một bản ghi cho mỗi tài khoản; file sao lưu chỉ chứa danh sách bộ lọc bên trong.
    { model: asModel(require('../models/FinanceSetting')), backupKey: 'savedFilters', limit: null, reset: 'keep' }
]);

/**
 * Dữ liệu hệ thống gắn với một người dùng: không sao lưu, không đặt lại, nhưng phải dọn khi xóa tài khoản. `owner` là trường chứa ID người dùng; riêng MoneyLock dùng thẳng `_id`.
 * @type {ReadonlyArray<{ model: AnyModel, owner: string }>}
 */
const ACCOUNT_DATA = Object.freeze([
    { model: asModel(require('../models/AuthSession')), owner: 'userId' },
    { model: asModel(require('../models/PushSubscription')), owner: 'userId' },
    { model: asModel(require('../models/IdempotencyReceipt')), owner: 'userId' },
    { model: asModel(require('../models/MoneyLock')), owner: '_id' }
]);

/**
 * Không thuộc về người dùng nào.
 * @type {ReadonlyArray<{ model: AnyModel, reason: string }>}
 */
const SHARED_DATA = Object.freeze([
    { model: asModel(require('../models/ExchangeRate')), reason: 'Tỷ giá tham chiếu dùng chung cho mọi tài khoản.' },
    { model: asModel(require('../models/Invitation')), reason: 'Lời mời gắn với email, có trước khi tài khoản được tạo.' },
    { model: asModel(require('../models/AuthThrottle')), reason: 'Bộ đếm chống dò theo email đã băm, kể cả email không có tài khoản; tự xóa sau tối đa một ngày.' }
]);

/**
 * Xóa mọi bản ghi của một người dùng, trừ chính tài khoản (User). Phải gọi bên trong một transaction: lỗi giữa
 * chừng thì không mất gì. Chạy lần lượt vì các lệnh dùng chung một phiên của MongoDB.
 * @param {string} userId
 */
async function deleteUserData(userId) {
    for (const { model } of FINANCIAL_DATA) await model.deleteMany({ userId });
    for (const { model, owner } of ACCOUNT_DATA) await model.deleteMany({ [owner]: userId });
}

module.exports = { FINANCIAL_DATA, ACCOUNT_DATA, SHARED_DATA, deleteUserData };
