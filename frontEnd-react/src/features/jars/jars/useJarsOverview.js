import { useMemo } from 'react';
import { collectJarEvents, monthOf, monthTotals, summariseDays } from '../jarActivity';
import { buildJarSuggestions, getJarSuggestionCopy } from '../jarSuggestionCopy';
import { formatCurrency } from '../../../utils/formatters';
import { jarsManagementText } from '../jarsManagementCopy';
import { jarPace } from './jarPace';

export const JARS_PER_PAGE = 12;

export function useJarsOverview({ currentPage, jars, lang, recomIndex, sortBy, today }) {
  const { totalSaved, totalTarget, totalPercent, totalRemaining, datedJarsCount } = useMemo(() => {
    let saved = 0;
    let target = 0;
    let datedCount = 0;

    jars.forEach((jar) => {
      const cur = Number(jar.current) || 0;
      const tgt = Number(jar.target) || 0;
      saved += cur;
      target += tgt;
      if (jar.targetDate) datedCount++;
    });

    const percent = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const remaining = Math.max(0, target - saved);

    return {
      totalSaved: saved,
      totalTarget: target,
      totalPercent: percent,
      totalRemaining: remaining,
      datedJarsCount: datedCount
    };
  }, [jars]);

  const totalCurrent = totalSaved;

  // ── 2. Real jar activity (deposits and withdrawals by day) ──
  const jarEvents = useMemo(() => collectJarEvents(jars), [jars]);
  const jarDays = useMemo(() => summariseDays(jarEvents), [jarEvents]);
  const thisMonth = monthOf(today);
  const thisMonthNet = useMemo(() => monthTotals(jarDays, thisMonth).net, [jarDays, thisMonth]);

  // Suggestions use exact balances; locale changes only affect their presentation.
  const smartSuggestions = useMemo(() => buildJarSuggestions(jars), [jars]);
  const currentSuggestion = smartSuggestions[recomIndex % smartSuggestions.length];
  const suggestionCopy = getJarSuggestionCopy(lang);
  const suggestionPercent = currentSuggestion.kind === 'complete' ? 100 : Math.floor(currentSuggestion.progress);
  const splitFirst = Math.floor((currentSuggestion.amount || 0) / 2);
  const splitSecond = (currentSuggestion.amount || 0) - splitFirst;
  const splitSuggestion = splitFirst > 0
    ? splitFirst === splitSecond
      ? suggestionCopy.splitEven(formatCurrency(splitFirst))
      : suggestionCopy.splitUneven(formatCurrency(splitFirst), formatCurrency(splitSecond))
    : '';

  // ── 4. Progress Overview 3 Cards Data ──
  const progressOverview = useMemo(() => {
    if (jars.length === 0) {
      return { closest: null, onTrack: [], needsAttention: [] };
    }

    const needsAttention = [];
    const onTrack = [];

    jars.forEach((j) => {
      const cur = Number(j.current) || 0;
      const tgt = Number(j.target) || 1;
      const attention = (key) => needsAttention.push({
        jar: j,
        reason: jarsManagementText(lang, key),
        missing: Math.max(0, tgt - cur)
      });

      if (cur === 0) {
        attention('paceNeverFunded');
        return;
      }
      const pace = jarPace(j, today);
      if (pace === 'overdue') attention('paceOverdue');
      else if (pace === 'behind') attention('paceBehind');
      else onTrack.push(j);
    });

    // Mỗi hũ chỉ thuộc một nhóm: "Gần đạt nhất" lấy hũ đúng tiến độ có % cao nhất và không lặp lại ở nhóm bên dưới.
    const ratio = (jar) => Number(jar.current || 0) / Number(jar.target || 1);
    const closest = [...onTrack].sort((a, b) => ratio(b) - ratio(a))[0] || null;
    return { closest, onTrack: onTrack.filter((jar) => jar !== closest), needsAttention };
  }, [jars, lang, today]);

  // Trạng thái hiện thành huy hiệu ngay trên thẻ hũ: mỗi hũ chỉ thuộc một nhóm.
  const jarStatuses = useMemo(() => {
    const map = new Map();
    // Hũ không đặt hạn thì không có gì để so tiến độ: không gắn nhãn.
    [progressOverview.closest, ...progressOverview.onTrack].filter((jar) => jar && jarPace(jar, today) === 'ontrack')
      .forEach((jar) => map.set(jar.id, { tone: 'ontrack', label: jarsManagementText(lang, 'paceOnTrack') }));
    progressOverview.needsAttention.forEach(({ jar, reason }) => map.set(jar.id, { tone: 'attention', label: reason }));
    return map;
  }, [progressOverview, lang, today]);

  // ── 5. Sorted Jars for List Section ──
  const sortedJars = useMemo(() => {
    const list = [...jars];
    switch (sortBy) {
      case 'newest':
        return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      case 'oldest':
        return list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
      case 'progress_desc':
        return list.sort((a, b) => {
          const pA = Number(a.current || 0) / Number(a.target || 1);
          const pB = Number(b.current || 0) / Number(b.target || 1);
          return pB - pA;
        });
      case 'deadline_asc':
        return list.sort((a, b) => {
          if (a.targetDate && b.targetDate) return new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime();
          if (a.targetDate) return -1;
          if (b.targetDate) return 1;
          return 0;
        });
      case 'name_asc':
        return list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      default:
        return list;
    }
  }, [jars, sortBy]);
  const pageCount = Math.max(1, Math.ceil(sortedJars.length / JARS_PER_PAGE));
  const visibleJars = useMemo(() => {
    const start = (currentPage - 1) * JARS_PER_PAGE;
    return sortedJars.slice(start, start + JARS_PER_PAGE);
  }, [currentPage, sortedJars]);
  return { currentSuggestion, datedJarsCount, jarDays, jarEvents, jarStatuses, pageCount, progressOverview, smartSuggestions, splitSuggestion, suggestionCopy, suggestionPercent, thisMonthNet, totalCurrent, totalPercent, totalRemaining, totalTarget, visibleJars };
}
