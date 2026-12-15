'use strict';
// Màn Jerry chào: tài khoản vừa tạo trả lời 3 câu, app chia sẵn hạn mức tháng rồi vào Trang chủ.
//   npm run build --prefix frontEnd-react && node tests/welcome-wallet-browser.cjs
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { startUiFixtureServer } = require('./ui-fixture-server.cjs');

const checks = [];
const check = (name, run) => checks.push([name, run]);

async function visit(browser, { width = 390, height = 844, touch = true, lang = 'vi', reducedMotion = 'reduce', path = '/spending/home', ...account } = {}) {
  const server = await startUiFixtureServer({ welcome: true, ...account });
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch, serviceWorkers: 'block', locale: 'vi-VN', reducedMotion,
  });
  await context.addInitScript((value) => localStorage.setItem('caltdhy_lang', value), lang);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.url + path);
  const jerry = page.locator('.jerry');
  return {
    server, page, jerry, errors,
    db: server.db,
    button: (name) => jerry.getByRole('button', { name, exact: true }),
    at: (step) => expect(jerry).toHaveAttribute('data-step', step),
    feels: (mood) => expect(jerry).toHaveAttribute('data-mood', mood),
    async press(keys) { for (const key of keys) await jerry.locator('.jerry-keys').getByRole('button', { name: key, exact: true }).click(); },
    async done() {
      assert.deepEqual(errors, []);
      await context.close();
      await server.close();
    },
  };
}

// Tới câu chia ngăn với thu nhập 12tr, nhà 3tr, để dành 8 xu (1,6tr).
async function reachPockets(v) {
  await v.button('Bắt đầu').click();
  await v.press(['1', '2', '000', '000']);
  await v.button('Tiếp').click();
  await v.press(['3', '000', '000']);
  await v.button('Tiếp').click();
  for (let i = 0; i < 8; i += 1) await v.button('Bỏ thêm một xu vào hũ').click();
  await v.button('Tiếp').click();
  await v.at('pockets');
}

check('a new account is greeted, gets its limits and jar, and lands on Home once', async (browser) => {
  const v = await visit(browser);
  await expect(v.jerry.getByRole('heading', { name: 'Xin chào, tui là Jerry!' })).toBeFocused();
  await reachPockets(v);
  await v.button('Đóng ví và lưu hạn mức').click();
  await v.at('done');
  await expect(v.jerry.getByRole('heading', { name: 'Xong rồi, ví có 7 ngăn!' })).toBeVisible();
  assert.deepEqual(v.db.budgets, {
    'Housing & Bills': 3000000, 'Food & Dining': 3600000, Transportation: 1000000, Shopping: 800000,
    Entertainment: 800000, 'Health & Beauty': 400000, 'Other Expense': 800000,
  });
  assert.equal(Object.values(v.db.budgets).reduce((sum, limit) => sum + limit, 1600000), 12000000);
  assert.equal(v.db.jars.length, 1);
  assert.equal(v.db.jars[0].name, 'Quỹ dự phòng');
  assert.equal(v.db.jars[0].target, 31200000);
  assert.equal(v.db.user.preferences.welcomePending, false);

  await v.button('Vào Trang chủ').click();
  await expect(v.jerry).toHaveCount(0);
  await expect(v.page.locator('.home-onboarding__step.is-done')).toContainText('Đặt hạn mức tháng');
  await v.page.reload();
  await expect(v.page.locator('.home-onboarding')).toBeVisible();
  await expect(v.jerry).toHaveCount(0);
  await v.done();
});

check('Jerry reacts to housing over 30% and 50%, and refuses to share nothing', async (browser) => {
  const v = await visit(browser);
  await v.button('Bắt đầu').click();
  await expect(v.button('Tiếp')).toBeDisabled();
  await v.press(['1', '0', '000', '000']);
  await v.button('Tiếp').click();
  await v.press(['3', '000', '000']);
  await v.feels('calm');
  await v.press(['Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', '4', '000', '000']);
  await v.feels('sad');
  await v.press(['Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', 'Xóa một số', '6', '000', '000']);
  await v.feels('down');
  await expect(v.button('Tiếp')).toBeEnabled();
  await v.press(['0']);
  await expect(v.jerry.getByText('Không còn xu để chia')).toBeVisible();
  await expect(v.button('Tiếp')).toBeDisabled();
  await v.done();
});

