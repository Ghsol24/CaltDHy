'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const distDir = path.resolve(__dirname, '../frontEnd-react/dist');
const htmlPath = path.join(distDir, 'index.html');
assert.ok(fs.existsSync(htmlPath), 'Cần build frontend trước khi kiểm tra UX budget.');

const html = fs.readFileSync(htmlPath, 'utf8');
const assetPaths = [...html.matchAll(/(?:src|href)="\/(assets\/[^"?]+)"/g)].map((match) => match[1]);
const entryMatch = html.match(/<script[^>]+src="\/(assets\/index-[^"]+\.js)"/);
assert.ok(entryMatch, 'Không tìm thấy JavaScript entry trong production build.');

const entryBytes = fs.statSync(path.join(distDir, entryMatch[1])).size;
const cssBytes = assetPaths
  .filter((asset) => asset.endsWith('.css'))
  .reduce((total, asset) => total + fs.statSync(path.join(distDir, asset)).size, 0);
const initialPreloads = [...html.matchAll(/rel="modulepreload"[^>]+href="\/([^"?]+)"/g)].map((match) => match[1]);
const initialJsBytes = [entryMatch[1], ...initialPreloads.filter((asset) => asset.endsWith('.js'))]
  .reduce((total, asset) => total + fs.statSync(path.join(distDir, asset)).size, 0);
const assetNames = fs.readdirSync(path.join(distDir, 'assets'));

assert.ok(initialJsBytes <= 350 * 1024, `JavaScript khởi đầu vượt budget 350 KiB: ${initialJsBytes} byte.`);
// Đợt 17E: CSS riêng từng trang tải cùng chunk của trang (≈122 KB sau khi tách, trước đó ≈336 KB).
// Ngưỡng = mức đo được cộng 10%. CSS mới cho một màn hình nên import trong component của màn đó.
assert.ok(cssBytes <= 131 * 1024, `CSS khởi đầu vượt budget 131 KiB: ${cssBytes} byte.`);
assert.ok(!initialPreloads.some((asset) => /(AnalyticsView|chart)/i.test(asset)),
  'Analytics/Chart.js không được preload trên Landing/Auth/Home.');
assert.ok(assetNames.some((asset) => asset.startsWith('AnalyticsView-') && asset.endsWith('.js')),
  'Analytics phải được tách thành chunk tải theo nhu cầu.');
assert.ok(assetNames.some((asset) => asset.startsWith('JarsView-') && asset.endsWith('.js')),
  'Jars phải được tách thành chunk tải theo nhu cầu.');

// Font tự lưu: không còn yêu cầu nào tới Google, chỉ nạp sẵn một file và dùng được khi mất mạng.
const cssText = assetNames.filter((name) => name.endsWith('.css'))
  .map((name) => fs.readFileSync(path.join(distDir, 'assets', name), 'utf8')).join('\n');
assert.doesNotMatch(html + cssText, /fonts\.(?:googleapis|gstatic)\.com/, 'Font không được tải từ Google.');
const fontPreloads = [...html.matchAll(/<link[^>]+rel="preload"[^>]*>/g)].map((match) => match[0])
  .filter((tag) => /as="font"/.test(tag));
assert.equal(fontPreloads.length, 1, 'Nạp sẵn đúng 1 file font.');
assert.match(fontPreloads[0], /crossorigin/, 'Thiếu crossorigin thì trình duyệt tải font hai lần.');
const preloaded = fontPreloads[0].match(/href="\/(assets\/[^"]+\.woff2)"/)?.[1];
assert.ok(preloaded && fs.existsSync(path.join(distDir, preloaded)), 'File nạp sẵn phải có trong bản build.');
assert.ok(cssText.includes(preloaded), 'File nạp sẵn phải đúng là file CSS dùng.');
const serviceWorker = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
for (const family of ['inter', 'jetbrains-mono']) {
  for (const subset of ['latin', 'latin-ext', 'vietnamese']) {
    const name = assetNames.find((asset) => asset.startsWith(`${family}-${subset}-wght-normal-`) && asset.endsWith('.woff2'));
    assert.ok(name, `Thiếu font ${family} bộ chữ ${subset}.`);
    // latin-ext chỉ cần cho chữ hiếm (tiếng Việt nằm ở bộ riêng) nên không chiếm chỗ cache cài sẵn.
    assert.equal(serviceWorker.includes(`assets/${name}`), subset !== 'latin-ext', `Cache cài sẵn sai với ${name}.`);
  }
}
assert.equal(assetNames.filter((name) => name.endsWith('.woff2')).length, 6, 'Chỉ đóng gói 3 bộ chữ cần dùng.');

console.log(JSON.stringify({
  entryBytes,
  initialJsBytes,
  cssBytes,
  initialPreloads,
  lazyFeatureChunks: assetNames.filter((asset) => /^(AnalyticsView|JarsView|PlanView|HomeView)-.*\.js$/.test(asset)).sort()
}, null, 2));
console.log('PASS UX production bundle budgets.');
