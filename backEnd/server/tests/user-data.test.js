'use strict';
// Chặn việc thêm một loại dữ liệu mà quên sao lưu, khôi phục, đặt lại hoặc dọn dẹp nó.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FINANCIAL_DATA, ACCOUNT_DATA, SHARED_DATA } = require('../utils/userData');
const { COLLECTIONS } = require('../scripts/cleanup-users');
const User = require('../models/User');

const modelsDirectory = path.join(__dirname, '../models');
const allModels = fs.readdirSync(modelsDirectory).filter(name => name.endsWith('.js'))
    .map(name => require(path.join(modelsDirectory, name)));
const names = list => list.map(({ model }) => model.modelName);

test('every model is declared in exactly one group of utils/userData.js', () => {
    const declared = [User.modelName, ...names(FINANCIAL_DATA), ...names(ACCOUNT_DATA), ...names(SHARED_DATA)];
    assert.deepEqual([...declared].sort(), allModels.map(model => model.modelName).sort(),
        'Khai báo model mới trong backEnd/server/utils/userData.js (và cleanup-users.js nếu nó thuộc về người dùng).');
    assert.equal(new Set(declared).size, declared.length);
});

test('ownership matches the schema: no personal data is listed as shared', () => {
    for (const { model } of FINANCIAL_DATA) assert.ok(model.schema.path('userId'), model.modelName);
    for (const { model, owner } of ACCOUNT_DATA) {
        assert.ok(model.schema.path(owner), model.modelName);
        // MoneyLock không có userId: chính _id của nó là ID người dùng.
        if (owner === '_id') assert.equal(model.schema.path('userId'), undefined, model.modelName);
    }
    for (const { model, reason } of SHARED_DATA) {
        assert.equal(model.schema.path('userId'), undefined, model.modelName + ' thuộc về người dùng');
        assert.ok(reason);
    }
});

test('each financial type states how a backup and a reset treat it', () => {
    const keys = FINANCIAL_DATA.map(({ backupKey }) => backupKey);
    assert.equal(new Set(keys).size, keys.length);
    const byReset = { delete: [], keep: [], zero: [] };
    for (const { model, limit, reset, zero } of FINANCIAL_DATA) {
        assert.ok(limit === null || (Number.isInteger(limit) && limit > 0), model.modelName);
        byReset[reset].push(model.modelName);
        assert.equal(Boolean(zero), reset === 'zero', model.modelName);
        for (const field of Object.keys(zero || {})) assert.ok(model.schema.path(field), model.modelName + '.' + field);
    }
    assert.deepEqual(byReset, {
        delete: ['Transaction', 'Budget', 'ExpectedHighSpendDay', 'TransactionRevision', 'WalletActivity'],
        keep: ['Wallet', 'Category', 'Debt', 'FinanceSetting'],
        zero: ['Jar', 'Installment']
    });
});

test('the test-account cleanup script covers every personal collection and removes users last', () => {
    const expected = [...FINANCIAL_DATA, ...ACCOUNT_DATA].map(({ model }) => model.collection.name);
    assert.deepEqual(COLLECTIONS.slice(0, -1).sort(), expected.sort());
    assert.equal(COLLECTIONS.at(-1), User.collection.name);
});
