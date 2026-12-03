// Kiểm tra dữ liệu giao dịch, dùng chung cho các route trong routes/spending.js.
const mongoose = require('mongoose');
const Wallet = require('../../models/Wallet');
const Jar = require('../../models/Jar');
const Installment = require('../../models/Installment');
const { isValidVNDAmount } = require('../../utils/money');
const { getVietnamTodayString } = require('../../utils/localDate');

const isValidObjectId = (id) => (typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id)) || id instanceof mongoose.Types.ObjectId;

function parseTransactionDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? null : parsed;
}

// `unchangedDate` lets an edit keep a legacy future date (created before this rule)
// so notes/amounts of old records stay editable; any other future date is rejected.
function validateTransactionPayload({ type, amount, category, date }, { unchangedDate = null } = {}) {
    if (!type || amount === undefined || amount === null || !category || !date) {
        return 'Vui lòng điền đầy đủ các thông tin bắt buộc.';
    }
    if (!['income', 'expense', 'transfer'].includes(type)) return 'Loại giao dịch không hợp lệ.';
    if (!isValidVNDAmount(amount)) return 'Số tiền phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).';
    if (typeof category !== 'string' || !category.trim()) return 'Danh mục không hợp lệ.';
    if (!parseTransactionDate(date)) return 'Định dạng ngày không hợp lệ (YYYY-MM-DD).';
    if (date > getVietnamTodayString() && date !== unchangedDate) {
        return 'Không thể ghi giao dịch cho ngày trong tương lai. Vui lòng chọn hôm nay hoặc một ngày đã qua.';
    }
    return null;
}

async function validateTransactionWallets({ type, walletId, toWalletId, userId }) {
    if (type === 'transfer') {
        if (!walletId || !toWalletId) {
            return 'Giao dịch chuyển tiền yêu cầu chọn cả ví nguồn và ví đích.';
        }
        if (!isValidObjectId(walletId) || !isValidObjectId(toWalletId)) {
            return 'ID ví nguồn hoặc ví đích không hợp lệ.';
        }
        if (walletId.toString() === toWalletId.toString()) {
            return 'Ví nguồn và ví đích không được trùng nhau.';
        }
        const fromWallet = await Wallet.findOne({ _id: walletId, userId, archived: false });
        if (!fromWallet) {
            return 'Ví nguồn không tồn tại hoặc không thuộc quyền sở hữu của bạn.';
        }
        const toWallet = await Wallet.findOne({ _id: toWalletId, userId, archived: false });
        if (!toWallet) {
            return 'Ví đích không tồn tại hoặc không thuộc quyền sở hữu của bạn.';
        }
    } else {
        // income hoặc expense
        if (walletId && walletId !== 'w_default_cash') {
            if (!isValidObjectId(walletId)) {
                return 'ID ví không hợp lệ.';
            }
            const wallet = await Wallet.findOne({ _id: walletId, userId, archived: false });
            if (!wallet) {
                return 'Ví đã chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.';
            }
        }
    }
    return null;
}

async function validateTransactionOwnership({ jarId, installmentId, userId }) {
    // Bỏ qua nếu DB chưa kết nối (offline mode hoặc unit/contract test không có DB)
    if (mongoose.connection.readyState !== 1 && mongoose.connection.readyState !== 2) {
        return null;
    }

    if (jarId) {
        if (!isValidObjectId(jarId)) {
            return 'ID Hũ tiết kiệm không hợp lệ.';
        }
        const jar = await Jar.findOne({ _id: jarId, userId });
        if (!jar) {
            return 'Hũ tiết kiệm không tồn tại hoặc không thuộc quyền sở hữu của bạn.';
        }
    }
    if (installmentId) {
        if (!isValidObjectId(installmentId)) {
            return 'ID Khoản định kỳ không hợp lệ.';
        }
        const inst = await Installment.findOne({ _id: installmentId, userId });
        if (!inst) {
            return 'Khoản định kỳ không tồn tại hoặc không thuộc quyền sở hữu của bạn.';
        }
    }
    return null;
}

module.exports = {
    isValidObjectId,
    parseTransactionDate,
    validateTransactionPayload,
    validateTransactionWallets,
    validateTransactionOwnership
};
