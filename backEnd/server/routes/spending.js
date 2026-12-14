const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../utils/financialRequest');
const { protect } = require('../middleware/authMiddleware');
const Transaction = require('../models/Transaction');
const TransactionRevision = require('../models/TransactionRevision');
const WalletActivity = require('../models/WalletActivity');
const Budget = require('../models/Budget');
const Wallet = require('../models/Wallet');
const User = require('../models/User');
const Category = require('../models/Category');
const Jar = require('../models/Jar');
const Installment = require('../models/Installment');
const ExpectedHighSpendDay = require('../models/ExpectedHighSpendDay');
const FinanceSetting = require('../models/FinanceSetting');
const Debt = require('../models/Debt');
const { cleanTags, cleanNote, snapshotTags } = require('../utils/transactionExtras');
const { isValidVNDAmount } = require('../utils/money');
const { baseDueDay } = require('../utils/recurringSchedule');
const {
    isValidObjectId,
    parseTransactionDate,
    validateTransactionPayload,
    validateTransactionWallets,
    validateTransactionOwnership
} = require('./spending/validation');
const categoriesRouter = require('./spending/categories');
const budgetRouter = require('./spending/budget');

// Tất cả các routes chi tiêu đều cần đăng nhập để xác thực
router.use(protect);

// Export every persisted financial record for the signed-in account, including
// archived wallets and budgets outside the month currently shown in the UI.
router.get('/export', async (req, res) => {
    try {
        const userId = req.user.id;
        const [user, transactions, budgets, wallets, categories, jars, installments, expectedHighSpendDays, transactionRevisions, walletHistory, debts, financeSetting] = await Promise.all([
            User.findById(userId).select('_id name email customCategories').lean(),
            Transaction.find({ userId }).lean(),
            Budget.find({ userId }).lean(),
            Wallet.find({ userId }).lean(),
            Category.find({ userId }).lean(),
            Jar.find({ userId }).lean(),
            Installment.find({ userId }).lean(),
            ExpectedHighSpendDay.find({ userId }).lean(),
            TransactionRevision.find({ userId }).lean(),
            WalletActivity.find({ userId }).lean(),
            Debt.find({ userId }).lean(),
            FinanceSetting.findOne({ userId }).select('-_id savedFilters').lean()
        ]);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        }

        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            data: {
                version: 1,
                exportedAt: new Date().toISOString(),
                user: { id: user._id.toString(), name: user.name, email: user.email },
                customCategories: user.customCategories || [],
                transactions,
                budgets,
                wallets,
                categories,
                jars,
                installments,
                expectedHighSpendDays,
                transactionRevisions,
                walletHistory,
                debts,
                savedFilters: financeSetting?.savedFilters || []
            }
        });
    } catch {
        console.error('[finance] export_failed');
        return res.status(500).json({ success: false, message: 'Không thể sao lưu dữ liệu.' });
    }
});

// Acknowledged high-spend dates belong to the signed-in user and never affect balances.
router.get('/expected-days', async (req, res) => {
    try {
        const month = req.query.month;
        if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return res.status(400).json({ success: false, message: 'Tháng không hợp lệ.' });
        }
        const records = await ExpectedHighSpendDay.find({
            userId: req.user.id,
            date: { $gte: `${month}-01`, $lte: `${month}-31` }
        }).select('date -_id').lean();
        return res.json({ success: true, data: records.map((record) => record.date) });
    } catch {
        console.error('[finance] expected_days_read_failed');
        return res.status(500).json({ success: false, message: 'Không thể tải các ngày đã xác nhận.' });
    }
});

router.put('/expected-days/:date', async (req, res) => {
    try {
        const { date } = req.params;
        if (!parseTransactionDate(date) || typeof req.body?.expected !== 'boolean') {
            return res.status(400).json({ success: false, message: 'Ngày hoặc trạng thái không hợp lệ.' });
        }
        const filter = { userId: req.user.id, date };
        if (req.body.expected) {
            await ExpectedHighSpendDay.updateOne(filter, { $setOnInsert: filter }, { upsert: true });
        } else {
            await ExpectedHighSpendDay.deleteOne(filter);
        }
        return res.json({ success: true, data: { date, expected: req.body.expected } });
    } catch (error) {
        if (error?.code === 11000) return res.json({ success: true, data: { date: req.params.date, expected: true } });
        console.error('[finance] expected_days_write_failed');
        return res.status(500).json({ success: false, message: 'Không thể lưu trạng thái ngày.' });
    }
});

