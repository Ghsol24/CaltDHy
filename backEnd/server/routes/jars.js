const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../utils/financialRequest');
const { protect } = require('../middleware/authMiddleware');
const Jar = require('../models/Jar');
const Transaction = require('../models/Transaction');
const Wallet = require('../models/Wallet');
const { runWithTransaction } = require('../utils/mongoTransaction');
const { isValidVNDAmount } = require('../utils/money');
const { nowAsVietnamDateAnchor } = require('../utils/localDate');
const installmentsRouter = require('./installments');
const { logFailure } = require('../utils/requestLog');

// Tất cả routes Jars đều yêu cầu xác thực
router.use(protect);

const isValidObjectId = (id) => (typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id)) || id instanceof mongoose.Types.ObjectId;

const given = (value) => value !== undefined && value !== null;
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Lý do từ chối phần chữ của hũ, hoặc null. `current` là hũ đang sửa (xem walletInputError). */
function jarInputError({ name, category, icon, color }, current = null) {
    if (name !== undefined) {
        if (typeof name !== 'string') return 'Tên hũ phải là chữ.';
        if (!name.trim()) return 'Tên hũ không được để trống.';
        if (name.trim().length > 50) return 'Tên hũ không được vượt quá 50 ký tự.';
    }
    if (given(category) && (typeof category !== 'string' || category.trim().length > 50)) {
        return 'Phân loại hũ phải là chữ, tối đa 50 ký tự.';
    }
    if (given(icon) && (typeof icon !== 'string' || icon.length > 8)) return 'Biểu tượng không hợp lệ.';
    if (given(color) && color !== '' && color !== current?.color
        && (typeof color !== 'string' || !HEX_COLOR.test(color))) return 'Màu không hợp lệ.';
    return null;
}

/* =============================================
   JARS (HŨ TIẾT KIỆM)
   ============================================= */

// GET /api/jars — Lấy tất cả hũ của user
router.get('/', financialRequest(async (req, res) => {
    try {
        const jars = await Jar.find({ userId: req.user.id }).sort({ createdAt: -1 });
        res.json({ success: true, data: jars.map(j => j.toJSON()) });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi lấy danh sách hũ.' });
    }
}));

// POST /api/jars — Tạo hũ mới (3.2: Khởi tạo history giải trình nếu current > 0)
router.post('/', financialRequest(async (req, res) => {
    try {
        const { name, category, icon, target, current, targetDate, color } = req.body;

        if (!given(name) || name === '' || !given(target) || target === '') {
            return res.status(400).json({ success: false, message: 'Tên và mục tiêu không được để trống.' });
        }
        const inputError = jarInputError(req.body);
        if (inputError) return res.status(400).json({ success: false, message: inputError });
        if (!isValidVNDAmount(target)) {
            return res.status(400).json({ success: false, message: 'Mục tiêu phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).' });
        }

        const initialAmount = isValidVNDAmount(current, { allowZero: true }) ? Number(current) : 0;
        const initialHistory = initialAmount > 0 ? [{
            type: 'deposit',
            amount: initialAmount,
            reason: 'Số dư ban đầu khi tạo hũ',
            date: new Date()
        }] : [];

        const jar = await Jar.create({
            userId: req.user.id,
            name: name.trim(),
            category: (category || 'Mục tiêu chung').trim(),
            icon: icon || '🫙',
            target: Number(target),
            current: initialAmount,
            targetDate: targetDate || null,
            color: color || '#5356F1',
            history: initialHistory
        });

        res.status(201).json({ success: true, message: 'Đã tạo hũ mới!', data: jar.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi tạo hũ.' });
    }
}));

// PUT /api/jars/:id — Cập nhật thông tin hũ
router.put('/:id', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID hũ không hợp lệ.' });
        }
        const { name, category, icon, target, targetDate, color } = req.body;
        const stored = given(color) ? await Jar.findOne({ _id: req.params.id, userId: req.user.id }).select('color').lean() : null;
        const inputError = jarInputError(req.body, stored);
        if (inputError) return res.status(400).json({ success: false, message: inputError });
        const updateData = {};
        if (name !== undefined) updateData.name = name.trim();
        if (category !== undefined) updateData.category = (category || 'Mục tiêu chung').trim();
        if (given(icon)) updateData.icon = icon;
        if (target !== undefined) {
            if (!isValidVNDAmount(target)) return res.status(400).json({ success: false, message: 'Mục tiêu phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).' });
            updateData.target = Number(target);
        }
        if (targetDate !== undefined) updateData.targetDate = targetDate || null;
        if (given(color) && color !== '') updateData.color = color;

        const jar = await Jar.findOneAndUpdate(
            { _id: req.params.id, userId: req.user.id },
            { $set: updateData },
            { returnDocument: 'after', runValidators: true }
        );
        if (!jar) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hũ.' });
        }
        res.json({ success: true, message: 'Đã cập nhật hũ!', data: jar.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi cập nhật hũ.' });
    }
}));

