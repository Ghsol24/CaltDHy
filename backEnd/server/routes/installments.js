// Trả góp và hoá đơn định kỳ: /api/jars/installments… Router con của routes/jars.js, gắn sau
// router.use(protect) nên mọi route ở đây đã xác thực. Gắn không kèm đường dẫn: req.baseUrl vẫn
// là /api/jars như trước khi tách (financialRequest dùng nó cho khoá idempotency).
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../utils/financialRequest');
const Installment = require('../models/Installment');
const Transaction = require('../models/Transaction');
const Wallet = require('../models/Wallet');
const Category = require('../models/Category');
const User = require('../models/User');
const Budget = require('../models/Budget');
const { runWithTransaction } = require('../utils/mongoTransaction');
const { isValidVNDAmount } = require('../utils/money');
const { getVietnamTodayString, nowAsVietnamDateAnchor, isValidDateString } = require('../utils/localDate');

const RECURRING_TYPES = ['expense', 'income'];
const recurringDesc = (type, name) => `${type === 'income' ? 'Thu nhập định kỳ' : 'Thanh toán định kỳ'}: ${name}`;

const isValidObjectId = (id) => (typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id)) || id instanceof mongoose.Types.ObjectId;

/* =============================================
   INSTALLMENTS (TRẢ GÓP & HÓA ĐƠN ĐỊNH KỲ)
   ============================================= */

// GET /api/jars/installments — Lấy tất cả khoản định kỳ của user
router.get('/installments', financialRequest(async (req, res) => {
    try {
        const items = await Installment.find({ userId: req.user.id }).sort({ nextDueDate: 1 });
        res.json({ success: true, data: items.map(i => i.toJSON()) });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi lấy danh sách trả góp.' });
    }
}));