function transactionSnapshot(transaction) {
    const json = transaction.toJSON();
    return {
        id: json.id,
        type: json.type,
        desc: json.desc || '',
        amount: json.amount,
        category: json.category,
        date: json.date,
        walletId: json.walletId || null,
        toWalletId: json.toWalletId || null,
        fee: json.fee || 0,
        jarId: json.jarId || null,
        installmentId: json.installmentId || null,
        systemGenerated: Boolean(json.systemGenerated),
        period: json.period || null,
        tags: snapshotTags(json.tags),
        note: json.note || ''
    };
}

// before + after = update, before only = delete, after only = restore.
async function recordTransactionRevision(req, before, after) {
    const changedFields = Object.keys(before || after).filter(field => field !== 'id' &&
        (!before || !after || before[field] !== after[field]));
    if (!changedFields.length) return;
    // Mongoose's transactionAsyncLocalStorage joins the financialRequest session.
    // A failed balance check or retry rolls back both this audit and the ledger edit.
    await TransactionRevision.create({
        userId: req.user.id,
        transactionId: (before || after).id,
        action: !before ? 'restore' : after ? 'update' : 'delete',
        actorId: req.user.id,
        actorName: req.user.name,
        changedFields,
        before,
        after
    });
}

// Danh mục (routes/spending/categories.js) và ngân sách (routes/spending/budget.js).
// Gắn không kèm đường dẫn để req.baseUrl vẫn là /api/spending, và gắn trước PUT/DELETE /:id
// như thứ tự route cũ để /categories và /budget không bị route theo ID bắt mất.
router.use(categoriesRouter);
router.use(budgetRouter);

