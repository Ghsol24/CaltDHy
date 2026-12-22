import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlanAlerts, countAlertTiers } from '../src/utils/planAlerts.js';
import { getRecurringTier } from '../src/utils/formatters.js';
import { getRecurringStatus, nextDueDateAfter, summarizeRecurringMonth, unpaidDueDates } from '../src/utils/recurringPeriod.js';

const budget = (category, percent, remaining = 0) => ({ category, percent, remaining, hasLimit: true });
// Stub the due-date math so tests don't depend on today's date.
const dueBy = (map) => (item) => map[item.id];

test('budgets are tiered by how much of the limit is used', () => {
  const alerts = buildPlanAlerts({
    categoryBudgets: [budget('Ăn uống', 81), budget('Di chuyển', 109, -27000), budget('Chi tiêu khác', 960, -1719224),
      budget('Sắp chạm', 92), budget('Ổn', 40), { category: 'Không hạn mức', percent: 0, hasLimit: false }],
  });
  assert.deepEqual(alerts.map((a) => [a.category, a.tier, a.reason]), [
    ['Chi tiêu khác', 'critical', 'overSevere'],
    ['Di chuyển', 'high', 'over'],
    ['Sắp chạm', 'watch', 'nearLimit'],
    ['Ăn uống', 'watch', 'watch'],
  ]);
  assert.equal(alerts[0].overAmount, 1719224);
  assert.equal(alerts[2].overAmount, 0);
});

test('the worst overspend comes first even when categories are listed in another order', () => {
  // Screenshot order: Sức khỏe 132% was shown before Chi tiêu khác 960%.
  const alerts = buildPlanAlerts({
    categoryBudgets: [budget('Sức khỏe', 132), budget('Chi tiêu khác', 960), budget('Mua sắm', 509),
      budget('Cà phê', 155), budget('Di chuyển', 109)],
  });
  assert.deepEqual(alerts.map((a) => a.category), ['Chi tiêu khác', 'Mua sắm', 'Cà phê', 'Sức khỏe', 'Di chuyển']);
  assert.deepEqual(countAlertTiers(alerts), { critical: 3, high: 2, watch: 0 });
});

test('150% is the first "way over" value', () => {
  const [atLimit, below] = buildPlanAlerts({ categoryBudgets: [budget('A', 150), budget('B', 149.9)] });
  assert.equal(atLimit.tier, 'critical');
  assert.equal(below.tier, 'high');
});

test('bills: overdue is critical, today is high, upcoming is watch, paid or far away is hidden', () => {
  const installments = [
    { id: 'soon', name: 'Internet', amount: 200000 },
    { id: 'late', name: 'Tiền nhà', amount: 3000000 },
    { id: 'paid', name: 'Netflix', amount: 100000 },
    { id: 'today', name: 'Điện', amount: 500000 },
    { id: 'far', name: 'Bảo hiểm', amount: 900000 },
  ];
  const alerts = buildPlanAlerts({
    installments,
    getTier: dueBy({
      soon: { tier: 'danger', diffDays: 2, text: 'Còn 2 ngày' },
      late: { tier: 'danger', isOverdue: true, diffDays: -3, text: 'Quá hạn 3 ngày' },
      paid: { tier: 'paid', isPaidThisMonth: true },
      today: { tier: 'danger', isToday: true, diffDays: 0, text: 'Hôm nay' },
      far: { tier: 'normal', diffDays: 25, text: 'Còn 25 ngày' },
    }),
  });
  assert.deepEqual(alerts.map((a) => [a.name, a.tier, a.reason]), [
    ['Tiền nhà', 'critical', 'overdue'],
    ['Điện', 'high', 'today'],
    ['Internet', 'watch', 'dueSoon'],
  ]);
  assert.equal(alerts[0].dueText, 'Quá hạn 3 ngày');
});

test('within a tier, bills come before budgets', () => {
  const alerts = buildPlanAlerts({
    installments: [{ id: 'late', name: 'Tiền nhà', amount: 1 }],
    categoryBudgets: [budget('Mua sắm', 509)],
    getTier: dueBy({ late: { isOverdue: true, diffDays: -1, text: '' } }),
  });
  assert.deepEqual(alerts.map((a) => a.kind), ['recurring', 'budget']);
});

// Tiền nhà hạn 28/11 được trả ngày 22/12: kỳ 28/12 vẫn chưa trả.
const lateRent = { id: 'rent', name: 'Tiền nhà', amount: 4_200_000, cycle: 'monthly', dueDay: 28, nextDueDate: '2026-12-28',
  history: [{ amount: 4_200_000, paidDate: '2026-12-22', cycleDate: '2026-11-28' }] };

