'use strict';

// Run against the production build with an isolated, temporary database.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { chromium, expect } = require('@playwright/test');
const { skipWelcome } = require('./skip-welcome.cjs');
const backend = createRequire(path.resolve(__dirname, '../backEnd/server/package.json'));
const mongoose = backend('mongoose');
const { MongoMemoryReplSet } = backend('mongodb-memory-server');
const evidence = process.env.MOBILE_UX_QA_DIR || path.join(os.tmpdir(), 'caltdhy-mobile-ux');
// Evidence screenshots are for reviewing a UI change by eye; the assertions never read them. Encoding
// dozens of PNGs on every run costs CPU, so they are written only on request (failure shots always are).
const saveEvidence = process.env.SAVE_QA_EVIDENCE === '1' || Boolean(process.env.MOBILE_UX_QA_DIR);
let server, database, browser, page, passed = 0;
async function check(name, work) {
  if (process.env.MOBILE_UX_SCENARIO && !name.includes(process.env.MOBILE_UX_SCENARIO)) return;
  await work(); passed++; console.log('PASS ' + name);
}
async function fit(locator, name) {
  const layout = await locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: innerWidth,
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflow: element.scrollWidth - element.clientWidth,
      ...(element.classList.contains('plan-feature-view') ? { overflowing: [...element.querySelectorAll('*')]
        .filter(node => node.getBoundingClientRect().right > rect.right + 1)
        .slice(0, 12).map(node => ({ tag: node.tagName, className: node.className,
          right: node.getBoundingClientRect().right, width: node.getBoundingClientRect().width })) } : {}) };
  });
  assert.ok(layout.left >= -1 && layout.right <= layout.width + 1 && layout.documentOverflow <= 1 && layout.overflow <= 1,
    `${name}: fits without horizontal scrolling ${JSON.stringify(layout)}`);
}

async function settleScroll() {
  await page.evaluate(() => new Promise(resolve => {
    let previous = scrollY, stable = 0;
    const started = performance.now();
    const inspect = () => {
      stable = Math.abs(scrollY - previous) < .5 ? stable + 1 : 0;
      previous = scrollY;
      if (stable >= 8 || performance.now() - started > 2500) return resolve();
      requestAnimationFrame(inspect);
    };
    requestAnimationFrame(inspect);
  }));
}

// Phones name the page on the top bar; the H1 stays for screen readers (and takes the focus), so the
// visible title to measure is the bar's, and the page's own first row must still start below the bar.
async function readableRouteHeading(selector, label, headerSelector = selector) {
  const h1 = page.locator(selector);
  await expect(h1).toBeVisible();
  await expect(h1).toBeFocused();
  const barTitle = page.locator('.tb-page-title');
  const onBar = await barTitle.isVisible();
  if (onBar) {
    const name = (await barTitle.innerText()).trim();
    assert.ok((await h1.innerText()).includes(name), `${label}: the top bar and the page heading carry the same name`);
  }
  const heading = onBar ? barTitle : h1;
  await settleScroll();
  const layout = await heading.evaluate((element, header) => {
    const rect = element.getBoundingClientRect();
    const headerRect = document.querySelector(header).getBoundingClientRect();
    const obstructionBottom = Math.max(0, ...[...document.querySelectorAll('.topbar')]
      .filter(node => ['sticky', 'fixed'].includes(getComputedStyle(node).position) && node.getClientRects().length)
      .map(node => node.getBoundingClientRect().bottom));
    return { top: rect.top, bottom: rect.bottom, headingWidth: rect.width, height: rect.height,
      headerTop: headerRect.top, headerBottom: headerRect.bottom, obstructionBottom,
      viewportHeight: innerHeight, scrollY };
  }, headerSelector);
  assert.ok(layout.headingWidth > 30 && layout.height >= 18, `${label}: page title is visibly readable ${JSON.stringify(layout)}`);
  assert.ok(layout.headerTop >= layout.obstructionBottom - 1 && layout.headerBottom <= layout.viewportHeight,
    `${label}: complete page header is clear of navigation ${JSON.stringify(layout)}`);
  await fit(heading, label + ' title');
  return layout;
}

