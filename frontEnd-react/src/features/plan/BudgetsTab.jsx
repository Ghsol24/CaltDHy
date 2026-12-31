import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { CategoryMark } from '../../components/ui/CategoryMark';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { useTransactionStore } from '../../stores/useTransactionStore';
import { BudgetEditModal } from './BudgetEditModal';
import { formatCurrency, formatPercent, formatDate, formatMonthYear, getLocalMonthString } from '../../utils/formatters';
import { BUDGET_WARN_PERCENT, limitMark } from '../../utils/financeMath';
import { monthPeriod, shiftMonth } from '../../utils/budgetPeriod';
import { buildBudgetModel } from '../../utils/budgetModel';
import { BulbOutlineIcon, AlertTriangleOutlineIcon } from '../../utils/categoryIcons';
import { useBudgetCopy } from './budgetCopy';
import { useTranslation } from '../../i18n/useTranslation';
import { PageHeader } from '../../components/ui/PageHeader';

import { Icon } from '../../components/ui/AppIcons';
import { Button } from '../../components/ui/Button';
import { CustomSelect } from '../../components/ui/CustomSelect';
import { useCommandRequest } from '../../hooks/useCommandRequest';
import './budgets-tab.css';
import './budgets.css';
// Colour follows how much of a limit is used, never the category itself.
const WARN_PERCENT = BUDGET_WARN_PERCENT;
// How far (in percentage points) spending may run ahead of the calendar before
// the month is flagged as "spending faster than planned".
const PACE_TOLERANCE = 10;
// Phones: a quick, clearly horizontal swipe on the month content changes month.
// Touches starting at the screen edges are left to the system back gesture.
const SWIPE_MIN_PX = 56;
const SWIPE_EDGE_PX = 24;
const SWIPE_MAX_MS = 700;
// Neighbouring months are fetched shortly after a month settles on screen.
const PREFETCH_DELAY_MS = 120;

function monthStartDate(monthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  return new Date(year, month - 1, 1);
}

function getMonthTimeline(monthStr, todayMonthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const period = monthPeriod(monthStr, todayMonthStr);
  if (period === 'current') {
    const day = new Date().getDate();
    return { period, day, daysInMonth, daysLeft: daysInMonth - day + 1, elapsedPercent: (day / daysInMonth) * 100 };
  }
  if (period === 'future') {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { period, daysInMonth, startsIn: Math.round((new Date(year, month - 1, 1) - today) / 86400000) };
  }
  return { period, daysInMonth };
}

function toneFor(percent, isOver) {
  if (isOver) return 'over';
  return percent >= WARN_PERCENT ? 'warn' : 'ok';
}

function roundDownToThousand(value) {
  return value >= 1000 ? Math.floor(value / 1000) * 1000 : Math.floor(value);
}


function ChevronIcon() {
  return (
    <Icon name="chevronRightAlt" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  );
}

