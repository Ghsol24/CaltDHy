'use strict';
const crypto = require('node:crypto');
const mongoose = require('mongoose');

/**
 * Bộ đếm chống dò theo từng tài khoản, bổ sung cho giới hạn theo IP ở server.js: đổi IP không đặt lại bộ đếm.
 * `_id` là HMAC của loại + email (hoặc ID tài khoản), nên bảng này không chứa email nào đọc được. Bản ghi tự
 * xóa khi hết cửa sổ thời gian (TTL).
 */
const schema = new mongoose.Schema({
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    nextAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });
const AuthThrottle = mongoose.model('AuthThrottle', schema);

const MINUTE = 60 * 1000;
const MAIL = { limit: 5, windowMs: 24 * 60 * MINUTE, spacingMs: MINUTE };
/** `limit` lượt trong `windowMs`; hai lượt liền nhau cách nhau ít nhất `spacingMs`. */
const RULES = {
    login: { limit: 20, windowMs: 15 * MINUTE, spacingMs: 0 },
    totp: { limit: 10, windowMs: 15 * MINUTE, spacingMs: 0 },
    // Mỗi loại thư đếm riêng: thư này không được làm mất thư đặt lại mật khẩu mà người dùng đang chờ.
    resetMail: MAIL, verifyMail: MAIL, changeMail: MAIL,
    // Theo tài khoản: một tài khoản không gửi thư đổi email tới hàng loạt địa chỉ được.
    emailChange: { limit: 10, windowMs: 24 * 60 * MINUTE, spacingMs: 0 }
};
/** @typedef {keyof typeof RULES} ThrottleKind */

/** @param {ThrottleKind} kind @param {unknown} subject */
const keyOf = (kind, subject) => crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update('throttle\0' + kind + '\0' + String(subject)).digest('hex');

/**
 * Giữ một lượt TRƯỚC khi kiểm mật khẩu/mã, để nhiều yêu cầu cùng lúc không cùng lọt qua. Trả về false khi đã
 * hết lượt. Đúng thì gọi `clear` để xóa bộ đếm.
 * @param {ThrottleKind} kind @param {unknown} subject
 */
async function take(kind, subject) {
    const { limit, windowMs, spacingMs } = RULES[kind];
    const _id = keyOf(kind, subject);
    const now = new Date();
    // Không giãn cách thì để mốc 0: các yêu cầu cùng lúc lệch nhau vài mili giây không được chặn lẫn nhau.
    const nextAt = new Date(spacingMs ? now.getTime() + spacingMs : 0);
    const spend = async () => (await AuthThrottle.updateOne(
        { _id, expiresAt: { $gt: now }, count: { $lt: limit }, nextAt: { $lte: now } },
        { $inc: { count: 1 }, $set: { nextAt } })).matchedCount === 1;
    if (await spend()) return true;
    try {
        // Chưa có bộ đếm, hoặc cửa sổ cũ đã hết mà TTL chưa kịp dọn: mở cửa sổ mới.
        await AuthThrottle.updateOne({ _id, expiresAt: { $lte: now } },
            { $set: { count: 1, nextAt, expiresAt: new Date(now.getTime() + windowMs) } }, { upsert: true });
        return true;
    } catch (error) {
        if (error?.code !== 11000) throw error;
        // Bộ đếm còn hạn: hoặc đã hết lượt, hoặc một yêu cầu song song vừa mở nó.
        return spend();
    }
}
/** @param {ThrottleKind} kind @param {unknown} subject */
const clear = (kind, subject) => AuthThrottle.deleteOne({ _id: keyOf(kind, subject) });
/** Trả lại một lượt đã giữ mà không dùng tới (thư không gửi được). @param {ThrottleKind} kind @param {unknown} subject */
const giveBack = (kind, subject) => AuthThrottle.updateOne({ _id: keyOf(kind, subject), count: { $gt: 0 } },
    { $inc: { count: -1 }, $set: { nextAt: new Date(0) } });

module.exports = Object.assign(AuthThrottle, { take, clear, giveBack });
