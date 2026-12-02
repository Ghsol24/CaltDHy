/**
 * Helpers để lấy "hôm nay" theo giờ Việt Nam (UTC+7, không có DST) một cách an
 * toàn, tránh bug lệch ngày do dùng trực tiếp `new Date()` làm giá trị field
 * `date` của Transaction.
 *
 * Gốc rễ bug: Transaction.js#toJSON gọi `date.toISOString().slice(0, 10)` để
 * trả `date` dạng 'YYYY-MM-DD' — hàm này LUÔN quy đổi sang UTC. Nếu field
 * `date` được set bằng `new Date()` (thời điểm server tạo bản ghi) thay vì
 * neo theo ngày dương lịch Việt Nam, thì bất kỳ giao dịch nào được tạo trong
 * khung 00:00–06:59 giờ VN (khi đó UTC vẫn còn là ngày/tháng hôm trước) sẽ bị
 * lưu lùi lại một ngày — và nếu rơi đúng ngày 1 đầu tháng, giao dịch bị tính
 * nhầm sang tháng trước, ảnh hưởng ngân sách & thống kê tháng.
 *
 * `spending.js#parseTransactionDate` đã tránh đúng bug này cho input do client
 * gửi lên (neo tại UTC midnight của chuỗi ngày). Hai hàm dưới đây áp dụng cùng
 * nguyên tắc cho các chỗ SERVER tự sinh `date` (nạp/rút hũ, thanh toán định kỳ...).
 *
 * Xem thêm: docs/financial-transaction-rules.md
 */

/**
 * Múi giờ nghiệp vụ DUY NHẤT của ứng dụng (ngày ghi giao dịch, kiểm tra "không ghi ngày tương lai",
 * giờ gửi nhắc nhở). Chủ đích cố định theo giờ Việt Nam, không cấu hình bằng biến môi trường.
 * Mọi chỗ cần giờ/ngày Việt Nam phải đi qua các helper trong file này, không tự cộng +7 giờ.
 */
const APP_TIMEZONE = 'Asia/Ho_Chi_Minh';

/** Validate a real calendar date without accepting JavaScript's date rollover. */
function isValidDateString(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Trả về chuỗi 'YYYY-MM-DD' của "hôm nay" theo giờ Việt Nam.
 * @returns {string}
 */
function getVietnamTodayString() {
    // Locale 'en-CA' format sẵn theo dạng YYYY-MM-DD, khỏi phải tự ghép chuỗi.
    return new Date().toLocaleDateString('en-CA', { timeZone: APP_TIMEZONE });
}

const appClockFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIMEZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

function appClockParts(instant) {
    const parts = {};
    for (const { type, value } of appClockFormatter.formatToParts(instant)) parts[type] = Number(value);
    return parts;
}

/**
 * Giờ (0–23) của thời điểm `now` theo múi giờ nghiệp vụ của ứng dụng.
 * @param {Date} [now]
 * @returns {number}
 */
function getAppHour(now = new Date()) {
    return appClockParts(now).hour;
}

/**
 * Thời điểm UTC của 00:00:00.000 ngày `dateString` ('YYYY-MM-DD') theo múi giờ nghiệp vụ.
 * Tính bằng Intl (độ lệch thực của múi giờ tại thời điểm đó) thay vì cộng/trừ giờ thủ công.
 * @param {string} dateString
 * @returns {Date}
 */
function startOfAppDayUtc(dateString) {
    if (!isValidDateString(dateString)) throw new RangeError('Invalid date string: ' + dateString);
    const wallClockAsUtc = Date.parse(`${dateString}T00:00:00.000Z`);
    let instant = wallClockAsUtc;
    // Lặp lại hai lần để vẫn đúng với múi giờ có DST; Asia/Ho_Chi_Minh hội tụ ngay lần đầu.
    for (let i = 0; i < 2; i += 1) {
        const p = appClockParts(new Date(instant));
        const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        instant -= shown - wallClockAsUtc;
    }
    return new Date(instant);
}

/**
 * Trả về một Date object neo tại 00:00:00 UTC của ngày hôm nay theo giờ Việt
 * Nam — dùng làm giá trị field `date` khi tạo Transaction. Nhờ neo tại UTC
 * midnight của đúng ngày dương lịch VN, khi Transaction.toJSON() gọi lại
 * `.toISOString().slice(0, 10)` (luôn UTC), kết quả vẫn khớp đúng ngày hôm nay
 * theo giờ Việt Nam trong MỌI khung giờ trong ngày.
 * @returns {Date}
 */
function nowAsVietnamDateAnchor() {
    return new Date(`${getVietnamTodayString()}T00:00:00.000Z`);
}

module.exports = { APP_TIMEZONE, getVietnamTodayString, nowAsVietnamDateAnchor, isValidDateString, getAppHour, startOfAppDayUtc };