// PATCH /api/jars/:id/deposit — Nạp tiền vào hũ (Bọc transaction, Checks-Effects)
router.patch('/:id/deposit', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID hũ không hợp lệ.' });
        }
        const { amount, reason, walletId } = req.body;
        // Enforce this on the matched route: Express also accepts mixed case and
        // a trailing slash, so inspecting the raw URL can bypass the invariant.
        if (!walletId) {
            return res.status(400).json({ success: false, message: 'Cần chọn ví liên kết khi nạp/rút hũ.' });
        }
        if (given(reason) && typeof reason !== 'string') {
            return res.status(400).json({ success: false, message: 'Ghi chú phải là chữ.' });
        }
        if (!isValidVNDAmount(amount)) {
            return res.status(400).json({ success: false, message: 'Số tiền nạp phải là số nguyên lớn hơn 0.' });
        }

        const amt = Number(amount);

        const updatedJar = await runWithTransaction(async (session) => {
            // 1. CHECKS (đọc thuần, không có side-effect nào)
            let syncWallet = null;
            if (walletId) {
                if (!isValidObjectId(walletId)) {
                    const err = new Error('INVALID_WALLET_ID');
                    err.status = 400;
                    throw err;
                }
                const queryWallet = Wallet.findOne({ _id: walletId, userId: req.user.id, archived: false });
                if (session) queryWallet.session(session);
                syncWallet = await queryWallet;
                if (!syncWallet) {
                    const err = new Error('WALLET_NOT_FOUND');
                    err.status = 400;
                    throw err;
                }
            }

            // 2. EFFECT nguyên tử: dùng $inc/$push trong 1 lệnh findOneAndUpdate duy nhất
            // thay vì đọc document rồi .save() lại — an toàn trước race condition kể cả
            // khi chạy ở nhánh fallback không có session (standalone MongoDB).
            const entry = {
                type: 'deposit',
                amount: amt,
                reason: (reason || '').trim().slice(0, 200),
                date: new Date()
            };
            const updateQuery = Jar.findOneAndUpdate(
                { _id: req.params.id, userId: req.user.id },
                {
                    $inc: { current: amt },
                    $push: { history: { $each: [entry], $position: 0, $slice: 200 } }
                },
                { returnDocument: 'after' }
            );
            if (session) updateQuery.session(session);
            const jar = await updateQuery;

            if (!jar) {
                const err = new Error('JAR_NOT_FOUND');
                err.status = 404;
                throw err;
            }

            // Nạp vào hũ là CHUYỂN TIỀN nội bộ (ví -> hũ), không phải chi tiêu thật.
            // Trước đây ghi type: 'expense', category: 'Other Expense' khiến số tiền này
            // cộng dồn vĩnh viễn vào ngân sách "Other Expense" mà không bao giờ được trừ lại
            // khi rút hũ ra — gây ra hiện tượng "Other Expense" phình to bất thường dù
            // người dùng chỉ đang tạm giữ tiền trong hũ. Dùng type: 'transfer' (giống hệt
            // cơ chế chuyển tiền giữa 2 ví) để khoản này bị loại khỏi calculateMonthlyStats
            // (không tính vào category/income/expense) nhưng vẫn trừ đúng số dư ví.
            if (syncWallet) {
                const txPayload = {
                    userId: req.user.id,
                    type: 'transfer',
                    desc: (reason || '').trim() ? `${reason.trim()} (Nạp hũ ${jar.name})` : `Nạp vào hũ ${jar.name}`,
                    amount: amt,
                    category: 'Chuyển vào hũ',
                    date: nowAsVietnamDateAnchor(),
                    walletId: syncWallet._id,
                    jarId: jar._id
                };
                if (session) {
                    await Transaction.create([txPayload], { session });
                } else {
                    await Transaction.create(txPayload);
                }
            }

            return jar;
        });

        res.json({ success: true, message: 'Đã nạp tiền vào hũ!', data: updatedJar.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        if (error.message === 'JAR_NOT_FOUND') {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hũ.' });
        }
        if (error.message === 'INVALID_WALLET_ID' || error.message === 'WALLET_NOT_FOUND') {
            return res.status(400).json({ success: false, message: 'Ví đã chọn không tồn tại hoặc không hợp lệ.' });
        }
        logFailure('[finance] route_failed', error);
        res.status(error.status || 500).json({ success: false, message: 'Lỗi khi nạp tiền.' });
    }
}));