// POST /api/jars/installments — Tạo khoản định kỳ mới (Điểm 7: bắt buộc category)
router.post('/installments', financialRequest(async (req, res) => {
    try {
        const { name, icon, amount, cycle, nextDueDate, endDate, category, walletId } = req.body;
        const type = req.body.type === undefined ? 'expense' : req.body.type;

        if (!name || !amount || !cycle || !nextDueDate) {
            return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin bắt buộc.' });
        }
        if (!RECURRING_TYPES.includes(type)) {
            return res.status(400).json({ success: false, message: 'Loại khoản định kỳ không hợp lệ.' });
        }
        if (!category || typeof category !== 'string' || !category.trim()) {
            return res.status(400).json({ success: false, message: 'Danh mục khoản định kỳ không được để trống.' });
        }
        if (!['monthly', 'quarterly', 'yearly'].includes(cycle)) {
            return res.status(400).json({ success: false, message: 'Chu kỳ không hợp lệ.' });
        }
        if (!isValidVNDAmount(amount)) {
            return res.status(400).json({ success: false, message: 'Số tiền phải là số nguyên lớn hơn 0.' });
        }
        if (!isValidDateString(nextDueDate)) {
            return res.status(400).json({ success: false, message: 'Định dạng ngày không hợp lệ (YYYY-MM-DD).' });
        }
        if (endDate !== undefined && endDate !== null && !isValidDateString(endDate)) {
            return res.status(400).json({ success: false, message: 'Ngày kết thúc không hợp lệ.' });
        }
        if (endDate && endDate < nextDueDate) {
            return res.status(400).json({ success: false, message: 'Ngày kết thúc phải từ ngày đến hạn đầu tiên trở đi.' });
        }

        const itemPayload = {
            userId: req.user.id,
            type,
            name: name.trim(),
            category: category.trim(),
            icon: icon || '💳',
            amount: Number(amount),
            cycle,
            nextDueDate,
            endDate: endDate ?? null,
            active: true,
            totalPaid: 0
        };
        if (isValidObjectId(walletId)) {
            itemPayload.walletId = walletId;
        }

        const item = await Installment.create(itemPayload);

        // Tự động đảm bảo category có trong collection Category của user (best-effort, không chặn response)
        await Category.ensureCategorySafe(req.user.id, category);

        res.status(201).json({ success: true, message: 'Đã thêm khoản định kỳ!', data: item.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi tạo khoản định kỳ.' });
    }
}));

// PUT /api/jars/installments/:id — Sửa khoản định kỳ (Điểm 6: cho phép cập nhật category)
router.put('/installments/:id', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID khoản định kỳ không hợp lệ.' });
        }

        const item = await Installment.findOne({ _id: req.params.id, userId: req.user.id });
        if (!item) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy khoản định kỳ.' });
        }

        const oldCategory = item.category;
        const oldName = item.name;
        const oldWalletId = item.walletId;

        const { name, icon, amount, cycle, nextDueDate, endDate, category, walletId } = req.body;
        const itemType = item.type === 'income' ? 'income' : 'expense';
        // Đổi loại sau khi đã có kỳ được ghi sẽ biến chi thành thu trong sổ cái.
        if (req.body.type !== undefined && req.body.type !== itemType) {
            return res.status(400).json({ success: false, message: 'Không thể đổi loại của khoản định kỳ đã tạo.' });
        }
        if (endDate !== undefined) {
            if (endDate !== null && !isValidDateString(endDate)) {
                return res.status(400).json({ success: false, message: 'Ngày kết thúc không hợp lệ.' });
            }
            if (endDate) {
                // A shorter term can end before the next due date, but never erase
                // a period that has already been paid and recorded in the ledger.
                const latestPaid = await Transaction.findOne({
                    userId: req.user.id, installmentId: item._id, period: { $type: 'string' }
                }).sort({ period: -1 }).select('period').lean();
                if (latestPaid?.period && endDate < latestPaid.period) {
                    return res.status(400).json({ success: false, message: 'Ngày kết thúc không được trước kỳ đã thanh toán.' });
                }
            }
            item.endDate = endDate;
        }
        if (name !== undefined) {
            if (!name.trim()) return res.status(400).json({ success: false, message: 'Tên không được để trống.' });
            item.name = name.trim();
        }
        if (icon !== undefined) item.icon = icon;
        if (amount !== undefined) {
            if (!isValidVNDAmount(amount)) return res.status(400).json({ success: false, message: 'Số tiền phải là số nguyên lớn hơn 0.' });
            item.amount = Number(amount);
        }
        if (cycle !== undefined) {
            if (!['monthly', 'quarterly', 'yearly'].includes(cycle)) {
                return res.status(400).json({ success: false, message: 'Chu kỳ không hợp lệ.' });
            }
            item.cycle = cycle;
        }
        if (nextDueDate !== undefined) {
            if (!isValidDateString(nextDueDate)) {
                return res.status(400).json({ success: false, message: 'Định dạng ngày không hợp lệ (YYYY-MM-DD).' });
            }
            item.nextDueDate = nextDueDate;
        }
        if (category !== undefined) {
            if (!category.trim()) return res.status(400).json({ success: false, message: 'Danh mục không được để trống.' });
            item.category = category.trim();
            await Category.ensureCategorySafe(req.user.id, category);
        }
        if (walletId !== undefined) {
            item.walletId = isValidObjectId(walletId) ? walletId : null;
        }

        const scheduleChanged = endDate !== undefined || nextDueDate !== undefined;
        const hasPayablePeriod = isValidDateString(item.nextDueDate) &&
            (!item.endDate || item.nextDueDate <= item.endDate);
        if (scheduleChanged && hasPayablePeriod && oldWalletId) {
            const archivedWallet = await Wallet.exists({
                _id: oldWalletId, userId: req.user.id, archived: true
            });
            if (archivedWallet && (!item.walletId || String(item.walletId) === String(oldWalletId))) {
                return res.status(400).json({
                    success: false,
                    message: 'Cần chọn ví đang hoạt động khi mở lại khoản định kỳ.'
                });
            }
        }

        await item.save();

        // 1. Nếu thay đổi category: Cập nhật toàn bộ giao dịch đã sinh từ khoản định kỳ này
        if (category !== undefined && category.trim() !== oldCategory) {
            const newCategory = category.trim();
            await Transaction.updateMany(
                { installmentId: item._id, userId: req.user.id },
                { $set: { category: newCategory } }
            );

            // Dọn dẹp danh mục cũ nếu không còn giao dịch, khoản định kỳ hoặc ngân sách nào sử dụng
            try {
                const isUsedInTx = await Transaction.exists({ userId: req.user.id, category: oldCategory });
                const isUsedInInst = await Installment.exists({ userId: req.user.id, category: oldCategory });
                const isUsedInBudget = await Budget.exists({ userId: req.user.id, category: oldCategory });
                if (!isUsedInTx && !isUsedInInst && !isUsedInBudget) {
                    await Category.deleteOne({ userId: req.user.id, nameLower: oldCategory.toLowerCase() });
                    await User.updateOne(
                        { _id: req.user.id },
                        { $pull: { customCategories: oldCategory } }
                    );
                }
            } catch (cleanupErr) {
                throw cleanupErr;
            }
        }

        // 2. Nếu thay đổi name: Cập nhật desc cho các giao dịch liên quan
        if (name !== undefined && name.trim() !== oldName) {
            const newName = name.trim();
            await Transaction.updateMany(
                { installmentId: item._id, userId: req.user.id, desc: recurringDesc(itemType, oldName) },
                { $set: { desc: recurringDesc(itemType, newName) } }
            );
        }

        res.json({ success: true, message: 'Đã cập nhật khoản định kỳ!', data: item.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi cập nhật khoản định kỳ.' });
    }
}));

