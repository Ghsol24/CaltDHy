// Sổ giao dịch: xem, thêm, sửa, xóa, khôi phục và lịch sử thay đổi. Các phần khác của /api/spending nằm
// trong routes/spending/ và được gắn vào đây.
const express = require('express');
const router = express.Router();
const { financialRequest } = require('../utils/financialRequest');
const { protect } = require('../middleware/authMiddleware');
const Transaction = require('../models/Transaction');
const TransactionRevision = require('../models/TransactionRevision');
const Wallet = require('../models/Wallet');
const Category = require('../models/Category');
const { cleanTags, cleanNote } = require('../utils/transactionExtras');
const { transactionSnapshot, recordTransactionRevision } = require('../utils/transactionRevision');
const { isValidVNDAmount } = require('../utils/money');
const {
    MAX_CATEGORIES,
    isValidObjectId,
    parseTransactionDate,
    validateTransactionPayload,
    validateTransactionWallets,
    validateTransactionOwnership
} = require('./spending/validation');
const { logFailure } = require('../utils/requestLog');

// Khoản do tính năng khác tạo ra: sửa hay xóa ở đây sẽ lệch với hũ, khoản định kỳ hoặc ví của nó.
// Mỗi câu nằm trong `message:` để tests/i18n.test.js kiểm được bản dịch.
const MANAGED_MESSAGES = {
    jar: {
        edit: { message: 'Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút "Rút" để hoàn tác thay vì sửa trực tiếp ở đây.' },
        delete: { message: 'Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút "Rút" để hoàn tác thay vì xóa trực tiếp ở đây.' }
    },
    // Tên mục trong menu ⋮ phải khớp nhãn ở trang Khoản định kỳ (frontEnd-react/src/features/plan/planCopy.js, undoLatest).
    installment: {
        expense: { message: 'Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần trả gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn "Hoàn tác lần trả gần nhất".' },
        income: { message: 'Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần nhận gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn "Hoàn tác lần nhận gần nhất".' }
    },
    settlement: { message: 'Đây là khoản chuyển số dư khi đóng ví nên không thể sửa hoặc xóa.' },
    system: { message: 'Giao dịch này do ứng dụng tự tạo nên không thể sửa hoặc xóa.' }
};
/**
 * Lý do không sửa/xóa được, hoặc null. Xét liên kết trước `systemGenerated`: khoản của hũ và khoản định kỳ cũng luôn
 * bật cờ đó (models/Transaction.js). Không còn liên kết nào mà chuyển giữa hai ví là khoản tất toán khi đóng ví
 * (routes/wallets.js); còn lại là khoản nạp/rút của một hũ đã xóa.
 * @param {any} tx
 * @param {'edit' | 'delete'} action
 */
function managedMessage(tx, action) {
    if (tx.jarId) return MANAGED_MESSAGES.jar[action].message;
    if (tx.installmentId) return MANAGED_MESSAGES.installment[tx.type === 'income' ? 'income' : 'expense'].message;
    if (!tx.systemGenerated) return null;
    return (tx.type === 'transfer' && tx.walletId && tx.toWalletId ? MANAGED_MESSAGES.settlement : MANAGED_MESSAGES.system).message;
}

// Tất cả các routes chi tiêu đều cần đăng nhập để xác thực
router.use(protect);

// Gắn không kèm đường dẫn để req.baseUrl vẫn là /api/spending (financialRequest dựa vào nó), và gắn trước
// các route /:id bên dưới để /categories, /budget, /saved-filters... không bị hiểu thành ID giao dịch.
router.use(require('./spending/savedFilters'));
router.use(require('./spending/backup'));
router.use(require('./spending/expectedDays'));
router.use(require('./spending/importCsv'));
router.use(require('./spending/categories'));
router.use(require('./spending/budget'));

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
        // Chặn mức tối đa ngay từ đầu để vị trí bắt đầu, số bản ghi và tổng trang cùng tính theo một con số (P3-13).
        const limit = Math.min(parseInt(req.query.limit, 10), 500);

        if (Number.isInteger(page) && page > 0 && Number.isInteger(limit) && limit > 0) {
            const skip = (page - 1) * limit;
            const transactions = await Transaction.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(limit);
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
            // Lần lượt, không Promise.all: MongoDB không hỗ trợ chạy song song trong cùng một transaction.
            const first = await Transaction.findOne({ userId }).sort({ date: 1, _id: 1 }).select('date').lean();
            const total = await Transaction.countDocuments({ userId });
            const hasUserTransactions = await Transaction.exists({ userId, systemGenerated: { $ne: true } });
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
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi tải danh sách giao dịch.' });
    }
}));

// =============================================
// POST /api/spending – Tạo giao dịch mới
// =============================================
router.post('/', financialRequest(async (req, res) => {
    try {
        const { type, desc, amount, category, date, walletId, toWalletId, fee, jarId, installmentId } = req.body;

        const validationError = validateTransactionPayload({ type, amount, category, date, desc });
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

        // Category là danh sách danh mục chi tiêu: danh mục của khoản thu/chuyển tiền không thuộc về nó (P1-1).
        if (type === 'expense' && !await Category.ensureCategories(req.user.id, [createPayload.category], MAX_CATEGORIES)) {
            return res.status(400).json({ success: false, message: 'Tối đa 100 danh mục. Hãy xóa bớt danh mục không dùng trước khi thêm.' });
        }
        const newRecord = await Transaction.create(createPayload);

        res.status(201).json({
            success: true,
            message: 'Đã lưu giao dịch!',
            data: newRecord.toJSON()
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi tạo giao dịch.' });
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
        logFailure('[finance] history_failed', error);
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
        const managed = managedMessage(currentTx, 'edit');
        if (managed) return res.status(400).json({ success: false, message: managed });

        // Client gửi updatedAt của bản nó đang sửa: khác bản trên server nghĩa là thiết bị khác vừa sửa, và lưu đè sẽ
        // làm mất thay đổi đó (P2-10). Client cũ không gửi thì vẫn lưu như trước.
        const { expectedUpdatedAt } = req.body;
        if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
            const expected = typeof expectedUpdatedAt === 'string' ? Date.parse(expectedUpdatedAt) : NaN;
            if (Number.isNaN(expected)) return res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ.' });
            if (expected !== currentTx.updatedAt?.getTime()) {
                return res.status(409).json({ success: false, code: 'TRANSACTION_CHANGED',
                    message: 'Giao dịch vừa được sửa ở nơi khác. Hãy mở lại để xem bản mới.' });
            }
        }

        const { type, desc, amount, category, date, walletId, toWalletId, fee, jarId, installmentId } = req.body;
        const validationError = validateTransactionPayload(
            { type, amount, category, date, desc },
            { unchanged: currentTx.toJSON() }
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
        logFailure('[finance] route_failed', error);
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
        const managed = managedMessage(existing, 'delete');
        if (managed) return res.status(400).json({ success: false, message: managed });

        await recordTransactionRevision(req, transactionSnapshot(existing), null);
        await Transaction.deleteOne({ _id: id, userId: req.user.id });

        res.json({
            success: true,
            message: 'Đã xóa giao dịch thành công!'
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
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
        if (restored.type === 'expense') await Category.ensureCategorySafe(req.user.id, restored.category);
        await recordTransactionRevision(req, null, transactionSnapshot(restored));

        res.json({ success: true, message: 'Đã khôi phục giao dịch!', data: restored.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi khôi phục giao dịch.' });
    }
}));

module.exports = router;
