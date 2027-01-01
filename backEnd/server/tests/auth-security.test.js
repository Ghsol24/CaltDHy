'use strict';
const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.NODE_ENV = 'test';
process.env.HOST = '127.0.0.1';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '1h';
process.env.AUTH_RATE_LIMIT_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
for (const key of ['MONGODB_URI', 'GMAIL_USER', 'GMAIL_PASS', 'BREVO_API_KEY', 'EMAIL_FROM', 'EMAIL_PROVIDER', 'CORS_WHITELIST', 'CLIENT_URL', 'COOKIE_SECURE']) delete process.env[key];
const app = require('../server');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AuthThrottle = require('../models/AuthThrottle');
const security = require('../utils/sessionSecurity');
const totp = require('../utils/totp');
const mail = require('../utils/mailTransport');
const { drainBackground } = require('../utils/backgroundTasks');
const password = 'Synthetic-password-1234';
const defaultNotifications = { dueEmail: false, inactivityEmail: false, dailyReminder: { enabled: false, hour: 21 },
    locale: 'vi', emailPausedUntil: null, promptDismissed: false };
const defaultPreferences = analyticsExcludeRecurring => ({
    analyticsExcludeRecurring, cashFlow: { lastUsed: null, pinnedDefault: null },
    sidebarPinnedGroups: ['group_plan', 'group_analytics'], homeOnboardingDismissed: false, welcomePending: true, notifications: defaultNotifications
});

/** These two answer first and look for the account afterwards. */
const MAIL_PATHS = ['forgot-password', 'resend-verification'];

async function anonymous() {
    const agent = request.agent(app);
    let csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
    return {
        agent,
        async send(method, path, body, settle = MAIL_PATHS.includes(path)) {
            const response = await agent[method]('/api/auth/' + path).set('X-CSRF-Token', csrf).send(body);
            if (response.body.csrfToken) csrf = response.body.csrfToken;
            if (settle) await drainBackground();
            return response;
        }
    };
}
async function account() {
    const c = await anonymous();
    c.email = crypto.randomUUID() + '@example.test';
    const response = await c.send('post', 'register', { name: 'Synthetic <name>', email: c.email, password });
    assert.equal(response.status, 201);
    c.userId = response.body.user.id;
    c.response = response;
    return c;
}

/** Runs `work` with a fake mailbox; every message the app sends lands in the array it receives. */
async function withMailbox(work) {
    const original = nodemailer.createTransport, mails = [];
    process.env.CLIENT_URL = 'http://127.0.0.1:24127';
    process.env.GMAIL_USER = 'sender@example.test'; process.env.GMAIL_PASS = 'synthetic-mail-secret';
    nodemailer.createTransport = () => ({ async sendMail(mail) { mails.push(mail); } });
    try { return await work(mails); } finally {
        nodemailer.createTransport = original;
        for (const key of ['CLIENT_URL', 'GMAIL_USER', 'GMAIL_PASS']) delete process.env[key];
    }
}
/** The token carried by the newest link sent to `to`. */
function lastToken(mails, to, path) {
    const links = mails.filter(mail => mail.to === to).map(mail => /href="([^"]+)"/.exec(mail.html)?.[1])
        .filter(Boolean).map(href => new URL(href.replaceAll('&amp;', '&'))).filter(url => url.pathname === path);
    assert.ok(links.length, 'no ' + path + ' link was sent to the expected mailbox');
    assert.equal(links.at(-1).searchParams.get('email'), to);
    return links.at(-1).searchParams.get('token');
}

/** As if the pause required between two emails to the same address had passed. */
const afterMailPause = () => AuthThrottle.updateMany({}, { $set: { nextAt: new Date(0) } });

