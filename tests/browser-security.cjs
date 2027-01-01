'use strict';
const fs = require('node:fs');
const http = require('node:http');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { chromium, expect } = require('@playwright/test');
const { skipWelcome } = require('./skip-welcome.cjs');
const backend = createRequire(require('node:path').resolve(__dirname, '../backEnd/server/package.json'));
const mongoose = backend('mongoose');
const { MongoMemoryReplSet } = backend('mongodb-memory-server');
let server, db, browser;
let passed = 0;
async function check(name, work) { await work(); passed += 1; console.log('PASS ' + name); }
const password = 'Browser-test-1234';
function contrastHex(first, second) {
  const luminance = (hex) => {
    const value = hex.replace('#', '');
    const channels = value.length === 3 ? [...value].map(channel => channel + channel) : value.match(/.{2}/g);
    return channels.slice(0, 3)
      .map(channel => parseInt(channel, 16) / 255)
      .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  };
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function blendCssColor(color, background) {
  const rgba = color.match(/[\d.]+/g)?.map(Number);
  assert.ok(rgba && rgba.length >= 3, `Màu CSS không hợp lệ: ${color}`);
  const hex = background.replace('#', '');
  const base = (hex.length === 3 ? [...hex].map(channel => channel + channel) : hex.match(/.{2}/g))
    .map(channel => parseInt(channel, 16));
  const alpha = rgba[3] ?? 1;
  return '#' + rgba.slice(0, 3).map((channel, index) =>
    Math.round(channel * alpha + base[index] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    JWT_EXPIRES_IN: '1h', HOST: '127.0.0.1', AUTH_RATE_LIMIT_MAX: '1000', API_RATE_LIMIT_MAX: '100000',
    // Tỷ giá cố định: test không gọi nguồn tỷ giá thật trên mạng, nên nút USD không còn lúc khóa
    // (đang tải) lúc mở (đã tải) tùy tốc độ mạng của máy chạy test.
    FX_VND_PER_USD: '25000', FX_SOURCE: 'Tỷ giá kiểm thử', FX_AS_OF: new Date().toISOString().slice(0, 10) });
  for (const key of ['MONGODB_URI', 'CLIENT_URL', 'CORS_WHITELIST', 'GMAIL_USER', 'GMAIL_PASS', 'COOKIE_SECURE']) delete process.env[key];
  let app;
  server = http.createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  app = backend('./server');
  db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(db.getUri('caltdhy_browser_test'));
  for (const model of Object.values(mongoose.models)) { await model.createCollection(); await model.createIndexes(); }
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const localChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } :
      process.platform === 'darwin' && fs.existsSync(localChrome) ? { executablePath: localChrome } : {}) });
  // Vietnamese selectors must not depend on the host/browser language in CI.
  // Explicit language-switch scenarios still update the application's preference.
  const context = await browser.newContext({ baseURL, locale: 'vi-VN', viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const emailA = 'a-' + crypto.randomUUID() + '@example.test';
  const emailB = 'b-' + crypto.randomUUID() + '@example.test';
  async function signup(page, name, email) {
    await page.goto('/signup');
    await page.locator('#fullName').fill(name);
    await page.locator('#emailIn').fill(email);
    await page.locator('#pwIn').fill(password);
    await page.locator('#signupForm button[type=submit]').click();
    await page.waitForURL('**/spending/home');
    await skipWelcome(page);
    await expect(page.locator('.user-chip-name')).toHaveText(name);
  }
  async function logout(page) {
    await page.locator('.user-chip').click();
    const mobileSettingsMenu = page.getByRole('button', { name: 'Quay lại cài đặt' });
    if (await mobileSettingsMenu.isVisible()) await mobileSettingsMenu.click();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await page.locator('.confirm-dialog-card button').filter({ hasText: /Đăng xuất/i }).click();
    await page.waitForURL('**/login');
  }
  await check('PWA manifest and service worker install without caching private API responses', async () => {
    const manifest = await (await context.request.get('/manifest.json')).json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.background_color, '#F0F9F4');
    assert.equal(manifest.theme_color, '#F0F9F4');
    assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
    assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));
    const sw = await context.request.get('/sw.js');
    assert.equal(sw.status(), 200);
    await page.goto('/signup');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.evaluate(() => fetch('/api/health'));
    const cachedPaths = await page.evaluate(async () => {
      const names = await caches.keys();
      const entries = await Promise.all(names.map(async name => (await (await caches.open(name)).keys())
        .map(request => new URL(request.url).pathname)));
      return entries.flat();
    });
    assert.ok(!cachedPaths.some(path => path.startsWith('/api/')));
  });
  await check('returning to a laptop tab checks for an updated application without reloading the form', async () => {
    const updatePage = await context.newPage();
    try {
      await updatePage.addInitScript(() => {
        window.__updateChecks = 0;
        const update = ServiceWorkerRegistration.prototype.update;
        ServiceWorkerRegistration.prototype.update = function (...args) {
          window.__updateChecks += 1;
          return update.apply(this, args);
        };
      });
      await updatePage.clock.install();
      await updatePage.goto('/login');
      await expect.poll(() => updatePage.evaluate(() => window.__updateChecks)).toBeGreaterThan(0);
      await updatePage.locator('#emailIn').fill('keep-form@example.test');
      const checks = await updatePage.evaluate(() => window.__updateChecks);
      await updatePage.clock.fastForward(61000);
      await updatePage.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => updatePage.evaluate(() => window.__updateChecks)).toBeGreaterThan(checks);
      await expect(updatePage.locator('#emailIn')).toHaveValue('keep-form@example.test');
    } finally { await updatePage.close(); }
  });
  await check('saved theme colors the first frame before the React bundle loads', async () => {
    const bootContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    try {
      const bootPage = await bootContext.newPage();
      await bootPage.goto('/login');
      await bootPage.route('**/assets/*.js', route => route.abort());
      for (const [theme, expected] of [['dark', '#090a0f'], ['light', '#fafafb'], ['cream', '#f5ede0'], ['green', '#f0f9f4']]) {
        await bootPage.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
        await bootPage.reload();
        const colors = await bootPage.evaluate(() => ({
          theme: document.documentElement.className,
          canvas: getComputedStyle(document.documentElement).getPropertyValue('--theme-bootstrap-background').trim(),
          meta: document.querySelector('meta[name="theme-color"]').content
        }));
        assert.ok(colors.theme.includes(`${theme}-theme`));
        assert.equal(colors.canvas.toLowerCase(), expected);
        assert.equal(colors.meta.toLowerCase(), expected);
      }
      await bootPage.evaluate(() => localStorage.setItem('caltdhy_theme', 'invalid'));
      await bootPage.reload();
      assert.equal(await bootPage.locator('html').getAttribute('class'), 'green-theme');
      assert.equal(await bootPage.locator('meta[name="theme-color"]').getAttribute('content'), '#F0F9F4');
    } finally {
      await bootContext.close();
    }
  });
  await check('public settings preserve all four themes across tabs, reopening and desktop login', async () => {
    const publicContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block',
      viewport: { width: 1536, height: 960 } });
    const publicPage = await publicContext.newPage();
    const sibling = await publicContext.newPage();
    publicPage.on('pageerror', error => errors.push(error.message));
    try {
      await publicPage.goto('/');
      await sibling.goto('/login');
      await expect(publicPage.locator('html')).toHaveAttribute('lang', 'vi');
      await expect(sibling.locator('html')).toHaveAttribute('lang', 'vi');
      for (const [theme, label] of [['dark', 'Tối'], ['light', 'Sáng'], ['cream', 'Kem'], ['green', 'Xanh']]) {
        await publicPage.locator('#idxSettingsBtn').click();
        const dialog = publicPage.locator('#idxSettingsModal');
        await expect(dialog.locator('.idx-theme-btn')).toHaveCount(4);
        await expect(dialog.locator('.idx-theme-hint')).toHaveCount(0);
        const choice = dialog.getByRole('button', { name: label, exact: true });
        await choice.click();
        await expect(choice).toHaveAttribute('aria-pressed', 'true');
        await expect(sibling.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
        assert.equal(await publicPage.evaluate(() => localStorage.getItem('caltdhy_theme')), theme);
        assert.equal(await dialog.locator('[aria-pressed=true].idx-theme-btn').count(), 1);
        if (process.env.LOADING_QA_DIR) {
          fs.mkdirSync(process.env.LOADING_QA_DIR, { recursive: true });
          await publicPage.screenshot({ path: `${process.env.LOADING_QA_DIR}/settings-${theme}.png`, animations: 'disabled' });
        }
        await publicPage.keyboard.press('Escape');
        await expect(publicPage.locator('#idxSettingsBtn')).toBeFocused();
        await publicPage.reload();
        await expect(publicPage.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));

        const loginPage = await publicContext.newPage();
        loginPage.on('pageerror', error => errors.push(error.message));
        let heldLogin;
        try {
          await loginPage.route('**/api/auth/login', route => { heldLogin = route; });
          await loginPage.goto('/login');
          await expect(loginPage.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
          await expect(loginPage.locator('.mod-eyebrow, .security-note, .status-bar')).toHaveCount(0);
          await loginPage.locator('#emailIn').fill('motion@example.test');
          await loginPage.locator('#pwIn').fill(password);
          await loginPage.locator('#loginForm button[type=submit]').click();
          const overlay = loginPage.locator('.signature-login');
          await expect(overlay).toBeVisible();
          // Mưa xu chạy bằng Web Animations API (không có animation-name CSS để đọc).
          await expect.poll(() => overlay.evaluate(node => node.getAnimations({ subtree: true })
            .some(animation => !(animation instanceof CSSTransition) && animation.playState === 'running'))).toBe(true);
          await expect(overlay.locator('.signature-login__drop')).toHaveCount(4);
          const geometry = await overlay.evaluate(node => {
            const rect = node.getBoundingClientRect();
            return { width: rect.width, height: rect.height, top: rect.top, left: rect.left,
              coversCenter: node.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)),
              portal: node.parentElement === document.body };
          });
          assert.deepEqual(geometry, { width: 1536, height: 960, top: 0, left: 0, coversCenter: true, portal: true });
          await expect.poll(() => Boolean(heldLogin)).toBe(true);
          if (process.env.LOADING_QA_DIR) {
            await loginPage.screenshot({ path: `${process.env.LOADING_QA_DIR}/loading-${theme}.png` });
          }
          await heldLogin.fulfill({ status: 401, contentType: 'application/json',
            body: '{"message":"Test login rejected"}' });
          heldLogin = null;
          await expect(overlay).toHaveCount(0);
          await expect(loginPage.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
        } finally {
          if (heldLogin) await heldLogin.abort().catch(() => {});
          await loginPage.close();
        }
      }
      await publicPage.setViewportSize({ width: 390, height: 844 });
      await publicPage.locator('#idxSettingsBtn').click();
      const dialog = publicPage.locator('#idxSettingsModal');
      await expect(dialog.locator('.idx-theme-btn')).toHaveCount(4);
      await expect.poll(() => dialog.locator('.idx-theme-btn').evaluateAll(buttons => buttons.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth;
      })), { message: 'All four theme choices must fit and remain touch-friendly on mobile' }).toBe(true);
      if (process.env.LOADING_QA_DIR) await publicPage.screenshot({ path: `${process.env.LOADING_QA_DIR}/settings-mobile.png` });
    } finally { await publicContext.close(); }
  });
  await check('invite-only signup explains access and accepts only a private link', async () => {
    app.locals.registrationMode = 'invite';
    try {
      await page.goto('/signup');
      await expect(page.getByText('Đăng ký chỉ dành cho người được mời.')).toBeVisible();
      await expect(page.locator('#signupForm')).toHaveCount(0);
      const backgrounds = new Set();
      for (const theme of ['dark', 'cream', 'green', 'light']) {
        await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
        await page.reload();
        const notice = page.locator('.signup-invite-message');
        await expect(notice).toBeVisible();
        backgrounds.add(await notice.evaluate(element => getComputedStyle(element).backgroundColor));
        await expect(page.locator('body')).toHaveCSS('font-family', /Inter/);
      }
      assert.equal(backgrounds.size, 4, 'Invitation notice must follow every theme');
      const invitedEmail = crypto.randomUUID() + '@example.test';
      const token = crypto.randomBytes(32).toString('hex');
      await backend('./models/Invitation').create({
        email: invitedEmail,
        tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 86400000)
      });
      await page.goto('/signup?invite=' + token + '&email=' + encodeURIComponent(invitedEmail));
      await expect(page.locator('#signupForm')).toBeVisible();
      await expect(page.locator('#emailIn')).toHaveValue(invitedEmail);
      await expect(page.locator('#emailIn')).toHaveAttribute('readonly', '');
    } finally {
      app.locals.registrationMode = 'open';
    }
  });
  await check('sign-up errors sit under their own field, and a rejected sign-in drops the green ticks', async () => {
    const formContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const formPage = await formContext.newPage();
    formPage.on('pageerror', error => errors.push(error.message));
    const field = id => formPage.locator('#' + id);
    const problem = async (id, text) => {
      await expect(field(id)).toHaveAttribute('aria-invalid', 'true');
      await expect(field(id)).toHaveAccessibleDescription(text);
      await expect(formPage.locator(`#fg_${id}`)).toContainText(text);
    };
    try {
      await formPage.goto('/signup');
      const submit = formPage.locator('#signupForm button[type=submit]');
      await submit.click();
      await problem('fullName', 'Vui lòng nhập họ tên.');
      await problem('emailIn', /địa chỉ email/);
      await problem('pwIn', 'Mật khẩu cần ít nhất 12 ký tự.');
      await expect(field('fullName')).toBeFocused();
      await field('fullName').fill('Form Audit');
      await expect(field('fullName')).not.toHaveAttribute('aria-invalid', 'true');
      await expect(field('fullName')).toBeFocused();
      await problem('emailIn', /địa chỉ email/);
      const email = 'form-' + crypto.randomUUID() + '@example.test';
      await field('emailIn').fill(email);
      // 73 ký tự: máy chủ từ chối, nên báo ngay tại ô.
      await field('pwIn').fill('a'.repeat(73));
      await submit.click();
      await problem('pwIn', /quá dài/);
      await expect(field('pwIn')).toBeFocused();
      const bcrypt = backend('bcryptjs');
      await backend('./models/User').create({ name: 'Taken', email, password: await bcrypt.hash(password, 4) });
      await field('pwIn').fill(password);
      await submit.click();
      await problem('emailIn', /đã được sử dụng/);
      await expect(field('emailIn')).toBeFocused();

      await formPage.goto('/login');
      await field('emailIn').fill(email);
      await field('pwIn').fill('Wrong-password-1234');
      await expect(field('emailIn')).toHaveClass(/valid/);
      await formPage.locator('#loginForm button[type=submit]').click();
      await expect(formPage.locator('#formErr')).toContainText('không đúng');
      await expect(formPage.locator('.signature-login')).toHaveCount(0);
      for (const id of ['emailIn', 'pwIn']) await expect(field(id)).not.toHaveClass(/valid/);
      await field('pwIn').fill('Another-password-1234');
      await expect(field('pwIn')).toHaveClass(/valid/);
      await expect(field('emailIn')).not.toHaveClass(/valid/);

      const unlock = formPage.getByRole('link', { name: 'Đặt lại mật khẩu để vào ngay' });
      await expect(unlock).toHaveCount(0);
      await formPage.route('**/api/auth/login', route => route.fulfill({ status: 429, contentType: 'application/json',
        body: '{"success":false,"code":"TOO_MANY_ATTEMPTS","message":"x"}' }));
      await formPage.locator('#loginForm button[type=submit]').click();
      await expect(unlock).toHaveAttribute('href', '/reset-password');
      await expect(formPage.getByRole('link', { name: 'Quên mật khẩu?' })).toHaveCount(0);
      // Giới hạn chung theo địa chỉ mạng thì đặt lại mật khẩu không giúp gì, nên không mời.
      await formPage.unroute('**/api/auth/login');
      await formPage.route('**/api/auth/login', route => route.fulfill({ status: 429, contentType: 'application/json', body: '{"success":false}' }));
      await formPage.locator('#loginForm button[type=submit]').click();
      await expect(formPage.getByRole('link', { name: 'Quên mật khẩu?' })).toBeVisible();
      await expect(unlock).toHaveCount(0);
    } finally { await formContext.close(); }
  });
  await check('register through UI, verified server session, HttpOnly cookies, no stored credentials', async () => {
    await signup(page, 'Account Alpha', emailA);
    const cookies = await context.cookies();
    assert.ok(cookies.find(cookie => cookie.name === 'caltdhy_session')?.httpOnly);
    assert.ok(!await page.evaluate(() => document.cookie.includes('caltdhy_session')));
    const stored = await page.evaluate(() => Object.keys(localStorage));
    assert.ok(!stored.some(key => /token|wallets|txns|jars|budgets|caltdhy_user/.test(key)));
  });
  await check('the welcome screen saves its limits and one jar on the real server, then stays away', async () => {
    const welcomeContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    const welcomePage = await welcomeContext.newPage();
    welcomePage.on('pageerror', error => errors.push(error.message));
    try {
      const email = 'welcome-' + crypto.randomUUID() + '@example.test';
      await welcomePage.goto('/signup');
      await welcomePage.locator('#fullName').fill('Welcome Audit');
      await welcomePage.locator('#emailIn').fill(email);
      await welcomePage.locator('#pwIn').fill(password);
      await welcomePage.locator('#signupForm button[type=submit]').click();
      const jerry = welcomePage.locator('.jerry');
      const clasp = name => jerry.getByRole('button', { name, exact: true });
      await clasp('Bắt đầu').click();
      await jerry.getByRole('textbox', { name: 'Thu nhập mỗi tháng' }).fill('12000000');
      await clasp('Tiếp').click();
      await jerry.getByRole('textbox', { name: 'Tiền nhà và hóa đơn mỗi tháng' }).fill('3000000');
      await clasp('Tiếp').click();
      for (let i = 0; i < 8; i += 1) await clasp('Bỏ thêm một xu vào hũ').click();
      await clasp('Tiếp').click();
      await clasp('Đóng ví và lưu hạn mức').click();
      await clasp('Vào Trang chủ').click();
      await expect(jerry).toHaveCount(0);

      const user = await backend('./models/User').findOne({ email });
      const limits = await backend('./models/Budget').find({ userId: user._id }).lean();
      assert.equal(limits.length, 7);
      assert.equal(limits.reduce((total, budget) => total + budget.limit, 1600000), 12000000);
      const jars = await backend('./models/Jar').find({ userId: user._id }).lean();
      assert.deepEqual(jars.map(jar => [jar.name, jar.target, jar.current]), [['Quỹ dự phòng', 31200000, 0]]);
      assert.equal(await backend('./models/Transaction').countDocuments({ userId: user._id }), 0);
      await expect.poll(async () => (await backend('./models/User').findById(user._id)).preferences.welcomePending).toBe(false);
      await welcomePage.reload();
      await expect(welcomePage.locator('.home-onboarding__step.is-done')).toContainText('Đặt hạn mức tháng');
      await expect(jerry).toHaveCount(0);
    } finally { await welcomeContext.close(); }
  });
  await check('recurring terms can be set, cleared and finish after their final payable period', async () => {
    const termContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block', viewport: { width: 1440, height: 960 } });
    const termPage = await termContext.newPage();
    termPage.on('pageerror', error => errors.push(error.message));
    try {
      await signup(termPage, 'Recurring Term Audit', 'term-' + crypto.randomUUID() + '@example.test');
      const { csrfToken } = await (await termContext.request.get('/api/auth/csrf')).json();
      const walletResponse = await (await termContext.request.get('/api/wallets')).json();
      const walletId = walletResponse.data[0]?.id || walletResponse.data[0]?._id;
      assert.ok(walletId);
      const funding = await termContext.request.post('/api/spending', {
        headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() },
        data: { type: 'income', category: 'Test funding', amount: 10000,
          date: new Date().toISOString().slice(0, 10), walletId }
      });
      assert.equal(funding.status(), 201, await funding.text());

      for (const theme of ['dark', 'cream', 'green', 'light']) {
        await termPage.goto('/spending/plan/recurring');
        await termPage.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
        await termPage.reload();
        await termPage.locator('.recurring-btn-create-primary').click();
        const modal = termPage.locator('.recurring-modal-dialog');
        const termSwitch = modal.getByRole('switch', { name: /Có kỳ hạn/ });
        await expect(termSwitch).not.toBeChecked();
        await expect(modal.locator('#rec-end-date')).toHaveCount(0);
        await modal.locator('.recurring-term-toggle').click();
        await expect(termSwitch).toBeChecked();
        await expect(modal.locator('#rec-end-date')).toBeVisible();
        const colors = await modal.evaluate(element => {
          const toggle = getComputedStyle(element.querySelector('.recurring-term-toggle'));
          const copy = getComputedStyle(element.querySelector('.recurring-term-copy strong'));
          const card = getComputedStyle(element);
          return { toggle: toggle.backgroundColor, card: card.backgroundColor, text: copy.color };
        });
        assert.equal(colors.toggle, colors.card, `${theme}: công tắc kỳ hạn phải dùng màu nền của theme`);
        assert.notEqual(colors.text, colors.toggle, `${theme}: chữ trên công tắc phải đọc được`);
        await termPage.setViewportSize({ width: 390, height: 844 });
        await modal.locator('#rec-end-date').scrollIntoViewIfNeeded();
        const dateBox = await modal.locator('#rec-end-date').boundingBox();
        const footerBox = await modal.locator('.txn-modal-footer').boundingBox();
        assert.ok(dateBox && dateBox.x >= 0 && dateBox.x + dateBox.width <= 390,
          `${theme}: ô ngày kết thúc phải vừa màn hình mobile`);
        assert.ok(footerBox && footerBox.y >= 0 && footerBox.y + footerBox.height <= 844,
          `${theme}: nút lưu phải truy cập được trên mobile`);
        await termPage.setViewportSize({ width: 1440, height: 960 });
      }

      const modal = termPage.locator('.recurring-modal-dialog');
      await modal.locator('#rec-name').fill('Finite term browser audit');
      await modal.locator('#rec-amount').fill('1000');
      await modal.locator('#rec-date').fill('2030-01-15');
      await modal.locator('#rec-end-date').fill('2030-01-15');
      await modal.getByRole('button', { name: 'Tạo khoản định kỳ', exact: true }).click();
      await expect(modal).toHaveCount(0);
      const row = termPage.locator('.recurring-row-card').filter({ hasText: 'Finite term browser audit' });
      // One date line per row (UX REC-06): "Ngày 15 hằng tháng · … · Kết thúc 15/01/2030 · Ví".
      await expect(row).toContainText('Kết thúc 15/01/2030');

      await row.locator('.recurring-dots-action-btn').click();
      await row.getByRole('menuitem', { name: 'Chỉnh sửa khoản định kỳ' }).click();
      await expect(modal.getByRole('switch', { name: /Có kỳ hạn/ })).toBeChecked();
      await expect(modal.locator('#rec-end-date')).toHaveValue('15/01/2030');
      await modal.locator('.recurring-term-toggle').click();
      await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
      await expect(modal).toHaveCount(0);
      await expect(row).not.toContainText('Kết thúc');

      await row.locator('.recurring-dots-action-btn').click();
      await row.getByRole('menuitem', { name: 'Chỉnh sửa khoản định kỳ' }).click();
      await expect(modal.getByRole('switch', { name: /Có kỳ hạn/ })).not.toBeChecked();
      await modal.locator('.recurring-term-toggle').click();
      await modal.locator('#rec-end-date').fill('2030-01-15');
      await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
      await expect(modal).toHaveCount(0);

      await row.locator('.recurring-dots-action-btn').click();
      await row.getByRole('menuitem', { name: 'Đánh dấu đã trả kỳ này' }).click();
      // Ended items leave "Tất cả" and live under their own chip (UX REC-05).
      const endedTab = termPage.getByRole('tab', { name: /Đã kết thúc/ });
      await expect(row).toHaveCount(0);
      await endedTab.click();
      await expect(row.locator('.recurring-status-text')).toContainText('Đã kết thúc');
      await expect(row).toHaveClass(/is-ended/);
      await expect(row).toContainText('15/01/2030');
      await row.locator('.recurring-dots-action-btn').click();
      await expect(row.getByRole('menuitem', { name: /Đánh dấu đã trả/ })).toBeDisabled();
      await expect(row.getByRole('menuitem', { name: /Tiếp tục theo dõi|Tạm dừng theo dõi/ })).toBeDisabled();

      await termPage.reload();
      await endedTab.click();
      await expect(row.locator('.recurring-status-text')).toContainText('Đã kết thúc');
      await row.locator('.recurring-dots-action-btn').click();
      await row.getByRole('menuitem', { name: 'Chỉnh sửa khoản định kỳ' }).click();
      await expect(modal.locator('#rec-end-date')).toHaveValue('15/01/2030');
      await modal.locator('.recurring-term-toggle').click();
      await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
      await expect(modal).toHaveCount(0);
      await termPage.getByRole('tab', { name: /Tất cả/ }).click();
      await expect(row).not.toHaveClass(/is-ended/);
      await expect(row).not.toContainText('Kết thúc');
    } finally { await termContext.close(); }
  });
  await check('category analytics avoid prototype pollution and CSV downloads contain untrusted text', async () => {
    const csvContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const csvPage = await csvContext.newPage();
    try {
      await signup(csvPage, 'CSV Export Audit', 'csv-' + crypto.randomUUID() + '@example.test');
      const { csrfToken } = await (await csvContext.request.get('/api/auth/csrf')).json();
      const categories = ['=1+1', 'CSV audit",=1+1,"next', '__proto__', 'constructor', 'toString'];
      const date = await csvPage.evaluate(() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      });
      const funding = await csvContext.request.post('/api/spending', {
        headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() },
        data: { type: 'income', category: 'CSV audit funding', amount: 1000, date }
      });
      assert.equal(funding.status(), 201, await funding.text());
      for (const category of categories) {
        const created = await csvContext.request.post('/api/spending', {
          headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': crypto.randomUUID() },
          data: { type: 'expense', category, amount: 123, date }
        });
        assert.equal(created.status(), 201, await created.text());
      }
      await csvPage.goto('/spending/analytics/reports');
      await expect(csvPage.locator('.table-cat-name').filter({ hasText: /^=1\+1$/ })).toBeVisible();
      const polluted = await csvPage.evaluate(() => [Object.prototype, Object, Object.prototype.toString]
        .some(value => Object.hasOwn(value, 'amount') || Object.hasOwn(value, 'count')));
      assert.equal(polluted, false, 'Category names must not modify built-in prototypes or functions');
      await expect(csvPage.locator('.table-cat-name')).toHaveCount(categories.length);
      const downloadPromise = csvPage.waitForEvent('download');
      await csvPage.getByRole('button', { name: 'Xuất CSV', exact: true }).click();
      const download = await downloadPromise;
      const csv = fs.readFileSync(await download.path(), 'utf8');
      assert.match(download.suggestedFilename(), /\.csv$/);
      assert.equal(csv.charCodeAt(0), 0xFEFF);
      assert.ok(csv.includes('"\'=1+1"'), 'Formula category must be exported as literal text');
      assert.ok(csv.includes('"CSV audit"",=1+1,""next"'), 'Category delimiters must remain inside one quoted field');
      assert.ok(!csv.includes('"=1+1"'), 'No unescaped formula category may remain in any report section');
    } finally { await csvContext.close(); }
  });
  const second = await context.newPage();
  await second.goto('/spending');
  await expect(second.locator('.user-chip-name')).toHaveText('Account Alpha');
  await check('four themes retain usable authenticated account controls', async () => {
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      await page.evaluate(value => { localStorage.setItem('caltdhy_theme', value); }, theme);
      await page.reload();
      await expect(page.locator('.user-chip-name')).toBeVisible();
      await expect(page.getByRole('button', { name: /Tài khoản và cài đặt$/ })).toBeVisible();
      const palette = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const value = name => root.getPropertyValue(name).trim();
        return {
          muted: value('--color-text-muted'), surface: value('--color-surface-muted'),
          card: value('--color-surface'),
          link: value('--color-link'), active: value('--color-active-text'),
          action: value('--color-action-bg'), hover: value('--color-action-hover-bg'),
          onAction: value('--color-on-action'),
          success: value('--color-success'), danger: value('--color-danger'),
          warning: value('--color-warning'),
          meta: document.querySelector('meta[name="theme-color"]').content,
          canvas: value('--color-canvas')
        };
      });
      assert.equal(palette.meta.toLowerCase(), palette.canvas.toLowerCase(), `${theme}: browser chrome phải theo theme`);
      for (const [name, foreground, background] of [
        ['muted', palette.muted, palette.surface],
        ['link', palette.link, palette.surface],
        ['active', palette.active, palette.surface],
        ['action', palette.onAction, palette.action],
        ['action hover', palette.onAction, palette.hover],
        ...['success', 'danger', 'warning'].flatMap(name => [
          [name + ' on card', palette[name], palette.card],
          [name + ' on subtle surface', palette[name], palette.surface]
        ])
      ]) {
        assert.ok(contrastHex(foreground, background) >= 4.5,
          `${theme}: ${name} ${foreground}/${background} = ${contrastHex(foreground, background).toFixed(2)} cần tương phản chữ ≥4.5:1`);
      }
      const badges = await page.evaluate(() => {
        const element = document.createElement('span');
        document.body.appendChild(element);
        const read = (background, foreground) => {
          element.style.background = `var(${background})`;
          element.style.color = `var(${foreground})`;
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, foreground: style.color };
        };
        const result = {
          warning: read('--warning-bg', '--warning-text'),
          danger: read('--danger-bg', '--danger-text')
        };
        element.remove();
        return result;
      });
      for (const [name, colors] of Object.entries(badges)) {
        const background = blendCssColor(colors.background, palette.card);
        const foreground = blendCssColor(colors.foreground, background);
        assert.ok(contrastHex(foreground, background) >= 4.5,
          `${theme}: nhãn ${name} chỉ đạt ${contrastHex(foreground, background).toFixed(2)}:1`);
      }
    }
  });
  await check('dark dialog icons and mobile actions remain visible', async () => {
    await page.evaluate(() => localStorage.setItem('caltdhy_theme', 'dark'));
    const auditPage = await context.newPage();
    try {
      await auditPage.setViewportSize({ width: 390, height: 844 });
      await auditPage.goto('/spending/home');
      await auditPage.getByRole('button', { name: 'Thêm giao dịch', exact: true }).first().click();
      const dialog = auditPage.getByRole('dialog', { name: 'Thêm giao dịch mới' });
      await expect(dialog).toBeVisible();
      // Phones show the chosen category as a summary row instead of a card grid.
      const icon = dialog.locator('.txn-card-icon svg, .txn-category-summary__icon svg').first();
      await expect(icon).toHaveCSS('stroke', /rgb\((?!0, 0, 0)/);
      // The phone sheet slides up; measure once it has settled.
      await expect.poll(async () => {
        const footer = await dialog.locator('.txn-modal-footer').boundingBox();
        return Boolean(footer && footer.y >= 0 && footer.y + footer.height <= 844);
      }, { message: 'Các nút lưu/hủy phải nằm trong viewport mobile', timeout: 2000 }).toBe(true);
      await expect(dialog.locator('.txn-btn-submit')).toBeVisible();
      await auditPage.setViewportSize({ width: 390, height: 430 });
      await dialog.locator('.txn-input').first().focus();
      // Measure once the sheet has re-laid out for the shorter viewport.
      await expect.poll(async () => {
        const compactFooter = await dialog.locator('.txn-modal-footer').boundingBox();
        return Boolean(compactFooter && compactFooter.y >= 0 && compactFooter.y + compactFooter.height <= 430);
      }, { message: 'Các nút giao dịch phải còn truy cập được khi bàn phím thu hẹp viewport', timeout: 2000 }).toBe(true);
    } finally {
      await auditPage.close();
    }
  });
  await check('jar creation dialog uses the surface of each theme', async () => {
    const jarPage = await context.newPage();
    try {
      const expectedSurface = {
        dark: 'rgb(18, 19, 28)', light: 'rgb(255, 255, 255)',
        cream: 'rgb(253, 248, 242)', green: 'rgb(255, 255, 255)'
      };
      for (const theme of ['dark', 'light', 'cream', 'green']) {
        await jarPage.goto('/spending/jars');
        await jarPage.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
        await jarPage.reload();
        await jarPage.getByRole('button', { name: 'Tạo hũ đầu tiên' }).click();
        const modal = jarPage.getByRole('dialog', { name: 'Tạo hũ tiết kiệm' });
        await expect(modal).toBeVisible();
        const colors = await modal.evaluate(element => {
          const style = selector => getComputedStyle(element.querySelector(selector));
          return {
            body: getComputedStyle(element).backgroundColor,
            input: style('.jm-input').backgroundColor,
            subtitle: style('.txn-modal-subtitle').color
          };
        });
        assert.equal(colors.body, expectedSurface[theme], `${theme}: phần thân modal phải theo bề mặt theme`);
        if (theme === 'dark') {
          assert.equal(colors.input, expectedSurface.dark);
          assert.equal(colors.subtitle, 'rgb(180, 192, 207)');
        }
      }
      await jarPage.setViewportSize({ width: 390, height: 430 });
      await jarPage.locator('.jm-input').first().focus();
      // The first frame after a resize still has the old layout; wait for it to settle.
      await expect.poll(async () => {
        const compactFooter = await jarPage.locator('.jar-dialog-footer').boundingBox();
        return Boolean(compactFooter && compactFooter.y >= 0 && compactFooter.y + compactFooter.height <= 430);
      }, { message: 'Các nút tạo Hũ phải còn truy cập được khi bàn phím thu hẹp viewport', timeout: 2000 }).toBe(true);
    } finally {
      await jarPage.close();
    }
  });
  await check('one account entry opens the accessible Settings Center and its profile', async () => {
    const settingsButton = page.locator('.user-chip');
    await settingsButton.click();
    const settingsDialog = page.getByRole('dialog', { name: 'Cài đặt' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.locator('.account-header-desc')).toHaveText('Ứng dụng');
    await expect(settingsDialog.locator('.settings-nav-group').nth(1).locator('p')).toHaveText('Ứng dụng');
    await expect(settingsDialog.getByRole('button', { name: 'Ngôn ngữ & tiền' })).toHaveAttribute('aria-current', 'page');
    for (const label of ['Hồ sơ', 'Đăng nhập & bảo mật', 'Dữ liệu & sao lưu', 'Giao diện', 'Thông báo', 'Hướng dẫn sử dụng', 'Giới thiệu', 'Đăng xuất']) {
      await expect(settingsDialog.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    const languageGroup = settingsDialog.getByRole('group', { name: 'Ngôn ngữ' });
    const currencyGroup = settingsDialog.getByRole('group', { name: 'Tiền hiển thị' });
    await expect(languageGroup.getByRole('button')).toHaveCount(3);
    await expect(currencyGroup.getByRole('button', { name: 'VND' })).toHaveAttribute('aria-pressed', 'true');
    // Đợt 16c: máy chủ có tỷ giá thì USD bật, kèm dòng tỷ giá và nguồn.
    await expect(currencyGroup.getByRole('button', { name: 'USD' })).toBeEnabled();
    await expect(settingsDialog.locator('.settings-info-note')).toContainText('1 USD = 25.000 VND');
    await expect(settingsDialog.locator('.settings-info-note')).toContainText('Nguồn: Tỷ giá kiểm thử');
    for (const [buttonName, locale, groupTitle] of [
      ['English', 'en', 'App'],
      ['简体中文', 'zh-CN', '应用'],
      ['Tiếng Việt', 'vi', 'Ứng dụng']
    ]) {
      await page.locator('.settings-center-dialog').getByRole('button', { name: buttonName, exact: true }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('.settings-center-dialog')).toHaveAccessibleName({ en: 'Settings', 'zh-CN': '设置', vi: 'Cài đặt' }[locale]);
      await expect(page.locator('.settings-center-dialog .account-header-desc')).toHaveText(groupTitle);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true,
        `${locale}: Settings không được tràn ngang`);
    }
    await settingsDialog.getByRole('button', { name: 'Giao diện', exact: true }).click();
    await expect(settingsDialog.locator('.account-header-desc')).toHaveText('Ứng dụng');
    const themeGroup = settingsDialog.getByRole('group', { name: 'Chọn giao diện' });
    await expect(themeGroup.getByRole('button')).toHaveCount(4);
    await themeGroup.getByRole('button', { name: 'Giao diện Tối' }).click();
    await expect(page.locator('html')).toHaveClass(/dark-theme/);
    await themeGroup.getByRole('button', { name: 'Giao diện Sáng' }).click();
    await expect(page.locator('html')).toHaveClass(/light-theme/);
    await settingsDialog.getByRole('button', { name: 'Dữ liệu & sao lưu' }).click();
    await expect(settingsDialog.locator('.account-header-desc')).toHaveText('Tài khoản');
    const downloadPromise = page.waitForEvent('download');
    await settingsDialog.getByRole('button', { name: /^Tải bản sao lưu/ }).click();
    const backupDownload = await downloadPromise;
    assert.match(backupDownload.suggestedFilename(), /^caltdhy_backup_\d{4}-\d{2}-\d{2}\.json$/);
    const backup = JSON.parse(fs.readFileSync(await backupDownload.path(), 'utf8'));
    assert.equal(backup.user.email, emailA);
    assert.ok(Array.isArray(backup.wallets) && Array.isArray(backup.budgets));
    await settingsDialog.getByRole('button', { name: 'Giới thiệu', exact: true }).click();
    await expect(settingsDialog.locator('.account-header-desc')).toHaveText('Hỗ trợ');
    await expect(settingsDialog.locator('.settings-about-brand')).toContainText(/Phiên bản \d+\.\d+/);
    // The guide opens directly: no page in between with a second "open" button.
    await settingsDialog.getByRole('button', { name: 'Hướng dẫn sử dụng', exact: true }).click();
    await expect(settingsDialog).toHaveCount(0);
    const guideDialog = page.getByRole('dialog', { name: 'Hướng dẫn sử dụng CaltDHy' });
    await expect(guideDialog).toBeVisible();
    await guideDialog.getByRole('button', { name: 'Đóng hướng dẫn' }).click();
    await settingsButton.click();
    await expect(settingsDialog.getByRole('button', { name: 'Ngôn ngữ & tiền' })).toHaveAttribute('aria-current', 'page');
    await settingsDialog.getByRole('button', { name: 'Đóng trung tâm cài đặt' }).click();
    await expect(settingsDialog).toHaveCount(0);
    await expect(settingsButton).toBeFocused();

    await settingsButton.click();
    const profileDialog = page.getByRole('dialog', { name: 'Cài đặt' });
    await profileDialog.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await expect(profileDialog.getByRole('button', { name: 'Hồ sơ', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(profileDialog.locator('.account-header-desc')).toHaveText('Tài khoản');
    const displayName = profileDialog.locator('#acc-display-name');
    await displayName.fill('Tên chưa lưu');
    await profileDialog.getByRole('button', { name: 'Đóng trung tâm cài đặt' }).click();
    await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeVisible();
    const overlayOpacity = await page.evaluate(() => {
      const alpha = selector => Number(getComputedStyle(document.querySelector(selector)).backgroundColor.match(/,\s*([\d.]+)\)$/)?.[1]);
      return {
        parent: alpha('.settings-center-overlay'),
        nested: alpha('.confirm-dialog-backdrop')
      };
    });
    assert.ok(overlayOpacity.nested < overlayOpacity.parent,
      'Lớp phủ xác nhận lồng nhau phải nhẹ hơn lớp phủ của Settings');
    await page.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }).click();
    await expect(profileDialog).toBeVisible();
    await profileDialog.getByRole('button', { name: 'Đóng trung tâm cài đặt' }).click();
    await page.getByRole('button', { name: 'Bỏ thay đổi' }).click();
    await expect(profileDialog).toHaveCount(0);
    await expect(page.locator('.user-chip-name')).toHaveText('Account Alpha');
  });
  await check('password strength, external Settings tab changes and Escape stay in sync', async () => {
    await page.locator('.user-chip').click();
    const dialog = page.getByRole('dialog', { name: 'Cài đặt' });
    await dialog.getByRole('button', { name: 'Đăng nhập & bảo mật', exact: true }).click();
    // The password form is folded into one row until it is asked for.
    const passwordRow = dialog.getByRole('button', { name: /^Mật khẩu/ });
    await expect(dialog.locator('#acc-new-password')).toHaveCount(0);
    await passwordRow.click();
    await expect(passwordRow).toHaveAttribute('aria-expanded', 'true');
    const newPassword = dialog.locator('#acc-new-password');
    await page.evaluate(() => {
      window.__keydownAdds = 0;
      window.__originalAddEventListener = window.addEventListener;
      window.addEventListener = function (type, ...args) {
        if (type === 'keydown') window.__keydownAdds += 1;
        return window.__originalAddEventListener.call(this, type, ...args);
      };
    });
    await newPassword.fill('Aa1!aaaaaa');
    await expect(dialog.locator('.account-strength-text')).toHaveText('Khá');
    await newPassword.fill('Aa1!aaaaaaaa');
    await expect(dialog.locator('.account-strength-text')).toHaveText('Mạnh');
    const keydownAdds = await page.evaluate(() => {
      const count = window.__keydownAdds;
      window.addEventListener = window.__originalAddEventListener;
      delete window.__originalAddEventListener;
      delete window.__keydownAdds;
      return count;
    });
    assert.equal(keydownAdds, 0, 'Gõ mật khẩu không được gắn lại listener Escape');
    await newPassword.fill('');
    await page.locator('.user-chip').evaluate((element) => element.click());
    await expect(dialog.getByRole('button', { name: 'Ngôn ngữ & tiền' })).toHaveAttribute('aria-current', 'page');
    await dialog.getByRole('button', { name: 'Đăng nhập & bảo mật', exact: true }).click();
    await passwordRow.click();
    await dialog.locator('#acc-new-password').fill('Aa1!aaaaaaaa');
    await dialog.locator('#acc-new-password').press('Escape');
    await expect(page.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeVisible();
    await page.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }).click();
    await dialog.locator('#acc-new-password').press('Escape');
    await page.getByRole('button', { name: 'Bỏ thay đổi' }).click();
    await expect(dialog).toHaveCount(0);
  });
  await check('logout synchronizes tabs and a late financial response cannot restore private data', async () => {
    const savedTheme = await page.evaluate(() => localStorage.getItem('caltdhy_theme'));
    let release;
    let intercepted;
    const waiting = new Promise(resolve => { intercepted = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    // The transaction list is requested as /api/spending?range=… (month window), so match the path
    // rather than the glob '**/api/spending', which ignores URLs that carry a query string.
    const transactionList = url => url.pathname === '/api/spending';
    await page.route(transactionList, async route => {
      intercepted(); await held;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true,
        data: [{ id: 'old', desc: 'ALPHA_PRIVATE_STALE', amount: 123, date: '2026-09-21', category: 'Private', type: 'income' }] }) }).catch(() => {});
    });
    await page.reload(); await waiting;
    await logout(page);
    assert.equal(await page.evaluate(() => localStorage.getItem('caltdhy_theme')), savedTheme);
    await expect(page.locator('html')).toHaveClass(new RegExp(`${savedTheme}-theme`));
    await second.waitForURL('**/login');
    release(); await page.unroute(transactionList);
    await page.goto('/spending'); await page.waitForURL('**/login');
    await expect(page.locator('body')).not.toContainText('ALPHA_PRIVATE_STALE');
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('ALPHA_PRIVATE_STALE')));
  });
  await check('switch account shows only the verified new account in both tabs', async () => {
    await signup(page, 'Account Beta', emailB);
    await second.goto('/spending');
    await expect(second.locator('.user-chip-name')).toHaveText('Account Beta');
    await expect(page.locator('body')).not.toContainText('ALPHA_PRIVATE_STALE');
  });
  await check('failed financial write stays unconfirmed; retries reuse the same idempotency key', async () => {
    await page.getByRole('button', { name: 'Thêm giao dịch', exact: true }).click();
    await page.locator('.txn-type-btn--income').click();
    await page.locator('#txn-amount-input').fill('123');
    await page.locator('#txn-desc-input').fill('NETWORK_MUST_NOT_FAKE_SUCCESS');
    const keys = [];
    await page.route('**/api/spending', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push(route.request().headers()['idempotency-key']);
      return route.abort('failed');
    });
    await page.locator('.txn-btn-submit').click();
    await expect(page.locator('[role=alert]').filter({ hasText: /Chưa xác nhận|kết nối/ })).toBeVisible();
    await expect(page.locator('#txn-amount-input')).toBeVisible();
    const userBefore = await backend('./models/User').findOne({ email: emailB });
    assert.equal(await backend('./models/Transaction').countDocuments({ userId: userBefore._id }), 0);
    await page.unroute('**/api/spending');
    await page.route('**/api/spending', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push(route.request().headers()['idempotency-key']);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.locator('.txn-btn-submit').click();
    await expect(page.locator('[role=alert]').filter({ hasText: /Chưa xác nhận|kết nối/ })).toBeVisible();
    await expect(page.locator('#txn-amount-input')).toBeVisible();
    assert.equal(await backend('./models/Transaction').countDocuments({ userId: userBefore._id }), 0);
    await page.unroute('**/api/spending');
    const sent = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/spending');
    await page.locator('.txn-btn-submit').click();
    keys.push((await sent).headers()['idempotency-key']);
    await expect(page.locator('#txn-amount-input')).toHaveCount(0);
    assert.equal(keys.length, 3); assert.equal(new Set(keys).size, 1);
    assert.equal(await backend('./models/Transaction').countDocuments({ userId: userBefore._id }), 1);
  });
  await check('a write whose answer never arrives stops waiting, and pressing save again records it once', async () => {
    const hungContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const hungPage = await hungContext.newPage();
    hungPage.on('pageerror', error => errors.push(error.message));
    const hungEmail = 'hung-' + crypto.randomUUID() + '@example.test';
    try {
      await signup(hungPage, 'Hung Network Audit', hungEmail);
      await hungPage.clock.install();
      await hungPage.getByRole('button', { name: 'Thêm giao dịch', exact: true }).click();
      await hungPage.locator('.txn-type-btn--income').click();
      await hungPage.locator('#txn-amount-input').fill('456');
      await hungPage.locator('#txn-desc-input').fill('HUNG_WRITE');
      const keys = [];
      await hungPage.route('**/api/spending', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        keys.push(route.request().headers()['idempotency-key']);
        // Máy chủ lưu xong nhưng câu trả lời của lần đầu không bao giờ tới nơi.
        const response = await route.fetch();
        if (keys.length > 1) await route.fulfill({ response });
      });
      const user = await backend('./models/User').findOne({ email: hungEmail });
      const saved = () => backend('./models/Transaction').countDocuments({ userId: user._id });
      const submit = hungPage.locator('.txn-btn-submit');
      await submit.click();
      await expect.poll(saved).toBe(1);
      await expect(submit).toBeDisabled();
      await hungPage.clock.fastForward(31000);
      await expect(hungPage.locator('[role=alert]').filter({ hasText: 'Chưa xác nhận được kết quả' })).toBeVisible();
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(hungPage.locator('#txn-amount-input')).toHaveCount(0);
      assert.equal(keys.length, 2); assert.equal(new Set(keys).size, 1);
      assert.equal(await saved(), 1);
    } finally { await hungContext.close(); }
  });
  await check('a server that cannot answer shows the connection screen and signs in by itself once it can', async () => {
    const lostContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const lostPage = await lostContext.newPage();
    lostPage.on('pageerror', error => errors.push(error.message));
    const target = '/spending/plan/recurring';
    let answer = null, asked = 0;
    try {
      await signup(lostPage, 'Connection Audit', 'lost-' + crypto.randomUUID() + '@example.test');
      await lostPage.evaluate(() => localStorage.setItem('caltdhy_money_keypad', 'off'));
      const reply = (status) => route => route.fulfill({ status, contentType: 'application/json', body: '{"success":false}' });
      await lostPage.route('**/api/auth/session', route => { asked += 1; return answer ? answer(route) : route.continue(); });
      await lostPage.clock.install();
      const heading = lostPage.getByRole('heading', { name: 'Chưa kết nối được' });
      // Lỗi nào khác 401 cũng chỉ là chưa hỏi được, không phải chưa đăng nhập.
      for (const failure of [reply(500), reply(429), route => route.abort('failed'), reply(503)]) {
        answer = failure;
        await lostPage.goto(target);
        await expect(heading).toBeVisible();
        assert.equal(new URL(lostPage.url()).pathname, target);
      }
      assert.equal(await lostPage.evaluate(() => localStorage.getItem('caltdhy_money_keypad')), 'off');
      // Tự thử thưa dần: 3 giây rồi 6 giây.
      for (const wait of [3000, 6000]) {
        const before = asked;
        await expect(lostPage.getByRole('button', { name: 'Thử lại' })).toBeEnabled();
        await lostPage.clock.runFor(wait - 500);
        assert.equal(asked, before, `Chưa tới ${wait} ms mà đã gọi lại`);
        await lostPage.clock.runFor(600);
        await expect.poll(() => asked).toBe(before + 1);
        await lostPage.clock.runFor(700);
      }
      // Có mạng lại thì thử ngay, và vào đúng trang đang mở dở.
      answer = null;
      await lostPage.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(lostPage.locator('.user-chip-name')).toHaveText('Connection Audit');
      assert.equal(new URL(lostPage.url()).pathname, target);
      // Trang công khai không bị chặn lại, và trả lời 401 thì vẫn ra trang đăng nhập.
      answer = reply(503);
      await lostPage.goto('/login');
      await expect(lostPage.locator('#loginForm')).toBeVisible();
      await expect(heading).toHaveCount(0);
      answer = reply(401);
      await lostPage.goto(target);
      await lostPage.waitForURL('**/login');
    } finally { await lostContext.close(); }
  });
  await check('a slow session check says that the server is starting up', async () => {
    const slowContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const slowPage = await slowContext.newPage();
    try {
      let held = 0;
      await slowPage.route('**/api/auth/session', () => { held += 1; });
      await slowPage.clock.install();
      await slowPage.goto('/spending/home');
      await expect.poll(() => held).toBe(1);
      const splash = slowPage.locator('.calt-boot-status');
      await expect(splash).toHaveText('Đang tải dữ liệu…');
      await slowPage.clock.fastForward(8100);
      await expect(splash).toContainText('Máy chủ đang khởi động');
      await slowPage.clock.fastForward(67000);
      await expect(slowPage.getByRole('heading', { name: 'Chưa kết nối được' })).toBeVisible();
    } finally { await slowContext.close(); }
  });
  await check('a session that ends mid-use says so and returns to the same page, signing out does not', async () => {
    const endedContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const endedPage = await endedContext.newPage();
    endedPage.on('pageerror', error => errors.push(error.message));
    const email = 'ended-' + crypto.randomUUID() + '@example.test';
    const target = '/spending/plan/recurring';
    const notice = endedPage.getByRole('status').filter({ hasText: 'Phiên đăng nhập đã hết hạn' });
    const at = path => endedPage.waitForURL(url => url.pathname + url.search === path);
    const loginHere = async () => {
      await endedPage.locator('#emailIn').fill(email);
      await endedPage.locator('#pwIn').fill(password);
      await endedPage.locator('#loginForm button[type=submit]').click();
    };
    try {
      await signup(endedPage, 'Ended Session Audit', email);
      const user = await backend('./models/User').findOne({ email });
      const endSession = async () => {
        await endedPage.goto(target);
        await endedPage.getByRole('button', { name: 'Thêm giao dịch', exact: true }).click();
        await endedPage.locator('#txn-amount-input').fill('5000');
        await backend('./models/AuthSession').updateMany({ userId: user._id }, { $set: { expiresAt: new Date(0) } });
        await endedPage.locator('.txn-btn-submit').click();
        await at('/login?expired=1');
        await expect(notice).toBeVisible();
      };
      await endSession();
      await loginHere();
      await at(target);
      await expect(endedPage.locator('.user-chip-name')).toHaveText('Ended Session Audit');
      await expect(endedPage.locator('.signature-login')).toHaveCount(0);

      // Quay về bằng Google/Facebook: trang tải lại từ đầu nhưng vẫn nhớ chỗ cũ.
      await endSession();
      const { csrfToken } = await (await endedContext.request.get('/api/auth/csrf')).json();
      const login = await endedContext.request.post('/api/auth/login', { headers: { 'X-CSRF-Token': csrfToken }, data: { email, password } });
      assert.equal(login.status(), 200);
      await endedPage.goto('/login?oauth=done');
      await at(target);
      await expect(endedPage.locator('.signature-login')).toHaveCount(0);

      // Tự đăng xuất: không có dòng hết hạn, và lần đăng nhập sau bắt đầu ở Trang chủ.
      await logout(endedPage);
      assert.equal(new URL(endedPage.url()).search, '');
      await expect(notice).toHaveCount(0);
      await loginHere();
      await at('/spending/home');
      await expect(endedPage.locator('.user-chip-name')).toHaveText('Ended Session Audit');
    } finally { await endedContext.close(); }
  });
  await check('an unknown address says so and leads back to the right place; old links still redirect', async () => {
    const strayContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const strayPage = await strayContext.newPage();
    strayPage.on('pageerror', error => errors.push(error.message));
    const heading = strayPage.getByRole('heading', { name: 'Trang này không có trong ví.' });
    try {
      for (const path of ['/khong-co-trang-nay', '/cu/xua.html']) {
        await strayPage.goto(path);
        await expect(heading).toBeVisible();
        assert.equal(new URL(strayPage.url()).pathname, path);
        await expect(strayPage).toHaveTitle('Không tìm thấy trang – CaltDHy');
      }
      await strayPage.getByRole('link', { name: 'Về trang giới thiệu' }).click();
      await strayPage.waitForURL(url => url.pathname === '/');
      for (const [from, to] of [['/index.html', '/'], ['/login.html', '/login'], ['/signup.html', '/signup'],
        ['/reset-password.html?x=1', '/reset-password?x=1']]) {
        await strayPage.goto(from);
        await strayPage.waitForURL(url => url.pathname + url.search === to);
      }
      await signup(strayPage, 'Stray Audit', 'stray-' + crypto.randomUUID() + '@example.test');
      for (const from of ['/spending.html', '/spending/khong-co', '/spending/plan/khong-co']) {
        await strayPage.goto(from);
        await strayPage.waitForURL(url => url.pathname === '/spending/home');
      }
      await strayPage.goto('/khong-co-trang-nay');
      await strayPage.getByRole('link', { name: 'Về Trang chủ' }).click();
      await strayPage.waitForURL('**/spending/home');
    } finally { await strayContext.close(); }
  });
  await check('the app builds each page once, after its data; a failed load and an empty account still show properly', async () => {
    const onceContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const oncePage = await onceContext.newPage();
    oncePage.on('pageerror', error => errors.push(error.message));
    const email = 'once-' + crypto.randomUUID() + '@example.test';
    const transactionList = url => url.pathname === '/api/spending';
    const greeting = oncePage.locator('.home-dashboard-greeting');
    let held = null;
    try {
      await signup(oncePage, 'Build Once Audit', email);
      await expect(greeting).toBeVisible();
      // Vào lại trong cùng trang: mã Trang chủ đã có sẵn nên một nhịp dựng thừa sẽ hiện ra ngay.
      await logout(oncePage);
      await oncePage.evaluate(() => {
        window.__homeBuilt = 0;
        new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
          if (node.nodeType === 1 && (node.matches('.home-dashboard-greeting') || node.querySelector('.home-dashboard-greeting'))) window.__homeBuilt += 1;
        }))).observe(document.body, { childList: true, subtree: true });
      });
      await oncePage.route(transactionList, route => { held = route; });
      await oncePage.locator('#emailIn').fill(email);
      await oncePage.locator('#pwIn').fill(password);
      await oncePage.locator('#loginForm button[type=submit]').click();
      await expect.poll(() => Boolean(held)).toBe(true);
      await expect(oncePage.locator('.user-chip-name')).toBeVisible();
      assert.equal(await oncePage.evaluate(() => window.__homeBuilt), 0, 'Trang chủ không được dựng khi sổ chưa tải');
      await held.continue();
      await oncePage.unroute(transactionList);
      await expect(greeting).toBeVisible();
      assert.equal(await oncePage.evaluate(() => window.__homeBuilt), 1);

      await oncePage.route(transactionList, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"success":false}' }));
      await oncePage.reload();
      const retry = oncePage.getByRole('main').getByRole('button', { name: /Thử lại|Tải lại/ });
      await expect(retry).toBeVisible();
      await expect(greeting).toHaveCount(0);
      await oncePage.unroute(transactionList);
      await retry.click();
      await expect(greeting).toBeVisible();
    } finally { await onceContext.close(); }
  });
  await check('a password reset stays on its message until the person moves on', async () => {
    const resetContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const resetPage = await resetContext.newPage();
    const long = 'Mật khẩu đã được đặt lại thành công! Vui lòng đăng nhập.';
    try {
      await resetPage.clock.install();
      await resetPage.route('**/api/auth/reset-password', route => route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, message: long }) }));
      await resetPage.goto('/reset-password?token=' + 'a'.repeat(64) + '&email=reset%40example.test');
      await resetPage.locator('#newPass').fill(password);
      await resetPage.locator('#confirmPass').fill(password);
      await resetPage.locator('#resetForm button[type=submit]').click();
      await expect(resetPage.locator('#resetSuccess')).toContainText(long);
      await resetPage.clock.fastForward(60000);
      await expect(resetPage.locator('#resetSuccess')).toBeVisible();
      await expect(resetPage.locator('#resetForm')).toHaveCount(0);
      await resetPage.getByRole('main').getByRole('link', { name: 'Đăng nhập' }).click();
      await resetPage.waitForURL('**/login');
    } finally { await resetContext.close(); }
  });
  await check('an expired reset link says so and sends a new one from the same page', async () => {
    const expiredContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const expiredPage = await expiredContext.newPage();
    let requested;
    try {
      await expiredPage.route('**/api/auth/reset-password', route => route.fulfill({ status: 400, contentType: 'application/json',
        body: JSON.stringify({ success: false, code: 'LINK_INVALID', message: 'Liên kết không hợp lệ hoặc đã hết hạn.' }) }));
      await expiredPage.route('**/api/auth/forgot-password', route => {
        requested = route.request().postDataJSON();
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' });
      });
      await expiredPage.goto('/reset-password?token=' + 'a'.repeat(64) + '&email=reset%40example.test');
      await expiredPage.locator('#newPass').fill(password);
      await expiredPage.locator('#confirmPass').fill(password);
      await expiredPage.locator('#resetForm button[type=submit]').click();
      await expect(expiredPage.locator('#linkExpired')).toContainText('Mật khẩu bạn vừa nhập chưa được lưu.');
      await expect(expiredPage.locator('#linkExpired')).toBeFocused();
      await expect(expiredPage.locator('#resetForm')).toHaveCount(0);
      await expiredPage.getByRole('button', { name: 'Gửi liên kết mới' }).click();
      await expect(expiredPage.locator('#resendSuccess')).toContainText('Nếu email này có tài khoản');
      assert.deepEqual(requested, { email: 'reset@example.test' });
    } finally { await expiredContext.close(); }
  });
  await check('expired session is rejected on reload before private pages render', async () => {
    const user = await backend('./models/User').findOne({ email: emailB });
    await backend('./models/AuthSession').updateMany({ userId: user._id }, { $set: { expiresAt: new Date(0) } });
    await page.reload(); await page.waitForURL('**/login');
    await expect(page.locator('.user-chip-name')).toHaveCount(0);
  });
  await check('signature login keeps moving during a slow request and returns errors to the form', async () => {
    let heldLogin;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/auth/login', route => { heldLogin = route; });
    try {
      await page.locator('#emailIn').fill(emailA);
      await page.locator('#pwIn').fill(password);
      await page.locator('#loginForm button[type=submit]').click();
      const overlay = page.locator('.signature-login');
      await expect(overlay).toBeVisible();
      await expect(overlay.locator('.signature-login__character')).toBeVisible();
      await expect(overlay.locator('.signature-login__drop')).toHaveCount(0);
      assert.equal(await overlay.evaluate(node => node.getAnimations({ subtree: true })
        .filter(animation => !(animation instanceof CSSTransition) && animation.playState === 'running').length), 0,
      'Giảm chuyển động: chuột và xu phải đứng yên');
      await page.waitForTimeout(2700);
      const readProgress = async () => Number((await overlay.locator('.signature-login__progress-caption strong')
        .textContent()).replace('%', ''));
      const first = await readProgress();
      await page.waitForTimeout(450);
      const second = await readProgress();
      assert.ok(first >= 70 && second > first, `Tiến độ chờ phải tăng: ${first}% → ${second}%`);
      await heldLogin.fulfill({ status: 401, contentType: 'application/json',
        body: '{"message":"Email hoặc mật khẩu không đúng."}' });
      await expect(page.locator('#formErr')).toContainText('Email hoặc mật khẩu không đúng.');
      await expect(overlay).toHaveCount(0);
      assert.ok(page.url().endsWith('/login'));
    } finally {
      if (heldLogin) await heldLogin.abort().catch(() => {});
      await page.unroute('**/api/auth/login');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
  });
  await check('a slow sign-in drops the welcome after 25 seconds, says why, and gives up after 75', async () => {
    const timeoutPage = await context.newPage();
    let heldLogin;
    try {
      await timeoutPage.clock.install();
      await timeoutPage.route('**/api/auth/login', route => { heldLogin = route; });
      await timeoutPage.goto('/login');
      await timeoutPage.locator('#emailIn').fill(emailA);
      await timeoutPage.locator('#pwIn').fill(password);
      await timeoutPage.locator('#loginForm button[type=submit]').click();
      await expect(timeoutPage.locator('.signature-login')).toBeVisible();
      await expect.poll(() => Boolean(heldLogin)).toBe(true);
      await timeoutPage.clock.fastForward(25010);
      await expect(timeoutPage.locator('.signature-login')).toHaveCount(0);
      await expect(timeoutPage.getByRole('status').filter({ hasText: 'Máy chủ đang khởi động' })).toBeVisible();
      await expect(timeoutPage.locator('#loginForm button[type=submit]')).toBeDisabled();
      await timeoutPage.clock.fastForward(50010);
      await expect(timeoutPage.locator('#formErr')).toContainText('Chưa xác nhận được kết quả');
      await expect(timeoutPage.getByText('Máy chủ đang khởi động')).toHaveCount(0);
      await expect(timeoutPage.locator('#loginForm button[type=submit]')).toBeEnabled();
      assert.ok(timeoutPage.url().endsWith('/login'));
    } finally {
      if (heldLogin) await heldLogin.abort().catch(() => {});
      await timeoutPage.close();
    }
  });
  await check('an unavailable login animation cannot block errors or a successful login', async () => {
    const fallbackContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const fallbackPage = await fallbackContext.newPage();
    const fallbackErrors = [];
    let blockedAnimations = 0;
    fallbackPage.on('pageerror', error => fallbackErrors.push(error.message));
    await fallbackPage.route('**/assets/SignatureLoginOverlay-*.js', route => {
      blockedAnimations += 1;
      return route.abort('failed');
    });
    try {
      await fallbackPage.goto('/login');
      await expect.poll(() => blockedAnimations).toBeGreaterThan(0);
      await fallbackPage.locator('#emailIn').fill(emailA);
      await fallbackPage.locator('#pwIn').fill('Incorrect-password-1234');
      await fallbackPage.locator('#loginForm button[type=submit]').click();
      await expect(fallbackPage.locator('#formErr')).toBeVisible();
      await expect(fallbackPage.locator('#loginForm button[type=submit]')).toBeEnabled();
      assert.ok(fallbackPage.url().endsWith('/login'));
      await fallbackPage.locator('#pwIn').fill(password);
      await fallbackPage.locator('#loginForm button[type=submit]').click();
      await fallbackPage.waitForURL('**/spending/home');
      await expect(fallbackPage.locator('.user-chip-name')).toBeVisible();
      await expect(fallbackPage.locator('.signature-login')).toHaveCount(0);
      assert.deepEqual(fallbackErrors, []);
    } finally { await fallbackContext.close(); }
  });
  await check('a stalled login animation cannot delay access indefinitely', async () => {
    const delayedContext = await browser.newContext({ baseURL, locale: 'vi-VN', serviceWorkers: 'block' });
    const delayedPage = await delayedContext.newPage();
    let heldAnimation;
    await delayedPage.route('**/assets/SignatureLoginOverlay-*.js', route => { heldAnimation = route; });
    try {
      await delayedPage.goto('/login', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => Boolean(heldAnimation)).toBe(true);
      await delayedPage.locator('#emailIn').fill(emailA);
      await delayedPage.locator('#pwIn').fill(password);
      await delayedPage.locator('#loginForm button[type=submit]').click();
      await delayedPage.waitForURL('**/spending/home', { waitUntil: 'domcontentloaded' });
      await expect(delayedPage.locator('.user-chip-name')).toBeVisible();
      await expect(delayedPage.locator('.signature-login')).toHaveCount(0);
    } finally {
      if (heldAnimation) await heldAnimation.abort().catch(() => {});
      await delayedContext.close();
    }
  });
  await check('network failure cannot create a local authenticated session', async () => {
    await page.route('**/api/auth/login', route => route.abort('failed'));
    await page.locator('#emailIn').fill(emailA);
    await page.locator('#pwIn').fill(password);
    await page.locator('#loginForm button[type=submit]').click();
    await expect(page.locator('#formErr')).toBeVisible();
    assert.ok(page.url().endsWith('/login'));
    await expect(page.locator('.user-chip-name')).toHaveCount(0);
    await page.unroute('**/api/auth/login');
  });
  await check('malformed login success cannot authorize a protected page', async () => {
    await page.route('**/api/auth/login', route => route.fulfill({ status: 200,
      contentType: 'application/json', body: '{"success":true}' }));
    await page.locator('#loginForm button[type=submit]').click();
    await expect(page.locator('#formErr')).toBeVisible();
    assert.ok(page.url().endsWith('/login'));
    await expect(page.locator('.user-chip-name')).toHaveCount(0);
    await page.unroute('**/api/auth/login');
  });
  await check('offline logout locks both tabs and remains locked after reload until deliberate login', async () => {
    await page.evaluate(() => {
      window.__signatureShownAt = null;
      window.__signatureArrivalAt = null;
      new MutationObserver(() => {
        const overlay = document.querySelector('.signature-login');
        if (overlay && window.__signatureShownAt === null) window.__signatureShownAt = performance.now();
        if (overlay?.classList.contains('is-arriving') && window.__signatureArrivalAt === null) {
          window.__signatureArrivalAt = performance.now();
        }
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.locator('#loginForm button[type=submit]').click();
    await expect(page.locator('.signature-login')).toBeVisible();
    await page.waitForURL('**/spending/home');
    await expect(page.locator('.signature-login')).toHaveCount(0);
    assert.ok(await page.evaluate(() => window.__signatureArrivalAt !== null),
      'Ví phải khoá lại và bay về logo trước khi overlay đóng');
    assert.ok(await page.evaluate(() => window.__signatureArrivalAt - window.__signatureShownAt >= 880),
      'Even a fast desktop login must show the first coin landing in the wallet before the flight');
    await expect(page.locator('.user-chip-name')).toHaveText('Account Alpha');
    await second.goto('/spending');
    await expect(second.locator('.user-chip-name')).toHaveText('Account Alpha');
    await context.route('**/api/auth/logout', route => route.abort('failed'));
    await logout(page);
    await second.waitForURL('**/login');
    const user = await backend('./models/User').findOne({ email: emailA });
    assert.ok(await backend('./models/AuthSession').countDocuments({ userId: user._id, expiresAt: { $gt: new Date() } }));
    await page.goto('/spending');
    await page.waitForURL('**/login');
    await expect(page.locator('.user-chip-name')).toHaveCount(0);
    assert.equal(await page.evaluate(() => localStorage.getItem('caltdhy_logout_pending')), '1');
    await context.unroute('**/api/auth/logout');
    await page.locator('#emailIn').fill(emailB);
    await page.locator('#pwIn').fill(password);
    await page.locator('#loginForm button[type=submit]').click();
    await page.waitForURL('**/spending/home');
    await expect(page.locator('.user-chip-name')).toHaveText('Account Beta');
    assert.equal(await page.evaluate(() => localStorage.getItem('caltdhy_logout_pending')), null);
  });
  await check('oversized turnover shows exact range notice across all four themes', async () => {
    const user = await backend('./models/User').findOne({ email: emailB });
    const wallet = await backend('./models/Wallet').findOne({ userId: user._id, archived: false });
    await backend('./models/Transaction').insertMany(['income', 'expense', 'income', 'expense'].map((type, index) => ({
      userId: user._id, walletId: wallet._id, type, amount: index < 2 ? Number.MAX_SAFE_INTEGER : 2,
      category: 'Precision test', date: '2026-09-22', desc: 'Exact turnover fixture'
    })));
    const total = BigInt(Number.MAX_SAFE_INTEGER) * 2n + 4n + 123n;
    const formatted = new Intl.NumberFormat('vi-VN', {
      style: 'currency', currency: 'VND', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0
    }).format(total);
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      await page.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
      await page.reload();
      const notice = page.getByTestId('money-range-notice');
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(formatted);
      await expect(page.locator('.user-chip')).toBeVisible();
    }
  });
  await check('mobile navigation remains reachable, touch-friendly, and free of fake currencies', async () => {
    const mobileContext = await browser.newContext({ baseURL, locale: 'vi-VN', viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    const mobileErrors = [];
    const mobileScriptRequests = [];
    const mobileEmail = 'mobile-' + crypto.randomUUID() + '@example.test';
    await mobilePage.addInitScript(() => {
      const NativeMutationObserver = window.MutationObserver;
      window.__localizationObserverStarts = 0;
      window.MutationObserver = class extends NativeMutationObserver {
        observe(...args) {
          window.__localizationObserverStarts += 1;
          return super.observe(...args);
        }
      };
    });
    mobilePage.on('pageerror', error => mobileErrors.push(error.message));
    mobilePage.on('request', request => {
      if (request.resourceType() === 'script') mobileScriptRequests.push(request.url());
    });
    await signup(mobilePage, 'Mobile Account', mobileEmail);
    const mobileUser = await backend('./models/User').findOne({ email: mobileEmail });
    assert.equal(await backend('./models/Budget').countDocuments({ userId: mobileUser._id }), 0,
      'Tài khoản mới không được tự gán ngân sách mẫu như dữ liệu thật');
    const mobileWallet = await backend('./models/Wallet').findOne({ userId: mobileUser._id, archived: false });
    const fixtureNow = new Date();
    const fixtureMonth = `${fixtureNow.getFullYear()}-${String(fixtureNow.getMonth() + 1).padStart(2, '0')}`;
    const previousMonthDate = new Date(fixtureNow.getFullYear(), fixtureNow.getMonth() - 1, 1);
    const previousMonth = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const fixtureDate = `${fixtureMonth}-02`;
    await backend('./models/Budget').create({
      userId: mobileUser._id, category: 'Ăn uống', limit: 100000, month: fixtureMonth
    });
    await backend('./models/Budget').create({
      userId: mobileUser._id, category: 'Ăn uống', limit: 200000, month: previousMonth
    });
    await backend('./models/Transaction').insertMany([
      {
        userId: mobileUser._id, walletId: mobileWallet._id, type: 'expense', amount: 150000, fee: 0,
        category: 'Ăn uống', date: fixtureDate, desc: 'Kiểm thử vượt hạn mức'
      },
      {
        userId: mobileUser._id, walletId: mobileWallet._id, type: 'expense', amount: 250000, fee: 10000,
        category: 'Dịch vụ', date: fixtureDate, desc: 'Thanh toán định kỳ: Internet'
      }
    ]);

    // Nút "Gợi ý" ở hàng tiêu đề đã bỏ hẳn (đợt 11, 7e): không còn nút hay thẻ gợi ý nào.
    await expect(mobilePage.getByRole('button', { name: /^Gợi ý cho/ })).toHaveCount(0);
    await expect(mobilePage.locator('#contextual-section-guide, [data-guide-slot]')).toHaveCount(0);

    const primaryNav = mobilePage.getByRole('navigation', { name: 'Điều hướng chính trên thiết bị di động' });
    await expect(primaryNav).toBeVisible();
    await expect(mobilePage.locator('.app-sidebar-nav')).toBeHidden();
    const primaryItems = primaryNav.getByRole('button');
    // 4 destinations + the centred add-transaction button (7b).
    await expect(primaryItems).toHaveCount(5);
    await expect(primaryNav.getByRole('button', { name: 'Thêm giao dịch', exact: true })).toHaveCount(1);
    for (const item of await primaryItems.all()) {
      const box = await item.boundingBox();
      assert.ok(box && box.height >= 44, 'Mỗi mục điều hướng mobile phải cao ít nhất 44px');
    }
    await mobilePage.reload();
    await expect(mobilePage.locator('.txn-item')).toHaveCount(2);
    await expect(mobilePage.locator('.home-txns-view-all-btn')).toBeVisible();

    await primaryNav.getByRole('button', { name: 'Kế hoạch' }).click();
    await mobilePage.waitForURL('**/spending/plan/overview');
    // Trang con mở từ sidebar trượt (☰), dùng chung cho mọi khu vực.
    const menuButton = mobilePage.getByRole('button', { name: 'Mở menu' });
    const mobileDrawer = mobilePage.getByRole('dialog', { name: 'Menu' });
    const openMobilePage = async (name) => {
      await menuButton.click();
      await mobileDrawer.getByRole('button', { name, exact: true }).click();
      await expect(mobileDrawer).toHaveCount(0);
    };
    await expect(menuButton).toBeVisible();
    await mobilePage.locator('.plan-btn-create-primary').evaluate((button) => button.scrollIntoView({ block: 'center' }));
    const planCreateIsTouchable = await mobilePage.locator('.plan-btn-create-primary').evaluate((button) => {
      const box = button.getBoundingClientRect();
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('button') === button;
    });
    assert.equal(planCreateIsTouchable, true, 'Thanh đầu trang không được đè lên nút tạo kế hoạch');
    await mobilePage.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
    const planBottomIsReachable = await mobilePage.evaluate(() => {
      const last = document.querySelector('.plan-overview-container')?.lastElementChild?.getBoundingClientRect();
      const nav = document.querySelector('.mobile-primary-nav')?.getBoundingClientRect();
      return Boolean(last && nav && last.bottom <= nav.top);
    });
    assert.equal(planBottomIsReachable, true, 'Nội dung cuối kế hoạch phải ở trên thanh điều hướng đáy');
    await openMobilePage('Ngân sách');
    await mobilePage.waitForURL('**/spending/plan/budgets');
    await expect(mobilePage.getByRole('heading', { name: 'Ngân sách', exact: true })).toBeVisible();
    await expect(mobilePage).toHaveTitle('Kế hoạch · Ngân sách – CaltDHy');
    await mobilePage.reload();
    await expect(mobilePage.getByRole('heading', { name: 'Ngân sách', exact: true })).toBeVisible();
    await expect(mobilePage.locator('.bdash-row.is-over')).toHaveCount(1);
    await expect(mobilePage.locator('.bdash-row.is-over')).toContainText(/Vượt 50\.000\s*₫/);
    await expect(mobilePage.locator('.bdash-row__alert')).toHaveAttribute('aria-label', /50\.000\s*₫/);
    // Spending without a limit is listed separately instead of disappearing.
    await expect(mobilePage.locator('.bdash-row--unset')).toContainText('Dịch vụ');
    assert.ok(!mobileScriptRequests.some((url) => /AnalyticsView-.*\.js/.test(url)),
      'Analytics/Chart.js không được tải trước khi người dùng mở Phân tích');
    assert.equal(await mobilePage.evaluate(() => window.__localizationObserverStarts), 0,
      'Locale vi không được khởi chạy MutationObserver dịch DOM legacy');
    await mobilePage.getByRole('button', { name: 'Sửa hạn mức', exact: true }).click();
    const mobileBudgetDialog = mobilePage.getByRole('dialog', { name: 'Hạn mức ngân sách' });
    await expect(mobileBudgetDialog).toBeVisible();
    // The phone bottom sheet slides in; measure it once it has settled.
    await mobileBudgetDialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const mobileBudgetBox = await mobileBudgetDialog.boundingBox();
    assert.ok(mobileBudgetBox && Math.abs(mobileBudgetBox.x + mobileBudgetBox.width / 2 - 195) < 2,
      'Modal ngân sách phải căn giữa trên mobile');
    assert.ok(mobileBudgetBox.y >= 0 && mobileBudgetBox.y + mobileBudgetBox.height <= 844,
      'Modal ngân sách phải nằm trọn trong viewport mobile');
    await mobilePage.keyboard.press('Escape');
    await expect(mobileBudgetDialog).toHaveCount(0);

    // Month titles read "Tháng 10, 2026" (UX audit X-03).
    const monthName = (month) => `Tháng ${Number(month.slice(5))}, ${month.slice(0, 4)}`;
    const shiftMonth = (month, delta) => {
      const date = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + delta, 1);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    };
    const monthLabel = mobilePage.locator('.month-name-text');
    const previousLine = mobilePage.locator('.bdash-hero__previous-text');
    // Switching to a closed month never flashes a skeleton: its limits are
    // prefetched, or the month on screen stays whole until they arrive.
    await mobilePage.getByRole('button', { name: 'Xem tháng trước' }).click();
    await expect(monthLabel).toHaveText(monthName(previousMonth));
    await expect(mobilePage.locator('.bdash-hero__limit-value')).toContainText(/200\.000\s*₫/);
    await expect(mobilePage.locator('.bdash-hero.is-skeleton')).toHaveCount(0);
    await mobilePage.getByRole('button', { name: 'Xem tháng sau' }).click();
    await expect(mobilePage.locator('.bdash-row.is-over')).toHaveCount(1);
    await expect(mobilePage.locator('.bdash-hero__limit-value')).toContainText(/100\.000\s*₫/);
    // A month still loading keeps the shown month on screen with a spinner, and
    // its late answer cannot replace the month the person went back to.
    const nextMonth = shiftMonth(fixtureMonth, 1);
    const farMonth = shiftMonth(fixtureMonth, 2);
    // Its "month before" line; that line drops the year when it is this year ("Tháng 11 vượt …").
    const previousLineName = (month) => month.slice(0, 4) === String(new Date().getFullYear()) ? `Tháng ${Number(month.slice(5))}` : monthName(month);
    const shownByNextMonth = new RegExp(`^${previousLineName(fixtureMonth)} `, 'i');
    let releaseStaleBudget;
    const staleBudgetGate = new Promise((resolve) => { releaseStaleBudget = resolve; });
    const gatedMonth = (url) => url.pathname === '/api/spending/budget' && url.searchParams.get('month') === farMonth;
    await mobilePage.route(gatedMonth, async (route) => {
      await staleBudgetGate;
      await route.continue();
    });
    await mobilePage.getByRole('button', { name: 'Xem tháng sau' }).click();
    await expect(monthLabel).toHaveText(monthName(nextMonth));
    await expect(previousLine).toContainText(shownByNextMonth);
    await mobilePage.getByRole('button', { name: 'Xem tháng sau' }).click();
    await expect(monthLabel).toHaveText(monthName(farMonth));
    await expect(mobilePage.locator('.month-icon.is-loading')).toHaveCount(1);
    await expect(mobilePage.locator('.bdash-hero.is-skeleton')).toHaveCount(0);
    await expect(previousLine).toContainText(shownByNextMonth);
    await mobilePage.getByRole('button', { name: 'Xem tháng trước' }).click();
    await expect(monthLabel).toHaveText(monthName(nextMonth));
    await expect(mobilePage.locator('.month-icon.is-loading')).toHaveCount(0);
    const staleResponse = mobilePage.waitForResponse((response) => response.url().includes(`month=${farMonth}`));
    releaseStaleBudget();
    await staleResponse;
    await mobilePage.waitForTimeout(200);
    await expect(monthLabel).toHaveText(monthName(nextMonth));
    await expect(previousLine).toContainText(shownByNextMonth);
    await mobilePage.unroute(gatedMonth);
    // The selected month is shared with Analytics: return to this month first.
    await mobilePage.getByRole('button', { name: 'Về tháng này', exact: true }).click();
    await expect(monthLabel).toHaveText(monthName(fixtureMonth));
    await primaryNav.getByRole('button', { name: 'Phân tích' }).click();
    await mobilePage.waitForURL('**/spending/analytics/overview');
    await expect(mobilePage.locator('#analytics-overview')).toBeVisible();
    // Điện thoại cuộn nối tiếp: 4 ô số → Chi tiêu → Dòng tiền, còn Báo cáo và Lịch sử là hai hàng bấm ở cuối.
    await expect(mobilePage.locator('#analytics-spending')).toBeVisible();
    await expect(mobilePage.locator('#analytics-cashflow')).toBeVisible();
    await expect(mobilePage.locator('#analytics-reports')).toHaveCount(0);
    await mobilePage.locator('.analytics-more').getByRole('button', { name: 'Báo cáo', exact: true }).click();
    await mobilePage.waitForURL('**/spending/analytics/reports');
    await expect(mobilePage.locator('#analytics-reports')).toBeVisible();
    await openMobilePage('Chi tiêu');
    await mobilePage.waitForURL('**/spending/analytics/spending');
    await expect(mobilePage.locator('#analytics-spending')).toBeVisible();
    await expect(mobilePage.locator('#analytics-overview, #analytics-cashflow, #analytics-reports')).toHaveCount(0);
    await expect(mobilePage).toHaveTitle('Phân tích · Chi tiêu – CaltDHy');
    await mobilePage.locator('.analytics-cat-item-row').filter({ hasText: 'Dịch vụ' }).click();
    await mobilePage.waitForURL(/\/spending\/analytics\/transactions\?from=/);
    await expect(mobilePage.locator('.transaction-ledger-row')).toHaveCount(1);
    await expect(mobilePage.locator('.transaction-ledger-table')).toBeVisible();
    // The row keeps two quick filters (period, type); the rest live in the "Bộ lọc" sheet and show as chips.
    const historyFilter = (name) => mobilePage.locator('.transaction-filter-dropdown').filter({
      has: mobilePage.locator('.transaction-filter-label', { hasText: name })
    });
    const openHistoryFilters = async () => {
      await expect(mobilePage.locator('.transaction-filter-controls')).toBeVisible();
    };
    await expect(mobilePage.locator('.transaction-applied-chip', { hasText: 'Dịch vụ' })).toBeVisible();
    await openHistoryFilters();
    await mobilePage.locator('.transaction-filter-toggle').click();
    const categorySheet = mobilePage.getByTestId('history-filter-sheet');
    await expect(categorySheet.getByRole('button', { name: 'Dịch vụ', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await categorySheet.locator('.transaction-sheet-apply').click();
    await expect(categorySheet).toHaveCount(0);
    await openMobilePage('Chi tiêu');
    await mobilePage.waitForURL('**/spending/analytics/spending');
    await openMobilePage('Dòng tiền');
    await mobilePage.waitForURL('**/spending/analytics/cash-flow');
    const cashFlowPanel = mobilePage.locator('#analytics-cashflow');
    await expect(cashFlowPanel.locator('.trend-week-nav__range')).toHaveText(/Ngày 1–7\//);
    await expect(cashFlowPanel.getByTestId('cashflow-chart')).toHaveAttribute('data-series', 'expense');
    const chartLayout = await cashFlowPanel.evaluate((panel) => {
      const buttons = [...panel.querySelectorAll('[data-testid="cashflow-period-trigger"], [data-testid="cashflow-display-trigger"]')];
      return {
        pageOverflows: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        modesFit: buttons.every((button) => button.getBoundingClientRect().right <= panel.getBoundingClientRect().right),
        weekButtonWidths: [...panel.querySelectorAll('.trend-week-nav__button')]
          .map((button) => button.getBoundingClientRect().width),
      };
    });
    assert.equal(chartLayout.pageOverflows, false, 'Biểu đồ không được gây tràn ngang trang mobile');
    assert.equal(chartLayout.modesFit, true, 'Hai nút điều khiển phải hiện đầy đủ');
    assert.ok(chartLayout.weekButtonWidths.every((width) => width >= 44),
      'Nút đổi khoảng ngày phải có vùng chạm tối thiểu 44px');
    await cashFlowPanel.getByRole('button', { name: 'Khoảng ngày sau' }).click();
    await expect(cashFlowPanel.locator('.trend-week-nav__range')).toHaveText(/Ngày 8–14\//);
    await expect(cashFlowPanel.locator('.cashflow-chart--empty')).toBeVisible();
    await cashFlowPanel.getByRole('button', { name: 'Khoảng ngày trước' }).click();
    await expect(cashFlowPanel.getByTestId('cashflow-chart')).toBeVisible();
    const periodTrigger = cashFlowPanel.getByTestId('cashflow-period-trigger');
    await periodTrigger.click();
    await mobilePage.getByTestId('cashflow-popover').locator('input[type=radio][value="3months"]').locator('..').click();
    await mobilePage.keyboard.press('Escape');
    await expect(cashFlowPanel.getByTestId('cashflow-chart')).toBeVisible();
    await periodTrigger.click();
    await mobilePage.getByTestId('cashflow-popover').locator('input[type=radio][value="6months"]').locator('..').click();
    await mobilePage.keyboard.press('Escape');
    await expect(cashFlowPanel.getByTestId('cashflow-chart')).toBeVisible();
    await periodTrigger.click();
    await mobilePage.getByTestId('cashflow-popover').locator('input[type=radio][value="daily"]').locator('..').click();
    await mobilePage.keyboard.press('Escape');
    await expect(cashFlowPanel.locator('.trend-week-nav__range')).toHaveText(/Ngày 1–7\//);
    const displayTrigger = cashFlowPanel.getByTestId('cashflow-display-trigger');
    await displayTrigger.click();
    const recurringToggle = mobilePage.getByTestId('cashflow-recurring-input');
    await expect(recurringToggle).toBeChecked();
    await recurringToggle.uncheck();
    await expect.poll(async () => (await (await mobileContext.request.get('/api/auth/session')).json())
      .user.preferences.cashFlow?.lastUsed?.excludeRecurring).toBe(true);
    await mobilePage.keyboard.press('Escape');
    await mobilePage.reload();
    await displayTrigger.click();
    await expect(recurringToggle).not.toBeChecked();
    await mobilePage.keyboard.press('Escape');
    await logout(mobilePage);
    await mobilePage.locator('#emailIn').fill(mobileEmail);
    await mobilePage.locator('#pwIn').fill(password);
    await mobilePage.locator('#loginForm button[type=submit]').click();
    await mobilePage.waitForURL('**/spending/home');
    await mobilePage.goto('/spending/analytics/cash-flow');
    await displayTrigger.click();
    await expect(recurringToggle).not.toBeChecked();
    await recurringToggle.check();
    await expect.poll(async () => (await (await mobileContext.request.get('/api/auth/session')).json())
      .user.preferences.cashFlow?.lastUsed?.excludeRecurring).toBe(false);
    await mobilePage.route('**/api/auth/preferences', route => route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, message: 'Temporary preference failure' })
    }), { times: 1 });
    await recurringToggle.uncheck();
    await expect(recurringToggle).toBeChecked();
    await expect(recurringToggle).toBeEnabled();
    const recurringErrorToast = mobilePage.locator('.toast-item--error');
    await expect(recurringErrorToast).toContainText('Ứng dụng đang gặp sự cố. Vui lòng thử lại sau.');
    await expect(recurringErrorToast).not.toContainText('Temporary preference failure');
    await mobilePage.unroute('**/api/auth/preferences');
    // Đóng tấm chọn trước khi đo: lúc nó mở, toast nằm ở đầu màn hình.
    await mobilePage.keyboard.press('Escape');
    await expect(mobilePage.getByTestId('cashflow-popover')).toHaveCount(0);
    const [toastBox, mobileNavBox] = await Promise.all([recurringErrorToast.boundingBox(), primaryNav.boundingBox()]);
    assert.ok(toastBox && mobileNavBox && toastBox.y + toastBox.height <= mobileNavBox.y,
      'Toast mobile phải nằm phía trên thanh điều hướng');
    // Báo lỗi không tự tắt nên che nút phía sau: đóng nó như người dùng.
    await recurringErrorToast.locator('.toast-item__close-btn').click();
    await expect(recurringErrorToast).toHaveCount(0);
    // Toast còn lại trượt xuống dưới con trỏ và đang dừng đồng hồ: đưa chuột ra thì nó phải tự tắt.
    await mobilePage.mouse.move(0, 0);
    await expect(mobilePage.locator('.toast-item')).toHaveCount(0, { timeout: 12000 });
    await mobilePage.getByTestId('cashflow-top-day').first().click();
    const dayDrawer = mobilePage.getByRole('dialog', { name: /Giao dịch ngày/ });
    await expect(dayDrawer).toBeVisible();
    await expect(dayDrawer.locator('.day-drawer-summary strong')).toContainText(/410\.000/);
    await expect(dayDrawer.locator('.transaction-inspection-row')).toHaveCount(2);
    await dayDrawer.getByRole('button', { name: 'Tôi đã dự tính ngày này' }).click();
    await expect(dayDrawer.getByRole('button', { name: 'Bỏ đánh dấu ngày dự kiến' })).toBeVisible();
    await dayDrawer.getByRole('button', { name: 'Xem đầy đủ trong lịch sử' }).click();
    await mobilePage.waitForURL(/\/spending\/analytics\/transactions\?date=/);
    await expect(mobilePage.getByRole('heading', { name: 'Lịch sử giao dịch' })).toBeVisible();
    await menuButton.click();
    await expect(mobileDrawer.locator('[aria-current="page"]')).toHaveText(['Lịch sử giao dịch']);
    await mobilePage.keyboard.press('Escape');
    await expect(mobileDrawer).toHaveCount(0);
    await expect(mobilePage.locator('.transaction-ledger-row')).toHaveCount(2);
    await openHistoryFilters();
    await mobilePage.locator('.transaction-filter-toggle').click();
    const historySheet = mobilePage.getByTestId('history-filter-sheet');
    const recurringHistoryFilter = historySheet.getByRole('switch', { name: 'Ẩn khoản định kỳ' });
    await recurringHistoryFilter.check();
    await expect(recurringHistoryFilter).toBeChecked();
    await historySheet.locator('.transaction-sheet-apply').click();
    await expect(mobilePage.locator('.transaction-applied-chip', { hasText: 'Ẩn khoản định kỳ' })).toBeVisible();
    await mobilePage.getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await expect(mobilePage.locator('.transaction-applied-chip')).toHaveCount(0);
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      await mobilePage.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
      await mobilePage.reload();
      await expect(mobilePage.locator('html')).toHaveClass(new RegExp(`${theme}-theme`));
      await openHistoryFilters();
      const periodFilter = historyFilter('Thời gian');
      await periodFilter.locator('.transaction-filter-trigger').click();
      await mobilePage.getByRole('option', { name: 'Tùy chọn ngày' }).click();
      await expect(mobilePage.locator('.transaction-filter-custom-dates .calt-date-input')).toHaveCount(2);
      const typeFilter = historyFilter('Loại');
      const typeTrigger = typeFilter.locator('.transaction-filter-trigger');
      await typeTrigger.click();
      await expect(mobilePage.getByRole('listbox')).toBeVisible();
      const styles = await mobilePage.locator('.transaction-history').evaluate((history) => {
        const trigger = history.querySelector('.transaction-filter-trigger[aria-expanded="true"]');
        const menu = document.querySelector('.transaction-filter-menu');
        const icon = history.querySelector('.txn-item__icon svg');
        const swatch = document.createElement('span');
        swatch.style.backgroundColor = 'var(--menu-bg)';
        history.append(swatch);
        const surfaceBackground = getComputedStyle(swatch).backgroundColor;
        swatch.remove();
        return {
          menuBackground: getComputedStyle(menu).backgroundColor,
          surfaceBackground,
          menuBorderRadius: getComputedStyle(menu.closest('.calt-sheet') || menu).borderRadius,
          triggerExpanded: trigger?.getAttribute('aria-expanded'),
          iconFill: icon?.getAttribute('fill'),
          clearIconFill: history.querySelector('.transaction-history-clear svg')?.getAttribute('fill'),
          clearRadius: getComputedStyle(history.querySelector('.transaction-history-clear')).borderRadius,
          pageOverflows: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        };
      });
      assert.equal(styles.triggerExpanded, 'true', `${theme}: menu tự vẽ đang mở`);
      assert.notEqual(styles.menuBorderRadius, '0px', `${theme}: menu phải bo góc`);
      assert.equal(styles.iconFill, 'none', `${theme}: icon giao dịch là nét rỗng`);
      assert.equal(styles.clearIconFill, 'none', `${theme}: icon xóa bộ lọc là nét rỗng`);
      assert.ok(styles.clearRadius !== '0px', `${theme}: nút xóa bộ lọc phải bo góc`);
      assert.equal(styles.pageOverflows, false, `${theme}: lịch sử không được tràn ngang`);
      assert.equal(styles.menuBackground, styles.surfaceBackground, `${theme}: menu cần màu nền theo theme`);
      await mobilePage.getByRole('option', { selected: true }).press('Escape');
      await expect(mobilePage.getByRole('listbox')).toHaveCount(0);
      await expect(typeTrigger).toBeFocused();
    }
    await mobilePage.getByPlaceholder('Tìm mô tả hoặc danh mục').fill('Internet');
    await expect(mobilePage.locator('.transaction-ledger-row')).toHaveCount(1);
    await openHistoryFilters();
    await mobilePage.getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await expect(mobilePage.locator('.transaction-ledger-row')).toHaveCount(2);
    await openMobilePage('Dòng tiền');
    await mobilePage.waitForURL('**/spending/analytics/cash-flow');
    await openMobilePage('Chi tiêu');
    await mobilePage.waitForURL('**/spending/analytics/spending');
    await openMobilePage('Dòng tiền');
    await mobilePage.waitForURL('**/spending/analytics/cash-flow');
    await expect(mobilePage.getByTestId('cashflow-display-trigger')).toBeEnabled();
    await openMobilePage('Chi tiêu');
    await mobilePage.waitForURL('**/spending/analytics/spending');
    await primaryNav.getByRole('button', { name: 'Hũ' }).click();
    await mobilePage.waitForURL('**/spending/jars');
    await expect(mobilePage.locator('.tb-page-title')).toHaveText('Hũ tiết kiệm');
    await expect(mobilePage.getByText('Bạn chưa có hũ tiết kiệm')).toBeVisible();
    const emptyJarsDomCount = await mobilePage.locator('.jars-page-root *').count();
    assert.ok(emptyJarsDomCount < 80, `Hũ rỗng không được dựng dashboard nặng (${emptyJarsDomCount} node)`);

    await mobilePage.goBack();
    await mobilePage.waitForURL('**/spending/analytics/spending');
    await expect(mobilePage.locator('#analytics-spending')).toBeVisible();
    await expect(mobilePage.locator('.tb-page-title')).toHaveText('Chi tiêu');
    await mobilePage.goForward();
    await mobilePage.waitForURL('**/spending/jars');
    await expect(mobilePage.getByText('Bạn chưa có hũ tiết kiệm')).toBeVisible();

    await backend('./models/Jar').insertMany(Array.from({ length: 20 }, (_, index) => ({
      userId: mobileUser._id,
      name: `Hũ kiểm thử ${String(index + 1).padStart(2, '0')}`,
      category: 'Mục tiêu kiểm thử',
      target: 1000000 + index,
      current: 1000 * index,
      color: '#5356F1'
    })));
    await mobilePage.reload();
    await expect(mobilePage.locator('#jars-section-list')).toBeVisible();
    await expect(mobilePage.locator('.jar-premium-card')).toHaveCount(12);
    await expect(mobilePage.getByRole('navigation', { name: 'Phân trang danh sách hũ' })).toBeVisible();
    const fullJarsDomCount = await mobilePage.locator('.jars-page-root *').count();
    assert.ok(fullJarsDomCount < 800, `Trang đầu 20 hũ vượt DOM budget (${fullJarsDomCount} node)`);
    console.log(`METRIC mobile DOM: empty jars=${emptyJarsDomCount}; 20 jars page 1=${fullJarsDomCount}`);
    await mobilePage.getByRole('button', { name: 'Trang hũ sau' }).click();
    await expect(mobilePage.locator('.jar-premium-card')).toHaveCount(8);
    await expect(mobilePage.getByRole('button', { name: 'Trang hũ 2' })).toHaveAttribute('aria-current', 'page');
    await mobilePage.locator('.jars-history-trigger-btn').click();
    await mobilePage.waitForURL('**/spending/jars?drawer=history');
    await expect(mobilePage.locator('#jar-history-drawer')).toBeVisible();
    await mobilePage.keyboard.press('Escape');
    await expect(mobilePage.locator('#jar-history-drawer')).toBeHidden();

    const hasHorizontalOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(hasHorizontalOverflow, false, 'Trang mobile không được tràn ngang');

    await mobilePage.setViewportSize({ width: 1440, height: 1000 });
    await mobilePage.goto('/spending/plan/overview');
    for (const [menuName, dialogName, overlaySelector] of [
      [/Ví \/ Tài khoản/, 'Thêm ví / tài khoản mới', '.txn-modal-backdrop'],
      [/Ngân sách/, 'Hạn mức ngân sách', '.modal-backdrop-overlay'],
      [/Khoản định kỳ/, 'Thêm khoản định kỳ', '.txn-modal-backdrop'],
    ]) {
      await mobilePage.getByRole('button', { name: 'Lập kế hoạch tài chính' }).click();
      await mobilePage.getByRole('menuitem', { name: menuName }).click();
      const dialog = mobilePage.getByRole('dialog', { name: dialogName });
      await expect(dialog).toBeVisible();
      await mobilePage.waitForTimeout(260);
      const box = await dialog.boundingBox();
      assert.ok(box && Math.abs(box.x + box.width / 2 - 720) < 2 && Math.abs(box.y + box.height / 2 - 500) < 2,
        `${dialogName}: modal phải căn giữa viewport desktop (${JSON.stringify(box)})`);
      const coversChrome = await mobilePage.evaluate((selector) => {
        const overlay = document.querySelector(selector);
        const rect = overlay?.getBoundingClientRect();
        return Boolean(rect && rect.left === 0 && rect.top === 0 && rect.right >= innerWidth && rect.bottom >= innerHeight
          && overlay.contains(document.elementFromPoint(20, 20))
          && overlay.contains(document.elementFromPoint(20, innerHeight / 2)));
      }, overlaySelector);
      assert.ok(coversChrome, `${dialogName}: backdrop phải phủ cả header và sidebar`);
      await mobilePage.mouse.click(8, 8);
      await expect(dialog).toHaveCount(0);
    }
    await backend('./models/Wallet').create({
      userId: mobileUser._id, name: 'Archive target', type: 'cash', initialBalance: 0, isDefault: false
    });
    await mobilePage.goto('/spending/plan/wallets');
    const targetWalletCard = mobilePage.locator('.wallet-row').filter({ hasText: 'Archive target' });
    await expect(targetWalletCard).toBeVisible();
    await targetWalletCard.getByRole('button', { name: 'Tùy chọn ví Archive target' }).click();
    await mobilePage.getByRole('menuitem', { name: 'Lưu trữ / Đóng ví' }).click();
    const archiveDialog = mobilePage.getByRole('dialog', { name: 'Lưu trữ & Đóng ví' });
    await expect(archiveDialog).toBeVisible();
    const archiveBox = await archiveDialog.boundingBox();
    assert.ok(archiveBox && Math.abs(archiveBox.x + archiveBox.width / 2 - 720) < 2
      && Math.abs(archiveBox.y + archiveBox.height / 2 - 500) < 2,
    'Modal lưu trữ ví phải căn giữa viewport desktop');
    await archiveDialog.getByRole('button', { name: 'Đóng cửa sổ' }).click();
    await expect(archiveDialog).toHaveCount(0);

    let walletDeleteIntercepted = false;
    let releaseWalletDelete;
    const walletDeleteGate = new Promise((resolve) => { releaseWalletDelete = resolve; });
    await mobilePage.route((url) => url.pathname.startsWith('/api/wallets/'), async (route) => {
      if (route.request().method() === 'DELETE') {
        walletDeleteIntercepted = true;
        await walletDeleteGate;
      }
      await route.continue();
    });
    await targetWalletCard.getByRole('button', { name: 'Tùy chọn ví Archive target' }).click();
    await mobilePage.getByRole('menuitem', { name: 'Xóa vĩnh viễn' }).click();
    const deleteWalletDialog = mobilePage.getByRole('dialog', { name: 'Xóa ví / tài khoản' });
    await deleteWalletDialog.getByRole('button', { name: 'Xóa ví' }).click();
    try {
      await expect(deleteWalletDialog.getByRole('button', { name: 'Đang xử lý…' })).toBeDisabled();
      await expect(deleteWalletDialog.getByRole('button', { name: 'Hủy' })).toBeDisabled();
      await expect.poll(() => walletDeleteIntercepted, { message: 'Yêu cầu xóa ví phải được giữ lại trong kiểm thử loading' }).toBe(true);
      await expect(targetWalletCard).toHaveClass(/is-deleting/);
      await expect(targetWalletCard).toHaveCSS('opacity', '0.4');
      await expect(targetWalletCard).toHaveCSS('pointer-events', 'none');
      await mobilePage.keyboard.press('Escape');
      await expect(deleteWalletDialog).toBeVisible();
      await mobilePage.mouse.click(8, 8);
      await expect(deleteWalletDialog).toBeVisible();
    } finally {
      releaseWalletDelete();
    }
    await expect(deleteWalletDialog.locator('.confirm-dialog-error')).toContainText('Số dư ví không đủ');
    await expect(deleteWalletDialog.getByRole('button', { name: 'Hủy' })).toBeEnabled();
    await expect(targetWalletCard).not.toHaveClass(/is-deleting/);
    await deleteWalletDialog.getByRole('button', { name: 'Hủy' }).click();
    await expect(deleteWalletDialog).toHaveCount(0);
    // Desktop (đợt 11, NAV-05): mỗi mục menu là một màn hình; riêng "Tóm tắt thu chi" giữ trang
    // cuộn đầy đủ, URL và aria-current đứng yên ở mục đó khi cuộn. Đợt 13b: phần sáng chuyển sang
    // mục của khối đang xem (is-in-view), "Tóm tắt thu chi" mờ đi (is-shadowed); màn hình riêng không đổi.
    // Bấm Chi tiêu/Dòng tiền/Báo cáo khi đang ở trang Tóm tắt thì trượt tới khối; ở nơi khác thì mở màn hình.
    await mobilePage.goto('/spending/analytics/cash-flow');
    await expect(mobilePage.locator('#analytics-overview')).toBeVisible();
    await expect(mobilePage.locator('#analytics-cashflow')).toBeVisible();
    await expect(mobilePage.locator('#analytics-spending, #analytics-reports')).toHaveCount(0);
    await expect(mobilePage.locator('.analytics-kpi-grid')).toHaveCount(0);
    // Nhóm sidebar mặc định thu gọn trên máy tính: bấm tiêu đề để ghim mở trước khi kiểm tra mục con.
    const analyticsGroupToggle = mobilePage.locator('.sidebar-group-toggle', { hasText: 'Phân tích' });
    if (await analyticsGroupToggle.getAttribute('aria-expanded') !== 'true') await analyticsGroupToggle.click();
    await expect(mobilePage.getByRole('button', { name: 'Dòng tiền', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(mobilePage.locator('.sidebar-nav-item.is-in-view')).toHaveCount(0);
    const desktopReportsNav = mobilePage.getByRole('button', { name: 'Báo cáo', exact: true });
    await desktopReportsNav.click();
    await mobilePage.waitForURL('**/spending/analytics/reports');
    await expect(desktopReportsNav).toHaveAttribute('aria-current', 'page');
    await expect(mobilePage).toHaveTitle('Phân tích · Báo cáo – CaltDHy');
    await expect(mobilePage.locator('#analytics-reports')).toBeVisible();
    await expect(mobilePage.locator('#analytics-cashflow, #analytics-spending')).toHaveCount(0);
    await mobilePage.getByRole('button', { name: 'Tóm tắt thu chi', exact: true }).click();
    await mobilePage.waitForURL('**/spending/analytics/overview');
    for (const sectionId of ['analytics-overview', 'analytics-spending', 'analytics-cashflow', 'analytics-reports']) {
      await expect(mobilePage.locator(`#${sectionId}`)).toBeVisible();
    }
    const desktopOverviewNav = mobilePage.getByRole('button', { name: 'Tóm tắt thu chi', exact: true });
    const desktopCashFlowNav = mobilePage.getByRole('button', { name: 'Dòng tiền', exact: true });
    await mobilePage.waitForTimeout(700);
    // Đầu trang (tiêu đề + 4 ô số): chỉ "Tóm tắt thu chi" sáng.
    await expect(mobilePage.locator('.sidebar-nav-item.is-in-view')).toHaveCount(0);
    await expect(desktopOverviewNav).not.toHaveClass(/(^|\s)is-shadowed(\s|$)/);
    // Đợt 13c: ở trang Tóm tắt, bấm "Dòng tiền" trượt tới khối (không mở màn hình riêng)
    // và đưa focus vào tiêu đề khối.
    await desktopCashFlowNav.click();
    await expect(desktopCashFlowNav).toHaveClass(/(^|\s)is-in-view(\s|$)/);
    await expect(mobilePage.locator('#analytics-cashflow h2')).toBeFocused();
    await expect(mobilePage.locator('#analytics-spending')).toBeVisible();
    await expect(mobilePage.locator('.sidebar-nav-item.is-in-view')).toHaveCount(1);
    await expect(desktopOverviewNav).toHaveAttribute('aria-current', 'page');
    await expect(desktopOverviewNav).toHaveClass(/(^|\s)is-shadowed(\s|$)/);
    await expect(desktopCashFlowNav).not.toHaveAttribute('aria-current', 'page');
    await expect(desktopReportsNav).not.toHaveAttribute('aria-current', 'page');
    await expect(mobilePage).toHaveURL(/\/spending\/analytics\/overview$/);
    // Chạm đáy trang → khối cuối ("Báo cáo") sáng phụ, trang hiện tại vẫn là Tóm tắt.
    await mobilePage.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' }));
    await expect(desktopReportsNav).toHaveClass(/(^|\s)is-in-view(\s|$)/);
    await expect(desktopCashFlowNav).not.toHaveClass(/(^|\s)is-in-view(\s|$)/);
    await expect(desktopOverviewNav).toHaveClass(/(^|\s)is-shadowed(\s|$)/);
    await expect(desktopOverviewNav).toHaveAttribute('aria-current', 'page');
    await expect(desktopReportsNav).not.toHaveAttribute('aria-current', 'page');
    await expect(mobilePage).toHaveURL(/\/spending\/analytics\/overview$/);
    await mobilePage.getByTestId('cashflow-display-trigger').click();
    await mobilePage.getByTestId('cashflow-recurring-input').uncheck();
    await expect(mobilePage.getByTestId('cashflow-recurring-input')).not.toBeChecked();
    await mobilePage.keyboard.press('Escape');

    await mobilePage.goto('/spending/jars/list');
    await mobilePage.waitForURL('**/spending/jars');
    await expect(mobilePage.locator('#jars-section-list')).toBeVisible();
    await expect(mobilePage.locator('.jars-hero-heading')).toHaveText('Hũ tiết kiệm');
    await expect(mobilePage.locator('.jar-premium-card')).toHaveCount(12);
    await expect(mobilePage.locator('button.sidebar-nav-item.active')).toHaveText('Hũ tiết kiệm');
    await mobilePage.locator('.jars-history-trigger-btn').click();
    await mobilePage.waitForURL('**/spending/jars?drawer=history');
    await expect(mobilePage.locator('#jar-history-drawer h1')).toHaveText('Lịch sử nạp/rút');
    assert.equal(await mobilePage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false,
      'Drawer desktop Lịch sử nạp/rút không được tràn ngang');
    await mobilePage.keyboard.press('Escape');
    await expect(mobilePage.locator('#jar-history-drawer')).toBeHidden();

    const themeVisuals = new Map();
    for (const theme of ['dark', 'cream', 'green', 'light']) {
      await mobilePage.evaluate(value => localStorage.setItem('caltdhy_theme', value), theme);
      await mobilePage.goto('/spending/plan/budgets');
      const overdueRow = mobilePage.locator('.bdash-row.is-over');
      await expect(overdueRow).toHaveCount(1);
      await expect(overdueRow).toContainText(/Vượt 50\.000\s*₫/);
      const visual = await overdueRow.evaluate((row) => {
        const alert = row.querySelector('.bdash-row__alert');
        const icon = alert?.querySelector('svg');
        const progress = row.querySelector('.bdash-bar__fill.tone-over');
        return {
          alertColor: alert ? getComputedStyle(alert).color : null,
          backgroundImage: getComputedStyle(row).backgroundImage,
          animationName: getComputedStyle(row).animationName,
          iconFill: icon ? getComputedStyle(icon).fill : null,
          progressImage: progress ? getComputedStyle(progress).backgroundImage : null
        };
      });
      assert.notEqual(visual.backgroundImage, 'none', `${theme}: dòng vượt hạn mức cần nền cảnh báo`);
      assert.notEqual(visual.progressImage, 'none', `${theme}: tiến độ vượt hạn mức phải tách riêng phần vượt`);
      assert.equal(visual.animationName, 'none', `${theme}: cảnh báo không được nhấp nháy`);
      assert.equal(visual.iconFill, 'none', `${theme}: icon cảnh báo phải là nét rỗng`);
      themeVisuals.set(theme, visual.alertColor);
      await mobilePage.getByRole('button', { name: 'Xem tháng trước' }).click();
      // A closed month is a result, not an alarm: no per-row "overdue" badge, a
      // "closed" chip in the header, and rows are read-only (not edit buttons).
      const closedRow = mobilePage.locator('.bdash-rows .bdash-row');
      await expect(closedRow).toHaveCount(1);
      await expect(closedRow).not.toHaveClass(/(^|\s)is-over(\s|$)/);
      await expect(closedRow).toContainText(/Dư /);
      await expect(mobilePage.locator('.bdash-period-badge')).toHaveCount(0);
      await expect(mobilePage.locator('.bdash-closed')).toHaveText('Đã đóng kỳ');
      await expect(mobilePage.locator('button.bdash-row')).toHaveCount(0);
    }
    assert.ok(new Set(themeVisuals.values()).size >= 3, 'Cảnh báo phải được hiệu chỉnh theo bốn theme');

    await mobilePage.setViewportSize({ width: 390, height: 844 });
    const mobileSettingsButton = mobilePage.locator('.user-chip');
    await mobileSettingsButton.click();
    const mobileSettingsDialog = mobilePage.locator('.settings-center-dialog');
    await expect(mobileSettingsDialog).toBeVisible();
    await expect(mobileSettingsDialog).toHaveAccessibleName('Cài đặt');
    await expect(mobileSettingsDialog.locator('.settings-nav-list .settings-nav-item')).toHaveCount(10);
    const mobileSettingsBox = await mobileSettingsDialog.boundingBox();
    assert.ok(mobileSettingsBox && mobileSettingsBox.width >= 389 && mobileSettingsBox.height >= 843,
      'Settings Center phải chiếm toàn màn hình trên mobile');
    const mobileCurrencyRow = mobileSettingsDialog.getByRole('button', { name: /^Tiền hiển thị/ });
    await expect(mobileCurrencyRow).toContainText('VND');
    await mobileCurrencyRow.click();
    const mobileCurrencyGroup = mobilePage.getByRole('group', { name: 'Tiền hiển thị' });
    await expect(mobileCurrencyGroup.getByRole('button', { name: 'VND' })).toHaveAttribute('aria-pressed', 'true');
    await expect(mobileCurrencyGroup.getByRole('button', { name: 'USD' })).toBeEnabled();
    await expect(mobileCurrencyGroup.getByRole('button')).toHaveCount(2);
    await expect(mobilePage.locator('.settings-choice-sheet .settings-info-note')).toContainText('1 USD = 25.000 VND');
    await mobileCurrencyGroup.getByRole('button', { name: 'VND' }).click();
    await expect(mobileCurrencyGroup).toHaveCount(0);
    await expect(mobileCurrencyRow).toBeFocused();
    await expect(mobileSettingsDialog).toHaveAccessibleName('Cài đặt');
    await expect(mobileSettingsDialog.locator('.settings-center-content')).toBeHidden();
    await mobileSettingsDialog.locator('.settings-user-summary').click();
    await expect(mobilePage.getByRole('dialog', { name: 'Hồ sơ' })).toBeVisible();
    await expect(mobileSettingsDialog.getByRole('heading', { name: 'Hồ sơ', exact: true })).toBeVisible();
    await mobileSettingsDialog.getByRole('button', { name: 'Đóng trung tâm cài đặt' }).click();
    await expect(mobileSettingsDialog).toHaveCount(0);
    await expect(mobileSettingsButton).toBeFocused();
    await expect(mobilePage.locator('.blimit-dialog')).toHaveCount(0);

    const localizedRoutes = [
      ['/spending/home', 'Dashboard', '首页'],
      ['/spending/plan/wallets', 'Plan · Wallets & Accounts', '计划 · 钱包与账户'],
      ['/spending/plan/budgets', 'Plan · Budgets', '计划 · 预算'],
      ['/spending/plan/recurring', 'Plan · Recurring items', '计划 · 周期项目'],
      ['/spending/analytics/overview', 'Analytics · Summary', '分析 · 收支概要'],
      ['/spending/jars', 'Savings jars', '储蓄罐']
    ];
    for (const [locale, column, homeLabel, transactionLabel] of [
      ['en', 1, 'Dashboard', 'Add transaction'],
      ['zh-CN', 2, '首页', '添加交易']
    ]) {
      await mobilePage.evaluate(value => localStorage.setItem('caltdhy_lang', value), locale);
      for (const [path, englishTitle, chineseTitle] of localizedRoutes) {
        await mobilePage.goto(path);
        await expect(mobilePage.locator('html')).toHaveAttribute('lang', locale);
        await expect(mobilePage).toHaveTitle(`${column === 1 ? englishTitle : chineseTitle} – CaltDHy`);
        await expect(mobilePage.locator('.mobile-primary-nav')).toContainText(homeLabel);
        if (path === '/spending/plan/budgets') {
          await expect(mobilePage.locator('.bdash-card__title')).toHaveText(
            locale === 'en' ? 'Categories' : '分类');
          await mobilePage.getByRole('button', { name: locale === 'en' ? 'View previous month' : '查看上个月' }).click();
          await expect(mobilePage.locator('.bdash-closed')).toHaveText(
            locale === 'en' ? 'Period closed' : '周期已关闭');
        }
        assert.equal(await mobilePage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false,
          `${locale} ${path}: nội dung không được tràn ngang trên mobile`);
      }
      await mobilePage.goto('/spending/home');
      await mobilePage.locator('.mobile-primary-nav__add').click();
      await expect(mobilePage.getByRole('dialog', { name: transactionLabel })).toBeVisible();
      await mobilePage.locator('.txn-modal-close-btn').click();
    }
    const observerStartsBeforeVietnamese = await mobilePage.evaluate(() => window.__localizationObserverStarts);
    await mobilePage.locator('.user-chip').click();
    await mobilePage.getByRole('button', { name: /^语言/ }).click();
    await mobilePage.getByRole('button', { name: 'Tiếng Việt', exact: true }).click();
    await expect(mobilePage.locator('html')).toHaveAttribute('lang', 'vi');
    await expect(mobilePage.locator('.mobile-primary-nav')).toContainText('Trang chủ');
    assert.equal(await mobilePage.evaluate(() => window.__localizationObserverStarts), observerStartsBeforeVietnamese,
      'Chuyển về tiếng Việt phải khôi phục văn bản mà không khởi chạy observer mới');
    await mobilePage.getByRole('button', { name: 'Đóng trung tâm cài đặt' }).click();
    await expect(mobilePage.locator('.settings-center-dialog')).toHaveCount(0);
    await mobilePage.locator('.home-txns-view-all-btn').click();
    await mobilePage.waitForURL('**/spending/analytics/transactions');
    await expect(mobilePage.locator('.transaction-ledger-table')).toBeVisible();
    assert.deepEqual(mobileErrors, []);
    await mobileContext.close();
  });
  assert.deepEqual(errors, []);
  console.log('PASS ' + passed + ' browser security scenarios; no unhandled browser errors.');
  await context.close();
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await mongoose.disconnect();
  if (db) await db.stop();
});