// =============================================
// GET /api/spending – Lấy danh sách giao dịch
// =============================================
router.get('/', financialRequest(async (req, res) => {
    try {
        const filter = { userId: req.user.id };

        if (req.query.walletId && isValidObjectId(req.query.walletId)) {
            filter.$or = [
                { walletId: req.query.walletId },
                { toWalletId: req.query.walletId }
            ];
        }

        // Lọc theo category
        if (req.query.category && typeof req.query.category === 'string' && req.query.category.trim()) {
            filter.category = req.query.category.trim();
        }

        // Lọc theo type
        if (req.query.type && ['income', 'expense', 'transfer'].includes(req.query.type)) {
            filter.type = req.query.type;
        }

        // Lọc theo tháng: 'YYYY-MM'
        if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
            const [year, month] = req.query.month.split('-').map(Number);
            const startOfMonth = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
            const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
            filter.date = { $gte: startOfMonth, $lte: endOfMonth };
        } else if (req.query.startDate || req.query.endDate) {
            const dateFilter = {};
            if (req.query.startDate && parseTransactionDate(req.query.startDate)) {
                dateFilter.$gte = parseTransactionDate(req.query.startDate);
            }
            if (req.query.endDate && parseTransactionDate(req.query.endDate)) {
                const endParsed = parseTransactionDate(req.query.endDate);
                endParsed.setUTCHours(23, 59, 59, 999);
                dateFilter.$lte = endParsed;
            }
            if (Object.keys(dateFilter).length > 0) {
                filter.date = dateFilter;
            }
        }

        // Tìm kiếm nâng cao: nhãn, khoảng số tiền và từ khóa trong mô tả/ghi chú/danh mục.
        if (typeof req.query.tag === 'string' && req.query.tag.trim()) {
            filter.tags = req.query.tag.trim().toLowerCase().slice(0, 30);
        }
        const amountFilter = {};
        for (const [param, operator] of [['minAmount', '$gte'], ['maxAmount', '$lte']]) {
            const raw = req.query[param];
            if (typeof raw === 'string' && /^\d{1,15}$/.test(raw)) amountFilter[operator] = Number(raw);
        }
        if (Object.keys(amountFilter).length > 0) filter.amount = amountFilter;
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const pattern = new RegExp(req.query.q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const search = [{ desc: pattern }, { note: pattern }, { category: pattern }, { tags: pattern }];
            if (filter.$or) { filter.$and = [{ $or: filter.$or }, { $or: search }]; delete filter.$or; }
            else filter.$or = search;
        }

        const page = parseInt(req.query.page, 10);
        const limit = parseInt(req.query.limit, 10);

        if (Number.isInteger(page) && page > 0 && Number.isInteger(limit) && limit > 0) {
            const skip = (page - 1) * limit;
            const transactions = await Transaction.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(Math.min(limit, 500));
            const total = await Transaction.countDocuments(filter);

            return res.json({
                success: true,
                data: transactions.map(t => t.toJSON()),
                pagination: {
                    total,
                    page,
                    limit,
                    totalPages: Math.ceil(total / limit)
                }
            });
        }

        // Tương thích ngược: trả về toàn bộ mảng dữ liệu nếu không phân trang.
        // Vẫn kèm `pagination` để response luôn cùng một hình dạng dù có phân trang hay không —
        // trước đây thiếu field này ở nhánh dưới khiến client phải tự đoán 2 kiểu response khác nhau.
        const transactions = await Transaction.find(filter).sort({ date: -1, createdAt: -1 });

        // ?range=1: client chỉ tải giao dịch theo khoảng tháng, nên cần biết sổ giao dịch bắt đầu từ
        // ngày nào (để biết đã tải hết chưa), tổng số giao dịch và người dùng đã tự ghi giao dịch
        // nào chưa (bỏ qua giao dịch hệ thống tạo), không phụ thuộc khoảng đang tải.
        let range;
        if (req.query.range === '1') {
            const userId = req.user.id;
            const [first, total, hasUserTransactions] = await Promise.all([
                Transaction.findOne({ userId }).sort({ date: 1, _id: 1 }).select('date').lean(),
                Transaction.countDocuments({ userId }),
                Transaction.exists({ userId, systemGenerated: { $ne: true } })
            ]);
            range = {
                earliestDate: first?.date ? new Date(first.date).toISOString().slice(0, 10) : null,
                total,
                hasUserTransactions: Boolean(hasUserTransactions)
            };
        }

        res.json({
            success: true,
            data: transactions.map(t => t.toJSON()),
            pagination: {
                total: transactions.length,
                page: 1,
                limit: transactions.length,
                totalPages: 1
            },
            ...(range ? { range } : {})
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi tải danh sách giao dịch.' });
    }
}));

// =============================================
// POST /api/spending – Tạo giao dịch mới
// =============================================
router.post('/', financialRequest(async (req, res) => {
    try {
        const { type, desc, amount, category, date, walletId, toWalletId, fee, jarId, installmentId } = req.body;

        const validationError = validateTransactionPayload({ type, amount, category, date });
        if (validationError) return res.status(400).json({ success: false, message: validationError });
        const tags = cleanTags(req.body.tags), note = cleanNote(req.body.note);
        if (tags === null || note === null) {
            return res.status(400).json({ success: false, message: 'Nhãn hoặc ghi chú không hợp lệ.' });
        }

        const walletError = await validateTransactionWallets({ type, walletId, toWalletId, userId: req.user.id });
        if (walletError) return res.status(400).json({ success: false, message: walletError });

        const ownershipError = await validateTransactionOwnership({ jarId, installmentId, userId: req.user.id });
        if (ownershipError) return res.status(400).json({ success: false, message: ownershipError });

        const createPayload = {
            userId: req.user.id,
            type,
            desc: typeof desc === 'string' ? desc.trim() : '',
            amount: Number(amount),
            category: category.trim(),
            date: parseTransactionDate(date),
            fee: isValidVNDAmount(fee, { allowZero: true }) ? Number(fee) : 0,
            tags, note
        };
        if (isValidObjectId(walletId)) {
            createPayload.walletId = walletId;
        } else {
            const defWallet = await Wallet.findOne({ userId: req.user.id, isDefault: true, archived: false }) || await Wallet.findOne({ userId: req.user.id, archived: false });
            if (defWallet) createPayload.walletId = defWallet._id;
        }
        if (isValidObjectId(toWalletId)) createPayload.toWalletId = toWalletId;
        if (isValidObjectId(jarId)) createPayload.jarId = jarId;
        if (isValidObjectId(installmentId)) createPayload.installmentId = installmentId;

        const newRecord = await Transaction.create(createPayload);
        // Tự động lưu category vào Category collection nếu chưa tồn tại (best-effort, không chặn response)
        await Category.ensureCategorySafe(req.user.id, createPayload.category);

        res.status(201).json({
            success: true,
            message: 'Đã lưu giao dịch!',
            data: newRecord.toJSON()
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi tạo giao dịch.' });
    }
}));

// =============================================
// POST /api/spending/import – Nhập nhiều giao dịch thu/chi vào một ví (từ CSV đã đọc ở client)
// Tất cả hoặc không gì cả: một dòng sai thì không dòng nào được ghi; financialRequest
// kiểm lại số dư sau khi ghi nên một file làm ví xuống dưới 0 cũng bị từ chối toàn bộ.
// =============================================
const IMPORT_MAX_ROWS = 500;
const importKey = (date, type, amount, desc) => [date, type, amount, String(desc || '').trim().toLowerCase()].join('|');
router.post('/import', financialRequest(async (req, res) => {
    try {
        const { walletId, rows } = req.body || {};
        const skipDuplicates = req.body?.skipDuplicates !== false;
        if (!isValidObjectId(walletId)) {
            return res.status(400).json({ success: false, message: 'Cần chọn ví để nhập giao dịch.' });
        }
        if (!Array.isArray(rows) || rows.length === 0 || rows.length > IMPORT_MAX_ROWS) {
            return res.status(400).json({ success: false, message: 'Mỗi lần nhập cần từ 1 đến 500 giao dịch.' });
        }
        const wallet = await Wallet.findOne({ _id: walletId, userId: req.user.id, archived: false });
        if (!wallet) {
            return res.status(400).json({ success: false, message: 'Ví đã chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.' });
        }

        const invalidRows = [];
        const clean = rows.map((row, index) => {
            const valid = row && typeof row === 'object' && !Array.isArray(row) &&
                ['income', 'expense'].includes(row.type) &&
                !validateTransactionPayload(row) &&
                row.category.trim().length <= 50 &&
                (row.desc === undefined || (typeof row.desc === 'string' && row.desc.length <= 200));
            if (!valid) { invalidRows.push(index + 1); return null; }
            return { type: row.type, amount: row.amount, category: row.category.trim(),
                date: row.date, desc: typeof row.desc === 'string' ? row.desc.trim() : '' };
        });
        if (invalidRows.length) {
            return res.status(400).json({ success: false, code: 'IMPORT_INVALID_ROWS',
                message: 'File có dòng không hợp lệ nên chưa nhập giao dịch nào.', invalidRows: invalidRows.slice(0, 50) });
        }

        // Trùng = cùng ví, ngày, loại, số tiền và mô tả với một giao dịch thu/chi đã có trong sổ.
        // Hai dòng giống nhau trong cùng file vẫn được giữ (hai lần mua thật trong một ngày).
        let skipped = 0;
        let accepted = clean;
        if (skipDuplicates) {
            const dates = [...new Set(clean.map(row => row.date))].map(parseTransactionDate);
            const existing = await Transaction.find({
                userId: req.user.id, walletId, type: { $in: ['income', 'expense'] }, date: { $in: dates }
            }).select('type amount desc date').lean();
            const seen = new Set(existing.map(tx => importKey(tx.date.toISOString().slice(0, 10), tx.type, tx.amount, tx.desc)));
            accepted = clean.filter(row => !seen.has(importKey(row.date, row.type, row.amount, row.desc)));
            skipped = clean.length - accepted.length;
        }

        if (accepted.length) {
            await Transaction.create(accepted.map(row => ({
                userId: req.user.id, walletId, type: row.type, amount: row.amount, fee: 0,
                category: row.category, desc: row.desc, date: parseTransactionDate(row.date)
            })), { ordered: true });
            for (const category of new Set(accepted.map(row => row.category))) {
                await Category.ensureCategorySafe(req.user.id, category);
            }
        }
        res.status(201).json({ success: true, message: 'Đã nhập giao dịch từ file.',
            data: { imported: accepted.length, skipped } });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi nhập giao dịch.' });
    }
}));

// =============================================
// GET /api/spending/:id/history - Lịch sử sửa/xóa, kể cả giao dịch đã xóa
// =============================================
router.get('/:id/history', financialRequest(async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'ID giao dịch không hợp lệ.' });
        }
        const rawPage = req.query.page === undefined ? '1' : req.query.page;
        const rawLimit = req.query.limit === undefined ? '20' : req.query.limit;
        if (typeof rawPage !== 'string' || !/^[1-9]\d*$/.test(rawPage) ||
            typeof rawLimit !== 'string' || !/^[1-9]\d*$/.test(rawLimit) ||
            !Number.isSafeInteger(Number(rawPage)) || !Number.isSafeInteger(Number(rawLimit))) {
            return res.status(400).json({ success: false, message: 'Tham số phân trang không hợp lệ.' });
        }
        const page = Number(rawPage), limit = Math.min(Number(rawLimit), 100);
        const skip = (page - 1) * limit;
        if (!Number.isSafeInteger(skip)) {
            return res.status(400).json({ success: false, message: 'Tham số phân trang không hợp lệ.' });
        }
        const filter = { userId: req.user.id, transactionId: id };
        const transaction = await Transaction.exists({ _id: id, userId: req.user.id });
        const total = await TransactionRevision.countDocuments(filter);
        const revisions = await TransactionRevision.find(filter)
            .sort({ occurredAt: -1, _id: -1 }).skip(skip).limit(limit);
        if (!transaction && !total) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy giao dịch hoặc lịch sử thay đổi.' });
        }
        return res.json({ success: true, data: revisions.map(revision => revision.toJSON()),
            pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] history_failed');
        return res.status(500).json({ success: false, message: 'Không thể tải lịch sử thay đổi giao dịch.' });
    }
}));

