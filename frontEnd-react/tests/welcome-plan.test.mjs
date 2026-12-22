import { setup, ok, THIS_MONTH, useTransactionStore } from './helpers/store-harness.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUSING_CATEGORY, OTHER_CATEGORY, POCKETS, cleanAmount, coinValue, getEmergencyFund, getJerryMood,
  getPocketAmounts, getWelcomeLimits, getWelcomePlan, shareCoins,
} from '../src/utils/welcomePlan.js';
import { DEFAULT_EXPENSE_CATEGORIES } from '../src/utils/categories.js';

const sum = (list) => list.reduce((total, value) => total + value, 0);
const plan = (income, housing = 0, jarCoins = 0) => getWelcomePlan({ income, housing, jarCoins, daysInMonth: 31 });

test('every pocket is a default category, and the weights add up to 100', () => {
  const names = DEFAULT_EXPENSE_CATEGORIES.map((category) => category.name);
  for (const name of [HOUSING_CATEGORY, ...POCKETS.map((pocket) => pocket.category)]) assert.ok(names.includes(name), name);
  assert.equal(sum(POCKETS.map((pocket) => pocket.weight)), 100);
});

test('typed amounts keep digits only, without leading zeros', () => {
  assert.equal(cleanAmount('12.000.000 ₫'), '12000000');
  assert.equal(cleanAmount('000'), '');
  assert.equal(cleanAmount('0050'), '50');
  assert.equal(cleanAmount(null), '');
  assert.equal(cleanAmount('123456789012'), '1234567890');
});

test('a coin is a round value and the whole month fits in 48 coins', () => {
  assert.equal(coinValue(9000000), 200000);
  assert.equal(coinValue(1500000), 50000);
  assert.equal(coinValue(8765432109), 200000000);
  for (const rest of [10000, 99999, 3500000, 24000001, 9999999999]) assert.ok(rest / coinValue(rest) <= 48, String(rest));
});

test('sharing coins never loses or invents one', () => {
  for (let total = 0; total <= 48; total += 1) {
    const coins = shareCoins(total);
    assert.equal(sum(coins), total);
    assert.ok(coins.every((count) => count >= 0));
  }
  assert.deepEqual(shareCoins(40), [20, 6, 4, 4, 2, 4]);
});

test('limits plus the saving always add up to the income', () => {
  for (const [income, housing, jar] of [[12000000, 3000000, 8], [9999999999, 1234567890, 3], [3333333, 0, 5], [1500000, 777777, 0]]) {
    const result = plan(income, housing, jar);
    const limits = getWelcomeLimits(result, shareCoins(result.pocketCoins));
    assert.equal(sum(Object.values(limits)) + result.saving, income);
    assert.ok(Object.values(limits).every((limit) => Number.isSafeInteger(limit) && limit > 0));
  }
});

test('odd money goes to Other, empty pockets are left out', () => {
  const result = plan(9350000);
  assert.equal(result.coin, 200000);
  assert.equal(result.oddAmount, 150000);
  assert.equal(getPocketAmounts(result, [0, 0, 0, 0, 0, 0]).at(-1), 150000);
  assert.deepEqual(getWelcomeLimits(result, [0, 0, 0, 0, 0, 0]), { [OTHER_CATEGORY]: 150000 });
  assert.equal(HOUSING_CATEGORY in getWelcomeLimits(result, shareCoins(46)), false);
});

test('the jar is capped, and shrinks when the income does', () => {
  assert.equal(plan(12000000, 3000000, 999).jar, 27);
  assert.equal(plan(12000000, 3000000, -4).jar, 0);
  const small = plan(300000, 200000, 999);
  assert.ok(small.jar <= small.jarMax && small.pocketCoins > 0);
});

