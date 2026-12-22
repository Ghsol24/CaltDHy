const mongoose = require('mongoose');

const cashFlowViewSchema = new mongoose.Schema({
    mode: { type: String, enum: ['daily', '3months', '6months'], required: true },
    series: { type: String, enum: ['expense', 'income', 'both'], required: true },
    excludeRecurring: { type: Boolean, required: true }
}, { _id: false });

/**
 * Schema: User
 * Tương đương với mảng `users` trong data.json cũ.
 * Field `id` ở response được map từ `_id` qua transform toJSON.
 */
const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Tên không được để trống.'],
            trim: true
        },
        email: {
            type: String,
            required: [true, 'Email không được để trống.'],
            unique: true,
            lowercase: true,
            trim: true
        },
        // Không bắt buộc: tài khoản tạo bằng Google/Facebook không có mật khẩu cho tới khi
        // người dùng tự tạo qua email "đặt lại mật khẩu". Mọi nơi so sánh mật khẩu phải tự kiểm tra.
        password: {
            type: String,
            select: false  // Không trả về mặc định – phải dùng .select('+password')
        },
        // Danh tính đã liên kết ở nhà cung cấp đăng nhập ngoài (giá trị "sub"/"id" của họ, không phải email).
        // Index unique + sparse: mỗi danh tính chỉ thuộc một tài khoản, tài khoản không liên kết thì bỏ qua.
        oauth: {
            googleId: { type: String, default: undefined, select: false, index: { unique: true, sparse: true } },
            facebookId: { type: String, default: undefined, select: false, index: { unique: true, sparse: true } }
        },
        resetPasswordToken: {
            type: String,
            default: undefined,
            select: false
        },
        resetPasswordExpiry: {
            type: Date,
            default: undefined,
            select: false
        },
        passwordChangedAt: {
            type: Date,
            default: undefined
        },
        authVersion: { type: Number, default: 0, select: false },
        emailVerified: {
            type: Boolean,
            default: false
        },
        emailVerificationToken: {
            type: String,
            default: undefined,
            select: false
        },
        emailVerificationExpiry: {
            type: Date,
            default: undefined,
            select: false
        },
        // Địa chỉ người dùng muốn chuyển sang. `email` ở trên vẫn là email đăng nhập cho tới khi link gửi tới
        // địa chỉ này được mở. Token để riêng, không dùng chung với emailVerificationToken: nếu dùng chung,
        // link gửi về hộp thư hiện tại sẽ xác minh được một địa chỉ chờ mà người đó không sở hữu.
        pendingEmail: {
            type: String,
            lowercase: true,
            trim: true,
            default: undefined,
            select: false,
            index: { sparse: true }
        },
        pendingEmailToken: { type: String, default: undefined, select: false },
        pendingEmailExpiry: { type: Date, default: undefined, select: false },
        // Danh mục chi tiêu tự định nghĩa – lưu trữ trên server để đồng bộ đa thiết bị
        customCategories: {
            type: [String],
            default: []
        },
        avatar: {
            type: String,
            default: ''
        },
        // Dấu chống gửi trùng của job nhắc; không phải tùy chọn của người dùng.
        lastInactivityEmailAt: { type: Date, default: null, select: false },
        lastDailyPushDate: { type: String, default: null, select: false },
        // Xác thực hai lớp (TOTP). Khóa bí mật được mã hóa trước khi lưu; mã khôi phục chỉ lưu dạng băm.
        twoFactor: {
            enabled: { type: Boolean, default: false },
            secret: { type: String, default: undefined, select: false },
            pendingSecret: { type: String, default: undefined, select: false },
            lastStep: { type: Number, default: 0, select: false },
            recoveryCodes: { type: [String], default: undefined, select: false }
        },
        preferences: {
            analyticsExcludeRecurring: {
                type: Boolean,
                default: false
            },
            cashFlow: {
                lastUsed: { type: cashFlowViewSchema, default: null },
                pinnedDefault: { type: cashFlowViewSchema, default: null }
            },
            sidebarPinnedGroups: { type: [String], default: undefined },
            // Đã bấm "Ẩn" thẻ "Bắt đầu trong 3 bước" ở Trang chủ (đợt 16d).
            homeOnboardingDismissed: { type: Boolean, default: false },
            // Còn chờ xem màn Jerry chào (3 câu chia hạn mức). Chỉ bật lúc tạo tài khoản; xem xong hoặc bấm
            // "Để sau" thì tắt hẳn. Tài khoản có từ trước không có trường này nên không tự thấy màn đó.
            welcomePending: { type: Boolean, default: false },
            // Thông báo: mọi loại đều mặc định tắt, người dùng tự bật trong Cài đặt > Thông báo.
            notifications: {
                dueEmail: { type: Boolean, default: false },         // email khoản định kỳ sắp đến hạn
                inactivityEmail: { type: Boolean, default: false },  // email khi 3 ngày chưa ghi giao dịch
                dailyReminder: {                                     // thông báo đẩy nhắc ghi chép mỗi ngày
                    enabled: { type: Boolean, default: false },
                    hour: { type: Number, min: 6, max: 23, default: 21 } // giờ Việt Nam
                },
                locale: { type: String, enum: ['vi', 'en', 'zh-CN'], default: 'vi' },
                emailPausedUntil: { type: Date, default: null },     // "tạm dừng 30 ngày" từ link trong email
                promptDismissed: { type: Boolean, default: false }   // đã trả lời thẻ mời bật nhắc
            }
        }
    },
    {
        timestamps: { createdAt: 'createdAt', updatedAt: false },
        // Tự động map _id -> id và loại bỏ __v khi trả về JSON
        toJSON: {
            virtuals: true,
            transform: (doc, /** @type {Record<string, any>} */ ret) => {
                ret.id = ret._id.toString();
                delete ret._id;
                delete ret.__v;
                delete ret.password;
                delete ret.oauth;
                delete ret.authVersion;
                delete ret.resetPasswordToken;
                delete ret.resetPasswordExpiry;
                delete ret.emailVerificationToken;
                delete ret.emailVerificationExpiry;
                delete ret.pendingEmail;
                delete ret.pendingEmailToken;
                delete ret.pendingEmailExpiry;
                if (ret.twoFactor) ret.twoFactor = { enabled: ret.twoFactor.enabled === true };
                return ret;
            }
        }
    }
);

module.exports = mongoose.model('User', userSchema);