// =============================================
// PUT /api/spending/:id - Chỉnh sửa một giao dịch
// =============================================
router.put('/:id', financialRequest(async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'ID giao dịch không hợp lệ.' });
        }

        const currentTx = await Transaction.findOne({ _id: id, userId: req.user.id });
        if (!currentTx) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy giao dịch hoặc bạn không có quyền chỉnh sửa.' });
        }

        // Giao dịch được sinh tự động bởi Hũ/Khoản định kỳ (jarId/installmentId) có
        // side-effect riêng trên Jar.current / Installment.totalPaid+history+nextDueDate
        // mà route chung này không biết để đồng bộ lại. Sửa thẳng ở đây sẽ làm lệch số
        // tiền thật giữa Transaction và Jar/Installment. Chặn tại đây, hướng user quay về
        // đúng trang quản lý (rút hũ để hoàn tác nạp/rút, sửa trực tiếp ở trang Khoản định kỳ).
        if (currentTx.jarId || currentTx.systemGenerated) {
            return res.status(400).json({
                success: false,
                message: 'Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút "Rút" để hoàn tác thay vì sửa trực tiếp ở đây.'
            });
        }
        if (currentTx.installmentId) {
            return res.status(400).json({
                success: false,
                message: 'Giao dịch này thuộc về một Khoản định kỳ. Vào trang Khoản định kỳ để chỉnh sửa thay vì sửa trực tiếp ở đây.'
            });
        }

        const { type, desc, amount, category, date, walletId, toWalletId, fee, jarId, installmentId } = req.body;
        const validationError = validateTransactionPayload(
            { type, amount, category, date },
            { unchangedDate: currentTx.toJSON().date }
        );
        if (validationError) return res.status(400).json({ success: false, message: validationError });

        const effectiveType = type || currentTx.type;
        const effectiveWalletId = walletId !== undefined ? walletId : currentTx.walletId;
        const effectiveToWalletId = toWalletId !== undefined ? toWalletId : currentTx.toWalletId;

        const walletError = await validateTransactionWallets({
            type: effectiveType,
            walletId: effectiveWalletId,
            toWalletId: effectiveToWalletId,
            userId: req.user.id
        });
        if (walletError) return res.status(400).json({ success: false, message: walletError });

        const ownershipError = await validateTransactionOwnership({ jarId, installmentId, userId: req.user.id });
        if (ownershipError) return res.status(400).json({ success: false, message: ownershipError });

        const updatePayload = {
            type,
            desc: typeof desc === 'string' ? desc.trim() : '',
            amount: Number(amount),
            category: category.trim(),
            date: parseTransactionDate(date)
        };
        // Nhãn/ghi chú chỉ đổi khi client gửi lên, để client cũ không vô tình xóa chúng.
        for (const [field, clean] of [['tags', cleanTags], ['note', cleanNote]]) {
            if (req.body[field] === undefined) continue;
            const value = clean(req.body[field]);
            if (value === null) return res.status(400).json({ success: false, message: 'Nhãn hoặc ghi chú không hợp lệ.' });
            updatePayload[field] = value;
        }
        if (fee !== undefined) {
            updatePayload.fee = isValidVNDAmount(fee, { allowZero: true }) ? Number(fee) : 0;
        }
        if (walletId !== undefined) {
            if (isValidObjectId(walletId)) {
                updatePayload.walletId = walletId;
            } else {
                const defWallet = await Wallet.findOne({ userId: req.user.id, isDefault: true, archived: false }) || await Wallet.findOne({ userId: req.user.id, archived: false });
                if (defWallet) updatePayload.walletId = defWallet._id;
            }
        }
        if (toWalletId !== undefined) {
            updatePayload.toWalletId = isValidObjectId(toWalletId) ? toWalletId : null;
        } else if (effectiveType !== 'transfer' && currentTx.toWalletId) {
            // Đổi từ transfer sang income/expense nhưng client không gửi lại toWalletId
            // -> dọn sạch field cũ, tránh sót dữ liệu "ma" không còn ý nghĩa với type mới.
            updatePayload.toWalletId = null;
        }
        if (jarId !== undefined) {
            updatePayload.jarId = isValidObjectId(jarId) ? jarId : null;
        }
        if (installmentId !== undefined) {
            updatePayload.installmentId = isValidObjectId(installmentId) ? installmentId : null;
        }

        const before = transactionSnapshot(currentTx);
        const updated = await Transaction.findOneAndUpdate(
            { _id: id, userId: req.user.id },
            updatePayload,
            { returnDocument: 'after', runValidators: true }
        );

        await recordTransactionRevision(req, before, transactionSnapshot(updated));

        res.json({ success: true, message: 'Đã cập nhật giao dịch!', data: updated.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi cập nhật giao dịch.' });
    }
}));