test('housing that leaves nothing to share is refused', () => {
  assert.equal(plan(5000000, 5000000).nothingLeft, true);
  assert.equal(plan(5000000, 6500000).nothingLeft, true);
  assert.equal(plan(5000000, 4995000).nothingLeft, true);
  assert.equal(plan(5000000, 4900000).nothingLeft, false);
  assert.equal(plan(0, 0).nothingLeft, false);
  assert.equal(plan(99999).enoughIncome, false);
  assert.equal(plan(100000).enoughIncome, true);
});

test('Jerry is sad above 30% on housing and glum above 50%', () => {
  const mood = (housing) => getJerryMood('housing', plan(10000000, housing));
  assert.equal(mood(0), 'calm');
  assert.equal(mood(3000000), 'calm');
  assert.equal(mood(3100000), 'sad');
  assert.equal(mood(5000000), 'sad');
  assert.equal(mood(5100000), 'down');
  assert.equal(mood(12000000), 'down');
});

test('Jerry brightens at 10% saved and beams at 20%, unless too little is left to live on', () => {
  const mood = (jar) => getJerryMood('saving', plan(12000000, 3000000, jar));
  assert.equal(mood(0), 'calm');
  assert.equal(mood(5), 'calm');
  assert.equal(mood(6), 'glad');
  assert.equal(mood(11), 'glad');
  assert.equal(mood(12), 'joy');
  assert.equal(getJerryMood('saving', plan(5000000, 2500000, 25)), 'sad');
  assert.equal(getJerryMood('income', plan(12000000)), 'calm');
  assert.equal(getJerryMood('done', plan(12000000)), 'joy');
});

test('the emergency fund aims for three months of spending, at the chosen pace', () => {
  const today = new Date(2026, 11, 15);
  assert.equal(getEmergencyFund(plan(12000000, 3000000, 0), today), null);
  // Chi 10,4tr mỗi tháng, để dành 1,6tr: 31,2tr sau 20 tháng.
  assert.deepEqual(getEmergencyFund(plan(12000000, 3000000, 8), today), { target: 31200000, targetDate: '2028-08-15' });
  // Ngày 31 rơi vào tháng ngắn thì lùi về ngày cuối tháng: 17 tháng sau 31/01/2026 là 30/06/2027.
  assert.equal(getEmergencyFund(plan(12000000, 3000000, 9), new Date(2026, 0, 31)).targetDate, '2027-06-30');
  // Góp quá ít để có hạn hợp lý thì hũ không đặt hạn.
  assert.equal(getEmergencyFund(plan(12000000, 3000000, 1), today).targetDate, null);
});

test('saving the plan after a first salary keeps every default category', async (t) => {
  // useAuthStore đăng ký một sự kiện của trình duyệt lúc được nạp.
  globalThis.window ||= { addEventListener() {} };
  const { saveWelcomePlan } = await import('../src/features/welcome/saveWelcomePlan.js');
  let used = [];
  const api = setup(t, {
    'GET /api/spending/budget': () => ok({}),
    'GET /api/spending/categories': () => ok(used, { configured: false }),
    'PUT /api/spending/budget': ({ body }) => { used = Object.keys(body.budgets || body); return ok(null); }
  });
  const names = () => useTransactionStore.getState().expenseCategories.map((category) => category.name);
  const defaults = DEFAULT_EXPENSE_CATEGORIES.map((category) => category.name);
  await useTransactionStore.getState().fetchBudgets();

  const limits = getWelcomeLimits(plan(12000000, 3000000), shareCoins(plan(12000000, 3000000).pocketCoins));
  await saveWelcomePlan({ limits, fund: null, fundName: 'Quỹ', fundId: null, retrying: false });
  const [sent] = api.sent('PUT /api/spending/budget');
  assert.equal(sent.query.month, THIS_MONTH);
  assert.equal(sent.body.categories, undefined, 'no list is saved, so nothing can shrink it');
  assert.deepEqual(names(), defaults);

  useTransactionStore.setState({ budgetsByMonth: {}, budgetCategoryBase: null });
  await useTransactionStore.getState().fetchBudgets();
  assert.deepEqual(names(), defaults);
});
