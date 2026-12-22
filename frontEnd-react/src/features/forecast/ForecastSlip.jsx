import React, { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../../stores/useAuthStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { useWalletStore } from '../../stores/useWalletStore';
import { useJarStore } from '../../stores/useJarStore';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { spendingService } from '../../services/spendingService';
import { useTranslation } from '../../i18n/useTranslation';
import { formatCurrency, formatDate, getLocalDateString, getLocalMonthString } from '../../utils/formatters';
import { forecastMonthEnd, monthRunway, PACE_FROM_DAY } from '../../utils/forecast';
import { isRecurringIncome } from '../../utils/installmentTerm';
import { unpaidDueDates } from '../../utils/recurringPeriod';
import { getForecastCopy } from './forecastCopy';
import { RunwayChart } from './RunwayChart';
import { markerFits } from './runwayGeometry';
import './forecast.css';

// Mức chi mỗi ngày là ước tính: làm tròn tới nghìn đồng cho dễ đọc, mức "vừa đủ" thì làm tròn xuống.
const roundPace = (value, round = Math.round) => (value >= 1000 ? round(value / 1000) * 1000 : round(value));

// "Ngày đã dự tính" của lần mở gần nhất, để quay lại Trang chủ thì tờ giấy có số ngay.
let expectedCache = { key: '', days: null };

/** Tờ giấy rút ra từ thẻ ví: tiền có thể chi còn đủ tới ngày nào, và chi bao nhiêu mỗi ngày thì vừa đủ. */
export function ForecastSlip() {
  const { lang } = useTranslation();
  const copy = getForecastCopy(lang);
  const userId = useAuthStore((state) => state.user?.id);
  const transactions = useTransactionStore((state) => state.transactions);
  const hasLoadedTransactions = useTransactionStore((state) => state.hasLoadedTransactions);
  const wallets = useWalletStore((state) => state.wallets);
  const jars = useJarStore((state) => state.jars);
  const installments = useJarStore((state) => state.installments);
  const navigateTo = useSpendingStore((state) => state.navigateTo);
  const month = getLocalMonthString();
  const today = getLocalDateString();
  const cacheKey = `${userId}:${month}`;
  // null: chưa biết. Chờ biết rồi mới hiện số, để câu "Đủ tiền tới…" không nhảy ngày ngay sau khi mở.
  const [expectedDays, setExpectedDays] = useState(() => (expectedCache.key === cacheKey ? expectedCache.days : null));

  useEffect(() => {
    // Mở app ở bất kỳ trang nào, SpendingPage cũng dựng Trang chủ một nhịp trước khi hiện khung chờ, nên hỏi
    // ngay ở lần dựng đó là hỏi thừa. Chưa có giao dịch thì cũng chưa có gì để dự báo.
    if (!hasLoadedTransactions) return undefined;
    let active = true;
    spendingService.getExpectedDays(month).then((response) => {
      expectedCache = { key: cacheKey, days: response.data || [] };
      if (active) setExpectedDays(expectedCache.days);
    }).catch(() => { if (active) setExpectedDays((days) => days || []); });
    return () => { active = false; };
  }, [hasLoadedTransactions, month, cacheKey]);

  const { forecast, runway } = useMemo(() => {
    const now = new Date(`${today}T12:00:00`);
    const result = forecastMonthEnd({ transactions, wallets, jars, installments, expectedDays: expectedDays || [], now });
    return { forecast: result, runway: monthRunway(result, now) };
  }, [transactions, wallets, jars, installments, expectedDays, today]);

  // Khoản đã tới hạn mà chưa xác nhận không nằm trong đường tiền (chỉ vẽ từ ngày mai), nên phải nói riêng.
  const overdueCount = useMemo(() => (installments || [])
    .filter((item) => !isRecurringIncome(item) && unpaidDueDates(item, today).length > 0).length, [installments, today]);

  const { mode, early, paced, points, safePace } = runway;
  const { upcoming } = forecast;
  const showDate = (date) => formatDate(date, 'short', { locale: lang });
  const endDate = showDate(runway.endDate);
  const firstItem = upcoming[0];
  const marker = upcoming.length === 1 && points.length > 0
    ? { day: Number(firstItem.date.slice(8, 10)) - Number(today.slice(8, 10)), date: showDate(firstItem.date), name: firstItem.name || '' }
    : null;
  // Đường đã nằm dưới 0 thì nhãn sẽ đè lên phần gạch chéo: khi đó khoản này ghi thành dòng chữ dưới hình.
  const aboveZero = marker && points.some((point) => point.day === marker.day && point.balance >= 0);
  const markerShown = Boolean(aboveZero && markerFits(marker.day, forecast.remainingDays, marker.name));
  const pace = copy.perDay(formatCurrency(roundPace(forecast.dailyPace)));
  const canPace = paced && safePace >= 1;

  const title = {
    last: () => copy.leftLast(formatCurrency(runway.endBalance)),
    empty: () => copy.empty,
    out: () => copy.out,
    short: () => copy.enoughUntil(showDate(runway.lastGoodDate)),
    scheduled: () => copy.leftExact(formatCurrency(runway.endBalance)),
    ok: () => copy.left(formatCurrency(runway.endBalance)),
  }[mode]();

  let note = null;
  if (mode === 'last') note = copy.lastNote(formatCurrency(forecast.income), formatCurrency(forecast.expense));
  else if (mode === 'out') note = copy.outNote;
  else if (mode === 'ok') note = (upcoming.length ? copy.okNote : copy.okNoteNoItems)(formatCurrency(roundPace(forecast.dailyPace)));
  else if (mode === 'short' && !canPace) note = copy.scheduledOver;
  else if (mode !== 'short') note = early ? copy.earlyNote(PACE_FROM_DAY) : copy.emptyNote;

  return (
    <section className={`forecast-slip is-${mode}${expectedDays === null ? ' is-pending' : ''}`}
      aria-labelledby="forecast-title" aria-busy={expectedDays === null}>
      <div className="forecast-slip__body">
        <div className="forecast-slip__heading">
          <p>{mode === 'last' ? copy.kickerLast : mode === 'scheduled' ? copy.kickerScheduled : copy.kicker}</p>
          <h2 id="forecast-title">{title}</h2>
        </div>

        <div className="forecast-slip__figure">
          <RunwayChart mode={mode} points={points} days={forecast.remainingDays} marker={markerShown ? marker : null}
            endLabel={points.length > 0 && runway.endBalance < 0 ? `${endDate}: ${formatCurrency(runway.endBalance)}` : null}
            todayLabel={copy.today} zeroLabel={mode === 'out' ? '' : formatCurrency(0)} lastLabel={endDate}
            label={copy.chart(formatCurrency(runway.balanceNow), endDate, formatCurrency(runway.endBalance))} />
          {upcoming.length > 0 && !markerShown && mode !== 'last' && (
            <p className="forecast-slip__items">
              {upcoming.length === 1
                ? copy.oneItem(firstItem.name, showDate(firstItem.date), formatCurrency(firstItem.amount))
                : copy.manyItems(upcoming.length, showDate(firstItem.date))}
            </p>
          )}
        </div>

        <div className="forecast-slip__foot">
          {mode === 'short' && canPace && (
            <dl className="forecast-slip__pace">
              <div><dt>{copy.recentPace}</dt><dd>{pace}</dd></div>
              <span className="forecast-slip__arrow" aria-hidden="true">→</span>
              <div><dt>{copy.safePace(endDate)}</dt><dd className="is-safe">{copy.perDay(formatCurrency(roundPace(safePace, Math.floor)))}</dd></div>
            </dl>
          )}
          {note && <p className="forecast-slip__note">{note}</p>}
          {overdueCount > 0 && (
            <button type="button" className="forecast-slip__overdue" onClick={() => navigateTo('plan', 'recurring')}>
              {copy.overdue(overdueCount)} <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