// =============================================
// DELETE /api/spending/:id - Xóa giao dịch theo ID
// =============================================
router.delete('/:id', financialRequest(async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'ID giao dịch không hợp lệ.' });
        }

        const existing = await Transaction.findOne({ _id: id, userId: req.user.id });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy giao dịch hoặc bạn không có quyền xóa.'
            });
        }

        // Xem chú thích ở PUT /:id — cùng lý do, chặn xóa trực tiếp giao dịch
        // do Hũ/Khoản định kỳ sinh ra để tránh lệch số dư "ma".
        if (existing.jarId || existing.systemGenerated) {
            return res.status(400).json({
                success: false,
                message: 'Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút "Rút" để hoàn tác thay vì xóa trực tiếp ở đây.'
            });
        }
        if (existing.installmentId) {
            return res.status(400).json({
                success: false,
                message: 'Giao dịch này thuộc về một Khoản định kỳ. Vào trang Khoản định kỳ để chỉnh sửa thay vì xóa trực tiếp ở đây.'
            });
        }

        await recordTransactionRevision(req, transactionSnapshot(existing), null);
        await Transaction.deleteOne({ _id: id, userId: req.user.id });

        res.json({
            success: true,
            message: 'Đã xóa giao dịch thành công!'
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi xóa giao dịch.' });
    }
}));

