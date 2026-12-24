import { isInstallmentEnded, isRecurringIncome } from './installmentTerm.js';

/**
 * Nguồn duy nhất cho câu hỏi "tháng này khoản định kỳ còn phải trả gì". Xét theo kỳ đến hạn, không theo ngày
 * bấm "Đã trả": trả kỳ 28/11 vào 22/12 thì kỳ 28/12 vẫn chưa trả.
 *
 * - unpaid: đang theo dõi, chưa kết thúc, kỳ kế tiếp đến hạn trong tháng đang xem hoặc sớm hơn.
 * - paid: không còn kỳ chưa trả và kỳ của tháng đó đã trả.
 * - later: tháng đó không có kỳ nào, ví dụ bảo hiểm năm.
 *
 * @typedef {'unpaid' | 'paid' | 'later'} RecurringStatus
 */

const CYCLE_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };
const dayOf = (value) => (typeof value === 'string' ? value.split('T')[0] : '');
const pad = (value) => String(value).padStart(2, '0');
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
// Kỳ sau 9999-12-31 có năm 5 chữ số, nên so độ dài trước khi so chữ.
const isOnOrBefore = (date, limit) => (date.length === limit.length ? date <= limit : date.length < limit.length);

/** Kỳ kế tiếp, cùng cách tính với backEnd/server/utils/recurringSchedule.js: 31/1 → 28/2 → 31/3. */
export function nextDueDateAfter(date, cycle, dueDay) {
  const [year, month, day] = dayOf(date).split('-').map(Number);
  const months = year * 12 + (month - 1) + (CYCLE_MONTHS[cycle] || CYCLE_MONTHS.monthly);
  const nextYear = Math.floor(months / 12);
  const nextMonth = (months % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${pad(nextMonth)}-${pad(Math.min(dueDay || day, lastDay(nextYear, nextMonth)))}`;
}

const isPayable = (item) => Boolean(item) && item.active !== false && item.isActive !== false && !isInstallmentEnded(item)
  && /^\d{4,}-\d{2}-\d{2}$/.test(dayOf(item.nextDueDate));

/** Mọi kỳ chưa trả tới hết ngày `through`, cũ nhất trước; không vượt ngày kết thúc. */
export function unpaidDueDates(item, through) {
  if (!isPayable(item)) return [];
  const endDate = dayOf(item.endDate);
  const dates = [];
  for (let date = dayOf(item.nextDueDate); isOnOrBefore(date, through) && (!endDate || isOnOrBefore(date, endDate));
    date = nextDueDateAfter(date, item.cycle, item.dueDay)) dates.push(date);
  return dates;
}

/** Tối đa `count` kỳ kể từ `nextDueDate`, dừng ở ngày kết thúc: lịch của khoản đang nhập trong form. */
export function upcomingDueDates({ nextDueDate, endDate, cycle, dueDay }, count) {
  const last = dayOf(endDate);
  // Khoản mới chưa có ngày gốc: lấy ngày đang chọn, để 31/1 qua 28/2 rồi vẫn về 31/3.
  const day = dueDay || Number(dayOf(nextDueDate).slice(-2));
  const dates = [];
  for (let date = dayOf(nextDueDate); date && dates.length < count && (!last || isOnOrBefore(date, last));
    date = nextDueDateAfter(date, cycle, day)) dates.push(date);
  return dates;
}

/** Ngày lớn nhất có thể có của tháng 'YYYY-MM'; chỉ dùng để so sánh. */
const endOf = (month) => `${month}-31`;

/** @returns {RecurringStatus} */
export function getRecurringStatus(item, month) {
  if (isPayable(item) && isOnOrBefore(dayOf(item.nextDueDate), endOf(month))) return 'unpaid';
  // Bản ghi cũ không lưu kỳ được trả (cycleDate) thì chỉ còn ngày bấm trả để dựa vào.
  const paid = Array.isArray(item?.history)
    && item.history.some((entry) => dayOf(entry?.cycleDate || entry?.paidDate).startsWith(month));
  return paid ? 'paid' : 'later';
}

/**
 * Khoản chi định kỳ của một tháng. `unpaidPeriods` lớn hơn `unpaidItems` khi có khoản nợ nhiều kỳ.
 * `paidAmount` là tiền thật đã chi trong tháng, nên tính theo ngày trả, kể cả khi trả cho kỳ của tháng khác.
 */
export function summarizeRecurringMonth(items, month) {
  const summary = { paidItems: 0, unpaidItems: 0, unpaidPeriods: 0, unpaidAmount: 0, paidAmount: 0 };
  for (const item of items || []) {
    if (isRecurringIncome(item)) continue;
    for (const entry of item.history || []) {
      if (dayOf(entry?.paidDate).startsWith(month)) summary.paidAmount += Number(entry.amount) || 0;
    }
    const status = getRecurringStatus(item, month);
    if (status === 'unpaid') {
      const periods = unpaidDueDates(item, endOf(month)).length;
      summary.unpaidItems += 1;
      summary.unpaidPeriods += periods;
      summary.unpaidAmount += periods * (Number(item.amount) || 0);
    } else if (status === 'paid' && item.active !== false && !isInstallmentEnded(item)) summary.paidItems += 1;
  }
  return summary;
}
