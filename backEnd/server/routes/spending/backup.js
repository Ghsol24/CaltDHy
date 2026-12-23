// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
// Sao lưu, khôi phục và đặt lại toàn bộ dữ liệu tài chính. Loại dữ liệu nào tham gia được khai báo ở
// utils/userData.js.
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../../utils/financialRequest');
const { FINANCIAL_DATA } = require('../../utils/userData');
const { baseDueDay } = require('../../utils/recurringSchedule');
const { cleanTags, cleanNote } = require('../../utils/transactionExtras');
const { parseTransactionDate } = require('./validation');
const { cleanCriteria } = require('./savedFilters');
const User = require('../../models/User');
const Category = require('../../models/Category');
const Installment = require('../../models/Installment');
const FinanceSetting = require('../../models/FinanceSetting');
const { logFailure } = require('../../utils/requestLog');

/** Các mục là danh sách bản ghi trong file sao lưu (bộ lọc đã lưu được xử lý riêng). */
const BACKUP_LISTS = FINANCIAL_DATA.filter(({ limit }) => limit !== null);

// Export every persisted financial record for the signed-in account, including
// archived wallets and budgets outside the month currently shown in the UI.
// financialRequest đọc mọi bảng trong cùng một snapshot: một lệnh ghi xen giữa (nạp hũ, đóng ví…) không thể làm file
// có giao dịch mà thiếu số dư hũ tương ứng, tức một file không khôi phục lại được.
router.get('/export', financialRequest(async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId).select('_id name email customCategories').lean();
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        }
        const financeSetting = await FinanceSetting.findOne({ userId }).select('-_id savedFilters').lean();
        // Lần lượt, không Promise.all: MongoDB không hỗ trợ chạy song song trong cùng một transaction.
        const lists = {};
        for (const { model, backupKey } of BACKUP_LISTS) lists[backupKey] = await model.find({ userId }).lean();

        return res.json({
            success: true,
            data: {
                version: 1,
                exportedAt: new Date().toISOString(),
                user: { id: user._id.toString(), name: user.name, email: user.email },
                customCategories: user.customCategories || [],
                ...lists,
                savedFilters: financeSetting?.savedFilters || []
            }
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] export_failed', error);
        return res.status(500).json({ success: false, message: 'Không thể sao lưu dữ liệu.' });
    }
}));

// =============================================
// POST /api/spending/restore-backup – Khôi phục từ file "Xuất JSON"
// Thay toàn bộ dữ liệu tài chính của tài khoản bằng nội dung file. Chạy trong một transaction:
// file sai ở bất kỳ đâu, hoặc tạo ra số dư không hợp lệ, thì dữ liệu hiện tại được giữ nguyên.
// =============================================
const INVALID_BACKUP = 'File sao lưu không hợp lệ hoặc không phải do CaltDHy xuất ra.';
const idOf = value => {
    const id = value && typeof value === 'object' && value._id !== undefined ? value._id : value;
    return typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id) ? id.toLowerCase() : null;
};
router.post('/restore-backup', financialRequest(async (req, res) => {
    const invalid = () => res.status(400).json({ success: false, message: INVALID_BACKUP });
    try {
        const backup = req.body?.backup;
        if (req.body?.confirm !== 'RESTORE') {
            return res.status(400).json({ success: false, message: 'Cần xác nhận trước khi khôi phục dữ liệu.' });
        }
        if (!backup || typeof backup !== 'object' || Array.isArray(backup) || backup.version !== 1) return invalid();
        const lists = {};
        for (const { backupKey, limit } of BACKUP_LISTS) {
            const list = backup[backupKey] === undefined ? [] : backup[backupKey];
            if (!Array.isArray(list) || list.length > limit ||
                list.some(item => !item || typeof item !== 'object' || Array.isArray(item))) return invalid();
            lists[backupKey] = list;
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

        // Mục trỏ tới bản ghi khác đã được nối lại ID ở trên; mục còn lại chỉ cần ID và chủ sở hữu mới.
        const relinked = { wallets, jars, installments, transactions, transactionRevisions: revisions, walletHistory: activities };
        for (const { model } of BACKUP_LISTS) await model.deleteMany({ userId }, options);
        for (const { model, backupKey } of BACKUP_LISTS) {
            if (model === Category) continue; // dựng lại theo tên ngay bên dưới, để không trùng danh mục
            const documents = relinked[backupKey] || plain(backupKey);
            // Từng lô 1.000 bản ghi: kiểm schema cả chục nghìn bản ghi một lượt làm request của người khác phải chờ
            // 3–4 giây; chia lô thì còn khoảng 0,3 giây. Vẫn cùng một transaction nên sai ở lô nào cũng hủy hết.
            for (let start = 0; start < documents.length; start += 1000) {
                await model.insertMany(documents.slice(start, start + 1000), { ...options, ordered: true });
            }
        }
        for (const name of categoryNames) await Category.ensureCategorySafe(req.user.id, name);
        await User.updateOne({ _id: userId }, { $set: { customCategories } }, options);
        await FinanceSetting.findOneAndUpdate({ userId }, { $set: { savedFilters } },
            { ...options, upsert: true, runValidators: true });

        return res.json({ success: true, message: 'Đã khôi phục dữ liệu từ file sao lưu.', data: {
            wallets: wallets.length, transactions: transactions.length, jars: jars.length,
            installments: installments.length, budgets: lists.budgets.length, debts: lists.debts.length } });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        // Schema validation, cast and duplicate-key failures all mean the file is not a usable backup.
        if (['ValidationError', 'CastError', 'MongoBulkWriteError', 'StrictModeError'].includes(error?.name) || error?.code === 11000) {
            return invalid();
        }
        logFailure('[finance] restore_backup_failed', error);
        return res.status(500).json({ success: false, message: 'Không thể khôi phục dữ liệu. Dữ liệu hiện tại được giữ nguyên.' });
    }
}));

// =============================================
// POST /api/spending/reset-data – Xóa toàn bộ giao dịch & ngân sách và đặt lại số dư Hũ, Trả góp
// Phải gửi confirm: 'RESET', như khôi phục cần 'RESTORE'. Tab mở từ bản cũ không gửi nên bị từ chối và không mất gì.
// =============================================
router.post('/reset-data', financialRequest(async (req, res) => {
    try {
        if (req.body?.confirm !== 'RESET') {
            return res.status(400).json({ success: false, message: 'Cần xác nhận trước khi đặt lại dữ liệu. Hãy tải lại trang rồi thử lại.' });
        }
        const userId = req.user.id;

        // Khoản định kỳ cũ chưa lưu ngày gốc chỉ suy ra được từ lịch sử, nên lưu lại trước khi lịch sử bị xóa.
        for (const item of await Installment.find({ userId, dueDay: null }).lean()) {
            await Installment.updateOne({ _id: item._id, userId }, { $set: { dueDay: baseDueDay(item) } });
        }

        // Xóa sổ giao dịch và đưa số dư hũ, tiến độ khoản định kỳ về 0 cùng lúc, để sổ cái luôn khớp.
        for (const { model, reset, zero } of FINANCIAL_DATA) {
            if (reset === 'delete') await model.deleteMany({ userId });
            else if (reset === 'zero') await model.updateMany({ userId }, { $set: zero });
        }

        res.json({
            success: true,
            message: 'Đã xóa toàn bộ giao dịch, ngân sách, và đặt lại số dư hũ tiết kiệm, tiến độ khoản định kỳ về 0.'
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi server khi đặt lại dữ liệu chi tiêu.' });
    }
}));

module.exports = router;
