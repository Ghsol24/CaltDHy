// Phép tính thuần cho màn Sổ nợ (không React, không store) để test được riêng.
// Một khoản từ GET /api/debts: { id, direction: 'lent' | 'borrowed', person, amount, startDate,
// dueDate, note, payments: [{ id, amount, date, note }], createdAt }. 'lent' = họ nợ bạn,
// 'borrowed' = bạn nợ họ. Ngày luôn là chuỗi YYYY-MM-DD theo giờ địa phương.

/** Còn từng này ngày nữa tới hạn thì coi là "sắp đến hạn". */
export const SOON_DAYS = 5;

const MS_PER_DAY = 86400000;
const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / MS_PER_DAY);

/** Số ngày từ `from` tới `to` (âm khi `to` đã qua). */
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);

/**
 * Khoá gom các khoản của cùng một người: dấu tiếng Việt dạng NFC, một khoảng trắng, chữ thường.
 * "Minh Quân", "minh  quân" và "Minh Quân" gõ bằng dấu rời (NFD) cho cùng một khoá.
 */
export function personKey(name) {
  return String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
}

/** Khoá tìm kiếm: như personKey nhưng bỏ dấu, để gõ "quan" vẫn ra "Quân". */
export function searchKey(text) {
  return personKey(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

/** Chuẩn hoá một khoản và tính lại đã trả / còn lại từ chính các lần trả. */
export function enrichDebt(debt) {
  const payments = (Array.isArray(debt?.payments) ? debt.payments : []).map((payment) => ({
    id: String(payment.id ?? payment._id ?? ''),
    amount: Number(payment.amount) || 0,
    date: payment.date || '',
    note: payment.note || '',
  }));
  const amount = Number(debt?.amount) || 0;
  const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const remaining = Math.max(0, amount - paid);
  return {
    id: String(debt?.id ?? debt?._id ?? ''),
    direction: debt?.direction === 'borrowed' ? 'borrowed' : 'lent',
    person: String(debt?.person ?? '').trim(),
    amount,
    startDate: debt?.startDate || '',
    dueDate: debt?.dueDate || null,
    note: debt?.note || '',
    payments,
    paid,
    remaining,
    settled: remaining === 0,
    createdAt: debt?.createdAt || '',
  };
}

/** Tình trạng hạn của một khoản: 'overdue' | 'today' | 'soon' | 'later' | 'none'. */
export function dueStatus(debt, today) {
  if (debt.settled || !debt.dueDate) return { tone: 'none', days: null };
  const days = daysBetween(today, debt.dueDate);
  if (days < 0) return { tone: 'overdue', days };
  if (days === 0) return { tone: 'today', days };
  if (days <= SOON_DAYS) return { tone: 'soon', days };
  return { tone: 'later', days };
}

const isUrgent = (status) => status.tone === 'overdue' || status.tone === 'today' || status.tone === 'soon';
const byStart = (a, b) => a.startDate.localeCompare(b.startDate) || a.createdAt.localeCompare(b.createdAt);

/**
 * Dòng thời gian của một người: mỗi khoản là một sự kiện ngày bắt đầu, mỗi lần trả là một sự kiện.
 * Số dư chạy tính riêng hai chiều (owedToYou: họ còn nợ bạn, youOwe: bạn còn nợ họ), không gộp ròng,
 * vì đó là hai sổ riêng: trả khoản này không làm giảm khoản kia.
 */
export function threadEvents(debts) {
  const events = [];
  for (const debt of [...debts].sort(byStart)) {
    events.push({ kind: 'debt', key: `debt:${debt.id}`, date: debt.startDate, debt });
    for (const payment of debt.payments) {
      events.push({ kind: 'payment', key: `payment:${payment.id}`, date: payment.date, debt, payment });
    }
  }
  // Cùng ngày thì khoản nợ đứng trước lần trả; còn lại giữ nguyên thứ tự (sort ổn định).
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'debt' ? -1 : 1));
  let owedToYou = 0;
  let youOwe = 0;
  return events.map((event) => {
    const delta = event.kind === 'debt' ? event.debt.amount : -event.payment.amount;
    if (event.debt.direction === 'lent') owedToYou += delta;
    else youOwe += delta;
    return { ...event, balance: { owedToYou, youOwe } };
  });
}

function summarizePerson(key, debts, today) {
  const sorted = [...debts].sort(byStart);
  // Tên hiển thị theo cách viết của khoản tạo gần nhất.
  const newest = [...debts].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.startDate.localeCompare(a.startDate))[0];
  const open = sorted.filter((debt) => !debt.settled);
  const owedToYou = open.filter((debt) => debt.direction === 'lent').reduce((sum, debt) => sum + debt.remaining, 0);
  const youOwe = open.filter((debt) => debt.direction === 'borrowed').reduce((sum, debt) => sum + debt.remaining, 0);
  const urgent = open
    .map((debt) => ({ debt, ...dueStatus(debt, today) }))
    .filter(isUrgent)
    .sort((a, b) => a.days - b.days)[0] || null;
  const events = threadEvents(sorted);
  return {
    key,
    name: newest.person,
    debts: sorted,
    openCount: open.length,
    owedToYou,
    youOwe,
    settled: open.length === 0,
    urgent,
    lastEvent: events[events.length - 1] || null,
    firstDate: sorted[0]?.startDate || '',
  };
}

