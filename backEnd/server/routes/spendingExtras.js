'use strict';
// Các phần mở rộng của sổ chi tiêu: bộ lọc đã lưu và khôi phục từ file sao lưu. Được gắn vào /api/spending
// trước router chính; đường dẫn nào không khớp ở đây sẽ đi tiếp sang router đó.
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { financialRequest } = require('../utils/financialRequest');
const { isValidVNDAmount } = require('../utils/money');
const { isValidDateString } = require('../utils/localDate');
const { cleanTags, cleanNote } = require('../utils/transactionExtras');
const { helpers: { isValidObjectId, parseTransactionDate } } = require('./spending');
const Transaction = require('../models/Transaction');
const TransactionRevision = require('../models/TransactionRevision');
const FinanceSetting = require('../models/FinanceSetting');
const Budget = require('../models/Budget');
const Wallet = require('../models/Wallet');
const WalletActivity = require('../models/WalletActivity');
const Category = require('../models/Category');
const Jar = require('../models/Jar');
const Installment = require('../models/Installment');
const ExpectedHighSpendDay = require('../models/ExpectedHighSpendDay');
const Debt = require('../models/Debt');
const User = require('../models/User');

const fail = (res, event, message) => {
    console.error('[finance] ' + event);
    return res.status(500).json({ success: false, message });
};
const transient = error => error?.hasErrorLabel?.('TransientTransactionError');

// =============================================
// Bộ lọc đã lưu
// =============================================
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

router.get('/settings', protect, async (req, res) => {
    try {
        const setting = await FinanceSetting.findOne({ userId: req.user.id }).lean();
        return res.json({ success: true, data: publicSettings(setting) });
    } catch { return fail(res, 'settings_read_failed', 'Không thể tải tùy chọn.'); }
});

router.put('/saved-filters', protect, async (req, res) => {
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
        return fail(res, 'saved_filters_failed', 'Không thể lưu bộ lọc.');
    }
});

// =============================================
// POST /api/spending/restore-backup – Khôi phục từ file "Xuất JSON"
// Thay toàn bộ dữ liệu tài chính của tài khoản bằng nội dung file. Chạy trong một transaction:
// file sai ở bất kỳ đâu, hoặc tạo ra số dư không hợp lệ, thì dữ liệu hiện tại được giữ nguyên.
// =============================================
const RESTORE_LIMITS = { transactions: 20000, budgets: 5000, wallets: 200, categories: 500, jars: 200,
    installments: 500, expectedHighSpendDays: 5000, transactionRevisions: 20000, walletHistory: 1000, debts: 1000 };
