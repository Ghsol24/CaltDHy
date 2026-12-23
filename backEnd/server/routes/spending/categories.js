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
const { MAX_CATEGORY_LENGTH, MAX_CATEGORIES } = require('./validation');
const { logFailure } = require('../../utils/requestLog');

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
        // Danh sách người dùng tự lập: chỉ ẩn tên mặc định ở trên khi có bằng chứng nó lẫn vào từ khoản thu/chuyển tiền.
        // Không có bằng chứng thì là danh mục chi họ tự thêm (ví dụ "Business" chưa đặt hạn mức), phải giữ.
        if (custom.some(isSuspect)) usage = await categoryUsage(userId);
        const leaked = key => !usage.spending.has(key) && usage.other.has(key);
        const names = custom.filter(name => !isSuspect(name) || !leaked(name.toLowerCase()));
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

/**
 * Danh sách tên người dùng gửi để lưu: bỏ dòng trống, báo lỗi khi có tên quá dài hoặc quá nhiều tên. Tên đã có từ trước
 * thì được giữ dù vượt mức, để tài khoản cũ vẫn lưu và xóa bớt được.
 * @param {string} userId
 * @param {unknown[]} raw
 * @returns {Promise<{ names: string[], error: string | null }>}
 */
async function checkCategoryNames(userId, raw) {
    if (raw.some(name => typeof name !== 'string')) return { names: [], error: 'Danh mục không hợp lệ.' };
    const names = /** @type {string[]} */ (raw).map(name => name.trim()).filter(Boolean);
    const isLong = name => name.length > MAX_CATEGORY_LENGTH;
    if (names.length > MAX_CATEGORIES || names.some(isLong)) {
        const user = await User.findById(userId).select('customCategories').lean();
        const saved = await Category.find({ userId }).select('name').lean();
        const known = new Set([...(user?.customCategories || []), ...saved.map(({ name }) => name)].map(name => name.toLowerCase()));
        const isNew = name => !known.has(name.toLowerCase());
        if (names.some(name => isLong(name) && isNew(name))) return { names, error: 'Tên danh mục tối đa 50 ký tự.' };
        if (names.length > MAX_CATEGORIES && names.some(isNew)) {
            return { names, error: 'Tối đa 100 danh mục. Hãy xóa bớt danh mục không dùng trước khi thêm.' };
        }
    }
    return { names, error: null };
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
        logFailure('[finance] route_failed', error);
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

        const { names: cleanCategories, error } = await checkCategoryNames(req.user.id, rawCategories);
        if (error) return res.status(400).json({ success: false, message: error });

        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { customCategories: cleanCategories },
            { returnDocument: 'after', runValidators: true }
        );

        if (!updatedUser) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy user.' });
        }

        // Danh sách đã được kiểm số lượng ở trên; danh mục cũ còn giao dịch dùng tới không tính vào mức tối đa.
        await Category.ensureCategories(req.user.id, cleanCategories, Infinity);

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
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi lưu danh mục.' });
    }
}, { verifyBalances: false }));

module.exports = router;
module.exports.readExpenseCategories = readExpenseCategories;
module.exports.checkCategoryNames = checkCategoryNames;
