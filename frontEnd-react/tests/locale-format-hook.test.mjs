import './helpers/vite-resolve.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement, useMemo } from 'react';
import { createRoot } from 'react-dom/client';

// Kho thật đọc lựa chọn đã lưu một lần lúc nạp: bắt đầu từ vi + VND, tỷ giá USD còn mới.
const today = new Date().toISOString().slice(0, 10);
const saved = new Map([
  ['caltdhy_lang', 'vi'],
  ['caltdhy_curr', 'VND'],
  ['caltdhy_fx_usd', JSON.stringify({ vndPerUsd: 25000, source: 'Test', asOf: today })],
]);
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => { saved.set(key, String(value)); },
};

const dom = new JSDOM('<div id="root"></div>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { useLocaleFormat } = await import('../src/hooks/useLocaleFormat.js');
const { useLangStore } = await import('../src/stores/useLangStore.js');
const { useCurrencyStore } = await import('../src/stores/useCurrencyStore.js');
const { setActiveUsdRate } = await import('../src/utils/exchangeRate.js');
const formatters = await import('../src/utils/formatters.js');

const AMOUNT = -1_500_000;
const DATE = '2025-03-09';
const NUMBER = 1234.5;

let current;
let renders = 0;
let memoRuns = 0;
function Probe({ tick }) {
  current = useLocaleFormat();
  renders += 1;
  // Cách dùng khuyến nghị: danh tính hàm nằm trong mảng phụ thuộc.
  const { formatCurrency } = current;
  current.memoized = useMemo(() => { memoRuns += 1; return formatCurrency(AMOUNT); }, [formatCurrency]);
  current.tick = tick;
  return null;
}

const root = createRoot(document.getElementById('root'));
const render = (tick = 0) => act(() => root.render(createElement(Probe, { tick })));
const expected = (locale, currency) => ({
  currency: formatters.formatCurrency(AMOUNT, { locale, currency }),
  date: formatters.formatDate(DATE, 'full', { locale }),
  shortDate: formatters.formatDate(DATE, 'short', { locale }),
  number: formatters.formatNumber(NUMBER, { locale, maximumFractionDigits: 1 }),
});
const actual = () => ({
  currency: current.formatCurrency(AMOUNT),
  date: current.formatDate(DATE),
  shortDate: current.formatDate(DATE, 'short'),
  number: current.formatNumber(NUMBER, { maximumFractionDigits: 1 }),
});

test.after(async () => {
  await act(() => root.unmount());
  dom.window.close();
});

test('starts from the stored language and currency and matches utils/formatters', async () => {
  await render();
  assert.equal(current.locale, 'vi');
  assert.equal(current.currency, 'VND');
  assert.deepEqual(actual(), expected('vi', 'VND'));
  assert.match(current.formatCurrency(AMOUNT), /1\.500\.000/);
  assert.equal(current.memoized, current.formatCurrency(AMOUNT));
});

test('function identities stay stable while language and currency do not change', async () => {
  const before = current;
  const memoBefore = memoRuns;
  await render(1);
  assert.equal(current.tick, 1);
  assert.equal(current.formatCurrency, before.formatCurrency);
  assert.equal(current.formatDate, before.formatDate);
  assert.equal(current.formatNumber, before.formatNumber);
  assert.equal(memoRuns, memoBefore, 'a memo keyed on formatCurrency is not recomputed');
});

test('switching language re-renders with new functions bound to that language', async () => {
  for (const locale of ['en', 'zh-CN']) {
    const before = current.formatCurrency;
    const memoBefore = memoRuns;
    await act(() => { useLangStore.getState().setLang(locale); });
    assert.equal(current.locale, locale);
    assert.notEqual(current.formatCurrency, before);
    assert.equal(memoRuns, memoBefore + 1);
    assert.deepEqual(actual(), expected(locale, 'VND'));
    assert.equal(current.memoized, current.formatCurrency(AMOUNT));
  }
  assert.match(current.formatNumber(NUMBER, { maximumFractionDigits: 1 }), /1,234\.5/);
});

test('the language comes from the store state, not from the formatters module cache', async () => {
  // setState bypasses setLang, so the module-level locale used by plain formatters stays zh-CN.
  await act(() => { useLangStore.setState({ lang: 'en' }); });
  assert.equal(current.locale, 'en');
  assert.deepEqual(actual(), expected('en', 'VND'));
  assert.notEqual(current.formatDate(DATE), formatters.formatDate(DATE), 'plain formatter still on zh-CN');
  await act(() => { useLangStore.getState().setLang('vi'); });
});

test('switching to USD binds the currency and re-renders amounts', async () => {
  const before = current.formatCurrency;
  let accepted;
  await act(() => { accepted = useCurrencyStore.getState().setDisplayCurrency('USD'); });
  assert.equal(accepted, true, 'a fresh exchange rate makes USD available');
  assert.equal(current.currency, 'USD');
  assert.notEqual(current.formatCurrency, before);
  assert.deepEqual(actual(), expected('vi', 'USD'));
  assert.match(current.formatCurrency(AMOUNT), /\$/);
  assert.match(current.formatCurrency(AMOUNT), /60,00/, '1.500.000 ₫ at 25.000 ₫/USD');
  assert.equal(current.memoized, current.formatCurrency(AMOUNT));
});

test('a refreshed exchange rate while showing USD gives new functions and new amounts', async () => {
  const before = current.formatCurrency;
  assert.ok(setActiveUsdRate({ vndPerUsd: 30000, source: 'Test', asOf: today }));
  await act(() => { useCurrencyStore.setState({ exchangeRate: { vndPerUsd: 30000, source: 'Test', asOf: today } }); });
  assert.notEqual(current.formatCurrency, before);
  assert.match(current.formatCurrency(AMOUNT), /50,00/);
  assert.equal(current.memoized, current.formatCurrency(AMOUNT));
});

test('caller options still apply and may override the bound values', async () => {
  assert.equal(current.formatCurrency(250_000, { showSign: true, isIncome: true }),
    formatters.formatCurrency(250_000, { locale: 'vi', currency: 'USD', showSign: true, isIncome: true }));
  assert.equal(current.formatCurrency(AMOUNT, { currency: 'VND' }),
    formatters.formatCurrency(AMOUNT, { locale: 'vi', currency: 'VND' }));
  assert.equal(current.formatDate(DATE, 'month', { locale: 'en' }), formatters.formatDate(DATE, 'month', { locale: 'en' }));
  assert.equal(current.formatNumber(NUMBER, { locale: 'en', maximumFractionDigits: 1 }), '1,234.5');

  await act(() => { useCurrencyStore.getState().setDisplayCurrency('VND'); });
  assert.equal(current.currency, 'VND');
  assert.deepEqual(actual(), expected('vi', 'VND'));
});
