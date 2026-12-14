// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const router = express.Router();
const { financialRequest } = require('../../utils/financialRequest');
const Budget = require('../../models/Budget');
const User = require('../../models/User');
const Category = require('../../models/Category');
const { getVietnamTodayString } = require('../../utils/localDate');

// =============================================
// GET /api/spending/budget – Lấy ngân sách của user (Hỗ trợ Scoped Month + Per-Category Auto-Carryover)
// =============================================
router.get('/budget', financialRequest(async (req, res) => {
    try {
        const monthQuery = typeof req.query?.month === 'string' ? req.query.month.trim() : '';
        const budgetMap = Object.create(null);

        // Nếu client không chỉ định month hoặc query rỗng, mặc định lấy ngân sách của tháng hiện tại theo giờ Việt Nam.
        // Chỉ truy vấn riêng 'global' nếu client truyền chính xác month=global.
        const targetMonth = (monthQuery && /^\d{4}-\d{2}$/.test(monthQuery))
            ? monthQuery
            : (monthQuery === 'global' ? 'global' : getVietnamTodayString().slice(0, 7));

        if (targetMonth !== 'global') {
            // 1. Kế thừa thông minh theo từng danh mục (Per-Category Auto-Carryover):
            // Lấy ngân sách của tháng trước gần nhất hoặc 'global' để làm baseline
            const findQuery = Budget.find({
                userId: req.user.id,
                month: { $lt: targetMonth, $ne: 'global' }
            });
            const previous = (findQuery && typeof findQuery.sort === 'function')
                ? await findQuery.sort({ month: -1 })
                : await findQuery;

            let baselineBudgets = [];
            if (Array.isArray(previous) && previous.length > 0) {
                const latestMonth = previous[0].month;
                baselineBudgets = previous.filter(b => b.month === latestMonth);
            } else {
                baselineBudgets = await Budget.find({ userId: req.user.id, month: 'global' });
            }

            baselineBudgets.forEach(b => {
                if (b.category && b.limit > 0) {
                    budgetMap[b.category] = b.limit;
                }
            });

            // 2. Lấy ngân sách đã thiết lập riêng của tháng này để override theo từng category
            const currentMonthBudgets = await Budget.find({ userId: req.user.id, month: targetMonth });
            currentMonthBudgets.forEach(b => {
                if (b.category) {
                    if (b.limit > 0) {
                        budgetMap[b.category] = b.limit;
                    } else {
                        delete budgetMap[b.category];
                    }
                }
            });
        } else {
            const budgets = await Budget.find({ userId: req.user.id, month: 'global' });
            budgets.forEach(b => {
                if (b.category && b.limit > 0) {
                    budgetMap[b.category] = b.limit;
                }
            });
        }

        res.json({
            success: true,
            data: budgetMap
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi tải ngân sách.' });
    }
}));

// =============================================
// PUT /api/spending/budget – Cập nhật hạn mức ngân sách
// Dùng bulkWrite upsert theo targetMonth và khóa sửa tháng quá khứ
// =============================================
router.put('/budget', financialRequest(async (req, res) => {
    try {
        const monthQuery = typeof req.query?.month === 'string' ? req.query.month.trim() : '';
        const bodyMonth = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
        const targetMonth = monthQuery || bodyMonth || 'global';
        if (targetMonth !== 'global' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) {
            return res.status(400).json({ success: false, message: 'Tháng ngân sách không hợp lệ.' });
        }

        // Khóa chỉnh sửa ngân sách của tháng trước!
        if (targetMonth && /^\d{4}-\d{2}$/.test(targetMonth)) {
            const currentMonth = getVietnamTodayString().slice(0, 7);
            if (targetMonth < currentMonth) {
                return res.status(400).json({
                    success: false,
                    message: 'Kỳ ngân sách của tháng trước đã kết thúc. Không thể chỉnh sửa ngân sách quá khứ.'
                });
            }
        }

        // Hỗ trợ cả payload trực tiếp { "Food": 500000 } hoặc { budgets: { "Food": 500000 }, month: "..." }
        const budgetsObj = (req.body && typeof req.body.budgets === 'object' && req.body.budgets !== null)
            ? req.body.budgets
            : req.body;

        if (!budgetsObj || typeof budgetsObj !== 'object' || Array.isArray(budgetsObj)) {
            return res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ.' });
        }

        const entries = Object.entries(budgetsObj).filter(([cat]) => cat !== 'month');

        // Kiểm tra chặt chẽ từng entry: không âm thầm nuốt lỗi vượt trần
        for (const [cat, limit] of entries) {
            if (typeof cat !== 'string' || !cat.trim()) {
                return res.status(400).json({ success: false, message: 'Tên danh mục không hợp lệ.' });
            }
            const numLimit = Number(limit);
            if (typeof limit !== 'number' || !Number.isSafeInteger(numLimit)) {
                return res.status(400).json({ success: false, message: `Hạn mức cho danh mục "${cat}" không hợp lệ.` });
            }
            if (!Number.isInteger(numLimit)) {
                return res.status(400).json({ success: false, message: `Hạn mức cho danh mục "${cat}" phải là số nguyên (VNĐ không có phần thập phân).` });
            }
            if (numLimit < 0) {
                return res.status(400).json({ success: false, message: `Hạn mức cho danh mục "${cat}" không được là số âm.` });
            }
            if (numLimit > 100000000000) {
                return res.status(400).json({
                    success: false,
                    message: `Hạn mức cho danh mục "${cat}" vượt quá giới hạn tối đa cho phép (100 tỷ VNĐ).`
                });
            }
        }

        // Lọc các category hợp lệ có limit > 0
        const validEntries = entries
            .map(([cat, limit]) => [cat.trim(), Number(limit)])
            .filter(([_, limit]) => limit > 0);

        const validCategories = validEntries.map(([cat]) => cat);
        if (req.body.categories !== undefined) {
            if (!Array.isArray(req.body.categories) || req.body.categories.length > 100 ||
                req.body.categories.some(cat => typeof cat !== 'string' || !cat.trim() || cat.length > 50)) {
                return res.status(400).json({ success: false, message: 'Danh mục không hợp lệ.' });
            }
            await User.updateOne({ _id: req.user.id }, { $set: { customCategories: req.body.categories.map(cat => cat.trim()) } });
        }

        // Tự động đảm bảo category tồn tại trong collection Category của user (best-effort)
        for (const cat of validCategories) await Category.ensureCategorySafe(req.user.id, cat);

        // Bước 1: Upsert tất cả budget hợp lệ (atomic từng item)
        if (validEntries.length > 0) {
            const bulkOps = validEntries.map(([category, limit]) => {
                const filter = { userId: req.user.id, category };
                const updateSet = { limit };
                if (targetMonth) {
                    filter.month = targetMonth;
                    updateSet.month = targetMonth;
                }
                return {
                    updateOne: {
                        filter,
                        update: { $set: updateSet },
                        upsert: true
                    }
                };
            });
            await Budget.bulkWrite(bulkOps);
        }

        // Bước 2: Xóa các category không còn trong list mới (hoặc limit = 0)
        const deleteFilter = {
            userId: req.user.id,
            category: { $nin: validCategories }
        };
        if (targetMonth) {
            deleteFilter.month = targetMonth;
        }
        await Budget.deleteMany(deleteFilter);

        // Đọc lại state thực tế từ DB để trả về dữ liệu toàn vẹn
        const findQuery = { userId: req.user.id };
        if (targetMonth) {
            findQuery.month = targetMonth;
        }
        const persistedBudgets = await Budget.find(findQuery);
        const budgetMap = Object.create(null);
        persistedBudgets.forEach(b => {
            budgetMap[b.category] = b.limit;
        });

        res.json({
            success: true,
            message: 'Đã cập nhật hạn mức chi tiêu thành công!',
            data: budgetMap
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi lưu hạn mức chi tiêu.' });
    }
}, { verifyBalances: false }));

module.exports = router;
