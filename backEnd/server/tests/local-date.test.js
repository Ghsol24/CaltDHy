'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { APP_TIMEZONE, getAppHour, startOfAppDayUtc, isValidDateString } = require('../utils/localDate');

// Giờ Việt Nam = UTC+7, không có DST.
describe('giờ nghiệp vụ Việt Nam (APP_TIMEZONE)', () => {
    it('dùng múi giờ Asia/Ho_Chi_Minh', () => {
        assert.equal(APP_TIMEZONE, 'Asia/Ho_Chi_Minh');
    });

    it('getAppHour: 23:59 và 00:00 giờ Việt Nam (16:59 / 17:00 UTC)', () => {
        assert.equal(getAppHour(new Date('2026-09-21T16:59:59.999Z')), 23);
        assert.equal(getAppHour(new Date('2026-09-21T17:00:00.000Z')), 0);
    });

    it('getAppHour: mốc 08:00 giờ Việt Nam (ngưỡng gửi email) = 01:00 UTC', () => {
        assert.equal(getAppHour(new Date('2026-09-21T00:59:59.999Z')), 7);
        assert.equal(getAppHour(new Date('2026-09-21T01:00:00.000Z')), 8);
        // Cùng quy tắc `hour < 8` mà server.js dùng để chặn email.
        assert.ok(getAppHour(new Date('2026-09-21T00:59:59.999Z')) < 8);
        assert.ok(!(getAppHour(new Date('2026-09-21T01:00:00.000Z')) < 8));
    });

    it('getAppHour khớp công thức cũ (getUTCHours + 7) % 24 ở mọi giờ trong ngày', () => {
        for (let h = 0; h < 24; h += 1) {
            const d = new Date(Date.UTC(2026, 0, 1, h, 30));
            assert.equal(getAppHour(d), (d.getUTCHours() + 7) % 24);
        }
    });

    it('startOfAppDayUtc: 00:00 giờ Việt Nam = 17:00 UTC của ngày hôm trước', () => {
        assert.equal(startOfAppDayUtc('2026-09-21').toISOString(), '2026-09-20T17:00:00.000Z');
        assert.equal(startOfAppDayUtc('2026-01-01').toISOString(), '2025-12-31T17:00:00.000Z');
        assert.equal(startOfAppDayUtc('2024-03-01').toISOString(), '2024-02-29T17:00:00.000Z');
    });

    it('startOfAppDayUtc: 23:59 giờ VN vẫn trong ngày, 00:00 giờ VN thuộc ngày kế tiếp', () => {
        const start = startOfAppDayUtc('2026-09-21').getTime();
        const nextStart = startOfAppDayUtc('2026-09-22').getTime();
        assert.equal(nextStart - start, 24 * 3600 * 1000);
        const at2359 = new Date('2026-09-21T16:59:00.000Z').getTime();
        const at0000 = new Date('2026-09-21T17:00:00.000Z').getTime();
        assert.ok(at2359 >= start && at2359 < nextStart);
        assert.ok(at0000 >= nextStart);
    });

    it('startOfAppDayUtc khớp cách ghép chuỗi "+07:00" cũ', () => {
        for (const day of ['2026-02-28', '2026-12-31', '2028-02-29']) {
            assert.equal(startOfAppDayUtc(day).getTime(), new Date(`${day}T00:00:00.000+07:00`).getTime());
        }
    });

    it('startOfAppDayUtc từ chối ngày không hợp lệ', () => {
        assert.ok(!isValidDateString('2026-02-30'));
        assert.throws(() => startOfAppDayUtc('2026-02-30'), RangeError);
        assert.throws(() => startOfAppDayUtc('not-a-date'), RangeError);
    });
});
