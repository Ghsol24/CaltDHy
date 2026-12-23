// Nhận xét tiến độ của hũ có ngày hạn: phần tiền đã tích lũy so với phần thời gian đã trôi.

const pad = (value) => String(value).padStart(2, '0');

// Số thứ tự ngày của 'YYYY-MM-DD'; thời điểm có giờ thì lấy ngày theo máy người dùng.
function dayNumber(value) {
  if (!value) return null;
  let day = value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / 86400000;
}

/** Thiếu hơn chừng này điểm phần trăm so với thời gian đã trôi thì coi là chậm. */
const TOLERANCE = 0.1;

/**
 * @returns {'overdue' | 'behind' | 'ontrack' | null} null khi không đủ dữ liệu để nhận xét
 *   (hũ không đặt hạn, hoặc không biết ngày tạo).
 */
export function jarPace(jar, today) {
  const target = Number(jar.target) || 0;
  const current = Number(jar.current) || 0;
  const due = dayNumber(jar.targetDate);
  const now = dayNumber(today);
  if (due === null || now === null || target <= 0) return null;
  if (current >= target) return 'ontrack';
  if (due < now) return 'overdue';
  const created = dayNumber(jar.createdAt);
  if (created === null) return null;
  const elapsed = due > created ? Math.min(1, Math.max(0, (now - created) / (due - created))) : 1;
  return elapsed - current / target > TOLERANCE + 1e-9 ? 'behind' : 'ontrack';
}
