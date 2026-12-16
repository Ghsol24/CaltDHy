'use strict';
// Phân tích trên điện thoại: trang Tóm tắt cuộn nối tiếp, và vuốt ngang biểu đồ Dòng tiền để đổi tuần.
//   npm run build --prefix frontEnd-react && node tests/analytics-phone-browser.cjs
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { startUiFixtureServer } = require('./ui-fixture-server.cjs');

// Dữ liệu mẫu tính theo "hôm nay", nên ghim ngày 16/12: chi ở tuần 8–14 và 15–21, ba tuần còn lại trống.
const NOW = new Date('2026-12-16T10:00:00+07:00');
const checks = [];
const check = (name, run) => checks.push([name, run]);

async function visit(browser, route, { reducedMotion = 'reduce' } = {}) {
  const server = await startUiFixtureServer({ now: NOW });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion,
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.url + route);
  const cdp = await context.newCDPSession(page);
  const frame = page.locator('.cashflow-chart-frame');
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    page, frame, errors,
    week: (text) => expect(page.locator('.trend-week-nav__range')).toHaveText(text),
    async drag(dx, dy = 0) {
      const box = await frame.boundingBox();
      const x = box.x + box.width / 2 - dx / 2;
      const y = box.y + box.height / 2 - dy / 2;
      await touch('touchStart', x, y);
      for (let step = 1; step <= 8; step += 1) {
        await touch('touchMove', x + (dx * step) / 8, y + (dy * step) / 8);
        await page.waitForTimeout(16);
      }
      await touch('touchEnd');
      await page.waitForTimeout(60);
    },
    async done() {
      assert.deepEqual(errors, []);
      await context.close();
      await server.close();
    },
  };
}

check('the overview scrolls on through spending and cash flow, then links to the other two pages', async (browser) => {
  const v = await visit(browser, '/spending/analytics/overview');
  const more = v.page.locator('.analytics-more');
  await expect(more).toBeVisible();
  const order = await v.page.locator('#analytics-overview, .analytics-kpi-grid, #analytics-spending, #analytics-cashflow, .analytics-more')
    .evaluateAll((nodes) => nodes.map((node) => node.id || node.className));
  assert.deepEqual(order, ['analytics-overview', 'analytics-kpi-grid', 'analytics-spending', 'analytics-cashflow', 'analytics-more']);
  await expect(v.page.locator('#analytics-reports')).toHaveCount(0);
  assert.ok(await v.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
  // Tên danh mục hiện đủ, không bị cắt.
  const cut = await v.page.locator('.cat-title-text').evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth + 1).map((name) => name.title));
  assert.deepEqual(cut, []);
  await more.getByRole('button', { name: 'Lịch sử giao dịch', exact: true }).tap();
  await v.page.waitForURL('**/spending/analytics/transactions');
  await v.page.goBack();
  await more.getByRole('button', { name: 'Báo cáo', exact: true }).tap();
  await v.page.waitForURL('**/spending/analytics/reports');
  await expect(v.page.locator('#analytics-reports')).toBeVisible();
  assert.equal(await v.page.evaluate(() => window.scrollY), 0);
  await v.done();
});

check('a sideways drag changes the week without opening a day; a tap still opens it', async (browser) => {
  const v = await visit(browser, '/spending/analytics/cash-flow');
  const drawer = v.page.getByRole('dialog', { name: /Giao dịch ngày/ });
  await v.week('Ngày 15–21/12');
  await expect(v.page.getByText('Vuốt ngang để đổi tuần, chạm cột để xem giao dịch.')).toBeVisible();
  await v.drag(120);
  await v.week('Ngày 8–14/12');
  await v.drag(-120);
  await v.week('Ngày 15–21/12');
  await v.drag(20);
  await v.week('Ngày 15–21/12');
  await expect(drawer).toHaveCount(0);

  const chart = v.page.getByTestId('cashflow-chart');
  const bar = JSON.parse(await chart.getAttribute('data-point-positions'))[0];
  const box = await chart.boundingBox();
  await v.page.touchscreen.tap(box.x + bar.x, box.y + bar.y);
  await expect(v.page.getByRole('dialog', { name: /15\/12/ })).toBeVisible();
  await v.done();
});

check('empty weeks can be swiped through, and both ends of the month hold', async (browser) => {
  const v = await visit(browser, '/spending/analytics/cash-flow');
  for (const text of ['Ngày 22–28/12', 'Ngày 29–31/12', 'Ngày 29–31/12']) {
    await v.drag(-120);
    await v.week(text);
  }
  for (const text of ['Ngày 22–28/12', 'Ngày 15–21/12', 'Ngày 8–14/12', 'Ngày 1–7/12', 'Ngày 1–7/12']) {
    await v.drag(120);
    await v.week(text);
  }
  await v.page.getByRole('button', { name: 'Khoảng ngày sau' }).tap();
  await v.week('Ngày 8–14/12');
  await v.done();
});

check('an upward drag on the chart scrolls the page and leaves the week alone', async (browser) => {
  const v = await visit(browser, '/spending/analytics/cash-flow');
  await v.week('Ngày 15–21/12');
  const before = await v.page.evaluate(() => window.scrollY);
  await v.drag(10, -160);
  await v.page.waitForTimeout(300);
  assert.ok(await v.page.evaluate(() => window.scrollY) > before + 60, 'page scrolled');
  await v.week('Ngày 15–21/12');
  await v.done();
});

check('with motion on, the chart follows the finger and settles back exactly in place', async (browser) => {
  const v = await visit(browser, '/spending/analytics/cash-flow', { reducedMotion: 'no-preference' });
  await v.week('Ngày 15–21/12');
  const region = v.page.getByTestId('cashflow-chart-region');
  const home = (await region.boundingBox()).x;
  for (const [dx, text] of [[120, 'Ngày 8–14/12'], [-24, null], [-120, 'Ngày 15–21/12'], [-120, 'Ngày 22–28/12']]) {
    await v.drag(dx);
    if (text) await v.week(text);
    await v.page.waitForTimeout(450);
    const state = await region.evaluate((node) => ({ style: node.style.transform, opacity: getComputedStyle(node).opacity, running: node.getAnimations().length }));
    assert.deepEqual(state, { style: '', opacity: '1', running: 0 });
    assert.equal((await region.boundingBox()).x, home);
  }
  await v.done();
});

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  for (const [name, run] of checks) {
    try {
      await run(browser);
      console.log('PASS', name);
    } catch (error) {
      failed += 1;
      console.error('FAIL', name, '\n', error);
    }
  }
  await browser.close();
  console.log(`${checks.length - failed}/${checks.length} passed`);
  process.exit(failed ? 1 : 0);
})();
