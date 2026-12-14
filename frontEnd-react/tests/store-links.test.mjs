import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup, ok, deferred, tick, useJarStore, useTransactionStore, useWalletStore } from './helpers/store-harness.mjs';

const storesDirectory = fileURLToPath(new URL('../src/stores/', import.meta.url));

/** { file: [file it imports] } for the modules of src/stores, static and dynamic imports alike. */
function importGraph() {
  const files = readdirSync(storesDirectory).filter((name) => name.endsWith('.js'));
  return Object.fromEntries(files.map((file) => {
    const source = readFileSync(path.join(storesDirectory, file), 'utf8');
    const specifiers = [...source.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)].map((match) => match[1]);
    const targets = specifiers.map((specifier) => path.relative(storesDirectory, path.resolve(storesDirectory, specifier)))
      .map((target) => (target.endsWith('.js') ? target : `${target}.js`));
    return [file, targets.filter((target) => files.includes(target))];
  }));
}

/** First import cycle found depth first, as a list of files; null when there is none. */
function findCycle(graph) {
  const done = new Set();
  const visit = (file, trail) => {
    if (trail.includes(file)) return [...trail.slice(trail.indexOf(file)), file];
    if (done.has(file)) return null;
    for (const target of graph[file] || []) {
      const cycle = visit(target, [...trail, file]);
      if (cycle) return cycle;
    }
    done.add(file);
    return null;
  };
  for (const file of Object.keys(graph)) {
    const cycle = visit(file, []);
    if (cycle) return cycle;
  }
  return null;
}

test('no store imports itself back, directly or through others', () => {
  // The search itself must be able to see a cycle.
  assert.deepEqual(findCycle({ a: ['b'], b: ['c'], c: ['b'] }), ['b', 'c', 'b']);
  assert.equal(findCycle({ a: ['b', 'c'], b: ['c'], c: [] }), null);

  const graph = importGraph();
  assert.ok(graph['useWalletStore.js'].includes('ledgerLinks.js'), 'the import scan found nothing');
  const cycle = findCycle(graph);
  assert.equal(cycle, null, `Import vòng: ${cycle?.join(' → ')}. Nối hai kho qua stores/ledgerLinks.js.`);
});

test('transactions, wallets and jars only meet through ledgerLinks', () => {
  const graph = importGraph();
  const ledgerStores = ['useTransactionStore.js', 'useWalletStore.js', 'useJarStore.js'];
  for (const store of ledgerStores) {
    assert.deepEqual(graph[store].filter((target) => ledgerStores.includes(target)), [], store);
  }
});

const cash = { _id: 'cash', name: 'Tiền mặt', initialBalance: 1_000_000, isDefault: true };
const bank = { _id: 'bank', name: 'Ngân hàng', initialBalance: 0 };

for (const [name, route, run] of [
  ['deleting a wallet', 'DELETE /api/wallets/bank', () => useWalletStore.getState().deleteWallet('bank')],
  ['closing a wallet with money left', 'POST /api/wallets/bank/archive',
    () => useWalletStore.getState().archiveWallet('bank', { transferToWalletId: 'cash' })],
  ['a transfer', 'POST /api/spending',
    () => useWalletStore.getState().transferMoney({ fromWalletId: 'cash', toWalletId: 'bank', amount: 1000, date: '2026-01-05' })],
]) {
  test(`${name} reloads wallets only after the transactions have finished loading`, async (t) => {
    const held = deferred();
    const api = setup(t, {
      'GET /api/wallets': () => ok([cash, bank]),
      'GET /api/spending': async () => { await held.promise; return ok([]); },
      [route]: () => ok({ _id: 'new', type: 'transfer', amount: 1000, category: 'Chuyển tiền' }),
    });
    const pending = run();
    while (api.sent('GET /api/spending').length === 0) await tick();
    await tick();
    assert.equal(api.sent('GET /api/wallets').length, 0);
    held.resolve();
    assert.equal((await pending).success, true);
    assert.equal(api.sent('GET /api/spending').length, 1);
    assert.equal(api.sent('GET /api/wallets').length, 1);
  });
}

test('paying a recurring item reloads both transactions and wallets', async (t) => {
  const rent = { _id: 'rent', name: 'Tiền nhà', amount: 100, nextDueDate: '2026-01-31', dueDay: 31 };
  const api = setup(t, {
    'GET /api/jars': () => ok([]), 'GET /api/jars/installments': () => ok([rent]),
    'GET /api/spending': () => ok([]), 'GET /api/wallets': () => ok([cash]),
    'PATCH /api/jars/installments/rent/pay': () => ok({ ...rent, nextDueDate: '2026-02-28' }),
  });
  await useJarStore.getState().fetchData();
  await useJarStore.getState().payInstallment('rent');
  await api.settle();
  assert.deepEqual([useJarStore.getState().installments[0].nextDueDate, useJarStore.getState().installments[0].dueDay], ['2026-02-28', 31]);
  assert.equal(api.sent('GET /api/spending').length, 1);
  assert.equal(api.sent('GET /api/wallets').length, 1);
});

test('resetting all data empties the wallet history and recomputes balances', async (t) => {
  setup(t, {
    'GET /api/spending': () => ok([{ _id: 't1', type: 'expense', amount: 200_000, category: 'Food', date: '2026-01-05', walletId: 'cash' }]),
    'GET /api/wallets': () => ok([cash], { history: [{ id: 'h1' }] }),
    'POST /api/spending/reset-data': () => ok(null),
  });
  await useTransactionStore.getState().fetchTransactions();
  await useWalletStore.getState().fetchWallets();
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 800_000);
  await useTransactionStore.getState().resetAllFinancialData();
  assert.deepEqual(useWalletStore.getState().walletHistory, []);
  assert.equal(useWalletStore.getState().wallets[0].currentBalance, 1_000_000);
});
