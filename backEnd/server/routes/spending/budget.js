// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const router = express.Router();
const { financialRequest } = require('../../utils/financialRequest');
const Budget = require('../../models/Budget');
const User = require('../../models/User');
const Category = require('../../models/Category');
const { getVietnamTodayString } = require('../../utils/localDate');
const { MAX_CATEGORIES } = require('./validation');
const { readExpenseCategories, checkCategoryNames } = require('./categories');
const { logFailure } = require('../../utils/requestLog');

/**
 * Hạn mức một tháng nhận từ trước đó: tháng gần nhất có bản ghi, không có tháng nào thì lấy 'global'.
 * Bản ghi 0 nghĩa là "đã bỏ" nên không truyền sang tháng sau, nhưng vẫn tính là tháng gần nhất: bỏ hết hạn mức
 * trong một tháng thì tháng sau không có hạn mức nào, chứ không quay lại lấy của tháng xưa hơn.
 * @returns {Promise<Map<string, number>>}
 */
async function inheritedLimits(userId, month) {
    if (month === 'global') return new Map();
    const latest = await Budget.findOne({ userId, month: { $lt: month, $ne: 'global' } }).sort({ month: -1 }).select('month').lean();
    const rows = await Budget.find({ userId, month: latest ? latest.month : 'global', limit: { $gt: 0 } }).lean();
    return new Map(rows.map(({ category, limit }) => [category, limit]));
}

/** Hạn mức đang có hiệu lực của một tháng: phần kế thừa, rồi bản ghi riêng của tháng ghi đè (0 = đã bỏ). */
async function monthLimits(userId, month) {
    const limits = await inheritedLimits(userId, month);
    for (const { category, limit } of await Budget.find({ userId, month }).lean()) {
        if (limit > 0) limits.set(category, limit);
        else limits.delete(category);
    }
    return limits;
}

const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Áp lên bản đang có trên server đúng những hạn mức người dùng đã đổi so với `base` (bản họ mở ra sửa). Phần họ
 * không đụng tới giữ theo server, nên hai thiết bị sửa hai danh mục khác nhau không xóa của nhau (P2-10).
 */
function applyLimitChanges(current, base, wanted) {
    const result = new Map(current);
    for (const category of new Set([...base.keys(), ...wanted.keys()])) {
        const limit = wanted.get(category) || 0;
        if (limit === (base.get(category) || 0)) continue;
        if (limit > 0) result.set(category, limit);
        else result.delete(category);
    }
    return result;
}

/**
 * Như trên cho danh sách danh mục: giữ thứ tự người dùng gửi, bỏ tên thiết bị khác đã xóa, thêm tên thiết bị khác
 * vừa tạo. Server chưa có danh sách tự lập thì không tên nào bị coi là đã xóa.
 */
function applyCategoryChanges({ names: current, configured }, base, wanted) {
    const lower = list => new Set(list.map(name => name.toLowerCase()));
    const seen = lower(base), onServer = lower(current), sent = lower(wanted);
    return [
        ...wanted.filter(name => !configured || !seen.has(name.toLowerCase()) || onServer.has(name.toLowerCase())),
        ...current.filter(name => !seen.has(name.toLowerCase()) && !sent.has(name.toLowerCase()))
    ];
}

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

        for (const [category, limit] of await monthLimits(req.user.id, targetMonth)) budgetMap[category] = limit;

        res.json({
            success: true,
            data: budgetMap
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi tải ngân sách.' });
    }
}));

// =============================================
// PUT /api/spending/budget – Cập nhật hạn mức ngân sách
// Dùng bulkWrite upsert theo targetMonth và khóa sửa tháng quá khứ
// Body: bảng hạn mức gửi thẳng, hoặc { budgets, categories?, base?, baseCategories? }. `base` và `baseCategories` là
// bản client đã mở ra sửa: có thì chỉ áp phần khác đi, không có (client cũ) thì thay toàn bộ như trước.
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
        const wrapped = Boolean(req.body && typeof req.body.budgets === 'object' && req.body.budgets !== null);
        const budgetsObj = wrapped ? req.body.budgets : req.body;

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

        const base = wrapped ? req.body.base : undefined;
        const baseCategories = wrapped ? req.body.baseCategories : undefined;
        if ((base !== undefined && (!isPlainObject(base) || Object.values(base).some(limit => !Number.isSafeInteger(limit) || limit < 0))) ||
            (baseCategories !== undefined && (!Array.isArray(baseCategories) || baseCategories.some(cat => typeof cat !== 'string')))) {
            return res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ.' });
        }

        // Lọc các category hợp lệ có limit > 0
        let limits = new Map(entries.map(([cat, limit]) => [cat.trim(), Number(limit)]).filter(([, limit]) => limit > 0));
        const { error: nameError } = await checkCategoryNames(req.user.id, [...limits.keys()]);
        if (nameError) return res.status(400).json({ success: false, message: nameError });
        if (base !== undefined) {
            limits = applyLimitChanges(await monthLimits(req.user.id, targetMonth), new Map(Object.entries(base)), limits);
        }
        const validEntries = [...limits], validCategories = [...limits.keys()];
        let categories;
        if (req.body.categories !== undefined) {
            if (!Array.isArray(req.body.categories)) {
                return res.status(400).json({ success: false, message: 'Danh mục không hợp lệ.' });
            }
            const { names, error } = await checkCategoryNames(req.user.id, req.body.categories);
            if (error) return res.status(400).json({ success: false, message: error });
            categories = names;
            if (baseCategories !== undefined) {
                categories = applyCategoryChanges(await readExpenseCategories(req.user.id), baseCategories, categories);
            }
            await User.updateOne({ _id: req.user.id }, { $set: { customCategories: categories } });
        }

        // Danh mục có hạn mức phải có trong Category. Có gửi kèm danh sách thì số lượng đã được kiểm ở trên.
        if (!await Category.ensureCategories(req.user.id, validCategories, categories ? Infinity : MAX_CATEGORIES)) {
            return res.status(400).json({ success: false, message: 'Tối đa 100 danh mục. Hãy xóa bớt danh mục không dùng trước khi thêm.' });
        }

        // Bỏ một hạn mức mà tháng trước có: phải lưu 0, vì xóa bản ghi thì lần đọc sau lại kế thừa (P1-4).
        const removed = [...(await inheritedLimits(req.user.id, targetMonth)).keys()].filter(cat => !validCategories.includes(cat));

        // Bước 1: Upsert từng hạn mức của tháng
        const rows = [...validEntries, ...removed.map(cat => [cat, 0])];
        if (rows.length > 0) {
            await Budget.bulkWrite(rows.map(([category, limit]) => ({
                updateOne: {
                    filter: { userId: req.user.id, category, month: targetMonth },
                    update: { $set: { limit, month: targetMonth } },
                    upsert: true
                }
            })));
        }

        // Bước 2: Xóa hạn mức không còn trong danh sách và cũng không kế thừa từ đâu
        await Budget.deleteMany({
            userId: req.user.id, month: targetMonth, category: { $nin: rows.map(([category]) => category) }
        });

        // Đọc lại từ DB để trả về đúng những gì đã lưu
        const budgetMap = Object.create(null);
        for (const [category, limit] of await monthLimits(req.user.id, targetMonth)) budgetMap[category] = limit;

        res.json({
            success: true,
            message: 'Đã cập nhật hạn mức chi tiêu thành công!',
            data: budgetMap,
            ...(categories ? { categories } : {})
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi lưu hạn mức chi tiêu.' });
    }
}, { verifyBalances: false }));

module.exports = router;