// =============================================
// POST /api/spending/:id/restore - Khôi phục giao dịch đã xóa
// =============================================
// Dựng lại từ bản chụp trong nhật ký xóa gần nhất và giữ nguyên ID, để lịch sử chỉnh sửa
// trước đó vẫn gắn với giao dịch. Ngày cũ được giữ nguyên: đây là hoàn tác, không phải ghi mới.
router.post('/:id/restore', financialRequest(async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'ID giao dịch không hợp lệ.' });
        }
        if (await Transaction.exists({ _id: id, userId: req.user.id })) {
            return res.status(409).json({ success: false, message: 'Giao dịch này vẫn còn trong sổ, không cần khôi phục.' });
        }

        const latest = await TransactionRevision.findOne({ userId: req.user.id, transactionId: id })
            .sort({ occurredAt: -1, _id: -1 });
        if (!latest || latest.action !== 'delete' || !latest.before) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy giao dịch đã xóa để khôi phục.' });
        }
        const snapshot = latest.before.toObject();
        // Xóa đã bị chặn cho các giao dịch này; kiểm tra lại để không dựng lại side-effect của Hũ/Định kỳ.
        if (snapshot.jarId || snapshot.installmentId || snapshot.systemGenerated) {
            return res.status(400).json({ success: false, message: 'Không thể khôi phục giao dịch của Hũ hoặc Khoản định kỳ tại đây.' });
        }
        const date = parseTransactionDate(snapshot.date);
        if (!date) {
            return res.status(409).json({ success: false, message: 'Lỗi khi khôi phục giao dịch.' });
        }
        const walletError = await validateTransactionWallets({
            type: snapshot.type, walletId: snapshot.walletId, toWalletId: snapshot.toWalletId, userId: req.user.id
        });
        if (walletError) {
            return res.status(409).json({ success: false, message: 'Không thể khôi phục vì ví của giao dịch đã đóng hoặc không còn tồn tại.' });
        }

        const restored = await Transaction.create({
            _id: id,
            userId: req.user.id,
            type: snapshot.type,
            desc: snapshot.desc || '',
            amount: snapshot.amount,
            category: snapshot.category,
            date,
            walletId: snapshot.walletId || null,
            toWalletId: snapshot.toWalletId || null,
            fee: snapshot.fee || 0,
            tags: cleanTags(String(snapshot.tags || '').split(',')) || [],
            note: cleanNote(snapshot.note) || '',
            ...(typeof snapshot.period === 'string' ? { period: snapshot.period } : {})
        });
        await Category.ensureCategorySafe(req.user.id, restored.category);
        await recordTransactionRevision(req, null, transactionSnapshot(restored));

        res.json({ success: true, message: 'Đã khôi phục giao dịch!', data: restored.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi khôi phục giao dịch.' });
    }
}));

