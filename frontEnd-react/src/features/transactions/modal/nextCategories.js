// Danh mục của khoản kế tiếp khi ghi bù liên tiếp ("Thêm tiếp"): những danh mục hay đi cùng ngày với
// các khoản đã ghi vào ngày đang chọn. Chỉ học từ sổ của chính người đang dùng, tính ngay trên máy họ.
const WINDOW_DAYS = 90;
const MIN_SHARED_DAYS = 2; // một cặp phải lặp lại ít nhất 2 ngày mới được coi là thói quen
const MIN_SCORE = 0.25; // và phải xảy ra ít nhất khoảng 1 trong 4 ngày
const PRIOR = 3; // sổ còn ngắn thì nghiêng về tỉ lệ chung, không tin vội một cặp mới gặp
export const NEXT_CATEGORY_COUNT = 2;

const keyOf = (name) => String(name || '').toLowerCase();

function isoDaysBefore(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}

/**
 * @param transactions sổ đang có trong store
 * @param categories danh mục chi tiêu của người dùng ({ name })
 * @param date ngày đang chọn trong form (YYYY-MM-DD)
 * @param justSaved danh mục vừa lưu: form đang giữ sẵn nó nên không cần chip
 * @returns tối đa `count` danh mục, điểm cao trước; rỗng khi chưa đủ căn cứ
 */
export function pickNextCategories(transactions, categories, { date, justSaved, count = NEXT_CATEGORY_COUNT }) {
  if (!date) return [];
  const byKey = new Map((categories || []).map((cat) => [keyOf(cat.name), cat]));
  const since = isoDaysBefore(date, WINDOW_DAYS);
  const days = new Map(); // ngày khác -> Map(danh mục -> số lần)
  const entered = new Set(); // đã ghi vào chính ngày đang chọn
  const used = new Map();
  for (const txn of transactions || []) {
    if (txn.type !== 'expense' || txn.installmentId || txn.jarId || txn.systemGenerated) continue;
    const key = keyOf(txn.category);
    const day = String(txn.date || '').slice(0, 10);
    if (!byKey.has(key) || day < since) continue;
    used.set(key, (used.get(key) || 0) + 1);
    if (day === date) { entered.add(key); continue; }
    if (!days.has(day)) days.set(day, new Map());
    days.get(day).set(key, (days.get(day).get(key) || 0) + 1);
  }
  if (entered.size === 0 || days.size === 0) return [];

  const all = [...days.values()];
  const ranked = [];
  for (const key of used.keys()) {
    if (key === keyOf(justSaved)) continue;
    let score = 0;
    let shared = 0;
    if (entered.has(key)) {
      // Đã ghi hôm đó: chỉ gợi ý lại nếu thường có từ hai khoản một ngày (ăn trưa rồi ăn tối).
      const withKey = all.filter((day) => day.has(key));
      shared = withKey.filter((day) => day.get(key) > 1).length;
      score = (shared + 0.3) / (withKey.length + 2);
    } else {
      const base = all.filter((day) => day.has(key)).length / all.length;
      for (const other of entered) {
        const withOther = all.filter((day) => day.has(other));
        const both = withOther.filter((day) => day.has(key)).length;
        shared = Math.max(shared, both);
        score += (both + PRIOR * base) / (withOther.length + PRIOR);
      }
      score /= entered.size;
    }
    if (shared >= MIN_SHARED_DAYS && score >= MIN_SCORE) ranked.push({ cat: byKey.get(key), score, used: used.get(key) });
  }
  return ranked.sort((a, b) => b.score - a.score || b.used - a.used).slice(0, count).map((entry) => entry.cat);
}
