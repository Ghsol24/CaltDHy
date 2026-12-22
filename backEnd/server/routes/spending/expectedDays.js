// Router con của routes/spending.js, gắn sau router.use(protect) nên mọi route ở đây đã xác thực.
// Gắn không kèm đường dẫn: req.baseUrl vẫn là /api/spending như trước khi tách (financialRequest dựa vào nó).
const express = require('express');
const router = express.Router();
const ExpectedHighSpendDay = require('../../models/ExpectedHighSpendDay');
const { parseTransactionDate } = require('./validation');
const { logFailure } = require('../../utils/requestLog');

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
    } catch (error) {
        logFailure('[finance] expected_days_read_failed', error);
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
        logFailure('[finance] expected_days_write_failed', error);
        return res.status(500).json({ success: false, message: 'Không thể lưu trạng thái ngày.' });
    }
});

module.exports = router;
