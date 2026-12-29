/**
 * Mùng 1 Tết theo lịch Việt Nam. Ghi sẵn từng năm vì lịch âm có trong trình duyệt (`Intl`, ca-chinese) tính
 * Tết 2027 là 7/2, trễ một ngày. Hết bảng thì chỉ còn mùa đông; muốn có Tết tiếp thì thêm năm vào đây.
 */
const TET = {
  2027: '2027-02-06',
  2028: '2028-01-26',
  2029: '2029-02-13',
  2030: '2030-02-02', // lịch Trung Quốc là 3/2
  2031: '2031-01-23',
};

const daysFrom = (start, day) => Math.round((Date.parse(day) - Date.parse(start)) / 86_400_000);

/**
 * Dịp của một ngày, `null` là ngày thường.
 * - Giao thừa tính là ngày liền trước mùng 1: tháng Chạp của mọi năm trong bảng chỉ có 29 ngày, không có
 *   ngày 30 Tết. Cũng vì vậy 23 tháng Chạp luôn là 7 ngày trước mùng 1.
 * @param {string} day ngày theo giờ máy, dạng `YYYY-MM-DD`
 * @returns {'winter' | 'beforeTet' | 'tetEve' | 'tet' | 'spring' | null}
 */
export function seasonFor(day) {
  const [year, month] = day.split('-');
  const tet = TET[year];
  const offset = tet ? daysFrom(tet, day) : NaN;
  if (offset >= -7 && offset < -1) return 'beforeTet';
  if (offset === -1) return 'tetEve';
  if (offset >= 0 && offset < 7) return 'tet';
  if (offset >= 7 && offset < 15) return 'spring'; // mùng 8 tới rằm
  if (month === '12' || offset < -7 || (!tet && month === '01')) return 'winter';
  return null;
}
