const mongoose = require('mongoose');
const { isValidDateString } = require('../utils/localDate');
const { dueDayOf } = require('../utils/recurringSchedule');

const installmentHistorySchema = new mongoose.Schema(
    {
        amount: { type: Number, required: true, min: 1 },
        paidDate: { type: String, required: true }, // 'YYYY-MM-DD'
        cycleDate: { type: String, default: '' },   // Ngày hạn của kỳ đó
        createdAt: { type: Date, default: Date.now }
    },
    { _id: true }
);

/**
 * Schema: Installment (Trả Góp & Hóa Đơn Định Kỳ)
 * Đại diện cho một khoản thanh toán định kỳ (Netflix, gym, trả góp điện thoại...)
 * cycle: 'monthly' | 'quarterly' | 'yearly'
 * type: 'expense' (hóa đơn, trả góp) | 'income' (lương, tiền cho thuê...). Xác nhận một kỳ
 * sinh Transaction cùng type; không đổi được sau khi tạo để sổ cái không lệch nghĩa.
 */
const installmentSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: [true, 'userId không được để trống.'],
            index: true
        },
        name: {
            type: String,
            required: [true, 'Tên khoản thanh toán không được để trống.'],
            trim: true,
            maxlength: [60, 'Tên không được vượt quá 60 ký tự.']
        },
        type: {
            type: String,
            enum: { values: ['expense', 'income'], message: 'Loại khoản định kỳ phải là expense hoặc income.' },
            default: 'expense',
            immutable: true
        },
        icon: {
            type: String,
            default: '💳',
            maxlength: [8, 'Icon không hợp lệ.']
        },
        category: {
            type: String,
            required: [true, 'Danh mục không được để trống.'],
            default: 'Housing & Bills',
            trim: true
        },
        amount: {
            type: Number,
            required: [true, 'Số tiền không được để trống.'],
            min: [1, 'Số tiền phải lớn hơn 0.']
        },
        cycle: {
            type: String,
            enum: {
                values: ['monthly', 'quarterly', 'yearly'],
                message: 'Chu kỳ phải là monthly, quarterly, hoặc yearly.'
            },
            required: [true, 'Chu kỳ không được để trống.']
        },
        nextDueDate: {
            type: String, // ISO date string: 'YYYY-MM-DD'
            required: [true, 'Ngày đến hạn tiếp theo không được để trống.']
        },
        // Ngày gốc trong tháng (1–31), để tháng ngắn không kéo lệch các kỳ sau. null = khoản tạo trước khi
        // có trường này: utils/recurringSchedule.js suy ra từ lịch sử và lưu lại ở lần trả kế tiếp.
        dueDay: {
            type: Number,
            default: null,
            validate: {
                validator: value => value == null || (Number.isInteger(value) && value >= 1 && value <= 31),
                message: 'Ngày gốc không hợp lệ.'
            }
        },
        endDate: {
            type: String, // Inclusive final due date; null means no fixed term.
            default: null,
            validate: {
                validator: value => value == null || isValidDateString(value),
                message: 'Ngày kết thúc không hợp lệ.'
            }
        },
        walletId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Wallet',
            default: null
        },
        note: {
            type: String,
            default: '',
            trim: true,
            maxlength: [100, 'Ghi chú không được vượt quá 100 ký tự.']
        },
        active: {
            type: Boolean,
            default: true
        },
        totalPaid: {
            type: Number,
            default: 0
        },
        history: {
            type: [installmentHistorySchema],
            default: []
        },
        // Kỳ (nextDueDate) gần nhất đã gửi email nhắc hạn; chống gửi trùng khi job chạy lại.
        lastReminderPeriod: { type: String, default: null }
    },
    {
        timestamps: true,
        toJSON: {
            virtuals: true,
            transform: (doc, /** @type {Record<string, any>} */ ret) => {
                ret.id = ret._id.toString();
                ret.type = ret.type === 'income' ? 'income' : 'expense';
                ret.dueDay = dueDayOf(ret);
                delete ret.lastReminderPeriod;
                ret.userId = ret.userId.toString();
                if (ret.walletId) ret.walletId = ret.walletId.toString();
                if (Array.isArray(ret.history)) {
                    ret.history = ret.history.map(h => ({
                        id: h._id ? h._id.toString() : undefined,
                        amount: h.amount,
                        paidDate: h.paidDate,
                        cycleDate: h.cycleDate,
                        createdAt: h.createdAt
                    }));
                }
                delete ret._id;
                delete ret.__v;
                return ret;
            }
        }
    }
);

installmentSchema.index({ userId: 1, nextDueDate: 1 });
for (const field of ['amount', 'totalPaid']) installmentSchema.path(field).validate(Number.isSafeInteger, 'Tiền phải là số nguyên chính xác.');
installmentHistorySchema.path('amount').validate(Number.isSafeInteger, 'Tiền phải là số nguyên chính xác.');

module.exports = mongoose.model('Installment', installmentSchema);
