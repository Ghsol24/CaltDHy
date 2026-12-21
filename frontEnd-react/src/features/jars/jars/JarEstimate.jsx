import React from 'react';
import { estimateJarCompletion } from '../../../utils/forecast';
import { formatCurrency, formatDate } from '../../../utils/formatters';
import { useTranslation } from '../../../i18n/useTranslation';

const COPY = {
  vi: { eta: (date, monthly) => `Dự kiến đạt ${date} (khoảng ${monthly}/tháng)`, late: 'Trễ hơn hạn đã đặt' },
  en: { eta: (date, monthly) => `Expected by ${date} (about ${monthly}/month)`, late: 'Later than your target date' },
  'zh-CN': { eta: (date, monthly) => `预计 ${date} 达成（约每月 ${monthly}）`, late: '晚于设定的期限' }
};

/** Ngày dự kiến đầy hũ theo số nạp ròng 90 ngày gần nhất. Chưa đủ dữ liệu hoặc đã đủ tiền thì không hiện gì. */
export function JarEstimate({ jar }) {
  const { lang } = useTranslation();
  if (!(Number(jar.target) > 0)) return null;
  const estimate = estimateJarCompletion(jar);
  if (estimate.done || estimate.stalled) return null;
  const copy = COPY[lang] || COPY.vi;
  return (
    <span className={`jar-estimate${estimate.late ? ' is-late' : ''}`}>
      {copy.eta(formatDate(estimate.date, 'short', { locale: lang }), formatCurrency(estimate.monthly))}
      {estimate.late && ` · ${copy.late}`}
    </span>
  );
}
