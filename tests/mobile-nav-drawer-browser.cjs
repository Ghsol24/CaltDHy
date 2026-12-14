'use strict';
// Phones and tablets (≤ 900px): ☰ opens a slide-in sidebar that lists every page plus Settings. It took
// over from the sideways-scrolling section tabs, which kept "Sổ nợ" and "Lịch sử giao dịch" off screen.
//   npm run build --prefix frontEnd-react && node tests/mobile-nav-drawer-browser.cjs
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { startUiFixtureServer } = require('./ui-fixture-server.cjs');

// [label in the sidebar, path, name on the top bar (null: the logo)]
const PAGES = [
  ['Trang chủ', '/spending/home', null],
  ['Tổng quan', '/spending/plan/overview', 'Kế hoạch'],
  ['Ví & Tài khoản', '/spending/plan/wallets', 'Ví & Tài khoản'],
  ['Ngân sách', '/spending/plan/budgets', 'Ngân sách'],
  ['Khoản định kỳ', '/spending/plan/recurring', 'Khoản định kỳ'],
  ['Sổ nợ', '/spending/plan/debts', 'Sổ nợ'],
  ['Tóm tắt thu chi', '/spending/analytics/overview', 'Tóm tắt thu chi'],
  ['Chi tiêu', '/spending/analytics/spending', 'Chi tiêu'],
  ['Dòng tiền', '/spending/analytics/cash-flow', 'Dòng tiền'],
  ['Báo cáo', '/spending/analytics/reports', 'Báo cáo'],
  ['Lịch sử giao dịch', '/spending/analytics/transactions', 'Lịch sử giao dịch'],
  ['Hũ tiết kiệm', '/spending/jars', 'Hũ tiết kiệm'],
];

async function newPhone(browser, server, { width = 390, height = 844, theme = 'light', lang = 'vi', reducedMotion = 'reduce' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'vi-VN', reducedMotion,
  });
  await context.addInitScript(([t, l]) => {
    localStorage.setItem('caltdhy_theme', t);
    localStorage.setItem('caltdhy_lang', l);
  }, [theme, lang]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return { context, page, errors, drawer: page.locator('.mobile-drawer'), menu: page.locator('.tb-menu-btn') };
}

const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

const checks = [];
const check = (name, run) => checks.push([name, run]);

