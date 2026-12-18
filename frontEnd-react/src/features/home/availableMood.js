/**
 * Nét mặt của Jerry trên thẻ "Có thể chi": số tiền còn chi được có đủ cho những ngày còn lại
 * của tháng không, nếu vẫn chi như trung bình từ đầu tháng tới nay.
 * - joy: đủ cho cả những ngày còn lại (hoặc tháng này chưa chi gì)
 * - calm: đủ từ một nửa trở lên
 * - worried: chưa tới một nửa, hoặc không còn gì để chi
 * Mốc 100% / 50% là số tạm đặt.
 */
export function availableMood({ available, spent, now = new Date() }) {
  if (!(Number(available) > 0)) return 'worried';
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const perDay = Math.max(0, Number(spent) || 0) / day;
  if (!(perDay > 0)) return 'joy';
  const ratio = Number(available) / (perDay * (daysInMonth - day + 1));
  if (ratio >= 1) return 'joy';
  return ratio >= 0.5 ? 'calm' : 'worried';
}