// PATCH /api/jars/:id/withdraw — Rút tiền từ hũ (Bọc transaction, Checks-Effects)
router.patch('/:id/withdraw', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID hũ không hợp lệ.' });
        }
        const { amount, reason, walletId } = req.body;
        if (!walletId) {
            return res.status(400).json({ success: false, message: 'Cần chọn ví liên kết khi nạp/rút hũ.' });
        }
        if (given(reason) && typeof reason !== 'string') {
            return res.status(400).json({ success: false, message: 'Ghi chú phải là chữ.' });
        }
        if (!isValidVNDAmount(amount)) {
            return res.status(400).json({ success: false, message: 'Số tiền rút phải là số nguyên lớn hơn 0.' });
        }

        const amt = Number(amount);

        const updatedJar = await runWithTransaction(async (session) => {
            // 1. CHECKS (đọc thuần, không có side-effect nào)
            let syncWallet = null;
            if (walletId) {
                if (!isValidObjectId(walletId)) {
                    const err = new Error('INVALID_WALLET_ID');
                    err.status = 400;
                    throw err;
                }
                const queryWallet = Wallet.findOne({ _id: walletId, userId: req.user.id, archived: false });
                if (session) queryWallet.session(session);
                syncWallet = await queryWallet;
                if (!syncWallet) {
                    const err = new Error('WALLET_NOT_FOUND');
                    err.status = 400;
                    throw err;
                }
            }

            // 2. EFFECT nguyên tử: điều kiện "current >= amt" nằm ngay trong filter của
            // findOneAndUpdate, nên việc kiểm tra số dư và trừ tiền diễn ra atomic trong
            // 1 lệnh Mongo duy nhất — an toàn trước race condition kể cả khi chạy fallback
            // không có session (không còn tách rời đọc-so sánh-ghi như trước).
            const entry = {
                type: 'withdraw',
                amount: amt,
                reason: (reason || '').trim().slice(0, 200),
                // Lịch sử hũ lưu đúng thời điểm thao tác (như khi nạp) để giữ thứ tự; client đổi ra ngày.
                date: new Date()
            };
            const updateQuery = Jar.findOneAndUpdate(
                { _id: req.params.id, userId: req.user.id, current: { $gte: amt } },
                {
                    $inc: { current: -amt },
                    $push: { history: { $each: [entry], $position: 0, $slice: 200 } }
                },
                { returnDocument: 'after' }
            );
            if (session) updateQuery.session(session);
            let jar = await updateQuery;

            if (!jar) {
                // Không match được filter -> phân biệt rõ 2 trường hợp: hũ không tồn tại
                // hay chỉ đơn giản là không đủ số dư.
                const checkQuery = Jar.findOne({ _id: req.params.id, userId: req.user.id });
                if (session) checkQuery.session(session);
                const exists = await checkQuery;
                if (!exists) {
                    const err = new Error('JAR_NOT_FOUND');
                    err.status = 404;
                    throw err;
                }
                const err = new Error('INSUFFICIENT_BALANCE');
                err.status = 400;
                throw err;
            }

            // Rút từ hũ cũng là CHUYỂN TIỀN nội bộ (hũ -> ví), không phải thu nhập thật.
            // Trước đây ghi type: 'income', category: 'Other Income' khiến "Thu nhập tháng này"
            // bị thổi phồng bởi chính tiền của người dùng quay vòng lại, chứ không phải tiền
            // kiếm được mới. Dùng type: 'transfer' với toWalletId để cộng đúng vào ví nhận mà
            // không tính vào income/expense hay bất kỳ ngân sách danh mục nào.
            if (syncWallet) {
                const txPayload = {
                    userId: req.user.id,
                    type: 'transfer',
                    desc: (reason || '').trim() ? `${reason.trim()} (Rút từ hũ ${jar.name})` : `Rút từ hũ ${jar.name}`,
                    amount: amt,
                    category: 'Chuyển từ hũ',
                    date: nowAsVietnamDateAnchor(),
                    toWalletId: syncWallet._id,
                    jarId: jar._id
                };
                if (session) {
                    await Transaction.create([txPayload], { session });
                } else {
                    await Transaction.create(txPayload);
                }
            }

            return jar;
        });

        res.json({ success: true, message: 'Đã rút tiền từ hũ!', data: updatedJar.toJSON() });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        if (error.message === 'JAR_NOT_FOUND') {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hũ.' });
        }
        if (error.message === 'INSUFFICIENT_BALANCE') {
            return res.status(400).json({ success: false, message: 'Số tiền rút vượt quá số dư trong hũ.' });
        }
        if (error.message === 'INVALID_WALLET_ID' || error.message === 'WALLET_NOT_FOUND') {
            return res.status(400).json({ success: false, message: 'Ví đã chọn không tồn tại hoặc không hợp lệ.' });
        }
        logFailure('[finance] route_failed', error);
        res.status(error.status || 500).json({ success: false, message: 'Lỗi khi rút tiền.' });
    }
}));