function LimitedRow({ item, editable, period, onEdit, t }) {
  const { label } = useTranslation();
  const tone = toneFor(item.percent, item.isOver);
  const overAmount = item.isOver ? item.spent - item.limit : 0;
  const limitAt = limitMark(item.spent, item.limit);
  const Tag = editable ? 'button' : 'div';
  const interactiveProps = editable ? { type: 'button', onClick: () => onEdit(item.category) } : {};

  return (
    <Tag className={`bdash-row tone-${tone}${item.isOver ? ' is-over' : ''}`} {...interactiveProps}>
      <span className="bdash-row__icon" aria-hidden="true">
        <CategoryMark name={item.category} size={18} />
      </span>
      <span className="bdash-row__name">
        <span className="bdash-row__name-text" title={label(item.category)}>{label(item.category)}</span>
        {tone === 'warn' && period !== 'past' && <span className="bdash-row__soon">{t('budgets.soon')}</span>}
        {item.isOver && (
          <span
            className="bdash-row__alert"
            role="img"
            aria-label={t('budgets.overWarning', { amount: formatCurrency(overAmount) })}
            title={t('budgets.overWarning', { amount: formatCurrency(overAmount) })}
          >
            <AlertTriangleOutlineIcon size={15} color="currentColor" />
          </span>
        )}
      </span>
      <span className="bdash-row__track">
        <span className="bdash-bar">
          <span className={`bdash-bar__fill tone-${tone}${limitAt ? ' limit-over' : ''} bdash-bar__fill--box`}
            style={{ '--bdash-bar__fill-width': `${Math.min(100, item.percent)}%`, '--limit-at': limitAt }} />
        </span>
      </span>
      <span className={`bdash-row__pct tone-${tone}`}>{formatPercent(item.percent)}</span>
      <span className="bdash-row__amounts">
        <b>{formatCurrency(item.spent)}</b> / {formatCurrency(item.limit)}
      </span>
      <span className={`bdash-row__remaining tone-${tone}`}>
        {item.isOver ? (
          t('budgets.overAmount', { amount: formatCurrency(overAmount) })
        ) : period === 'past' ? (
          t('budgets.leftoverAmount', { amount: formatCurrency(item.remaining) })
        ) : (
          <>
            <span className="bdash-row__remaining-full">{t('budgets.remainingAmount', { amount: formatCurrency(item.remaining) })}</span>
            <span className="bdash-row__remaining-plain">{formatCurrency(item.remaining)}</span>
          </>
        )}
      </span>
      {editable && (
        <>
          <span className="bdash-row__chevron" aria-hidden="true"><ChevronIcon /></span>
          <span className="bdash-sr-only">{t('budgets.editRowHint')}</span>
        </>
      )}
    </Tag>
  );
}

function UnsetRow({ item, editable, onEdit, t }) {
  const { label } = useTranslation();
  const Tag = editable ? 'button' : 'div';
  const interactiveProps = editable ? { type: 'button', onClick: () => onEdit(item.category) } : {};

  return (
    <Tag className="bdash-row bdash-row--unset" {...interactiveProps}>
      <span className="bdash-row__icon" aria-hidden="true">
        <CategoryMark name={item.category} size={18} />
      </span>
      <span className="bdash-row__name">
        <span className="bdash-row__name-text" title={label(item.category)}>{label(item.category)}</span>
      </span>
      <span className="bdash-row__note">{t('budgets.unsetNote', { amount: formatCurrency(item.spent) })}</span>
      {editable && (
        <span className="bdash-row__action">
          {t('budgets.setLimitAction')} <span aria-hidden="true">→</span>
        </span>
      )}
    </Tag>
  );
}

