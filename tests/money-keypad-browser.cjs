'use strict';

// Bàn phím số riêng trên điện thoại: Thêm giao dịch (mở sẵn, phép tính, gợi ý theo danh mục, Lưu),
// thu/mở lại bàn phím, máy thấp, công tắc Cài đặt, Chuyển tiền / Ngân sách, và máy tính không đổi.
// Run after building the frontend: node tests/money-keypad-browser.cjs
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
const evidenceDir = process.env.KEYPAD_QA_DIR || path.join(os.tmpdir(), 'caltdhy-money-keypad-evidence');
const saveEvidence = process.env.SAVE_QA_EVIDENCE === '1' || Boolean(process.env.KEYPAD_QA_DIR);
async function check(name, work) {
  await work();
  passed += 1;
  console.log('PASS ' + name);
}

// Ngày theo giờ Việt Nam, lùi `days` ngày: luôn trong quá khứ và trong cửa sổ 90 ngày của gợi ý.
function daysAgo(days) {
  const now = new Date(Date.now() + 7 * 3600 * 1000 - days * 86400 * 1000);
  return now.toISOString().slice(0, 10);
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
  if (saveEvidence) fs.mkdirSync(evidenceDir, { recursive: true });
  let app;
  server = http.createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  app = backend('./server');
  db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(db.getUri('caltdhy_money_keypad_test'));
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
  const phoneOptions = { baseURL, locale: 'vi-VN', serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const phone = await browser.newContext(phoneOptions);
  const page = await phone.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const email = 'keypad-' + crypto.randomUUID() + '@example.test';
  await page.goto('/signup');
  await page.locator('#fullName').fill('Keypad User');
  await page.locator('#emailIn').fill(email);
  await page.locator('#pwIn').fill('Browser-test-1234');
  await page.locator('#signupForm button[type=submit]').tap();
  await page.waitForURL('**/spending/home');
  await skipWelcome(page);

  const user = await backend('./models/User').findOne({ email });
  const Wallet = backend('./models/Wallet');
  const primary = await Wallet.findOneAndUpdate({ userId: user._id, isDefault: true },
    { name: 'Ví chính', initialBalance: 5000000 }, { returnDocument: 'after' });
  await Wallet.create({ userId: user._id, name: 'MoMo', type: 'e-wallet', initialBalance: 1000000 });
  const { csrfToken } = await (await phone.request.get('/api/auth/csrf')).json();
  async function mutate(method, url, data) {
    const response = await phone.request[method](url, {
      headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() }, data
    });
    assert.ok(response.ok(), `${method} ${url}: ${response.status()} ${await response.text()}`);
    return response.json();
  }
  // Ăn uống: 30.000 ×3, 35.000 ×2, 40.000 ×2, 120.000 ×1 → gợi ý 30.000 · 35.000 · 40.000.
  // Ăn uống là khoản gần nhất nên điện thoại chọn sẵn danh mục này.
  const seeds = [[30000, 9], [30000, 7], [30000, 3], [35000, 8], [35000, 4], [40000, 6], [40000, 5], [120000, 2], [25000, 10]];
  for (const [amount, days] of seeds) {
    await mutate('post', '/api/spending', { type: 'expense', amount, category: amount === 25000 ? 'Coffee' : 'Food & Dining',
      date: daysAgo(days), walletId: primary.id, desc: 'seed' });
  }
  await mutate('post', '/api/spending', { type: 'expense', amount: 50000, category: 'Food & Dining',
    date: daysAgo(1), walletId: primary.id, desc: 'latest' });
  await backend('./models/Budget').create({ userId: user._id, category: 'Food & Dining', month: daysAgo(0).slice(0, 7), limit: 1500000 });
  async function ledger() {
    const response = await phone.request.get('/api/spending');
    assert.equal(response.status(), 200);
    return (await response.json()).data;
  }

  const sheet = page.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
  const keypad = sheet.locator('.money-keypad');
  const amountInput = sheet.locator('#txn-amount-input');
  const key = (name) => keypad.locator(`[data-key="${name}"]`);
  const press = async (...names) => { for (const name of names) await key(name).tap(); };
  async function openAdd(target = page) {
    await target.goto('/spending/home');
    await target.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().tap();
    await expect(target.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true })).toBeVisible();
  }

  await check('adding on a phone opens the number pad in place of the phone keyboard', async () => {
    await openAdd();
    await expect(keypad).toBeVisible();
    await expect(amountInput).toBeFocused();
    await expect(amountInput).toHaveAttribute('inputmode', 'none');
    await expect(sheet.locator('.txn-btn-submit')).toBeHidden();
    await expect(key('action')).toHaveText('Lưu');
    // Lưới 4 cột, phím đủ lớn cho ngón cái, không tràn ngang.
    const sizes = await keypad.locator('.money-keypad__key').evaluateAll(keys => keys.map(el => el.getBoundingClientRect().height));
    assert.equal(sizes.length, 16);
    assert.ok(Math.min(...sizes) >= 44, `keys are at least 44px tall: ${sizes}`);
    // Đo sau khi hiệu ứng trượt lên của sheet và bàn phím đã xong.
    await page.waitForTimeout(400);
    const box = await keypad.boundingBox();
    assert.ok(box.y + box.height <= 844 + 1, `the pad sits inside the screen: ${JSON.stringify(box)}`);
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth), true, 'no horizontal scroll');
  });

  await check('the strip suggests the amounts this category is used with most, shown in ascending order', async () => {
    const chips = keypad.locator('.money-keypad__chip');
    await expect(chips).toHaveText(['30.000', '35.000', '40.000']);
    await expect(keypad.locator('.money-keypad__chips')).toHaveAttribute('aria-label', 'Số tiền hay dùng cho Ăn uống');
    await press('3', '5', '000');
    await expect(amountInput).toHaveValue('35.000');
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await chips.nth(2).tap();
    await expect(amountInput).toHaveValue('40.000');
  });

  await check('+ and − work on the pad: the field shows the sum, the strip the result, and "=" settles it', async () => {
    await press('+', '2', '0', '000');
    await expect(amountInput).toHaveValue('40.000 + 20.000');
    await expect(keypad.locator('.money-keypad__result')).toHaveText('= 60.000 ₫');
    await expect(key('action')).toHaveText('=');
    if (saveEvidence) await page.screenshot({ path: path.join(evidenceDir, 'keypad-expression.png') });
    await press('action');
    await expect(amountInput).toHaveValue('60.000');
    await expect(key('action')).toHaveText('Lưu');
    await press('-', '9', '9', '000');
    await expect(keypad.locator('.money-keypad__result')).toHaveText('Kết quả phải lớn hơn 0');
    await expect(key('action')).toHaveAttribute('aria-disabled', 'true');
    for (let index = 0; index < 6; index += 1) await press('back');
    await expect(amountInput).toHaveValue('60.000');
  });

  await check('the note field brings the phone keyboard back; tapping the amount reopens the pad; ⌄ hides it', async () => {
    await sheet.locator('#txn-desc-input').fill('Ăn trưa');
    await expect(keypad).toHaveCount(0);
    await expect(sheet.locator('.txn-btn-submit')).toBeVisible();
    await expect(sheet.locator('.txn-btn-submit')).toContainText('60.000');
    await amountInput.tap();
    await expect(keypad).toBeVisible();
    await press('hide');
    await expect(keypad).toHaveCount(0);
    await expect(sheet.locator('.txn-btn-submit')).toBeVisible();
    await amountInput.tap();
    await expect(keypad).toBeVisible();
  });

  await check('the Lưu key on the pad saves the transaction', async () => {
    await press('action');
    await expect(sheet).toHaveCount(0);
    const saved = (await ledger()).find(txn => txn.desc === 'Ăn trưa');
    assert.ok(saved, 'saved from the pad');
    assert.equal(saved.amount, 60000);
    assert.equal(saved.category, 'Food & Dining');
  });

  await check('editing keeps the pad closed until the amount is tapped', async () => {
    await page.goto('/spending/home');
    await page.locator('.txn-item[role="button"]').first().tap();
    const edit = page.getByRole('dialog', { name: 'Chỉnh sửa giao dịch', exact: true });
    await expect(edit).toBeVisible();
    await page.waitForTimeout(150);
    await expect(edit.locator('.money-keypad')).toHaveCount(0);
    await edit.locator('#txn-amount-input').tap();
    await expect(edit.locator('.money-keypad')).toBeVisible();
    await expect(edit.locator('.money-keypad [data-key="action"]')).toHaveText('Cập nhật');
    await edit.locator('.txn-modal-close-btn').tap();
    await expect(edit).toHaveCount(0);
  });

  await check('a short phone still shows the amount and the category above the pad', async () => {
    const small = await browser.newContext({ ...phoneOptions, viewport: { width: 375, height: 667 },
      storageState: await phone.storageState() });
    try {
      const short = await small.newPage();
      short.on('pageerror', error => errors.push(error.message));
      await openAdd(short);
      const shortSheet = short.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
      const pad = await shortSheet.locator('.money-keypad').boundingBox();
      for (const selector of ['#txn-amount-input', '.txn-category-summary']) {
        const box = await shortSheet.locator(selector).boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= pad.y + 1, `${selector} stays visible above the pad`);
      }
      if (saveEvidence) await short.screenshot({ path: path.join(evidenceDir, 'keypad-short-phone.png') });
    } finally { await small.close(); }
  });

  await check('transfer and budget limits use the pad too', async () => {
    await page.goto('/spending/plan/wallets');
    await page.getByRole('button', { name: 'Chuyển tiền', exact: true }).first().tap();
    const transfer = page.getByRole('dialog', { name: 'Chuyển tiền giữa các ví', exact: true });
    await expect(transfer.locator('.money-keypad')).toBeVisible();
    await expect(transfer.locator('#transfer-amount')).toBeFocused();
    await expect(transfer.locator('.money-keypad [data-key="action"]')).toHaveText('Chuyển');
    await transfer.locator('.money-keypad [data-key="5"]').tap();
    await transfer.locator('.money-keypad [data-key="000"]').tap();
    await expect(transfer.locator('#transfer-amount')).toHaveValue('5.000');
    await transfer.locator('#transfer-fee').tap();
    await expect(transfer.locator('.money-keypad')).toHaveCount(1);
    await expect(transfer.locator('#transfer-fee')).toBeFocused();
    await transfer.locator('.txn-modal-close-btn').tap();

    await page.goto('/spending/plan/budgets');
    await page.getByRole('button', { name: /Sửa hạn mức/ }).first().tap();
    const editor = page.locator('.blimit-dialog');
    await expect(editor).toBeVisible();
    await editor.locator('.blimit-amount__input').first().tap();
    await expect(editor.locator('.money-keypad')).toBeVisible();
    await expect(editor.locator('.blimit-foot')).toBeHidden();
    await editor.locator('.money-keypad [data-key="action"]').tap();
    await expect(editor.locator('.money-keypad')).toHaveCount(0);
    await expect(editor.locator('.blimit-foot')).toBeVisible();
  });

  await check('a save that fails offline shows its reason on screen, above the pad, on every retry', async () => {
    const offline = (route) => (route.request().method() === 'GET' ? route.continue() : route.abort('internetdisconnected'));
    // Đủ cả dòng (mép trên lẫn mép dưới) không bị bàn phím, chân form hay mép màn hình che.
    const expectInView = async (dialog, selector) => {
      const banner = dialog.locator(selector);
      await expect(banner).toBeVisible();
      await expect.poll(() => banner.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const pad = el.closest('[role=dialog]').querySelector('.money-keypad')?.getBoundingClientRect();
        const painted = (y) => el.contains(document.elementFromPoint(box.x + box.width / 2, y));
        return box.top >= 0 && box.bottom <= (pad ? pad.top + 1 : innerHeight) && painted(box.top + 2) && painted(box.bottom - 2)
          ? 'in view' : `${Math.round(box.top)}–${Math.round(box.bottom)}, pad from ${pad ? Math.round(pad.top) : '-'}`;
      }), { message: `${selector} is fully in view` }).toBe('in view');
    };
    const tapKeys = async (dialog, ...names) => { for (const name of names) await dialog.locator(`.money-keypad [data-key="${name}"]`).tap(); };
    await mutate('post', '/api/jars', { name: 'Hũ kiểm thử', target: 2000000, color: '#078A59', category: 'Mục tiêu chung', current: 0 });
    await page.route('**/api/**', offline);
    try {
      await openAdd();
      await press('5', '000', 'action');
      await expectInView(sheet, '.txn-error-banner');
      // Cùng một câu lỗi lần thứ hai, sau khi người dùng đã cuộn đi chỗ khác.
      await sheet.locator('.txn-modal-body').evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
      await press('action');
      await expectInView(sheet, '.txn-error-banner');
      await sheet.locator('.txn-modal-close-btn').tap();

      await page.goto('/spending/plan/wallets');
      await page.getByRole('button', { name: 'Chuyển tiền', exact: true }).first().tap();
      const transfer = page.getByRole('dialog', { name: 'Chuyển tiền giữa các ví', exact: true });
      await tapKeys(transfer, '5', '000', 'action');
      await expectInView(transfer, '.txn-error-banner');
      await transfer.locator('.txn-modal-close-btn').tap();

      await page.goto('/spending/plan/budgets');
      await page.getByRole('button', { name: /Sửa hạn mức/ }).first().tap();
      const editor = page.locator('.blimit-dialog');
      await editor.locator('.blimit-amount__input').first().tap();
      await tapKeys(editor, '000', 'action');
      await editor.locator('button[type=submit]').tap();
      await expectInView(editor, '.blimit-error');

      await page.goto('/spending/jars');
      await page.getByRole('button', { name: /Nạp tiền/ }).first().tap();
      const jar = page.locator('.jar-transaction-dialog');
      await tapKeys(jar, '5', '000', 'action');
      await expectInView(jar, '.jar-transfer-server-error');
    } finally { await page.unroute('**/api/**', offline); }
    assert.equal((await ledger()).filter((txn) => txn.amount === 5000).length, 0, 'nothing was saved while offline');
  });

  await check('a session that ends mid-entry gives the entry back to the same account only', async () => {
    const AuthSession = backend('./models/AuthSession');
    const keep = await AuthSession.distinct('_id');
    const context = await browser.newContext(phoneOptions);
    try {
      const own = await context.newPage();
      own.on('pageerror', error => errors.push(error.message));
      const signIn = async (address) => {
        await own.locator('#emailIn').fill(address);
        await own.locator('#pwIn').fill('Browser-test-1234');
        await own.locator('#loginForm button[type=submit]').tap();
        await own.waitForURL('**/spending/home', { timeout: 15000 });
      };
      const addDialog = own.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
      const type5000AndExpire = async (note) => {
        await openAdd(own);
        for (const name of ['5', '000']) await addDialog.locator(`.money-keypad [data-key="${name}"]`).tap();
        await addDialog.locator('#txn-desc-input').fill(note);
        await AuthSession.deleteMany({ _id: { $nin: keep } });
        await addDialog.locator('.txn-btn-submit').tap();
        await own.waitForURL('**/login**');
      };

      await own.goto('/login');
      await signIn(email);
      await type5000AndExpire('giữ lại giúp');
      const stored = await own.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
      assert.ok(!stored.includes('giữ lại giúp') && !stored.includes('5000'), 'the draft stays out of browser storage');
      await signIn(email);
      await expect(addDialog).toBeVisible();
      await expect(addDialog.locator('#txn-amount-input')).toHaveValue('5.000');
      await expect(addDialog.locator('#txn-desc-input')).toHaveValue('giữ lại giúp');
      await expect(addDialog.getByText('Đã giữ lại khoản bạn đang nhập dở', { exact: false })).toBeVisible();
      // Đóng chủ động thì bản nháp mất hẳn.
      await addDialog.locator('.txn-modal-close-btn').tap();
      await expect(addDialog).toHaveCount(0);

      // Tài khoản khác đăng nhập: không thấy gì, và chủ cũ quay lại cũng không còn.
      const other = 'keypad-other-' + crypto.randomUUID() + '@example.test';
      await backend('./models/User').collection.insertOne({
        ...(await backend('./models/User').collection.findOne({ email })), _id: new mongoose.Types.ObjectId(), email: other });
      await type5000AndExpire('của riêng tôi');
      await signIn(other);
      await own.waitForTimeout(1200);
      await expect(own.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true })).toHaveCount(0);

      // Đăng xuất chủ động ở tab khác trong lúc form đang mở: không giữ lại.
      // Rời hẳn trang rồi mới xóa cookie: xóa lúc /auth/session còn đang trả lời thì máy chủ gia hạn phiên và
      // đặt cookie lại, /login chuyển về Trang chủ và không bao giờ hiện ô email.
      await own.goto('about:blank');
      await context.clearCookies();
      await own.goto('/login');
      await signIn(email);
      await openAdd(own);
      for (const name of ['5', '000']) await addDialog.locator(`.money-keypad [data-key="${name}"]`).tap();
      const elsewhere = await context.newPage();
      await elsewhere.goto('/login');
      await elsewhere.evaluate(() => {
        localStorage.setItem('caltdhy_logout_pending', '1');
        localStorage.setItem('caltdhy_session_event', crypto.randomUUID());
      });
      await own.waitForURL('**/login**');
      await elsewhere.close();
      await signIn(email);
      await own.waitForTimeout(1200);
      await expect(own.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true })).toHaveCount(0);
    } finally { await context.close(); }
  });

  await check('the Settings switch goes back to the phone keyboard', async () => {
    await page.evaluate(() => localStorage.setItem('caltdhy_money_keypad', 'off'));
    await openAdd();
    await page.waitForTimeout(150);
    await expect(keypad).toHaveCount(0);
    await expect(amountInput).toHaveAttribute('inputmode', 'numeric');
    await expect(sheet.locator('.txn-btn-submit')).toBeVisible();
    await sheet.locator('.txn-modal-close-btn').tap();
    await page.evaluate(() => localStorage.removeItem('caltdhy_money_keypad'));
  });

  await check('desktop keeps typing into the big amount field', async () => {
    const desk = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
      viewport: { width: 1280, height: 900 }, storageState: await phone.storageState() });
    try {
      const deskPage = await desk.newPage();
      deskPage.on('pageerror', error => errors.push(error.message));
      await deskPage.goto('/spending/home');
      await deskPage.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
      const dialog = deskPage.getByRole('dialog', { name: 'Thêm giao dịch mới', exact: true });
      await expect(dialog.locator('#txn-amount-input')).toBeFocused();
      await expect(dialog.locator('#txn-amount-input')).toHaveAttribute('inputmode', 'numeric');
      await deskPage.keyboard.type('12345');
      await expect(dialog.locator('#txn-amount-input')).toHaveValue('12.345');
      await expect(dialog.locator('.money-keypad')).toHaveCount(0);
    } finally { await desk.close(); }
  });

  await check('an entry another device changed offers the newer version instead of failing forever', async () => {
    const today = daysAgo(0);
    const lastMonth = `${new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 15)).toISOString().slice(0, 7)}-15`;
    // Khoản tháng này lưu thẳng; khoản tháng trước qua hộp xác nhận trước khi lưu. Cả hai phải ra cùng một chỗ.
    for (const [desc, date] of [['sửa hai nơi', today], ['sửa hai nơi tháng trước', lastMonth]]) {
      const base = { type: 'expense', category: 'Food & Dining', walletId: primary.id, date, desc };
      const { data } = await mutate('post', '/api/spending', { ...base, amount: 41000 });
      const id = data._id || data.id;
      await page.goto('/spending/analytics/transactions');
      await page.locator('.txn-item', { has: page.getByText(desc, { exact: true }) }).tap();
      const form = page.getByRole('dialog').first();
      await expect(form.locator('#txn-amount-input')).toHaveValue('41.000');
      await mutate('put', `/api/spending/${id}`, { ...base, amount: 77000 });
      await page.route(`**/api/spending/${id}`, route => (route.request().method() === 'PUT'
        ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false,
          code: 'TRANSACTION_CHANGED', message: 'Giao dịch vừa được sửa ở nơi khác. Hãy mở lại để xem bản mới.' }) })
        : route.continue()), { times: 1 });
      // Bớt một chữ số rồi lưu bằng phím Cập nhật trên bàn phím số.
      const trimAndSave = async () => {
        await form.locator('#txn-amount-input').tap();
        await form.locator('.money-keypad [data-key="back"]').tap();
        await form.locator('.money-keypad [data-key="action"]').tap();
        if (date === lastMonth) await page.getByRole('button', { name: 'Xác nhận và lưu', exact: true }).tap();
      };
      await trimAndSave();
      const banner = form.locator('.txn-error-banner');
      await expect(banner).toContainText('Giao dịch vừa được sửa ở nơi khác.');
      await expect(form.locator('#txn-amount-input')).toHaveValue('4.100');
      await banner.getByRole('button', { name: 'Xem bản mới', exact: true }).tap();
      await expect(form.locator('#txn-amount-input')).toHaveValue('77.000');
      await expect(banner).toHaveCount(0);
      await trimAndSave();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // 7.700 đi ra từ bản mới 77.000, không phải từ bản cũ 41.000.
      assert.equal((await backend('./models/Transaction').findById(id)).amount, 7700, 'the edit starts from the newer entry');
    }
  });

  await check('no date picker offers a day before 2000, typed or picked', async () => {
    // Điện thoại: lịch trong tờ chọn ngày, lùi hai mươi mấy năm bằng bàn phím.
    await openAdd();
    await sheet.locator('#txn-date-input').tap();
    await page.locator('.txn-sheet-calendar [role=gridcell][tabindex="0"]').focus();
    for (let step = 0; step < 30; step++) await page.keyboard.press('Shift+PageUp');
    await expect(page.locator('.txn-sheet-calendar [role=gridcell][data-iso^="19"]:not([disabled])')).toHaveCount(0);
    await page.goto('/spending/home');

    const desk = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh',
      viewport: { width: 1280, height: 900 }, storageState: await phone.storageState() });
    try {
      const deskPage = await desk.newPage();
      deskPage.on('pageerror', error => errors.push(error.message));
      const refuses = async (input) => {
        const before = await input.inputValue();
        await input.fill('31/12/1999');
        await input.press('Tab');
        await expect(input).toHaveValue(before);
      };
      await deskPage.goto('/spending/home');
      await deskPage.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
      await refuses(deskPage.getByRole('dialog').locator('#txn-date-input'));
      await deskPage.goto('/spending/plan/wallets');
      await deskPage.getByRole('button', { name: /Chuyển tiền/ }).first().click();
      await refuses(deskPage.getByRole('dialog').locator('#transfer-date'));
    } finally { await desk.close(); }
  });

  assert.deepEqual(errors, []);
  console.log(`PASS ${passed} money keypad scenarios${saveEvidence ? `; screenshots: ${evidenceDir}` : ''}`);
  await phone.close();
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.disconnect();
  if (db) await db.stop();
});