const INVALID_BACKUP = 'File sao lưu không hợp lệ hoặc không phải do CaltDHy xuất ra.';
const idOf = value => {
    const id = value && typeof value === 'object' && value._id !== undefined ? value._id : value;
    return typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id) ? id.toLowerCase() : null;
};
router.post('/restore-backup', protect, financialRequest(async (req, res) => {
    const invalid = () => res.status(400).json({ success: false, message: INVALID_BACKUP });
    try {
        const backup = req.body?.backup;
        if (req.body?.confirm !== 'RESTORE') {
            return res.status(400).json({ success: false, message: 'Cần xác nhận trước khi khôi phục dữ liệu.' });
        }
        if (!backup || typeof backup !== 'object' || Array.isArray(backup) || backup.version !== 1) return invalid();
        const lists = {};
        for (const [key, limit] of Object.entries(RESTORE_LIMITS)) {
            const list = backup[key] === undefined ? [] : backup[key];
            if (!Array.isArray(list) || list.length > limit ||
                list.some(item => !item || typeof item !== 'object' || Array.isArray(item))) return invalid();
            lists[key] = list;
        }
        const userId = new mongoose.Types.ObjectId(req.user.id);
        const session = mongoose.transactionAsyncLocalStorage?.getStore()?.session;
        const options = session ? { session } : {};

        // Mọi bản ghi nhận ID mới: file có thể đến từ tài khoản khác, và ID cũ có thể đã tồn tại.
        const maps = { wallet: new Map(), jar: new Map(), installment: new Map(), transaction: new Map() };
        const fresh = (map, value, create = false) => {
            const id = idOf(value);
            if (!id) return null;
            if (!map.has(id) && create) map.set(id, new mongoose.Types.ObjectId());
            return map.get(id) || null;
        };
        // splitGroupId (hóa đơn chia nhỏ, đã gỡ) có thể còn trong file sao lưu cũ: bỏ qua.
        const base = (item, _id) => {
            const { __v, id, splitGroupId, ...rest } = item;
            return { ...rest, _id, userId };
        };
        for (const [key, map] of [['wallets', maps.wallet], ['jars', maps.jar], ['installments', maps.installment], ['transactions', maps.transaction]]) {
            for (const item of lists[key]) if (!fresh(map, item, true)) return invalid();
        }
        const link = (map, value) => {
            if (value === null || value === undefined || value === '') return null;
            return fresh(map, value) || undefined; // undefined = points at something missing from the file
        };

        const wallets = lists.wallets.map(item => base(item, fresh(maps.wallet, item)));
        const jars = lists.jars.map(item => base(item, fresh(maps.jar, item)));
        const installments = [];
        for (const item of lists.installments) {
            const walletId = link(maps.wallet, item.walletId);
            // Ví thanh toán đã bị xóa khỏi file: giữ khoản định kỳ, bỏ liên kết ví.
            installments.push({ ...base(item, fresh(maps.installment, item)), walletId: walletId || null });
        }
        const transactions = [];
        for (const item of lists.transactions) {
            const date = typeof item.date === 'string' ? parseTransactionDate(item.date.slice(0, 10)) : null;
            const refs = { walletId: link(maps.wallet, item.walletId), toWalletId: link(maps.wallet, item.toWalletId),
                jarId: link(maps.jar, item.jarId), installmentId: link(maps.installment, item.installmentId) };
            // A ledger entry pointing at a wallet that is not in the file cannot be balanced.
            if (!date || refs.walletId === undefined || refs.toWalletId === undefined) return invalid();
            transactions.push({ ...base(item, fresh(maps.transaction, item)), date,
                walletId: refs.walletId, toWalletId: refs.toWalletId,
                jarId: refs.jarId || null, installmentId: refs.installmentId || null,
                tags: cleanTags(item.tags) || [], note: cleanNote(item.note) || '' });
        }
        const snapshot = value => {
            if (!value || typeof value !== 'object') return value ?? null;
            const mapped = (map, id, create) => (idOf(id) ? String(fresh(map, id, create) || id) : id ?? null);
            const { splitGroupId, ...rest } = value;
            return { ...rest, id: mapped(maps.transaction, value.id, true),
                walletId: mapped(maps.wallet, value.walletId), toWalletId: mapped(maps.wallet, value.toWalletId),
                jarId: mapped(maps.jar, value.jarId), installmentId: mapped(maps.installment, value.installmentId) };
        };
        const revisions = [];
        for (const item of lists.transactionRevisions) {
            // Lịch sử của giao dịch đã xóa vẫn được giữ, gắn với một ID mới ổn định.
            const transactionId = fresh(maps.transaction, item.transactionId, true);
            if (!transactionId) return invalid();
            revisions.push({ ...base(item, new mongoose.Types.ObjectId()), transactionId, actorId: userId,
                before: snapshot(item.before), after: snapshot(item.after) });
        }
        const activities = lists.walletHistory.map(item => ({ ...base(item, new mongoose.Types.ObjectId()),
            walletId: link(maps.wallet, item.walletId) })).filter(item => item.walletId);
        const plain = key => lists[key].map(item => base(item, new mongoose.Types.ObjectId()));
        const customCategories = Array.isArray(backup.customCategories)
            ? backup.customCategories.filter(name => typeof name === 'string' && name.trim() && name.length <= 50)
                .slice(0, 100).map(name => name.trim()) : [];
        const categoryNames = new Set(lists.categories.map(item => item.name)
            .filter(name => typeof name === 'string' && name.trim() && name.length <= 50).map(name => name.trim()));
        const savedFilters = (Array.isArray(backup.savedFilters) ? backup.savedFilters : []).slice(0, 12).map(filter => {
            const criteria = cleanCriteria({ ...filter?.criteria, walletId:
                String(link(maps.wallet, filter?.criteria?.walletId) || 'all') });
            const name = typeof filter?.name === 'string' ? filter.name.trim().slice(0, 40) : '';
            return name && criteria ? { name, criteria } : null;
        }).filter(Boolean);
        // budgetSettings (ngân sách nâng cao, đã gỡ) có thể còn trong file sao lưu cũ: bỏ qua.

        for (const Model of [Transaction, TransactionRevision, WalletActivity, Budget,
            ExpectedHighSpendDay, Wallet, Jar, Installment, Category, Debt]) {
            await Model.deleteMany({ userId }, options);
        }
        const inserts = [[Wallet, wallets], [Jar, jars], [Installment, installments], [Transaction, transactions],
            [TransactionRevision, revisions], [WalletActivity, activities], [Budget, plain('budgets')],
            [ExpectedHighSpendDay, plain('expectedHighSpendDays')], [Debt, plain('debts')]];
        for (const [Model, documents] of inserts) {
            if (documents.length) await Model.insertMany(documents, { ...options, ordered: true });
        }
        for (const name of categoryNames) await Category.ensureCategorySafe(req.user.id, name);
        await User.updateOne({ _id: userId }, { $set: { customCategories } }, options);
        await FinanceSetting.findOneAndUpdate({ userId }, { $set: { savedFilters } },
            { ...options, upsert: true, runValidators: true });

        return res.json({ success: true, message: 'Đã khôi phục dữ liệu từ file sao lưu.', data: {
            wallets: wallets.length, transactions: transactions.length, jars: jars.length,
            installments: installments.length, budgets: lists.budgets.length, debts: lists.debts.length } });
    } catch (error) {
        if (transient(error)) throw error;
        // Schema validation, cast and duplicate-key failures all mean the file is not a usable backup.
        if (['ValidationError', 'CastError', 'MongoBulkWriteError', 'StrictModeError'].includes(error?.name) || error?.code === 11000) {
            return invalid();
        }
        return fail(res, 'restore_backup_failed', 'Không thể khôi phục dữ liệu. Dữ liệu hiện tại được giữ nguyên.');
    }
}));

module.exports = router;
