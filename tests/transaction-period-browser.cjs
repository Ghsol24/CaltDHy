'use strict';

// Focused integration coverage for historical edits, category layout and transfer wallet order.
// Run after building the frontend: node tests/transaction-period-browser.cjs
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
let server, db, browser;
let passed = 0;
const evidenceDir = process.env.TRANSACTION_QA_DIR || path.join(os.tmpdir(), 'caltdhy-transaction-period-evidence');
// Evidence screenshots are for reviewing a UI change by eye; the assertions never read them. Encoding
// dozens of PNGs on every run costs CPU, so they are written only on request (failure shots always are).
const saveEvidence = process.env.SAVE_QA_EVIDENCE === '1' || Boolean(process.env.TRANSACTION_QA_DIR);
async function check(name, work) {
  await work();
  passed += 1;
  console.log('PASS ' + name);
}

(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test', JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN: '1h', HOST: '127.0.0.1', REGISTRATION_MODE: 'open',
    AUTH_RATE_LIMIT_MAX: '1000', API_RATE_LIMIT_MAX: '100000'
  });
  for (const key of ['MONGODB_URI', 'CLIENT_URL', 'CORS_WHITELIST', 'GMAIL_USER', 'GMAIL_PASS', 'COOKIE_SECURE']) {
    delete process.env[key];
  }
  let app;
  server = http.createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  app = backend('./server');
  db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(db.getUri('caltdhy_transaction_period_test'));
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    await model.createIndexes();
  }
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const localChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } :
      process.platform === 'darwin' && fs.existsSync(localChrome) ? { executablePath: localChrome } : {})
  });
  const context = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block',
    timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-10-02T05:00:00Z'));
  const actorName = 'Period Audit User';
  const email = 'period-' + crypto.randomUUID() + '@example.test';
  await page.goto('/signup');
  await page.locator('#fullName').fill(actorName);
  await page.locator('#emailIn').fill(email);
  await page.locator('#pwIn').fill('Browser-test-1234');
  await page.locator('#signupForm button[type=submit]').click();
  await page.waitForURL('**/spending/home');
  await skipWelcome(page);
  await expect(page.locator('.user-chip-name')).toHaveText(actorName);

  const user = await backend('./models/User').findOne({ email });
  const Wallet = backend('./models/Wallet');
  const primary = await Wallet.findOneAndUpdate({ userId: user._id, isDefault: true },
    { name: 'Ví chính', initialBalance: 3000000 }, { returnDocument: 'after' });
  assert.ok(primary);
  // Deliberately create these in a different order from their signed balances.
  await Wallet.insertMany([
    { userId: user._id, name: 'Tiền mặt rỗng', type: 'cash', initialBalance: 0 },
    { userId: user._id, name: 'MoMo', type: 'e-wallet', initialBalance: 1000000 },
    { userId: user._id, name: 'Thẻ dư nợ', type: 'credit', initialBalance: -200000, creditLimit: 10000000 },
    { userId: user._id, name: 'Ngân hàng lớn', type: 'bank', initialBalance: 6000000 },
    { userId: user._id, name: 'Ví bằng số dư', type: 'cash', initialBalance: 1000000 }
  ]);
  const { csrfToken } = await (await context.request.get('/api/auth/csrf')).json();
  async function mutate(method, url, data) {
    const response = await context.request[method](url, {
      headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() }, data
    });
    assert.ok(response.ok(), `${method} ${url}: ${response.status()} ${await response.text()}`);
    return response.json();
  }
  // Past budgets are already closed to budget edits; seed those historical facts directly.
  await backend('./models/Budget').insertMany([
    { userId: user._id, category: 'Ăn uống', month: '2026-09', limit: 100000 },
    { userId: user._id, category: 'Ăn uống', month: '2026-10', limit: 500000 }
  ]);
  const past = (await mutate('post', '/api/spending', {
    type: 'expense', amount: 30000, category: 'Ăn uống', date: '2026-09-28',
    walletId: primary.id, desc: 'Giao dịch tháng 9'
  })).data;
  await mutate('post', '/api/spending', {
    type: 'expense', amount: 20000, category: 'Ăn uống', date: '2026-10-01',
    walletId: primary.id, desc: 'Chi tháng 10'
  });
  const toDelete = (await mutate('post', '/api/spending', {
    type: 'expense', amount: 5000, category: 'Cà phê', date: '2026-09-30',
    walletId: primary.id, desc: 'Xóa tháng 9'
  })).data;
  const pastId = past.id || past._id;
  const deleteId = toDelete.id || toDelete._id;
  const legacy = await backend('./models/Transaction').create({
    userId: user._id, walletId: null, type: 'expense', amount: 10000,
    category: 'Cà phê', date: '2026-09-29', desc: 'Giao dịch cũ không gắn ví'
  });
  const modal = page.getByRole('dialog', { name: 'Chỉnh sửa giao dịch', exact: true });
  const confirmation = page.locator('.confirm-dialog-card');
  // Desktop: một dòng ngân sách cho danh mục đang chọn (Ăn uống) thay cho số trên từng thẻ (đợt 10).
  const budgetLine = () => modal.locator('.txn-budget-line');
  const historyRow = description => page.locator('.transaction-ledger-row').filter({ hasText: description });
  async function openPast(description = 'Giao dịch tháng 9') {
    await page.goto('/spending/analytics/transactions');
    await historyRow(description).click();
    await expect(modal).toBeVisible();
  }
  async function ledger() {
    const response = await context.request.get('/api/spending');
    assert.equal(response.status(), 200);
    return (await response.json()).data;
  }

  await check('historical editing uses the September budget and previews the draft once', async () => {
    await openPast();
    await expect(modal.locator('.txn-period-notice')).toContainText('Tháng 9, 2026');
    await expect(modal.locator('.txn-budget-period').first()).toContainText('Tháng 9, 2026');
    await expect(budgetLine()).toContainText(/70\.000\s*₫/);
    await modal.locator('#txn-amount-input').fill('40000');
    await expect(budgetLine()).toContainText(/60\.000\s*₫/);
    await modal.locator('.txn-btn-submit').click();
    await expect(confirmation).toBeVisible();
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText('Tháng 9, 2026');
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText(/10\.000\s*₫/);
    assert.equal((await ledger()).find(tx => (tx.id || tx._id) === pastId).amount, 30000);
  });

  await check('cancelling and Escape preserve the historical edit form and draft', async () => {
    await confirmation.locator('.confirm-dialog-btn').first().click();
    await expect(confirmation).toHaveCount(0);
    await expect(modal).toBeVisible();
    await expect(modal.locator('#txn-amount-input')).toHaveValue('40.000');
    await modal.locator('.txn-btn-submit').click();
    await expect(confirmation).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
    await expect(modal).toBeVisible();
    await expect(modal.locator('#txn-amount-input')).toHaveValue('40.000');
    await modal.locator('.txn-btn-submit').click();
    await expect(confirmation).toBeVisible();
    await confirmation.locator('.confirm-dialog-btn').last().click();
    await expect(modal).toHaveCount(0);
    assert.equal((await ledger()).find(tx => (tx.id || tx._id) === pastId).amount, 40000);
  });

  await check('reopening shows an audit with the amount before/after and actor; note-only save needs no confirmation', async () => {
    await openPast();
    await expect(modal.locator('.txn-revisions-summary')).toContainText('Đã sửa 1 lần');
    await modal.locator('.txn-revisions-toggle').click();
    await expect(modal.locator('.txn-revision-entry')).toHaveCount(1);
    await expect(modal.locator('.txn-revision-entry')).toContainText(actorName);
    await expect(modal.locator('.txn-revision-entry')).toContainText(/30\.000\s*₫\s*→\s*40\.000\s*₫/);
    await modal.locator('#txn-desc-input').fill('Giao dịch tháng 9 — ghi chú đã sửa');
    await modal.locator('.txn-btn-submit').click();
    await expect(modal).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    const saved = (await ledger()).find(tx => (tx.id || tx._id) === pastId);
    assert.equal(saved.amount, 40000);
    assert.equal(saved.date, '2026-09-28');
    assert.equal(saved.desc, 'Giao dịch tháng 9 — ghi chú đã sửa');
  });

  await check('legacy walletless notes-only edit preserves the absent wallet and every wallet balance', async () => {
    const before = (await (await context.request.get('/api/wallets/balances')).json()).data;
    await openPast('Giao dịch cũ không gắn ví');
    await modal.locator('#txn-desc-input').fill('Giao dịch cũ không gắn ví — đã sửa ghi chú');
    await modal.locator('.txn-btn-submit').click();
    await expect(modal).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    const saved = (await ledger()).find(tx => (tx.id || tx._id) === legacy.id);
    assert.equal(saved.walletId, null);
    assert.equal(saved.amount, 10000);
    assert.equal(saved.date, '2026-09-29');
    assert.equal(saved.desc, 'Giao dịch cũ không gắn ví — đã sửa ghi chú');
    const after = (await (await context.request.get('/api/wallets/balances')).json()).data;
    assert.deepEqual(after, before);
  });

  const septemberBudget = url => url.pathname === '/api/spending/budget' && url.searchParams.get('month') === '2026-09';
  await check('a delayed September budget response cannot overwrite the October date preview', async () => {
    let held = false, release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(septemberBudget, async route => {
      const response = await route.fetch();
      held = true;
      await gate;
      await route.fulfill({ response });
    });
    try {
      await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
      await expect.poll(() => held).toBe(true);
      await modal.locator('#txn-date-input').fill('2026-10-01');
      await expect(budgetLine()).toContainText(/440\.000\s*₫/);
      const completed = page.waitForResponse(response => septemberBudget(new URL(response.url())));
      release();
      await completed;
      // Tháng hiện tại: không cần dòng tên kỳ riêng (chỉ kỳ quá khứ mới có).
      await expect(modal.locator('.txn-budget-period')).toHaveCount(0);
      await expect(budgetLine()).toContainText(/440\.000\s*₫/);
      await modal.locator('.txn-modal-close-btn').click();
    } finally {
      release();
      await page.unroute(septemberBudget);
    }
  });

  await check('failed historical budget fetch hides limits until an explicit retry succeeds', async () => {
    let fail = true;
    await page.route(septemberBudget, route => fail
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false,"message":"Budget fixture unavailable"}' })
      : route.continue());
    try {
      await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
      await expect(modal.locator('.txn-budget-error')).toBeVisible();
      await expect(budgetLine()).toHaveText('');
      fail = false;
      await modal.locator('.txn-budget-error button').click();
      await expect(budgetLine()).toContainText(/60\.000\s*₫/);
      await expect(modal.locator('.txn-budget-error')).toHaveCount(0);
      await modal.locator('.txn-modal-close-btn').click();
    } finally { await page.unroute(septemberBudget); }
  });

  await check('historical notice and audit fit desktop/mobile and all four themes', async () => {
    fs.mkdirSync(evidenceDir, { recursive: true });
    const noticeBackgrounds = new Set();
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
      for (const [device, viewport] of [
        ['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]
      ]) {
        await page.setViewportSize(viewport);
        await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
        await expect(page.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
        await expect(modal.locator('.txn-period-notice')).toBeVisible();
        // Phones show only the chosen category, with its "left after saving" line, instead of the grid.
        const mealBudget = device === 'mobile'
          ? modal.locator('.txn-category-summary')
            .filter({ has: page.locator('.txn-category-summary__name', { hasText: /^Ăn uống$/ }) })
            .locator('.txn-category-summary__line')
          : budgetLine();
        await expect(mealBudget).toContainText(/60\.000\s*₫/);
        const noticePalette = await modal.locator('.txn-period-notice').evaluate(element => {
          const color = css => css.match(/[\d.]+/g).map(Number);
          const blend = (foreground, background) => foreground.slice(0, 3)
            .map((channel, index) => channel * (foreground[3] ?? 1) + background[index] * (1 - (foreground[3] ?? 1)));
          const effectiveBackground = node => {
            const ancestors = [];
            for (let current = node; current; current = current.parentElement) ancestors.unshift(current);
            return ancestors.reduce((background, current) => blend(color(getComputedStyle(current).backgroundColor), background), [255, 255, 255]);
          };
          const luminance = rgb => rgb.map(value => value / 255)
            .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
            .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
          const contrast = node => {
            const background = effectiveBackground(node);
            const foreground = blend(color(getComputedStyle(node).color), background);
            const first = luminance(foreground), second = luminance(background);
            return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
          };
          return { background: getComputedStyle(element).backgroundColor,
            contrast: [...element.querySelectorAll('strong, span')].map(contrast) };
        });
        noticeBackgrounds.add(noticePalette.background);
        assert.ok(noticePalette.contrast.every(value => value >= 4.5),
          `${theme}/${device}: historical notice contrast ${noticePalette.contrast.join(', ')} must be ≥4.5:1`);
        const layout = await modal.evaluate(async element => {
          // On phones the dialog slides up from the bottom edge; measure where it settles.
          await Promise.all(element.getAnimations().map(animation => animation.finished));
          const box = element.getBoundingClientRect();
          const footer = element.querySelector('.txn-modal-footer').getBoundingClientRect();
          const body = element.querySelector('.txn-modal-body');
          return { left: box.left, right: box.right, width: innerWidth,
            footerTop: footer.top, footerBottom: footer.bottom, height: innerHeight,
            bodyOverflow: body.scrollWidth - body.clientWidth,
            documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        assert.ok(layout.left >= -1 && layout.right <= layout.width + 1, `${theme}/${device}: modal fits horizontally`);
        assert.ok(layout.footerTop >= 0 && layout.footerBottom <= layout.height + 1, `${theme}/${device}: save actions remain reachable`);
        assert.ok(layout.bodyOverflow <= 1 && layout.documentOverflow <= 1, `${theme}/${device}: no horizontal overflow`);
        if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${device}-${theme}-period.png`), animations: 'disabled' });
        await modal.locator('.txn-revisions-toggle').click();
        await expect(modal.locator('.txn-revision-entry')).toHaveCount(2);
        await expect(modal.locator('.txn-revision-entry').first()).toContainText(actorName);
        await modal.locator('.txn-revision-entry').last().scrollIntoViewIfNeeded();
        assert.equal(await modal.locator('.txn-revisions-content').evaluate(element => element.scrollWidth > element.clientWidth + 1), false,
          `${theme}/${device}: audit values must wrap inside the modal`);
        if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${device}-${theme}-audit.png`), animations: 'disabled' });
        await modal.locator('#txn-amount-input').fill('50000');
        await modal.locator('.txn-btn-submit').click();
        await expect(confirmation).toBeVisible();
        await expect(confirmation.locator('.confirm-dialog-message')).toContainText('Tháng 9, 2026');
        const confirmLayout = await confirmation.evaluate(element => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
            width: innerWidth, height: innerHeight, overflow: element.scrollWidth - element.clientWidth };
        });
        assert.ok(confirmLayout.left >= -1 && confirmLayout.right <= confirmLayout.width + 1
          && confirmLayout.top >= -1 && confirmLayout.bottom <= confirmLayout.height + 1
          && confirmLayout.overflow <= 1, `${theme}/${device}: historical confirmation must fit the viewport`);
        if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${device}-${theme}-confirm.png`), animations: 'disabled' });
        await confirmation.locator('.confirm-dialog-btn').first().click();
        await expect(confirmation).toHaveCount(0);
        await modal.locator('.txn-modal-close-btn').click();
      }
    }
    assert.ok(noticeBackgrounds.size >= 3, 'Historical notice must adapt to each theme');
  });

  await check('moving September expense to October previews October and confirms both affected months', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
    await modal.locator('#txn-date-input').fill('2026-10-01');
    // Tháng hiện tại: không cần dòng tên kỳ riêng (chỉ kỳ quá khứ mới có).
    await expect(modal.locator('.txn-budget-period')).toHaveCount(0);
    await expect(budgetLine()).toContainText(/440\.000\s*₫/);
    await modal.locator('.txn-btn-submit').click();
    await expect(confirmation).toBeVisible();
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText('Tháng 9, 2026');
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText('Tháng 10, 2026');
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText(/40\.000\s*₫/);
    await confirmation.locator('.confirm-dialog-btn').last().click();
    await expect(modal).toHaveCount(0);
    const saved = (await ledger()).find(tx => (tx.id || tx._id) === pastId);
    assert.equal(saved.date, '2026-10-01');
    assert.equal(saved.amount, 40000);
    const budgets = await (await context.request.get('/api/spending/budget?month=2026-10')).json();
    assert.equal(budgets.data['Ăn uống'], 500000, 'Draft editing must not mutate the selected dashboard budget');
  });

  await check('homepage deletion of a previous-month entry explains historical impact and records deletion', async () => {
    await page.goto('/spending/home');
    const row = page.locator('.txn-item').filter({ hasText: 'Xóa tháng 9' });
    // Hàng nằm dưới mép màn hình: cuộn tới giữa trước, để lần cuộn lúc bấm không làm chuột rời hàng
    // (nút Xóa chỉ hiện khi rê chuột vào hàng).
    await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await row.hover();
    await row.locator('.txn-item__action--delete').click();
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText('Tháng 9, 2026');
    await expect(confirmation.locator('.confirm-dialog-message')).toContainText(/5\.000\s*₫/);
    await confirmation.locator('.confirm-dialog-btn').last().click();
    await expect(row).toHaveCount(0);
    assert.ok(!(await ledger()).some(tx => (tx.id || tx._id) === deleteId));
    const revision = await backend('./models/TransactionRevision').findOne({ userId: user._id, transactionId: deleteId, action: 'delete' });
    assert.ok(revision);
    assert.equal(revision.actorName, actorName);
    assert.equal(revision.before.amount, 5000);
    assert.equal(revision.after, null);
  });

  await check('history edit dialog deletes an entry and undo restores the same ID with its history', async () => {
    const created = (await mutate('post', '/api/spending', {
      type: 'expense', amount: 12000, category: 'Ăn uống', date: '2026-10-02',
      walletId: primary.id, desc: 'Nhập nhầm'
    })).data;
    const targetId = created.id || created._id;
    // Screenshots wait for finite entrance animations (sheet slide, fade) to finish.
    const settle = () => page.evaluate(() => Promise.all(document.getAnimations()
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => null))));
    const focusedField = () => page.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName));
    await page.goto('/spending/analytics/transactions');
    const firstHistory = page.waitForResponse(response => response.url().includes(`/api/spending/${targetId}/history`));
    await historyRow('Nhập nhầm').click();
    await expect(modal).toBeVisible();
    await firstHistory;
    await expect(modal.locator('.txn-revisions-summary')).toHaveCount(0, { message: 'A never-edited entry shows no history line' });
    await page.waitForTimeout(120);
    assert.equal(await focusedField(), false, 'Editing opens to read: no text field is focused');
    const deleteButton = modal.getByRole('button', { name: 'Xóa giao dịch này', exact: true });
    await expect(deleteButton).toContainText('Xóa');
    await settle();
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'delete-button-desktop.png') });
    await deleteButton.click();
    const message = confirmation.locator('.confirm-dialog-message');
    await expect(message).toContainText('chi tiêu “Nhập nhầm”');
    await expect(message).toContainText('Ví chính');
    await expect(message).not.toContainText('tháng', { message: 'A current-month delete has no impact paragraph' });
    await settle();
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'delete-confirm-desktop.png') });
    await confirmation.locator('.confirm-dialog-btn').last().click();
    await expect(modal).toHaveCount(0);
    await expect(historyRow('Nhập nhầm')).toHaveCount(0);
    assert.ok(!(await ledger()).some(tx => (tx.id || tx._id) === targetId));

    await page.locator('.toast-item__action-btn', { hasText: 'Hoàn tác' }).click();
    await expect(page.locator('.toast-item__message', { hasText: 'Đã khôi phục giao dịch Nhập nhầm.' })).toBeVisible();
    await expect(historyRow('Nhập nhầm')).toHaveCount(1);
    assert.ok((await ledger()).some(tx => (tx.id || tx._id) === targetId), 'Undo keeps the original ID');
    const actions = (await backend('./models/TransactionRevision').find({ transactionId: targetId })
      .sort({ occurredAt: 1, _id: 1 })).map(entry => entry.action);
    assert.deepEqual(actions, ['delete', 'restore']);

    await historyRow('Nhập nhầm').click();
    await expect(modal.locator('.txn-revisions-summary')).toContainText('Đã sửa 2 lần');
    await expect(modal.locator('.txn-revisions-toggle')).toHaveText('Xem lịch sử');
    await modal.locator('.txn-revisions-toggle').click();
    await expect(modal.locator('.txn-revisions-toggle')).toHaveText('Ẩn lịch sử');
    await expect(modal.locator('.txn-revision-action.is-restore')).toContainText('Đã khôi phục giao dịch');
    await expect(modal.locator('.txn-revision-action.is-delete')).toContainText('Đã xóa giao dịch');
    await modal.locator('.txn-modal-close-btn').click();
    await expect(modal).toHaveCount(0);

    // Phones: icon-only square on the left, Cancel/Update keep the rest of the row.
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await historyRow('Nhập nhầm').click();
      await expect(modal).toBeVisible();
      const box = await deleteButton.boundingBox();
      assert.ok(box && Math.round(box.width) === 48 && box.height >= 44, JSON.stringify(box));
      await expect(deleteButton.locator('.txn-btn-delete__label')).toBeHidden();
      await page.waitForTimeout(120);
      assert.equal(await focusedField(), false, 'No phone keyboard opens when editing');
      await settle();
      if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'delete-button-mobile.png') });
      await modal.locator('.txn-modal-close-btn').click();
    } finally { await page.setViewportSize({ width: 1440, height: 1000 }); }
  });

  await check('the phone keyboard never opens by itself; desktop adding starts in the amount; no stuck buttons', async () => {
    await page.goto('/spending/home');
    await page.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
    const addDialog = page.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
    await expect(addDialog).toBeVisible();
    await expect(addDialog.locator('#txn-amount-input')).toBeFocused();
    await addDialog.locator('.txn-modal-close-btn').click();
    await expect(addDialog).toHaveCount(0);

    // Keyboard: tab from "View all" onto the first row, then into its buttons.
    const firstRow = page.locator('.txn-item[role="button"]').first();
    await page.locator('.home-txns-view-all-btn').focus();
    await page.keyboard.press('Tab');
    await expect(firstRow).toBeFocused();
    await expect(firstRow.locator('.txn-item__actions')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(firstRow.locator('.txn-item__action--delete')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirmation).toBeVisible();
    await expect(modal).toHaveCount(0, { message: 'Enter on the delete button must not also open the row' });
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);

    // Touch phone: a tap opens the sheet; afterwards the row shows no stuck buttons or tint.
    const phone = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
    try {
      const touch = await phone.newPage();
      await touch.goto('/spending/home');
      const row = touch.locator('.txn-item[role="button"]').first();
      await row.tap();
      const sheet = touch.getByRole('dialog', { name: 'Chỉnh sửa giao dịch', exact: true });
      await expect(sheet).toBeVisible();
      await touch.waitForTimeout(120);
      assert.equal(await touch.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)), false,
        'Tapping a row must not open the phone keyboard');
      await sheet.locator('.txn-modal-close-btn').tap();
      await expect(sheet).toHaveCount(0);
      // Visually hidden (1px, clipped) rather than display:none, so measure what is painted.
      const actionsBox = await row.locator('.txn-item__actions').boundingBox();
      assert.ok(!actionsBox || actionsBox.width <= 1, `Edit/delete stay hidden after a tap: ${JSON.stringify(actionsBox)}`);
      const tint = await row.evaluate(element => getComputedStyle(element).backgroundColor);
      const plain = await touch.locator('.txn-item[role="button"]').nth(1).evaluate(element => getComputedStyle(element).backgroundColor);
      assert.equal(tint, plain, 'The tapped row keeps no hover tint');
      if (saveEvidence) await touch.screenshot({ path: path.join(evidenceDir, 'home-rows-after-tap-mobile.png') });
      // Adding on a touch phone starts in the amount with the app's own number pad: the field has
      // inputmode="none", so the phone keyboard stays down.
      await touch.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().tap();
      const addSheet = touch.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
      await expect(addSheet).toBeVisible();
      await expect(addSheet.locator('.money-keypad')).toBeVisible();
      await expect(addSheet.locator('#txn-amount-input')).toBeFocused();
      await expect(addSheet.locator('#txn-amount-input')).toHaveAttribute('inputmode', 'none');
      if (saveEvidence) await touch.screenshot({ path: path.join(evidenceDir, 'add-sheet-keypad-mobile.png') });
      await addSheet.locator('.txn-modal-close-btn').tap();
      await expect(addSheet).toHaveCount(0);
    } finally { await phone.close(); }
  });

  await check('both transfer dropdowns sort current signed balances descending and exclude the source', async () => {
    await page.goto('/spending/plan/wallets');
    await page.getByRole('button', { name: 'Chuyển tiền', exact: true }).first().click();
    const transfer = page.getByRole('dialog', { name: 'Chuyển tiền giữa các ví', exact: true });
    await expect(transfer).toBeVisible();
    await expect(transfer.locator('#from-wallet-select')).toContainText('Ví chính');
    await transfer.locator('#from-wallet-select').click();
    const sourceOptions = transfer.locator('#from-wallet-select-listbox .custom-wallet-item-name');
    await expect(sourceOptions).toHaveText(['Ngân hàng lớn', 'Ví chính', 'MoMo', 'Ví bằng số dư', 'Tiền mặt rỗng', 'Thẻ dư nợ']);
    await page.keyboard.press('Escape');
    await transfer.locator('#to-wallet-select').click();
    await expect(transfer.locator('#to-wallet-select-listbox .custom-wallet-item-name'))
      .toHaveText(['Ngân hàng lớn', 'MoMo', 'Ví bằng số dư', 'Tiền mặt rỗng', 'Thẻ dư nợ']);
    await transfer.locator('#to-wallet-select-listbox .custom-wallet-item').filter({ hasText: 'Ngân hàng lớn' }).click();
    await transfer.locator('#from-wallet-select').click();
    await transfer.locator('#from-wallet-select-listbox .custom-wallet-item').filter({ hasText: 'Ngân hàng lớn' }).click();
    await transfer.locator('#to-wallet-select').click();
    await expect(transfer.locator('#to-wallet-select-listbox .custom-wallet-item-name'))
      .toHaveText(['Ví chính', 'MoMo', 'Ví bằng số dư', 'Tiền mặt rỗng', 'Thẻ dư nợ']);
    await page.keyboard.press('Escape');
    await transfer.locator('.txn-modal-close-btn').click();
  });

  // Real saved categories exercise the production modal, including budget amounts/statuses.
  // Keep this fixture after the historical audit checks so their revision counts remain stable.
  const layoutCategories = ['Ăn uống', 'Sức khỏe và chăm sóc cá nhân dài hạn',
    'Học tập và phát triển kỹ năng chuyên môn', 'Chi phí gia đình và hỗ trợ người thân',
    'Mua sắm thiết bị phục vụ công việc',
    ...Array.from({ length: 13 }, (_, index) =>
      `Danh mục ${String(index + 1).padStart(2, '0')} — chi tiêu chăm sóc gia đình dài hạn`)];
  assert.ok(layoutCategories.every(name => name.length <= 50), 'Category fixture respects the API name limit');
  await mutate('put', '/api/spending/categories', { categories: layoutCategories });
  await backend('./models/Budget').insertMany(layoutCategories.slice(1).map(category => ({
    userId: user._id, category, month: '2026-10', limit: 987654321
  })));

  async function openCategoryLayout(theme, viewport) {
    await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
    await page.setViewportSize(viewport);
    await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
    await expect(page.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
    if (viewport.width < 600) {
      // Phones replace the grid with one category row that opens a picker sheet.
      await expect(modal.locator('.txn-category-summary')).toBeVisible();
      await expect(modal.locator('.txn-category-card')).toHaveCount(0);
      return;
    }
    // Máy tính, "Phương án 3" (đợt 13): 4 chip nhanh + dòng "Danh mục" mở popover đầy đủ, thay lưới chip.
    await expect(modal.locator('.txn-quick-chip')).toHaveCount(4);
    await expect(modal.locator('.txn-category-card')).toHaveCount(0);
  }

  const categorySheet = () => page.getByRole('dialog', { name: 'Chọn danh mục', exact: true });
  const settle = locator => locator.evaluate(element =>
    Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
  async function openCategorySheet(count) {
    await modal.locator('.txn-category-summary').click();
    const sheet = categorySheet();
    if (count === undefined) await expect(sheet.locator('.txn-cat-option').first()).toBeVisible();
    else await expect(sheet.locator('.txn-cat-option')).toHaveCount(count);
    await settle(sheet);
    return sheet;
  }

  // Shared by the form row and the sheet rows: the whole name wraps inside its box and
  // every part of the row stays inside the row.
  function assertRowsContained(name, rows) {
    for (const row of rows) {
      assert.ok(row.name.height > 0 && row.textRects.length > 0, `${name}: ${row.text} has visible text`);
      for (const text of row.textRects) {
        assert.ok(text.left >= row.name.left - 1 && text.right <= row.name.right + 1
          && text.top >= row.name.top - 1 && text.bottom <= row.name.bottom + 1,
        `${name}: the full name wraps inside its box: ${row.text}`);
      }
      for (const child of row.children) {
        assert.ok(child.box.left >= row.box.left - 1 && child.box.right <= row.box.right + 1
          && child.box.top >= row.box.top - 1 && child.box.bottom <= row.box.bottom + 1,
        `${name}: ${child.selector} stays inside ${row.text}`);
      }
    }
  }

  const measureRows = (rowSelector, nameSelector, childSelector) => ({ rowSelector, nameSelector, childSelector });
  async function assertMobileCategoryLayout(name) {
    // A resized viewport re-renders the dialog; wait for the phone layout before measuring.
    await expect(modal.locator('.txn-category-summary')).toBeVisible();
    await settle(modal);
    const form = await modal.evaluate((element, rows) => {
      const bounds = node => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const body = element.querySelector('.txn-modal-body');
      const row = element.querySelector(rows.rowSelector);
      const label = row.querySelector(rows.nameSelector);
      const range = document.createRange();
      range.selectNodeContents(label);
      const nestedScrollers = [...element.querySelectorAll('*')].filter(node => {
        if (node === body || !node.clientHeight || node.scrollHeight <= node.clientHeight + 1) return false;
        const previous = node.scrollTop;
        node.scrollTop = 1;
        const scrolls = node.scrollTop > 0;
        node.scrollTop = previous;
        return scrolls;
      }).map(node => node.getAttribute('class'));
      return { nestedScrollers,
        rows: [{ box: bounds(row), name: bounds(label), text: label.textContent,
          textRects: [...range.getClientRects()].map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
          children: [...row.querySelectorAll(rows.childSelector)].map(child => ({ selector: child.getAttribute('class'), box: bounds(child) })) }],
        bodyOverflow: body.scrollWidth - body.clientWidth,
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        modal: bounds(element), footer: bounds(element.querySelector('.txn-modal-footer')),
        viewport: { width: innerWidth, height: innerHeight } };
    }, measureRows('.txn-category-summary', '.txn-category-summary__name',
      '.txn-category-summary__icon, .txn-category-summary__text, .txn-field-chevron, .txn-budget-track'));
    assert.deepEqual(form.nestedScrollers, [], `${name}: the body is the only vertical scroll region of the form`);
    assert.ok(form.bodyOverflow <= 1 && form.documentOverflow <= 1, `${name}: no horizontal page/body overflow`);
    assert.ok(form.modal.left >= -1 && form.modal.right <= form.viewport.width + 1, `${name}: modal fits the viewport width`);
    assert.ok(form.footer.top >= 0 && form.footer.bottom <= form.viewport.height + 1,
      `${name}: save actions stay visible on short screens`);
    assertRowsContained(`${name} (form)`, form.rows);

    const sheet = await openCategorySheet();
    const picker = await sheet.evaluate((element, rows) => {
      const bounds = node => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const body = element.querySelector('.txn-sheet__body');
      const before = body.scrollTop;
      body.scrollTop = 32;
      const bodyCanScroll = body.scrollTop > 0;
      body.scrollTop = before;
      const nestedScrollers = [...element.querySelectorAll('*')].filter(node => {
        if (node === body || !node.clientHeight || node.scrollHeight <= node.clientHeight + 1) return false;
        const previous = node.scrollTop;
        node.scrollTop = 1;
        const scrolls = node.scrollTop > 0;
        node.scrollTop = previous;
        return scrolls;
      }).map(node => node.getAttribute('class'));
      const options = [...element.querySelectorAll(rows.rowSelector)].map(option => {
        const label = option.querySelector(rows.nameSelector);
        const range = document.createRange();
        range.selectNodeContents(label);
        return { box: bounds(option), name: bounds(label), text: label.textContent,
          textRects: [...range.getClientRects()].map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
          children: [...option.querySelectorAll(rows.childSelector)].map(child => ({ selector: child.getAttribute('class'), box: bounds(child) })) };
      });
      return { sheet: bounds(element), bodyCanScroll, nestedScrollers, options,
        bodyOverflow: body.scrollWidth - body.clientWidth, viewport: { width: innerWidth, height: innerHeight } };
    }, measureRows('.txn-cat-option', '.txn-cat-option__name',
      '.txn-cat-option__icon, .txn-cat-option__text, .txn-cat-option__check, .txn-budget-track'));
    assert.ok(picker.sheet.left >= -1 && picker.sheet.right <= picker.viewport.width + 1
      && picker.sheet.top >= -1 && picker.sheet.bottom <= picker.viewport.height + 1, `${name}: the category sheet fits the viewport`);
    if (picker.options.length >= layoutCategories.length) {
      assert.ok(picker.bodyCanScroll, `${name}: many categories remain reachable through the sheet body`);
    }
    assert.deepEqual(picker.nestedScrollers, [], `${name}: the sheet body is the only scroll region of the sheet`);
    assert.ok(picker.bodyOverflow <= 1, `${name}: no horizontal overflow in the category sheet`);
    assertRowsContained(`${name} (sheet)`, picker.options);
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${name.replace(/[^a-z0-9]+/gi, '-')}-picker.png`), animations: 'disabled' });
    await sheet.locator('.txn-sheet__close').click();
    await expect(sheet).toHaveCount(0);
    return { form, picker };
  }

  async function assertCategoryLayout(name, columns) {
    if (columns === 1) return assertMobileCategoryLayout(name);
    await expect(modal.locator('.txn-list-group')).toBeVisible();
    const layout = await modal.evaluate(element => {
      const bounds = node => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const body = element.querySelector('.txn-modal-body');
      const chips = [...element.querySelectorAll('.txn-quick-chip')].map(chip => ({
        box: bounds(chip), text: chip.textContent, title: chip.getAttribute('title'), checked: chip.getAttribute('aria-checked'),
        children: [...chip.querySelectorAll('.txn-quick-chip__icon, .txn-quick-chip__name')]
          .map(child => ({ selector: child.className, box: bounds(child) })) }));
      // Dòng Ngày nằm trong .txn-row-group (lịch xổ ngay dưới dòng, đợt 14a).
      const rows = [...element.querySelectorAll('.txn-list-group > .txn-row, .txn-list-group > .txn-row-group > .txn-row')].map(row => ({
        box: bounds(row), text: row.textContent.trim(),
        children: [...row.querySelectorAll('.txn-row__icon, .txn-row__label, .txn-row__value, .txn-row__input, .custom-wallet-row__value')]
          .filter(child => child.getClientRects().length).map(child => ({ selector: child.className, box: bounds(child) })) }));
      const nestedScrollers = [...element.querySelectorAll('*')].filter(node => {
        if (node === body || !node.clientHeight || node.scrollHeight <= node.clientHeight + 1) return false;
        const previous = node.scrollTop;
        node.scrollTop = 1;
        const scrolls = node.scrollTop > 0;
        node.scrollTop = previous;
        return scrolls;
      }).map(node => node.className);
      return { chips, rows, body: bounds(body), nestedScrollers,
        bodyOverflow: body.scrollWidth - body.clientWidth,
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        modal: bounds(element), footer: bounds(element.querySelector('.txn-modal-footer')),
        viewport: { width: innerWidth, height: innerHeight } };
    });
    assert.equal(layout.rows.length, 4, `${name}: four list rows (category, wallet, date, note)`);
    assert.equal(layout.chips.filter(chip => chip.checked === 'true').length, 1, `${name}: one chip is the chosen category`);
    assert.deepEqual(layout.nestedScrollers, [], `${name}: the body is the only vertical scroll region`);
    assert.ok(layout.bodyOverflow <= 1 && layout.documentOverflow <= 1, `${name}: no horizontal page/body overflow`);
    assert.ok(layout.modal.left >= -1 && layout.modal.right <= layout.viewport.width + 1, `${name}: modal fits the viewport width`);
    assert.ok(layout.footer.top >= 0 && layout.footer.bottom <= layout.viewport.height + 1,
      `${name}: save actions stay visible on short screens`);
    for (const item of [...layout.chips, ...layout.rows]) {
      assert.ok(item.box.left >= layout.body.left - 1 && item.box.right <= layout.body.right + 1, `${name}: ${item.text} stays inside the body`);
      for (const child of item.children) {
        assert.ok(child.box.left >= item.box.left - 1 && child.box.right <= item.box.right + 1
          && child.box.top >= item.box.top - 1 && child.box.bottom <= item.box.bottom + 1,
        `${name}: ${child.selector} stays inside ${item.text}`);
      }
    }
    for (const chip of layout.chips) assert.ok(chip.title, `${name}: ${chip.text} keeps its full name in a tooltip`);
    // The full list opens in a popover fixed to the screen: every category, nothing clipped.
    await modal.locator('#txn-category-row').click();
    const popover = modal.locator('.txn-row-popover');
    await expect(popover.locator('.txn-cat-option')).toHaveCount(layoutCategories.length);
    const box = await popover.boundingBox();
    assert.ok(box.x >= 15 && box.y >= 15 && box.x + box.width <= layout.viewport.width - 15
      && box.y + box.height <= layout.viewport.height - 15, `${name}: the category popover fits the screen`);
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect(modal).toBeVisible();
    return layout;
  }

  await check('many long category names fit desktop/mobile across all four themes with one modal scroll region', async () => {
    fs.mkdirSync(evidenceDir, { recursive: true });
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      for (const [device, viewport, columns] of [
        ['compact-desktop', { width: 1024, height: 640 }, 5],
        ['mobile-boundary', { width: 599, height: 600 }, 1]
      ]) {
        await openCategoryLayout(theme, viewport);
        await assertCategoryLayout(`${theme}/${device}`, columns);
        if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, `${device}-${theme}-categories.png`), animations: 'disabled' });
        await modal.locator('.txn-modal-close-btn').click();
      }
    }
  });

  await check('desktop: the category popover lists every category, a pick joins the quick chips and arrows move the choice', async () => {
    await openCategoryLayout('light', { width: 1280, height: 900 });
    const chosen = () => modal.locator('.txn-quick-chip[aria-checked="true"]');
    await expect(chosen()).toHaveCount(1);
    await modal.locator('#txn-category-row').click();
    const popover = modal.locator('.txn-row-popover');
    await expect(popover.locator('.txn-cat-option')).toHaveCount(layoutCategories.length);
    await expect(popover.locator('input[type="search"]')).toBeFocused();
    const lastName = layoutCategories.at(-1);
    await popover.locator('.txn-cat-option').last().click();
    await expect(popover).toHaveCount(0);
    await expect(modal.locator('#txn-category-row')).toBeFocused();
    await expect(modal.locator('#txn-category-row .txn-row__value')).toHaveText(lastName);
    // Danh mục vừa chọn không nằm trong 4 chip hay dùng nên thay vào chip cuối, vẫn là radio đang chọn.
    await expect(chosen()).toHaveAttribute('title', lastName);
    await expect(modal.locator('.txn-quick-chip')).toHaveCount(4);
    // Nhóm radio: một điểm dừng Tab, mũi tên đổi lựa chọn và chuyển focus theo.
    assert.equal(await modal.locator('.txn-quick-chip[role="radio"][tabindex="0"]').count(), 1);
    await chosen().focus();
    await page.keyboard.press('ArrowLeft');
    await expect(chosen()).not.toHaveAttribute('title', lastName);
    await expect(chosen()).toBeFocused();
    await modal.locator('.txn-modal-close-btn').click();
  });

  await check('category layout survives the 599/600 breakpoint and simulated larger text on short screens', async () => {
    await openCategoryLayout('light', { width: 600, height: 600 });
    await assertCategoryLayout('light/600px desktop boundary', 5);
    await modal.locator('.txn-modal-close-btn').click();
    await openCategoryLayout('cream', { width: 390, height: 568 });
    await assertCategoryLayout('cream/390px short mobile', 1);
    // Capture the natural opening position before scrolling to the final category.
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'mobile-cream-categories-opening.png'), animations: 'disabled' });
    // CSS font pressure is deliberate fixture emulation, not a claim that Chrome's
    // minimum-font-size preference or an old Windows installation was exercised.
    const largeText = await page.addStyleTag({ content:
      '.txn-card-name, .txn-card-amount, .txn-card-subtitle, .txn-category-summary__name, .txn-category-summary__line,'
      + ' .txn-cat-option__name, .txn-cat-option__meta, .txn-quick-chip__name, .txn-row__value, .txn-row__label { font-size: 20px !important; }' });
    try {
      await assertCategoryLayout('cream/390px simulated 20px text', 1);
      if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'mobile-cream-categories-large-text.png'), animations: 'disabled' });
      await page.setViewportSize({ width: 800, height: 480 });
      await assertCategoryLayout('cream/800px short desktop simulated 20px text', 5);
    } finally { await largeText.evaluate(element => element.remove()); }
    await page.setViewportSize({ width: 320, height: 480 });
    await assertCategoryLayout('cream/320px narrow mobile', 1);
    await page.setViewportSize({ width: 390, height: 844 });
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'mobile-cream-categories.png'), animations: 'disabled' });
    await modal.locator('.txn-modal-close-btn').click();
  });

  await check('the final category is selectable by scrolling the picker sheet and its saved value persists', async () => {
    await openCategoryLayout('cream', { width: 390, height: 568 });
    const lastName = layoutCategories.at(-1);
    const sheet = await openCategorySheet(layoutCategories.length);
    const lastOption = sheet.locator('.txn-cat-option').last();
    await expect(lastOption.locator('.txn-cat-option__name')).toHaveText(lastName);
    await lastOption.scrollIntoViewIfNeeded();
    assert.ok(await sheet.locator('.txn-sheet__body').evaluate(element => element.scrollTop > 0),
      'Reaching the final category scrolls the sheet body');
    await lastOption.click();
    // Picking a category applies it and closes the sheet; there is no separate confirm step.
    await expect(sheet).toHaveCount(0);
    await expect(modal.locator('.txn-category-summary__name')).toHaveText(lastName);
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'mobile-cream-last-category-selected.png'), animations: 'disabled' });
    await modal.locator('.txn-btn-submit').click();
    await expect(modal).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    const saved = (await ledger()).find(tx => (tx.id || tx._id) === pastId);
    assert.equal(saved.category, lastName);
    assert.equal(saved.amount, 40000);
    assert.equal(saved.date, '2026-10-01');
    assert.equal(saved.walletId, primary.id);
    await openPast('Giao dịch tháng 9 — ghi chú đã sửa');
    await expect(modal.locator('.txn-category-summary__name')).toHaveText(lastName);
    await modal.locator('.txn-modal-close-btn').click();
  });

  await check('unset budgets and the wallet menu remain usable after scrolling a long category list', async () => {
    const octoberBudget = url => url.pathname === '/api/spending/budget' && url.searchParams.get('month') === '2026-10';
    await page.route(octoberBudget, route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: {} })
    }));
    try {
      await openCategoryLayout('light', { width: 320, height: 480 });
      await expect(modal.locator('.txn-category-summary__line')).toHaveText('Chưa đặt hạn mức');
      const unsetSheet = await openCategorySheet(layoutCategories.length);
      await expect(unsetSheet.locator('.txn-cat-option__meta'))
        .toHaveText(Array(layoutCategories.length).fill('Chưa đặt hạn mức'));
      await unsetSheet.locator('.txn-sheet__close').click();
      await assertCategoryLayout('light/320px unset budgets', 1);
      const wallet = modal.locator('.custom-wallet-trigger');
      await wallet.click();
      const lastOption = modal.locator('.custom-wallet-item').last();
      const lastWalletName = await lastOption.locator('.custom-wallet-item-name').innerText();
      // This step is keyboard-only: park the pointer so options scrolling under it can't steal the highlight.
      await page.mouse.move(0, 0);
      await page.keyboard.press('End');
      await expect(lastOption).toHaveClass(/is-highlighted/);
      // Highlighting renders before the effect scrolls the option and the menu's
      // opening animation settles. Wait for actual visibility, not just the class.
      await expect.poll(() => lastOption.evaluate(element => {
        const box = element.getBoundingClientRect();
        const footer = element.closest('.txn-modal-card').querySelector('.txn-modal-footer').getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return box.top >= 0 && box.bottom <= footer.top + 1 && !!hit && element.contains(hit);
      }), { message: 'The final wallet option is visible above the fixed footer', timeout: 2000 }).toBe(true);
      await page.keyboard.press('Enter');
      await expect(modal.locator('.custom-wallet-menu')).toHaveCount(0);
      await expect(wallet).toContainText(lastWalletName);
      await modal.locator('.txn-modal-close-btn').click();
    } finally { await page.unroute(octoberBudget); }
  });

  await check('budget failure and income cards keep their labels readable on mobile', async () => {
    await openCategoryLayout('light', { width: 390, height: 568 });
    await page.route(septemberBudget, route => route.fulfill({
      status: 503, contentType: 'application/json', body: '{"success":false,"message":"Budget fixture unavailable"}'
    }));
    try {
      // Phones pick dates in a bottom sheet instead of typing them.
      await modal.locator('#txn-date-input').click();
      const dateSheet = page.getByRole('dialog', { name: 'Chọn ngày giao dịch', exact: true });
      await dateSheet.getByRole('button', { name: 'Tháng trước' }).click();
      await dateSheet.locator('[data-iso="2026-09-28"]').click();
      await expect(dateSheet).toHaveCount(0);
      await expect(modal.locator('#txn-date-input')).toContainText('28/09/2026');
      await expect(modal.locator('.txn-budget-error')).toBeVisible();
      await expect(modal.locator('.txn-category-summary__line')).toHaveText('Chưa tải được hạn mức');
      await assertCategoryLayout('mobile/failed budget labels', 1);
      await modal.locator('.txn-type-btn--income').click();
      await expect(modal.locator('.txn-category-summary__line')).toHaveText('Danh mục thu nhập');
      await expect(modal.locator('.txn-budget-line')).toHaveCount(0);
      await assertCategoryLayout('mobile/income labels', 1);
      await modal.locator('.txn-modal-close-btn').click();
    } finally { await page.unroute(septemberBudget); }
  });

  // Ghi bù: "Thêm tiếp" giữ form mở, giữ ngày/ví/danh mục, xóa số tiền + ghi chú; luôn tắt khi mở lại.
  const addDialog = page.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
  const runStatus = addDialog.locator('.txn-run-status');
  const summaryToast = text => page.locator('.toast-item__message', { hasText: text });
  async function openAdd() {
    await page.goto('/spending/home');
    await page.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
    await expect(addDialog).toBeVisible();
  }
  async function saveEntry(amount, note) {
    await addDialog.locator('#txn-amount-input').fill(amount);
    await addDialog.locator('#txn-desc-input').fill(note);
    await addDialog.locator('.txn-btn-submit').click();
  }

  await check('desktop "Thêm tiếp" keeps the form open with date, wallet and category; undo refills the form', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openAdd();
    const keep = addDialog.getByRole('button', { name: 'Thêm tiếp', exact: true });
    await expect(keep).toHaveAttribute('aria-pressed', 'false');
    await keep.click();
    await expect(keep).toHaveAttribute('aria-pressed', 'true');
    await addDialog.locator('.txn-day-chip', { hasText: 'Hôm qua' }).click();
    await saveEntry('12000', 'Ghi bù 1');
    await expect(runStatus).toContainText('Đã lưu 1 khoản');
    await expect(addDialog).toBeVisible();
    await expect(addDialog.locator('#txn-amount-input')).toHaveValue('');
    await expect(addDialog.locator('#txn-amount-input')).toBeFocused();
    await expect(addDialog.locator('#txn-desc-input')).toHaveValue('');
    await expect(addDialog.locator('.txn-day-chip', { hasText: 'Hôm qua' })).toHaveAttribute('aria-pressed', 'true');
    await expect(keep).toHaveAttribute('aria-pressed', 'true');
    await saveEntry('8000', 'Ghi bù 2');
    await expect(runStatus).toContainText('Đã lưu 2 khoản');
    await expect(runStatus).toContainText(/8\.000\s*₫/);
    let saved = await ledger();
    const one = saved.find(tx => tx.desc === 'Ghi bù 1'), two = saved.find(tx => tx.desc === 'Ghi bù 2');
    assert.ok(one && two, 'Both entries are saved');
    assert.equal(one.date, '2026-10-01');
    assert.equal(two.date, '2026-10-01', 'The date stays for the next entry');
    assert.equal(two.walletId, one.walletId, 'The wallet stays for the next entry');
    assert.equal(two.category, one.category, 'The category stays for the next entry');
    assert.equal(one.walletId, primary.id);

    await runStatus.locator('.txn-run-status__undo').click();
    await expect(runStatus).toContainText('Đã hoàn tác khoản vừa lưu');
    await expect(runStatus).toContainText('Đã lưu 1 khoản');
    await expect(runStatus.locator('.txn-run-status__undo')).toHaveCount(0);
    await expect(addDialog.locator('#txn-amount-input')).toHaveValue('8.000');
    await expect(addDialog.locator('#txn-desc-input')).toHaveValue('Ghi bù 2');
    saved = await ledger();
    assert.ok(!saved.some(tx => tx.desc === 'Ghi bù 2'), 'Undo deletes the last entry');
    assert.ok(saved.some(tx => tx.desc === 'Ghi bù 1'), 'Undo keeps the earlier entry');

    await addDialog.locator('.txn-modal-close-btn').click();
    await expect(addDialog).toHaveCount(0);
    await expect(summaryToast('Đã thêm 1 giao dịch.')).toBeVisible();

    await page.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
    await expect(addDialog).toBeVisible();
    await expect(keep).toHaveAttribute('aria-pressed', 'false');
    await expect(runStatus).toHaveCount(0);
    await expect(addDialog.locator('.txn-day-chip', { hasText: 'Hôm nay' })).toHaveAttribute('aria-pressed', 'true');
    await addDialog.locator('.txn-modal-close-btn').click();
    await expect(addDialog).toHaveCount(0);
  });

  await check('"Thêm tiếp" asks once per past month while the form stays open', async () => {
    await openAdd();
    await addDialog.getByRole('button', { name: 'Thêm tiếp', exact: true }).click();
    await addDialog.locator('#txn-date-input').fill('2026-09-15');
    await saveEntry('3000', 'Ghi bù tháng 9 — 1');
    await expect(confirmation).toBeVisible();
    await confirmation.locator('.confirm-dialog-btn').last().click();
    await expect(confirmation).toHaveCount(0);
    await expect(runStatus).toContainText('Đã lưu 1 khoản');
    await saveEntry('4000', 'Ghi bù tháng 9 — 2');
    await expect(runStatus).toContainText('Đã lưu 2 khoản');
    await expect(confirmation).toHaveCount(0, { message: 'The same past month is confirmed only once' });
    const saved = (await ledger()).filter(tx => tx.desc.startsWith('Ghi bù tháng 9'));
    assert.deepEqual(saved.map(tx => tx.date).sort(), ['2026-09-15', '2026-09-15']);
    await page.keyboard.press('Escape');
    await expect(addDialog).toHaveCount(0);
    await expect(summaryToast('Đã thêm 2 giao dịch.')).toBeVisible();
  });

  await check('phone "Thêm tiếp" is a switch row at the end of the form; the number pad stays open for the next entry', async () => {
    const phone = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await context.storageState() });
    try {
      const touch = await phone.newPage();
      touch.on('pageerror', error => errors.push(error.message));
      await touch.goto('/spending/home');
      await touch.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().tap();
      const sheet = touch.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
      await expect(sheet).toBeVisible();
      // Thêm mới: bàn phím số mở sẵn; footer [Hủy][Lưu] nhường chỗ cho phím Lưu trong bàn phím.
      const keypad = sheet.locator('.money-keypad');
      const amountInput = sheet.locator('#txn-amount-input');
      await expect(keypad).toBeVisible();
      await expect(sheet.locator('.txn-btn-submit')).toBeHidden();
      const row = sheet.locator('.txn-keep-adding-row');
      const toggle = row.getByRole('switch', { name: 'Thêm tiếp sau khi lưu' });
      await expect(toggle).not.toBeChecked();
      await expect(sheet.locator('.txn-keep-adding')).toHaveCount(0, { message: 'Phones have no footer checkbox' });
      await row.scrollIntoViewIfNeeded();
      await row.tap();
      await expect(toggle).toBeChecked();
      for (const key of ['5', '000']) await keypad.locator(`[data-key="${key}"]`).tap();
      await expect(amountInput).toHaveValue('5.000');
      // Ô Ghi chú cần bàn phím của máy: bàn phím số thu lại và footer hiện lại.
      await sheet.locator('#txn-desc-input').fill('Ghi bù điện thoại');
      await expect(keypad).toHaveCount(0);
      await expect(sheet.locator('.txn-btn-cancel')).toBeVisible();
      await expect(sheet.locator('.txn-btn-submit')).toBeVisible();
      await amountInput.tap();
      await expect(keypad).toBeVisible();
      await keypad.locator('[data-key="action"]').tap();
      await expect(sheet.locator('.txn-run-status')).toContainText('Đã lưu 1 khoản');
      await expect(sheet).toBeVisible();
      await expect(amountInput).toHaveValue('');
      // Khoản kế tiếp gõ ngay: ô số tiền vẫn focus và bàn phím số vẫn mở, bàn phím của máy không bật.
      await expect(amountInput).toBeFocused();
      await expect(keypad).toBeVisible();
      assert.equal(await touch.evaluate(() => document.activeElement?.inputMode), 'none',
        'Saving with "Thêm tiếp" on a phone must not open the phone keyboard');
      if (saveEvidence) await touch.screenshot({ path: path.join(evidenceDir, 'keep-adding-mobile.png') });
      await sheet.locator('.txn-modal-close-btn').tap();
      await expect(sheet).toHaveCount(0);
      await expect(touch.locator('.toast-item__message', { hasText: 'Đã thêm 1 giao dịch.' })).toBeVisible();
    } finally { await phone.close(); }
  });
  assert.deepEqual(errors, []);
  console.log(`PASS ${passed} transaction period/browser scenarios; screenshots: ${evidenceDir}`);
  await context.close();
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.disconnect();
  if (db) await db.stop();
});