(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', HOST: '127.0.0.1', REGISTRATION_MODE: 'open',
    JWT_SECRET: crypto.randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '1h',
    AUTH_RATE_LIMIT_MAX: '1000', API_RATE_LIMIT_MAX: '100000' });
  for (const key of ['MONGODB_URI', 'CLIENT_URL', 'CORS_WHITELIST', 'GMAIL_USER', 'GMAIL_PASS', 'COOKIE_SECURE']) delete process.env[key];
  let app;
  server = http.createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  app = backend('./server');
  database = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(database.getUri('caltdhy_mobile_ux'));
  for (const model of Object.values(mongoose.models)) { await model.createCollection(); await model.createIndexes(); }
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : process.platform === 'darwin' && fs.existsSync(chrome) ? { executablePath: chrome } : {}) });
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:' + server.address().port,
    locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', serviceWorkers: 'block', reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-10-13T12:00:00Z'));
  const email = 'mobile-' + crypto.randomUUID() + '@example.test';
  await page.goto('/signup');
  await page.locator('#fullName').fill('Kiểm thử giao diện điện thoại');
  await page.locator('#emailIn').fill(email);
  await page.locator('#pwIn').fill('Browser-test-1234');
  await page.locator('#signupForm button[type=submit]').click();
  await page.waitForURL('**/spending/home');
  await skipWelcome(page);
  const user = await backend('./models/User').findOne({ email });
  const wallet = await backend('./models/Wallet').findOne({ userId: user._id, isDefault: true });
  wallet.name = 'Tài khoản có tên dài để kiểm tra trên điện thoại';
  wallet.initialBalance = 1252252957;
  await wallet.save();
  const categories = ['Food & Dining', 'Shopping', 'Health & Beauty'];
  await backend('./models/Budget').insertMany(categories.map(category => ({ userId: user._id, category,
    limit: 100000, month: '2026-10' })));
  await backend('./models/Transaction').insertMany(categories.map((category, index) => ({
    userId: user._id, walletId: wallet._id, type: 'expense', amount: index === 2 ? 79000 : 250000,
    category, date: '2026-10-02', desc: 'Dữ liệu kiểm thử giao diện' })));
  await backend('./models/Installment').create({ userId: user._id, walletId: wallet._id,
    name: 'Khoản định kỳ kiểm thử có tên dài', category: 'Housing & Bills', amount: 1211444,
    cycle: 'monthly', nextDueDate: '2026-10-12' });
  await page.reload();
  fs.mkdirSync(evidence, { recursive: true });
  const dialog = page.locator('.settings-center-dialog');
  // One entry for account and settings: the account button opens the Settings home, Profile is its first card.
  const openSettings = async () => { await page.locator('.user-chip').click(); await expect(dialog).toBeVisible(); };
  const openProfile = async () => {
    await openSettings();
    await dialog.locator('.settings-user-summary').click();
    await expect(dialog).toHaveAccessibleName('Hồ sơ');
  };
  // Phones pick a theme from a sheet that stays open, so themes can be compared.
  const themeSheet = page.getByRole('dialog', { name: 'Giao diện', exact: true });
  const pickTheme = async (label) => {
    await dialog.locator('.settings-nav-item').filter({ hasText: 'Giao diện' }).click();
    await themeSheet.getByRole('button', { name: label, exact: true }).click();
    await expect(themeSheet.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
  };
  const closeThemeSheet = async () => { await page.keyboard.press('Escape'); await expect(themeSheet).toHaveCount(0); };
  const closeSettings = async () => { await dialog.locator('.account-modal-close-btn').click(); await expect(dialog).toHaveCount(0); };
  const goPlan = async () => { await page.goto('/spending/plan/overview'); await expect(page.locator('.plan-metrics-grid')).toBeVisible(); };

  await check('route headings stay clear of navigation and recurring has a visible page title', async () => {
    const layouts = [];
    const scrollDown = async () => {
      await page.evaluate(() => {
        document.activeElement?.blur();
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      });
      await settleScroll();
    };
    for (const theme of ['dark', 'light', 'cream', 'green']) {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
        await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
        await page.goto('/spending/home');
        await expect(page.locator('html')).toHaveClass(new RegExp(theme + '-theme'));
        await expect(page.locator('.home-txns-view-all-btn')).toBeVisible();
        const desktop = width > 900;
        const planNavigation = page.locator('.sidebar-nav-group').nth(1);
        // Phones open every page from the slide-in sidebar behind ☰.
        const openFromDrawer = async (name) => {
          await page.locator('.tb-menu-btn').click();
          await page.locator('.mobile-drawer').getByRole('button', { name, exact: true }).click();
        };
        const ensureDesktopGroupOpen = async (group) => {
          const toggle = group.locator('.sidebar-group-toggle');
          if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        };
        await scrollDown();
        if (desktop) {
          await ensureDesktopGroupOpen(planNavigation);
          await planNavigation.getByRole('button', { name: 'Tổng quan', exact: true }).click();
        } else await page.locator('.mobile-primary-nav').getByRole('button', { name: 'Kế hoạch', exact: true }).click();
        await page.waitForURL('**/spending/plan/overview');
        layouts.push({ theme, width, route: 'plan/overview', ...await readableRouteHeading('.plan-overview-title', `${theme}/${width}/overview`, '.plan-overview-header') });
        for (const [tab, name, selector, header] of [
          ['wallets', 'Ví & Tài khoản', '.wallets-v2-heading', '.wallets-v2-header'],
          ['budgets', 'Ngân sách', '.budgets-view-title', '.budgets-page-header'],
          ['recurring', 'Khoản định kỳ', '.recurring-route-heading', '.recurring-page-header']
        ]) {
          await scrollDown();
          if (desktop) await planNavigation.getByRole('button', { name, exact: true }).click();
          else await openFromDrawer(name);
          await page.waitForURL('**/spending/plan/' + tab);
          const layout = await readableRouteHeading(selector, `${theme}/${width}/${tab}`, header);
          layouts.push({ theme, width, route: 'plan/' + tab, ...layout });
          if (saveEvidence && tab !== 'budgets') await page.screenshot({ path: path.join(evidence, `route-${tab}-${theme}-${width}.png`) });
        }
        await scrollDown();
        if (desktop) {
          const analyticsGroup = page.locator('.sidebar-nav-group').nth(2);
          await ensureDesktopGroupOpen(analyticsGroup);
          await analyticsGroup.getByRole('button', { name: 'Lịch sử giao dịch', exact: true }).click();
        } else await openFromDrawer('Lịch sử giao dịch');
        await page.waitForURL('**/spending/analytics/transactions');
        layouts.push({ theme, width, route: 'analytics/transactions', ...await readableRouteHeading('#transaction-history-title', `${theme}/${width}/history`, '.transaction-history-header') });
        if (saveEvidence) await page.screenshot({ path: path.join(evidence, `route-history-${theme}-${width}.png`) });
        // 7b: Lịch sử used to have no way to record; the fixed add button opens the form from here too.
        await page.locator(desktop ? '.tb-add-btn' : '.mobile-primary-nav__add').click();
        await expect(page.getByRole('dialog', { name: 'Thêm giao dịch mới' })).toBeVisible();
        await page.locator('.txn-modal-close-btn').click();
        await expect(page.getByRole('dialog', { name: 'Thêm giao dịch mới' })).toHaveCount(0);
        await page.goBack();
        await page.waitForURL('**/spending/plan/recurring');
        await readableRouteHeading('.recurring-route-heading', `${theme}/${width}/back`, '.recurring-page-header');
        await scrollDown();
        await page.goForward();
        await page.waitForURL('**/spending/analytics/transactions');
        await readableRouteHeading('#transaction-history-title', `${theme}/${width}/forward`, '.transaction-history-header');
      }
    }
    fs.writeFileSync(path.join(evidence, 'route-heading-layouts.json'), JSON.stringify(layouts, null, 2));
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await check('guide stays readable, keyboard accessible and opens the requested tools', async () => {
    const guide = page.locator('.guide-modal-dialog');
    const openGuide = async () => {
      await openSettings();
      await dialog.locator('.settings-nav-item').filter({ hasText: /Hướng dẫn sử dụng|User guide|使用指南/ }).click();
      await expect(guide).toBeVisible();
      await expect(dialog).toHaveCount(0);
    };
    for (const locale of ['vi', 'en', 'zh-CN']) {
      for (const [width, height] of [[1440, 1000], [1280, 720], [390, 844], [320, 568]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(value => localStorage.setItem('caltdhy_lang', value), locale);
        await page.goto('/spending/home');
        await expect(page.locator('.tb-add-btn, .mobile-primary-nav__add').filter({ visible: true })).toHaveCount(1);
        await openGuide();
        await expect(guide.getByRole('tab')).toHaveCount(6);
        await expect(guide.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
        assert.equal(await page.locator('body').evaluate(node => node.style.overflow), 'hidden');
        for (const tab of await guide.getByRole('tab').all()) {
          await tab.click();
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          const panel = guide.getByRole('tabpanel');
          await expect(panel).toBeVisible();
          await fit(guide, `${locale}/${width} guide`);
          await fit(panel, `${locale}/${width} guide content`);
          const bounds = await guide.boundingBox();
          assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height + 1, 'Guide fits vertically');
          await expect(guide.locator('.guide-modal-footer button')).toBeInViewport();
          if (locale === 'vi' && width === 390 && /Hũ/.test(await tab.innerText())) {
            if (saveEvidence) await guide.screenshot({ path: path.join(evidence, 'guide-jars-mobile.png') });
          }
        }
        await guide.getByRole('tab').first().focus();
        await page.keyboard.press('End');
        await expect(guide.getByRole('tab').last()).toBeFocused();
        await expect(guide.getByRole('tab').last()).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Home');
        await expect(guide.getByRole('tab').first()).toBeFocused();
        if (saveEvidence && locale === 'vi' && width === 1440) await guide.screenshot({ path: path.join(evidence, 'guide-quickstart-desktop.png') });
        await page.keyboard.press('Escape');
        await expect(guide).toHaveCount(0);
        assert.notEqual(await page.locator('body').evaluate(node => node.style.overflow), 'hidden');
      }
    }
    await page.evaluate(() => localStorage.setItem('caltdhy_lang', 'vi'));
    await page.goto('/spending/home');
    await openGuide();
    await guide.getByRole('tabpanel').locator('.guide-action-link').first().click();
    await page.waitForURL('**/spending/plan/wallets');
    await readableRouteHeading('.wallets-v2-heading', 'guide wallet link', '.wallets-v2-header');
    await openGuide();
    await guide.getByRole('tabpanel').locator('.guide-action-link').nth(2).click();
    await expect(page.locator('.txn-modal-card')).toBeVisible();
    await expect(guide).toHaveCount(0);
    await page.locator('.txn-modal-close-btn').click();
    await openGuide();
    await guide.getByRole('tab', { name: 'Cài đặt', exact: true }).click();
    await guide.getByRole('tabpanel').locator('.guide-action-link').nth(1).click();
    await expect(dialog).toHaveAccessibleName('Hồ sơ');
    await closeSettings();
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await check('settings opens its home, themes and profile take one further tap', async () => {
    await openSettings();
    await expect(dialog).toHaveAccessibleName('Cài đặt');
    await expect(dialog.locator('.settings-user-summary')).toBeVisible();
    // Every row shows the value in use, and the groups are the same ones the desktop dialog uses.
    await expect(dialog.locator('.settings-nav-group > p')).toHaveText(['Tài khoản', 'Ứng dụng', 'Hỗ trợ']);
    for (const [row, value] of [['Đăng nhập & bảo mật', '2 lớp: tắt'], ['Giao diện', 'Xanh'], ['Trang trí theo mùa', 'Bật'], ['Ngôn ngữ', 'Tiếng Việt'],
      ['Tiền hiển thị', 'VND'], ['Thông báo', 'Tắt'], ['Bàn phím nhập tiền', 'Bàn phím riêng'], ['Giới thiệu', 'Phiên bản']]) {
      await expect(dialog.locator('.settings-nav-item').filter({ hasText: row }).locator('.settings-nav-value')).toContainText(value);
    }
    await pickTheme('Tối');
    await expect(page.locator('html')).toHaveClass(/dark-theme/);
    await themeSheet.getByRole('button', { name: 'Kem', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/cream-theme/);
    await closeThemeSheet();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.settings-nav-item').filter({ hasText: 'Giao diện' })).toBeFocused();
    // The other choices close their sheet on the pick, and the row shows the new value straight away.
    await dialog.locator('.settings-nav-item').filter({ hasText: 'Bàn phím nhập tiền' }).click();
    await page.getByRole('dialog', { name: 'Bàn phím nhập tiền' }).getByRole('button', { name: 'Của máy', exact: true }).click();
    await expect(page.locator('.settings-choice-sheet')).toHaveCount(0);
    await expect(dialog.locator('.settings-nav-item').filter({ hasText: 'Bàn phím nhập tiền' })).toContainText('Của máy');
    await page.evaluate(() => localStorage.removeItem('caltdhy_money_keypad'));
    const rowHeights = await dialog.locator('.settings-nav-item').evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    assert.ok(rowHeights.every((height) => height >= 44), `settings rows are comfortable to tap (${rowHeights})`);
    await dialog.locator('.settings-user-summary').click();
    await expect(dialog).toHaveAccessibleName('Hồ sơ');
    await dialog.locator('#acc-display-name').fill('Nội dung chưa lưu');
    await dialog.locator('.settings-mobile-back').click();
    await expect(dialog).toHaveAccessibleName('Cài đặt');
    await dialog.locator('.settings-user-summary').click();
    await expect(dialog.locator('#acc-display-name')).toHaveValue('Nội dung chưa lưu');
    await dialog.locator('.account-modal-close-btn').click();
    await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }).click();
    await expect(dialog.locator('#acc-display-name')).toHaveValue('Nội dung chưa lưu');
    await dialog.locator('.account-modal-close-btn').click();
    await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.user-chip')).toBeFocused();
    await expect(page.locator('.topbar .tb-right button:visible')).toHaveCount(1);
    await openProfile();
    await closeSettings();
    await expect(page.locator('.user-chip')).toBeFocused();
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/cream-theme/);
    await openSettings();
    await dialog.locator('.settings-nav-item').filter({ hasText: 'Đăng nhập & bảo mật' }).click();
    await dialog.getByRole('button', { name: /^Mật khẩu/ }).click();
    await dialog.locator('#acc-new-password').fill('Draft-password-123');
    // The account button returns to the Settings home and keeps the draft; opening another section asks first.
    await page.locator('.user-chip').evaluate(button => button.click());
    await expect(dialog).toHaveAccessibleName('Cài đặt');
    await dialog.locator('.settings-user-summary').click();
    await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }).click();
    await dialog.locator('.settings-nav-item').filter({ hasText: 'Đăng nhập & bảo mật' }).click();
    await expect(dialog).toHaveAccessibleName('Đăng nhập & bảo mật');
    await expect(dialog.locator('#acc-new-password')).toHaveValue('Draft-password-123');
    await dialog.locator('.account-modal-close-btn').click();
    await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  });

  await check('settings subpages use one-tap rows, real switches and step back one level at a time', async () => {
    await openSettings();
    const open = async (name) => { await dialog.locator('.settings-nav-item').filter({ hasText: name }).click(); await expect(dialog).toHaveAccessibleName(name); };
    await open('Thông báo');
    const switches = dialog.getByRole('switch');
    await expect(switches).toHaveCount(3);
    // This account's email is not verified: reminders by email cannot be turned on, and the page says why.
    // Without email settings on the server (CI, no .env) the reason changes to "not available here" as soon as
    // the server config arrives, so either sentence is right.
    await expect(dialog.getByRole('switch', { name: 'Khoản định kỳ sắp đến hạn' })).toBeDisabled();
    await expect(dialog.locator('.settings-info-note')).toContainText(/Cần xác minh email|Email nhắc chưa dùng được/);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveAccessibleName('Cài đặt');
    await expect(dialog.locator('.settings-nav-item').filter({ hasText: 'Thông báo' })).toBeFocused();
    await open('Dữ liệu & sao lưu');
    for (const row of await dialog.locator('button.settings-row').all()) {
      const box = await row.boundingBox();
      assert.ok(box.height >= 44 && box.width >= 300, 'the whole row is the button');
    }
    await dialog.getByRole('button', { name: /^Đặt lại dữ liệu chi tiêu/ }).click();
    const reset = page.getByRole('alertdialog', { name: 'Xác nhận đặt lại dữ liệu' });
    await expect(reset).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reset).toHaveCount(0);
    await expect(dialog).toHaveAccessibleName('Dữ liệu & sao lưu');
    await dialog.locator('.settings-mobile-back').click();
    await open('Giới thiệu');
    await expect(dialog.locator('.settings-about-brand')).toContainText('Phiên bản');
    await closeSettings();
  });

  await check('plan shows a compact alert strip and opens all alerts in a sheet without moving the page', async () => {
    await goPlan();
    const alerts = page.getByTestId('plan-attention');
    await expect(alerts.locator('.plan-attention-count')).toHaveText('4');
    await expect(alerts.locator('.plan-attention-lead-detail')).toBeVisible();
    // Measure only once the page has settled: a web font or a card above that finishes loading
    // late can still move the strip by a few pixels (seen on CI), which is not the sheet's doing.
    await page.evaluate(() => document.fonts.ready);
    let before = await alerts.boundingBox();
    for (let tries = 0; tries < 20; tries += 1) {
      await page.waitForTimeout(100);
      const now = await alerts.boundingBox();
      if (JSON.stringify(now) === JSON.stringify(before)) break;
      before = now;
    }
    await alerts.getByRole('button', { name: 'Xem tất cả 4 việc' }).click();
    const sheet = page.getByTestId('plan-attention-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.plan-attention-row')).toHaveCount(4);
    assert.deepEqual(await alerts.boundingBox(), before, 'opening the sheet must not push the page');
    await expect(page).toHaveURL(/\/plan\/overview$/);
    await sheet.locator('.plan-attention-row').filter({ hasText: /định kỳ kiểm thử/ }).click();
    await expect(sheet).toHaveCount(0);
    await page.waitForURL('**/plan/recurring');
    await expect(page.locator('.recurring-view-v2-container')).toBeVisible();
    await expect(page.locator('.recurring-row-card')).toHaveCount(1);
  });

  await check('settings and compact planning fit small phones in all four themes', async () => {
    for (const [theme, label] of [['dark', 'Tối'], ['light', 'Sáng'], ['cream', 'Kem'], ['green', 'Xanh']]) {
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await openSettings();
        await pickTheme(label);
        await expect(page.locator('html')).toHaveClass(new RegExp(theme + '-theme'));
        await fit(themeSheet, `${theme}/${width} theme sheet`);
        for (const button of await themeSheet.getByRole('button').all()) {
          const box = await button.boundingBox();
          assert.ok(box.height >= 44 && box.width >= 44, 'Theme touch target');
        }
        await closeThemeSheet();
        await fit(dialog, `${theme}/${width} settings`);
        if (saveEvidence && width === 390) await dialog.screenshot({ path: path.join(evidence, `settings-${theme}.png`) });
        await closeSettings();
        await goPlan();
        await fit(page.locator('.plan-feature-view'), `${theme}/${width} plan`);
        const metricsBox = await page.locator('.plan-metrics-grid').boundingBox();
        assert.ok(metricsBox.height < 380, `${theme}/${width}: summary stays compact (${metricsBox.height})`);
        const clipped = await page.locator('.plan-metric-value').evaluateAll(nodes => nodes.filter(node =>
          node.scrollWidth > node.clientWidth + 1).map(node => node.textContent));
        assert.deepEqual(clipped, [], 'Summary amounts must remain fully readable');
        // Capture the phone viewport: full-page images place fixed navigation
        // in the middle of a tall image and misrepresent the actual screen.
        if (saveEvidence && width === 390) await page.screenshot({ path: path.join(evidence, `plan-${theme}.png`) });
        for (const tab of ['wallets', 'budgets', 'recurring']) {
          await page.goto('/spending/plan/' + tab);
          await expect(page.locator('.plan-feature-view')).toBeVisible();
          // The route shell can render before the fixture data reaches its store.
          // Phones open the one-line list view by default (UX WAL-08); wider screens show cards.
          if (tab === 'wallets') await expect(page.locator('.wallet-row-name').filter({ hasText: wallet.name })).toBeVisible();
          if (tab === 'budgets') await expect(page.locator('.bdash-row.is-over')).toHaveCount(2);
          if (tab === 'recurring') await expect(page.locator('.recurring-row-card')).toHaveCount(1);
          await fit(page.locator('.plan-feature-view'), `${theme}/${width} ${tab}`);
          if (saveEvidence && width === 390) await page.screenshot({ path: path.join(evidence, `${tab}-${theme}.png`) });
        }
      }
    }
  });

  await check('bottom navigation stays at the viewport edge throughout scrolling', async () => {
    const layouts = [];
    for (const [theme, label] of [['dark', 'Tối'], ['light', 'Sáng'], ['cream', 'Kem'], ['green', 'Xanh']]) {
      await openSettings();
      await pickTheme(label);
      await closeThemeSheet();
      await closeSettings();
      await goPlan();
      for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
        await page.setViewportSize({ width, height });
        for (const [position, fraction] of [['top', 0], ['middle', .5], ['bottom', 1]]) {
          await page.evaluate(value => {
            document.activeElement?.blur();
            window.scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) * value, behavior: 'instant' });
          }, fraction);
          await expect.poll(() => page.locator('.mobile-primary-nav').evaluate(nav => {
            const rect = nav.getBoundingClientRect();
            return Math.abs(rect.bottom - innerHeight);
          }), { message: `${theme}/${width}/${position}: navigation sits at the screen bottom` }).toBeLessThanOrEqual(1);
          const layout = await page.locator('.mobile-primary-nav').evaluate(nav => {
            const rect = nav.getBoundingClientRect();
            return { top: rect.top, bottom: rect.bottom, height: rect.height, scrollY,
              viewportHeight: innerHeight, position: getComputedStyle(nav).position };
          });
          assert.equal(layout.position, 'fixed');
          assert.ok(layout.top >= 0 && layout.height >= 44);
          // 7b: the bottom bar has five slots; the centred "+" is a 44px+ target that never overlaps its neighbours.
          const slots = await page.locator('.mobile-primary-nav > *').evaluateAll(nodes => nodes.map(node => {
            const rect = node.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width, height: rect.height, label: node.getAttribute('aria-label') || node.textContent.trim() };
          }));
          assert.equal(slots.length, 5, `${theme}/${width}: bottom bar has 4 destinations + the add button`);
          assert.equal(slots[2].label, 'Thêm giao dịch');
          assert.ok(Math.abs((slots[2].left + slots[2].right) / 2 - width / 2) <= 1, `${theme}/${width}: the add button is centred`);
          for (const [index, slot] of slots.entries()) {
            assert.ok(slot.width >= 44 && slot.height >= 44, `${theme}/${width}: slot ${index} is a 44px target (${slot.width}x${slot.height})`);
            if (index) assert.ok(slot.left >= slots[index - 1].right - 0.5, `${theme}/${width}: slot ${index} does not overlap the previous one`);
          }
          if (fraction > 0) assert.ok(layout.scrollY > 0, 'The long page actually scrolled');
          if (position === 'bottom') {
            // The tip card shows only when a category is over its limit (UX PLAN-07), so measure the last card.
            const contentBottom = await page.locator('.plan-overview-container > :last-child').evaluate(node => node.getBoundingClientRect().bottom);
            assert.ok(contentBottom <= layout.top, 'The last planning card can scroll clear of navigation');
          }
          layouts.push({ theme, width, position, ...layout });
          if (theme === 'cream' && width === 390) {
            if (saveEvidence) await page.screenshot({ path: path.join(evidence, `plan-cream-${position}.png`) });
          }
        }
      }
    }
    fs.writeFileSync(path.join(evidence, 'bottom-navigation-layouts.json'), JSON.stringify(layouts, null, 2));
  });

  await check('profile failure shows safe actionable copy instead of an API exception', async () => {
    await openProfile();
    await dialog.locator('#acc-display-name').fill('Tên mới kiểm thử');
    await page.route('**/api/auth/profile', route => route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ success: false, message: "Cannot read properties of undefined (reading 'getPixelForValue')" }) }), { times: 1 });
    await dialog.locator('form button[type=submit]').first().click();
    await expect(dialog.locator('.account-feedback-msg.error[role="alert"]').first()).toBeVisible();
    assert.doesNotMatch(await dialog.innerText(), /getPixelForValue|undefined|TypeError/);
    await dialog.locator('.account-modal-close-btn').click();
    await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  });

  await check('three languages keep the settings entry and theme controls usable', async () => {
    for (const [locale, title] of [['en', 'Settings'], ['zh-CN', '设置'], ['vi', 'Cài đặt']]) {
      await page.evaluate(value => localStorage.setItem('caltdhy_lang', value), locale);
      await page.reload();
      await openSettings();
      await expect(dialog).toHaveAccessibleName(title);
      await fit(dialog, locale + ' settings');
      await closeSettings();
      await goPlan();
      await fit(page.locator('.plan-feature-view'), locale + ' plan');
    }
  });

  await check('a failed screen uses safe themed copy and navigation recovers', async () => {
    for (const theme of ['dark', 'light', 'cream', 'green']) {
      const errorPage = await context.newPage();
      try {
        await errorPage.addInitScript(value => localStorage.setItem('caltdhy_theme', value), theme);
        await errorPage.route('**/assets/PlanView-*.js', route => route.fulfill({ contentType: 'application/javascript',
          body: "throw new TypeError(\"Cannot read properties of undefined (reading 'getPixelForValue')\");" }));
        await errorPage.goto('/spending/plan/overview');
        await expect(errorPage.getByRole('heading', { name: 'Đã xảy ra lỗi hiển thị', exact: true })).toBeVisible();
        assert.doesNotMatch(await errorPage.locator('body').innerText(), /getPixelForValue|undefined|TypeError/);
        await fit(errorPage.locator('.app-container'), theme + ' error');
        if (saveEvidence) await errorPage.screenshot({ path: path.join(evidence, `error-${theme}.png`) });
        await errorPage.locator('.mobile-primary-nav').getByRole('button', { name: 'Trang chủ' }).click();
        await expect(errorPage.locator('.home-txns-view-all-btn')).toBeVisible();
        await expect(errorPage.getByRole('heading', { name: 'Đã xảy ra lỗi hiển thị', exact: true })).toHaveCount(0);
      } finally { await errorPage.close(); }
    }
  });
  await require('./jars-ux-scenarios.cjs')({ page, check, backend, user, wallet, evidence, fit });

  await check('jar money names its jar on Home, History and Wallets, never "Tiền mặt" or "Ví nguồn"', async () => {
    const api = context.request;
    const { csrfToken } = await (await api.get('/api/auth/csrf')).json();
    const send = async (method, url, data) => {
      const response = await api[method](url, { headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() }, data });
      assert.ok(response.ok(), `${method} ${url}: ${response.status()} ${await response.text()}`);
      return (await response.json()).data;
    };
    const walletId = String(wallet._id);
    const jar = async (name) => {
      const made = await send('post', '/api/jars', { name, target: 5000000, color: '#3B82F6', category: 'Mục tiêu chung', current: 0 });
      return made._id || made.id;
    };
    const move = (id, action, amount, reason) => send('patch', `/api/jars/${id}/${action}`, { amount, walletId, reason });
    const trip = await jar('Du lịch Đà Lạt'), gone = await jar('Hũ sắp xoá');
    await move(gone, 'deposit', 20000, '');
    await move(gone, 'withdraw', 20000, '');
    await send('delete', `/api/jars/${gone}`);
    await move(trip, 'deposit', 300000, 'Nạp định kỳ');
    await move(trip, 'withdraw', 100000, '');
    const bill = await send('post', '/api/jars/installments', { name: 'Tiền nhà trọ sinh viên', icon: 'home', cycle: 'monthly',
      amount: 4200000, walletId, category: 'Housing & Bills', nextDueDate: '2026-12-28' });
    await send('patch', `/api/jars/installments/${bill._id || bill.id}/pay`, { walletId, period: '2026-12-28' });
    for (const [category, desc] of [['Coffee', 'Cà phê sữa đá'], ['Thú cưng', 'Hạt cho mèo']]) {
      await send('post', '/api/spending', { walletId, type: 'expense', amount: 35000, category, desc, date: '2026-10-13' });
    }

    const phone = await context.newPage();
    // Cách vẽ của một biểu tượng, bỏ qua cỡ: hai nơi cùng một danh mục phải cùng nét.
    const drawing = (locator) => locator.evaluate(node => [...node.querySelectorAll('svg *, .category-mark-letter')]
      .map(part => part.getAttribute('d') || part.getAttribute('points') || part.textContent.trim() || part.outerHTML).join('|'));
    const JAR = 'M6 5h12';
    const jarIcons = async (scope, label) => {
      const rows = scope.locator('.txn-item', { hasText: /hũ/i });
      await expect(rows.first()).toBeVisible();
      for (const row of await rows.all()) assert.ok((await drawing(row.locator('.txn-item__icon'))).includes(JAR), `${label}: a jar row shows the jar`);
    };
    const desk = await browser.newContext({ baseURL: 'http://127.0.0.1:' + server.address().port, locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh', serviceWorkers: 'block', viewport: { width: 1280, height: 900 },
      storageState: await context.storageState() });
    try {
      phone.on('pageerror', error => errors.push(error.message));
      const name = wallet.name;
      const wrong = /Tiền mặt →|Ví nguồn|Ví đích/;
      await phone.goto('/spending/analytics/transactions');
      const history = phone.locator('.transaction-ledger-table');
      await expect(history).toContainText(`${name} → Hũ Du lịch Đà Lạt`);
      await expect(history).toContainText(`Hũ Du lịch Đà Lạt → ${name}`);
      await expect(history).toContainText(`${name} → Hũ tiết kiệm`);
      await expect(history).toContainText(`Hũ tiết kiệm → ${name}`);
      assert.doesNotMatch(await history.innerText(), wrong);
      await fit(history, 'history with jar routes');
      // Server ghép cả loại, ghi chú và tên hũ vào mô tả: tiêu đề chỉ giữ phần riêng, đọc được trọn.
      const titles = history.locator('.txn-item__title');
      for (const title of ['Tiền nhà trọ sinh viên', 'Nạp định kỳ', 'Rút từ hũ']) {
        const heading = titles.getByText(title, { exact: true }).first();
        await expect(heading).toBeVisible();
        assert.ok(await heading.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight),
          `"${title}" is not cut off at 390px`);
      }
      assert.doesNotMatch((await titles.allInnerTexts()).join('\n'), /định kỳ:|\(Nạp hũ|\(Rút từ hũ/);
      const bill = history.locator('.txn-item', { hasText: 'Tiền nhà trọ sinh viên' });
      await expect(bill.locator('.txn-item__meta')).toContainText('Định kỳ · ');
      await expect(bill.locator('.txn-item__title')).toHaveAttribute('title', 'Thanh toán định kỳ: Tiền nhà trọ sinh viên');
      // Dòng phụ xuống dòng thay vì cắt mất tên hũ.
      const route = history.locator('.txn-item', { hasText: 'Nạp định kỳ' }).locator('.txn-item__meta');
      assert.ok(await route.evaluate(node => node.scrollWidth <= node.clientWidth), 'the jar route wraps instead of being cut');
      await phone.screenshot({ path: path.join(evidence, 'history-jar-rows.png') });
      await jarIcons(history, 'History');
      // Danh mục đã chọn trong form trên điện thoại vẽ đúng như dòng của nó trong danh sách.
      for (const desc of ['Cà phê sữa đá', 'Hạt cho mèo']) {
        const row = history.locator('.txn-item', { hasText: desc });
        await expect(row).toBeVisible();
        const listed = await drawing(row.locator('.txn-item__icon'));
        await row.click();
        const form = phone.getByRole('dialog');
        assert.equal(await drawing(form.locator('.txn-category-summary__icon')), listed, `${desc}: one icon in the list and in the form`);
        if (desc === 'Cà phê sữa đá') assert.ok(!listed.startsWith('C'), 'Coffee has a drawn cup, not a letter');
        await form.locator('.txn-category-summary').click();
        const option = phone.locator('.txn-cat-option.is-selected .txn-cat-option__icon');
        assert.equal(await drawing(option), listed, `${desc}: one icon in the category sheet too`);
        await phone.goto('/spending/analytics/transactions');
      }

      await phone.goto('/spending/home');
      const recent = phone.locator('.home-txns-list');
      await expect(recent).toContainText(`Hũ Du lịch Đà Lạt → ${name}`);
      assert.doesNotMatch(await recent.innerText(), wrong);
      assert.doesNotMatch((await recent.locator('.txn-item__title').allInnerTexts()).join('\n'), /định kỳ:|\(Nạp hũ|\(Rút từ hũ/);
      await expect(recent.getByRole('button', { name: /Thanh toán định kỳ: Tiền nhà trọ sinh viên/ })).toBeVisible();
      await phone.screenshot({ path: path.join(evidence, 'home-jar-rows.png') });

      const wide = await desk.newPage();
      await wide.goto(`/spending/plan/wallets?wallet=${walletId}`);
      const pane = wide.locator('.wallet-pane-txns');
      await expect(pane).toContainText('Chuyển đến Hũ Du lịch Đà Lạt');
      await expect(pane).toContainText('Nhận từ Hũ Du lịch Đà Lạt');
      assert.doesNotMatch(await pane.innerText(), wrong);
      await wide.screenshot({ path: path.join(evidence, 'wallet-jar-rows.png') });
      await jarIcons(pane, 'Wallets');
    } finally { await phone.close(); await desk.close(); }
  });
  assert.deepEqual(errors, [], 'No unhandled browser errors in normal flows');
  console.log(`PASS ${passed} mobile UX scenarios; screenshots: ${evidence}`);
  await context.close();
})().catch(async error => {
  console.error(error); process.exitCode = 1;
  if (page && !page.isClosed()) {
    fs.mkdirSync(evidence, { recursive: true });
    await page.screenshot({ path: path.join(evidence, 'failure.png'), fullPage: true });
    fs.writeFileSync(path.join(evidence, 'failure.txt'), await page.locator('body').innerText());
  }
}).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.disconnect();
  if (database) await database.stop();
});
