'use strict';
// Tài khoản vừa đăng ký gặp màn Jerry chào trước khi thấy Trang chủ. Các bài test không nói về màn đó bấm
// "Để sau" như người dùng thật, và đợi server ghi nhận để lần tải trang sau không hiện lại.
async function skipWelcome(page) {
  const jerry = page.locator('.jerry');
  const seen = page.waitForResponse((response) => response.url().endsWith('/api/auth/preferences') && response.request().method() === 'PUT');
  await jerry.getByRole('button', { name: /^(Để sau|Later|以后再说)$/ }).click();
  await seen;
  await jerry.waitFor({ state: 'detached' });
}

module.exports = { skipWelcome };
