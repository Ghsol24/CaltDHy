// Giao dịch tải theo khoảng tháng và số dư ví do server tính.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setup, ok, fail, deferred, tick, THIS_MONTH,
  useTransactionStore, useWalletStore, useSpendingStore, useToastStore
} from './helpers/store-harness.mjs';
import { shiftMonth } from '../src/utils/budgetPeriod.js';

const store = () => useTransactionStore.getState();
const WINDOW_START = shiftMonth(THIS_MONTH, -6);
const lastDayBefore = (month) => {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value - 1, 0)).toISOString().slice(0, 10);
};
const txn = (id, month, overrides = {}) => ({
  _id: id, type: 'expense', amount: 10_000, category: 'Food & Dining', date: `${month}-10T00:00:00.000Z`, walletId: 'cash', ...overrides
});
const range = (earliestDate, extra = {}) => ({ range: { earliestDate, total: 40, hasUserTransactions: true, ...extra } });

test('the first load asks for this month and the six before, and remembers where the whole ledger starts', async (t) => {
  const api = setup(t, { 'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range('2020-01-05')) });

  await store().fetchTransactions();

  assert.deepEqual(api.sent('GET /api/spending')[0].query, { startDate: `${WINDOW_START}-01`, range: '1' });
  assert.equal(store().loadedFrom, WINDOW_START);
  assert.equal(store().historyComplete, false);
  assert.equal(store().earliestDate, '2020-01-05');
  assert.equal(store().transactionTotal, 40);
  assert.equal(store().hasUserTransactions, true);
  assert.equal(store().coversMonth(THIS_MONTH), true);
  assert.equal(store().coversMonth(WINDOW_START), true);
  assert.equal(store().coversMonth(shiftMonth(WINDOW_START, -1)), false);
});

test('a ledger that starts inside the first window counts as fully loaded', async (t) => {
  const api = setup(t, { 'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range(`${THIS_MONTH}-10`, { total: 1 })) });

  await store().fetchTransactions();
  const done = await store().ensureFrom('2001-01');

  assert.equal(done, true);
  assert.equal(store().historyComplete, true);
  assert.equal(store().coversMonth('2001-01'), true);
  assert.equal(api.sent('GET /api/spending').length, 1, 'nothing older to ask for');
});

test('opening an older month loads only the missing months, joined to the loaded ones', async (t) => {
  const older = shiftMonth(THIS_MONTH, -9);
  const api = setup(t, {
    'GET /api/spending': ({ query }) => (query.range
      ? ok([txn('now', THIS_MONTH)], range('2020-01-05'))
      : ok([txn('old-1', older), txn('old-2', shiftMonth(THIS_MONTH, -7)), txn('now', THIS_MONTH)]))
  });
  await store().fetchTransactions();

  const [first, second] = await Promise.all([store().ensureFrom(older), store().ensureFrom(shiftMonth(THIS_MONTH, -8))]);
  const again = await store().ensureFrom(older);

  assert.deepEqual([first, second, again], [true, true, true]);
  const requests = api.sent('GET /api/spending');
  assert.equal(requests.length, 2, 'one request for the older months, shared by both callers');
  assert.deepEqual(requests[1].query, { startDate: `${older}-01`, endDate: lastDayBefore(WINDOW_START) });
  assert.equal(store().loadedFrom, older);
  assert.deepEqual(store().transactions.map((item) => item.id).sort(), ['now', 'old-1', 'old-2'], 'no duplicates');
});

test('reloading keeps the older months the person already opened', async (t) => {
  const older = shiftMonth(THIS_MONTH, -10);
  const api = setup(t, {
    'GET /api/spending': ({ query }) => ok(query.range ? [txn('now', THIS_MONTH)] : [txn('old', older)], range('2020-01-05'))
  });
  await store().fetchTransactions();
  await store().ensureFrom(older);

  await store().fetchTransactions();

  assert.deepEqual(api.sent('GET /api/spending').at(-1).query, { startDate: `${older}-01`, range: '1' });
  assert.equal(store().loadedFrom, older);
});

test('choosing a month that is not loaded keeps the current month on screen until its transactions arrive', async (t) => {
  const older = shiftMonth(THIS_MONTH, -8);
  const held = deferred();
  setup(t, {
    'GET /api/spending': async ({ query }) => {
      if (query.range) return ok([txn('now', THIS_MONTH)], range('2020-01-05'));
      await held.promise;
      return ok([txn('old', shiftMonth(older, -6))]);
    }
  });
  await store().fetchTransactions();

  useSpendingStore.getState().setSelectedMonth(older);
  assert.equal(useSpendingStore.getState().selectedMonth, THIS_MONTH);
  assert.equal(useSpendingStore.getState().pendingMonth, older);

  held.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(useSpendingStore.getState().selectedMonth, older);
  assert.equal(useSpendingStore.getState().pendingMonth, null);
  assert.equal(store().coversMonth(shiftMonth(older, -6)), true, 'the month and the six before it are loaded');
});

test('a month that is already loaded is shown at once', async (t) => {
  setup(t, { 'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range(`${THIS_MONTH}-01`)) });
  await store().fetchTransactions();

  useSpendingStore.getState().setSelectedMonth(shiftMonth(THIS_MONTH, -3));

  assert.equal(useSpendingStore.getState().selectedMonth, shiftMonth(THIS_MONTH, -3));
  assert.equal(useSpendingStore.getState().pendingMonth, null);
});

test('a failed load of an older month leaves the month unchanged and says so', async (t) => {
  setup(t, {
    'GET /api/spending': ({ query }) => (query.range ? ok([txn('now', THIS_MONTH)], range('2020-01-05')) : fail(500, 'boom'))
  });
  await store().fetchTransactions();

  useSpendingStore.getState().setSelectedMonth(shiftMonth(THIS_MONTH, -12));
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(useSpendingStore.getState().selectedMonth, THIS_MONTH);
  assert.equal(useSpendingStore.getState().pendingMonth, null);
  assert.equal(store().loadedFrom, WINDOW_START);
  assert.equal(useToastStore.getState().toasts.at(-1)?.type, 'error');
});

test('a transaction dated before the loaded months is saved but kept out of the incomplete list', async (t) => {
  setup(t, {
    'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range('2020-01-05', { total: 1 })),
    'POST /api/spending': ({ body }) => ok({ _id: 'old', ...body })
  });
  await store().fetchTransactions();

  await store().addTransaction({ type: 'expense', amount: 5_000, category: 'Food & Dining', date: '2019-12-31', walletId: 'cash' });

  assert.deepEqual(store().transactions.map((item) => item.id), ['now']);
  assert.equal(store().earliestDate, '2019-12-31');
  assert.equal(store().transactionTotal, 2);
});

test('wallet balances come from the server, follow an edit at once and are then confirmed by the server', async (t) => {
  const api = setup(t, {
    'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range('2020-01-05')),
    // Older transactions the app has not loaded make the server balance differ from a local sum.
    'GET /api/wallets': () => ok([{ _id: 'cash', name: 'Tiền mặt', initialBalance: 100_000 }], { balances: { cash: 9_000_000 } }),
    'POST /api/spending': ({ body }) => ok({ _id: 'lunch', ...body }),
    'GET /api/wallets/balances': () => ok({ cash: 8_899_000 })
  });
  await store().fetchTransactions();
  await useWalletStore.getState().fetchWallets();
  assert.equal(useWalletStore.getState().balancesFromServer, true);
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 9_000_000);

  const pending = store().addTransaction({ type: 'expense', amount: 100_000, fee: 0, category: 'Food & Dining', date: `${THIS_MONTH}-11`, walletId: 'cash' });
  await pending;
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 8_900_000, 'shown at once');

  await api.settle();
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 8_899_000, 'the server has the last word');
  assert.equal(api.sent('GET /api/wallets/balances').length, 1);
});

test('older months that load while a transaction is moved into them still show it', async (t) => {
  const held = deferred();
  const older = shiftMonth(WINDOW_START, -2);
  const server = [txn('move', THIS_MONTH), txn('first', older)];
  const api = setup(t, {
    'GET /api/spending': async ({ query }) => {
      const seen = server.filter((item) => item.date.slice(0, 10) >= query.startDate
        && (!query.endDate || item.date.slice(0, 10) <= query.endDate));
      // Only the first request for the older months is slow.
      if (api.sent('GET /api/spending').length === 2) await held.promise;
      return ok(seen, range(`${older}-10`));
    },
    'PUT /api/spending/move': () => { server[0] = txn('move', older); return ok(server[0]); }
  });
  await store().fetchTransactions();
  assert.deepEqual(store().transactions.map((item) => item.id), ['move']);

  const loading = store().ensureFrom(older);
  await tick();
  await store().updateTransaction('move', { date: `${older}-10` });
  held.resolve();

  assert.equal(await loading, true);
  assert.deepEqual(store().transactions.map((item) => item.id).sort(), ['first', 'move']);
});

test('without server balances the app still adds up the loaded ledger and never asks for them', async (t) => {
  const api = setup(t, {
    'GET /api/spending': () => ok([txn('now', THIS_MONTH, { amount: 40_000 })]),
    'GET /api/wallets': () => ok([{ _id: 'cash', name: 'Tiền mặt', initialBalance: 100_000 }])
  });
  await store().fetchTransactions();
  await useWalletStore.getState().fetchWallets();

  assert.equal(useWalletStore.getState().balancesFromServer, false);
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 60_000);
  assert.equal(api.sent('GET /api/wallets/balances').length, 0);
});

test('resetting the data marks the ledger as fully loaded and empty', async (t) => {
  setup(t, {
    'GET /api/spending': () => ok([txn('now', THIS_MONTH)], range('2020-01-05')),
    'POST /api/spending/reset-data': () => ok(null)
  });
  await store().fetchTransactions();

  await store().resetAllFinancialData();

  assert.equal(store().historyComplete, true);
  assert.equal(store().transactionTotal, 0);
  assert.equal(store().hasUserTransactions, false);
  assert.equal(store().coversMonth('2001-01'), true);
});
