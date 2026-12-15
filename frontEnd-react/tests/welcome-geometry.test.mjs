import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_HEIGHT, fitText, getBillPath, getJarLayout, getJarMarks, getWelcomeGeometry } from '../src/features/welcome/welcomeGeometry.js';
import { JAR_CAPACITY } from '../src/utils/welcomePlan.js';

const PHONES = [[320, 640], [360, 640], [375, 667], [360, 740], [390, 844], [430, 932], [820, 1180], [844, 390]].map(([width, height]) => ({ width, height, keypad: true }));
const DESKTOPS = [[1024, 680], [1280, 800], [1440, 900], [1920, 1080], [1280, 560]].map(([width, height]) => ({ width, height, keypad: false }));
const STEPS = ['closed', 'hello', 'income', 'housing', 'saving', 'pockets', 'done'];
const view = (size, step, more = {}) => getWelcomeGeometry({ ...size, step, awake: true, hasBill: true, pocketCount: 7, ...more });

test('the clasp, which is the only way forward, is always inside the screen', () => {
  for (const size of [...PHONES, ...DESKTOPS]) for (const step of STEPS) {
    const g = view(size, step);
    const name = `${size.width}x${size.height} ${step}`;
    assert.ok(g.left >= 0 && g.left + g.claspLeft + g.claspWidth <= size.width + 0.5, name);
    assert.ok(g.top + g.claspTop + g.claspHeight <= g.height + 6, name);
    assert.ok(g.claspLeft > 150, `${name}: room for the keys`);
  }
});

test('Jerry’s eyes stay above the wallet, even when he is glum on a small phone', () => {
  for (const size of [...PHONES, ...DESKTOPS]) for (const step of STEPS) {
    assert.ok(view(size, step, { droop: 12 }).sink <= 38, `${size.width}x${size.height} ${step}`);
  }
  assert.ok(view(PHONES[4], 'closed', { awake: false }).sink > 158);
});

test('every pocket fits between the heading and the clasp, with or without a bill', () => {
  for (const size of [...PHONES, ...DESKTOPS]) for (const hasBill of [true, false]) {
    const count = hasBill ? 7 : 6;
    const g = view(size, 'pockets', { hasBill, pocketCount: count });
    assert.ok(g.pocketHeight >= 34, `${size.width}x${size.height}`);
    assert.ok(g.top + g.footTop + 90 <= g.height + 6, `${size.width}x${size.height}`);
  }
});

test('a very low window keeps the layout and scrolls instead of squeezing it', () => {
  assert.equal(view({ width: 844, height: 390, keypad: true }, 'income').height, MIN_HEIGHT);
  assert.equal(view({ width: 390, height: 844, keypad: true }, 'income').height, 844);
});

test('coins fill the jar from the bottom, and dragging finds the same count back', () => {
  const jar = getJarLayout(2.95);
  const coins = Array.from({ length: JAR_CAPACITY }, (_, index) => jar.coinAt(index));
  assert.ok(coins.every(({ x, y }) => x >= 20 * 2.95 && x + jar.coin <= 80 * 2.95 && y >= 0 && y + jar.coin <= jar.height));
  assert.ok(coins[0].y > coins[4].y && coins[4].y > coins[9].y);
  for (const count of [0, 5, 13, 27]) assert.equal(Math.round(jar.coinsAt(jar.levelOf(count))), count);
});

test('percent marks are thinned out when they would touch', () => {
  const jar = getJarLayout(2.95);
  const shown = (coinsPerTen, max = 27) => getJarMarks(jar, 2.95, coinsPerTen, max).map((mark) => mark.percent);
  assert.deepEqual(shown(6), [10, 20, 30]);
  assert.deepEqual(shown(2.4), [10, 30]);
  assert.deepEqual(shown(6, 13), [10, 20]);
});

test('text shrinks to its room, and the bill has a torn edge', () => {
  assert.equal(fitText('0 ₫', 54, 350), 54);
  assert.ok(fitText('9.999.999.999 ₫', 54, 300) < 37);
  assert.equal(fitText('một dòng rất dài không thể vừa', 15, 60, 11), 11);
  assert.match(getBillPath(300, 400), /^M0 400V10(L[\d.]+ 0L[\d.]+ 10)+V400Z$/);
});