// =============================================
// POST /api/spending/reset-data – Xóa toàn bộ giao dịch & ngân sách và đặt lại số dư Hũ, Trả góp
// =============================================
router.post('/reset-data', financialRequest(async (req, res) => {
    try {
        const userId = req.user.id;

        // 1. Xóa sạch giao dịch, ngân sách và ngày chi tiêu được đánh dấu của user hiện tại
        await Transaction.deleteMany({ userId });
        await TransactionRevision.deleteMany({ userId });
        await WalletActivity.deleteMany({ userId });
        await Budget.deleteMany({ userId });
        await ExpectedHighSpendDay.deleteMany({ userId });

        // 2. Đặt lại số dư Hũ tiết kiệm và tiến độ Trả góp định kỳ về 0 để bảo toàn tính nhất quán sổ cái
        const canRunExtraModelOps = (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) || (Jar.updateMany !== mongoose.Model.updateMany);
        if (canRunExtraModelOps) {
            await Jar.updateMany({ userId }, { $set: { current: 0, history: [] } });
            // Khoản cũ chưa lưu ngày gốc chỉ suy ra được từ lịch sử, nên lưu lại trước khi lịch sử bị xóa.
            for (const item of await Installment.find({ userId, dueDay: null }).lean()) {
                await Installment.updateOne({ _id: item._id, userId }, { $set: { dueDay: baseDueDay(item) } });
            }
            await Installment.updateMany({ userId }, { $set: { totalPaid: 0, paidMonths: 0, history: [] } });
        }

        res.json({
            success: true,
            message: 'Đã xóa toàn bộ giao dịch, ngân sách, và đặt lại số dư hũ tiết kiệm, tiến độ khoản định kỳ về 0.'
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi server khi đặt lại dữ liệu chi tiêu.' });
    }
}));

module.exports = router;
// Dùng chung với routes/spendingExtras.js để hóa đơn chia nhỏ tuân theo đúng luật của giao dịch thường.
module.exports.helpers = { isValidObjectId, parseTransactionDate };
