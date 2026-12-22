// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const router = express.Router();
const FinanceSetting = require('../../models/FinanceSetting');
const { isValidVNDAmount } = require('../../utils/money');
const { isValidDateString } = require('../../utils/localDate');
const { isValidObjectId } = require('./validation');
const { logFailure } = require('../../utils/requestLog');

const fail = (res, event, message, error) => {
    logFailure('[finance] ' + event, error);
    return res.status(500).json({ success: false, message });
};

const DATE_PRESETS = ['all', 'thisMonth', 'lastMonth', 'last7Days', 'custom'];
const FILTER_TYPES = ['all', 'income', 'expense', 'transfer', 'wallet_created'];
function cleanCriteria(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const text = (value, max, fallback) => typeof value === 'string' && value.length <= max ? value.trim() || fallback : null;
    const amount = value => value === null || value === undefined || value === ''
        ? null : (isValidVNDAmount(value, { allowZero: true }) ? value : undefined);
    const date = value => value === '' || value === undefined || value === null ? '' : (isValidDateString(value) ? value : null);
    const criteria = {
        query: text(input.query ?? '', 100, ''),
        type: FILTER_TYPES.includes(input.type ?? 'all') ? input.type ?? 'all' : null,
        category: text(input.category ?? 'all', 50, 'all'),
        walletId: input.walletId === undefined || input.walletId === 'all' ? 'all'
            : (isValidObjectId(input.walletId) ? String(input.walletId) : null),
        tag: text(input.tag ?? 'all', 30, 'all'),
        minAmount: amount(input.minAmount), maxAmount: amount(input.maxAmount),
        datePreset: DATE_PRESETS.includes(input.datePreset ?? 'all') ? input.datePreset ?? 'all' : null,
        startDate: date(input.startDate), endDate: date(input.endDate),
        excludeRecurring: input.excludeRecurring === true
    };
    // null is a valid "no bound" for the amounts, so they signal a bad value with undefined instead.
    const invalid = ['query', 'type', 'category', 'walletId', 'tag', 'datePreset', 'startDate', 'endDate']
        .some(key => criteria[key] === null) || criteria.minAmount === undefined || criteria.maxAmount === undefined;
    return invalid ? null : criteria;
}
const publicSettings = setting => ({
    savedFilters: (setting?.savedFilters || []).map(filter => ({
        id: filter._id.toString(), name: filter.name, criteria: filter.criteria
    }))
});

router.get('/settings', async (req, res) => {
    try {
        const setting = await FinanceSetting.findOne({ userId: req.user.id }).lean();
        return res.json({ success: true, data: publicSettings(setting) });
    } catch (error) { return fail(res, 'settings_read_failed', 'Không thể tải tùy chọn.', error); }
});

router.put('/saved-filters', async (req, res) => {
    try {
        const filters = req.body?.filters;
        if (!Array.isArray(filters) || filters.length > 12) {
            return res.status(400).json({ success: false, message: 'Chỉ lưu được tối đa 12 bộ lọc.' });
        }
        const clean = [];
        for (const filter of filters) {
            const name = typeof filter?.name === 'string' ? filter.name.trim() : '';
            const criteria = cleanCriteria(filter?.criteria);
            if (!name || name.length > 40 || !criteria) {
                return res.status(400).json({ success: false, message: 'Bộ lọc không hợp lệ.' });
            }
            clean.push({ name, criteria });
        }
        const setting = await FinanceSetting.findOneAndUpdate({ userId: req.user.id },
            { $set: { savedFilters: clean } }, { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true }).lean();
        return res.json({ success: true, message: 'Đã lưu bộ lọc.', data: publicSettings(setting) });
    } catch (error) {
        if (error?.code === 11000) return res.status(409).json({ success: false, message: 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.' });
        return fail(res, 'saved_filters_failed', 'Không thể lưu bộ lọc.', error);
    }
});

module.exports = router;
// routes/spending/backup.js dùng lại để bộ lọc trong file sao lưu tuân theo đúng luật này.
module.exports.cleanCriteria = cleanCriteria;
