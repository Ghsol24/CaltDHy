'use strict';

// Cờ `welcomePending`: tài khoản vừa tạo được xem màn Jerry chào đúng một lần.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.HOST = '127.0.0.1';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '1h';
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
for (const key of ['MONGODB_URI', 'GMAIL_USER', 'GMAIL_PASS', 'BREVO_API_KEY', 'EMAIL_FROM', 'EMAIL_PROVIDER', 'CORS_WHITELIST', 'CLIENT_URL', 'COOKIE_SECURE']) {
    delete process.env[key];
}

const app = require('../server');
const User = require('../models/User');
const { validPreferencesUpdate, preferenceUpdateFields } = require('../utils/cashFlowPreferences');
const { publicPreferences } = require('../utils/publicUser');

const password = 'Synthetic-password-1234';

async function anonymous() {
    const agent = request.agent(app);
    let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    return {
        agent,
        async send(method, path, body) {
            const response = await agent[method]('/api/auth/' + path).set('X-CSRF-Token', csrf).send(body);
            if (response.body.csrfToken) csrf = response.body.csrfToken;
            return response;
        }
    };
}

describe('Welcome screen preference', { concurrency: false }, () => {
    let db;
    before(async () => {
        db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(db.getUri('caltdhy_welcome_prefs_test'));
        for (const model of Object.values(mongoose.models)) {
            await model.createCollection();
            await model.createIndexes();
        }
    });
    after(async () => {
        await mongoose.disconnect();
        if (db) await db.stop();
    });

    it('can only be switched off by the client', () => {
        assert.equal(validPreferencesUpdate({ welcomePending: false }), true);
        for (const bad of [true, 'false', 0, null, {}, undefined]) {
            assert.equal(validPreferencesUpdate({ welcomePending: bad }), false, JSON.stringify(bad));
        }
        assert.deepEqual(preferenceUpdateFields({ welcomePending: false }, {}), { 'preferences.welcomePending': false });
        assert.equal(publicPreferences({}).welcomePending, false);
        assert.equal(publicPreferences({ welcomePending: 'yes' }).welcomePending, false);
        assert.equal(publicPreferences({ welcomePending: true }).welcomePending, true);
    });

    it('is on for a new account, off for good once seen, and off for accounts that predate it', async () => {
        const client = await anonymous();
        const email = crypto.randomUUID() + '@example.test';
        const created = await client.send('post', 'register', { name: 'Welcome User', email, password });
        assert.equal(created.status, 201);
        assert.equal(created.body.user.preferences.welcomePending, true);

        // Tài khoản có từ trước khi thêm trường này: không tự thấy màn chào.
        await User.updateOne({ _id: created.body.user.id }, { $unset: { 'preferences.welcomePending': '' } });
        assert.equal((await client.agent.get('/api/auth/session')).body.user.preferences.welcomePending, false);

        await User.updateOne({ _id: created.body.user.id }, { $set: { 'preferences.welcomePending': true } });
        assert.equal((await client.send('put', 'preferences', { welcomePending: true })).status, 400);
        const seen = await client.send('put', 'preferences', { welcomePending: false });
        assert.equal(seen.status, 200);
        assert.equal(seen.body.preferences.welcomePending, false);
        assert.deepEqual(seen.body.preferences.sidebarPinnedGroups, ['group_plan', 'group_analytics']);

        const again = await (await anonymous()).send('post', 'login', { email, password });
        assert.equal(again.body.user.preferences.welcomePending, false);
    });
});
