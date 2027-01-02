import { isInstallmentEnded, isRecurringIncome } from '../../../utils/installmentTerm.js';
import { getRecurringStatus, nextDueDateAfter, unpaidDueDates } from '../../../utils/recurringPeriod.js';

/** Các nhóm khoản chi của phiếu, theo thứ tự trên giấy. */
export const SLIP_GROUPS = ['now', 'soon', 'rest', 'later', 'paid'];
const SOON_DAYS = 10;

const dayOf = (value) => (typeof value === 'string' ? value.split('T')[0] : '');
const toUtc = (date) => Date.UTC(...date.split('-').map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / 86400000);

/**
 * Chỗ của một khoản trên phiếu. Kỳ kế tiếp còn 1–10 ngày luôn ở "Trong 10 ngày tới", kể cả khi nó rơi sang
 * tháng sau và tháng này đã trả: nhìn theo tháng thì khoản ngày 1 bị ghi "Đã trả tháng này" và dễ quên.
 */
function groupOf(item, month, today) {
  const due = dayOf(item.nextDueDate);
  const status = getRecurringStatus(item, month);
  const daysLeft = due ? daysBetween(today, due) : null;
  if (daysLeft !== null && daysLeft <= 0) return 'now';
  if (daysLeft !== null && daysLeft <= SOON_DAYS) return 'soon';
  if (status === 'paid') return 'paid';
  return status === 'unpaid' ? 'rest' : 'later';
}

const latestPeriod = (item) => dayOf(item.history?.[0]?.cycleDate);

/**
 * Khoản bấm trả trong lượt mở trang này được ghim: đứng yên ở dòng cũ cho tới khi rời trang. Chỉ còn hiệu lực khi
 * kỳ đã ghim vẫn là kỳ vừa trả hoặc kỳ đang chờ trả; sửa lịch của khoản thì nó về đúng nhóm.
 */
const pinOf = (item, pins) => {
  const pin = pins[item.id];
  return pin && [dayOf(item.nextDueDate), latestPeriod(item)].includes(pin.period) ? pin : null;
};

function toRow(item, { month, today, pins, pending }) {
  const due = dayOf(item.nextDueDate);
  const latest = latestPeriod(item);
  const pin = pinOf(item, pins);
  const isPaying = pending[item.id] === 'pay' && pin?.period === due;
  const isUndoing = Boolean(latest) && pin?.undoing === latest;
  const group = pin?.group || groupOf(item, month, today);
  const ended = isInstallmentEnded(item);
  // Còn nợ kỳ nữa thì dòng chuyển sang kỳ tiếp theo với ô trống, không giữ đồng xu.
  const isPaidNow = pin?.period === latest;
  let isPaid = group === 'paid';
  if (isPaidNow) isPaid = ended || getRecurringStatus(item, month) !== 'unpaid';
  // Vừa hoàn tác kỳ trả trước của một khoản tháng này đã trả: đồng xu của tháng này vẫn còn.
  else if (pin) isPaid = pin.sortPaid && getRecurringStatus(item, month) === 'paid';
  const coin = isPaying || (isPaid && !isUndoing);

  let period = due;
  if (isUndoing) period = latest;
  else if (coin && !isPaying) period = latest || dayOf(item.history?.[0]?.paidDate) || due;

  return {
    id: item.id,
    item,
    group,
    coin,
    isIncome: isRecurringIncome(item),
    pin,
    // Vừa trả trong lượt mở trang này: hoàn tác ngay, không hỏi lại.
    isFresh: coin && isPaidNow,
    canUndo: coin && Boolean(latest) && !isPaying,
    period,
    daysLeft: period ? daysBetween(today, period) : null,
    nextPeriod: isPaying ? nextDueDateAfter(due, item.cycle, item.dueDay) : due,
    isLastPeriod: coin && !isPaying && ended,
    unpaidPeriods: coin ? 0 : unpaidDueDates(item, `${month}-31`).length,
    // Thứ tự trong nhóm: giữ nguyên theo lúc ghim để dòng không đổi chỗ dưới ngón tay.
    sortDate: pin?.sortDate || period,
    sortPaid: pin ? pin.sortPaid : coin,
  };
}

const byDate = (a, b) => (a.sortDate || '9').localeCompare(b.sortDate || '9') || (a.item.name || '').localeCompare(b.item.name || '');

/**
 * Dựng phiếu từ danh sách khoản định kỳ.
 * @param {any[]} items
 * @param {{ month: string, today: string, pins?: Record<string, any>, pending?: Record<string, string> }} options
 *   `month` là 'YYYY-MM', `today` là 'YYYY-MM-DD' theo giờ máy.
 */
export function buildRecurringSlip(items, { month, today, pins = {}, pending = {} }) {
  const expenses = [];
  const income = [];
  const inactive = [];
  for (const item of items || []) {
    const isPaused = item.active === false;
    const ended = isInstallmentEnded(item);
    const pin = pinOf(item, pins);
    // Trả xong kỳ cuối trong lượt này thì dòng vẫn đứng yên với đồng xu, lần sau mới xuống mục đã kết thúc.
    if (isPaused || (ended && pin?.period !== latestPeriod(item))) {
      inactive.push({ id: item.id, item, ended, isIncome: isRecurringIncome(item), period: dayOf(ended ? item.endDate : item.nextDueDate) });
      continue;
    }
    const row = toRow(item, { month, today, pins, pending });
    (row.isIncome ? income : expenses).push(row);
  }
  expenses.sort(byDate);
  income.sort((a, b) => Number(a.sortPaid) - Number(b.sortPaid) || byDate(a, b));
  inactive.sort((a, b) => Number(a.ended) - Number(b.ended) || (a.item.name || '').localeCompare(b.item.name || ''));

  const groups = SLIP_GROUPS
    .map((key) => ({ key, rows: expenses.filter((row) => row.group === key) }))
    .concat({ key: 'income', rows: income })
    .filter((group) => group.rows.length > 0);
  return { groups, inactive };
}

/** Ghim dòng tại chỗ trước khi trả kỳ `row.item.nextDueDate`. Trả tiếp kỳ nữa thì vẫn giữ chỗ cũ. */
export const pinRow = (row) => ({
  group: row.group,
  sortDate: row.sortDate,
  sortPaid: row.sortPaid,
  period: dayOf(row.item.nextDueDate),
});