check('the jar and the pockets can be dragged, and coins never appear from nowhere', async (browser) => {
  const v = await visit(browser, { touch: false });
  await v.button('Bắt đầu').click();
  await v.press(['1', '2', '000', '000']);
  await v.button('Tiếp').click();
  await v.button('Tiếp').click();
  const jar = await v.jerry.locator('.jerry-jar').boundingBox();
  const x = jar.x + jar.width / 2;
  await v.page.mouse.move(x, jar.y + jar.height * 0.95);
  await v.page.mouse.down();
  await v.page.mouse.move(x, jar.y + jar.height * 0.7, { steps: 6 });
  await v.page.mouse.up();
  const saved = await v.jerry.locator('.jerry-coin--jar').count();
  assert.ok(saved >= 4 && saved <= 12, `jar has ${saved} coins`);
  await v.button('Tiếp').click();

  const coins = () => v.jerry.locator('.jerry-coin--pocket').count();
  const total = await coins();
  const food = v.jerry.locator('.jerry-pocket').filter({ hasText: 'Ăn uống' });
  const box = await food.boundingBox();
  await v.page.mouse.move(box.x + 200, box.y + box.height - 10);
  await v.page.mouse.down();
  await v.page.mouse.move(box.x + 120, box.y + box.height - 10, { steps: 6 });
  await v.page.mouse.up();
  const after = await coins();
  assert.ok(after < total);
  await expect(v.jerry.getByText(/chưa xếp vào ngăn nào/)).toBeVisible();
  // Kéo quá tay cũng chỉ lấy lại được số xu còn dư.
  const ride = await v.jerry.locator('.jerry-pocket').filter({ hasText: 'Di chuyển' }).boundingBox();
  await v.page.mouse.move(ride.x + 20, ride.y + ride.height - 10);
  await v.page.mouse.down();
  await v.page.mouse.move(ride.x + 330, ride.y + ride.height - 10, { steps: 10 });
  await v.page.mouse.up();
  assert.equal(await coins(), total);
  await v.done();
});

check('a failed save reopens the wallet with everything in it, and a retry makes one jar only', async (browser) => {
  const v = await visit(browser);
  await reachPockets(v);
  // Hũ được tạo trên server nhưng câu trả lời bị mất giữa đường.
  let lost = 0;
  await v.page.route('**/api/jars', async (route) => {
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost += 1;
    await route.fetch();
    return route.abort();
  });
  await v.button('Đóng ví và lưu hạn mức').click();
  await v.at('pockets');
  await expect(v.jerry.getByRole('alert')).toBeVisible();
  await expect(v.jerry.locator('.jerry-pocket').filter({ hasText: 'Ăn uống' })).toContainText('3.600.000');
  assert.equal(v.db.user.preferences.welcomePending, true);

  await v.button('Đóng ví và lưu hạn mức').click();
  await v.at('done');
  assert.equal(v.db.jars.length, 1);

  // Quay lại bớt tiền để dành rồi đóng ví lần nữa: sửa hũ cũ, không thêm hũ mới.
  await v.button('Quay lại').click();
  await v.button('Quay lại').click();
  await v.button('Lấy bớt một xu ra khỏi hũ').click();
  await v.button('Tiếp').click();
  await v.button('Đóng ví và lưu hạn mức').click();
  await v.at('done');
  assert.equal(v.db.jars.length, 1);
  assert.equal(v.db.jars[0].target, 3 * (12000000 - 1400000));
  await v.done();
});

check('someone who already keeps an emergency fund gets no second one', async (browser) => {
  const v = await visit(browser);
  v.db.jars = [{ _id: 'mine', name: 'Quỹ dự phòng', target: 50000000, current: 2000000, history: [] }];
  await v.page.reload();
  await reachPockets(v);
  await v.button('Đóng ví và lưu hạn mức').click();
  await v.at('done');
  assert.deepEqual(v.db.jars.map((jar) => [jar._id, jar.target, jar.current]), [['mine', 50000000, 2000000]]);
  assert.equal(v.db.budgets['Housing & Bills'], 3000000);
  await v.done();
});

check('"Để sau" skips for good, and step 2 on Home brings Jerry back at question 1', async (browser) => {
  const v = await visit(browser);
  await v.button('Để sau').click();
  await expect(v.jerry).toHaveCount(0);
  await expect.poll(() => v.db.user.preferences.welcomePending).toBe(false);
  await v.page.reload();
  const step = v.page.locator('.home-onboarding__row').filter({ hasText: 'Đặt hạn mức tháng' });
  await expect(step).toBeVisible();
  await expect(v.jerry).toHaveCount(0);
  await step.click();
  await v.at('income');
  await v.page.keyboard.press('Escape');
  await expect(v.jerry).toHaveCount(0);
  await expect(step).toBeFocused();
  await v.done();
});

