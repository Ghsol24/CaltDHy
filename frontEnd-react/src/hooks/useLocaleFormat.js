import { useMemo } from 'react';
import { useLangStore } from '../stores/useLangStore';
import { useCurrencyStore } from '../stores/useCurrencyStore';
import { formatCurrency, formatDate, formatNumber } from '../utils/formatters';

/**
 * Định dạng tiền, ngày và số theo ngôn ngữ và tiền tệ hiển thị đang chọn.
 *
 * Hook subscribe `lang` (useLangStore) và `displayCurrency` (useCurrencyStore), nên
 * component tự vẽ lại khi người dùng đổi một trong hai, không cần `key` ở AppShell.
 * Ba hàm trả về giữ nguyên chữ ký của hàm cùng tên trong `utils/formatters.js` và
 * gắn sẵn `locale` (cùng `currency` cho tiền); `options` truyền vào vẫn ghi đè được.
 *
 * Danh tính của các hàm chỉ đổi khi ngôn ngữ, tiền tệ hoặc tỷ giá USD đang dùng đổi,
 * nên đưa thẳng chúng vào mảng phụ thuộc của `useMemo`/`useCallback`:
 *
 *   const { formatCurrency } = useLocaleFormat();
 *   const total = useMemo(() => formatCurrency(sum), [formatCurrency, sum]);
 *
 * Chỉ dùng để hiển thị. Số tiền tính toán, gửi API hay lưu trữ vẫn là VND.
 */
export function useLocaleFormat() {
  const locale = useLangStore((state) => state.lang);
  const currency = useCurrencyStore((state) => state.displayCurrency);
  // Tỷ giá có thể được làm mới khi đang hiển thị USD: số tiền đã định dạng phải theo bản mới.
  const vndPerUsd = useCurrencyStore((state) => (
    state.displayCurrency === 'USD' ? state.exchangeRate?.vndPerUsd ?? null : null
  ));

  return useMemo(() => {
    const currencyOptions = vndPerUsd ? { locale, currency, vndPerUsd } : { locale, currency };
    return {
      locale,
      currency,
      formatCurrency: (value, options) => formatCurrency(value, { ...currencyOptions, ...options }),
      formatDate: (value, format, options) => formatDate(value, format, { locale, ...options }),
      formatNumber: (value, options) => formatNumber(value, { locale, ...options }),
    };
  }, [locale, currency, vndPerUsd]);
}
