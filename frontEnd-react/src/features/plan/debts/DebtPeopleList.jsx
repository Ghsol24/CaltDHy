import React, { useId } from 'react';
import { useTranslation } from '../../../i18n/useTranslation';
import { Icon } from '../../../components/ui/AppIcons';
import { formatCurrency, formatDate } from '../../../utils/formatters';
import { PEOPLE_TABS, givenName, initials, lastEventKind } from './debtModel';
import { dueText } from './debtText';

// Ô tìm theo tên chỉ hiện khi sổ đủ dài để cần tới nó.
const SEARCH_FROM = 8;

function lastEventText(t, person) {
  const event = person.lastEvent;
  const kind = lastEventKind(event);
  if (!kind) return '';
  const amount = formatCurrency(event.kind === 'payment' ? event.payment.amount : event.debt.amount);
  return t(`debts.last.${kind}`, { name: givenName(person.name), amount });
}

/** Cột trái: tổng cả sổ, tab lọc và danh sách người (một dòng một người). */
export function DebtPeopleList({ people, totalPeople, totals, tab, onTabChange, query, onQueryChange, activeKey, onSelect }) {
  const { t } = useTranslation();
  const listId = useId();

  return (
    <section className="debts-people" aria-label={t('debts.peopleLabel')}>
      <dl className="debts-summary">
        <div className="debts-summary-row">
          <dt>{t('debts.owedToYou')}</dt>
          <dd>
            <span className="debts-money is-pos">{formatCurrency(totals.owedToYou)}</span>
            <span className="debts-summary-count">{t('debts.peopleCount', { count: totals.lentPeople })}</span>
          </dd>
        </div>
        <div className="debts-summary-row">
          <dt>{t('debts.youOwe')}</dt>
          <dd>
            <span className="debts-money is-neg">{formatCurrency(totals.youOwe)}</span>
            <span className="debts-summary-count">{t('debts.peopleCount', { count: totals.borrowedPeople })}</span>
          </dd>
        </div>
      </dl>

      <div className="debts-tabs" role="tablist" aria-label={t('debts.tabsLabel')}>
        {PEOPLE_TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={listId}
            className={`debts-tab${tab === id ? ' is-on' : ''}`}
            onClick={() => onTabChange(id)}
          >
            {t(`debts.tab.${id}`)}
          </button>
        ))}
      </div>

      {totalPeople >= SEARCH_FROM && (
        <label className="debts-search input-shell">
          <Icon name="searchSmall" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <span className="u-sr-only">{t('debts.search')}</span>
          <input type="search" value={query} placeholder={t('debts.search')} onChange={(event) => onQueryChange(event.target.value)} />
        </label>
      )}

      <div id={listId} className="debts-person-list" role="tabpanel">
        {people.length === 0 ? (
          <p className="debts-person-empty">{query ? t('debts.noMatch', { query }) : t('debts.noPeople')}</p>
        ) : people.map((person) => {
          const isActive = person.key === activeKey;
          const urgent = person.urgent;
          return (
            <button
              key={person.key}
              type="button"
              className={`debts-person${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSelect(person.key)}
            >
              <span className="debts-monogram" aria-hidden="true">{initials(person.name)}</span>
              <span className="debts-person-body">
                <span className="debts-person-top">
                  <span className="debts-person-name">{person.name}</span>
                  <span className="debts-person-amounts">
                    {person.owedToYou > 0 && <span className="debts-money is-pos">+{formatCurrency(person.owedToYou)}</span>}
                    {person.youOwe > 0 && <span className="debts-money is-neg">−{formatCurrency(person.youOwe)}</span>}
                    {person.settled && <span className="debts-person-settled">{t('debts.settledTag')}</span>}
                  </span>
                </span>
                <span className="debts-person-sub">
                  <span className="debts-person-last">
                    {lastEventText(t, person)}
                    {person.lastEvent && ` · ${formatDate(person.lastEvent.date, 'short')}`}
                  </span>
                  {urgent && (
                    <span className={`debts-due is-${urgent.tone}`}>{dueText(t, urgent, urgent.debt.dueDate)}</span>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
