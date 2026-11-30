// Sổ nợ: gom theo người, lọc, số dư chạy, khoản mặc định của ô ghi trả, số điền nhanh.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bookTotals, defaultDebtFor, dueStatus, enrichDebt, filterPeople, givenName, groupPeople, initials,
  openDebtsFor, openDirections, personKey, quickAmounts, searchKey, threadEvents,
} from '../src/features/plan/debts/debtModel.js';

const TODAY = '2026-11-30';
let seq = 0;
const debt = (direction, person, amount, startDate, extra = {}) => enrichDebt({
  id: `d${++seq}`, direction, person, amount, startDate, dueDate: null, note: '', payments: [],
  createdAt: `${startDate}T08:00:00.000Z`, ...extra,
});
const pay = (amount, date, note = '') => ({ id: `p${++seq}`, amount, date, note });

test('personKey gom cùng một người dù khác hoa thường, khoảng trắng hay dấu rời (NFD)', () => {
  const nfd = 'Minh Quân';
  assert.equal(personKey('Minh Quân'), personKey('  minh   quân '));
  assert.equal(personKey('Minh Quân'), personKey(nfd));
  assert.notEqual(personKey('Minh Quân'), personKey('Minh Quan'));
  assert.equal(searchKey('Đức Quân'), 'duc quan');
  const people = groupPeople([debt('lent', 'Minh Quân', 100, '2026-11-01'), debt('lent', nfd, 200, '2026-11-02')], TODAY);
  assert.equal(people.length, 1);
  assert.equal(people[0].owedToYou, 300);
});

test('enrichDebt tính đã trả / còn lại từ chính các lần trả', () => {
  const item = debt('lent', 'An', 500, '2026-11-01', { payments: [pay(200, '2026-11-02'), pay(300, '2026-11-03')] });
  assert.deepEqual([item.paid, item.remaining, item.settled], [500, 0, true]);
});

test('người vừa cho vay vừa đi vay: tổng từng chiều, có mặt ở cả hai tab, không phải "đã xong"', () => {
  const people = groupPeople([
    debt('lent', 'Quân', 2000000, '2026-10-01'),
    debt('borrowed', 'Quân', 2000000, '2026-10-05'),
  ], TODAY);
  const [quan] = people;
  assert.deepEqual([quan.owedToYou, quan.youOwe, quan.settled], [2000000, 2000000, false]);
  assert.equal(filterPeople(people, 'lent').length, 1);
  assert.equal(filterPeople(people, 'borrowed').length, 1);
  assert.equal(filterPeople(people, 'settled').length, 0, 'số ròng bằng 0 không có nghĩa là đã xong');
  assert.equal(filterPeople(people, 'open').length, 1);
  assert.deepEqual(openDirections(quan), ['lent', 'borrowed']);
});

test('đã xong chỉ khi mọi khoản đều tất toán; tìm kiếm bỏ dấu', () => {
  const people = groupPeople([
    debt('lent', 'Khánh Linh', 100, '2026-08-01', { payments: [pay(100, '2026-09-01')] }),
    debt('borrowed', 'Thu Hà', 300, '2026-11-01'),
  ], TODAY);
  assert.deepEqual(filterPeople(people, 'settled').map((p) => p.name), ['Khánh Linh']);
  assert.deepEqual(filterPeople(people, 'open', 'thu ha').map((p) => p.name), ['Thu Hà']);
  assert.deepEqual(bookTotals(people), { owedToYou: 0, youOwe: 300, lentPeople: 0, borrowedPeople: 1 });
});

test('số dư chạy tính riêng từng chiều, khoản nợ đứng trước lần trả cùng ngày', () => {
  const lent = debt('lent', 'Quân', 5000000, '2026-10-15', { payments: [pay(1500000, '2026-11-01')] });
  const borrowed = debt('borrowed', 'Quân', 800000, '2026-11-01');
  const events = threadEvents([borrowed, lent]);
  assert.deepEqual(events.map((e) => e.kind), ['debt', 'debt', 'payment']);
  assert.deepEqual(events.map((e) => e.balance), [
    { owedToYou: 5000000, youOwe: 0 },
    { owedToYou: 5000000, youOwe: 800000 },
    { owedToYou: 3500000, youOwe: 800000 },
  ]);
});

test('tình trạng hạn và thứ tự người: quá hạn lên đầu, đã xong xuống cuối', () => {
  const overdue = debt('borrowed', 'Hà', 100, '2026-11-01', { dueDate: '2026-11-28' });
  assert.deepEqual(dueStatus(overdue, TODAY), { tone: 'overdue', days: -2 });
  assert.equal(dueStatus(debt('lent', 'B', 1, '2026-11-01', { dueDate: TODAY }), TODAY).tone, 'today');
  assert.equal(dueStatus(debt('lent', 'B', 1, '2026-11-01', { dueDate: '2026-12-05' }), TODAY).tone, 'soon');
  assert.equal(dueStatus(debt('lent', 'B', 1, '2026-11-01', { dueDate: '2026-12-20' }), TODAY).tone, 'later');
  const people = groupPeople([
    debt('lent', 'Lớn', 9000000, '2026-11-01'),
    debt('lent', 'Xong', 100, '2026-11-01', { payments: [pay(100, '2026-11-02')] }),
    overdue,
  ], TODAY);
  assert.deepEqual(people.map((p) => p.name), ['Hà', 'Lớn', 'Xong']);
});

test('khoản mặc định của ô ghi trả: hạn sớm nhất, không có hạn thì cũ nhất; chỉ khoản mở đúng chiều', () => {
  const noDue = debt('lent', 'Bảo', 1200000, '2026-11-20');
  const due = debt('lent', 'Bảo', 10000000, '2026-09-10', { dueDate: '2026-12-20' });
  const settled = debt('lent', 'Bảo', 50, '2026-08-01', { dueDate: '2026-08-02', payments: [pay(50, '2026-08-02')] });
  const other = debt('borrowed', 'Bảo', 70, '2026-07-01');
  const [bao] = groupPeople([noDue, due, settled, other], TODAY);
  assert.deepEqual(openDebtsFor(bao, 'lent').map((d) => d.id), [due.id, noDue.id]);
  assert.equal(defaultDebtFor(bao, 'lent').id, due.id);
  assert.equal(defaultDebtFor(bao, 'borrowed').id, other.id);
});

test('số điền nhanh: một nửa làm tròn nghìn đồng, không có "một nửa" khi còn 1 đồng', () => {
  assert.deepEqual(quickAmounts(2000000), { half: 1000000, full: 2000000 });
  assert.deepEqual(quickAmounts(3500000), { half: 1750000, full: 3500000 });
  assert.deepEqual(quickAmounts(1500500), { half: 750000, full: 1500500 });
  assert.deepEqual(quickAmounts(3), { half: 2, full: 3 });
  assert.deepEqual(quickAmounts(1), { half: null, full: 1 });
  assert.deepEqual(quickAmounts(0), { half: null, full: null });
});

test('tên gọi ngắn và monogram', () => {
  assert.equal(givenName('Minh Quân'), 'Quân');
  assert.equal(initials('Minh Quân'), 'MQ');
  assert.equal(initials('Nguyễn Thị Thu Hà'), 'TH');
  assert.equal(initials('an'), 'A');
});