function advanceNextDueDate(dateStr, cycle) {
    if (!dateStr || typeof dateStr !== 'string') return dateStr;
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);

    let targetYear = year;
    let targetMonth = month;
    if (cycle === 'monthly') {
        targetMonth = month + 1;
        if (targetMonth > 11) {
            targetYear += Math.floor(targetMonth / 12);
            targetMonth = targetMonth % 12;
        }
    } else if (cycle === 'quarterly') {
        targetMonth = month + 3;
        if (targetMonth > 11) {
            targetYear += Math.floor(targetMonth / 12);
            targetMonth = targetMonth % 12;
        }
    } else if (cycle === 'yearly') {
        targetYear += 1;
    }

    const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const targetDay = Math.min(day, daysInTargetMonth);

    const pad = n => String(n).padStart(2, '0');
    return `${targetYear}-${pad(targetMonth + 1)}-${pad(targetDay)}`;
}

// PATCH /api/jars/installments/:id/pay — Đánh dấu "Đã trả kỳ này" (Bọc transaction, tự động sinh Transaction Expense)
router.patch('/installments/:id/pay', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID khoản định kỳ không hợp lệ.' });
        }

        const { walletId, period } = req.body || {};

        const updatedItem = await runWithTransaction(async (session) => {
            // 1. CHECKS
            const queryItem = Installment.findOne({ _id: req.params.id, userId: req.user.id });
            if (session) queryItem.session(session);
            const item = await queryItem;

            if (!item) {
                const err = new Error('INSTALLMENT_NOT_FOUND');
                err.status = 404;
                throw err;
            }

            if (!item.active || typeof period !== 'string' || period !== item.nextDueDate) {
                const err = new Error('Kỳ thanh toán đã thay đổi hoặc khoản định kỳ đã tắt.');
                err.status = 409;
                throw err;
            }
            if (!isValidDateString(period) || (item.endDate && period > item.endDate)) {
                const err = new Error('INSTALLMENT_TERM_ENDED');
                err.status = 409;
                throw err;
            }
            // Editing the due date backwards must not charge an already paid period.
            if (await Transaction.exists({ userId: req.user.id, installmentId: item._id, period })) {
                const err = new Error('PERIOD_ALREADY_PAID'); err.status = 409; throw err;
            }

            let payWallet = null;
            if (walletId) {
                // Đã truyền walletId tường minh -> phải hợp lệ, không âm thầm fallback
                // sang ví khác nếu sai (tránh trừ nhầm ví mà người dùng không hay biết).
                if (!isValidObjectId(walletId)) {
                    const err = new Error('INVALID_WALLET_ID');
                    err.status = 400;
                    throw err;
                }
                const queryW = Wallet.findOne({ _id: walletId, userId: req.user.id, archived: false });
                if (session) queryW.session(session);
                payWallet = await queryW;
                if (!payWallet) {
                    const err = new Error('WALLET_NOT_FOUND');
                    err.status = 400;
                    throw err;
                }
            } else if (item.walletId) {
                const queryItemW = Wallet.findOne({ _id: item.walletId, userId: req.user.id, archived: false });
                if (session) queryItemW.session(session);
                payWallet = await queryItemW;
                // A stale, archived or foreign stored link must never charge another wallet.
                if (!payWallet) {
                    const err = new Error('WALLET_NOT_FOUND'); err.status = 400; throw err;
                }
            }

            if (!payWallet) {
                // Không tìm thấy ví chỉ định -> fallback về ví mặc định hoặc ví bất kỳ
                const queryDef = Wallet.findOne({ userId: req.user.id, isDefault: true, archived: false });
                if (session) queryDef.session(session);
                payWallet = await queryDef;

                if (!payWallet) {
                    const queryAny = Wallet.findOne({ userId: req.user.id, archived: false });
                    if (session) queryAny.session(session);
                    payWallet = await queryAny;
                }
            }

            // 2. EFFECTS
            if (!payWallet) {
                const err = new Error('WALLET_NOT_FOUND'); err.status = 400; throw err;
            }
            const prevDueDate = item.nextDueDate;
            const nextDate = advanceNextDueDate(item.nextDueDate, item.cycle);

            const todayDate = getVietnamTodayString();
            const historyEntry = {
                amount: item.amount,
                paidDate: todayDate,
                cycleDate: prevDueDate,
                createdAt: new Date()
            };

            if (!Array.isArray(item.history)) item.history = [];
            item.history.unshift(historyEntry);
            if (item.history.length > 200) item.history = item.history.slice(0, 200);

            item.nextDueDate = nextDate;
            item.totalPaid = (item.totalPaid || 0) + item.amount;
            await item.save(session ? { session } : {});

            // Sinh Transaction cùng loại với khoản định kỳ: chi (tiền rời ví) hoặc thu (tiền mới vào ví).
            const itemType = item.type === 'income' ? 'income' : 'expense';
            const txPayload = {
                userId: req.user.id,
                type: itemType,
                desc: recurringDesc(itemType, item.name),
                amount: item.amount,
                category: item.category || (itemType === 'income' ? 'Salary' : 'Housing & Bills'),
                date: nowAsVietnamDateAnchor(),
                walletId: payWallet ? payWallet._id : null,
                installmentId: item._id,
                period: prevDueDate,
                systemGenerated: true
            };
            if (session) {
                await Transaction.create([txPayload], { session });
            } else {
                await Transaction.create(txPayload);
            }

            return item;
        });

        res.json({
            success: true,
            message: updatedItem.type === 'income'
                ? 'Đã đánh dấu đã nhận và ghi nhận thu nhập!'
                : 'Đã đánh dấu thanh toán và ghi nhận chi tiêu!',
            data: updatedItem.toJSON()
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        if (error.message === 'INSTALLMENT_NOT_FOUND') {
            return res.status(404).json({ success: false, message: 'Không tìm thấy khoản định kỳ.' });
        }
        if (error.message === 'INVALID_WALLET_ID' || error.message === 'WALLET_NOT_FOUND') {
            return res.status(400).json({ success: false, message: 'Ví thanh toán đã chọn không tồn tại hoặc không hợp lệ.' });
        }
        if (error.message === 'INSTALLMENT_TERM_ENDED') {
            return res.status(409).json({ success: false, message: 'Khoản định kỳ đã hết hạn.' });
        }
        console.error('[finance] route_failed');
        res.status(error.status || 500).json({ success: false, message: 'Lỗi khi cập nhật kỳ thanh toán.' });
    }
}));

// PATCH /api/jars/installments/:id/toggle — Bật/tắt theo dõi khoản định kỳ
router.patch('/installments/:id/toggle', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID khoản định kỳ không hợp lệ.' });
        }
        const item = await Installment.findOne({ _id: req.params.id, userId: req.user.id });
        if (!item) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy khoản định kỳ.' });
        }
        item.active = !item.active;
        await item.save();
        res.json({ success: true, data: item.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi cập nhật trạng thái.' });
    }
}));

// DELETE /api/jars/installments/:id — Xóa khoản định kỳ và dọn dẹp các giao dịch liên quan
router.delete('/installments/:id', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID khoản định kỳ không hợp lệ.' });
        }
        const deleted = await Installment.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
        if (!deleted) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy khoản định kỳ.' });
        }

        // Retain historical identity and the unique (user, installment, period) key.
        // Removing installmentId would collapse different plans onto (user, null, period).
        await Transaction.updateMany({ installmentId: req.params.id, userId: req.user.id }, {
            $set: { systemGenerated: true }
        });

        res.json({ success: true, message: 'Đã xóa khoản định kỳ và bảo toàn lịch sử chi tiêu liên quan!' });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi xóa khoản định kỳ.' });
    }
}));

module.exports = router;
