// Phần tính của màn Jerry chào: 3 câu trả lời → hạn mức tháng và hũ dự phòng. Hàm thuần để test được.
// Mọi khoản được đếm bằng đồng xu: xu bỏ vào hũ rồi thì không còn để xếp vào ngăn ví.

export const HOUSING_CATEGORY = 'Housing & Bills';
export const OTHER_CATEGORY = 'Other Expense';

// Cách chia phần còn lại (sau tiền nhà và phần để dành). Chỉ là gợi ý, người dùng sửa được ngay.
export const POCKETS = [
  { category: 'Food & Dining', weight: 50 },
  { category: 'Transportation', weight: 15 },
  { category: 'Shopping', weight: 10 },
  { category: 'Entertainment', weight: 10 },
  { category: 'Health & Beauty', weight: 5 },
  { category: OTHER_CATEGORY, weight: 10 },
];

// Ngưỡng tâm trạng của Jerry, theo % thu nhập (số đã làm tròn như đang hiện trên màn hình).
// Nhà + hóa đơn: trên 30% là gánh nặng, trên 50% là rất nặng (mốc của HUD, tính cả điện nước).
// Để dành: 10% là khởi đầu tốt (6 chiếc lọ), 20% là mức của quy tắc 50/30/20.
export const HOUSING_HEAVY_PERCENT = 30;
export const HOUSING_SEVERE_PERCENT = 50;
export const SAVING_GOOD_PERCENT = 10;
export const SAVING_GREAT_PERCENT = 20;
// Còn dưới mức này mỗi ngày thì Jerry lo, dù để dành được nhiều.
export const TIGHT_DAY_AMOUNT = 60000;

export const MIN_INCOME = 100000;
const MIN_REST = 10000;
const MAX_COINS = 48;
// Hũ trên màn hình chứa được chừng này xu.
export const JAR_CAPACITY = 27;
const MAX_JAR_SHARE = 0.7;

// Hũ "Quỹ dự phòng": 3 tháng chi tiêu là mức tối thiểu hay được khuyên.
const FUND_MONTHS = 3;
const FUND_MAX_MONTHS = 60;

const MAX_DIGITS = 10;

/** Giữ lại chữ số, bỏ số 0 ở đầu, chặn ở 10 chữ số. */
export function cleanAmount(text) {
  return String(text ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS);
}

/** Mệnh giá một đồng xu: số tròn (1, 2, 5 × 10ⁿ) nhỏ nhất để cả phần còn lại không quá 48 xu. */
export function coinValue(rest) {
  for (let power = 1000; power <= 1e10; power *= 10) {
    for (const step of [1, 2, 5]) {
      if (rest / (power * step) <= MAX_COINS) return power * step;
    }
  }
  return 1e10;
}

/** Chia `total` đồng xu theo tỷ lệ của POCKETS, không rơi mất xu nào. */
export function shareCoins(total) {
  const raw = POCKETS.map((pocket) => (total * pocket.weight) / 100);
  const coins = raw.map(Math.floor);
  let left = total - coins.reduce((sum, count) => sum + count, 0);
  const byRemainder = raw.map((value, index) => ({ index, remainder: value - coins[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    coins[index] += 1;
    left -= 1;
  }
  return coins;
}

/**
 * Mọi con số suy ra từ câu trả lời.
 * @param {{ income?: string | number, housing?: string | number, jarCoins?: number, daysInMonth?: number }} [answers]
 */
export function getWelcomePlan({ income = 0, housing = 0, jarCoins = 0, daysInMonth = 30 } = {}) {
  const incomeAmount = Number(income) || 0;
  const housingAmount = Number(housing) || 0;
  const rest = Math.max(0, incomeAmount - housingAmount);
  const coin = coinValue(rest);
  const totalCoins = Math.floor(rest / coin);
  const jarMax = Math.min(JAR_CAPACITY, Math.floor(totalCoins * MAX_JAR_SHARE));
  const jar = Math.min(Math.max(0, Math.round(jarCoins) || 0), jarMax);
  const saving = jar * coin;
  const percent = (amount) => (incomeAmount > 0 ? Math.round((amount / incomeAmount) * 100) : 0);
  return {
    income: incomeAmount,
    housing: housingAmount,
    rest,
    coin,
    jar,
    jarMax,
    saving,
    // Phần lẻ không đủ một xu: dồn vào "Chi tiêu khác" để cộng lại vẫn đúng bằng thu nhập.
    oddAmount: rest - totalCoins * coin,
    pocketCoins: totalCoins - jar,
    enoughIncome: incomeAmount >= MIN_INCOME,
    nothingLeft: incomeAmount > 0 && rest < MIN_REST,
    housingPercent: percent(housingAmount),
    savingPercent: percent(saving),
    perDay: Math.floor((rest - saving) / Math.max(1, daysInMonth) / 1000) * 1000,
  };
}

/** Số tiền của từng ngăn, cùng thứ tự với POCKETS. */
export function getPocketAmounts(plan, coins) {
  return POCKETS.map((pocket, index) => (coins[index] || 0) * plan.coin
    + (pocket.category === OTHER_CATEGORY ? plan.oddAmount : 0));
}

/** Hạn mức gửi lên server: { [tên danh mục]: số tiền }, bỏ ngăn trống. */
export function getWelcomeLimits(plan, coins) {
  const amounts = getPocketAmounts(plan, coins);
  const limits = plan.housing > 0 ? { [HOUSING_CATEGORY]: plan.housing } : {};
  POCKETS.forEach((pocket, index) => {
    if (amounts[index] > 0) limits[pocket.category] = amounts[index];
  });
  return limits;
}

/**
 * Hũ "Quỹ dự phòng" cho số để dành mỗi tháng, hoặc null khi không để dành. Hũ chưa có tiền thật nên
 * không gửi `current`; hạn được tính để "cần góp mỗi tháng" trong app khớp với số người dùng chọn.
 */
export function getEmergencyFund(plan, today = new Date()) {
  if (plan.saving <= 0) return null;
  const target = FUND_MONTHS * (plan.income - plan.saving);
  const months = Math.ceil(target / plan.saving);
  if (months > FUND_MAX_MONTHS) return { target, targetDate: null };
  const due = new Date(today.getFullYear(), today.getMonth() + months, 1);
  const lastDay = new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastDay);
  const pad = (value) => String(value).padStart(2, '0');
  return { target, targetDate: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(day)}` };
}

/** Tâm trạng của Jerry ở từng bước: 'calm' | 'sad' | 'down' | 'glad' | 'joy'. */
export function getJerryMood(step, plan) {
  if (step === 'housing') {
    if (plan.nothingLeft || plan.housingPercent > HOUSING_SEVERE_PERCENT) return 'down';
    return plan.housingPercent > HOUSING_HEAVY_PERCENT ? 'sad' : 'calm';
  }
  if (step === 'done') return 'joy';
  if (step !== 'saving' || plan.jar === 0) return 'calm';
  if (plan.perDay < TIGHT_DAY_AMOUNT) return 'sad';
  if (plan.savingPercent >= SAVING_GREAT_PERCENT) return 'joy';
  return plan.savingPercent >= SAVING_GOOD_PERCENT ? 'glad' : 'calm';
}
