// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { financialRequest } = require('../../utils/financialRequest');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const Category = require('../../models/Category');

// =============================================
// GET /api/spending/categories – Lấy danh mục tự định nghĩa của user
// =============================================
router.get('/categories', financialRequest(async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('customCategories').lean();
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy user.' });
        }

        // Nếu user đã có danh mục tự định nghĩa, tôn trọng danh sách này (tránh tự động hồi sinh danh mục đã xoá)
        if (Array.isArray(user.customCategories) && user.customCategories.length > 0) {
            return res.json({
                success: true,
                data: user.customCategories
            });
        }

        // Fallback: Hợp nhất danh mục từ Category collection và User.customCategories cho user chưa cấu hình
        const catDocs = await Category.find({ userId: req.user.id }).select('name').lean();
        const docNames = catDocs.map(c => c.name);
        const userNames = user.customCategories || [];
        const mergedSet = new Set([...userNames, ...docNames]);
        const finalCategories = Array.from(mergedSet);

        res.json({
            success: true,
            data: finalCategories
        });
    } catch (error) {
        if (error.hasErrorLabel?.('TransientTransactionError')) throw error;
        console.error('[finance] route_failed');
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

        const cleanCategories = rawCategories
            .map(c => (typeof c === 'string' ? c.trim() : ''))
            .filter(c => c.length > 0 && c.length <= 50);

        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { customCategories: cleanCategories },
            { returnDocument: 'after', runValidators: true }
        );

        if (!updatedUser) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy user.' });
        }

        // Tự động đảm bảo danh mục có trong collection Category (best-effort, không chặn response)
        for (const cat of cleanCategories) await Category.ensureCategorySafe(req.user.id, cat);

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
        console.error('[finance] route_failed');
        res.status(500).json({ success: false, message: 'Lỗi khi lưu danh mục.' });
    }
}, { verifyBalances: false }));

module.exports = router;
