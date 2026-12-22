// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../../utils/financialRequest');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const Category = require('../../models/Category');
const Budget = require('../../models/Budget');
const Installment = require('../../models/Installment');

// Danh mục thu nhập mặc định (frontEnd-react/src/utils/categories.js) và nhãn của giao dịch chuyển tiền
// (TransferModal, đóng ví, nạp/rút hũ), cùng hai tên hay gặp do người dùng gõ. Trước 12/2026 mọi loại giao dịch
// đều lưu danh mục vào Category, nên các tên này có thể đã lẫn vào danh sách danh mục chi tiêu.
const NOT_EXPENSE_NAMES = new Set([
    'salary', 'business', 'investment', 'gift & bonus', 'other income', 'freelance', 'lương',
    'transfer', 'chuyển tiền', 'chuyển vào hũ', 'chuyển từ hũ'
]);

/** Tên danh mục (chữ thường) đang dùng cho khoản chi hoặc hạn mức, và tên chỉ thấy ở khoản thu/chuyển tiền. */
async function categoryUsage(userId) {
    const spending = new Set(), other = new Set();
    const add = (type, name) => { if (name) (type === 'expense' ? spending : other).add(name.toLowerCase()); };
    // Lần lượt, không Promise.all: các truy vấn chạy chung một phiên transaction của MongoDB.
    const groups = await Transaction.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
        { $group: { _id: { type: '$type', category: '$category' } } }
    ]);
    for (const { _id } of groups) add(_id.type, _id.category);
    for (const item of await Installment.find({ userId }).select('type category').lean()) {
        add(item.type === 'income' ? 'income' : 'expense', item.category);
    }
    for (const name of await Budget.distinct('category', { userId, limit: { $gt: 0 } })) add('expense', name);
    return { spending, other };
}

/**
 * Danh mục chi tiêu của người dùng, đã ẩn tên thu nhập/chuyển tiền bị lẫn vào từ trước. Chỉ lọc lúc đọc, dữ liệu
 * giữ nguyên. `configured` là false khi người dùng chưa tự lập danh sách: lúc đó `names` chỉ là các danh mục đã
 * dùng, và giao diện gộp thêm bộ mặc định.
 * @returns {Promise<{ names: string[], configured: boolean } | null>} null khi không có user
 */
async function readExpenseCategories(userId) {
    const user = await User.findById(userId).select('customCategories').lean();
    if (!user) return null;
    const custom = Array.isArray(user.customCategories) ? user.customCategories : [];
    const isSuspect = name => NOT_EXPENSE_NAMES.has(name.toLowerCase());
    let usage = null;
    if (custom.length > 0) {
        // Danh sách người dùng tự lập: chỉ ẩn đúng các tên mặc định ở trên, không suy đoán thêm.
        if (custom.some(isSuspect)) usage = await categoryUsage(userId);
        const names = custom.filter(name => !isSuspect(name) || usage.spending.has(name.toLowerCase()));
        if (names.length > 0) return { names, configured: true };
    }
    const saved = (await Category.find({ userId }).select('name').lean()).map(({ name }) => name);
    if (saved.length === 0) return { names: [], configured: false };
    usage ||= await categoryUsage(userId);
    // Danh sách do app tự gom: tên nào chỉ từng dùng cho khoản thu/chuyển tiền thì cũng ẩn, dù không có ở trên.
    return { configured: false, names: saved.filter(name => {
        const key = name.toLowerCase();
        return usage.spending.has(key) || (!isSuspect(name) && !usage.other.has(key));
    }) };
}

// =============================================
// GET /api/spending/categories – Danh mục chi tiêu của user
// `data` là mảng tên như trước; `configured` cho biết danh sách này thay cho bộ mặc định hay chỉ bổ sung vào.
// =============================================
router.get('/categories', financialRequest(async (req, res) => {
    try {
        const categories = await readExpenseCategories(req.user.id);
        if (!categories) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy user.' });
        }
        res.json({ success: true, data: categories.names, configured: categories.configured });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi tải danh mục.' });
    }
}));

// =============================================
// PUT /api/spending/categories – Cập nhật danh mục tự định nghĩa
// Hỗ trợ cả 2 dạng payload: { categories: [...] } hoặc direct array [...]
// =============================================
router.put('/categories', financialRequest(async (req, res) => {
    try {
        const rawCategories = Array.isArray(req.body)
            ? req.body
            : (req.body && typeof req.body === 'object' && Array.isArray(req.body.categories) ? req.body.categories : null);

        if (!Array.isArray(rawCategories)) {
            return res.status(400).json({ success: false, message: 'Dữ liệu danh mục không hợp lệ.' });
        }

        const cleanCategories = rawCategories
            .map(c => (typeof c === 'string' ? c.trim() : ''))
            .filter(c => c.length > 0 && c.length <= 50);

        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { customCategories: cleanCategories },
            { returnDocument: 'after', runValidators: true }
        );

        if (!updatedUser) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy user.' });
        }

        // Tự động đảm bảo danh mục có trong collection Category (best-effort, không chặn response)
        for (const cat of cleanCategories) await Category.ensureCategorySafe(req.user.id, cat);

        // Dọn dẹp các Category documents bị xoá khỏi danh mục nếu không còn giao dịch nào sử dụng
        try {
            if (
                mongoose.connection.readyState === 1 &&
                typeof Category.find === 'function' &&
                typeof Category.deleteOne === 'function' &&
                typeof Transaction.exists === 'function'
            ) {
                const cleanLowerSet = new Set(cleanCategories.map(c => c.toLowerCase()));
                const existingCatDocs = await Category.find({ userId: req.user.id }).lean();
                if (Array.isArray(existingCatDocs)) {
                    for (const doc of existingCatDocs) {
                        if (!cleanLowerSet.has(doc.nameLower)) {
                            const isUsed = await Transaction.exists({ userId: req.user.id, category: doc.name });
                            if (!isUsed) {
                                await Category.deleteOne({ _id: doc._id });
                            }
                        }
                    }
                }
            }
        } catch (cleanupErr) {
            throw cleanupErr;
        }

        res.json({
            success: true,
            message: 'Đã cập nhật danh mục thành công!',
            data: updatedUser.customCategories
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi lưu danh mục.' });
    }
}, { verifyBalances: false }));

module.exports = router;
module.exports.readExpenseCategories = readExpenseCategories;
