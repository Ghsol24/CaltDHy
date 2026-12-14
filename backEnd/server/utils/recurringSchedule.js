'use strict';
/**
 * Lịch của khoản định kỳ. Mỗi khoản nhớ "ngày gốc" (`dueDay`, 1–31): kỳ sau luôn tính từ ngày gốc, không
 * tính từ ngày của kỳ trước. Tháng ngắn thì đến hạn vào ngày cuối tháng, tháng sau trở lại ngày gốc:
 * 31/1 → 28/2 → 31/3. Trước đây chỉ tính từ kỳ trước nên khoản ngày 31 kẹt ở ngày 28 từ tháng 2 trở đi.
 *
 * @typedef {{ dueDay?: number | null, nextDueDate?: string, endDate?: string | null, cycle?: string,
 *   history?: Array<{ cycleDate?: string | null }> }} RecurringItem
 */

const CYCLE_MONTHS = Object.freeze({ monthly: 1, quarterly: 3, yearly: 12 });

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Năm có thể dài hơn 4 chữ số: kỳ sau 9999-12-31 là 10000-01-31. Dữ liệu người dùng gửi lên vẫn phải
 * qua isValidDateString (đúng 4 chữ số) ở route.
 * @param {unknown} value
 */
function parseDueDate(value) {
    const match = typeof value === 'string' ? /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value) : null;
    if (!match) return null;
    const [year, month, day] = match.slice(1).map(Number);
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
    return { year, month, day };
}

/** @param {unknown} value */
const isDueDay = value => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 31;

/**
 * Ngày đến hạn của kỳ kế tiếp. Không truyền `dueDay` thì lấy theo ngày của chính `dateStr`.
 * @param {string} dateStr
 * @param {string} cycle
 * @param {number | null} [dueDay]
 */
function advanceDueDate(dateStr, cycle, dueDay = null) {
    const date = parseDueDate(dateStr);
    if (!date) return dateStr;
    const months = date.year * 12 + (date.month - 1) + (CYCLE_MONTHS[cycle] || 0);
    const year = Math.floor(months / 12);
    const month = months % 12 + 1;
    const day = Math.min(isDueDay(dueDay) ? Number(dueDay) : date.day, daysInMonth(year, month));
    const pad = n => String(n).padStart(2, '0');
    return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

/**
 * Ngày gốc để lưu và để tính kỳ sau. Khoản tạo trước khi có `dueDay` được suy ra từ lịch sử trả (mới
 * nhất đứng đầu): còn đúng là kỳ trước tự nhảy sang kỳ sau theo cách tính cũ thì lùi tiếp và lấy ngày
 * lớn nhất; gặp chỗ người dùng tự đổi ngày, hoặc kỳ thiếu ngày, thì dừng.
 * @param {RecurringItem} item
 * @returns {number | null}
 */
function baseDueDay(item) {
    if (isDueDay(item?.dueDay)) return Number(item.dueDay);
    const next = parseDueDate(item?.nextDueDate);
    if (!next) return null;
    let day = next.day;
    let current = item.nextDueDate;
    for (const entry of item.history || []) {
        const paid = parseDueDate(entry?.cycleDate);
        if (!paid || advanceDueDate(entry.cycleDate, item.cycle) !== current) break;
        day = Math.max(day, paid.day);
        current = entry.cycleDate;
    }
    // Kỳ cuối được hẹn theo ngày đã trôi (vd hết hạn 28/12): về ngày gốc sẽ vượt ngày kết thúc và làm mất
    // kỳ đó, nên khoản này giữ nguyên ngày đang dùng.
    const end = parseDueDate(item.endDate);
    if (end && end.day >= next.day && end.day < Math.min(day, daysInMonth(end.year, end.month))) return next.day;
    return day;
}

/**
 * Ngày để hiển thị ("Ngày 31 hằng tháng"). Kỳ năm luôn rơi vào một tháng, nên không vượt quá số ngày của
 * tháng đó (tháng 2 tính 29): khoản ngày 31 đang ở 28/2 mà đổi sang kỳ năm thì không hiện "31/2". Chỉ giới
 * hạn lúc đọc; ngày gốc đã lưu giữ nguyên để đổi lại kỳ tháng vẫn đúng ngày 31.
 * @param {RecurringItem} item
 * @returns {number | null}
 */
function dueDayOf(item) {
    const day = baseDueDay(item);
    const next = parseDueDate(item?.nextDueDate);
    if (day === null || !next || item.cycle !== 'yearly') return day;
    return Math.min(day, daysInMonth(2000, next.month)); // 2000 là năm nhuận
}

/**
 * @param {string} dateStr
 * @returns {number | null}
 */
const dayOfDueDate = dateStr => parseDueDate(dateStr)?.day ?? null;

module.exports = { advanceDueDate, baseDueDay, dueDayOf, dayOfDueDate };
