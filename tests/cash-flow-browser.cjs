'use strict';

// Real production-browser coverage. Build first: npm run build --prefix frontEnd-react.
// Fixtures live in an ephemeral database; evidence contains synthetic transactions only.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { chromium, expect } = require('@playwright/test');
const { skipWelcome } = require('./skip-welcome.cjs');
const backend = createRequire(path.resolve(__dirname, '../backEnd/server/package.json'));
const mongoose = backend('mongoose');
const { MongoMemoryReplSet } = backend('mongodb-memory-server');
const evidenceDir = process.env.CASH_FLOW_QA_DIR || path.join(os.tmpdir(), 'caltdhy-cash-flow-evidence');
// Evidence screenshots are for reviewing a UI change by eye; the assertions never read them. Encoding
// dozens of PNGs on every run costs CPU, so they are written only on request (failure shots always are).
const saveEvidence = process.env.SAVE_QA_EVIDENCE === '1' || Boolean(process.env.CASH_FLOW_QA_DIR);
let server, db, browser, auditPage, passed = 0;
async function check(name, work) {
  if (process.env.CASH_FLOW_SCENARIO && !name.includes(process.env.CASH_FLOW_SCENARIO)) return;
  await work(); passed += 1; console.log('PASS ' + name);
}

(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN: '1h', HOST: '127.0.0.1', REGISTRATION_MODE: 'open',
    AUTH_RATE_LIMIT_MAX: '1000', API_RATE_LIMIT_MAX: '100000' });
  for (const key of ['MONGODB_URI', 'CLIENT_URL', 'CORS_WHITELIST', 'GMAIL_USER', 'GMAIL_PASS', 'COOKIE_SECURE']) delete process.env[key];
  let app;
  server = http.createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  app = backend('./server');
  db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(db.getUri('caltdhy_cash_flow_test'));
  for (const model of Object.values(mongoose.models)) { await model.createCollection(); await model.createIndexes(); }
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const localChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } :
      process.platform === 'darwin' && fs.existsSync(localChrome) ? { executablePath: localChrome } : {}) });
  const context = await browser.newContext({ baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh',
    serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  auditPage = page;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // UTC is still October 4; the user's local date is already October 5.
  await page.clock.setFixedTime(new Date('2026-10-04T19:30:00Z'));
  const email = 'cash-flow-' + crypto.randomUUID() + '@example.test';
  await page.goto('/signup');
  await page.locator('#fullName').fill('Cash Flow Audit');
  await page.locator('#emailIn').fill(email);
  await page.locator('#pwIn').fill('Browser-test-1234');
  await page.locator('#signupForm button[type=submit]').click();
  await page.waitForURL('**/spending/home');
  await skipWelcome(page);
  const user = await backend('./models/User').findOne({ email });
  const wallet = await backend('./models/Wallet').findOne({ userId: user._id, isDefault: true });
  const fixture = (date, type, amount, desc, fee = 0) => ({ userId: user._id, walletId: wallet._id,
    date, type, amount, fee, category: type === 'income' ? 'Lương' : 'Ăn uống', desc });
  await backend('./models/Transaction').insertMany([
    fixture('2026-10-02', 'income', 7000000, 'Lương kiểm thử 7 triệu'),
    fixture('2026-10-05', 'income', 80000, 'Thu nhập thêm kiểm thử'),
    fixture('2026-10-01', 'expense', 440000, 'Ngày chi lớn nhất kiểm thử', 8000),
    fixture('2026-10-02', 'expense', 222000, 'Chi ngày 2 kiểm thử'),
    fixture('2026-10-03', 'expense', 129000, 'Chi ngày 3 kiểm thử'),
    fixture('2026-10-04', 'expense', 152000, 'Chi ngày 4 kiểm thử'),
    fixture('2026-10-05', 'expense', 117000, 'Chi ngày 5 kiểm thử'),
    fixture('2026-10-05', 'expense', 70000, 'Thanh toán định kỳ: Internet kiểm thử', 2000),
    ...['04', '05', '06', '07', '08', '09'].flatMap((month, index) => [
      fixture(`2026-${month}-02`, 'income', 7000000, `Lương tháng ${month} kiểm thử`),
      fixture(`2026-${month}-07`, 'expense', 140000 + index * 1000, `Chi tháng ${month} kiểm thử`)
    ]),
    fixture('2026-09-18', 'expense', 350000, 'Chi tháng 9 ngày 18 kiểm thử'),
    fixture('2026-09-21', 'expense', 480000, 'Chi tháng 9 ngày 21 kiểm thử'),
    fixture('2026-09-25', 'expense', 222000, 'Chi tháng 9 ngày 25 kiểm thử'),
    fixture('2026-09-28', 'expense', 152000, 'Chi tháng 9 ngày 28 kiểm thử')
  ]);
  const panel = page.getByTestId('cashflow-panel');
  const chart = page.getByTestId('cashflow-chart');
  const popover = page.getByTestId('cashflow-popover');
  const drawer = page.getByRole('dialog', { name: /Giao dịch ngày/ });
  const period = page.getByTestId('cashflow-period-trigger');
  const display = page.getByTestId('cashflow-display-trigger');
  // `route`: trang Dòng tiền là màn hình riêng (đợt 11); trên máy tính, "Tóm tắt thu chi" vẫn là
  // trang cuộn dài chứa cùng khối, dùng cho kiểm thử cần cuộn trang.
  async function enter(route = '/spending/analytics/cash-flow') {
    await page.goto(route);
    await expect(panel).toBeVisible();
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('data-scale-min', '0');
  }
  async function closePopover() {
    if (await popover.count()) { await page.keyboard.press('Escape'); await expect(popover).toHaveCount(0); }
  }
  // Đợt 15h: trong lúc trang cuộn và 150ms sau đó (html[data-scrolling]), tấm nội dung tắt
  // pointer-events. Bấm ngay sau khi tự cuộn thì Playwright thấy nút chưa nhận chuột, tự cuộn lại
  // để thử tiếp và làm lệch vị trí đang đo. Người dùng thật cũng dừng cuộn rồi mới bấm.
  async function waitForScrollIdle() {
    // Sự kiện scroll tới ở khung hình kế tiếp; chờ hai khung để data-scrolling kịp được gắn.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.waitForFunction(() => !('scrolling' in document.documentElement.dataset));
  }
  async function selectMode(mode, month) {
    await closePopover(); await period.click();
    await popover.locator(`input[type=radio][value="${mode}"]`).locator('..').click();
    await closePopover();
    if (month) await chooseMonth(month);
    await expect(chart).toHaveAttribute('data-mode', mode);
  }
  // The month is chosen once for the whole Analytics page, in its header.
  async function chooseMonth(month) {
    await page.getByTestId('analytics-month-trigger').click();
    await page.getByTestId('analytics-month-popover').locator(`[data-month="${month}"]`).click();
    await expect(page.getByTestId('analytics-month-popover')).toHaveCount(0);
  }
  const monthTrigger = page.getByTestId('analytics-month-trigger');
  async function selectSeries(series) {
    await closePopover(); await display.click();
    await popover.locator(`input[type=radio][value="${series}"]`).locator('..').click();
    await closePopover(); await expect(chart).toHaveAttribute('data-series', series);
  }
  async function includeRecurring(include) {
    await closePopover(); await display.click();
    await page.getByTestId('cashflow-recurring-input').setChecked(include);
    await closePopover();
  }
  async function drillSeptember() {
    await expect(chart).toHaveAttribute('data-mode', '6months');
    const point = JSON.parse(await chart.getAttribute('data-point-positions'))
      .find(item => item.index === 4 && item.datasetIndex === 0);
    await chart.click({ position: { x: point.x, y: point.y } });
    await expect(page.getByTestId('cashflow-back-period')).toBeVisible();
    await expect(chart).toHaveAttribute('data-mode', 'daily');
    await expect(monthTrigger).toContainText(/9/);
  }
  async function failNextPreferences() {
    await page.route('**/api/auth/preferences', route => route.fulfill({ status: 500,
      contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Cash-flow preference fixture failure' }) }), { times: 1 });
    return { response: page.waitForResponse(response => response.url().endsWith('/api/auth/preferences') && response.status() === 500) };
  }
  const preferences = async () => (await (await context.request.get('/api/auth/session')).json()).user.preferences;
  const labels = async () => JSON.parse(await chart.getAttribute('data-visible-labels'));
  const currency = amount => new RegExp(amount.toLocaleString('vi-VN').replace(/\./g, '\\.'));
  async function panelScreenshot(name) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    // A fixed phone navigation bar otherwise appears halfway through a tall element capture.
    // This affects the capture only; all viewport/menu captures retain the real navigation.
    if (saveEvidence) await panel.screenshot({ path: path.join(evidenceDir, name), animations: 'disabled',
      style: '.mobile-primary-nav { visibility: hidden !important; }' });
  }
  async function chartAlpha(dayIndex) {
    return chart.evaluate((canvas, index) => {
      const point = JSON.parse(canvas.dataset.pointPositions).find(item => item.index === index && item.datasetIndex === 0);
      const scaleX = canvas.width / canvas.clientWidth, scaleY = canvas.height / canvas.clientHeight;
      return canvas.getContext('2d').getImageData(Math.floor(point.x * scaleX), Math.floor(18 * scaleY), 1, 1).data[3];
    }, dayIndex);
  }
  async function barAlpha(index, datasetIndex = 0) {
    return chart.evaluate((canvas, selected) => {
      const point = JSON.parse(canvas.dataset.pointPositions)
        .find(item => item.index === selected.index && item.datasetIndex === selected.datasetIndex);
      return canvas.getContext('2d').getImageData(Math.floor(point.x * canvas.width / canvas.clientWidth),
        Math.floor(point.y * canvas.height / canvas.clientHeight), 1, 1).data[3];
    }, { index, datasetIndex });
  }
  async function verifyFit(locator, label) {
    const layout = await locator.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
        viewportWidth: innerWidth, viewportHeight: innerHeight,
        overflow: element.scrollWidth - element.clientWidth,
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    assert.ok(layout.left >= -1 && layout.right <= layout.viewportWidth + 1, `${label}: fits horizontally (${JSON.stringify(layout)})`);
    assert.ok(layout.overflow <= 1 && layout.documentOverflow <= 1, `${label}: no horizontal overflow (${JSON.stringify(layout)})`);
    return layout;
  }
  async function verifyTextContrast(locator, selector, label) {
    const violations = await locator.evaluate((element, selected) => {
      const context = document.createElement('canvas').getContext('2d');
      context.canvas.width = context.canvas.height = 1;
      const rgba = color => {
        context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
        const value = [...context.getImageData(0, 0, 1, 1).data]; value[3] /= 255; return value;
      };
      const blend = (foreground, background) => foreground.slice(0, 3)
        .map((channel, index) => channel * foreground[3] + background[index] * (1 - foreground[3]));
      const luminance = rgb => rgb.map(channel => channel / 255)
        .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
        .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
      return [...element.querySelectorAll(selected)].filter(node => node.getClientRects().length && node.textContent.trim())
        .map(node => {
          const ancestors = [];
          for (let current = node; current; current = current.parentElement) ancestors.unshift(current);
          const background = ancestors.reduce((color, current) => blend(rgba(getComputedStyle(current).backgroundColor), color), [255, 255, 255]);
          const foreground = blend(rgba(getComputedStyle(node).color), background);
          const first = luminance(foreground), second = luminance(background);
          return { text: node.textContent.trim(), contrast: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05) };
        }).filter(item => item.contrast < 4.5);
    }, selector);
    assert.deepEqual(violations, [], `${label}: small text contrast must be at least 4.5:1`);
  }

  await check('expense-only rescales a real 7M salary comparison from a zero baseline', async () => {
    await enter();
    await expect(chart).toHaveAttribute('data-series', 'expense');
    await expect(chart).toHaveAttribute('data-mode', 'daily');
    const expenseScale = Number(await chart.getAttribute('data-scale-max'));
    assert.ok(expenseScale >= 448000 && expenseScale < 700000, `expense scale ${expenseScale}`);
    assert.equal((await labels()).length, 31);
    await expect.poll(() => barAlpha(0)).toBeGreaterThan(240);
    await panelScreenshot('expense-scale-dark.png');
    await selectSeries('both');
    await expect.poll(async () => Number(await chart.getAttribute('data-scale-max'))).toBeGreaterThanOrEqual(7000000);
    await expect(chart).toHaveAttribute('data-scale-min', '0');
    await expect.poll(() => barAlpha(1)).toBeGreaterThan(240);
    await panelScreenshot('both-scale-dark.png');
    await selectSeries('expense');
    await expect.poll(async () => Number(await chart.getAttribute('data-scale-max'))).toBeLessThan(700000);
    await expect.poll(() => chartAlpha(25)).toBeGreaterThan(100);
    assert.equal(await chartAlpha(3), 0, 'Only the future-day region is shaded');
  });

  await check('period choices aggregate months ending in the selected month and retain the current-period qualifier', async () => {
    await selectMode('3months');
    assert.equal((await labels()).length, 3);
    await expect(panel).toContainText(/2026/);
    await expect(panel).toContainText(/đang diễn ra|đến ngày|chưa kết thúc/i);
    await selectMode('6months');
    assert.equal((await labels()).length, 6);
    await selectMode('3months', '2026-09');
    assert.equal((await labels()).length, 3);
    await expect(monthTrigger).toContainText(/9|09/);
    await selectMode('daily', '2026-10');
    assert.equal((await labels()).length, 31);
    await expect.poll(() => chartAlpha(25)).toBeGreaterThan(100);
    await selectMode('daily', '2026-09');
    await expect.poll(() => chartAlpha(25)).toBe(0);
    await selectMode('daily', '2026-10');
  });

  await check('local date magnifier opens income or expense details without changing the period', async () => {
    await selectSeries('expense');
    await page.getByTestId('cashflow-date-trigger').click();
    await expect(page.getByTestId('cashflow-date-input')).toHaveAttribute('data-value', '2026-10-05');
    await page.getByTestId('cashflow-date-input').locator('[data-iso="2026-10-01"]').click();
    await page.getByTestId('cashflow-date-open').click();
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.day-drawer-summary strong')).toContainText(currency(448000));
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    await expect(chart).toHaveAttribute('data-mode', 'daily');
    await selectSeries('income');
    await page.getByTestId('cashflow-date-trigger').click();
    await page.getByTestId('cashflow-date-input').locator('[data-iso="2026-10-02"]').click();
    await page.getByTestId('cashflow-date-open').click();
    await expect(drawer.locator('.day-drawer-summary strong')).toContainText(currency(7000000));
    await expect(drawer.locator('.day-drawer-tabs button.is-active')).toHaveText('Thu nhập');
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    await selectSeries('expense');
  });

  await check('recurring scope agrees in top-day totals, drawer and filtered history including fees', async () => {
    await includeRecurring(true);
    await expect(panel.locator('.cashflow-summary dd').nth(1)).toContainText(currency(1140000));
    await page.getByTestId('cashflow-more-days').click();
    const day = page.locator('[data-testid="cashflow-top-day"][data-date="2026-10-05"]');
    await expect(day).toContainText(currency(189000));
    await day.click();
    await expect(drawer.locator('.day-drawer-summary strong')).toContainText(currency(189000));
    await expect(drawer.locator('.transaction-inspection-row')).toHaveCount(2);
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    await includeRecurring(false);
    await expect(panel.locator('.cashflow-summary dd').nth(1)).toContainText(currency(1068000));
    await page.getByTestId('cashflow-more-days').click();
    await expect(day).toContainText(currency(117000));
    await day.click();
    await expect(drawer.locator('.day-drawer-summary strong')).toContainText(currency(117000));
    await expect(drawer.locator('.transaction-inspection-row')).toHaveCount(1);
    await expect(drawer.locator('.day-drawer-summary')).toContainText(/định kỳ/i);
    await drawer.getByRole('button', { name: 'Xem đầy đủ trong lịch sử' }).click();
    await page.waitForURL(/transactions\?date=2026-10-05.*excludeRecurring=1/);
    await expect(page.locator('.transaction-ledger-row')).toHaveCount(1);
    await enter();
  });

  await check('remembered choices, pinned default, unpin and month drill-down preserve deliberate preferences', async () => {
    await selectMode('3months'); await selectSeries('expense'); await includeRecurring(false);
    await expect.poll(async () => (await preferences()).cashFlow?.lastUsed)
      .toEqual({ mode: '3months', series: 'expense', excludeRecurring: true });
    await page.reload(); await expect(chart).toHaveAttribute('data-mode', '3months');
    await display.click(); await page.getByTestId('cashflow-pin-default').click(); await closePopover();
    await expect.poll(async () => (await preferences()).cashFlow?.pinnedDefault)
      .toEqual({ mode: '3months', series: 'expense', excludeRecurring: true });
    await selectMode('6months'); await selectSeries('both'); await includeRecurring(true);
    await page.reload();
    await expect(chart).toHaveAttribute('data-mode', '3months');
    await expect(chart).toHaveAttribute('data-series', 'expense');
    await display.click(); await page.getByTestId('cashflow-clear-default').click(); await closePopover();
    await expect.poll(async () => (await preferences()).cashFlow?.pinnedDefault).toBe(null);
    await selectMode('6months'); await selectSeries('both');
    await expect.poll(async () => (await preferences()).cashFlow?.lastUsed?.mode).toBe('6months');
    await page.reload(); await expect(chart).toHaveAttribute('data-mode', '6months');
    const before = (await preferences()).cashFlow.lastUsed;
    // Click the visible September income column in the six-month chart.
    await drillSeptember();
    assert.deepEqual((await preferences()).cashFlow.lastUsed, before, 'Inspecting a month does not rewrite the remembered mode');
    await page.getByTestId('cashflow-back-period').click();
    await expect(chart).toHaveAttribute('data-mode', '6months');
  });

  await check('failed period choices and pinning from a drilled month preserve the remembered view and back context', async () => {
    const remembered = (await preferences()).cashFlow.lastUsed;
    await drillSeptember();
    const periodFailure = await failNextPreferences();
    await period.click();
    await popover.locator('input[type=radio][value="3months"]').locator('..').click();
    await periodFailure.response; await closePopover();
    await expect(chart).toHaveAttribute('data-mode', 'daily');
    await expect(page.getByTestId('cashflow-back-period')).toBeVisible();
    assert.deepEqual((await preferences()).cashFlow.lastUsed, remembered);
    await page.getByTestId('cashflow-back-period').click();
    await expect(chart).toHaveAttribute('data-mode', '6months');
    await expect(monthTrigger).toContainText(/10/);

    await drillSeptember(); await display.click();
    const pinnedBefore = (await preferences()).cashFlow.pinnedDefault;
    const pinFailure = await failNextPreferences();
    await page.getByTestId('cashflow-pin-default').click();
    await pinFailure.response;
    await expect(page.getByTestId('cashflow-pin-default')).toBeEnabled();
    assert.deepEqual((await preferences()).cashFlow.pinnedDefault, pinnedBefore);
    assert.deepEqual((await preferences()).cashFlow.lastUsed, remembered);
    await expect(chart).toHaveAttribute('data-mode', 'daily');
    await expect(page.getByTestId('cashflow-back-period')).toBeVisible();

    await page.getByTestId('cashflow-pin-default').click();
    await expect.poll(async () => (await preferences()).cashFlow.pinnedDefault)
      .toEqual({ ...remembered, mode: 'daily' });
    assert.deepEqual((await preferences()).cashFlow.lastUsed, remembered);
    await closePopover();
    await expect(page.getByTestId('cashflow-back-period')).toBeVisible();
    await page.getByTestId('cashflow-back-period').click();
    await expect(chart).toHaveAttribute('data-mode', '6months');
    await expect(monthTrigger).toContainText(/10/);
    await display.click(); await page.getByTestId('cashflow-clear-default').click(); await closePopover();
    await expect.poll(async () => (await preferences()).cashFlow.pinnedDefault).toBe(null);
  });

  await check('desktop menu follows page scrolling while its own scrolling leaves the anchor and page stable', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await enter('/spending/analytics/overview');
    await display.evaluate(trigger => window.scrollTo({
      top: window.scrollY + trigger.getBoundingClientRect().top - 200, behavior: 'instant',
    }));
    await waitForScrollIdle();
    await display.click();
    await expect(popover).toBeVisible();
    await expect(popover).not.toHaveAttribute('aria-modal', 'true');
    const initialTrigger = await display.boundingBox();
    await expect.poll(async () => (await popover.boundingBox()).y - initialTrigger.y - initialTrigger.height)
      .toBeGreaterThanOrEqual(0);
    const initialMenu = await popover.boundingBox();
    const gap = initialMenu.y - initialTrigger.y - initialTrigger.height;
    assert.ok(gap <= 16, 'Desktop menu opens next to its trigger');
    const scrollBefore = await page.evaluate(() => scrollY);
    await page.evaluate(() => window.scrollBy({ top: 64, behavior: 'instant' }));
    await expect.poll(async () => (await page.evaluate(() => scrollY)) - scrollBefore).toBe(64);
    await expect.poll(async () => {
      const trigger = await display.boundingBox(), menu = await popover.boundingBox();
      return Math.abs(menu.y - trigger.y - trigger.height - gap);
    }).toBeLessThanOrEqual(2);
    const scrolledTrigger = await display.boundingBox();
    assert.ok(Math.abs(initialTrigger.y - scrolledTrigger.y - 64) <= 2, 'The page and anchor actually moved');
    const scrolledLayout = await verifyFit(popover, 'Scrolled desktop menu');
    assert.ok(scrolledLayout.top >= 0 && scrolledLayout.bottom <= scrolledLayout.viewportHeight + 1);

    // A short desktop viewport makes the real menu scroll, independent of the page.
    await page.setViewportSize({ width: 1440, height: 420 });
    await expect(popover).toBeVisible();
    await expect.poll(async () => {
      const box = await popover.boundingBox();
      return box.y >= 0 && box.y + box.height <= 421;
    }).toBe(true);
    await expect.poll(() => popover.evaluate(element => element.scrollHeight - element.clientHeight))
      .toBeGreaterThan(20);
    const menuBeforeInternalScroll = await popover.boundingBox();
    const pageBeforeInternalScroll = await page.evaluate(() => scrollY);
    await page.mouse.move(menuBeforeInternalScroll.x + menuBeforeInternalScroll.width / 2,
      menuBeforeInternalScroll.y + menuBeforeInternalScroll.height / 2);
    await page.mouse.wheel(0, 20);
    await expect.poll(() => popover.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    assert.equal(await page.evaluate(() => scrollY), pageBeforeInternalScroll, 'Scrolling within the menu leaves the page in place');
    const menuAfterInternalScroll = await popover.boundingBox();
    assert.ok(Math.abs(menuAfterInternalScroll.x - menuBeforeInternalScroll.x) <= 1
      && Math.abs(menuAfterInternalScroll.y - menuBeforeInternalScroll.y) <= 1,
    'Internal menu scrolling leaves its viewport position unchanged');

    await closePopover();
    await expect(display).toBeFocused();
    await expect(page.locator('.cashflow-overlay')).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const afterClose = await page.evaluate(() => scrollY);
    await page.evaluate(() => window.scrollBy({ top: 48, behavior: 'instant' }));
    await expect.poll(async () => (await page.evaluate(() => scrollY)) - afterClose).toBe(48);
    await expect(popover).toHaveCount(0);
    await waitForScrollIdle();
    await display.click();
    await expect(popover).toBeVisible();
    const reopened = await verifyFit(popover, 'Reopened desktop menu');
    assert.ok(reopened.top >= 0 && reopened.bottom <= reopened.viewportHeight + 1);
    await expect.poll(async () => {
      const trigger = await display.boundingBox(), menu = await popover.boundingBox();
      return Math.abs(menu.x + menu.width - trigger.x - trigger.width);
    }, { message: 'Reopening uses the current trigger position after the previous menu was removed' }).toBeLessThanOrEqual(2);
    await closePopover();
  });

  await check('open menu adapts to a mobile sheet, locks background scrolling and restores focus and scrolling on close', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await enter();
    await display.evaluate(trigger => window.scrollTo({
      top: window.scrollY + trigger.getBoundingClientRect().top - 140, behavior: 'instant',
    }));
    await waitForScrollIdle();
    await display.click();
    await expect(popover).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(popover).toBeVisible();
    await expect(popover).toHaveAttribute('aria-modal', 'true');
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
    const sheetLayout = await verifyFit(popover, 'Resized mobile sheet');
    assert.ok(sheetLayout.top >= 0 && sheetLayout.bottom <= sheetLayout.viewportHeight + 1,
      'Sheet stays inside the mobile viewport after resizing');
    assert.ok(sheetLayout.bottom >= sheetLayout.viewportHeight - 1, 'Mobile sheet sits at the bottom of the viewport');
    const lockedScroll = await page.evaluate(() => scrollY);
    await page.mouse.move(12, Math.max(4, sheetLayout.top / 2));
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(lockedScroll);
    await closePopover();
    await expect(display).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    await expect(page.locator('.cashflow-overlay')).toHaveCount(0);
    const unlockedScroll = await page.evaluate(() => scrollY);
    await page.mouse.move(20, 200);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(unlockedScroll);

    await waitForScrollIdle();
    await display.click();
    await expect(popover).toHaveAttribute('aria-modal', 'true');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(popover).toBeVisible();
    await expect(popover).not.toHaveAttribute('aria-modal', 'true');
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    // Chromium can publish the media-query/ARIA change before the next layout
    // frame has replaced the sheet geometry with the anchored desktop menu.
    await expect.poll(() => popover.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.width <= 344 && rect.left >= 0 && rect.right <= innerWidth
        && rect.top >= 0 && rect.bottom <= innerHeight;
    }), { message: 'Resized desktop menu finishes layout inside the viewport' }).toBe(true);
    const desktopLayout = await verifyFit(popover, 'Sheet resized back to desktop');
    assert.ok(desktopLayout.top >= 0 && desktopLayout.bottom <= desktopLayout.viewportHeight + 1);
    await closePopover();
    await expect(display).toBeFocused();
  });

  await check('mobile seven-day chart keeps its ranking explicitly scoped to the whole selected month', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enter();
    await selectSeries('expense'); await selectMode('daily', '2026-10');
    await panel.getByRole('button', { name: 'Khoảng ngày sau' }).click();
    // Tuần chưa tới: Jerry ló mặt, dòng "Ngày chưa tới" và gợi ý vuốt về tuần này.
    await expect(panel.locator('.cashflow-chart--empty .cashflow-future__title')).toHaveText('Ngày chưa tới');
    await expect(panel.locator('.cashflow-chart--empty .cashflow-future__hint')).toHaveText('Vuốt sang phải để quay lại tuần này.');
    await panel.getByRole('button', { name: 'Khoảng ngày trước' }).click();
    await expect(chart).toBeVisible();
    await selectMode('daily', '2026-09');
    assert.ok((await labels()).length <= 7);
    await expect(page.getByTestId('cashflow-top-days')).toContainText(/tháng/i);
    await expect(page.getByTestId('cashflow-top-day').first()).toHaveAttribute('data-date', '2026-09-21');
    await page.getByTestId('cashflow-top-day').first().click();
    await expect(drawer.locator('.day-drawer-summary strong')).toContainText(currency(480000));
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    await selectMode('daily', '2026-10');
  });

  await check('mobile chart survives repeated section changes and resizing during animation', async () => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 390, height: 844 });
    await enter();
    const openPage = async (name) => {
      await page.locator('.tb-menu-btn').click();
      await page.locator('.mobile-drawer').getByRole('button', { name, exact: true }).click();
    };
    for (let cycle = 0; cycle < 3; cycle++) {
      for (const section of ['Chi tiêu', 'Dòng tiền', 'Báo cáo', 'Dòng tiền', 'Tóm tắt thu chi']) {
        await openPage(section);
        await expect(page.getByText('Đã xảy ra lỗi hiển thị', { exact: true })).toHaveCount(0);
        await expect(page.getByText('Chưa thể hiển thị nội dung', { exact: true })).toHaveCount(0);
        if (section === 'Dòng tiền') await expect(chart).toBeVisible();
      }
      await page.setViewportSize({ width: cycle % 2 ? 430 : 320, height: 844 });
    }
    await openPage('Dòng tiền');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('data-scale-min', '0');
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  await check('card month stepper follows the page month and the colour key explains the bars', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await enter();
    const thisMonth = page.locator('.analytics-this-month-btn');
    if (await thisMonth.count()) await thisMonth.click();
    const cardMonth = page.getByTestId('cashflow-month-trigger');
    const cardNext = page.getByTestId('cashflow-month-next');
    const current = (await monthTrigger.innerText()).trim();
    // Không có tháng tương lai: cả nút ở đầu trang và trong thẻ đều khoá.
    await expect(cardNext).toBeDisabled();
    await expect(page.locator('.analytics-month-stepper .month-nav-btn').last()).toBeDisabled();
    await page.getByTestId('cashflow-month-prev').click();
    await expect(monthTrigger).not.toHaveText(current);
    await expect(cardMonth).toHaveText((await monthTrigger.innerText()).trim());
    await expect(cardNext).toBeEnabled();
    // Đổi tháng kết thúc ngay trong menu Khoảng xem.
    await closePopover(); await period.click();
    await page.getByTestId('cashflow-range-next').click();
    await expect(monthTrigger).toHaveText(current);
    await expect(page.getByTestId('cashflow-range-next')).toBeDisabled();
    await closePopover();
    // Chú thích màu chỉ hiện khi biểu đồ có từ hai màu trở lên.
    await selectSeries('expense');
    const legend = page.getByTestId('cashflow-legend');
    if (await legend.count()) await expect(legend).toContainText('Cao bất thường');
    await selectSeries('both');
    await expect(legend).toContainText('Thu nhập');
    await expect(legend).toContainText('Chi tiêu');
    await selectSeries('expense');
  });

  await check('four themes and six content widths fit the panel, menus and touch targets', async () => {
    fs.mkdirSync(evidenceDir, { recursive: true });
    const layouts = [];
    for (const theme of ['light', 'dark', 'cream', 'green']) {
      await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
      for (const width of [320, 390, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: width <= 390 ? 844 : 1000 });
        await enter();
        await expect(page.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
        await verifyFit(panel, `${theme}/${width} panel`);
        await verifyTextContrast(panel, '.cashflow-header h2, .cashflow-control > span, .cashflow-summary dt, .cashflow-summary dd, .cashflow-day-date, .cashflow-top-days li strong', `${theme}/${width} panel`);
        const chartBox = await chart.boundingBox();
        const topBox = await page.getByTestId('cashflow-top-days').boundingBox();
        layouts.push({ theme, width, chartBox, topBox });
        await panelScreenshot(`${width}-${theme}-cash-flow.png`);
        for (const trigger of [period, display, page.getByTestId('cashflow-date-trigger')]) {
          await trigger.click(); await expect(popover).toBeVisible();
          const layout = await verifyFit(popover, `${theme}/${width} menu`);
          await verifyTextContrast(popover, 'h4, label strong, label small, p', `${theme}/${width} menu`);
          assert.ok(layout.top >= -1 && layout.bottom <= layout.viewportHeight + 1,
            `${theme}/${width}: menu remains inside the viewport`);
          if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${width}-${theme}-${await popover.getAttribute('data-popover')}.png`), animations: 'disabled' });
          await page.keyboard.press('Escape'); await expect(popover).toHaveCount(0);
          await expect(trigger).toBeFocused();
          if (width <= 768) {
            const triggerBox = await trigger.boundingBox();
            assert.ok(triggerBox.height >= 44 && triggerBox.width >= 44, `${theme}/${width}: accessible touch target`);
          }
        }
      }
    }
    const narrow = layouts.find(item => item.theme === 'light' && item.width === 1024);
    const wide = layouts.find(item => item.theme === 'light' && item.width === 1440);
    assert.ok(narrow.topBox.y >= narrow.chartBox.y + narrow.chartBox.height - 1, 'Narrow content stacks ranking below chart');
    assert.ok(wide.topBox.x > wide.chartBox.x + wide.chartBox.width - 1, 'Wide content places ranking beside chart');
    fs.writeFileSync(path.join(evidenceDir, 'layout-results.json'), JSON.stringify(layouts, null, 2));
  });
  assert.deepEqual(errors, [], 'No unhandled browser errors');
  console.log(`PASS ${passed} cash-flow browser scenarios; screenshots: ${evidenceDir}`);
  await context.close();
})().catch(async error => {
  console.error(error); process.exitCode = 1;
  if (auditPage && !auditPage.isClosed()) {
    fs.mkdirSync(evidenceDir, { recursive: true });
    await auditPage.screenshot({ path: path.join(evidenceDir, 'failure.png'), animations: 'disabled' });
    fs.writeFileSync(path.join(evidenceDir, 'failure.txt'), await auditPage.locator('body').innerText());
    console.error('Failure evidence: ' + path.join(evidenceDir, 'failure.png'));
  }
}).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.disconnect();
  if (db) await db.stop();
});