function comparePeople(a, b) {
  if (a.settled !== b.settled) return a.settled ? 1 : -1;
  if (Boolean(a.urgent) !== Boolean(b.urgent)) return a.urgent ? -1 : 1;
  if (a.urgent && b.urgent && a.urgent.days !== b.urgent.days) return a.urgent.days - b.urgent.days;
  const openA = a.owedToYou + a.youOwe;
  const openB = b.owedToYou + b.youOwe;
  if (openA !== openB) return openB - openA;
  if (a.settled && b.settled) return (b.lastEvent?.date || '').localeCompare(a.lastEvent?.date || '');
  return a.name.localeCompare(b.name, 'vi');
}

/** Gom các khoản theo người (personKey), người cần chú ý (quá hạn, sắp hạn) lên đầu. */
export function groupPeople(debts, today) {
  const groups = new Map();
  for (const debt of debts) {
    const key = personKey(debt.person);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(debt);
  }
  return [...groups.entries()].map(([key, list]) => summarizePerson(key, list, today)).sort(comparePeople);
}

export const PEOPLE_TABS = ['open', 'lent', 'borrowed', 'settled'];

/**
 * Lọc theo trạng thái từng khoản, không theo số ròng: người có 2tr cho vay và 2tr đi vay đều
 * còn mở vẫn là "đang mở" (và hiện ở cả hai tab "Họ nợ", "Bạn nợ"), không phải "đã xong".
 */
export function filterPeople(people, tab, query = '') {
  const needle = searchKey(query);
  return people.filter((person) => {
    if (needle && !searchKey(person.name).includes(needle)) return false;
    if (tab === 'lent') return person.owedToYou > 0;
    if (tab === 'borrowed') return person.youOwe > 0;
    if (tab === 'settled') return person.settled;
    return !person.settled;
  });
}

/** Tổng cả sổ: họ nợ bạn / bạn nợ, và bao nhiêu người mỗi bên. */
export function bookTotals(people) {
  return people.reduce((totals, person) => ({
    owedToYou: totals.owedToYou + person.owedToYou,
    youOwe: totals.youOwe + person.youOwe,
    lentPeople: totals.lentPeople + (person.owedToYou > 0 ? 1 : 0),
    borrowedPeople: totals.borrowedPeople + (person.youOwe > 0 ? 1 : 0),
  }), { owedToYou: 0, youOwe: 0, lentPeople: 0, borrowedPeople: 0 });
}

/** Các chiều còn khoản mở với người này, theo thứ tự cố định lent rồi borrowed. */
export function openDirections(person) {
  return ['lent', 'borrowed'].filter((direction) => person.debts.some((debt) => debt.direction === direction && !debt.settled));
}

/** Các khoản mở của một chiều, khoản cần trả trước đứng đầu (hạn sớm nhất, rồi không hạn, cũ nhất trước). */
export function openDebtsFor(person, direction) {
  return person.debts
    .filter((debt) => debt.direction === direction && !debt.settled)
    .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') || byStart(a, b));
}

/** Khoản ô ghi trả chọn sẵn: quá hạn / gần hạn nhất, không có hạn thì cũ nhất. */
export function defaultDebtFor(person, direction) {
  return openDebtsFor(person, direction)[0] || null;
}

/**
 * Số điền nhanh cho ô ghi trả. "Một nửa" làm tròn tới nghìn đồng khi đủ lớn; không có khi
 * một nửa cũng chính là toàn bộ (còn 1 đồng).
 */
export function quickAmounts(remaining) {
  const whole = Math.max(0, Math.trunc(Number(remaining) || 0));
  if (whole <= 0) return { half: null, full: null };
  const half = whole >= 2000 ? Math.round(whole / 2000) * 1000 : Math.ceil(whole / 2);
  return { half: half > 0 && half < whole ? half : null, full: whole };
}

/** Lời ngắn về sự kiện cuối, dùng ở dòng người: "Quân trả 1.500.000" / "Cho vay 500.000"… */
export function lastEventKind(event) {
  if (!event) return null;
  if (event.kind === 'payment') return event.debt.direction === 'lent' ? 'theyPaid' : 'youPaid';
  return event.debt.direction === 'lent' ? 'youLent' : 'theyLent';
}

/** Tên gọi ngắn (chữ cuối) để lời thoại tự nhiên: "Minh Quân" → "Quân". */
export function givenName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return parts[parts.length - 1] || '';
}

/** Hai chữ cái đầu cho vòng monogram: "Minh Quân" → "MQ", "An" → "A". */
export function initials(name) {
  return String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((word) => word[0])
    .join('')
    .toLocaleUpperCase('vi');
}
