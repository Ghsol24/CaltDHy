'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
for (const name of ['MONGODB_URI', 'GMAIL_USER', 'GMAIL_PASS', 'CORS_WHITELIST', 'CLIENT_URL']) delete process.env[name];
const app = require('../server');
const Transaction = require('../models/Transaction');
const TransactionRevision = require('../models/TransactionRevision');
const FinanceSetting = require('../models/FinanceSetting');
const User = require('../models/User');
const AuthThrottle = require('../models/AuthThrottle');
const PushSubscription = require('../models/PushSubscription');
const totp = require('../utils/totp');
const { getAllWalletBalances } = require('../utils/walletBalance');

const PASSWORD = 'Test-password-1234';
async function client(name = 'Extras test') {
    const agent = request.agent(app);
    let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    const email = crypto.randomUUID() + '@example.test';
    const response = await agent.post('/api/auth/register').set('X-CSRF-Token', csrf).send({ name, email, password: PASSWORD });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    csrf = response.body.csrfToken;
    return {
        agent, email, userId: response.body.user.id,
        send(method, url, body, key = crypto.randomUUID()) {
            return agent[method](url).set('X-CSRF-Token', csrf).set('Idempotency-Key', key).send(body);
        }
    };
}
/** A second browser signing in to an existing account. */
async function signIn(email, extra = {}, userAgent = 'Second device') {
    const agent = request.agent(app);
    const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    const response = await agent.post('/api/auth/login').set('X-CSRF-Token', csrf).set('User-Agent', userAgent)
        .send({ email, password: PASSWORD, ...extra });
    return { agent, response, csrf: response.body.csrfToken };
}
async function wallet(c, initialBalance = 1000000, name = 'Extras wallet') {
    const response = await c.send('post', '/api/wallets', { name, initialBalance });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data.id;
}
describe('Tags, debts, saved filters, restore, sessions and 2FA', { concurrency: false }, () => {
    let db;
    before(async () => {
        db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(db.getUri('caltdhy_extras_test'));
        for (const model of Object.values(mongoose.models)) {
            await model.createCollection(); await model.createIndexes();
        }
    });
    after(async () => { await mongoose.disconnect(); if (db) await db.stop(); });

    it('stores tags and notes, and filters by tag, amount range and text', async () => {
        const c = await client(), walletId = await wallet(c);
        const base = { type: 'expense', walletId, category: 'Food', date: '2025-12-28' };
        const lunch = await c.send('post', '/api/spending', { ...base, amount: 50000, desc: 'Bún chả',
            tags: [' Công Tác ', 'công tác', 'Hà Nội'], note: 'Đi với khách hàng' });
        assert.equal(lunch.status, 201, JSON.stringify(lunch.body));
        assert.deepEqual(lunch.body.data.tags, ['công tác', 'hà nội']);
        assert.equal(lunch.body.data.note, 'Đi với khách hàng');
        assert.equal((await c.send('post', '/api/spending', { ...base, amount: 300000, desc: 'Siêu thị' })).status, 201);

        const ids = async query => (await c.agent.get('/api/spending?' + query)).body.data.map(item => item.desc).sort();
        assert.deepEqual(await ids('tag=' + encodeURIComponent('công tác')), ['Bún chả']);
        assert.deepEqual(await ids('minAmount=100000'), ['Siêu thị']);
        assert.deepEqual(await ids('maxAmount=100000'), ['Bún chả']);
        assert.deepEqual(await ids('q=' + encodeURIComponent('khách hàng')), ['Bún chả']);
        assert.deepEqual(await ids('q=' + encodeURIComponent('siêu')), ['Siêu thị']);

        const edited = await c.send('put', '/api/spending/' + lunch.body.data.id, { ...base, amount: 50000, desc: 'Bún chả', tags: ['ăn trưa'], note: '' });
        assert.equal(edited.status, 200, JSON.stringify(edited.body));
        assert.deepEqual(edited.body.data.tags, ['ăn trưa']);
        assert.equal(edited.body.data.note, '');
        for (const bad of [{ tags: 'x' }, { tags: Array(11).fill(0).map((_, i) => 't' + i) }, { note: 'a'.repeat(2001) }, { tags: ['a'.repeat(31)] }]) {
            assert.equal((await c.send('post', '/api/spending', { ...base, amount: 1000, ...bad })).status, 400, JSON.stringify(bad).slice(0, 60));
        }
    });

    it('indexes the reminder queries and declares no index that a compound one already covers', async () => {
        const c = await client('Indexes'), walletId = await wallet(c);
        assert.equal((await c.send('post', '/api/spending', { type: 'expense', walletId, category: 'Food', date: '2025-12-01', amount: 1 })).status, 201);
        const keys = async model => (await model.collection.indexes()).map(index => JSON.stringify(index.key));
        assert.ok(!(await keys(Transaction)).includes('{"userId":1}'));
        assert.ok(!(await keys(require('../models/Budget'))).includes('{"month":1}'));
        // Hai truy vấn của utils/reminders.js: giao dịch tạo gần nhất, và hôm nay đã ghi gì chưa.
        const userId = new mongoose.Types.ObjectId(c.userId);
        for (const query of [Transaction.find({ userId }).sort({ createdAt: -1 }).limit(1),
            Transaction.find({ userId, createdAt: { $gte: new Date() } }).limit(1)]) {
            const plan = JSON.stringify((await query.explain('queryPlanner')).queryPlanner.winningPlan);
            assert.match(plan, /"indexName":"userId_1_createdAt_1"/);
            assert.doesNotMatch(plan, /"stage":"SORT"/);
        }
    });

    it('saves filters per account', async () => {
        const c = await client(), other = await client('Other'), walletId = await wallet(c);
        assert.deepEqual((await c.agent.get('/api/spending/settings')).body.data, { savedFilters: [] });
        const saved = await c.send('put', '/api/spending/saved-filters', { filters: [
            { name: ' Ăn ngoài ', criteria: { query: 'phở', type: 'expense', walletId, minAmount: 20000, tag: 'công tác', datePreset: 'thisMonth' } }] });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        const [filter] = saved.body.data.savedFilters;
        assert.equal(filter.name, 'Ăn ngoài');
        assert.deepEqual(filter.criteria, { query: 'phở', type: 'expense', category: 'all', walletId, tag: 'công tác',
            minAmount: 20000, maxAmount: null, datePreset: 'thisMonth', startDate: '', endDate: '', excludeRecurring: false });
        for (const filters of [Array(13).fill({ name: 'a', criteria: {} }), [{ name: '', criteria: {} }],
            [{ name: 'a', criteria: { type: 'bogus' } }], [{ name: 'a', criteria: { minAmount: -1 } }], [{ name: 'a' }]]) {
            assert.equal((await c.send('put', '/api/spending/saved-filters', { filters })).status, 400);
        }
        assert.equal((await c.agent.get('/api/spending/settings')).body.data.savedFilters.length, 1);
        assert.deepEqual((await other.agent.get('/api/spending/settings')).body.data.savedFilters, []);
    });

    it('tracks debts with repayments without touching wallet balances', async () => {
        const c = await client(), other = await client('Other'), walletId = await wallet(c, 1000);
        const created = await c.send('post', '/api/debts', { direction: 'lent', person: ' An ', amount: 500000,
            startDate: '2025-12-01', dueDate: '2026-01-01', note: 'Mượn mua xe' });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const debt = created.body.data, url = '/api/debts/' + debt.id;
        assert.deepEqual([debt.person, debt.paid, debt.remaining, debt.settled], ['An', 0, 500000, false]);
        const paid = await c.send('post', url + '/payments', { amount: 200000, date: '2025-12-10' });
        assert.equal(paid.status, 201, JSON.stringify(paid.body));
        assert.deepEqual([paid.body.data.paid, paid.body.data.remaining], [200000, 300000]);
        assert.equal((await c.send('post', url + '/payments', { amount: 300001, date: '2025-12-11' })).status, 400);
        assert.equal((await c.send('put', url, { amount: 100000 })).status, 400);
        const settled = await c.send('post', url + '/payments', { amount: 300000, date: '2025-12-12', note: 'Hết' });
        assert.equal(settled.body.data.settled, true);
        const undone = await c.send('delete', url + '/payments/' + settled.body.data.payments[1].id);
        assert.deepEqual([undone.body.data.payments.length, undone.body.data.settled], [1, false]);
        const edited = await c.send('put', url, { person: 'Anh An', dueDate: null, direction: 'borrowed' });
        assert.deepEqual([edited.body.data.person, edited.body.data.dueDate, edited.body.data.direction], ['Anh An', null, 'lent']);
        for (const bad of [{ direction: 'gift' }, { person: '' }, { amount: 0 }, { startDate: '2025-13-01' }, { dueDate: '2025-11-01' }]) {
            assert.equal((await c.send('post', '/api/debts', { direction: 'lent', person: 'B', amount: 1, startDate: '2025-12-01', ...bad })).status, 400);
        }
        assert.deepEqual((await other.agent.get('/api/debts')).body.data, []);
        assert.equal((await other.send('put', url, { person: 'X' })).status, 404);
        assert.equal((await other.send('post', url + '/payments', { amount: 1, date: '2025-12-10' })).status, 404);
        assert.equal((await other.send('delete', url)).status, 404);
        assert.equal((await getAllWalletBalances(c.userId))[walletId], 1000);
        assert.equal((await c.agent.get('/api/debts')).body.data.length, 1);
        assert.equal((await c.send('delete', url)).status, 200);
        assert.equal((await request(app).get('/api/debts')).status, 401);
    });

    it('records each debt write once per Idempotency-Key and keeps one spelling per person', async () => {
        const c = await client();
        // "Minh  Quân" typed with decomposed accents (NFD) and a double space is stored as NFC with one space.
        const created = await c.send('post', '/api/debts', { direction: 'lent', person: ' Minh  Quân ', amount: 900000,
            startDate: '2025-12-05' });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        assert.equal(created.body.data.person, 'Minh Quân');
        const url = '/api/debts/' + created.body.data.id;

        const key = crypto.randomUUID(), payment = { amount: 300000, date: '2025-12-06', note: 'Đợt 1' };
        const first = await c.send('post', url + '/payments', payment, key);
        const retry = await c.send('post', url + '/payments', payment, key);
        assert.equal(first.status, 201, JSON.stringify(first.body));
        assert.deepEqual(retry.body, first.body);
        assert.equal((await c.agent.get('/api/debts')).body.data[0].payments.length, 1);
        assert.equal((await c.send('post', url + '/payments', { ...payment, amount: 1 }, key)).status, 409);

        const csrf = (await c.agent.get('/api/auth/csrf')).body.csrfToken;
        const noKey = await c.agent.post(url + '/payments').set('X-CSRF-Token', csrf).send({ amount: 1, date: '2025-12-07' });
        assert.equal(noKey.status, 400);
        const early = await c.send('post', url + '/payments', { amount: 1, date: '2025-12-04' });
        assert.equal(early.status, 400);
        assert.equal(early.body.message, 'Ngày trả không thể trước ngày bắt đầu khoản nợ.');
        assert.equal((await c.agent.get('/api/debts')).body.data[0].paid, 300000);
    });

    it('restores an exported backup into another account and leaves data alone on a bad file', async () => {
        const source = await client('Source'), walletId = await wallet(source, 1000000, 'Ví chính');
        await source.send('post', '/api/spending', { type: 'expense', walletId, amount: 120000, category: 'Food', date: '2025-12-20', tags: ['a'], note: 'n' });
        await source.send('post', '/api/spending', { type: 'expense', walletId, amount: 10000, category: 'Food', date: '2025-12-21' });
        await source.send('post', '/api/spending', { type: 'expense', walletId, amount: 20000, category: 'Home', date: '2025-12-21' });
        await source.send('post', '/api/debts', { direction: 'borrowed', person: 'Bình', amount: 70000, startDate: '2025-12-01' });
        await source.send('put', '/api/spending/saved-filters', { filters: [{ name: 'Ví', criteria: { walletId } }] });
        const backup = (await source.agent.get('/api/spending/export')).body.data;
        assert.equal(backup.transactions.length, 3);
        assert.equal(backup.budgetSettings, undefined);

        const target = await client('Target'), oldWallet = await wallet(target, 42, 'Ví cũ');
        const url = '/api/spending/restore-backup';
        assert.equal((await target.send('post', url, { backup })).status, 400);
        const broken = structuredClone(backup);
        broken.transactions[0].walletId = new mongoose.Types.ObjectId().toString();
        for (const bad of [{ ...backup, version: 2 }, { ...backup, wallets: 'x' }, broken, null]) {
            assert.equal((await target.send('post', url, { backup: bad, confirm: 'RESTORE' })).status, 400);
        }
        assert.equal((await getAllWalletBalances(target.userId))[oldWallet], 42);

        const restored = await target.send('post', url, { backup, confirm: 'RESTORE' });
        assert.equal(restored.status, 200, JSON.stringify(restored.body));
        assert.deepEqual(restored.body.data, { wallets: backup.wallets.length, transactions: 3, jars: 0, installments: 0, budgets: 0, debts: 1 });
        const wallets = (await target.agent.get('/api/wallets')).body.data.filter(item => item.name === 'Ví chính');
        assert.ok(!(await target.agent.get('/api/wallets')).body.data.some(item => item.name === 'Ví cũ'));
        assert.deepEqual(wallets.map(item => item.name), ['Ví chính']);
        assert.notEqual(wallets[0].id, walletId);
        assert.equal((await getAllWalletBalances(target.userId))[wallets[0].id], 850000);
        const rows = (await target.agent.get('/api/spending')).body.data;
        assert.equal(rows.length, 3);
        assert.ok(rows.every(row => row.walletId === wallets[0].id));
        assert.deepEqual(rows.find(row => row.amount === 120000).tags, ['a']);
        assert.equal((await target.agent.get('/api/debts')).body.data[0].person, 'Bình');
        const settings = (await target.agent.get('/api/spending/settings')).body.data;
        assert.equal(settings.savedFilters[0].criteria.walletId, wallets[0].id);
        assert.deepEqual(Object.keys(settings), ['savedFilters']);
        // The source account is untouched, and the restored ledger still accepts new writes.
        assert.equal(await Transaction.countDocuments({ userId: source.userId }), 3);
        assert.equal((await target.send('post', '/api/spending', { type: 'expense', walletId: wallets[0].id, amount: 1, category: 'Food', date: '2025-12-28' })).status, 201);
    });

    it('accepts a full backup body up to 16MB and names the limit that was exceeded', async () => {
        const c = await client('Large restore'), url = '/api/spending/restore-backup';
        await wallet(c);
        const backup = (await c.agent.get('/api/spending/export')).body.data;
        const padded = megabytes => ({ confirm: 'RESTORE', backup: { ...backup, padding: 'x'.repeat(megabytes * 1024 * 1024) } });
        const accepted = await c.send('post', url, padded(14));
        assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
        const refused = await c.send('post', url, padded(17));
        assert.equal(refused.status, 413);
        assert.match(refused.body.message, /16 ?MB/);
        // Chữ hoa trong đường dẫn vẫn là route khôi phục; mọi route khác giữ mức 2MB và câu của nó.
        assert.equal((await c.send('post', '/api/Spending/Restore-Backup/', padded(3))).status, 200);
        const other = await c.send('post', '/api/spending', { padding: 'x'.repeat(3 * 1024 * 1024) });
        assert.equal(other.status, 413);
        assert.match(other.body.message, /2 ?MB/);
    });
    it('never reads a large restore body before the session is verified', async () => {
        const agent = request.agent(app), url = '/api/spending/restore-backup';
        const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
        // keep-alive như trình duyệt: server trả lời khi thân còn đang gửi rồi đọc bỏ phần còn lại.
        const post = body => agent.post(url).set('X-CSRF-Token', csrf).set('Connection', 'keep-alive')
            .set('Content-Type', 'application/json').send(body);
        // JSON hỏng chỉ bị phát hiện (400) nếu server đã đọc và phân tích thân; chưa đăng nhập thì phải là 401.
        assert.equal((await post('{"backup":' + 'x'.repeat(3 * 1024 * 1024))).status, 401);
        assert.equal((await agent.post(url).set('Content-Type', 'application/json').send('{broken')).status, 403);
    });
    it('a backup carries every declared type, relinks all IDs and a reset follows the declared rule', async () => {
        const { FINANCIAL_DATA } = require('../utils/userData');
        const source = await client('Full source'), target = await client('Full target'), day = '2025-12-20';
        const must = async (status, promise) => {
            const response = await promise;
            assert.equal(response.status, status, JSON.stringify(response.body));
            return response.body.data;
        };
        const walletId = await wallet(source), otherWallet = await wallet(source, 500, 'Second');
        const tx = await must(201, source.send('post', '/api/spending', { type: 'expense', walletId, amount: 100, category: 'Food', date: day }));
        await must(200, source.send('put', '/api/spending/' + tx.id, { type: 'expense', walletId, amount: 150, category: 'Food', date: day }));
        await must(201, source.send('post', '/api/spending', { type: 'transfer', walletId, toWalletId: otherWallet, amount: 10, category: 'Move', date: day }));
        const jar = await must(201, source.send('post', '/api/jars', { name: 'Trip', target: 1000, current: 0 }));
        await must(200, source.send('patch', '/api/jars/' + jar.id + '/deposit', { amount: 70, walletId }));
        const bill = await must(201, source.send('post', '/api/jars/installments', { name: 'Net', amount: 30, category: 'Bills',
            cycle: 'monthly', nextDueDate: '2025-12-31', walletId }));
        await must(200, source.send('patch', '/api/jars/installments/' + bill.id + '/pay', { period: '2025-12-31' }));
        await must(200, source.send('put', '/api/spending/budget?month=2099-01', { budgets: { Food: 5000 } }));
        await must(200, source.send('put', '/api/spending/expected-days/' + day, { expected: true }));
        await must(201, source.send('post', '/api/debts', { direction: 'lent', person: 'An', amount: 900, startDate: day }));
        await must(200, source.send('put', '/api/spending/saved-filters', { filters: [{ name: 'Ví', criteria: { walletId } }] }));

        const snapshot = async c => Object.fromEntries(await Promise.all(FINANCIAL_DATA.map(async ({ model, backupKey }) =>
            [backupKey, await model.find({ userId: c.userId }).sort({ _id: 1 }).lean()])));
        const before = await snapshot(source);
        for (const [key, rows] of Object.entries(before)) assert.ok(rows.length > 0, 'test dữ liệu mẫu thiếu loại: ' + key);

        const backup = (await source.agent.get('/api/spending/export')).body.data;
        for (const { backupKey } of FINANCIAL_DATA) assert.ok(backup[backupKey]?.length > 0, 'file sao lưu thiếu ' + backupKey);
        await must(200, target.send('post', '/api/spending/restore-backup', { backup, confirm: 'RESTORE' }));
        const after = await snapshot(target);
        const count = rows => Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, list.length]));
        assert.deepEqual(count(after), count(before));
        // ID của tài khoản nguồn còn sót trong bản khôi phục nghĩa là một liên kết chưa được nối lại.
        const restoredText = JSON.stringify(after);
        for (const key of ['wallets', 'jars', 'installments', 'transactions', 'transactionRevisions', 'debts', 'budgets']) {
            for (const row of before[key]) assert.ok(!restoredText.includes(String(row._id)), key + ' còn ID cũ');
        }
        assert.ok(!restoredText.includes(source.userId));
        assert.deepEqual(Object.values(await getAllWalletBalances(target.userId)).sort(), Object.values(await getAllWalletBalances(source.userId)).sort());
        assert.deepEqual(await snapshot(source), before, 'khôi phục không được đụng tài khoản nguồn');

        await must(200, target.send('post', '/api/spending/reset-data', { confirm: 'RESET' }));
        const cleared = await snapshot(target);
        for (const { backupKey, reset, zero } of FINANCIAL_DATA) {
            if (reset === 'delete') assert.equal(cleared[backupKey].length, 0, backupKey);
            else assert.equal(cleared[backupKey].length, after[backupKey].length, backupKey);
            if (reset === 'keep') assert.deepEqual(cleared[backupKey], after[backupKey], backupKey);
            if (zero) for (const row of cleared[backupKey]) for (const [field, value] of Object.entries(zero)) assert.deepEqual(row[field], value);
        }
        assert.deepEqual(await snapshot(source), before, 'đặt lại không được đụng tài khoản khác');
    });

    it('a backup keeps the base day of recurring items and refuses a day that does not exist', async () => {
        const source = await client('Recurring source'), walletId = await wallet(source);
        const created = await source.send('post', '/api/jars/installments', { name: 'Rent', amount: 100, category: 'Bills',
            cycle: 'monthly', nextDueDate: '2026-01-31', walletId });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        assert.equal((await source.send('patch', '/api/jars/installments/' + created.body.data.id + '/pay', { period: '2026-01-31' })).status, 200);
        const backup = (await source.agent.get('/api/spending/export')).body.data;
        assert.deepEqual(backup.installments.map(item => [item.nextDueDate, item.dueDay]), [['2026-02-28', 31]]);

        const target = await client('Recurring target'), url = '/api/spending/restore-backup';
        for (const dueDay of [0, 32, 1.5, 'abc']) {
            const bad = structuredClone(backup);
            bad.installments[0].dueDay = dueDay;
            assert.equal((await target.send('post', url, { backup: bad, confirm: 'RESTORE' })).status, 400, String(dueDay));
        }
        const restored = await target.send('post', url, { backup, confirm: 'RESTORE' });
        assert.equal(restored.status, 200, JSON.stringify(restored.body));
        const [item] = (await target.agent.get('/api/jars/installments')).body.data;
        assert.deepEqual([item.nextDueDate, item.dueDay], ['2026-02-28', 31]);
        const paid = await target.send('patch', '/api/jars/installments/' + item.id + '/pay', { period: '2026-02-28' });
        assert.equal(paid.body.data.nextDueDate, '2026-03-31');
    });

    it('restores an old backup that still carries budgetSettings and splitGroupId, ignoring both', async () => {
        const source = await client('Old source'), walletId = await wallet(source, 500000, 'Ví cũ');
        const first = (await source.send('post', '/api/spending', { type: 'expense', walletId, amount: 10000, category: 'Food', date: '2025-12-21' })).body.data;
        await source.send('post', '/api/spending', { type: 'expense', walletId, amount: 20000, category: 'Home', date: '2025-12-21' });
        assert.equal((await source.send('put', '/api/spending/' + first.id, { type: 'expense', walletId, amount: 15000, category: 'Food', date: '2025-12-21' })).status, 200);
        const backup = (await source.agent.get('/api/spending/export')).body.data;
        // Shape written by builds that still had split bills and advanced budgets.
        const group = new mongoose.Types.ObjectId().toString();
        for (const item of backup.transactions) item.splitGroupId = group;
        assert.equal(backup.transactionRevisions.length, 1);
        for (const side of ['before', 'after']) backup.transactionRevisions[0][side].splitGroupId = group;
        backup.budgetSettings = { totalLimit: 5000000, weeklyLimit: 1000000, rollover: true };

        const target = await client('Old target');
        const restored = await target.send('post', '/api/spending/restore-backup', { backup, confirm: 'RESTORE' });
        assert.equal(restored.status, 200, JSON.stringify(restored.body));
        assert.equal(restored.body.data.transactions, 2);
        const rows = (await target.agent.get('/api/spending')).body.data;
        assert.deepEqual(rows.map(row => row.amount).sort((a, b) => a - b), [15000, 20000]);
        assert.ok(rows.every(row => !('splitGroupId' in row)));
        const stored = await Transaction.collection.find({ userId: new mongoose.Types.ObjectId(target.userId) }).toArray();
        assert.ok(stored.every(row => !('splitGroupId' in row)));
        const [revision] = await TransactionRevision.collection.find({ userId: new mongoose.Types.ObjectId(target.userId) }).toArray();
        assert.ok(revision && !('splitGroupId' in revision.before) && !('splitGroupId' in revision.after));
        const setting = await FinanceSetting.collection.findOne({ userId: new mongoose.Types.ObjectId(target.userId) });
        assert.equal(setting.budget, undefined);
        assert.deepEqual(Object.keys((await target.agent.get('/api/spending/settings')).body.data), ['savedFilters']);
    });

    it('lists signed-in devices and signs them out remotely', async () => {
        const c = await client();
        const phone = await signIn(c.email, {}, 'Phone browser'), tablet = await signIn(c.email, {}, 'Tablet browser');
        assert.equal(phone.response.status, 200, JSON.stringify(phone.response.body));
        const listed = (await c.agent.get('/api/auth/sessions')).body.data;
        assert.equal(listed.length, 3);
        assert.equal(listed.filter(item => item.current).length, 1);
        const phoneRow = listed.find(item => item.userAgent === 'Phone browser');
        assert.ok(phoneRow && !phoneRow.current);
        assert.equal((await c.send('post', '/api/auth/sessions/revoke', { id: listed.find(item => item.current).id })).status, 400);
        assert.equal((await c.send('post', '/api/auth/sessions/revoke', { id: 'nope' })).status, 400);
        const stranger = await client('Stranger');
        assert.equal((await stranger.send('post', '/api/auth/sessions/revoke', { id: phoneRow.id })).status, 404);
        assert.equal((await c.send('post', '/api/auth/sessions/revoke', { id: phoneRow.id })).status, 200);
        assert.equal((await phone.agent.get('/api/auth/session')).status, 401);
        assert.equal((await tablet.agent.get('/api/auth/session')).status, 200);
        const others = await c.send('post', '/api/auth/sessions/revoke-others');
        assert.equal(others.body.revoked, 1);
        assert.equal((await tablet.agent.get('/api/auth/session')).status, 401);
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
    });

    it('requires a fresh TOTP or one-time recovery code once 2FA is on', async () => {
        const c = await client(), elsewhere = await signIn(c.email);
        assert.equal((await c.send('post', '/api/auth/2fa/setup', { currentPassword: 'wrong-password-123' })).status, 400);
        assert.equal((await c.send('post', '/api/auth/2fa/enable', { code: '000000' })).status, 400);
        const setup = await c.send('post', '/api/auth/2fa/setup', { currentPassword: PASSWORD });
        assert.equal(setup.status, 200, JSON.stringify(setup.body));
        assert.match(setup.body.secret, /^[A-Z2-7]{32}$/);
        assert.ok(setup.body.otpauthUri.startsWith('otpauth://totp/CaltDHy'));
        // Steps are pinned up front so the test does not depend on where a 30 s boundary falls.
        const start = totp.currentStep();
        const code = offset => totp.codeAt(setup.body.secret, start + offset);
        const nearby = [-2, -1, 0, 1, 2, 3].map(code);
        const wrong = ['000000', '111111', '222222', '333333', '444444', '555555', '666666'].find(value => !nearby.includes(value));
        assert.equal((await c.send('post', '/api/auth/2fa/enable', { code: wrong })).status, 400);
        // Not enabled yet: a password alone still signs in.
        assert.equal((await signIn(c.email)).response.status, 200);
        const enabled = await c.send('post', '/api/auth/2fa/enable', { code: code(0) });
        assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
        assert.equal(enabled.body.recoveryCodes.length, 10);
        assert.equal((await c.agent.get('/api/auth/session')).body.user.twoFactorEnabled, true);
        assert.equal((await elsewhere.agent.get('/api/auth/session')).status, 401);
        const stored = await User.findById(c.userId).select('+twoFactor.secret +twoFactor.recoveryCodes').lean();
        assert.ok(!JSON.stringify(stored.twoFactor).includes(setup.body.secret));
        assert.ok(!JSON.stringify(stored.twoFactor).includes(enabled.body.recoveryCodes[0]));

        const needsCode = await signIn(c.email);
        assert.deepEqual([needsCode.response.status, needsCode.response.body.code], [401, 'TOTP_REQUIRED']);
        assert.equal((await signIn(c.email, { totpCode: wrong })).response.body.code, 'TOTP_INVALID');
        // The step used to enable is spent; the next ones each work once.
        assert.equal((await signIn(c.email, { totpCode: code(0) })).response.body.code, 'TOTP_INVALID');
        assert.equal((await signIn(c.email, { totpCode: code(1) })).response.status, 200);
        assert.equal((await signIn(c.email, { totpCode: code(1) })).response.body.code, 'TOTP_INVALID');
        const [recovery, spare] = enabled.body.recoveryCodes;
        assert.equal((await signIn(c.email, { totpCode: recovery.toUpperCase() })).response.status, 200);
        assert.equal((await signIn(c.email, { totpCode: recovery })).response.body.code, 'TOTP_INVALID');
        assert.equal((await signIn(c.email, { totpCode: 'x' })).response.body.code, 'TOTP_INVALID');

        // P2-16: guesses are counted per account, whichever screen they are made on. The right password alone
        // does not reset them, and neither does a code entered while the account is locked.
        for (let i = 0; i < 8; i += 1) assert.equal((await signIn(c.email, { totpCode: wrong })).response.body.code, 'TOTP_INVALID');
        for (const totpCode of [wrong, spare]) assert.equal((await signIn(c.email, { totpCode })).response.status, 429);
        assert.equal((await signIn(c.email)).response.body.code, 'TOTP_REQUIRED');
        assert.equal((await c.send('post', '/api/auth/2fa/disable', { currentPassword: PASSWORD, code: spare })).status, 429);
        await AuthThrottle.deleteMany({});

        assert.equal((await c.send('post', '/api/auth/2fa/setup', { currentPassword: PASSWORD })).status, 409);
        assert.equal((await c.send('post', '/api/auth/2fa/disable', { currentPassword: PASSWORD, code: wrong })).status, 400);
        assert.equal((await c.send('post', '/api/auth/2fa/disable', { currentPassword: 'wrong-password-123', code: spare })).status, 400);
        assert.equal((await c.send('post', '/api/auth/2fa/disable', { currentPassword: PASSWORD, code: spare })).status, 200);
        assert.equal((await signIn(c.email)).response.status, 200);
        assert.equal((await c.agent.get('/api/auth/session')).body.user.twoFactorEnabled, false);
    });

    it('P3-1: deletes an account with everything it owns, only after password, 2FA and typed confirmation', async () => {
        const { FINANCIAL_DATA, ACCOUNT_DATA } = require('../utils/userData');
        const owned = [...FINANCIAL_DATA.map(({ model }) => ({ model, owner: 'userId' })), ...ACCOUNT_DATA];
        const count = async userId => {
            const id = new mongoose.Types.ObjectId(userId), counts = {};
            for (const { model, owner } of owned) counts[model.modelName] = await model.collection.countDocuments({ [owner]: id });
            counts.User = await User.countDocuments({ _id: id });
            return counts;
        };
        const fill = async c => {
            const walletId = await wallet(c), date = '2025-12-20', month = new Date().toISOString().slice(0, 7);
            const made = await c.send('post', '/api/spending', { type: 'expense', amount: 50000, walletId, category: 'Food', date });
            for (const [method, url, body] of [
                ['put', '/api/spending/' + made.body.data.id, { type: 'expense', amount: 60000, walletId, category: 'Food', date }],
                ['put', '/api/spending/budget', { month, budgets: { Food: 900000 } }],
                ['post', '/api/jars', { name: 'Du lịch', target: 5000000, current: 0 }],
                ['post', '/api/jars/installments', { name: 'Tiền nhà', amount: 100000, cycle: 'monthly', nextDueDate: '2026-01-05', walletId, category: 'Housing' }],
                ['post', '/api/debts', { direction: 'lent', person: 'An', amount: 100000, startDate: date }]]) {
                const response = await c.send(method, url, body);
                assert.ok(response.status < 300, url + ' ' + JSON.stringify(response.body));
            }
            await PushSubscription.create({ userId: c.userId, endpoint: 'https://fcm.googleapis.com/fcm/send/' + crypto.randomUUID() });
        };
        const c = await client('Leaving'), other = await client('Staying');
        await fill(c); await fill(other);
        const setup = await c.send('post', '/api/auth/2fa/setup', { currentPassword: PASSWORD });
        const { recoveryCodes } = (await c.send('post', '/api/auth/2fa/enable', { code: totp.codeAt(setup.body.secret, totp.currentStep()) })).body;
        const before = await count(c.userId), othersBefore = await count(other.userId);
        for (const name of ['Transaction', 'TransactionRevision', 'Budget', 'Wallet', 'Jar', 'Installment', 'Debt', 'AuthSession',
            'PushSubscription', 'IdempotencyReceipt', 'MoneyLock', 'User']) assert.ok(before[name] > 0, name + ' must have something to delete');

        const remove = body => c.send('delete', '/api/auth/account', body);
        const [code, spare] = recoveryCodes;
        for (const [body, expected] of [[{ currentPassword: PASSWORD, code }, undefined], [{ currentPassword: PASSWORD, code, confirm: 'delete' }, undefined],
            [{ currentPassword: 'wrong-password-123', code, confirm: 'DELETE' }, undefined], [{ currentPassword: PASSWORD, confirm: 'DELETE' }, 'TOTP_REQUIRED'],
            [{ currentPassword: PASSWORD, code: 'x', confirm: 'DELETE' }, 'TOTP_INVALID']]) {
            const refused = await remove(body);
            assert.deepEqual([refused.status, refused.body.code], [400, expected], JSON.stringify(body));
        }

        // The last step fails: every earlier deletion is undone.
        const deleteOne = User.deleteOne, log = console.error;
        User.deleteOne = () => { throw new Error('Synthetic failure'); };
        console.error = () => {};
        try { assert.equal((await remove({ currentPassword: PASSWORD, code, confirm: 'DELETE' })).status, 500); }
        finally { User.deleteOne = deleteOne; console.error = log; }
        assert.deepEqual(await count(c.userId), before);
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);

        const removed = await remove({ currentPassword: PASSWORD, code: spare, confirm: 'DELETE' });
        assert.equal(removed.status, 200, JSON.stringify(removed.body));
        assert.ok(removed.headers['set-cookie'].some(value => /^caltdhy_session=;/.test(value)));
        for (const [name, left] of Object.entries(await count(c.userId))) assert.equal(left, 0, name);
        assert.deepEqual(await count(other.userId), othersBefore, 'nobody else loses anything');
        assert.equal((await c.agent.get('/api/auth/session')).status, 401);
        assert.equal((await signIn(c.email)).response.status, 401);
    });
});
