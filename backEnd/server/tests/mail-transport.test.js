'use strict';

// Không cần database. fetch luôn là bản giả: ca nào cũng không gọi Brevo thật.
const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { sendAccountEmail, mailAvailable, resetMailHealth } = require('../utils/mailTransport');

const MINUTE = 60 * 1000;
const SECRETS = ['SENSITIVE_API_KEY', 'person@example.test', 'SENSITIVE_BREVO_MESSAGE'];
const ENV = { EMAIL_PROVIDER: 'brevo', BREVO_API_KEY: SECRETS[0], EMAIL_FROM: 'sender@example.test' };
const mail = { to: SECRETS[1], subject: 'subject', html: '<p>html</p>', text: 'text' };
const accepted = () => ({ ok: true, status: 200 });
const refused = (status, code) => () => ({
    ok: false, status,
    json: async () => ({ code, message: SECRETS[2] + ' ' + SECRETS[0] + ' ' + SECRETS[1] })
});

describe('mail transport health', () => {
    const originalFetch = global.fetch;
    let account, send, asked, logs;

    beforeEach(() => {
        Object.assign(process.env, ENV);
        resetMailHealth();
        mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 1) });
        account = send = accepted;
        asked = 0;
        logs = [];
        global.fetch = async url => {
            if (!url.endsWith('/account')) return send();
            asked += 1;
            return account();
        };
        for (const method of ['log', 'error']) mock.method(console, method, line => logs.push(line));
    });
    afterEach(() => {
        global.fetch = originalFetch;
        mock.timers.reset();
        mock.restoreAll();
        for (const key of Object.keys(ENV)) delete process.env[key];
    });

    it('a rejected send carries status and code, and stays down even while the account check is fine', async () => {
        send = refused(401, 'unauthorized');
        await assert.rejects(sendAccountEmail(mail), { status: 401, code: 'unauthorized' });
        assert.deepEqual(logs, ['[mail] rejected error=Error code=unauthorized status=401']);
        mock.timers.tick(9 * MINUTE);
        assert.equal(await mailAvailable(), false);
        assert.equal(asked, 0);
        mock.timers.tick(MINUTE);
        assert.equal(await mailAvailable(), true);
        assert.equal(logs.at(-1), '[mail] ok provider=brevo');
    });

    it('a bad recipient does not take the service down for everyone', async () => {
        send = refused(400, 'invalid_parameter');
        await assert.rejects(sendAccountEmail(mail), { status: 400, code: 'invalid_parameter' });
        assert.equal(await mailAvailable(), true);
        assert.deepEqual(logs, []);
    });

    it('trusts a good answer for ten minutes and asks once for calls that arrive together', async () => {
        assert.deepEqual(await Promise.all([mailAvailable(), mailAvailable(), mailAvailable()]), [true, true, true]);
        mock.timers.tick(10 * MINUTE - 1);
        assert.equal(await mailAvailable(), true);
        assert.equal(asked, 1);
        mock.timers.tick(1);
        await mailAvailable();
        assert.equal(asked, 2);
    });

    it('an email asked for by a visitor never moves the shared state, sent or refused', async () => {
        await mailAvailable();
        mock.timers.tick(9 * MINUTE);
        await sendAccountEmail(mail, { anonymous: true });
        mock.timers.tick(MINUTE);
        await mailAvailable();
        assert.equal(asked, 2, 'a delivered email does not postpone the next check');
        send = refused(402, 'not_enough_credits');
        await assert.rejects(sendAccountEmail(mail, { anonymous: true }), { status: 402 });
        assert.equal(await mailAvailable(), true);
        assert.deepEqual(logs, []);
    });

    it('asks again one minute after a failed check and recovers', async () => {
        account = () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); };
        assert.equal(await mailAvailable(), false);
        account = accepted;
        mock.timers.tick(MINUTE - 1);
        assert.equal(await mailAvailable(), false);
        assert.equal(asked, 1);
        mock.timers.tick(1);
        assert.equal(await mailAvailable(), true);
        assert.deepEqual(logs, ['[mail] rejected error=TypeError code=ENOTFOUND', '[mail] ok provider=brevo']);
    });

    it('never logs the key, the address or what Brevo wrote', async () => {
        account = send = refused(401, SECRETS[1]);
        await assert.rejects(sendAccountEmail(mail));
        resetMailHealth();
        assert.equal(await mailAvailable(), false);
        assert.equal(logs.length, 2);
        for (const secret of SECRETS) assert.equal(logs.join('\n').includes(secret), false);
    });
});