test('paying last month\'s bill late never hides this month\'s bill', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 10) });
  assert.equal(getRecurringTier(lateRent, '2026-12').isPaidThisMonth, false);
  assert.deepEqual(buildPlanAlerts({ installments: [lateRent], currentMonth: '2026-12' }).map((a) => [a.name, a.reason, a.diffDays]),
    [['Tiền nhà', 'dueSoon', 6]]);
  // Trả luôn kỳ 28/12 thì mới là "đã trả tháng này", kể cả khi trả sớm.
  const settled = { ...lateRent, nextDueDate: '2027-01-28',
    history: [{ amount: 4_200_000, paidDate: '2026-12-22', cycleDate: '2026-12-28' }, ...lateRent.history] };
  assert.equal(getRecurringTier(settled, '2026-12').isPaidThisMonth, true);
  assert.deepEqual(buildPlanAlerts({ installments: [settled], currentMonth: '2026-12' }), []);
});

test('a period is unpaid, paid or not due this month', () => {
  const item = (nextDueDate, extra = {}) => ({ amount: 1, cycle: 'monthly', nextDueDate, ...extra });
  const paid = (cycleDate, paidDate) => ({ history: [{ amount: 1, cycleDate, paidDate }] });
  assert.equal(getRecurringStatus(item('2026-12-31'), '2026-12'), 'unpaid');
  assert.equal(getRecurringStatus(item('2026-09-05'), '2026-12'), 'unpaid');
  assert.equal(getRecurringStatus(item('2027-01-01'), '2026-12'), 'later');
  assert.equal(getRecurringStatus(item('2027-06-10', { cycle: 'yearly' }), '2026-12'), 'later');
  assert.equal(getRecurringStatus(item('2027-01-05', paid('2026-12-05', '2026-12-04')), '2026-12'), 'paid');
  // Trả sớm kỳ 2/1 trong tháng 12: tháng 1 là tháng đã trả, không phải tháng 12.
  const early = item('2027-02-02', paid('2027-01-02', '2026-12-30'));
  assert.deepEqual([getRecurringStatus(early, '2026-12'), getRecurringStatus(early, '2027-01')], ['later', 'paid']);
  // Bản ghi cũ không có kỳ thì dựa vào ngày trả.
  assert.equal(getRecurringStatus(item('2027-01-05', paid('', '2026-12-04')), '2026-12'), 'paid');
  // Tạm dừng, đã kết thúc hoặc thiếu ngày thì không đòi trả.
  assert.equal(getRecurringStatus(item('2026-12-05', { active: false }), '2026-12'), 'later');
  assert.equal(getRecurringStatus(item('2026-12-28', { endDate: '2026-12-23' }), '2026-12'), 'later');
  assert.equal(getRecurringStatus(item(null), '2026-12'), 'later');
  assert.equal(getRecurringStatus(item('10000-01-31'), '9999-12'), 'later');
});

test('several missed periods are counted one by one, on the base day and never past the end date', () => {
  const loan = { amount: 100, cycle: 'monthly', dueDay: 31, nextDueDate: '2026-01-31' };
  assert.deepEqual(unpaidDueDates(loan, '2026-04-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepEqual(unpaidDueDates({ ...loan, endDate: '2026-03-31' }, '2026-04-31'), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.deepEqual(unpaidDueDates({ ...loan, cycle: 'quarterly', dueDay: 30, nextDueDate: '2026-11-30' }, '2027-05-31'),
    ['2026-11-30', '2027-02-28', '2027-05-30']);
  assert.equal(nextDueDateAfter('2028-02-29', 'yearly', 29), '2029-02-28');
  assert.equal(nextDueDateAfter('2026-12-15', 'monthly'), '2027-01-15');
  const owed = summarizeRecurringMonth([loan], '2026-04');
  assert.deepEqual([owed.unpaidItems, owed.unpaidPeriods, owed.unpaidAmount], [1, 4, 400]);
});

test('the month summary counts bills due by month end, not yearly bills or income, and money really paid this month', () => {
  // Cùng bộ số với dữ liệu mẫu của đợt rà soát (ngày 22/12/2026).
  const items = [
    { amount: 850_000, cycle: 'monthly', nextDueDate: '2026-12-19' }, { amount: 260_000, cycle: 'monthly', nextDueDate: '2026-12-22' },
    { amount: 1_750_000, cycle: 'monthly', nextDueDate: '2026-12-26', endDate: '2028-01-26' }, lateRent,
    { amount: 9_000_000, cycle: 'yearly', nextDueDate: '2027-06-10' },
    { type: 'income', amount: 2_500_000, cycle: 'monthly', nextDueDate: '2026-12-28' },
  ];
  assert.deepEqual(summarizeRecurringMonth(items, '2026-12'),
    { paidItems: 0, unpaidItems: 4, unpaidPeriods: 4, unpaidAmount: 7_060_000, paidAmount: 4_200_000 });
});