check('every page is two taps away and the top bar names it', async ({ browser, server }) => {
  const { context, page, errors, drawer, menu } = await newPhone(browser, server);
  await page.goto(`${server.url}/spending/home`);
  for (const [label, path, barTitle] of PAGES) {
    await menu.click();
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.mobile-drawer__list button')).toHaveText(PAGES.map(([name]) => name));
    await drawer.getByRole('button', { name: label, exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await page.waitForURL(`**${path}`);
    if (barTitle) await expect(page.locator('.tb-page-title')).toHaveText(barTitle);
    else await expect(page.locator('.topbar .tb-logo')).toBeVisible();
    await menu.click();
    await expect(drawer.locator('[aria-current="page"]')).toHaveText([label]);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
  }
  await expect(page.locator('.mobile-section-nav')).toHaveCount(0);
  assert.deepEqual(errors, []);
  await context.close();
});

check('it closes with ✕, Escape, the strip beside it and the browser Back button', async ({ browser, server }) => {
  const { context, page, errors, drawer, menu } = await newPhone(browser, server);
  await page.goto(`${server.url}/spending/home`);
  await page.locator('.mobile-primary-nav').getByRole('button', { name: 'Kế hoạch', exact: true }).click();
  await page.waitForURL('**/spending/plan/overview');
  const close = [
    () => drawer.getByRole('button', { name: 'Đóng menu' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(380, 400),
  ];
  for (const act of close) {
    await menu.click();
    await expect(drawer).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden', 'the page behind must not scroll');
    assert.ok(await page.evaluate(() => document.querySelector('.mobile-drawer').contains(document.activeElement)), 'focus moves inside');
    await act();
    await expect(drawer).toHaveCount(0);
    await expect(menu).toBeFocused();
    assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
  }
  await menu.click();
  await expect(drawer).toBeVisible();
  await page.goBack();
  await page.waitForURL('**/spending/home');
  await expect(drawer).toHaveCount(0);
  await page.goForward();
  await page.waitForURL('**/spending/plan/overview');
  await expect(drawer).toHaveCount(0);
  assert.deepEqual(errors, []);
  await context.close();
});

check('Settings opens from the sidebar and gives focus back to ☰', async ({ browser, server }) => {
  const { context, page, drawer, menu } = await newPhone(browser, server);
  await page.goto(`${server.url}/spending/plan/wallets`);
  await menu.click();
  await drawer.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  const settings = page.locator('.settings-center-dialog');
  await expect(settings).toBeVisible();
  await expect(settings).toHaveAccessibleName('Cài đặt');
  await expect(drawer).toHaveCount(0);
  await settings.locator('.account-modal-close-btn').click();
  await expect(settings).toHaveCount(0);
  await expect(menu).toBeFocused();
  // The account picture stays as the one-tap shortcut.
  await page.locator('.user-chip').click();
  await expect(settings).toHaveAccessibleName('Cài đặt');
  await context.close();
});

check('Back on Android closes one layer at a time instead of leaving the page', async ({ browser, server }) => {
  const { context, page, drawer, menu } = await newPhone(browser, server);
  // Android's Back reaches the page as a CloseWatcher request; keep the watchers to send that request here.
  await page.addInitScript(() => {
    window.__watchers = [];
    const Native = window.CloseWatcher;
    window.CloseWatcher = class extends Native { constructor(...args) { super(...args); window.__watchers.push(this); } };
  });
  const back = () => page.evaluate(() => window.__watchers.at(-1).requestClose());
  await page.goto(`${server.url}/spending/plan/wallets`);
  await menu.click();
  await expect(drawer).toBeVisible();
  await back();
  await expect(drawer).toHaveCount(0);
  await page.waitForURL('**/spending/plan/wallets');

  await page.locator('.user-chip').click();
  const settings = page.locator('.settings-center-dialog');
  // A choice sheet goes first, Settings stays.
  await settings.locator('.settings-nav-item').filter({ hasText: 'Giao diện' }).click();
  await expect(page.locator('.settings-choice-sheet')).toBeVisible();
  await back();
  await expect(page.locator('.settings-choice-sheet')).toHaveCount(0);
  await expect(settings).toHaveAccessibleName('Cài đặt');
  // Subpage → Settings home → ask about the unsaved name → closed.
  await settings.locator('.settings-user-summary').click();
  await settings.locator('#acc-display-name').fill('Tên chưa lưu');
  await back();
  await expect(settings).toHaveAccessibleName('Cài đặt');
  await back();
  const ask = page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' });
  await expect(ask).toBeVisible();
  await back();
  await expect(ask).toHaveCount(0);
  await expect(settings).toBeVisible();
  await back();
  await ask.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(settings).toHaveCount(0);
  assert.match(page.url(), /\/spending\/plan\/wallets$/);
  await context.close();
});

check('the offline notice leaves the sidebar and the account button reachable', async ({ browser, server }) => {
  const { context, page, drawer, menu } = await newPhone(browser, server);
  await page.goto(`${server.url}/spending/home`);
  await expect(page.locator('.user-chip')).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator('.offline-sync-notice')).toBeVisible();
  await page.locator('.user-chip').click({ trial: true });
  await menu.click();
  await expect(drawer).toBeVisible();
  await context.close();
});

check('targets are large enough, the bar stays put while scrolling and short phones reach every row', async ({ browser, server }) => {
  for (const [width, height, lang, theme] of [[320, 568, 'vi', 'dark'], [390, 844, 'en', 'cream'], [768, 1024, 'zh-CN', 'green'], [900, 700, 'vi', 'light']]) {
    const { context, page, drawer, menu } = await newPhone(browser, server, { width, height, lang, theme });
    const label = `${width}x${height}/${lang}`;
    await page.goto(`${server.url}/spending/analytics/transactions`);
    await expect(page.locator('.txn-day__header').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
    const bar = await page.locator('.topbar').boundingBox();
    assert.ok(Math.abs(bar.y) <= 1 && Math.abs(bar.height - 56) <= 1, `${label}: the top bar stays pinned (${JSON.stringify(bar)})`);
    assert.ok(await noSidewaysScroll(page), `${label}: no sideways scroll`);
    await menu.click();
    const box = await drawer.boundingBox();
    assert.ok(box.x >= -1 && box.width <= Math.min(320, width * 0.84) + 1, `${label}: a strip of the page stays visible beside the sidebar`);
    for (const row of await drawer.locator('button').all()) {
      const size = await row.boundingBox();
      assert.ok(size.height >= 44 && size.width >= 44, `${label}: rows are 44px targets`);
    }
    await expect(drawer.locator('[aria-current="page"]')).toBeInViewport({ ratio: 0.99 });
    await expect(drawer.locator('.mobile-drawer__foot button')).toBeInViewport({ ratio: 0.99 });
    await drawer.locator('.mobile-drawer__list button').last().scrollIntoViewIfNeeded();
    await expect(drawer.locator('.mobile-drawer__list button').last()).toBeInViewport({ ratio: 0.99 });
    await context.close();
  }
});

check('a computer keeps its own sidebar: no ☰ and no slide-in copy', async ({ browser, server }) => {
  const { context, page, drawer, menu } = await newPhone(browser, server, { width: 800, height: 900 });
  await page.goto(`${server.url}/spending/home`);
  await menu.click();
  await expect(drawer).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(drawer).toHaveCount(0);
  await expect(menu).toBeHidden();
  await expect(page.locator('.app-sidebar-nav')).toBeVisible();
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(menu).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await context.close();
});

(async () => {
  const server = await startUiFixtureServer();
  const browser = await chromium.launch();
  try {
    for (const [name, run] of checks) {
      await run({ browser, server });
      console.log(`ok - ${name}`);
    }
    console.log(`PASS ${checks.length} slide-in sidebar checks.`);
  } finally {
    await browser.close();
    await server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