// DELETE /api/jars/:id — Xóa hũ và dọn dẹp các giao dịch liên quan
router.delete('/:id', financialRequest(async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: 'ID hũ không hợp lệ.' });
        }
        const currentJar = await Jar.findOne({ _id: req.params.id, userId: req.user.id });
        if (currentJar && currentJar.current !== 0) {
            return res.status(409).json({ success: false, message: 'Hãy rút hết tiền về ví trước khi xóa hũ.' });
        }
        const deleted = await Jar.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
        if (!deleted) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hũ.' });
        }

        // Gỡ liên kết jarId khỏi các giao dịch để tránh mồ côi mà vẫn bảo toàn lịch sử dòng tiền thật
        await Transaction.updateMany({ jarId: req.params.id, userId: req.user.id }, {
            $unset: { jarId: 1 }, $set: { systemGenerated: true }
        });

        res.json({ success: true, message: 'Đã xóa hũ và bảo toàn lịch sử giao dịch liên quan!' });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        logFailure('[finance] route_failed', error);
        res.status(500).json({ success: false, message: 'Lỗi khi xóa hũ.' });
    }
}));

// Trả góp và hoá đơn định kỳ (/installments…) nằm ở routes/installments.js. Gắn sau các route
// của hũ như thứ tự cũ, không kèm đường dẫn để req.baseUrl vẫn là /api/jars.
router.use(installmentsRouter);

module.exports = router;
