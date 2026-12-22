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

const MIN_TRANSACTION_DATE = '2000-01-01';
const MAX_DESC_LENGTH = 200;
const MAX_CATEGORY_LENGTH = 50;
const MAX_CATEGORIES = 100;

/**
 * `unchanged` là bản đang có khi sửa: giao dịch cũ có thể vượt các giới hạn đặt ra sau nó (ngày tương lai, mô tả dài…),
 * nên trường nào giữ nguyên giá trị thì không bị xét lại, để vẫn sửa được số tiền hay ghi chú.
 * @param {{ type?: any, amount?: any, category?: any, date?: any, desc?: any }} payload
 * @param {{ unchanged?: { date?: string, category?: string, desc?: string } }} [options]
 */
function validateTransactionPayload({ type, amount, category, date, desc }, { unchanged = {} } = {}) {
    if (!type || amount === undefined || amount === null || !category || !date) {
        return 'Vui lòng điền đầy đủ các thông tin bắt buộc.';
    }
    if (!['income', 'expense', 'transfer'].includes(type)) return 'Loại giao dịch không hợp lệ.';
    if (!isValidVNDAmount(amount)) return 'Số tiền phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).';
    if (typeof category !== 'string' || !category.trim()) return 'Danh mục không hợp lệ.';
    if (category.trim().length > MAX_CATEGORY_LENGTH && category.trim() !== unchanged.category) return 'Tên danh mục tối đa 50 ký tự.';
    if (typeof desc === 'string' && desc.trim().length > MAX_DESC_LENGTH && desc.trim() !== unchanged.desc) return 'Mô tả tối đa 200 ký tự.';
    if (!parseTransactionDate(date)) return 'Định dạng ngày không hợp lệ (YYYY-MM-DD).';
    if (date > getVietnamTodayString() && date !== unchanged.date) {
        return 'Không thể ghi giao dịch cho ngày trong tương lai. Vui lòng chọn hôm nay hoặc một ngày đã qua.';
    }
    if (date < MIN_TRANSACTION_DATE && date !== unchanged.date) return 'Ngày giao dịch phải từ 01/01/2000.';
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
    MAX_CATEGORY_LENGTH,
    MAX_CATEGORIES,
    isValidObjectId,
    parseTransactionDate,
    validateTransactionPayload,
    validateTransactionWallets,
    validateTransactionOwnership
};