check('accounts without the flag, or with limits already set, are left alone', async (browser) => {
  const old = await visit(browser, { welcome: false });
  await expect(old.page.locator('.home-dashboard-grid')).toBeVisible();
  await expect(old.jerry).toHaveCount(0);
  await old.done();

  const v = await visit(browser, { path: '/login' });
  v.db.budgets = { 'Food & Dining': 2000000 };
  await v.page.goto(`${v.server.url}/spending/home`);
  await expect(v.page.locator('.home-dashboard-grid')).toBeVisible();
  await v.page.waitForTimeout(400);
  await expect(v.jerry).toHaveCount(0);
  await v.done();
});

check('desktop: type and press Enter, sliders answer the keyboard, Escape goes back one step', async (browser) => {
  const v = await visit(browser, { width: 1280, height: 800, touch: false });
  await v.button('Bắt đầu').click();
  const income = v.jerry.getByRole('textbox', { name: 'Thu nhập mỗi tháng' });
  await expect(income).toBeFocused();
  await income.pressSequentially('15000000');
  await expect(income).toHaveValue('15.000.000');
  await income.press('Enter');
  const housing = v.jerry.getByRole('textbox', { name: 'Tiền nhà và hóa đơn mỗi tháng' });
  await expect(housing).toBeFocused();
  await housing.pressSequentially('4500000');
  await housing.press('Enter');
  await v.at('saving');
  const jar = v.jerry.getByRole('slider', { name: 'Tiền cất vào hũ mỗi tháng' });
  await jar.focus();
  for (let i = 0; i < 3; i += 1) await jar.press('ArrowRight');
  await v.feels('glad');
  await expect(jar).toHaveAttribute('aria-valuetext', /1\.500\.000/);
  await v.page.keyboard.press('Escape');
  await v.at('housing');
  await expect(housing).toHaveValue('4.500.000');
  await v.done();
});

check('signing up runs straight from the coin rain into Jerry, then into the app logo', async (browser) => {
  const v = await visit(browser, { path: '/signup', signedOut: true, reducedMotion: 'no-preference' });
  await v.page.locator('input[autocomplete="name"]').fill('Minh Anh');
  await v.page.locator('input[type="email"]').fill('minh@example.test');
  await v.page.locator('input[type="password"]').fill('Synthetic-password-1234');
  await v.page.locator('form button[type="submit"]').click();
  await expect(v.page.locator('.signature-login')).toBeVisible();
  await v.at('hello');
  // Nút vừa hiện là bấm được, kể cả khi Jerry còn đang vẫy tay.
  await v.button('Để sau').click();
  await expect(v.page.locator('.signature-login')).toHaveCount(0);
  await expect(v.jerry).toHaveCount(0);
  await expect(v.page.locator('.topbar [data-brand-mark]')).toHaveCSS('opacity', '1');
  // Cả hai màn phủ đều khóa cuộn; đóng hết rồi thì trang phải cuộn lại được.
  assert.notEqual(await v.page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
  await v.done();
});

check('nothing is cut off on small phones, in any language', async (browser) => {
  for (const lang of ['vi', 'en', 'zh-CN']) {
    const v = await visit(browser, { width: 360, height: 640, lang });
    const overflow = () => v.page.evaluate(() => [...document.querySelectorAll('.jerry :is(h1, output, strong, button)')]
      .filter((node) => node.getClientRects().length && !node.matches('.jerry-clasp'))
      .filter((node) => { const box = node.getBoundingClientRect(); return box.left < -1 || box.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 2; })
      .map((node) => node.textContent));
    const clasp = v.jerry.locator('.jerry-clasp');
    const steps = ['hello', 'income', 'housing', 'saving', 'pockets'];
    for (const step of steps) {
      await v.at(step);
      if (step === 'income') await v.press(['1', '2', '000', '000']);
      if (step === 'housing') await v.press(['5', '000', '000']);
      assert.deepEqual(await overflow(), [], `${lang} ${step}`);
      await clasp.click();
    }
    await v.at('done');
    assert.deepEqual(await overflow(), [], `${lang} done`);
    await v.done();
  }
});

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const [name, run] of checks) {
      try {
        await run(browser);
        console.log(`ok - ${name}`);
      } catch (error) {
        failed += 1;
        console.error(`not ok - ${name}\n${error.stack || error}`);
      }
    }
  } finally {
    await browser.close();
  }
  if (failed) process.exit(1);
  console.log(`PASS ${checks.length} kiểm tra màn Jerry chào.`);
})();
