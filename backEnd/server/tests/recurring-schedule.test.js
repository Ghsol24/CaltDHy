'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { advanceDueDate, baseDueDay, dueDayOf, dayOfDueDate, isScheduledAfter } = require('../utils/recurringSchedule');

/** Các kỳ kế tiếp của một khoản, tính từ ngày gốc như khi bấm "Đã trả" liên tục. */
const periods = (first, cycle, count) => {
    const dueDay = dayOfDueDate(first);
    const dates = [first];
    while (dates.length < count) dates.push(advanceDueDate(dates.at(-1), cycle, dueDay));
    return dates;
};
const paid = (...cycleDates) => cycleDates.map(cycleDate => ({ cycleDate }));

test('a short month never moves the later periods', () => {
    assert.deepEqual(periods('2026-01-31', 'monthly', 13), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30',
        '2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31']);
    assert.deepEqual(periods('2026-01-30', 'monthly', 4), ['2026-01-30', '2026-02-28', '2026-03-30', '2026-04-30']);
    assert.deepEqual(periods('2027-01-29', 'monthly', 4), ['2027-01-29', '2027-02-28', '2027-03-29', '2027-04-29']);
    assert.deepEqual(periods('2028-01-31', 'monthly', 3), ['2028-01-31', '2028-02-29', '2028-03-31']);
    assert.deepEqual(periods('2026-11-30', 'quarterly', 4), ['2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30']);
    assert.deepEqual(periods('2028-02-29', 'yearly', 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
    assert.deepEqual(periods('2026-12-15', 'monthly', 2), ['2026-12-15', '2027-01-15']);
});

test('the cycle after year 9999 keeps a five-digit year and its day', () => {
    assert.equal(advanceDueDate('9999-12-31', 'monthly', 31), '10000-01-31');
    assert.equal(advanceDueDate('10000-01-31', 'monthly', 31), '10000-02-29');
    assert.equal(dayOfDueDate('10000-01-31'), 31);
    assert.equal(dueDayOf({ nextDueDate: '10000-01-31', cycle: 'monthly', history: paid('9999-12-31') }), 31);
});

test('items saved before dueDay existed recover it from their payment history', () => {
    const item = (nextDueDate, history, extra = {}) => ({ nextDueDate, cycle: 'monthly', history, ...extra });
    // Đã trôi: 31/1 → 28/2 → 28/3 → 28/4.
    assert.equal(baseDueDay(item('2026-04-28', paid('2026-03-28', '2026-02-28', '2026-01-31'))), 31);
    assert.equal(baseDueDay(item('2026-02-28', paid('2026-01-30'))), 30);
    assert.equal(baseDueDay(item('2027-02-28', paid('2026-11-30'), { cycle: 'quarterly' })), 30);
    // Người dùng tự đổi sang ngày 15: lịch sử trước đó không còn nói lên ngày gốc.
    assert.equal(baseDueDay(item('2026-03-15', paid('2026-02-28', '2026-01-31'))), 15);
    // Lịch sử trống, thiếu ngày hoặc hỏng thì lấy ngày đang có.
    assert.equal(baseDueDay(item('2026-03-28', [])), 28);
    assert.equal(baseDueDay({ nextDueDate: '2026-03-28', cycle: 'monthly' }), 28);
    assert.equal(baseDueDay(item('2026-03-28', paid('', '2026-01-31'))), 28);
    assert.equal(baseDueDay(item('2026-03-28', paid('2026-02-30', '2026-01-31'))), 28);
    assert.equal(baseDueDay(item('2026-03-28', [null])), 28);
    // Ngày gốc đã lưu luôn thắng; giá trị lạ thì bỏ qua.
    assert.equal(baseDueDay(item('2026-04-28', paid('2026-03-28', '2026-02-28', '2026-01-31'), { dueDay: 28 })), 28);
    assert.equal(baseDueDay(item('2026-03-28', [], { dueDay: 99 })), 28);
    assert.equal(baseDueDay({ nextDueDate: 'không rõ' }), null);
});

test('recovering the day never drops a final period that was planned on the drifted date', () => {
    const drifted = { nextDueDate: '2026-04-28', cycle: 'monthly', history: paid('2026-03-28', '2026-02-28', '2026-01-31') };
    assert.equal(baseDueDay({ ...drifted, endDate: '2026-12-28' }), 28);
    assert.equal(baseDueDay({ ...drifted, endDate: '2026-12-31' }), 31);
    assert.equal(baseDueDay({ ...drifted, endDate: '2026-11-30' }), 31);
    assert.equal(baseDueDay({ ...drifted, endDate: null }), 31);
});

test('a yearly item never shows a day its month does not have, and the saved day survives', () => {
    const item = { nextDueDate: '2026-02-28', dueDay: 31, cycle: 'monthly', history: [] };
    assert.equal(dueDayOf(item), 31);
    assert.equal(dueDayOf({ ...item, cycle: 'yearly' }), 29);
    assert.equal(dueDayOf({ ...item, cycle: 'yearly', nextDueDate: '2026-04-30' }), 30);
    assert.equal(dueDayOf({ ...item, cycle: 'yearly', nextDueDate: '2026-12-31' }), 31);
    assert.equal(dueDayOf({ ...item, cycle: 'quarterly' }), 31);
    // Đổi sang năm rồi đổi lại tháng: ngày gốc 31 vẫn còn.
    assert.equal(baseDueDay({ ...item, cycle: 'yearly' }), 31);
    assert.equal(advanceDueDate('2026-02-28', 'yearly', 31), '2027-02-28');
    assert.equal(advanceDueDate('2026-02-28', 'monthly', 31), '2026-03-31');
});

test('a payment can be undone only while the next due date is still the one it produced', () => {
    const item = { nextDueDate: '2026-02-28', cycle: 'monthly', dueDay: 31, history: paid('2026-01-31') };
    assert.equal(isScheduledAfter(item, '2026-01-31'), true);
    assert.equal(isScheduledAfter({ ...item, nextDueDate: '2026-03-31' }, '2026-02-28'), true);
    assert.equal(isScheduledAfter({ ...item, nextDueDate: '2026-02-20', dueDay: 20 }, '2026-01-31'), false, 'the date was moved');
    assert.equal(isScheduledAfter({ nextDueDate: '2026-02-20', cycle: 'monthly', dueDay: 20, history: paid('2026-01-05') }, '2026-01-05'), false,
        'moved inside the same month');
    assert.equal(isScheduledAfter({ ...item, cycle: 'quarterly' }, '2026-01-31'), false, 'the cycle was changed');
    // Khoản cũ chưa lưu ngày gốc: lần trả trước đây tính theo ngày của chính kỳ đó.
    const legacy = { nextDueDate: '2026-03-28', cycle: 'monthly', history: paid('2026-02-28', '2026-01-31') };
    assert.equal(isScheduledAfter(legacy, '2026-02-28'), true);
    assert.equal(isScheduledAfter({ ...legacy, nextDueDate: '2026-03-30' }, '2026-02-28'), false);
    // Khoản đã trôi về 28 vừa được đưa lại ngày 31 ở lần trả này: vẫn hoàn tác được.
    const recovered = { nextDueDate: '2026-04-30', cycle: 'monthly', dueDay: 31, history: paid('2026-03-28', '2026-02-28', '2026-01-31') };
    assert.equal(isScheduledAfter(recovered, '2026-03-28'), true);
    assert.equal(isScheduledAfter(item, 'không rõ'), false);
});