describe('Account security regressions', { concurrency: false }, () => {
    let db;
    before(async () => {
        db = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
        await mongoose.connect(db.getUri('caltdhy_auth_test'));
        for (const model of Object.values(mongoose.models)) {
            await model.createCollection(); await model.createIndexes();
        }
    });
    after(async () => { await mongoose.disconnect(); if (db) await db.stop(); });
    afterEach(() => mail.resetMailHealth());

    it('rejects mailbox lists/comments and bcrypt truncation instead of accepting ambiguous credentials', async () => {
        const c = await anonymous();
        for (const email of ['a,b@example.test', 'a(comment)@example.test', 'a@-example.test', 'a..b@example.test']) {
            assert.equal((await c.send('post', 'register', { name: 'Test', email, password })).status, 400);
        }
        const email = crypto.randomUUID() + '@example.test';
        assert.equal((await c.send('post', 'register', { name: 'Test', email, password: 'é'.repeat(37) })).status, 400);
        assert.equal(await User.countDocuments({ email }), 0);
    });

    it('changing sensitive profile fields requires the current password and revokes other sessions', () => withMailbox(async mails => {
        const c = await account(), second = await anonymous();
        assert.equal((await second.send('post', 'login', { email: c.email, password })).status, 200);
        const email = crypto.randomUUID() + '@example.test';
        assert.equal((await c.send('put', 'profile', { email })).status, 400);
        assert.equal((await c.send('put', 'profile', { email, currentPassword: password + '-wrong' })).status, 400);
        assert.equal(mails.length, 0);
        const changed = await c.send('put', 'profile', { email, currentPassword: password, newPassword: password + '-new' });
        assert.equal(changed.status, 200);
        assert.deepEqual([changed.body.user.email, changed.body.user.pendingEmail], [c.email, email]);
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
        assert.equal((await second.agent.get('/api/auth/session')).status, 401);
        const fresh = await anonymous();
        assert.equal((await fresh.send('post', 'login', { email: c.email, password })).status, 401);
        assert.equal((await fresh.send('post', 'login', { email: c.email, password: password + '-new' })).status, 200);
    }));

    it('P0-1: a new email replaces the old one only after the link sent to it is used, once', () => withMailbox(async mails => {
        const c = await account(), email = crypto.randomUUID() + '@example.test';
        assert.equal((await c.send('post', 'forgot-password', { email: c.email })).status, 200);
        const asked = await c.send('put', 'profile', { email: email.toUpperCase(), currentPassword: password });
        assert.deepEqual([asked.status, asked.body.user.email, asked.body.user.pendingEmail], [200, c.email, email]);
        assert.equal((await c.agent.get('/api/auth/session')).body.user.pendingEmail, email);
        assert.equal((await (await anonymous()).send('post', 'login', { email, password })).status, 401);

        const mail = mails.at(-1), token = lastToken(mails, email, '/verify-email');
        assert.equal(mail.to, email);
        // Someone else may own this mailbox: no free text chosen by the account, and the old address stays masked.
        for (const secret of ['Synthetic', c.email]) assert.equal((mail.html + mail.text + mail.subject).includes(secret), false);
        const stored = await User.findById(c.userId).select('+pendingEmailToken').lean();
        assert.equal(stored.pendingEmailToken, crypto.createHash('sha256').update(token).digest('hex'));

        const anyone = await anonymous();
        assert.equal((await anyone.send('post', 'verify-email', { email: c.email, token })).status, 400);
        assert.equal((await anyone.send('post', 'verify-email', { email, token })).status, 200);
        assert.equal((await anyone.send('post', 'verify-email', { email, token })).status, 400);
        const session = await c.agent.get('/api/auth/session');
        assert.deepEqual([session.body.user.email, session.body.user.emailVerified, session.body.user.pendingEmail], [email, true, null]);
        assert.equal((await anyone.send('post', 'login', { email: c.email, password })).status, 401);
        assert.equal((await anyone.send('post', 'login', { email, password })).status, 200);
        assert.equal((await User.findById(c.userId).select('+resetPasswordToken').lean()).resetPasswordToken, undefined);
    }));

    it('P0-1: a link sent to the current mailbox cannot confirm a different, pending address', () => withMailbox(async mails => {
        const c = await account(), victim = crypto.randomUUID() + '@example.test';
        assert.equal((await c.send('put', 'profile', { email: victim, currentPassword: password })).status, 200);
        assert.equal((await c.send('post', 'resend-verification', { email: c.email })).status, 200);
        const mine = lastToken(mails, c.email, '/verify-email');
        assert.equal((await c.send('post', 'verify-email', { email: victim, token: mine })).status, 400);
        assert.equal((await User.findById(c.userId)).email, c.email);
        assert.equal((await c.send('post', 'verify-email', { email: c.email, token: mine })).status, 200);
        assert.equal((await User.findById(c.userId).select('+pendingEmail')).pendingEmail, victim);
    }));

    it('P0-1: an address that already belongs to someone is refused, also when it is taken while waiting', () => withMailbox(async mails => {
        const c = await account(), other = await account(), rival = await account();
        const taken = await c.send('put', 'profile', { email: other.email, currentPassword: password });
        assert.deepEqual([taken.status, taken.body.code], [409, 'EMAIL_TAKEN']);
        const email = crypto.randomUUID() + '@example.test';
        for (const client of [c, rival]) {
            await afterMailPause();
            assert.equal((await client.send('put', 'profile', { email, currentPassword: password })).status, 200);
        }
        const [first, second] = mails.filter(mail => mail.to === email)
            .map(mail => new URL(/href="([^"]+)"/.exec(mail.html)[1].replaceAll('&amp;', '&')).searchParams.get('token'));
        assert.equal((await rival.send('post', 'verify-email', { email, token: second })).status, 200);
        const late = await c.send('post', 'verify-email', { email, token: first });
        assert.deepEqual([late.status, late.body.code], [409, 'EMAIL_TAKEN']);
        const stored = await User.findById(c.userId).select('+pendingEmail').lean();
        assert.deepEqual([stored.email, stored.pendingEmail], [c.email, undefined]);
    }));

    it('P0-1: a pending address can be re-sent, renewed from an expired link, or dropped', () => withMailbox(async mails => {
        const c = await account(), email = crypto.randomUUID() + '@example.test';
        assert.equal((await c.send('post', 'email-change/resend', {})).status, 400);
        assert.equal((await c.send('put', 'profile', { email, currentPassword: password })).status, 200);
        const original = lastToken(mails, email, '/verify-email');
        // Signed in, so a refusal is said out loud; nothing about the waiting address changes.
        assert.equal((await c.send('post', 'email-change/resend', {})).status, 429);
        assert.equal(lastToken(mails, email, '/verify-email'), original);
        await afterMailPause();
        assert.equal((await c.send('post', 'email-change/resend', {})).status, 200);
        const resent = lastToken(mails, email, '/verify-email');
        assert.equal((await c.send('post', 'verify-email', { email, token: original })).status, 400);

        await User.updateOne({ _id: c.userId }, { $set: { pendingEmailExpiry: new Date(Date.now() - 1000) } });
        await afterMailPause();
        const visitor = await anonymous();
        assert.equal((await visitor.send('post', 'verify-email', { email, token: resent })).status, 400);
        const before = mails.length;
        assert.equal((await visitor.send('post', 'resend-verification', { email, token: 'f'.repeat(64) })).status, 200);
        assert.equal(mails.length, before);
        assert.equal((await visitor.send('post', 'resend-verification', { email, token: resent })).status, 200);
        const renewed = lastToken(mails, email, '/verify-email');
        assert.notEqual(renewed, resent);

        assert.equal((await c.send('post', 'email-change/cancel', {})).status, 200);
        assert.equal((await c.agent.get('/api/auth/session')).body.user.pendingEmail, null);
        assert.equal((await visitor.send('post', 'verify-email', { email, token: renewed })).status, 400);

        // Changing the password is how a compromised account is recovered: it drops a waiting address too.
        await afterMailPause();
        assert.equal((await c.send('put', 'profile', { email, currentPassword: password })).status, 200);
        assert.equal((await c.send('put', 'profile', { currentPassword: password, newPassword: password + '-new' })).status, 200);
        assert.equal((await visitor.send('post', 'verify-email', { email, token: lastToken(mails, email, '/verify-email') })).status, 400);
    }));

    it('P0-1: without working mail the email stays as it is and nothing is left waiting', async () => {
        const c = await account(), email = crypto.randomUUID() + '@example.test';
        const refused = await c.send('put', 'profile', { name: 'Renamed', email, currentPassword: password });
        assert.equal(refused.status, 503);
        const log = console.error;
        console.error = () => {};
        try {
            await withMailbox(async () => {
                nodemailer.createTransport = () => ({ async sendMail() { throw new Error('Synthetic delivery failure'); } });
                assert.equal((await c.send('put', 'profile', { name: 'Renamed', email, currentPassword: password })).status, 503);
            });
        } finally { console.error = log; }
        const stored = await User.findById(c.userId).select('+pendingEmail').lean();
        assert.deepEqual([stored.name, stored.email, stored.pendingEmail], ['Synthetic <name>', c.email, undefined]);
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
    });

    it('rotates the active cookie on password/email changes so a copied cookie cannot survive recovery', () => withMailbox(async () => {
        for (const field of ['password', 'email']) {
            const c = await account();
            const copiedCookie = c.response.headers['set-cookie']
                .map(cookie => cookie.split(';')[0]).join('; ');
            assert.equal((await request(app).get('/api/auth/session').set('Cookie', copiedCookie)).status, 200);
            const changed = await c.send('put', 'profile', {
                currentPassword: password,
                ...(field === 'password' ? { newPassword: password + '-new' }
                    : { email: crypto.randomUUID() + '@example.test' })
            });
            assert.equal(changed.status, 200);
            assert.equal((await request(app).get('/api/auth/session').set('Cookie', copiedCookie)).status, 401);
            assert.equal((await c.agent.get('/api/auth/session')).status, 200);
            assert.equal((await c.send('put', 'preferences', { analyticsExcludeRecurring: true })).status, 200);
        }
    }));

    it('rolls back the password change and cookie revocation if issuing the replacement session fails', async () => {
        const c = await account();
        const originalCreate = AuthSession.create;
        const originalLog = console.error;
        AuthSession.create = async () => { throw new Error('Synthetic session store failure'); };
        console.error = () => {};
        try {
            const response = await c.send('put', 'profile', {
                currentPassword: password, newPassword: password + '-new'
            });
            assert.equal(response.status, 500);
        } finally {
            AuthSession.create = originalCreate;
            console.error = originalLog;
        }
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
        const fresh = await anonymous();
        assert.equal((await fresh.send('post', 'login', { email: c.email, password })).status, 200);
        assert.equal((await fresh.send('post', 'login', { email: c.email, password: password + '-new' })).status, 401);
    });

    it('does not issue recovery/verification tokens from a stale account snapshot after credentials change', async () => {
        const originalUpdate = User.updateOne;
        const originalTransport = nodemailer.createTransport;
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.GMAIL_USER = 'sender@example.test';
        process.env.GMAIL_PASS = 'synthetic-mail-secret';
        try {
            for (const verification of [false, true]) {
                for (const change of ['email', 'password']) {
                    const c = await account();
                    const tokenField = verification ? 'emailVerificationToken' : 'resetPasswordToken';
                    let interleaved = false;
                    let changeResponse;
                    const delivered = [];
                    nodemailer.createTransport = () => ({ async sendMail(mail) { delivered.push(mail); } });
                    // Deterministically commit the profile change between the token request's
                    // account read and its token write. All persistence still uses real MongoDB.
                    User.updateOne = async function (filter, update, ...options) {
                        if (!interleaved && update.$set?.[tokenField]) {
                            interleaved = true;
                            changeResponse = await c.send('put', 'profile', {
                                currentPassword: password,
                                ...(change === 'email' ? { email: crypto.randomUUID() + '@example.test' }
                                    : { newPassword: password + '-new' })
                            });
                        }
                        return originalUpdate.call(this, filter, update, ...options);
                    };
                    const anonymousClient = await anonymous();
                    const result = await anonymousClient.send('post', verification ? 'resend-verification' : 'forgot-password', {
                        email: c.email
                    });
                    User.updateOne = originalUpdate;
                    assert.equal(result.status, 200);
                    assert.equal(interleaved, true);
                    assert.equal(changeResponse?.status, 200);
                    // An email change sends its own link to the new address; a password change sends a notice without one.
                    assert.equal(delivered.filter(mail => mail.to === c.email && mail.html.includes('href=')).length, 0, 'a stale token request must not send a link');
                    const stored = await User.findById(c.userId).select('+' + tokenField);
                    assert.equal(stored[tokenField], undefined);
                }
            }
        } finally {
            User.updateOne = originalUpdate;
            nodemailer.createTransport = originalTransport;
            for (const key of ['CLIENT_URL', 'GMAIL_USER', 'GMAIL_PASS']) delete process.env[key];
        }
    });

    it('still issues a usable recovery link for a legacy account without authVersion', async () => {
        const c = await account();
        await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(c.userId) }, { $unset: { authVersion: '' } });
        const originalTransport = nodemailer.createTransport;
        let delivered;
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.GMAIL_USER = 'sender@example.test';
        process.env.GMAIL_PASS = 'synthetic-mail-secret';
        nodemailer.createTransport = () => ({ async sendMail(mail) { delivered = mail; } });
        try {
            assert.equal((await c.send('post', 'forgot-password', { email: c.email })).status, 200);
            assert.ok(delivered);
            const link = new URL(/href="([^"]+)"/.exec(delivered.html)[1].replaceAll('&amp;', '&'));
            assert.equal((await c.send('post', 'reset-password', {
                email: c.email, token: link.searchParams.get('token'), newPassword: password + '-new'
            })).status, 200);
            assert.equal((await c.agent.get('/api/auth/session')).status, 401);
        } finally {
            nodemailer.createTransport = originalTransport;
            for (const key of ['CLIENT_URL', 'GMAIL_USER', 'GMAIL_PASS']) delete process.env[key];
        }
    });

    it('returns normalized default preferences in every public user response', async () => {
        const c = await account();
        const expected = defaultPreferences(false);
        assert.deepEqual((await c.agent.get('/api/auth/session')).body.user.preferences, expected);
        assert.deepEqual((await c.agent.get('/api/auth/profile')).body.user.preferences, expected);
        const updated = await c.send('put', 'profile', { name: 'Preference response test' });
        assert.equal(updated.status, 200);
        assert.deepEqual(updated.body.user.preferences, expected);

        // Legacy accounts without the field still get the complete public contract.
        // Only accounts created since the welcome screen exists are waiting for it.
        const legacy = { ...expected, welcomePending: false };
        await User.updateOne({ _id: c.userId }, { $unset: { preferences: '' } });
        assert.deepEqual((await c.agent.get('/api/auth/session')).body.user.preferences, legacy);
        const fresh = await anonymous();
        const login = await fresh.send('post', 'login', { email: c.email, password });
        assert.equal(login.status, 200);
        assert.deepEqual(login.body.user.preferences, legacy);
    });

    it('persists analytics preferences across logout/login and isolates accounts', async () => {
        const owner = await account();
        assert.deepEqual(owner.response.body.user.preferences, defaultPreferences(false));
        const changed = await owner.send('put', 'preferences', { analyticsExcludeRecurring: true });
        assert.equal(changed.status, 200);
        assert.deepEqual(changed.body, {
            success: true,
            preferences: defaultPreferences(true)
        });
        assert.equal((await User.findById(owner.userId)).preferences.analyticsExcludeRecurring, true);
        assert.equal((await owner.send('post', 'logout', {})).status, 200);

        const signedInAgain = await anonymous();
        const login = await signedInAgain.send('post', 'login', { email: owner.email, password });
        assert.equal(login.status, 200);
        assert.deepEqual(login.body.user.preferences, defaultPreferences(true));
        const session = await signedInAgain.agent.get('/api/auth/session');
        assert.equal(session.status, 200);
        assert.deepEqual(session.body.user.preferences, defaultPreferences(true));

        const other = await account();
        assert.deepEqual(other.response.body.user.preferences, defaultPreferences(false));
        assert.equal((await User.findById(other.userId)).preferences.analyticsExcludeRecurring, false);
        assert.equal((await User.findById(owner.userId)).preferences.analyticsExcludeRecurring, true);
    });

    it('protects preference updates and rejects non-boolean or extra fields without mutation', async () => {
        const c = await account();
        assert.equal((await c.agent.put('/api/auth/preferences')
            .send({ analyticsExcludeRecurring: true })).status, 403);
        const unauthenticated = await anonymous();
        assert.equal((await unauthenticated.send('put', 'preferences', {
            analyticsExcludeRecurring: true
        })).status, 401);
        assert.equal((await c.send('put', 'preferences', { analyticsExcludeRecurring: true })).status, 200);

        for (const payload of [
            {},
            { analyticsExcludeRecurring: 'true' },
            { analyticsExcludeRecurring: 1 },
            { analyticsExcludeRecurring: null },
            { analyticsExcludeRecurring: false, extra: true },
            [],
            null
        ]) {
            const response = await c.send('put', 'preferences', payload);
            assert.equal(response.status, 400, JSON.stringify(payload));
        }
        assert.equal((await User.findById(c.userId)).preferences.analyticsExcludeRecurring, true);
        assert.deepEqual((await c.agent.get('/api/auth/session')).body.user.preferences,
            defaultPreferences(true));
    });

    it('remembers view choices separately from a pinned default across sessions and accounts', async () => {
        const owner = await account();
        const pinned = { mode: 'daily', series: 'expense', excludeRecurring: true };
        const remembered = { mode: '6months', series: 'both', excludeRecurring: false };
        assert.equal((await owner.send('put', 'preferences', {
            cashFlow: { lastUsed: pinned, pinnedDefault: pinned }
        })).status, 200);
        const changed = await owner.send('put', 'preferences', { cashFlow: { lastUsed: remembered } });
        assert.equal(changed.status, 200);
        const expected = { analyticsExcludeRecurring: false,
            cashFlow: { lastUsed: remembered, pinnedDefault: pinned }, sidebarPinnedGroups: ['group_plan', 'group_analytics'], homeOnboardingDismissed: false, welcomePending: true, notifications: defaultNotifications };
        assert.deepEqual(changed.body.preferences, expected);
        assert.deepEqual((await owner.agent.get('/api/auth/profile')).body.user.preferences, expected);

        const fresh = await anonymous();
        assert.deepEqual((await fresh.send('post', 'login', {
            email: owner.email, password
        })).body.user.preferences, expected);
        const other = await account();
        assert.deepEqual(other.response.body.user.preferences, defaultPreferences(false));
        const cleared = await fresh.send('put', 'preferences', { cashFlow: { pinnedDefault: null } });
        assert.equal(cleared.status, 200);
        assert.deepEqual(cleared.body.preferences.cashFlow, { lastUsed: remembered, pinnedDefault: null });
        assert.deepEqual((await other.agent.get('/api/auth/session')).body.user.preferences, defaultPreferences(false));
    });

    it('keeps legacy analytics settings compatible without overwriting the pin', async () => {
        const c = await account();
        const view = { mode: '3months', series: 'expense', excludeRecurring: false };
        assert.equal((await c.send('put', 'preferences', {
            cashFlow: { lastUsed: view, pinnedDefault: view }
        })).status, 200);
        const changed = await c.send('put', 'preferences', { analyticsExcludeRecurring: true });
        assert.equal(changed.status, 200);
        assert.deepEqual(changed.body.preferences, { analyticsExcludeRecurring: true,
            cashFlow: { lastUsed: { ...view, excludeRecurring: true }, pinnedDefault: view }, sidebarPinnedGroups: ['group_plan', 'group_analytics'], homeOnboardingDismissed: false, welcomePending: true, notifications: defaultNotifications });
    });

    it('rejects malformed cash-flow preferences and inconsistent recurring flags atomically', async () => {
        const c = await account();
        const view = { mode: 'daily', series: 'expense', excludeRecurring: false };
        assert.equal((await c.send('put', 'preferences', { cashFlow: { lastUsed: view } })).status, 200);
        const expected = { analyticsExcludeRecurring: false,
            cashFlow: { lastUsed: view, pinnedDefault: null }, sidebarPinnedGroups: ['group_plan', 'group_analytics'], homeOnboardingDismissed: false, welcomePending: true, notifications: defaultNotifications };
        for (const cashFlow of [null, [], {}, { unknown: view }, { lastUsed: null }, { lastUsed: [] },
            { pinnedDefault: [] }, { lastUsed: { ...view, mode: 'monthly' } },
            { lastUsed: { ...view, series: 'all' } }, { lastUsed: { ...view, excludeRecurring: 'false' } },
            { lastUsed: { ...view, month: '2026-10' } }, { pinnedDefault: { ...view, extra: true } }]) {
            const response = await c.send('put', 'preferences', { cashFlow });
            assert.equal(response.status, 400, JSON.stringify(cashFlow));
        }
        assert.equal((await c.send('put', 'preferences', {
            analyticsExcludeRecurring: true, cashFlow: { lastUsed: view }
        })).status, 400);
        assert.deepEqual((await c.agent.get('/api/auth/session')).body.user.preferences, expected);
    });

    it('allows harmless avatar presets but refuses SVG and script URLs', async () => {
        const c = await account();
        assert.equal((await c.send('put', 'profile', { avatar: '💼' })).status, 200);
        for (const avatar of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=']) {
            assert.equal((await c.send('put', 'profile', { avatar })).status, 400);
        }
        assert.equal((await User.findById(c.userId)).avatar, '💼');
    });

    it('P2-13: ordinary requests never read the profile picture, and every screen that shows it still receives it', async () => {
        const c = await account();
        const avatar = 'data:image/png;base64,' + Buffer.alloc(3000, 7).toString('base64');
        const saved = await c.send('put', 'profile', { avatar });
        assert.deepEqual([saved.status, saved.body.user.avatar], [200, avatar]);
        assert.equal((await c.send('put', 'profile', { name: 'Renamed' })).body.user.avatar, avatar);

        const reads = [];
        mongoose.set('debug', (collection, method, filter, options) => {
            if (collection === 'users' && /^find/.test(method)) reads.push(options?.projection);
        });
        try {
            assert.equal((await c.agent.get('/api/wallets')).status, 200);
            assert.equal((await c.agent.get('/api/auth/sessions')).status, 200);
        } finally { mongoose.set('debug', false); }
        assert.equal(reads.length, 2);
        for (const projection of reads) assert.ok(projection && !projection.avatar, JSON.stringify(projection));

        for (const path of ['session', 'profile']) assert.equal((await c.agent.get('/api/auth/' + path)).body.user.avatar, avatar, path);
        const login = await (await anonymous()).send('post', 'login', { email: c.email, password });
        assert.equal(login.body.user.avatar, avatar);
    });

    it('mail transport receives only an escaped trusted link; verification token is hashed and single-use', async () => {
        const c = await account();
        const original = nodemailer.createTransport;
        let mail, options;
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.GMAIL_USER = 'sender@example.test';
        process.env.GMAIL_PASS = 'synthetic-mail-secret';
        nodemailer.createTransport = configuration => {
            options = configuration;
            return { async sendMail(message) { mail = message; } };
        };
        try {
            const response = await c.send('post', 'resend-verification', { email: c.email });
            assert.equal(response.status, 200);
            assert.equal(options.disableFileAccess, true); assert.equal(options.disableUrlAccess, true);
            assert.equal(options.logger, false); assert.equal(options.debug, false);
            assert.equal(mail.to, c.email);
            assert.equal(/Synthetic/.test(mail.html + mail.text), false, 'the display name is free text and stays out of the mail');
            const url = new URL(/href="([^"]+)"/.exec(mail.html)[1].replaceAll('&amp;', '&'));
            assert.equal(url.origin, 'http://127.0.0.1:24127');
            assert.equal(url.pathname, '/verify-email');
            const token = url.searchParams.get('token');
            assert.equal(response.text.includes(token), false);
            const stored = await User.findById(c.userId).select('+emailVerificationToken');
            assert.equal(stored.emailVerificationToken, crypto.createHash('sha256').update(token).digest('hex'));
            // Restore HTTP test cookie configuration before sending another request.
            delete process.env.CLIENT_URL;
            assert.equal((await c.send('post', 'verify-email', { email: c.email, token })).status, 200);
            assert.equal((await c.send('post', 'verify-email', { email: c.email, token })).status, 400);
            assert.equal((await User.findById(c.userId)).emailVerified, true);
        } finally {
            nodemailer.createTransport = original;
            for (const key of ['CLIENT_URL', 'COOKIE_SECURE', 'GMAIL_USER', 'GMAIL_PASS']) delete process.env[key];
        }
    });

    it('mail failure neither logs credentials nor leaves a valid undelivered reset token', async () => {
        const c = await account();
        const transport = nodemailer.createTransport, log = console.error;
        const logs = [];
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.GMAIL_USER = 'sender@example.test'; process.env.GMAIL_PASS = 'SENSITIVE_SENTINEL';
        nodemailer.createTransport = () => ({ async sendMail() { throw new Error('SENSITIVE_SENTINEL'); } });
        console.error = (...args) => logs.push(args.join(' '));
        try {
            const response = await c.send('post', 'forgot-password', { email: c.email });
            const unknown = await c.send('post', 'forgot-password', { email: 'unknown@example.test' });
            assert.deepEqual(response.body, unknown.body);
            const stored = await User.findById(c.userId).select('+resetPasswordToken +resetPasswordExpiry');
            assert.equal(stored.resetPasswordToken, undefined); assert.equal(stored.resetPasswordExpiry, undefined);
            assert.ok(logs.length > 0);
            assert.equal(logs.join('\n').includes('SENSITIVE_SENTINEL'), false);
        } finally {
            nodemailer.createTransport = transport; console.error = log;
            for (const key of ['CLIENT_URL', 'GMAIL_USER', 'GMAIL_PASS']) delete process.env[key];
        }
    });

    it('sends reset links through the HTTPS email API and consumes the token once', async () => {
        const c = await account();
        const originalFetch = global.fetch;
        let endpoint, options;
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'SYNTHETIC_API_KEY';
        process.env.EMAIL_FROM = 'sender@example.test';
        global.fetch = async (url, requestOptions) => {
            endpoint = url; options = requestOptions;
            return { ok: true, status: 201 };
        };
        try {
            const response = await c.send('post', 'forgot-password', { email: c.email });
            assert.equal(response.status, 200);
            assert.equal(endpoint, 'https://api.brevo.com/v3/smtp/email');
            assert.equal(options.method, 'POST');
            assert.equal(options.headers['api-key'], 'SYNTHETIC_API_KEY');
            const mail = JSON.parse(options.body);
            assert.deepEqual(mail.to, [{ email: c.email }]);
            assert.equal(mail.sender.email, 'sender@example.test');
            assert.equal(/Synthetic/.test(mail.htmlContent + mail.textContent), false, 'the display name is free text and stays out of the mail');
            const link = new URL(/href="([^"]+)"/.exec(mail.htmlContent)[1].replaceAll('&amp;', '&'));
            assert.equal(link.pathname, '/reset-password');
            assert.equal(mail.textContent.includes(link.toString()), true);
            const token = link.searchParams.get('token');
            assert.equal(response.text.includes(token), false);
            const stored = await User.findById(c.userId).select('+resetPasswordToken');
            assert.equal(stored.resetPasswordToken, crypto.createHash('sha256').update(token).digest('hex'));
            assert.equal((await c.send('post', 'reset-password', {
                email: c.email, token, newPassword: password + '-new'
            })).status, 200);
            assert.equal((await c.send('post', 'reset-password', {
                email: c.email, token, newPassword: password + '-again'
            })).status, 400);
        } finally {
            global.fetch = originalFetch;
            for (const key of ['CLIENT_URL', 'EMAIL_PROVIDER', 'BREVO_API_KEY', 'EMAIL_FROM']) delete process.env[key];
        }
    });

    it('HTTPS email rejection keeps responses private and removes an undelivered token', async () => {
        const c = await account();
        const originalFetch = global.fetch, originalLog = console.error, originalAvailable = mail.mailAvailable;
        const logs = [];
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'SENSITIVE_API_KEY';
        process.env.EMAIL_FROM = 'sender@example.test';
        global.fetch = async () => ({ ok: false, status: 401 });
        // The service looked healthy a moment ago and refuses this very email.
        mail.mailAvailable = async () => true;
        console.error = (...args) => logs.push(args.join(' '));
        try {
            const response = await c.send('post', 'forgot-password', { email: c.email });
            const unknown = await c.send('post', 'forgot-password', { email: 'unknown@example.test' });
            assert.equal(response.status, 200);
            assert.deepEqual(response.body, unknown.body);
            const stored = await User.findById(c.userId).select('+resetPasswordToken +resetPasswordExpiry');
            assert.equal(stored.resetPasswordToken, undefined);
            assert.equal(stored.resetPasswordExpiry, undefined);
            assert.ok(logs.some(entry => entry.includes('email_delivery_failed')));
            assert.equal(logs.join('\n').includes('SENSITIVE_API_KEY'), false);
        } finally {
            global.fetch = originalFetch; console.error = originalLog; mail.mailAvailable = originalAvailable;
            for (const key of ['CLIENT_URL', 'EMAIL_PROVIDER', 'BREVO_API_KEY', 'EMAIL_FROM']) delete process.env[key];
        }
    });

    it('a refused key is said out loud to everyone, and one refused email tells nobody anything', async () => {
        const c = await account(), visitor = await anonymous();
        const unknown = () => crypto.randomUUID() + '@example.test';
        const originalFetch = global.fetch, originalLog = console.error, logs = [];
        const calls = [];
        let account401 = true;
        const refuse = (status, code) => ({ ok: false, status, json: async () => ({ code, message: 'SENSITIVE_SENTINEL' }) });
        Object.assign(process.env, { CLIENT_URL: 'http://127.0.0.1:24127', EMAIL_PROVIDER: 'brevo',
            BREVO_API_KEY: 'SYNTHETIC_API_KEY', EMAIL_FROM: 'sender@example.test' });
        global.fetch = async url => {
            calls.push(url.split('/').at(-1));
            if (url.endsWith('/account')) return account401 ? refuse(401, 'unauthorized') : { ok: true, status: 200 };
            return refuse(402, 'not_enough_credits');
        };
        console.error = (...args) => logs.push(args.join(' '));
        try {
            const answers = [];
            for (const email of [c.email, unknown(), 'not-an-email']) answers.push(await visitor.send('post', 'forgot-password', { email }));
            for (const answer of answers) assert.deepEqual([answer.status, answer.body.code, answer.body], [503, 'MAIL_DOWN', answers[0].body]);
            assert.deepEqual(calls, ['account'], 'one question, no email');
            assert.match(logs.join('\n'), /^\[mail\] rejected .*code=unauthorized status=401$/);

            // The key works but this email is refused: only an address with an account gets this far, so what
            // everyone hears next must not change, and neither must the moment the service is asked again.
            account401 = false; mail.resetMailHealth(); calls.length = 0;
            assert.equal((await visitor.send('post', 'forgot-password', { email: c.email })).status, 200);
            assert.equal((await visitor.send('post', 'forgot-password', { email: unknown() })).status, 200);
            assert.deepEqual(calls, ['account', 'email']);
            assert.match(logs.at(-1), /email_delivery_failed .*code=not_enough_credits status=402$/);
            assert.equal(logs.join('\n').includes('SENSITIVE_SENTINEL'), false);
        } finally {
            global.fetch = originalFetch; console.error = originalLog;
            for (const key of ['CLIENT_URL', 'EMAIL_PROVIDER', 'BREVO_API_KEY', 'EMAIL_FROM']) delete process.env[key];
        }
    });

    it('does not advertise email recovery when the selected provider is incomplete', async () => {
        const c = await anonymous();
        process.env.CLIENT_URL = 'http://127.0.0.1:24127';
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'SYNTHETIC_API_KEY';
        try {
            const response = await c.send('post', 'forgot-password', { email: 'unknown@example.test' });
            assert.equal(response.status, 503);
            assert.equal(response.body.success, false);
        } finally {
            for (const key of ['CLIENT_URL', 'EMAIL_PROVIDER', 'BREVO_API_KEY']) delete process.env[key];
        }
    });

    it('keeps an active session alive past its first deadline, also when many requests arrive together', async () => {
        const c = await account(), hour = 3600000, sessionId = (await AuthSession.findOne({ userId: c.userId }).lean())._id;
        const cookiesOf = response => (response.headers['set-cookie'] || []).filter(value => /^caltdhy_(session|csrf)=/.test(value));
        const place = fields => AuthSession.collection.updateOne({ _id: sessionId }, { $set: fields });
        const expiry = async () => (await AuthSession.findById(sessionId).lean()).expiresAt.getTime();

        // A one-hour lifetime with more than half of it left: nothing is written and no cookie is sent.
        await place({ expiresAt: new Date(Date.now() + hour * 0.6) });
        const untouched = await expiry();
        assert.deepEqual(cookiesOf(await c.agent.get('/api/wallets')), []);
        assert.equal(await expiry(), untouched);

        await place({ expiresAt: new Date(Date.now() + hour * 0.2) });
        const started = Date.now();
        const responses = await Promise.all(Array.from({ length: 12 }, () => c.agent.get('/api/wallets')));
        assert.deepEqual([...new Set(responses.map(response => response.status))], [200]);
        assert.ok(await expiry() >= started + hour - 1000, 'the session was extended by a full lifetime');
        const renewed = responses.map(cookiesOf).filter(list => list.length);
        assert.ok(renewed.length >= 1);
        for (const list of renewed) {
            assert.equal(list.length, 2, 'the session and the CSRF cookie are renewed together');
            for (const cookie of list) {
                assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Strict/i);
                assert.ok(Date.parse(/Expires=([^;]+)/i.exec(cookie)[1]) >= started + hour - 2000);
            }
        }
        // Same token and same CSRF nonce: what the page already holds keeps working.
        assert.equal((await c.send('put', 'preferences', { analyticsExcludeRecurring: true })).status, 200);
        assert.equal(await AuthSession.countDocuments({ userId: c.userId }), 1);
        // A response that never arrived cannot strand the browser: opening the app sends the cookie again.
        assert.ok(cookiesOf(await c.agent.get('/api/auth/session')).some(value => value.startsWith('caltdhy_session=')));
    });

    it('counts the 7 days from the last visit, with at most one write an hour', async () => {
        const c = await account(), hour = 3600000, day = 24 * hour, previous = process.env.JWT_EXPIRES_IN;
        const filter = { userId: new mongoose.Types.ObjectId(c.userId) };
        const place = left => AuthSession.collection.updateOne(filter, { $set: { expiresAt: new Date(Date.now() + left) } });
        const left = async () => (await AuthSession.findOne(filter).lean()).expiresAt.getTime() - Date.now();
        process.env.JWT_EXPIRES_IN = '7d';
        try {
            // Opened again half an hour after the last extension: nothing to write yet.
            await place(7 * day - hour / 2);
            const before = (await AuthSession.findOne(filter).lean()).expiresAt.getTime();
            assert.equal((await c.agent.get('/api/wallets')).headers['set-cookie'], undefined);
            assert.equal((await AuthSession.findOne(filter).lean()).expiresAt.getTime(), before);
            // Opened an hour later, or on day 3: 7 full days start again.
            for (const elapsed of [hour + 1000, 3 * day]) {
                await place(7 * day - elapsed);
                assert.equal((await c.agent.get('/api/wallets')).status, 200);
                assert.ok(await left() > 7 * day - 60000, 'after ' + elapsed / hour + ' hours');
            }
        } finally { process.env.JWT_EXPIRES_IN = previous; }
    });

    it('never extends a session beyond 30 days after sign-in, nor one that has already ended', async () => {
        const c = await account(), minute = 60000, day = 86400000;
        const filter = { userId: new mongoose.Types.ObjectId(c.userId) };
        const place = fields => AuthSession.collection.updateOne(filter, { $set: fields });
        const createdAt = new Date(Date.now() - 30 * day + 20 * minute);
        await place({ createdAt, expiresAt: new Date(Date.now() + 5 * minute) });
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
        assert.equal((await AuthSession.findOne(filter).lean()).expiresAt.getTime(), createdAt.getTime() + 30 * day);
        await place({ createdAt: new Date(Date.now() - 31 * day), expiresAt: new Date(Date.now() + 5 * minute) });
        const last = (await AuthSession.findOne(filter).lean()).expiresAt.getTime();
        assert.equal((await c.agent.get('/api/auth/session')).status, 200);
        assert.equal((await AuthSession.findOne(filter).lean()).expiresAt.getTime(), last);
        await place({ createdAt: new Date(), expiresAt: new Date(Date.now() - 1000) });
        assert.equal((await c.agent.get('/api/auth/session')).status, 401);
    });

    it('P2-16: wrong passwords are counted per email from any address, known or not, and a correct one starts over', async () => {
        const c = await account(), unknown = crypto.randomUUID() + '@example.test';
        const guess = async (email, value = 'wrong-password-1234') => (await anonymous()).send('post', 'login', { email, password: value });
        for (let i = 0; i < 5; i += 1) assert.equal((await guess(c.email)).status, 401);
        assert.equal((await guess(c.email, password)).status, 200);
        const blocked = {};
        for (const email of [c.email.toUpperCase(), unknown]) {
            // Sent together: the count is taken before the password is checked, so none slips through.
            const statuses = (await Promise.all(Array.from({ length: 25 }, () => guess(email)))).map(response => response.status);
            assert.deepEqual([statuses.filter(status => status === 401).length, statuses.filter(status => status === 429).length], [20, 5]);
            const next = await guess(email, password);
            assert.equal(next.status, 429);
            blocked[email] = next.body;
        }
        assert.deepEqual(...Object.values(blocked), 'the answer does not tell which email has an account');
        assert.equal((await c.agent.get('/api/auth/session')).status, 200, 'people already signed in are not affected');
        const stored = JSON.stringify(await AuthThrottle.find().lean());
        assert.equal(stored.includes(c.email) || stored.includes(unknown), false);

        // The count ends with its window, without waiting for the TTL job; recovering by email ends it at once.
        await AuthThrottle.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        assert.equal((await guess(c.email)).status, 401);
        await Promise.all(Array.from({ length: 20 }, () => guess(c.email)));
        assert.equal((await guess(c.email, password)).status, 429);
        await withMailbox(async mails => {
            const visitor = await anonymous();
            await visitor.send('post', 'forgot-password', { email: c.email });
            assert.equal((await visitor.send('post', 'reset-password', { email: c.email,
                token: lastToken(mails, c.email, '/reset-password'), newPassword: password + '-new' })).status, 200);
        });
        assert.equal((await guess(c.email, password + '-new')).status, 200);
    });

    it('P3-2: tells the owner when the password, the email or 2FA changes, and never fails the change itself', () => withMailbox(async mails => {
        const c = await account(), email = crypto.randomUUID() + '@example.test';
        const notices = to => mails.filter(mail => mail.to === to && !mail.html.includes('href=')).map(mail => mail.subject);
        await c.send('put', 'preferences', { notifications: { locale: 'en' } });
        assert.equal((await c.send('put', 'profile', { name: 'Only a name' })).status, 200);
        assert.equal(mails.length, 0);

        assert.equal((await c.send('put', 'profile', { currentPassword: password, newPassword: password + '-2' })).status, 200);
        assert.deepEqual(notices(c.email), ['Your CaltDHy password was changed']);
        await c.send('post', 'forgot-password', { email: c.email });
        assert.equal((await c.send('post', 'reset-password', { email: c.email, token: lastToken(mails, c.email, '/reset-password'), newPassword: password })).status, 200);
        assert.deepEqual(notices(c.email), ['Your CaltDHy password was changed', 'Your CaltDHy password was changed']);

        // The old address hears about a new sign-in email, once it has really changed.
        assert.equal((await c.send('post', 'login', { email: c.email, password })).status, 200);
        assert.equal((await c.send('put', 'profile', { email, currentPassword: password })).status, 200);
        assert.equal(notices(c.email).length, 2);
        assert.equal((await c.send('post', 'verify-email', { email, token: lastToken(mails, email, '/verify-email') })).status, 200);
        assert.equal(notices(c.email).at(-1), 'Your CaltDHy sign-in email was changed');
        assert.equal(mails.at(-1).text.includes(email), false, 'the new address stays masked');
        assert.deepEqual(notices(email), []);

        // 2FA switched off, with a mail provider that is down: the change still succeeds and nothing leaks into the log.
        await User.updateOne({ _id: c.userId }, { $set: { 'twoFactor.enabled': true, 'twoFactor.secret': totp.encryptSecret(totp.generateSecret()),
            'twoFactor.recoveryCodes': ['ABCDE-FGHJK', 'KKKKK-22222'].map(totp.hashRecoveryCode) } });
        assert.equal((await c.send('post', '2fa/disable', { currentPassword: password, code: 'ABCDE-FGHJK' })).status, 200);
        assert.deepEqual(notices(email), ['Two-factor sign-in was turned off']);
        const log = console.error, logs = [];
        nodemailer.createTransport = () => ({ async sendMail() { throw new Error('SENSITIVE_SENTINEL ' + email); } });
        console.error = (...args) => logs.push(args.join(' '));
        try { assert.equal((await c.send('put', 'profile', { currentPassword: password, newPassword: password + '-3' })).status, 200); }
        finally { console.error = log; }
        // Đúng một dòng, chỉ gồm mã request, route dạng mẫu và tên lỗi: không có email hay nội dung lỗi.
        assert.equal(logs.length, 1);
        assert.match(logs[0], /^\[auth\] notice_delivery_failed request=[a-f0-9-]{36} route="PUT \/api\/auth\/profile" error=Error$/);
        assert.equal((await (await anonymous()).send('post', 'login', { email, password: password + '-3' })).status, 200);
    }));

    it('P3-11: a sign-in that cannot succeed still pays for one password check of the same cost', async () => {
        const c = await account(), passwordless = await account(), original = bcrypt.compare;
        await User.updateOne({ _id: passwordless.userId }, { $unset: { password: '' } });
        const cost = async email => {
            const checked = [];
            bcrypt.compare = (value, stored) => { checked.push(bcrypt.getRounds(stored)); return original.call(bcrypt, value, stored); };
            try {
                const response = await (await anonymous()).send('post', 'login', { email, password: 'wrong-password-1234' });
                assert.deepEqual([response.status, response.body.message], [401, 'Email hoặc mật khẩu không đúng.']);
            } finally { bcrypt.compare = original; }
            return checked;
        };
        const expected = await cost(c.email);
        assert.equal(expected.length, 1);
        assert.deepEqual(await cost(crypto.randomUUID() + '@example.test'), expected);
        assert.deepEqual(await cost(passwordless.email), expected);
    });

    it('P2-16: at most one email a minute and five a day per address, with the same answer every time', () => withMailbox(async mails => {
        const c = await account(), visitor = await anonymous();
        const ask = path => visitor.send('post', path, { email: c.email });
        const sent = () => mails.filter(mail => mail.to === c.email).length;
        const answers = [await ask('forgot-password'), await ask('forgot-password')];
        assert.equal(sent(), 1);
        const first = lastToken(mails, c.email, '/reset-password');
        // A verification email must not swallow the recovery email someone is waiting for, or the other way round.
        answers.push(await ask('resend-verification'));
        assert.equal(sent(), 2);
        for (let i = 0; i < 7; i += 1) { await afterMailPause(); answers.push(await ask('forgot-password')); }
        assert.equal(sent(), 6, 'five recovery emails and one verification email');
        answers.push(await visitor.send('post', 'forgot-password', { email: crypto.randomUUID() + '@example.test' }));
        for (const answer of answers) assert.deepEqual([answer.status, answer.body], [200, answers[0].body]);
        // Refused requests leave the newest link that was really delivered usable.
        assert.notEqual(lastToken(mails, c.email, '/reset-password'), first);
        assert.equal((await visitor.send('post', 'reset-password', { email: c.email,
            token: lastToken(mails, c.email, '/reset-password'), newPassword: password + '-new' })).status, 200);
    }));

    it('P2-16: an email that could not be delivered does not use up a turn', () => withMailbox(async mails => {
        const c = await account(), working = nodemailer.createTransport, log = console.error;
        nodemailer.createTransport = () => ({ async sendMail() { throw new Error('Synthetic delivery failure'); } });
        console.error = () => {};
        try {
            assert.equal((await c.send('post', 'forgot-password', { email: c.email })).status, 200);
            // Failing before there is an email to send counts the same.
            nodemailer.createTransport = working;
            process.env.CLIENT_URL = 'app.example.test';
            assert.equal((await c.send('post', 'forgot-password', { email: c.email })).status, 200);
        } finally { nodemailer.createTransport = working; console.error = log; process.env.CLIENT_URL = 'http://127.0.0.1:24127'; }
        assert.equal(mails.length, 0);
        assert.equal((await c.send('post', 'forgot-password', { email: c.email })).status, 200);
        assert.equal(mails.length, 1);
    }));

    it('answers before the email leaves, so the wait does not tell which email has an account', () => withMailbox(async mails => {
        const c = await account();
        let open;
        const gate = new Promise(resolve => { open = resolve; });
        nodemailer.createTransport = () => ({ async sendMail(message) { await gate; mails.push(message); } });
        // The gate opens by itself in the end: an answer that waits for the email fails below instead of hanging.
        const fallback = setTimeout(open, 5000);
        const response = await c.send('post', 'forgot-password', { email: c.email }, false);
        assert.deepEqual([response.status, mails.length], [200, 0]);
        clearTimeout(fallback); open();
        await drainBackground();
        assert.ok(lastToken(mails, c.email, '/reset-password'));
    }));

    it('a second email that fails leaves the delivered link working, but never revives a cancelled one', () => withMailbox(async mails => {
        const working = nodemailer.createTransport, log = console.error;
        for (const cancelled of [false, true]) {
            const c = await account(), visitor = await anonymous();
            await visitor.send('post', 'forgot-password', { email: c.email });
            const token = lastToken(mails, c.email, '/reset-password');
            await afterMailPause();
            const outcomes = [];
            nodemailer.createTransport = () => ({ async sendMail(message) {
                if (!message.html.includes('/reset-password')) return;
                outcomes.push(cancelled ? (await c.send('put', 'profile',
                    { currentPassword: password, newPassword: password + '-new' })).status : 'refused');
                throw new Error('Synthetic delivery failure');
            } });
            console.error = () => {};
            try { await visitor.send('post', 'forgot-password', { email: c.email }); }
            finally { nodemailer.createTransport = working; console.error = log; }
            assert.deepEqual(outcomes, [cancelled ? 200 : 'refused']);
            assert.equal((await visitor.send('post', 'reset-password', { email: c.email, token,
                newPassword: password + '-reset' })).status, cancelled ? 400 : 200);
        }
    }));

    it('says so when the mail service is down, in the same words for every email', () => withMailbox(async mails => {
        const c = await account(), visitor = await anonymous(), original = mail.mailAvailable;
        const turns = await AuthThrottle.find().lean();
        mail.mailAvailable = async () => false;
        try {
            for (const path of MAIL_PATHS) {
                for (const email of [c.email, crypto.randomUUID() + '@example.test', 'not-an-email', undefined]) {
                    const response = await visitor.send('post', path, { email });
                    assert.deepEqual([response.status, response.body], [503, { success: false, code: 'MAIL_DOWN',
                        message: 'Hệ thống gửi email đang gặp sự cố nên chưa gửi được liên kết. Vui lòng thử lại sau.' }]);
                }
            }
        } finally { mail.mailAvailable = original; }
        const stored = await User.findById(c.userId).select('+resetPasswordToken +emailVerificationToken').lean();
        assert.deepEqual([stored.resetPasswordToken, stored.emailVerificationToken, mails.length], [undefined, undefined, 0]);
        assert.deepEqual(await AuthThrottle.find().lean(), turns);
    }));

    it('rotating the session key invalidates copied cookies immediately', async () => {
        const c = await account();
        assert.equal(await AuthSession.countDocuments({ userId: c.userId }), 1);
        const previous = process.env.JWT_SECRET;
        process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
        try { assert.equal((await c.agent.get('/api/auth/session')).status, 401); }
        finally { process.env.JWT_SECRET = previous; }
    });

    it('HTTPS mode uses host-only Secure HttpOnly cookies even on a loopback upstream', () => {
        process.env.CLIENT_URL = 'https://app.example.test';
        process.env.COOKIE_SECURE = 'false'; // Cannot weaken an HTTPS deployment.
        const cookies = [];
        try {
            security.setSession({ headers: {} }, { cookie: (...args) => cookies.push(args) }, {
                token: crypto.randomBytes(32).toString('hex'), expiresAt: new Date(Date.now() + 60000)
            });
            assert.equal(cookies.length, 2);
            for (const [name, , options] of cookies) {
                assert.ok(name.startsWith('__Host-')); assert.equal(options.secure, true);
                assert.equal(options.httpOnly, true); assert.equal(options.sameSite, 'strict');
                assert.equal(options.path, '/'); assert.equal(options.domain, undefined);
            }
        } finally { delete process.env.CLIENT_URL; delete process.env.COOKIE_SECURE; }
    });
});
