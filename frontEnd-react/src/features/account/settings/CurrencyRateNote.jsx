import React, { useEffect } from 'react';
import { formatDate, formatNumber } from '../../../utils/formatters';
import { useTranslation } from '../../../i18n/useTranslation';
import { useCurrencyStore } from '../../../stores/useCurrencyStore';

// "Nguồn: X · Cập nhật: Y" với X là liên kết tới nhà cung cấp khi có (điều khoản nguồn yêu cầu ghi nguồn).
function ExchangeRateMeta({ exchangeRate, lang, t }) {
  const asOf = formatDate(exchangeRate.asOf, 'short', { locale: lang });
  const marker = '\u0000';
  const [before, after = ''] = t('settings.exchangeRateMeta', { source: marker, asOf }).split(marker);
  const source = exchangeRate.sourceUrl
    ? <a href={exchangeRate.sourceUrl} target="_blank" rel="noopener noreferrer">{exchangeRate.source}</a>
    : exchangeRate.source;
  return <>{before}{source}{after}</>;
}

/** Tỷ giá đang dùng và nguồn, hoặc lý do chưa chọn được USD. Tự lấy tỷ giá khi hiện ra. */
export function CurrencyRateNote() {
  const { lang, t } = useTranslation();
  const usdAvailable = useCurrencyStore((state) => state.usdAvailable);
  const exchangeRate = useCurrencyStore((state) => state.exchangeRate);
  const rateStatus = useCurrencyStore((state) => state.rateStatus);
  const loadExchangeRate = useCurrencyStore((state) => state.loadExchangeRate);
  useEffect(() => { void loadExchangeRate(); }, [loadExchangeRate]);

  return !usdAvailable ? (
    <div id="usd-rate-unavailable" className="settings-info-note" role="note" aria-live="polite">
      {t(rateStatus === 'loading' ? 'settings.exchangeRateLoading' : 'settings.usdUnavailable')}
    </div>
  ) : (
    <div className="settings-info-note" role="note">
      {t('settings.exchangeRate', { rate: formatNumber(exchangeRate.vndPerUsd, { locale: lang }) })}<br />
      <ExchangeRateMeta exchangeRate={exchangeRate} lang={lang} t={t} />
    </div>
  );
}
