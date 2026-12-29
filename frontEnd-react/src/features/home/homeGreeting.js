import { translateChoice } from '../../i18n/translations';

/** Buổi trong ngày theo giờ máy: sáng 5-10, giữa ngày 11-16, tối 17-21, còn lại là khuya. */
export function greetingSlot(now = new Date()) {
  const hour = now.getHours();
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'midday';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'late';
}

/** Khóa `ngày:buổi` (ngày theo giờ máy): đổi khi sang buổi mới để câu chào đổi theo. */
export function greetingKey(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}:${greetingSlot(now)}`;
}

/**
 * Câu Jerry nói trong một buổi. `season` là dịp lấy từ `seasonFor` (`null`: ngày thường hoặc đã tắt trang trí);
 * `roll` (0 ≤ roll < 1) bốc câu trong danh sách.
 */
export function jerryLine(lang, season, slot, roll) {
  return translateChoice(lang, `home.jerry.${slot}`, roll);
}
