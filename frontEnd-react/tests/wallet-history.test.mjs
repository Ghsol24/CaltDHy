import './helpers/vite-resolve.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { create } from 'zustand';
import { calculateWalletBalances } from '../src/utils/financeMath.js';
import { summarizeTransactions } from '../src/utils/transactionInsights.js';
import { invalidateSession, sessionEpoch, scopedSet, scopedGet } from '../src/services/sessionRuntime.js';

const { readFresh } = await import('../src/services/api.js');

// Exercise the real store with controlled API responses, including late replies
// after logout, without requiring a live database or listening socket.
const source = (await readFile(new URL('../src/stores/useWalletStore.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '').replace('export const useWalletStore', 'const useWalletStore');
const factory = new Function('create', 'walletService', 'ledger', 'registerLedgerLinks', 'calculateWalletBalances',
  'sessionEpoch', 'scopedSet', 'scopedGet', 'getUserErrorMessage', 'registerSessionStore', 'readFresh', `${source}\nreturn useWalletStore;`);
const wallet = { id: 'wallet-1', name: 'New wallet', initialBalance: 125000 };
const activity = { id: 'event-1', walletId: wallet.id, walletName: wallet.name,
  initialBalance: wallet.initialBalance, type: 'wallet_created', date: '2026-10-20' };
const response = { success: true, data: wallet, activity };

function harness(service) {
  return factory(create, service, { transactions: () => [] }, () => {}, calculateWalletBalances,
    sessionEpoch, scopedSet, scopedGet, error => error.message || 'Request failed', (store) => store, readFresh);
}

test('creation appears immediately, retries do not duplicate history, and reload restores it', async () => {
  const store = harness({ createWallet: async () => response,
    getWallets: async () => ({ success: true, data: [wallet], history: [activity] }) });
  await store.getState().createWallet(wallet);
  assert.deepEqual(store.getState().walletHistory, [activity]);
  await store.getState().createWallet(wallet);
  assert.equal(store.getState().walletHistory.length, 1);
  store.setState({ walletHistory: [] });
  await store.getState().fetchWallets();
  assert.deepEqual(store.getState().walletHistory, [activity]);
  assert.equal(calculateWalletBalances(store.getState().wallets, []).balances[wallet.id], 125000);
  assert.deepEqual(summarizeTransactions([activity]), { income: 0, expense: 0, count: 1 });
});

test('failed requests and late replies from a signed-out account cannot add history', async () => {
  const failed = harness({ createWallet: async () => { throw new Error('Failed'); } });
  await assert.rejects(failed.getState().createWallet(wallet), /Failed/);
  assert.deepEqual(failed.getState().walletHistory, []);
  let finish;
  const store = harness({ createWallet: () => new Promise(resolve => { finish = resolve; }) });
  const pending = store.getState().createWallet(wallet);
  invalidateSession();
  store.setState(store.getInitialState(), true);
  finish(response);
  await assert.rejects(pending, error => error.code === 'SESSION_CHANGED');
  assert.deepEqual(store.getState().walletHistory, []);
  assert.deepEqual(store.getState().wallets, []);
});

const { transactionParties } = await import('../src/utils/transactionTitle.js');

test('rows name the jar and the wallet the money really moved between, never a stand-in "Tiền mặt"', () => {
  const parties = transactionParties({
    wallets: [{ id: 'w1', name: 'Vietcombank' }],
    archivedWallets: [{ id: 'w2', name: 'Ví cũ' }],
    jars: [{ id: 'j1', name: 'Du lịch' }, { id: 'j2', name: 'Hũ heo' }],
  });
  const jarRow = (extra) => ({ type: 'transfer', systemGenerated: true, category: 'Chuyển vào hũ', ...extra });
  assert.deepEqual(parties.jarRoute(jarRow({ jarId: 'j1', walletId: 'w1' })), ['Vietcombank', 'Hũ Du lịch']);
  assert.deepEqual(parties.jarRoute(jarRow({ jarId: 'j2', toWalletId: 'w1', category: 'Chuyển từ hũ' })), ['Hũ heo', 'Vietcombank']);
  // Xoá hũ: server bỏ jarId, chỉ còn danh mục.
  assert.deepEqual(parties.jarRoute(jarRow({ toWalletId: 'w1', category: 'Chuyển từ hũ' })), ['Hũ tiết kiệm', 'Vietcombank']);
  assert.equal(parties.jarRoute({ type: 'transfer', category: 'Chuyển tiền', walletId: 'w1', toWalletId: 'w2' }), null);
  // Người dùng tự ghi danh mục trùng tên không biến khoản chi thành tiền của hũ.
  assert.equal(parties.jarRoute({ type: 'expense', category: 'Chuyển vào hũ', walletId: 'w1' }), null);

  assert.equal(parties.wallet('w2'), 'Ví cũ');
  assert.equal(parties.wallet('deleted'), 'Ví đã xóa');
  assert.equal(parties.wallet(null), 'Không gắn ví');
  assert.equal(transactionParties({}).wallet('w1'), '', 'say nothing until the wallets have loaded');
  assert.equal(transactionParties({ lang: 'en' }).jarRoute(jarRow({ jarId: 'x' }))[1], 'Savings jar');
});

const { splitTitle } = await import('../src/utils/transactionTitle.js');

test('a generated description is split for display only, and hand-typed ones are left alone', () => {
  const jar = (desc) => ({ type: 'transfer', jarId: 'j1', desc });
  const bill = (desc) => ({ type: 'expense', installmentId: 'i1', desc });
  assert.deepEqual(splitTitle(bill('Thanh toán định kỳ: Tiền nhà')), { title: 'Tiền nhà', kind: 'Định kỳ' });
  assert.deepEqual(splitTitle(bill('Thu nhập định kỳ: Lương'), 'en'), { title: 'Lương', kind: 'Recurring income' });
  assert.deepEqual(splitTitle(jar('Nạp định kỳ (Nạp hũ Du lịch (2027))')), { title: 'Nạp định kỳ', kind: '' });
  assert.deepEqual(splitTitle(jar('Mua vé (Rút từ hũ Du lịch)')), { title: 'Mua vé', kind: '' });
  assert.deepEqual(splitTitle(jar('Nạp vào hũ Du lịch')), { title: 'Nạp vào hũ', kind: '' });
  assert.deepEqual(splitTitle(jar('Rút từ hũ Du lịch'), 'en'), { title: 'Withdrawn from jar', kind: '' });
  const typed = { type: 'expense', desc: 'Thanh toán định kỳ: tự gõ (Nạp hũ x)' };
  assert.deepEqual(splitTitle(typed), { title: typed.desc, kind: '' });
});
