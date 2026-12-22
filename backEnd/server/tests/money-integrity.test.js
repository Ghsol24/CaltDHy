'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
for (const name of ['MONGODB_URI', 'GMAIL_USER', 'GMAIL_PASS', 'CORS_WHITELIST', 'CLIENT_URL']) delete process.env[name];
const app = require('../server');
const Wallet = require('../models/Wallet');
const Jar = require('../models/Jar');
const Installment = require('../models/Installment');
const Transaction = require('../models/Transaction');
const TransactionRevision = require('../models/TransactionRevision');
const Receipt = require('../models/IdempotencyReceipt');
const Category = require('../models/Category');
const Budget = require('../models/Budget');
const MoneyLock = require('../models/MoneyLock');
const User = require('../models/User');
const { getAllWalletBalances } = require('../utils/walletBalance');
const date = '2026-09-21';
async function client() {
    const agent = request.agent(app);
    let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    const response = await agent.post('/api/auth/register').set('X-CSRF-Token', csrf).send({
        name: 'Money test', email: crypto.randomUUID() + '@example.test', password: 'Test-password-1234'
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    csrf = response.body.csrfToken;
    return {
        agent, userId: response.body.user.id,
        send(method, url, body, key = crypto.randomUUID()) {
            return agent[method](url).set('X-CSRF-Token', csrf).set('Idempotency-Key', key).send(body);
        }
    };
}
async function wallet(c, initialBalance = 1000, extra = {}) {
    const response = await c.send('post', '/api/wallets', { name: 'Test wallet', initialBalance, ...extra });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data.id;
}
async function jar(c, current = 0) {
    const response = await c.send('post', '/api/jars', { name: 'Savings', target: 1000, current });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data.id;
}
async function installment(c, walletId) {
    const response = await c.send('post', '/api/jars/installments', {
        name: 'Bill', amount: 100, category: 'Bills', cycle: 'monthly', nextDueDate: date, walletId
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data.id;
}
const spending = (walletId, amount, extra = {}) => ({ type: 'expense', walletId, amount, category: 'Food', date, ...extra });

describe('Financial regression cases on a temporary replica set', { concurrency: false }, () => {
    let db;
    before(async () => {
        db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(db.getUri('caltdhy_money_test'), { monitorCommands: true });
        for (const model of Object.values(mongoose.models)) {
            await model.createCollection(); await model.createIndexes();
        }
    });
    after(async () => { await mongoose.disconnect(); if (db) await db.stop(); });

    it('concurrent jar withdrawals preserve wallet plus jar money and reject overdraft', async () => {
        const c = await client(), w = await wallet(c, 0), j = await jar(c, 100);
        const responses = await Promise.all(Array.from({ length: 5 }, () =>
            c.send('patch', '/api/jars/' + j + '/withdraw', { amount: 70, walletId: w })));
        assert.equal(responses.filter(r => r.status === 200).length, 1);
        assert.ok(responses.every(r => [200, 400].includes(r.status)));
        assert.equal((await getAllWalletBalances(c.userId))[w], 70);
        assert.equal((await Jar.findById(j)).current, 30);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 1);
    });

    it('jar deposits and withdrawals require a wallet for every accepted URL spelling', async () => {
        const c = await client(), w = await wallet(c, 100), j = await jar(c, 100);
        for (const action of ['deposit', 'withdraw', 'DEPOSIT', 'WITHDRAW', 'deposit/', 'withdraw/', 'DePoSiT/', 'WiThDrAw/']) {
            const key = crypto.randomUUID();
            const response = await c.send('patch', '/api/jars/' + j + '/' + action, { amount: 10 }, key);
            assert.equal(response.status, 400, action + ': ' + JSON.stringify(response.body));
            assert.equal((await Jar.findById(j)).current, 100, action);
            assert.equal((await getAllWalletBalances(c.userId))[w], 100, action);
            assert.equal(await Transaction.countDocuments({ userId: c.userId }), 0, action);
            assert.equal(await Receipt.countDocuments({ userId: c.userId, key }), 0, action);
        }
    });

    it('mixed-case jar URLs retain ownership checks, conserve funds and replay only once', async () => {
        const c = await client(), other = await client();
        const w = await wallet(c, 100), foreign = await wallet(other, 100), j = await jar(c);
        const url = '/api/jars/' + j + '/DePoSiT/';
        const rejected = await c.send('patch', url, { amount: 10, walletId: foreign });
        assert.equal(rejected.status, 400);
        const key = crypto.randomUUID(), body = { amount: 10, walletId: w };
        const first = await c.send('patch', url, body, key);
        assert.equal(first.status, 200, JSON.stringify(first.body));
        const repeated = await c.send('patch', url, body, key);
        assert.deepEqual(repeated.body, first.body);
        assert.equal((await Jar.findById(j)).current, 10);
        assert.equal((await getAllWalletBalances(c.userId))[w], 90);
        assert.equal((await getAllWalletBalances(other.userId))[foreign], 100);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 1);
        assert.equal(await Receipt.countDocuments({ userId: c.userId, key }), 1);

        assert.equal((await c.send('patch', '/api/jars/' + j + '/WiThDrAw/', body)).status, 200);
        assert.equal((await Jar.findById(j)).current, 0);
        assert.equal((await getAllWalletBalances(c.userId))[w], 100);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 2);
    });

    it('only expenses add expense categories, and income names stored earlier are hidden until an expense or limit uses them', async () => {
        const c = await client(), w = await wallet(c, 1000), second = await wallet(c, 0);
        const categories = async () => { const { data, configured } = (await c.agent.get('/api/spending/categories')).body; return { data, configured }; };
        const add = async body => {
            const response = await c.send('post', '/api/spending', body);
            assert.equal(response.status, 201, JSON.stringify(response.body));
            return response.body.data.id;
        };
        assert.deepEqual(await categories(), { data: [], configured: false });
        const salary = await add(spending(w, 500, { type: 'income', category: 'Salary' }));
        await add(spending(w, 10, { type: 'transfer', category: 'Chuyển tiền', toWalletId: second }));
        assert.equal((await c.send('post', '/api/spending/import', { walletId: w,
            rows: [{ date, type: 'income', amount: 5, category: 'Business', desc: 'x' }, { date, type: 'expense', amount: 5, category: 'Coffee', desc: 'y' }] })).status, 201);
        assert.equal((await c.send('delete', '/api/spending/' + salary)).status, 200);
        assert.equal((await c.send('post', '/api/spending/' + salary + '/restore', {})).status, 200);
        assert.deepEqual((await Category.find({ userId: c.userId }).lean()).map(item => item.name), ['Coffee']);

        // Dữ liệu lẫn từ trước bản này: chỉ ẩn lúc đọc, không sửa.
        await add(spending(w, 5, { type: 'income', category: 'Tiền dạy thêm' }));
        for (const name of ['Salary', 'Transfer', 'Tiền dạy thêm']) await Category.ensureCategory(c.userId, name);
        assert.deepEqual(await categories(), { data: ['Coffee'], configured: false });
        assert.equal(await Category.countDocuments({ userId: c.userId }), 4);

        // Danh sách đã tự lập: ẩn tên thu nhập mặc định, giữ tên người dùng tự đặt.
        await User.updateOne({ _id: c.userId }, { $set: { customCategories: ['Salary', 'Food', 'Tiền dạy thêm'] } });
        assert.deepEqual(await categories(), { data: ['Food', 'Tiền dạy thêm'], configured: true });
        assert.equal((await c.send('put', '/api/spending/budget?month=2099-01', { Salary: 100 })).status, 200);
        assert.deepEqual((await categories()).data, ['Salary', 'Food', 'Tiền dạy thêm']);
        assert.equal((await c.send('put', '/api/spending/budget?month=2099-01', { Food: 100 })).status, 200);
        // Ẩn xong mà không còn tên nào thì coi như chưa tự lập danh sách.
        await User.updateOne({ _id: c.userId }, { $set: { customCategories: ['Salary'] } });
        assert.deepEqual(await categories(), { data: ['Coffee', 'Food'], configured: false });
        await add(spending(w, 5, { category: 'salary' }));
        assert.deepEqual(await categories(), { data: ['Salary'], configured: true });
    });

    it('an expense category the person added under an income-like name stays, unless it leaked in from income', async () => {
        const c = await client(), w = await wallet(c, 1000), url = '/api/spending/budget?month=2099-01';
        const load = async () => (await c.agent.get('/api/spending/categories')).body;
        // Thêm "Business" trong hộp Hạn mức mà chưa đặt số, cũng chưa từng có khoản thu tên đó.
        const saved = await c.send('put', url, { budgets: { Food: 5 }, base: {}, categories: ['Food', 'Business', 'Salary'], baseCategories: [] });
        assert.deepEqual(saved.body.categories, ['Food', 'Business', 'Salary']);
        assert.deepEqual((await load()).data, ['Food', 'Business', 'Salary']);
        // Có khoản thu cùng tên thì đó là tên bị lẫn vào từ trước.
        assert.equal((await c.send('post', '/api/spending', spending(w, 5, { type: 'income', category: 'Salary' }))).status, 201);
        assert.deepEqual(await load(), { success: true, data: ['Food', 'Business'], configured: true });
        // Lưu hạn mức từ một máy khác không làm mất "Business".
        const again = await c.send('put', url, { budgets: { Food: 6 }, base: { Food: 5 }, categories: ['Food', 'Business'], baseCategories: ['Food', 'Business'] });
        assert.deepEqual(again.body.categories, ['Food', 'Business']);
    });

    it('budget category keys round-trip even when they match Object prototype properties', async () => {
        const c = await client();
        const budgets = Object.fromEntries([
            ['__proto__', 100], ['constructor', 200], ['prototype', 250],
            ['toString', 300], ['hasOwnProperty', 400], ['Food', 500]
        ]);
        const key = crypto.randomUUID();
        const saved = await c.send('put', '/api/spending/budget', { budgets }, key);
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        assert.deepEqual(saved.body.data, budgets);
        for (const url of ['/api/spending/budget?month=global', '/api/spending/budget']) {
            const loaded = await c.agent.get(url);
            assert.equal(loaded.status, 200, JSON.stringify(loaded.body));
            assert.deepEqual(loaded.body.data, budgets, url);
        }
        const replay = await c.send('put', '/api/spending/budget', { budgets }, key);
        assert.equal(replay.status, 200, JSON.stringify(replay.body));
        assert.deepEqual(replay.body.data, budgets);
        assert.equal(replay.body.bodyJson, undefined);
        const stored = await Receipt.findOne({ userId: c.userId, key }).lean();
        assert.equal(typeof stored.bodyJson, 'string');
        assert.equal(stored.body.success, true);
        assert.equal(stored.body.data.Food, 500);
    });

    it('a removed limit stays removed after a reload and is not inherited by later months', async () => {
        const c = await client();
        const load = async month => (await c.agent.get('/api/spending/budget?month=' + month)).body.data;
        const save = async (month, budgets) => {
            const response = await c.send('put', '/api/spending/budget?month=' + month, budgets);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            assert.deepEqual(response.body.data, budgets);
        };
        await save('2099-01', { Food: 500, Coffee: 300 });
        await save('2099-02', { Food: 500, Gym: 90 });
        assert.deepEqual(await load('2099-02'), { Food: 500, Gym: 90 }, 'Coffee must not come back from January');
        assert.deepEqual(await load('2099-03'), { Food: 500, Gym: 90 });
        assert.deepEqual(await load('2099-01'), { Food: 500, Coffee: 300 });
        // Mức không kế thừa thì xóa hẳn; mức kế thừa thì để lại bản ghi 0.
        await save('2099-02', { Food: 500 });
        assert.deepEqual((await Budget.find({ userId: c.userId, month: '2099-02' }).sort({ category: 1 }).lean())
            .map(({ category, limit }) => [category, limit]), [['Coffee', 0], ['Food', 500]]);
        // Bỏ hết trong một tháng: tháng sau trống, không quay về tháng xưa hơn.
        await save('2099-02', {});
        assert.deepEqual(await load('2099-02'), {});
        assert.deepEqual(await load('2099-03'), {});
        await save('2099-02', { Coffee: 70 });
        assert.deepEqual(await load('2099-03'), { Coffee: 70 });
    });

    it('two devices saving limits keep each other\'s changes; a client that sends no base still replaces everything', async () => {
        const c = await client(), url = '/api/spending/budget?month=2099-02';
        const save = async body => {
            const response = await c.send('put', url, body);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            return response.body;
        };
        const load = async (month = '2099-02') => (await c.agent.get('/api/spending/budget?month=' + month)).body.data;
        assert.equal((await c.send('put', '/api/spending/budget?month=2099-01', { Food: 100, Coffee: 50, Gym: 20 })).status, 200);
        const base = await load(), baseCategories = ['Food', 'Coffee', 'Gym'];
        await save({ budgets: { ...base, Food: 200 }, base, categories: ['Food', 'Coffee', 'Gym', 'Pets'], baseCategories });
        const second = await save({ budgets: { Coffee: 70, Food: 100 }, base, categories: ['Food', 'Coffee'], baseCategories });
        assert.deepEqual(second.data, { Food: 200, Coffee: 70 });
        assert.deepEqual(second.categories, ['Food', 'Coffee', 'Pets']);
        assert.deepEqual(await load(), { Food: 200, Coffee: 70 });
        assert.deepEqual(await load('2099-03'), { Food: 200, Coffee: 70 }, 'the whole month is stored, so the next one inherits it');
        assert.deepEqual((await c.agent.get('/api/spending/categories')).body.data, ['Food', 'Coffee', 'Pets']);
        // Thiết bị kia đã xóa Pets: bản cũ còn giữ nó không làm nó quay lại.
        const third = await save({ budgets: {}, base: {}, categories: ['Food', 'Coffee', 'Pets', 'New'], baseCategories: ['Food', 'Coffee', 'Pets', 'Gym'] });
        assert.deepEqual(third.categories, ['Food', 'Coffee', 'Pets', 'New']);
        await save({ budgets: {}, base: {}, categories: ['Food'], baseCategories: third.categories });
        assert.deepEqual((await save({ budgets: {}, base: {}, categories: third.categories, baseCategories: third.categories })).categories, ['Food']);
        assert.deepEqual((await save({ Coffee: 1 })).data, { Coffee: 1 });
        assert.deepEqual(await load(), { Coffee: 1 });
        for (const bad of [{ base: [] }, { base: { Food: -1 } }, { base: { Food: 'x' } }, { baseCategories: 'Food' }]) {
            assert.equal((await c.send('put', url, { budgets: { Food: 1 }, ...bad })).status, 400, JSON.stringify(bad));
        }
    });

    it('rejects oversized text, dates before 2000 and more than 100 categories, but older entries stay editable', async () => {
        const c = await client(), w = await wallet(c, 100000), put = '/api/spending/categories';
        const refused = async (method, url, body, message) => {
            const response = await c.send(method, url, body);
            assert.equal(response.status, 400, JSON.stringify(response.body));
            assert.match(response.body.message, message);
        };
        await refused('post', '/api/spending', spending(w, 1, { desc: 'x'.repeat(201) }), /Mô tả tối đa 200/);
        await refused('post', '/api/spending', spending(w, 1, { category: 'x'.repeat(51) }), /danh mục tối đa 50/);
        await refused('post', '/api/spending', spending(w, 1, { date: '1999-12-31' }), /từ 01\/01\/2000/);
        await refused('put', '/api/spending/budget?month=2099-01', { ['x'.repeat(51)]: 1 }, /danh mục tối đa 50/);
        await refused('put', put, { categories: ['Food', 'x'.repeat(51)] }, /danh mục tối đa 50/);
        await refused('put', put, { categories: ['Food', 5] }, /Danh mục không hợp lệ/);
        assert.equal((await c.send('post', '/api/spending', spending(w, 1, { date: '2000-01-01', desc: 'x'.repeat(200), category: 'x'.repeat(50) }))).status, 201);

        // Giao dịch có từ trước giới hạn: đổi số tiền được, đổi chính trường quá dài sang giá trị quá dài khác thì không.
        const old = { desc: 'd'.repeat(300), category: 'c'.repeat(60), date: '1990-05-05' };
        const legacy = await Transaction.create({ userId: c.userId, type: 'expense', walletId: w, amount: 5, ...old });
        assert.equal((await c.send('put', '/api/spending/' + legacy.id, spending(w, 6, old))).status, 200);
        for (const change of [{ desc: 'e'.repeat(300) }, { category: 'e'.repeat(60) }, { date: '1990-05-06' }]) {
            assert.equal((await c.send('put', '/api/spending/' + legacy.id, spending(w, 6, { ...old, ...change }))).status, 400, Object.keys(change)[0]);
        }

        const names = Array.from({ length: 100 }, (_, i) => 'Nhóm ' + i);
        assert.equal((await c.send('put', put, { categories: names })).status, 200);
        await refused('put', put, { categories: [...names, 'Nữa'] }, /Tối đa 100/);
        await refused('post', '/api/spending', spending(w, 1, { category: 'Nữa' }), /Tối đa 100/);
        await refused('post', '/api/spending/import', { walletId: w, rows: [{ date, type: 'expense', amount: 1, category: 'Nữa', desc: '' }] }, /Tối đa 100/);
        await refused('put', '/api/spending/budget?month=2099-01', { 'Nữa': 1 }, /Tối đa 100/);
        assert.equal(await Transaction.countDocuments({ userId: c.userId, category: 'Nữa' }), 0);
        assert.equal((await c.send('post', '/api/spending', spending(w, 1, { category: 'nhóm 5' }))).status, 201);
        assert.equal((await c.send('post', '/api/spending', spending(w, 1, { type: 'income', category: 'Nữa' }))).status, 201);
        // Tài khoản đã vượt mức từ trước vẫn bớt được từng danh mục.
        await User.updateOne({ _id: c.userId }, { $set: { customCategories: [...names, 'A1', 'A2'] } });
        assert.equal((await c.send('put', put, { categories: [...names, 'A1'] })).status, 200);
    });

    it('legacy object receipts replay without migration or a second ledger write', async () => {
        const c = await client(), w = await wallet(c), key = crypto.randomUUID();
        const body = spending(w, 100);
        const first = await c.send('post', '/api/spending', body, key);
        assert.equal(first.status, 201, JSON.stringify(first.body));
        const stored = await Receipt.findOne({ userId: c.userId, key }).lean();
        assert.equal(stored.body.success, true);
        assert.equal(stored.body.data.id, first.body.data.id);
        assert.equal(stored.bodyJson, undefined, 'ordinary receipts retain their legacy storage shape');
        const replay = await c.send('post', '/api/spending', body, key);
        assert.equal(replay.status, 201, JSON.stringify(replay.body));
        assert.deepEqual(replay.body, first.body);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 1);
        assert.equal((await getAllWalletBalances(c.userId))[w], 900);
    });

    it('long answers are stored compressed, replay byte for byte, never expire, and older receipts still replay', async () => {
        const c = await client(), w = await wallet(c, 100000), j = await jar(c), url = '/api/jars/' + j + '/deposit';
        const body = { amount: 10, walletId: w, reason: 'để dành tuần này' };
        let key, first;
        for (let i = 0; i < 25; i += 1) { key = crypto.randomUUID(); first = await c.send('patch', url, body, key); assert.equal(first.status, 200); }
        assert.ok(first.text.length > 2048);
        const stored = await Receipt.collection.findOne({ key });
        assert.equal(stored.body, undefined);
        assert.ok(stored.bodyGzip.length() < first.text.length / 3, `${stored.bodyGzip.length()} of ${first.text.length}`);
        assert.equal((await c.send('patch', url, body, key)).text, first.text);
        assert.equal((await Jar.findById(j)).current, 250);
        // Biên nhận dài do bản trước ghi: nằm nguyên trong body.
        await Receipt.collection.updateOne({ key }, { $set: { body: JSON.parse(first.text) }, $unset: { bodyGzip: 1 } });
        assert.equal((await c.send('patch', url, body, key)).text, first.text);
        assert.equal((await Jar.findById(j)).current, 250);
        assert.ok(Receipt.schema.indexes().every(([, options]) => options.expireAfterSeconds === undefined));
    });

    it('concurrent default selection leaves exactly one default wallet', async () => {
        const c = await client(), a = await wallet(c), b = await wallet(c);
        const results = await Promise.all([a, b].map(id => c.send('put', '/api/wallets/' + id, { isDefault: true })));
        assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.body)));
        assert.equal(await Wallet.countDocuments({ userId: c.userId, isDefault: true, archived: false }), 1);
    });

    it('deleting the default wallet merges balances and keeps transfer fees exactly once', async () => {
        const c = await client();
        const source = (await Wallet.findOne({ userId: c.userId, isDefault: true })).id;
        assert.equal((await c.send('put', '/api/wallets/' + source, { initialBalance: 200 })).status, 200);
        const target = await wallet(c, 100);
        assert.equal((await c.send('post', '/api/spending', spending(source, 50, { type: 'transfer', toWalletId: target, fee: 7 }))).status, 201);
        const result = await c.send('delete', '/api/wallets/' + source);
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.equal((await getAllWalletBalances(c.userId))[target], 293);
        assert.equal(await Wallet.countDocuments({ userId: c.userId, isDefault: true }), 1);
        const fees = await Transaction.find({ userId: c.userId }).lean();
        assert.equal(fees.length, 1); assert.equal(fees[0].amount, 7); assert.equal(fees[0].type, 'expense');
    });

    it('closing a wallet at 01:00 Vietnam time dates the settlement on the Vietnam day', async (t) => {
        // 01:00 giờ Việt Nam ngày mai = 18:00 UTC hôm nay; ngày mai để phiên đăng nhập vẫn còn hạn.
        const day = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse(day + 'T01:00:00+07:00') });
        const c = await client(), source = await wallet(c, 200), target = await wallet(c, 0);
        const response = await c.send('post', '/api/wallets/' + source + '/archive', { transferToWalletId: target });
        assert.equal(response.status, 200, JSON.stringify(response.body));
        const settlement = await Transaction.findOne({ userId: c.userId });
        assert.equal(settlement.toJSON().date, day);
        // Cụm sổ nhận ra khoản tất toán theo đúng hình dạng này.
        assert.equal(settlement.systemGenerated, true);
        assert.equal(settlement.type, 'transfer');
        assert.ok(settlement.walletId && settlement.toWalletId && !settlement.jarId && !settlement.installmentId);
    });

    it('invalid wallet and jar input is rejected with a 400 that names the reason', async () => {
        const c = await client(), w = await wallet(c, 1000), j = await jar(c, 100);
        const wallets = [
            [{ name: 'x'.repeat(51) }, 'Tên ví không được vượt quá 50 ký tự.'],
            [{ name: 123 }, 'Tên ví phải là chữ.'],
            [{ name: '   ' }, 'Tên ví không được để trống.'],
            [{ name: 'A', icon: 'x'.repeat(9) }, 'Biểu tượng không hợp lệ.'],
            [{ name: 'A', icon: 7 }, 'Biểu tượng không hợp lệ.'],
            [{ name: 'A', color: 'red; }' }, 'Màu không hợp lệ.'],
            [{ name: 'A', color: { $ne: 1 } }, 'Màu không hợp lệ.'],
            [{ name: 'A', type: 'crypto' }, 'Loại ví không hợp lệ.']
        ];
        for (const [body, message] of wallets) {
            for (const [method, url] of [['post', '/api/wallets'], ['put', '/api/wallets/' + w]]) {
                if (method === 'put' && body.name?.trim?.() === '') continue;
                const response = await c.send(method, url, body);
                assert.deepEqual([response.status, response.body.message], [400, message], method + ' ' + JSON.stringify(body));
            }
        }
        const jars = [
            [{ name: 'x'.repeat(51) }, 'Tên hũ không được vượt quá 50 ký tự.'],
            [{ name: ['a'] }, 'Tên hũ phải là chữ.'],
            [{ name: '   ' }, 'Tên hũ không được để trống.'],
            [{ category: 'x'.repeat(51) }, 'Phân loại hũ phải là chữ, tối đa 50 ký tự.'],
            [{ category: 5 }, 'Phân loại hũ phải là chữ, tối đa 50 ký tự.'],
            [{ icon: 'x'.repeat(9) }, 'Biểu tượng không hợp lệ.'],
            [{ color: 'blue' }, 'Màu không hợp lệ.'],
            [{ target: 0 }, 'Mục tiêu phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).']
        ];
        for (const [body, message] of jars) {
            for (const [method, url, base] of [['post', '/api/jars', { name: 'Jar', target: 1000 }], ['put', '/api/jars/' + j, {}]]) {
                const response = await c.send(method, url, { ...base, ...body });
                assert.deepEqual([response.status, response.body.message], [400, message], method + ' ' + JSON.stringify(body));
            }
        }
        for (const action of ['deposit', 'withdraw']) {
            const response = await c.send('patch', '/api/jars/' + j + '/' + action, { amount: 1, walletId: w, reason: 5 });
            assert.deepEqual([response.status, response.body.message], [400, 'Ghi chú phải là chữ.'], action);
        }
        // Client cũ không gửi loại ví vẫn tạo được ví tiền mặt.
        const legacy = await c.send('post', '/api/wallets', { name: 'Cũ' });
        assert.equal(legacy.status, 201, JSON.stringify(legacy.body));
        assert.equal(legacy.body.data.type, 'cash');
        // Màu lỡ lưu từ trước mà gửi lại y nguyên thì không chặn việc sửa trường khác.
        await Wallet.updateOne({ _id: w }, { $set: { color: 'green' } });
        assert.equal((await c.send('put', '/api/wallets/' + w, { name: 'Đổi tên', color: 'green' })).status, 200);
    });

    it('a wallet that is missing or belongs to someone else answers 404 the same way', async () => {
        const c = await client(), other = await client(), foreign = await wallet(other, 5);
        const missing = new mongoose.Types.ObjectId().toString();
        for (const url of [id => '/api/wallets/balances?walletId=' + id, id => '/api/wallets/' + id + '/pre-archive']) {
            const a = await c.agent.get(url(missing)), b = await c.agent.get(url(foreign));
            assert.equal(a.status, 404, url(missing) + JSON.stringify(a.body));
            assert.equal(b.status, 404, url(foreign) + JSON.stringify(b.body));
            assert.deepEqual(a.body, b.body);
        }
    });

    it('deleting a wallet records a revision for every transaction it changes or removes', async () => {
        const Revision = mongoose.model('TransactionRevision');
        const c = await client();
        const keep = (await Wallet.findOne({ userId: c.userId, isDefault: true })).id;
        assert.equal((await c.send('put', '/api/wallets/' + keep, { initialBalance: 500 })).status, 200);
        const gone = await wallet(c, 300), third = await wallet(c, 0);
        const add = async (walletId, amount, extra) => {
            const response = await c.send('post', '/api/spending', spending(walletId, amount, extra));
            assert.equal(response.status, 201, JSON.stringify(response.body));
            return response.body.data.id;
        };
        const moved = await add(gone, 40);
        const incoming = await add(keep, 10, { type: 'transfer', toWalletId: third });
        const outgoing = await add(third, 5, { type: 'transfer', toWalletId: gone });
        const withFee = await add(gone, 50, { type: 'transfer', toWalletId: keep, fee: 7 });
        const plain = await add(keep, 20, { type: 'transfer', toWalletId: gone });
        const untouched = await add(keep, 15);
        const total = async () => Object.values(await getAllWalletBalances(c.userId)).reduce((a, b) => a + b, 0);
        const before = await total();

        const original = Revision.insertMany;
        Revision.insertMany = async () => { throw new Error('Injected audit failure'); };
        try { assert.equal((await c.send('delete', '/api/wallets/' + gone)).status, 500); }
        finally { Revision.insertMany = original; }
        assert.ok(await Wallet.findById(gone), 'ghi nhật ký hỏng thì không được xóa ví');
        assert.equal(await Transaction.countDocuments({ userId: c.userId, walletId: gone }), 2);

        assert.equal((await c.send('delete', '/api/wallets/' + gone)).status, 200);
        assert.equal(await total(), before);
        const revisions = await Revision.find({ userId: c.userId }).lean();
        const byId = Object.fromEntries(revisions.map(r => [r.transactionId.toString(), r]));
        assert.equal(revisions.length, 4);
        assert.equal(byId[untouched], undefined);
        assert.equal(byId[incoming], undefined);
        assert.deepEqual([byId[moved].action, byId[moved].changedFields], ['update', ['walletId']]);
        assert.deepEqual([byId[moved].before.walletId, byId[moved].after.walletId], [gone, keep]);
        assert.deepEqual([byId[outgoing].action, byId[outgoing].changedFields], ['update', ['toWalletId']]);
        assert.deepEqual([byId[withFee].action, byId[withFee].before.type, byId[withFee].after.type,
            byId[withFee].after.amount], ['update', 'transfer', 'expense', 7]);
        assert.deepEqual([byId[plain].action, byId[plain].before.toWalletId, byId[plain].after], ['delete', gone, null]);
        const history = await c.agent.get('/api/spending/' + moved + '/history');
        assert.equal(history.status, 200, JSON.stringify(history.body));
    });

    it('jar deposit and withdrawal history keep the order of actions on the Vietnam day', async (t) => {
        const day = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
        t.mock.timers.enable({ apis: ['Date'], now: Date.parse(day + 'T15:00:00+07:00') });
        const c = await client(), w = await wallet(c, 1000), j = await jar(c);
        for (const action of ['deposit', 'withdraw']) {
            t.mock.timers.tick(60000);
            assert.equal((await c.send('patch', '/api/jars/' + j + '/' + action, { amount: 10, walletId: w })).status, 200);
        }
        const [withdraw, deposit] = (await Jar.findById(j)).history;
        assert.deepEqual([withdraw.type, deposit.type], ['withdraw', 'deposit']);
        assert.ok(withdraw.date > deposit.date, withdraw.date.toISOString() + ' <= ' + deposit.date.toISOString());
        for (const entry of [withdraw, deposit]) {
            assert.equal(entry.date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), day);
        }
        // Ngày trên sổ giao dịch vẫn là mốc ngày Việt Nam.
        for (const row of await Transaction.find({ userId: c.userId })) assert.equal(row.toJSON().date, day);
    });

    it('archive failure after settlement creation rolls back ledger, balance and receipt', async () => {
        const c = await client(), source = await wallet(c, 200), target = await wallet(c, 0);
        const key = crypto.randomUUID(), original = Wallet.prototype.save;
        Wallet.prototype.save = async function (...args) {
            if (this.archived && this.id === source) throw new Error('Injected failure after settlement');
            return original.apply(this, args);
        };
        try {
            const response = await c.send('post', '/api/wallets/' + source + '/archive', { transferToWalletId: target }, key);
            assert.equal(response.status, 500);
        } finally { Wallet.prototype.save = original; }
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 0);
        assert.equal(await Receipt.countDocuments({ userId: c.userId, key }), 0);
        assert.equal((await Wallet.findById(source)).archived, false);
        const balances = await getAllWalletBalances(c.userId);
        assert.equal(balances[source], 200); assert.equal(balances[target], 0);
        assert.equal((await c.send('post', '/api/wallets/' + source + '/archive', { transferToWalletId: target }, key)).status, 200);
    });

    it('receipts are account-bound and canonical object order does not cause another write', async () => {
        const a = await client(), b = await client(), aw = await wallet(a), bw = await wallet(b), key = crypto.randomUUID();
        const body = spending(aw, 100);
        const first = await a.send('post', '/api/spending', body, key);
        const retry = await a.send('post', '/api/spending', Object.fromEntries(Object.entries(body).reverse()), key);
        assert.equal(first.status, 201); assert.deepEqual(retry.body, first.body);
        assert.equal((await b.send('post', '/api/spending', spending(bw, 200), key)).status, 201);
        assert.equal(await Receipt.countDocuments({ key }), 2);
        assert.equal((await getAllWalletBalances(a.userId))[aw], 900);
        assert.equal((await getAllWalletBalances(b.userId))[bw], 800);
    });

    it('deleting two paid installments in the same period retains distinct immutable histories', async () => {
        const c = await client(), w = await wallet(c), a = await installment(c, w), b = await installment(c, w);
        for (const id of [a, b]) {
            assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 200);
            const response = await c.send('delete', '/api/jars/installments/' + id);
            assert.equal(response.status, 200, JSON.stringify(response.body));
        }
        const ledger = await Transaction.find({ userId: c.userId });
        assert.equal(ledger.length, 2);
        assert.equal(new Set(ledger.map(tx => tx.installmentId.toString())).size, 2);
        assert.equal((await getAllWalletBalances(c.userId))[w], 800);
        for (const tx of ledger) assert.equal((await c.send('delete', '/api/spending/' + tx.id)).status, 400);
    });

    it('backdating a recurring due date never allows charging an already paid period', async () => {
        const c = await client(), w = await wallet(c), id = await installment(c, w);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 200);
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { nextDueDate: date })).status, 200);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 409);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 1);
        assert.equal((await Installment.findById(id)).totalPaid, 100);
    });

    it('a finite recurring term includes its final due date and never charges a later period', async () => {
        const c = await client(), w = await wallet(c, 300);
        const created = await c.send('post', '/api/jars/installments', {
            name: 'Finite plan', amount: 100, category: 'Bills', cycle: 'monthly',
            nextDueDate: date, endDate: date, walletId: w
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = created.body.data.id;
        assert.equal(created.body.data.endDate, date);
        const finalPayment = await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date });
        assert.equal(finalPayment.status, 200, JSON.stringify(finalPayment.body));
        assert.equal(finalPayment.body.data.nextDueDate, '2026-10-21');
        assert.equal(finalPayment.body.data.active, true, 'term expiry must not rewrite the manual pause state');
        const afterTerm = await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: '2026-10-21' });
        assert.equal(afterTerm.status, 409);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 1);
        assert.equal((await getAllWalletBalances(c.userId))[w], 200);
        assert.equal((await Installment.findById(id)).totalPaid, 100);

        const extended = await c.send('put', '/api/jars/installments/' + id, { endDate: null });
        assert.equal(extended.status, 200, JSON.stringify(extended.body));
        assert.equal(extended.body.data.endDate, null);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: '2026-10-21' })).status, 200);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 2);
    });

    it('recurring end dates validate the real calendar and preserve already paid periods', async () => {
        const c = await client(), w = await wallet(c);
        const body = { name: 'Term plan', amount: 100, category: 'Bills', cycle: 'monthly',
            nextDueDate: date, walletId: w };
        for (const endDate of ['', '2026-02-30', '2025-02-29', '2026-09-20', 20260921, {}]) {
            const response = await c.send('post', '/api/jars/installments', { ...body, endDate });
            assert.equal(response.status, 400, String(endDate) + ': ' + JSON.stringify(response.body));
        }
        assert.equal(await Installment.countDocuments({ userId: c.userId }), 0);
        const created = await c.send('post', '/api/jars/installments', body);
        assert.equal(created.status, 201);
        assert.equal(created.body.data.endDate, null, 'omitted term means unlimited');
        const id = created.body.data.id;
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { endDate: '2026-02-30' })).status, 400);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 200);
        const invalidShortening = await c.send('put', '/api/jars/installments/' + id, { endDate: '2026-09-20' });
        assert.equal(invalidShortening.status, 400);
        assert.equal((await Installment.findById(id)).endDate, null);
        const endEarly = await c.send('put', '/api/jars/installments/' + id, { endDate: date });
        assert.equal(endEarly.status, 200);
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { name: 'Renamed after term' })).status, 200);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: '2026-10-21' })).status, 409);

        const leap = await c.send('post', '/api/jars/installments', {
            ...body, name: 'Leap plan', nextDueDate: '2028-02-29', endDate: '2028-02-29'
        });
        assert.equal(leap.status, 201, JSON.stringify(leap.body));
    });

    it('a recurring item due on the 31st returns to the 31st after February', async () => {
        const c = await client(), w = await wallet(c, 1000000);
        const created = await c.send('post', '/api/jars/installments', { name: 'Rent', amount: 100, category: 'Bills',
            cycle: 'monthly', nextDueDate: '2026-01-31', walletId: w });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        assert.equal(created.body.data.dueDay, 31);
        const url = '/api/jars/installments/' + created.body.data.id;
        const pay = async period => {
            const response = await c.send('patch', url + '/pay', { period });
            assert.equal(response.status, 200, JSON.stringify(response.body));
            return response.body.data;
        };
        const edit = async body => {
            const response = await c.send('put', url, body);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            return response.body.data;
        };
        assert.equal((await pay('2026-01-31')).nextDueDate, '2026-02-28');
        // The edit form always sends the due date back, so a rename must not turn 28 into the new base day.
        assert.equal((await edit({ name: 'Rent 2', cycle: 'monthly', nextDueDate: '2026-02-28' })).dueDay, 31);
        // Yearly shows a day February really has, and switching back keeps the 31st.
        assert.equal((await edit({ cycle: 'yearly', nextDueDate: '2026-02-28' })).dueDay, 29);
        assert.equal((await edit({ cycle: 'monthly', nextDueDate: '2026-02-28' })).dueDay, 31);
        assert.equal((await pay('2026-02-28')).nextDueDate, '2026-03-31');
        assert.equal((await pay('2026-03-31')).nextDueDate, '2026-04-30');
        // Picking another date is how the person changes the base day.
        assert.equal((await edit({ nextDueDate: '2026-04-15' })).dueDay, 15);
        assert.equal((await pay('2026-04-15')).nextDueDate, '2026-05-15');
        assert.deepEqual((await Transaction.find({ userId: c.userId }).sort({ period: 1 }).lean()).map(tx => tx.period),
            ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-15']);
        // A client cannot set the base day directly.
        assert.equal((await edit({ dueDay: 3 })).dueDay, 15);
    });

    it('items that drifted before the base day existed recover on the next payment, also after a data reset', async () => {
        const c = await client(), w = await wallet(c, 1000000);
        const legacy = async () => {
            const id = new mongoose.Types.ObjectId();
            const entry = cycleDate => ({ amount: 100, paidDate: cycleDate, cycleDate, createdAt: new Date() });
            await Installment.collection.insertOne({ _id: id, userId: new mongoose.Types.ObjectId(c.userId), type: 'expense',
                name: 'Old plan', category: 'Bills', icon: 'x', amount: 100, cycle: 'monthly', nextDueDate: '2026-04-28',
                endDate: null, walletId: new mongoose.Types.ObjectId(w), active: true, totalPaid: 300,
                history: ['2026-03-28', '2026-02-28', '2026-01-31'].map(entry) });
            return id.toString();
        };
        const paidNow = await legacy(), resetFirst = await legacy();
        const listed = (await c.agent.get('/api/jars/installments')).body.data;
        assert.deepEqual(listed.map(item => item.dueDay), [31, 31]);
        assert.equal((await Installment.findById(paidNow)).dueDay, null, 'a read must not write');

        const paid = await c.send('patch', '/api/jars/installments/' + paidNow + '/pay', { period: '2026-04-28' });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        assert.equal(paid.body.data.nextDueDate, '2026-05-31');
        assert.equal((await Installment.findById(paidNow)).dueDay, 31);

        assert.equal((await c.send('post', '/api/spending/reset-data', { confirm: 'RESET' })).status, 200);
        const kept = await Installment.findById(resetFirst);
        assert.deepEqual([kept.dueDay, kept.history.length, kept.totalPaid], [31, 0, 0]);
        assert.equal((await Installment.findById(paidNow)).dueDay, 31);
    });

    it('an ended recurring link does not block archiving a settled wallet', async () => {
        const c = await client(), defaultWallet = await wallet(c, 0, { isDefault: true });
        const source = await wallet(c, 100);
        const created = await c.send('post', '/api/jars/installments', {
            name: 'Finished plan', amount: 100, category: 'Bills', cycle: 'monthly',
            nextDueDate: date, endDate: date, walletId: source
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = created.body.data.id;
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 200);
        assert.equal((await getAllWalletBalances(c.userId))[source], 0);
        const preflight = await c.agent.get('/api/wallets/' + source + '/pre-archive');
        assert.equal(preflight.status, 200, JSON.stringify(preflight.body));
        assert.deepEqual(preflight.body.data.activeInstallments, []);
        assert.equal(preflight.body.data.canArchiveDirectly, true);
        const archived = await c.send('post', '/api/wallets/' + source + '/archive', {});
        assert.equal(archived.status, 200, JSON.stringify(archived.body));
        assert.equal((await Wallet.findById(source)).archived, true);
        assert.equal((await Installment.findById(id)).walletId.toString(), source,
            'preserve the stored wallet link so extending the term cannot silently charge another wallet');
        assert.equal((await Wallet.findById(defaultWallet)).archived, false);
        const unsafeResume = await c.send('put', '/api/jars/installments/' + id, { endDate: null });
        assert.equal(unsafeResume.status, 400);
        assert.equal((await Installment.findById(id)).endDate, date);
        const safeResume = await c.send('put', '/api/jars/installments/' + id, {
            endDate: null, walletId: defaultWallet
        });
        assert.equal(safeResume.status, 200, JSON.stringify(safeResume.body));
        assert.equal(safeResume.body.data.walletId, defaultWallet);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 1);
    });

    it('reopening an archived wallet is owner-only and restores it without touching money', async () => {
        const c = await client(), other = await client();
        const defaultWallet = await wallet(c, 0, { isDefault: true });
        const source = await wallet(c, 0);
        assert.equal((await c.send('post', '/api/wallets/' + source + '/archive', {})).status, 200);
        const active = await wallet(c, 50);

        assert.equal((await c.send('post', '/api/wallets/not-an-id/unarchive', {})).status, 400);
        assert.equal((await c.send('post', '/api/wallets/' + active + '/unarchive', {})).status, 404,
            'an active wallet is not reopened');
        assert.equal((await other.send('post', '/api/wallets/' + source + '/unarchive', {})).status, 404,
            'another account cannot reopen it');
        assert.equal((await Wallet.findById(source)).archived, true);

        const reopened = await c.send('post', '/api/wallets/' + source + '/unarchive', {});
        assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
        assert.equal(reopened.body.data.archived, false);
        const stored = await Wallet.findById(source);
        assert.equal(stored.archived, false);
        assert.equal(stored.archivedAt, null);
        assert.equal(stored.isDefault, false, 'reopening never takes over the default wallet');
        assert.equal((await Wallet.findById(defaultWallet)).isDefault, true);
        assert.equal((await getAllWalletBalances(c.userId))[source], 0);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 0);
    });

    it('a finite term stays ended when the next cycle crosses year 9999', async () => {
        const c = await client(), defaultWallet = await wallet(c, 0, { isDefault: true });
        const source = await wallet(c, 100);
        const finalDate = '9999-12-31';
        const created = await c.send('post', '/api/jars/installments', {
            name: 'Boundary plan', amount: 100, category: 'Bills', cycle: 'monthly',
            nextDueDate: finalDate, endDate: finalDate, walletId: source
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = created.body.data.id;
        const paid = await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: finalDate });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        assert.match(paid.body.data.nextDueDate, /^10000-/);
        const future = await c.send('patch', '/api/jars/installments/' + id + '/pay', {
            period: paid.body.data.nextDueDate
        });
        assert.equal(future.status, 409);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 1);
        assert.equal((await getAllWalletBalances(c.userId))[source], 0);
        const preflight = await c.agent.get('/api/wallets/' + source + '/pre-archive');
        assert.equal(preflight.status, 200);
        assert.equal(preflight.body.data.canArchiveDirectly, true);
        assert.deepEqual(preflight.body.data.activeInstallments, []);
        assert.equal((await Wallet.findById(defaultWallet)).archived, false);
    });

    it('archiving a mixed wallet reassigns only running recurring items', async () => {
        const c = await client(), replacement = await wallet(c, 0, { isDefault: true });
        const source = await wallet(c, 100);
        const ended = await c.send('post', '/api/jars/installments', {
            name: 'Finished plan', amount: 100, category: 'Bills', cycle: 'monthly',
            nextDueDate: date, endDate: date, walletId: source
        });
        assert.equal(ended.status, 201, JSON.stringify(ended.body));
        assert.equal((await c.send('patch', '/api/jars/installments/' + ended.body.data.id + '/pay', { period: date })).status, 200);
        const running = await c.send('post', '/api/jars/installments', {
            name: 'Running plan', amount: 10, category: 'Bills', cycle: 'monthly',
            nextDueDate: date, walletId: source
        });
        assert.equal(running.status, 201, JSON.stringify(running.body));
        const preflight = await c.agent.get('/api/wallets/' + source + '/pre-archive');
        assert.deepEqual(preflight.body.data.activeInstallments.map(item => item.id), [running.body.data.id]);
        const archived = await c.send('post', '/api/wallets/' + source + '/archive', { replacementWalletId: replacement });
        assert.equal(archived.status, 200, JSON.stringify(archived.body));
        assert.equal((await Installment.findById(ended.body.data.id)).walletId.toString(), source);
        assert.equal((await Installment.findById(running.body.data.id)).walletId.toString(), replacement);
    });

    it('a foreign legacy installment wallet link is refused rather than charging a fallback wallet', async () => {
        const a = await client(), b = await client(), aw = await wallet(a), bw = await wallet(b);
        const id = await installment(a, aw);
        await Installment.updateOne({ _id: id }, { $set: { walletId: bw } });
        assert.equal((await a.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 400);
        assert.equal(await Transaction.countDocuments({ userId: a.userId }), 0);
        assert.equal((await getAllWalletBalances(a.userId))[aw], 1000);
        assert.equal((await getAllWalletBalances(b.userId))[bw], 1000);
    });

    it('deleting an empty legacy jar does not unlock its old generated transfers for editing', async () => {
        const c = await client(), w = await wallet(c, 100), j = await jar(c);
        await Transaction.collection.insertOne({ userId: new mongoose.Types.ObjectId(c.userId), type: 'transfer',
            walletId: new mongoose.Types.ObjectId(w), jarId: new mongoose.Types.ObjectId(j), amount: 10, fee: 0, date: new Date(date), category: 'Jar' });
        assert.equal((await c.send('delete', '/api/jars/' + j)).status, 200);
        const tx = await Transaction.findOne({ userId: c.userId });
        assert.equal(tx.systemGenerated, true);
        assert.equal((await c.send('delete', '/api/spending/' + tx.id)).status, 400);
        assert.equal((await getAllWalletBalances(c.userId))[w], 90);
    });

    it('a refused edit or delete names the feature that owns the transaction', async () => {
        const c = await client(), w = await wallet(c), target = await wallet(c, 0), j = await jar(c), gone = await jar(c), bill = await installment(c, w);
        assert.equal((await c.send('patch', '/api/jars/' + j + '/deposit', { amount: 10, walletId: w })).status, 200);
        assert.equal((await c.send('patch', '/api/jars/' + gone + '/deposit', { amount: 11, walletId: w })).status, 200);
        assert.equal((await c.send('patch', '/api/jars/' + gone + '/withdraw', { amount: 11, walletId: w })).status, 200);
        assert.equal((await c.send('delete', '/api/jars/' + gone)).status, 200);
        assert.equal((await c.send('patch', '/api/jars/installments/' + bill + '/pay', { period: date, walletId: w })).status, 200);
        assert.equal((await c.send('put', '/api/jars/installments/' + bill, { walletId: target })).status, 200);
        assert.equal((await c.send('post', '/api/wallets/' + w + '/archive', { transferToWalletId: target })).status, 200);
        for (const [filter, expected] of [
            [{ jarId: j }, /Hũ tiết kiệm/], [{ installmentId: bill }, /Khoản định kỳ.*⋮.*"Hoàn tác lần trả gần nhất"/],
            [{ toWalletId: target, walletId: w }, /khi đóng ví/], [{ amount: 11, walletId: w }, /ứng dụng tự tạo/]
        ]) {
            const tx = await Transaction.findOne({ userId: c.userId, ...filter });
            for (const [method, body] of [['put', spending(target, 1)], ['delete', undefined]]) {
                const response = await c.send(method, '/api/spending/' + tx.id, body);
                assert.equal(response.status, 400);
                assert.match(response.body.message, expected);
            }
        }
    });

    it('rejects unsafe sum across wallets and jars without committing the new jar', async () => {
        const c = await client(); await wallet(c, Number.MAX_SAFE_INTEGER);
        const response = await c.send('post', '/api/jars', { name: 'Overflow', target: 10, current: 1 });
        assert.equal(response.status, 409);
        assert.equal(await Jar.countDocuments({ userId: c.userId }), 0);
    });

    it('income deletion rolls back when its money has already been spent', async () => {
        const c = await client(), w = await wallet(c, 0);
        const income = await c.send('post', '/api/spending', spending(w, 100, { type: 'income' }));
        assert.equal(income.status, 201);
        assert.equal((await c.send('post', '/api/spending', spending(w, 80))).status, 201);
        assert.equal((await c.send('delete', '/api/spending/' + income.body.data.id)).status, 409);
        assert.equal((await getAllWalletBalances(c.userId))[w], 20);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 2);
    });

    it('a transient error after a ledger insert retries without duplicate money or receipt', async () => {
        const c = await client(), w = await wallet(c, 100), key = crypto.randomUUID();
        const original = Transaction.create;
        let attempts = 0;
        Transaction.create = async function (...args) {
            const result = await original.apply(this, args);
            if (++attempts === 1) {
                const error = new mongoose.mongo.MongoServerError({ message: 'Injected transient failure' });
                error.addErrorLabel('TransientTransactionError');
                throw error;
            }
            return result;
        };
        try {
            const response = await c.send('post', '/api/spending', spending(w, 70), key);
            assert.equal(response.status, 201, JSON.stringify(response.body));
        } finally { Transaction.create = original; }
        assert.equal(attempts, 2);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 1);
        assert.equal(await Receipt.countDocuments({ userId: c.userId, key }), 1);
        assert.equal((await getAllWalletBalances(c.userId))[w], 30);
    });

    it('wallet removal racing an expense has a serial outcome and conserved remaining funds', async () => {
        const c = await client(), source = await wallet(c, 100), target = await wallet(c, 0, { isDefault: true });
        const results = await Promise.all([
            c.send('delete', '/api/wallets/' + source),
            c.send('post', '/api/spending', spending(source, 70))
        ]);
        assert.equal(results[0].status, 200);
        assert.ok([201, 400].includes(results[1].status));
        const spent = results[1].status === 201 ? 70 : 0;
        assert.equal((await getAllWalletBalances(c.userId))[target], 100 - spent);
        assert.equal(await Transaction.countDocuments({ userId: c.userId, walletId: source }), 0);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), spent ? 1 : 0);
    });

    it('deeply nested bodies are rejected without an unhandled async failure or mutation', async () => {
        const c = await client(), w = await wallet(c, 100);
        let value = {};
        for (let depth = 0; depth < 40; depth += 1) value = { nested: value };
        const response = await c.send('post', '/api/spending', { ...spending(w, 1), extra: value });
        assert.equal(response.status, 400);
        assert.equal(await Transaction.countDocuments({ userId: c.userId }), 0);
        assert.equal((await c.agent.get('/api/health')).status, 200);
    });
    it('recurring income credits the wallet as income, keeps its type and cannot be received twice', async () => {
        const c = await client(), w = await wallet(c, 1000);
        const created = await c.send('post', '/api/jars/installments', {
            type: 'income', name: 'Salary', amount: 500, category: 'Salary', cycle: 'monthly', nextDueDate: date, walletId: w
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = created.body.data.id;
        assert.equal(created.body.data.type, 'income');
        assert.equal((await c.send('post', '/api/jars/installments', {
            type: 'transfer', name: 'Bad', amount: 1, category: 'Salary', cycle: 'monthly', nextDueDate: date
        })).status, 400);
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { type: 'expense' })).status, 400);

        const received = await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date });
        assert.equal(received.status, 200, JSON.stringify(received.body));
        assert.equal(received.body.data.nextDueDate, '2026-10-21');
        assert.equal((await getAllWalletBalances(c.userId))[w], 1500);
        const [tx] = await Transaction.find({ installmentId: id });
        assert.equal(tx.type, 'income'); assert.equal(tx.category, 'Salary');
        assert.equal(tx.desc, 'Thu nhập định kỳ: Salary'); assert.equal(tx.period, date);
        assert.equal((await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date })).status, 409);
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { name: 'Wage' })).status, 200);
        assert.equal((await Transaction.findById(tx.id)).desc, 'Thu nhập định kỳ: Wage');
        assert.equal((await getAllWalletBalances(c.userId))[w], 1500);
    });

    it('a recurring bill larger than the wallet balance is rejected without recording anything', async () => {
        const c = await client(), w = await wallet(c, 50), id = await installment(c, w);
        const response = await c.send('patch', '/api/jars/installments/' + id + '/pay', { period: date });
        assert.equal(response.status, 409, JSON.stringify(response.body));
        assert.equal((await getAllWalletBalances(c.userId))[w], 50);
        assert.equal(await Transaction.countDocuments({ installmentId: id }), 0);
        const item = await Installment.findById(id);
        assert.equal(item.nextDueDate, date); assert.equal(item.totalPaid, 0);
        assert.equal(item.type, 'expense');
    });

    /** Khoản định kỳ đã trả một kỳ, kèm hàm gọi nhanh cho các ca hoàn tác. */
    async function paidItem(c, walletId, extra = {}) {
        const created = await c.send('post', '/api/jars/installments', { name: 'Rent', amount: 100, category: 'Bills',
            cycle: 'monthly', nextDueDate: '2026-01-31', walletId, ...extra });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const url = '/api/jars/installments/' + created.body.data.id;
        const pay = period => c.send('patch', url + '/pay', { period });
        const undo = (period, key) => c.send('post', url + '/undo-pay', { period }, key);
        const paid = await pay(created.body.data.nextDueDate);
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        return { id: created.body.data.id, url, pay, undo };
    }

    it('undoing the latest payment restores the wallet, schedule and history once, and the period can be paid again', async () => {
        const c = await client(), w = await wallet(c, 1000), bill = await paidItem(c, w);
        assert.equal((await bill.pay('2026-02-28')).status, 200);
        const [first, second] = await Transaction.find({ installmentId: bill.id }).sort({ period: 1 });
        const key = crypto.randomUUID();
        const undone = await bill.undo('2026-02-28', key);
        assert.equal(undone.status, 200, JSON.stringify(undone.body));
        assert.deepEqual((await bill.undo('2026-02-28', key)).body, undone.body, 'a retry replays the answer');
        assert.equal((await getAllWalletBalances(c.userId))[w], 900);
        assert.deepEqual((await Transaction.find({ installmentId: bill.id })).map(tx => tx.id), [first.id]);
        const item = await Installment.findById(bill.id);
        assert.deepEqual([item.nextDueDate, item.dueDay, item.totalPaid, item.history.map(entry => entry.cycleDate)],
            ['2026-02-28', 31, 100, ['2026-01-31']]);
        const revisions = await TransactionRevision.find({ userId: c.userId, transactionId: second.id });
        assert.deepEqual(revisions.map(({ action, before, after }) => [action, before.period, before.amount, after]),
            [['delete', '2026-02-28', 100, null]]);
        // Bản ghi xoá này không khôi phục được từ Lịch sử, nếu không kỳ đó sẽ có hai lần trả.
        assert.equal((await c.send('post', '/api/spending/' + second.id + '/restore', {})).status, 400);

        const again = await bill.pay('2026-02-28');
        assert.equal(again.status, 200, JSON.stringify(again.body));
        assert.equal(again.body.data.nextDueDate, '2026-03-31');
        assert.equal((await getAllWalletBalances(c.userId))[w], 800);
        assert.equal((await Installment.findById(bill.id)).totalPaid, 200);
    });

    it('two undo requests racing for one payment refund it once', async () => {
        const c = await client(), w = await wallet(c, 1000), bill = await paidItem(c, w);
        // Sửa số tiền sau khi trả: hoàn tác vẫn theo số tiền đã ghi sổ.
        assert.equal((await c.send('put', bill.url, { amount: 250 })).status, 200);
        const responses = await Promise.all([bill.undo('2026-01-31'), bill.undo('2026-01-31')]);
        assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
        assert.equal((await getAllWalletBalances(c.userId))[w], 1000);
        assert.equal((await Installment.findById(bill.id)).totalPaid, 0);
        assert.equal(await Transaction.countDocuments({ installmentId: bill.id }), 0);
    });

    it('undo is refused for another payment, an edited schedule, a foreign item and a bad period, without writing anything', async () => {
        const c = await client(), other = await client(), w = await wallet(c, 1000), bill = await paidItem(c, w);
        assert.equal((await bill.pay('2026-02-28')).status, 200);
        const refuse = async (response, status, message) => {
            assert.deepEqual([response.status, response.body.message], [status, message]);
            assert.equal((await getAllWalletBalances(c.userId))[w], 800);
            assert.equal(await Transaction.countDocuments({ installmentId: bill.id }), 2);
        };
        await refuse(await bill.undo('2026-01-31'), 409, 'Chỉ hoàn tác được lần trả gần nhất.');
        await refuse(await bill.undo('2026-02-30'), 400, 'Kỳ cần hoàn tác không hợp lệ.');
        await refuse(await bill.undo({ $ne: null }), 400, 'Kỳ cần hoàn tác không hợp lệ.');
        await refuse(await other.send('post', bill.url + '/undo-pay', { period: '2026-02-28' }), 404, 'Không tìm thấy khoản định kỳ.');
        // Dời trong cùng tháng với kỳ kế: 31/3 → 15/3.
        assert.equal((await c.send('put', bill.url, { nextDueDate: '2026-03-15' })).status, 200);
        await refuse(await bill.undo('2026-02-28'), 409,
            'Lịch của khoản này đã được sửa sau lần trả đó, nên không hoàn tác được.');
    });

    it('undo is refused once the wallet is closed or the received money has been spent', async () => {
        const c = await client();
        await wallet(c, 0, { isDefault: true });
        const closing = await wallet(c, 100), bill = await paidItem(c, closing, { endDate: '2026-01-31' });
        assert.equal((await c.send('post', '/api/wallets/' + closing + '/archive', {})).status, 200);
        const closed = await bill.undo('2026-01-31');
        assert.deepEqual([closed.status, closed.body.message],
            [409, 'Ví của lần trả này đã đóng. Hãy mở lại ví trước khi hoàn tác.']);

        const w = await wallet(c, 0), wage = await paidItem(c, w, { type: 'income', name: 'Wage', amount: 500, category: 'Salary' });
        const spent = await c.send('post', '/api/spending', spending(w, 200));
        assert.equal(spent.status, 201, JSON.stringify(spent.body));
        const short = await wage.undo('2026-01-31');
        assert.deepEqual([short.status, short.body.message],
            [409, 'Tiền của khoản thu này đã được dùng, số dư ví không đủ để hoàn tác.']);
        assert.equal((await getAllWalletBalances(c.userId))[w], 300);
        assert.equal((await Installment.findById(wage.id)).nextDueDate, '2026-02-28');

        assert.equal((await c.send('delete', '/api/spending/' + spent.body.data.id)).status, 200);
        assert.equal((await wage.undo('2026-01-31')).status, 200);
        assert.equal((await getAllWalletBalances(c.userId))[w], 0);
    });

    it('a recurring item with text that is too long or of the wrong type is refused with a reason, not a server error', async () => {
        const c = await client(), w = await wallet(c, 1000), id = await installment(c, w);
        const valid = { name: 'Rent', icon: 'home', amount: 100, category: 'Bills', cycle: 'monthly', nextDueDate: date, walletId: w };
        const cases = [
            [{ name: 'x'.repeat(61) }, 'Tên khoản định kỳ phải là chữ, tối đa 60 ký tự.'],
            [{ name: { a: 1 } }, 'Tên khoản định kỳ phải là chữ, tối đa 60 ký tự.'],
            [{ icon: 'x'.repeat(9) }, 'Biểu tượng khoản định kỳ không hợp lệ.'],
            [{ icon: ['a'] }, 'Biểu tượng khoản định kỳ không hợp lệ.'],
            [{ category: 'x'.repeat(51) }, 'Danh mục khoản định kỳ phải là chữ, tối đa 50 ký tự.'],
            [{ category: 7 }, 'Danh mục khoản định kỳ phải là chữ, tối đa 50 ký tự.']
        ];
        for (const [body, message] of cases) {
            for (const response of [await c.send('post', '/api/jars/installments', { ...valid, ...body }),
                await c.send('put', '/api/jars/installments/' + id, body)]) {
                assert.deepEqual([response.status, response.body.message], [400, message], JSON.stringify(body));
            }
        }
        assert.equal(await Installment.countDocuments({ userId: c.userId }), 1);
        const longest = { name: ' ' + 'n'.repeat(60) + ' ', icon: '12345678', category: 'c'.repeat(50) };
        assert.equal((await c.send('post', '/api/jars/installments', { ...valid, ...longest })).status, 201);
        // Khoản cũ có danh mục dài hơn vẫn sửa được những chỗ khác, vì form gửi lại mọi trường.
        await Installment.updateOne({ _id: id }, { $set: { category: 'c'.repeat(70) } });
        assert.equal((await c.send('put', '/api/jars/installments/' + id, { name: 'Rent', category: 'c'.repeat(70), icon: 'x' })).status, 200);
    });

    it('renaming or recategorising a recurring item records what changed in each of its transactions', async () => {
        const c = await client(), w = await wallet(c, 1000), bill = await paidItem(c, w);
        assert.equal((await bill.pay('2026-02-28')).status, 200);
        const manual = (await c.send('post', '/api/spending', spending(w, 10))).body.data.id;
        const history = async () => (await TransactionRevision.find({ userId: c.userId }).sort({ _id: 1 })).map(
            ({ action, changedFields, before, after }) => [action, [...changedFields], before.category, after.category, before.desc, after.desc]);
        const edit = async body => {
            const response = await c.send('put', bill.url, body);
            assert.equal(response.status, 200, JSON.stringify(response.body));
        };
        await edit({ name: 'Home', category: 'Housing' });
        const row = ['update', ['desc', 'category'], 'Bills', 'Housing', 'Thanh toán định kỳ: Rent', 'Thanh toán định kỳ: Home'];
        assert.deepEqual(await history(), [row, row]);
        assert.deepEqual((await Transaction.find({ installmentId: bill.id })).map(tx => [tx.category, tx.desc]),
            Array(2).fill(['Housing', 'Thanh toán định kỳ: Home']));
        await edit({ name: 'Home', category: 'Housing', amount: 120 });
        assert.equal((await history()).length, 2, 'nothing changed in the ledger');
        assert.equal((await Transaction.findById(manual)).category, 'Food');
    });

    it('only recurring expenses add their category to the spending categories', async () => {
        const c = await client(), w = await wallet(c, 1000);
        const names = async () => (await Category.find({ userId: c.userId }).sort({ name: 1 })).map(category => category.name);
        const wage = await paidItem(c, w, { type: 'income', name: 'Wage', category: 'Salary' });
        assert.deepEqual(await names(), []);
        assert.equal((await c.send('put', wage.url, { category: 'Bonus' })).status, 200);
        assert.deepEqual(await names(), []);
        const bill = await paidItem(c, w);
        assert.deepEqual(await names(), ['Bills']);
        // Đổi danh mục của khoản thu không được xóa danh mục chi trùng tên mà người dùng đã đặt.
        assert.equal((await c.send('put', '/api/spending/categories', { categories: ['Bills', 'Bonus'] })).status, 200);
        assert.equal((await c.send('put', wage.url, { category: 'Salary' })).status, 200);
        assert.deepEqual(await names(), ['Bills', 'Bonus']);
        assert.equal((await c.send('put', bill.url, { category: 'Housing' })).status, 200);
        assert.deepEqual(await names(), ['Bonus', 'Housing']);
        // Hạn mức đã bỏ được lưu là 0 nên không giữ danh mục lại; hạn mức còn hiệu lực thì có.
        await Budget.create({ userId: c.userId, category: 'Housing', month: '2026-12', limit: 0 });
        assert.equal((await c.send('put', bill.url, { category: 'Rent' })).status, 200);
        assert.deepEqual(await names(), ['Bonus', 'Rent']);
        await Budget.create({ userId: c.userId, category: 'Rent', month: '2026-12', limit: 500 });
        assert.equal((await c.send('put', bill.url, { category: 'Home' })).status, 200);
        assert.deepEqual(await names(), ['Bonus', 'Home', 'Rent']);
    });

    it('CSV import is all-or-nothing, skips rows already in the ledger and never overdraws the wallet', async () => {
        const c = await client(), w = await wallet(c, 1000), other = await client(), foreign = await wallet(other, 1000);
        const rows = [
            { date, type: 'expense', amount: 200, category: 'Food', desc: 'Lunch' },
            { date, type: 'expense', amount: 200, category: 'Food', desc: 'Lunch' },
            { date: '2026-09-20', type: 'income', amount: 500, category: 'Salary', desc: 'Bonus' }
        ];
        const count = () => Transaction.countDocuments({ userId: c.userId });
        const before = await count();

        for (const bad of [
            { walletId: w, rows: [] }, { walletId: w, rows: 'x' }, { rows },
            { walletId: foreign, rows },
            { walletId: w, rows: Array.from({ length: 501 }, () => rows[0]) }
        ]) assert.equal((await c.send('post', '/api/spending/import', bad)).status, 400, JSON.stringify(bad).slice(0, 80));

        const invalid = await c.send('post', '/api/spending/import', { walletId: w, rows: [rows[0],
            { ...rows[0], amount: 10.5 }, { ...rows[0], type: 'transfer' }, { ...rows[0], date: '2999-01-01' },
            { ...rows[0], date: '2026-02-30' }, { ...rows[0], category: '' }, null] });
        assert.equal(invalid.status, 400);
        assert.deepEqual(invalid.body.invalidRows, [2, 3, 4, 5, 6, 7]);
        assert.equal(await count(), before);

        const overdraw = await c.send('post', '/api/spending/import', { walletId: w,
            rows: [{ date, type: 'expense', amount: 5000, category: 'Food', desc: 'Too much' }] });
        assert.equal(overdraw.status, 409, JSON.stringify(overdraw.body));
        assert.equal(await count(), before);
        assert.equal((await getAllWalletBalances(c.userId))[w], 1000);

        const key = crypto.randomUUID();
        const first = await c.send('post', '/api/spending/import', { walletId: w, rows }, key);
        assert.equal(first.status, 201, JSON.stringify(first.body));
        assert.deepEqual(first.body.data, { imported: 3, skipped: 0 });
        assert.equal((await getAllWalletBalances(c.userId))[w], 1100);
        assert.deepEqual((await c.send('post', '/api/spending/import', { walletId: w, rows }, key)).body.data, { imported: 3, skipped: 0 });
        assert.equal(await count(), before + 3);

        const again = await c.send('post', '/api/spending/import', { walletId: w,
            rows: [...rows, { date, type: 'expense', amount: 50, category: 'Food', desc: 'Coffee' }] });
        assert.deepEqual(again.body.data, { imported: 1, skipped: 3 });
        assert.equal((await getAllWalletBalances(c.userId))[w], 1050);
        const forced = await c.send('post', '/api/spending/import', { walletId: w, rows: [rows[2]], skipDuplicates: false });
        assert.deepEqual(forced.body.data, { imported: 1, skipped: 0 });
        assert.equal((await getAllWalletBalances(c.userId))[w], 1550);
        const imported = await Transaction.findOne({ userId: c.userId, desc: 'Coffee' });
        assert.equal(imported.date.toISOString().slice(0, 10), date);
        assert.equal(imported.systemGenerated, false);

        // Cả file là một lệnh ghi, nhưng schema và hook của Transaction vẫn được chạy cho từng dòng.
        const inserts = [], record = event => { if (event.commandName === 'insert') inserts.push(event.command.insert); };
        const mongo = mongoose.connection.getClient();
        mongo.on('commandStarted', record);
        try {
            const many = Array.from({ length: 200 }, (_, i) => ({ date, type: 'expense', amount: 1, category: 'Food', desc: 'Row ' + i }));
            assert.equal((await c.send('post', '/api/spending/import', { walletId: w, rows: many })).body.data.imported, 200);
        } finally { mongo.off('commandStarted', record); }
        assert.equal(inserts.filter(name => name === 'transactions').length, 1);
        const row = { userId: c.userId, walletId: w, type: 'transfer', amount: 1, category: 'Jar', date: new Date(date) };
        const [linked] = await Transaction.insertMany([{ ...row, jarId: new mongoose.Types.ObjectId() }]);
        assert.equal(linked.systemGenerated, true);
        const total = await count();
        await assert.rejects(Transaction.insertMany([row, { ...row, amount: 1.5 }]), { name: 'ValidationError' });
        assert.equal(await count(), total);
    });


    it('development cleanup removes every collection of the selected account and nothing else', async () => {
        const connection = await mongoose.createConnection(db.getUri('caltdhy_test')).asPromise();
        try {
            const selected = new mongoose.Types.ObjectId(), untouched = new mongoose.Types.ObjectId();
            for (const name of ['users', 'moneylocks']) {
                await connection.db.collection(name).insertMany([{ _id: selected }, { _id: untouched }]);
            }
            const { cleanup, COLLECTIONS } = require('../scripts/cleanup-users');
            const owned = COLLECTIONS.filter(name => !['users', 'moneylocks'].includes(name));
            for (const name of owned) {
                await connection.db.collection(name).insertMany([{ userId: selected }, { userId: untouched }]);
            }
            const options = { mongoUri: db.getUri('caltdhy_test'), expectedDb: 'caltdhy_test', userIds: [selected.toString()] };
            const preview = await cleanup(options);
            assert.equal(preview.counts.moneylocks, 1); assert.equal(preview.counts.authsessions, 1);
            assert.equal(preview.counts.expectedhighspenddays, 1);
            assert.equal(preview.counts.transactionrevisions, 1);
            assert.equal(await connection.db.collection('users').countDocuments(), 2);
            const result = await cleanup({ ...options, apply: true, confirm: preview.confirmation });
            assert.equal(result.deleted.idempotencyreceipts, 1);
            assert.equal(result.deleted.expectedhighspenddays, 1);
            assert.equal(result.deleted.transactionrevisions, 1);
            assert.equal(result.deleted.debts, 1);
            assert.equal(result.deleted.financesettings, 1);
            assert.equal(result.deleted.walletactivities, 1);
            for (const name of COLLECTIONS) {
                const filter = ['users', 'moneylocks'].includes(name) ? { _id: untouched } : { userId: untouched };
                assert.equal(await connection.db.collection(name).countDocuments(), 1);
                assert.equal(await connection.db.collection(name).countDocuments(filter), 1);
            }
        } finally { await connection.close(); }
    });

    it('server balances sum income, expense fees and transfers exactly and the wallet list returns them', async () => {
        const c = await client(), a = await wallet(c, 1000), b = await wallet(c, 250);
        for (const body of [
            { type: 'income', walletId: a, amount: 5000, category: 'Salary', date },
            spending(a, 300, { fee: 7 }),
            { type: 'transfer', walletId: a, toWalletId: b, amount: 1200, fee: 11, category: 'Chuyển tiền', date: '2026-08-02' },
            spending(b, 50, { date: '2025-01-15' })
        ]) {
            const response = await c.send('post', '/api/spending', body);
            assert.equal(response.status, 201, JSON.stringify(response.body));
        }
        // Reference: the per-row sum the server used before it aggregated in MongoDB.
        const expected = { [a]: 1000, [b]: 250 };
        for (const row of await Transaction.find({ userId: c.userId }).lean()) {
            const id = String(row.walletId), to = row.toWalletId && String(row.toWalletId);
            if (row.type === 'income') expected[id] += row.amount;
            else if (row.type === 'expense') expected[id] -= row.amount + row.fee;
            else { expected[id] -= row.amount + row.fee; expected[to] += row.amount; }
        }
        const balances = await getAllWalletBalances(c.userId);
        assert.equal(balances[a], 1000 + 5000 - 307 - 1211);
        assert.equal(balances[b], 250 + 1200 - 50);
        assert.equal(balances[a], expected[a]);
        assert.equal(balances[b], expected[b]);
        const list = await c.agent.get('/api/wallets?includeArchived=true');
        assert.equal(list.status, 200);
        assert.equal(list.body.balances[a], balances[a]);
        assert.equal(list.body.balances[b], balances[b]);
        const direct = await c.agent.get('/api/wallets/balances');
        assert.deepEqual(direct.body.data, list.body.balances);
    });

    it('server balances still refuse a stored amount that is fractional or outside the safe range', async () => {
        for (const amount of [1.5, Number.MAX_SAFE_INTEGER + 2]) {
            const c = await client(), w = await wallet(c, 100);
            await Transaction.collection.insertOne({ userId: new mongoose.Types.ObjectId(c.userId), type: 'expense',
                amount, fee: 0, category: 'Food', date: new Date(date + 'T00:00:00.000Z'), walletId: new mongoose.Types.ObjectId(w) });
            await assert.rejects(getAllWalletBalances(c.userId), /Invalid stored money value/);
        }
    });

    // Mọi route GET đi qua financialRequest; thêm route đọc mới thì thêm vào đây.
    const reads = (walletId, transactionId) => ['/api/spending?range=1', `/api/spending/${transactionId}/history`,
        '/api/spending/budget', '/api/spending/categories', '/api/wallets?includeArchived=true', '/api/wallets/balances',
        `/api/wallets/${walletId}/pre-archive`, '/api/jars', '/api/jars/installments', '/api/spending/export'];

    it('reads answer from the last committed ledger while a write still holds the money fence', async () => {
        const c = await client(), w = await wallet(c, 1000);
        const first = (await c.send('post', '/api/spending', spending(w, 100))).body.data.id;
        const userId = new mongoose.Types.ObjectId(c.userId);
        const session = await mongoose.startSession();
        let blocked;
        try {
            // Lệnh ghi đang dở: đã cầm khoá và ghi sổ, nhưng chưa commit.
            session.startTransaction();
            await MoneyLock.updateOne({ _id: userId }, { $set: { token: crypto.randomUUID() } }, { session });
            await Transaction.create([{ userId, walletId: w, type: 'expense', amount: 300, category: 'Food', date }], { session });
            const timeout = new Promise((resolve, reject) => {
                blocked = setTimeout(() => reject(new Error('A read waited for the money fence.')), 5000);
            });
            const answers = await Promise.race([timeout, Promise.all(reads(w, first).map(url => c.agent.get(url)))]);
            assert.deepEqual(answers.map(r => r.status), answers.map(() => 200));
            assert.equal(answers[0].body.data.length, 1);
            assert.equal(answers[4].body.balances[w], 900);
            assert.equal(answers[5].body.data[w], 900);
            await session.commitTransaction();
        } finally {
            clearTimeout(blocked);
            if (session.inTransaction()) await session.abortTransaction();
            await session.endSession();
        }
        assert.equal((await c.agent.get('/api/spending')).body.data.length, 2);
        assert.equal((await c.agent.get('/api/wallets/balances')).body.data[w], 600);
    });

    it('read routes never write, so they are safe without the money fence', async () => {
        const c = await client(), w = await wallet(c, 1000), j = await jar(c, 100);
        await installment(c, w);
        assert.equal((await c.send('patch', '/api/jars/' + j + '/deposit', { amount: 10, walletId: w })).status, 200);
        const first = (await c.send('post', '/api/spending', spending(w, 100))).body.data.id;
        const writes = [];
        const record = (event) => {
            const collection = event.command[event.commandName];
            // Phiên đăng nhập ghi "hoạt động gần nhất" bên ngoài sổ tiền.
            if (['insert', 'update', 'delete', 'findAndModify'].includes(event.commandName) && collection !== 'authsessions') {
                writes.push(event.commandName + ' ' + collection);
            }
        };
        const mongo = mongoose.connection.getClient();
        mongo.on('commandStarted', record);
        try {
            for (const url of reads(w, first)) {
                const response = await c.agent.get(url);
                assert.equal(response.status, 200, url + ' ' + JSON.stringify(response.body));
                assert.deepEqual(writes, [], url);
            }
        } finally { mongo.off('commandStarted', record); }
    });

    it('only the reviewed routes that cannot move money skip the balance check', () => {
        const skipped = [];
        const walk = (stack, prefix) => {
            for (const layer of stack) {
                if (layer.route) {
                    for (const { handle, method } of layer.route.stack) {
                        if (handle.verifiesBalances === false) skipped.push(method.toUpperCase() + ' ' + prefix + layer.route.path);
                    }
                } else if (layer.name === 'router') walk(layer.handle.stack, prefix);
            }
        };
        for (const [prefix, file] of [['/api/spending', 'spending'], ['/api/debts', 'debts'], ['/api/jars', 'jars'], ['/api/wallets', 'wallets']]) {
            walk(require('../routes/' + file).stack, prefix);
        }
        // Thêm route vào đây chỉ khi nó không ghi vào ví, giao dịch, hũ hay số tiền của khoản định kỳ.
        assert.deepEqual(skipped.sort(), [
            'DELETE /api/debts/:id',
            'DELETE /api/debts/:id/payments/:paymentId',
            'PATCH /api/jars/installments/:id/toggle',
            'POST /api/debts/',
            'POST /api/debts/:id/payments',
            'PUT /api/debts/:id',
            'PUT /api/spending/budget',
            'PUT /api/spending/categories'
        ]);
    });

    it('routes without a balance check leave money alone and stay locked, idempotent writes; the others still sum the ledger', async () => {
        const c = await client(), w = await wallet(c, 1000), j = await jar(c, 100), bill = await installment(c, w);
        const entry = (await c.send('post', '/api/spending', spending(w, 100))).body.data.id;
        const seen = [];
        const record = (event) => seen.push({ name: event.commandName, collection: event.command[event.commandName] });
        const mongo = mongoose.connection.getClient();
        const run = async (method, url, body, status) => {
            seen.length = 0;
            const key = crypto.randomUUID(), response = await c.send(method, url, body, key);
            assert.equal(response.status, status, url + ' ' + JSON.stringify(response.body));
            const commands = seen.slice();
            assert.deepEqual((await c.send(method, url, body, key)).body, response.body, 'a retry replays the answer: ' + url);
            return { body: response.body, commands };
        };
        const sumsLedger = commands => commands.some(({ name, collection }) => name === 'aggregate' && collection === 'transactions');
        const balances = await getAllWalletBalances(c.userId);
        mongo.on('commandStarted', record);
        try {
            const created = await run('post', '/api/debts', { direction: 'lent', person: 'An', amount: 500, startDate: date }, 201);
            const debt = '/api/debts/' + created.body.data.id;
            const payment = await run('post', debt + '/payments', { amount: 200, date }, 201);
            const quiet = [created, payment,
                await run('put', debt, { note: 'x' }, 200),
                await run('delete', debt + '/payments/' + payment.body.data.payments[0].id, undefined, 200),
                await run('delete', debt, undefined, 200),
                await run('put', '/api/spending/budget?month=2099-01', { budgets: { Food: 5000 } }, 200),
                await run('put', '/api/spending/categories', { categories: ['Food', 'Bills'] }, 200),
                await run('patch', '/api/jars/installments/' + bill + '/toggle', undefined, 200)];
            for (const { commands } of quiet) {
                assert.equal(sumsLedger(commands), false);
                assert.ok(commands.some(({ name, collection }) => name === 'update' && collection === 'moneylocks'));
                assert.ok(commands.some(({ name, collection }) => name === 'insert' && collection === 'idempotencyreceipts'));
                const moneyWrites = commands.filter(({ name, collection }) => ['insert', 'update', 'delete', 'findAndModify'].includes(name)
                    && ['wallets', 'transactions', 'jars'].includes(collection));
                assert.deepEqual(moneyWrites, []);
            }
            const checked = [
                await run('post', '/api/spending', spending(w, 10), 201),
                await run('put', '/api/spending/' + entry, spending(w, 90), 200),
                await run('patch', '/api/jars/' + j + '/deposit', { amount: 5, walletId: w }, 200),
                await run('put', '/api/jars/installments/' + bill, { amount: 120 }, 200),
                await run('put', '/api/wallets/' + w, { name: 'Renamed' }, 200),
                await run('delete', '/api/spending/' + entry, undefined, 200)
            ];
            for (const { commands } of checked) {
                assert.equal(sumsLedger(commands), true);
                // One wallet read for the check itself, not two.
                const check = commands.slice(commands.findIndex(({ name, collection }) => name === 'aggregate' && collection === 'transactions'));
                assert.equal(check.filter(({ name, collection }) => name === 'find' && collection === 'wallets').length, 0);
            }
        } finally { mongo.off('commandStarted', record); }
        assert.equal((await getAllWalletBalances(c.userId))[w], balances[w] + 100 - 10 - 5);
        assert.equal((await c.send('post', '/api/spending', spending(w, 1000000))).status, 409);
    });

    it('a write that meets an account being deleted is refused and leaves nothing behind; a first write still creates its fence', async () => {
        const { runWithMoneyLock } = require('../utils/financialRequest');
        for (const [url, body, model] of [
            ['/api/wallets', { name: 'Late', initialBalance: 5 }, Wallet],
            ['/api/jars', { name: 'Late', target: 100, current: 0 }, Jar],
            ['/api/debts', { direction: 'lent', person: 'An', amount: 5, startDate: date }, mongoose.models.Debt]
        ]) {
            const c = await client(); await wallet(c);
            const userId = new mongoose.Types.ObjectId(c.userId), session = await mongoose.startSession();
            const key = crypto.randomUUID();
            let pending;
            try {
                // Lệnh xóa tài khoản đã cầm khoá và xóa xong nhưng chưa commit, thì lệnh tạo tới.
                session.startTransaction();
                await MoneyLock.updateOne({ _id: userId }, { $set: { token: crypto.randomUUID() } }, { session });
                await Wallet.deleteMany({ userId }, { session });
                await MoneyLock.deleteOne({ _id: userId }, { session });
                await User.deleteOne({ _id: userId }, { session });
                pending = c.send('post', url, body, key).then(response => response);
                await new Promise(resolve => setTimeout(resolve, 200));
                await session.commitTransaction();
            } finally { await session.endSession(); }
            const response = await pending;
            assert.equal(await model.countDocuments({ userId }), 0, url + ' left an orphan');
            assert.equal(await MoneyLock.countDocuments({ _id: userId }), 0, url + ' recreated the fence');
            assert.equal(await Receipt.countDocuments({ key }), 0);
            assert.equal(response.status, 401, url + ' ' + JSON.stringify(response.body));
        }
        // Lệnh đã qua bước đăng nhập nhưng tới khoá sau khi tài khoản mất hẳn.
        const gone = new mongoose.Types.ObjectId();
        let ran = false;
        await assert.rejects(runWithMoneyLock(gone, async () => { ran = true; }));
        assert.equal(ran, false);
        assert.equal(await MoneyLock.countDocuments({ _id: gone }), 0);

        // Tài khoản chưa có khoá: nhiều lệnh ghi đầu tiên cùng lúc đều được, và chỉ một khoá được tạo.
        const fresh = await client();
        assert.equal(await MoneyLock.countDocuments({ _id: fresh.userId }), 0);
        const first = await Promise.all(Array.from({ length: 6 }, (_, i) => fresh.send('post', '/api/wallets', { name: 'W' + i, initialBalance: i })));
        assert.deepEqual(first.map(response => response.status), first.map(() => 201), JSON.stringify(first.map(response => response.body)));
        assert.deepEqual((await Wallet.find({ userId: fresh.userId, name: /^W/ }).lean()).map(item => item.name).sort(), ['W0', 'W1', 'W2', 'W3', 'W4', 'W5']);
        assert.deepEqual((await Wallet.find({ userId: fresh.userId, name: /^[^W]/ }).lean()).map(item => item.name), ['Tiền mặt'], 'the wallet made at sign-up');
        assert.equal(await MoneyLock.countDocuments({ _id: fresh.userId }), 1);
    });

    it('opening the app in several tabs at once creates exactly one starting wallet', async () => {
        for (let round = 0; round < 5; round += 1) {
            const c = await client();
            const tabs = await Promise.all(Array.from({ length: 5 }, () => c.agent.get('/api/wallets?includeArchived=true')));
            assert.deepEqual(tabs.map(r => r.status), [200, 200, 200, 200, 200]);
            const wallets = await Wallet.find({ userId: c.userId });
            assert.equal(wallets.length, 1);
            assert.equal(wallets[0].isDefault, true);
            for (const tab of tabs) assert.deepEqual(tab.body.data.map(item => item.id), [wallets[0].id]);
        }
    });

    it('every read during transfers sees one whole ledger, never half a transfer', async () => {
        const c = await client(), a = await wallet(c, 1000), b = await wallet(c, 1000);
        // Supertest đóng server khi request đã mở nó xong, làm rớt các request gối đầu; ở đây giữ server mở.
        const server = c.agent.app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        let moving = true;
        const transfers = (async () => {
            for (let i = 0; i < 12; i += 1) {
                const [from, to] = i % 2 ? [b, a] : [a, b];
                const response = await c.send('post', '/api/spending', { type: 'transfer', walletId: from, toWalletId: to,
                    amount: 400, category: 'Chuyển tiền', date });
                assert.equal(response.status, 201, JSON.stringify(response.body));
            }
        })().finally(() => { moving = false; });
        const seen = new Set();
        try {
            while (moving) {
                for (const response of await Promise.all([c.agent.get('/api/wallets/balances'), c.agent.get('/api/wallets')])) {
                    assert.equal(response.status, 200, JSON.stringify(response.body));
                    const balances = response.body.balances || response.body.data;
                    assert.equal(Object.values(balances).reduce((sum, value) => sum + value, 0), 2000);
                    seen.add(balances[a]);
                }
            }
        } finally {
            await transfers;
            await new Promise(resolve => server.close(resolve));
        }
        assert.ok(seen.size >= 2, 'the reads overlapped the transfers');
    });

    it('paging a limit above the maximum still reaches every transaction once', async () => {
        const c = await client(), w = await wallet(c);
        await Transaction.insertMany(Array.from({ length: 620 }, (_, i) => ({ userId: c.userId, walletId: w, type: 'income', amount: 1,
            category: 'Salary', date: new Date(Date.UTC(2020, 0, 1 + i)) })));
        const pages = [];
        for (const page of [1, 2, 3]) pages.push((await c.agent.get('/api/spending?limit=600&page=' + page)).body);
        assert.deepEqual(pages.map(({ data }) => data.length), [500, 120, 0]);
        assert.equal(new Set(pages.flatMap(({ data }) => data.map(({ id }) => id))).size, 620);
        assert.deepEqual(pages[1].pagination, { total: 620, page: 2, limit: 500, totalPages: 2 });
    });

    it('the transaction list loads a date window and reports where the whole ledger starts', async () => {
        const c = await client(), w = await wallet(c, 100000);
        for (const day of ['2025-11-03', '2026-03-10', '2026-09-01', '2026-09-21']) {
            const response = await c.send('post', '/api/spending', spending(w, 100, { date: day }));
            assert.equal(response.status, 201, JSON.stringify(response.body));
        }
        const windowed = await c.agent.get('/api/spending?startDate=2026-03-01&range=1');
        assert.equal(windowed.status, 200);
        assert.deepEqual(windowed.body.data.map(t => t.date).sort(), ['2026-03-10', '2026-09-01', '2026-09-21']);
        assert.deepEqual(windowed.body.range, { earliestDate: '2025-11-03', total: 4, hasUserTransactions: true });
        const older = await c.agent.get('/api/spending?endDate=2026-02-28');
        assert.deepEqual(older.body.data.map(t => t.date), ['2025-11-03']);
        assert.equal(older.body.range, undefined);
        const empty = await (await client()).agent.get('/api/spending?startDate=2026-03-01&range=1');
        assert.deepEqual(empty.body.range, { earliestDate: null, total: 0, hasUserTransactions: false });
    });
});
