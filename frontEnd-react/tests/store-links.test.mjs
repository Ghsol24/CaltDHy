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

/** Kho đăng nhập cần window và localStorage; dựng bản tối thiểu rồi trả lại nguyên trạng. */
async function withAuthStore(t) {
  const before = { window: globalThis.window, localStorage: globalThis.localStorage };
  const kept = new Map();
  globalThis.window ??= { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, location: { search: '', origin: 'http://app.test' } };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: {
    getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key),
  } });
  t.after(() => { for (const [key, value] of Object.entries(before)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); });
  const { useAuthStore } = await import('../src/stores/useAuthStore.js');
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  return { useAuthStore, auth: () => useAuthStore.getState(), kept };
}
const account = { id: 'a'.repeat(24), name: 'An' };

test('only a 401 means signed out; every other session failure waits for the connection', async (t) => {
  const { useAuthStore, auth, kept } = await withAuthStore(t);
  const answers = { 'GET /api/auth/session': null, 'POST /api/auth/logout': () => ({ status: 503, body: { success: false } }) };
  const api = setup(t, answers);
  for (const status of [500, 503, 429, 403]) {
    api.routes['GET /api/auth/session'] = () => ({ status, body: { success: false } });
    await auth().initialize();
    assert.equal(auth().status, 'unavailable', String(status));
    assert.equal(auth().isAuthenticated, false);
    assert.ok(auth().error);
  }
  // Nối lại được: cùng một lời gọi đưa người dùng vào thẳng app.
  api.routes['GET /api/auth/session'] = () => ({ success: true, user: account });
  await auth().initialize();
  assert.deepEqual([auth().status, auth().user.id, auth().error], ['authenticated', account.id, null]);

  useAuthStore.setState(useAuthStore.getInitialState(), true);
  api.routes['GET /api/auth/session'] = () => ({ status: 401, body: { success: false } });
  await auth().initialize();
  assert.deepEqual([auth().status, auth().error], ['anonymous', null]);

  // Đã bấm đăng xuất mà máy chủ chưa nhận được: ở máy này vẫn là đã đăng xuất, không phải mất kết nối.
  kept.set('caltdhy_logout_pending', '1');
  await auth().initialize();
  assert.equal(auth().status, 'anonymous');
  assert.equal(kept.get('caltdhy_logout_pending'), '1');
});

test('a session that runs out is told apart from signing out, in this tab or another one', async (t) => {
  const { useAuthStore, auth, kept } = await withAuthStore(t);
  setup(t, { 'POST /api/auth/logout': () => ({ success: true }) });
  const signedIn = { user: account, isAuthenticated: true, status: 'authenticated', ended: null, returnTo: '/spending/jars' };
  useAuthStore.setState(signedIn);
  auth().expire({ expired: true });
  assert.deepEqual([auth().status, auth().ended, auth().returnTo], ['anonymous', { reason: 'expired', userId: account.id }, '']);

  // Khách trên trang công khai nhận 401 thì không có phiên nào để hết hạn.
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  auth().expire({ expired: true });
  assert.equal(auth().ended, null);

  useAuthStore.setState(signedIn);
  await auth().logout();
  assert.equal(auth().ended.reason, 'logout');
  assert.equal(kept.get('caltdhy_logout_pending'), '1');
  // Tab khác thấy rào đăng xuất; một lời gọi 401 tới muộn cũng không biến nó thành "hết hạn".
  useAuthStore.setState(signedIn);
  auth().expire({ expired: true });
  assert.equal(auth().ended.reason, 'logout');
});