export function BudgetsTab() {
  const t = useBudgetCopy();
  const selectedMonthRaw = useSpendingStore((s) => s.selectedMonth);
  const setSelectedMonth = useSpendingStore((s) => s.setSelectedMonth);
  const transactions = useTransactionStore((s) => s.transactions);
  const expenseCategories = useTransactionStore((s) => s.expenseCategories);
  const budgetsByMonth = useTransactionStore((s) => s.budgetsByMonth);
  const fetchBudgets = useTransactionStore((s) => s.fetchBudgets);
  const prefetchBudgetMonths = useTransactionStore((s) => s.prefetchBudgetMonths);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedCategoryToEdit, setSelectedCategoryToEdit] = useState(null);
  const [shownMonth, setShownMonth] = useState(null);
  const [failedMonth, setFailedMonth] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [sortBy, setSortBy] = useState('percent');
  const contentRef = useRef(null);
  const animatedMonthRef = useRef(null);
  const swipeRef = useRef(null);

  const localCurrentMonth = getLocalMonthString();
  const selectedMonth = selectedMonthRaw || localCurrentMonth;
  const selectedReady = Boolean(budgetsByMonth[selectedMonth]);
  // Months swap in one piece: until the selected month's limits are in, the last
  // complete month stays on screen, so spending and limits never mix two months.
  const displayedMonth = selectedReady ? selectedMonth : shownMonth;
  const loadError = !selectedReady && failedMonth === selectedMonth;
  const isSwitching = !selectedReady && !loadError;

  useEffect(() => {
    if (selectedReady && shownMonth !== selectedMonth) setShownMonth(selectedMonth);
  }, [selectedReady, selectedMonth, shownMonth]);

  // Load (or quietly revalidate) the selected month; cached months show at once.
  useEffect(() => {
    let active = true;
    setFailedMonth(null);
    fetchBudgets(selectedMonth).then((result) => {
      if (active && !result?.success) setFailedMonth(selectedMonth);
    });
    return () => { active = false; };
  }, [selectedMonth, fetchBudgets, retryCount]);

  useEffect(() => {
    if (!displayedMonth) return undefined;
    const timer = setTimeout(() => {
      prefetchBudgetMonths([shiftMonth(displayedMonth, -1), shiftMonth(displayedMonth, 1)]);
    }, PREFETCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [displayedMonth, prefetchBudgetMonths]);

  // A short fade and 12px shift in the direction of travel; bars morph on their own.
  useLayoutEffect(() => {
    const from = animatedMonthRef.current;
    animatedMonthRef.current = displayedMonth;
    const element = contentRef.current;
    if (!from || !displayedMonth || from === displayedMonth || typeof element?.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const direction = displayedMonth > from ? 1 : -1;
    element.animate([
      { opacity: 0.4, transform: `translateX(${direction * 12}px)` },
      { opacity: 1, transform: 'translateX(0)' }
    ], { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }, [displayedMonth]);

  const handlePrevMonth = () => setSelectedMonth(shiftMonth(selectedMonth, -1));
  const handleNextMonth = () => setSelectedMonth(shiftMonth(selectedMonth, 1));
  const handleResetToCurrentMonth = () => setSelectedMonth(localCurrentMonth);
  // Desktop: pointing at an arrow warms the next two months that way, so even a
  // double click lands on cached data.
  const warmMonths = (direction) => prefetchBudgetMonths([shiftMonth(selectedMonth, direction), shiftMonth(selectedMonth, 2 * direction)]);
  const handleMonthKeys = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') handlePrevMonth();
    else handleNextMonth();
  };

  const handleTouchStart = (event) => {
    const touch = event.touches[0];
    swipeRef.current = event.touches.length === 1 && touch.clientX > SWIPE_EDGE_PX
      && touch.clientX < window.innerWidth - SWIPE_EDGE_PX
      ? { x: touch.clientX, y: touch.clientY, at: Date.now() } : null;
  };
  const handleTouchEnd = (event) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || isEditModalOpen) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Date.now() - start.at > SWIPE_MAX_MS || Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < 2 * Math.abs(dy)) return;
    if (dx < 0) handleNextMonth();
    else handlePrevMonth();
  };

  const categoryNames = useMemo(() => (expenseCategories || []).map((c) => c.name), [expenseCategories]);
  const displayedBudgets = displayedMonth ? budgetsByMonth[displayedMonth]?.data : null;
  const model = useMemo(() => (displayedMonth && displayedBudgets
    ? buildBudgetModel({ transactions, month: displayedMonth, budgets: displayedBudgets, categoryNames })
    : null), [transactions, displayedMonth, displayedBudgets, categoryNames]);
  const previousMonth = displayedMonth ? shiftMonth(displayedMonth, -1) : null;
  const previousBudgets = previousMonth ? budgetsByMonth[previousMonth]?.data : null;
  const previousModel = useMemo(() => (previousBudgets
    ? buildBudgetModel({ transactions, month: previousMonth, budgets: previousBudgets, categoryNames })
    : null), [transactions, previousMonth, previousBudgets, categoryNames]);

  const timeline = useMemo(
    () => getMonthTimeline(displayedMonth || selectedMonth, localCurrentMonth),
    [displayedMonth, selectedMonth, localCurrentMonth]
  );
  const period = timeline.period;
  const isPastMonth = period === 'past';
  const canEdit = Boolean(model) && !isPastMonth && !isSwitching && !loadError;
  const onCurrentMonth = selectedMonth === localCurrentMonth;

  const handleOpenEdit = (category = null) => {
    if (!canEdit) return;
    setSelectedCategoryToEdit(category);
    setIsEditModalOpen(true);
  };
  // "Sửa hạn mức" from the command palette; a past month cannot be edited, so it just shows the page.
  useCommandRequest('edit-budgets', () => handleOpenEdit(), !isSwitching && (Boolean(model) || Boolean(loadError)));

  const monthDisplayLabel = formatDate(monthStartDate(selectedMonth), 'month');
  const hero = model && model.hasAnyLimit ? (() => {
    const { remaining, isOver, usedRaw, usedPercent, totalSpent, totalLimit, limited, overCount } = model;
    const heroTone = toneFor(usedPercent, isOver);
    const pace = period === 'current' && !isOver
      ? (usedRaw > timeline.elapsedPercent + PACE_TOLERANCE ? 'fast' : 'ok') : null;
    const paceDetail = t('budgets.paceDetail', {
      used: formatPercent(usedPercent), elapsed: formatPercent(Math.round(timeline.elapsedPercent || 0))
    });

    let label = t('budgets.heroRemaining');
    if (isOver) label = t('budgets.heroOver');
    else if (period === 'past') label = t('budgets.heroLeftover');
    else if (period === 'current') label = t('budgets.heroRemainingThisMonth');

    // Every period fills the same slots, so switching month never changes the height.
    let chip;
    if (isOver) chip = { tone: 'over', text: t('budgets.chipOver', { percent: formatPercent(usedPercent - 100) }) };
    else if (pace) chip = { tone: pace, text: t(pace === 'fast' ? 'budgets.paceFast' : 'budgets.paceOk'), detail: paceDetail };
    else if (period === 'past') chip = { tone: 'ok', text: t('budgets.chipLeftover', { percent: formatPercent(100 - usedPercent) }) };
    else chip = { tone: 'idle', text: t('budgets.chipNotStarted') };

    let marker;
    if (period === 'current') {
      // Vượt rồi thì cả thanh là số đã chi, nên "hôm nay" cũng co lại theo tỷ lệ hạn mức / số đã chi.
      const left = timeline.elapsedPercent * (isOver ? totalLimit / totalSpent : 1);
      const align = left < 14 ? 'start' : left > 86 ? 'end' : 'center';
      marker = { left, align, text: t('budgets.todayMarker', { day: timeline.day, days: timeline.daysInMonth }) };
    } else if (period === 'past') {
      marker = { left: 100, align: 'end', text: t('budgets.periodEnded', { days: timeline.daysInMonth }) };
    } else {
      marker = { left: 0, align: 'start', text: t('budgets.periodStarts', { date: formatDate(`${displayedMonth}-01`, 'compact') }) };
    }

    let stats;
    if (period === 'current') {
      stats = [
        { key: 'daily', label: t('budgets.dailyCapLabel'),
          value: remaining <= 0 ? t('budgets.dailyCapExhausted') : formatCurrency(roundDownToThousand(remaining / timeline.daysLeft)), tone: remaining <= 0 ? 'over' : null },
        { key: 'days', label: t('budgets.daysLeftLabel'), value: t('budgets.daysLeftValue', { count: timeline.daysLeft }) }
      ];
    } else if (period === 'past') {
      stats = [
        { key: 'average', label: t('budgets.avgDailyLabel'), value: formatCurrency(Math.round(totalSpent / timeline.daysInMonth)) },
        { key: 'overCount', label: t('budgets.overCountLabel'),
          value: t('budgets.overCountValue', { count: overCount, total: limited.length }), tone: overCount > 0 ? 'over' : null }
      ];
    } else {
      stats = [
        { key: 'dailyLimit', label: t('budgets.dailyLimitLabel'), value: formatCurrency(roundDownToThousand(totalLimit / timeline.daysInMonth)) },
        { key: 'startsIn', label: t('budgets.startsInLabel'), value: t('budgets.daysLeftValue', { count: timeline.startsIn }) }
      ];
    }

    // How the month before ended; the line keeps its height while that month loads.
    const previousLabel = formatMonthYear(monthStartDate(previousMonth), { omitCurrentYear: true });
    let previous = null;
    if (previousModel && !previousModel.hasAnyLimit) {
      previous = { tone: 'muted', text: t('budgets.prevNoLimit', { month: previousLabel }) };
    } else if (previousModel?.isOver) {
      previous = { tone: 'over', text: t('budgets.prevOver', { month: previousLabel, amount: formatCurrency(-previousModel.remaining) }) };
    } else if (previousModel) {
      previous = { tone: 'ok', text: t('budgets.prevLeftover', { month: previousLabel, amount: formatCurrency(previousModel.remaining) }) };
    }

    const previousInline = formatMonthYear(monthStartDate(previousMonth), { omitCurrentYear: true, lowercase: true });
    return { heroTone, label, chip, marker, stats, previous, previousInline, remaining, usedRaw, usedPercent, totalSpent, totalLimit,
      limitAt: limitMark(totalSpent, totalLimit) };
  })() : null;

  const { label: categoryLabel } = useTranslation();
  const limited = useMemo(() => {
    const rows = model?.limited || [];
    if (sortBy === 'remaining') return [...rows].sort((a, b) => (a.limit - a.spent) - (b.limit - b.spent));
    if (sortBy === 'name') return [...rows].sort((a, b) => categoryLabel(a.category).localeCompare(categoryLabel(b.category), 'vi'));
    return rows; // the model already orders by % used
  }, [model, sortBy, categoryLabel]);
  const unbudgeted = model?.unbudgeted || [];
  const showToday = period === 'current' && Boolean(hero);

  return (
    <div className="budgets-tab-container" role="region" aria-label="Quản lý ngân sách">
      {/* ── Header: title, month, one action ── */}
      <PageHeader
        icon="budgets"
        className="budgets-page-header bdash-header"
        title="Ngân sách"
        titleClassName="budgets-view-title"
        subtitle={t('budgets.subtitle')}
        period={(
          <div className="bdash-header__month">
            <div className="budget-month-selector" role="group" aria-label={t('budgets.monthPicker')}
              aria-keyshortcuts="ArrowLeft ArrowRight" onKeyDown={handleMonthKeys}>
              <button type="button" className="month-nav-btn month-nav-btn--prev" onClick={handlePrevMonth}
                onPointerEnter={() => warmMonths(-1)} onFocus={() => warmMonths(-1)}
                aria-label={t('budgets.prevMonth')} title={t('budgets.prevMonth')}>
                <Icon name="chevronLeft" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </button>
              <div className="month-current-display" aria-live="polite">
                <span className={`month-icon${isSwitching ? ' is-loading' : ''}`} aria-hidden="true">
                  <Icon name="calendar" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <span className="month-spinner" />
                </span>
                <strong className="month-name-text">{monthDisplayLabel}</strong>
              </div>
              <button type="button" className="month-nav-btn month-nav-btn--next" onClick={handleNextMonth}
                onPointerEnter={() => warmMonths(1)} onFocus={() => warmMonths(1)}
                aria-label={t('budgets.nextMonth')} title={t('budgets.nextMonth')}>
                <Icon name="chevronRight" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </button>
              {/* Always rendered so the switcher never changes size; idle on the current month. */}
              <button type="button" className={`month-today-btn${onCurrentMonth ? ' is-idle' : ''}`}
                onClick={handleResetToCurrentMonth} aria-hidden={onCurrentMonth || undefined}
                tabIndex={onCurrentMonth ? -1 : undefined}>
                {t('budgets.backToCurrent')}
              </button>
            </div>
          </div>
        )}
        actions={isPastMonth ? (
          <span className="bdash-closed" title={t('budgets.closedPeriodHint')}>
            <Icon name="lock" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <span>{t('budgets.closed')}</span>
          </span>
        ) : (
          <button
            type="button"
            className="bdash-edit-btn"
            onClick={() => handleOpenEdit(null)}
            disabled={!canEdit}
          >
            <Icon name="pencil" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <span>{model?.hasAnyLimit ? t('budgets.editLimits') : t('budgets.setupLimits')}</span>
          </button>
        )}
      />

      <div
        ref={contentRef}
        className="budget-month-data"
        aria-busy={isSwitching}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { swipeRef.current = null; }}
      >
        {loadError ? (
          <div className="budget-load-error" role="alert">
            <span>{t('budgets.loadFailed')}</span>
            <Button variant="secondary" onClick={() => setRetryCount((count) => count + 1)}>{t('common.tryAgain')}</Button>
          </div>
        ) : (
          <>
            {/* ── Hero: the one number that matters, plus where the month stands ── */}
            {!model ? (
              <section className="bdash-hero is-skeleton" aria-hidden="true">
                <span className="budget-skeleton-line is-label" />
                <span className="budget-skeleton-line is-value" />
                <span className="budget-skeleton-line is-meter" />
              </section>
            ) : hero ? (
              <section className={`bdash-hero tone-${hero.heroTone}`} aria-labelledby="bdash-hero-label">
                <div className="bdash-hero__top">
                  <div className="bdash-hero__headline">
                    <span id="bdash-hero-label" className="bdash-hero__label">{hero.label}</span>
                    <strong className="bdash-hero__value">{formatCurrency(Math.abs(hero.remaining))}</strong>
                  </div>
                  <span className={`bdash-chip is-${hero.chip.tone}`} title={hero.chip.detail}>
                    <i aria-hidden="true" />
                    {hero.chip.text}
                    {hero.chip.detail && <span className="bdash-sr-only"> — {hero.chip.detail}</span>}
                  </span>
                </div>

                <div className="bdash-hero__meter-labels">
                  <span>{t('budgets.spentShort')} <b>{formatCurrency(hero.totalSpent)}</b> · {formatPercent(hero.usedPercent)}</span>
                  <span>{t('budgets.limitShort')} <b className="bdash-hero__limit-value">{formatCurrency(hero.totalLimit)}</b></span>
                </div>
                <div
                  className="bdash-meter"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, hero.usedPercent)}
                  aria-label={t('budgets.progressLabel', { percent: formatPercent(hero.usedPercent) })}
                >
                  <span className={`bdash-meter__fill tone-${hero.heroTone}${hero.limitAt ? ' limit-over' : ''} bdash-meter__fill--box`}
                    style={{ '--bdash-meter__fill-width': `${Math.min(100, hero.usedRaw)}%`, '--limit-at': hero.limitAt }} />
                  {showToday && <span className="bdash-meter__today bdash-meter__today--pos" style={{ '--bdash-meter__today-left': `${hero.marker.left}%` }} />}
                </div>
                <div className="bdash-meter__today-row">
                  <span className={`bdash-meter__today-label align-${hero.marker.align} bdash-meter__today-label--pos`} style={{ '--bdash-meter__today-label-left': `${hero.marker.left}%` }}>
                    {hero.marker.text}
                  </span>
                </div>

                {/* The link is rendered even while that month loads (hidden), so the line
                    has the same height either way, touch-target sizing included. */}
                <p className={`bdash-hero__previous${hero.previous ? ` tone-${hero.previous.tone}` : ''}`}>
                  <span className="bdash-hero__previous-text" title={hero.previous?.text}>{hero.previous?.text || ' '}</span>
                  <button type="button" className={`bdash-hero__previous-link${hero.previous ? '' : ' is-pending'}`}
                    onClick={() => setSelectedMonth(previousMonth)} aria-hidden={hero.previous ? undefined : true}
                    tabIndex={hero.previous ? undefined : -1}>
                    {t('budgets.viewMonth', { month: hero.previousInline })}
                  </button>
                </p>

                <dl className="bdash-hero__stats has-2">
                  {hero.stats.map((stat) => (
                    <div key={stat.key} className={`bdash-stat is-${stat.key}`}>
                      <dt>{stat.label}</dt>
                      <dd className={stat.tone ? `tone-${stat.tone}` : undefined}>{stat.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : (
              <section className="bdash-hero is-empty" aria-labelledby="bdash-hero-label">
                <span id="bdash-hero-label" className="bdash-hero__label">
                  {period === 'current' ? t('budgets.heroSpentThisMonth') : t('budgets.spentShort')}
                </span>
                <strong className="bdash-hero__value">{formatCurrency(model.totalExpense)}</strong>
                <p className="bdash-hero__hint">{t('budgets.heroNoLimitsHint')}</p>
              </section>
            )}

            {/* ── Categories: one table on wide screens, two-line rows on phones ── */}
            <section className="bdash-card" aria-labelledby="bdash-list-title">
              <div className="bdash-card__head">
                <h2 id="bdash-list-title" className="bdash-card__title">{t('budgets.categoriesTitle')}</h2>
                {model && limited.length > 1 && (
                  <CustomSelect
                    className="bdash-sort"
                    prefixLabel={`${t('budgets.sortLabel')}:`}
                    options={[
                      { value: 'percent', label: t('budgets.sortPercent') },
                      { value: 'remaining', label: t('budgets.sortRemaining') },
                      { value: 'name', label: t('budgets.sortName') },
                    ]}
                    value={sortBy}
                    onChange={setSortBy}
                    size="sm"
                    variant="subtle"
                    align="right"
                    ariaLabel={t('budgets.sortLabel')}
                  />
                )}
              </div>

              {!model ? (
                <ul className="bdash-rows" aria-hidden="true">
                  {Array.from({ length: 4 }, (_, index) => (
                    <li key={index} className="bdash-row is-skeleton">
                      <span className="bdash-row__icon" />
                      <span className="budget-skeleton-line is-label" />
                      <span className="budget-skeleton-line is-value" />
                    </li>
                  ))}
                </ul>
              ) : limited.length + unbudgeted.length === 0 ? (
                <div className="bdash-empty" role="status">
                  <BulbOutlineIcon size={20} color="currentColor" />
                  <p>{t('budgets.emptyList')}</p>
                </div>
              ) : (
                <div
                  className={`bdash-table${showToday ? ' has-today' : ''}`}
                  style={showToday ? { '--bdash-today': `${timeline.elapsedPercent}%` } : undefined}
                >
                  {limited.length > 0 && (
                    <>
                      <div className="bdash-row bdash-row--head" aria-hidden="true">
                        <span className="bdash-row__head-cat">{t('budgets.colCategory')}</span>
                        <span className="bdash-row__track">{t('budgets.colProgress')}</span>
                        <span className="bdash-row__pct">{t('budgets.colUsed')}</span>
                        <span className="bdash-row__amounts">{t('budgets.colSpentLimit')}</span>
                        <span className="bdash-row__remaining">{t(isPastMonth ? 'budgets.colResult' : 'budgets.colRemaining')}</span>
                      </div>
                      <ul className="bdash-rows">
                        {limited.map((item) => (
                          <li key={item.category} className="bdash-item">
                            <LimitedRow item={item} editable={canEdit} period={period} onEdit={handleOpenEdit} t={t} />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {showToday && limited.length > 0 && (
                    <p className="bdash-legend">
                      <i aria-hidden="true" />
                      {t('budgets.todayLegend', { day: timeline.day, days: timeline.daysInMonth })}
                    </p>
                  )}

                  {unbudgeted.length > 0 && (
                    <>
                      <h3 className="bdash-group-title">
                        {t('budgets.unsetGroup')}
                        <span className="bdash-group-title__total">{formatCurrency(model.unbudgetedTotal)}</span>
                      </h3>
                      <ul className="bdash-rows">
                        {unbudgeted.map((item) => (
                          <li key={item.category} className="bdash-item">
                            <UnsetRow item={item} editable={canEdit} onEdit={handleOpenEdit} t={t} />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {isEditModalOpen && (
        <BudgetEditModal
          isOpen={isEditModalOpen}
          onClose={() => {
            setIsEditModalOpen(false);
            setSelectedCategoryToEdit(null);
          }}
          initialCategory={selectedCategoryToEdit}
        />
      )}
    </div>
  );
}
