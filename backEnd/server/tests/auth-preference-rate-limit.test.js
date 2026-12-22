'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');

Object.assign(process.env, {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '24128',
    JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    TRUST_PROXY_HOPS: '1',
    API_RATE_LIMIT_MAX: '100',
    AUTH_RATE_LIMIT_MAX: '1'
});

for (const name of ['CLIENT_URL', 'CORS_WHITELIST', 'COOKIE_SECURE']) delete process.env[name];

const { issueCsrf } = require('../utils/sessionSecurity');
const app = require('../server');

function anonymousCsrf() {
    const req = { headers: {} };
    let cookie;
    const token = issueCsrf(req, {
        cookie(name, value) { cookie = `${name}=${value}`; }
    });
    return { cookie, token };
}

test('preference saves use the global limit without consuming the login limit', async () => {
    const { cookie, token } = anonymousCsrf();
    const send = (path, body) => request(app).put(path)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send(body);

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await send('/api/auth/preferences', { analyticsExcludeRecurring: true });
        assert.equal(response.status, 503);
    }

    const firstLogin = await request(app).post('/api/auth/login')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'person@example.test', password: 'Password-1234' });
    assert.equal(firstLogin.status, 503);

    const blockedLogin = await request(app).post('/api/auth/login')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'person@example.test', password: 'Password-1234' });
    assert.equal(blockedLogin.status, 429);
});

test('login attempts share the auth limit across IPv6 rotation and URL aliases', async () => {
    const { cookie, token } = anonymousCsrf();
    const login = (ip, path) => request(app).post(path)
        .set('X-Forwarded-For', ip)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send({ email: 'person@example.test', password: 'Password-1234' });

    assert.equal((await login('2001:db8:9876:1200::1', '/api/AUTH/LOGIN')).status, 503);
    const blocked = await login('2001:db8:9876:12ff::2', '/api/auth/login/');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers['ratelimit-limit'], '1');
    assert.match(blocked.headers['cache-control'], /no-store/);
    assert.equal((await login('2001:db8:9876:1300::1', '/api/auth/login')).status, 503);
});

const caller = (ip) => {
    const { cookie, token } = anonymousCsrf();
    return (method, path) => request(app)[method](path)
        .set('X-Forwarded-For', ip)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', token)
        .send(method === 'get' ? undefined : {});
};

test('account management has its own larger limit, separate from the login limit', async () => {
    const send = caller('203.0.113.40');
    // Đường dẫn viết hoa hay có dấu "/" cuối vẫn tới cùng một route nên phải cùng một bộ đếm.
    const account = [['put', '/api/auth/profile'], ['put', '/api/AUTH/Profile/'],
        ['post', '/api/auth/2fa/setup'], ['post', '/api/auth/2fa/enable'], ['post', '/api/auth/2fa/disable'],
        ['post', '/api/auth/push-subscriptions'], ['post', '/api/auth/push-subscriptions/remove'],
        ['post', '/api/auth/oauth/google/link'], ['post', '/api/auth/OAuth/facebook/Unlink/'],
        ['post', '/api/auth/email-change/resend'], ['post', '/api/auth/email-change/cancel'],
        ['delete', '/api/auth/account']];
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const [method, path] = account[attempt % account.length];
        const response = await send(method, path);
        assert.equal(response.status, 503, `${method} ${path}`);
        assert.equal(response.headers['ratelimit-limit'], '30', `${method} ${path}`);
    }
    for (const [method, path] of account) assert.equal((await send(method, path)).status, 429, `${method} ${path}`);
    assert.equal((await send('post', '/api/auth/login')).status, 503, 'đăng nhập không bị tính chung');
});

test('every way of signing in or recovering an account keeps the strict limit', async () => {
    const strict = [['post', '/api/auth/login'], ['post', '/api/auth/register'], ['post', '/api/auth/forgot-password'],
        ['post', '/api/auth/reset-password'], ['post', '/api/auth/verify-email'], ['post', '/api/auth/resend-verification'],
        ['post', '/api/auth/oauth/complete'], ['get', '/api/auth/oauth/google/callback'],
        // Express không phân biệt hoa thường khi chọn route, nên bộ đếm cũng không được phân biệt.
        ['get', '/api/AUTH/OAuth/google/Callback/'], ['post', '/api/auth/oauth/google/linked']];
    for (const [index, [method, path]] of strict.entries()) {
        const send = caller(`198.51.100.${index + 1}`);
        const first = await send(method, path);
        assert.equal(first.status, 503, path);
        assert.equal(first.headers['ratelimit-limit'], '1', path);
        assert.equal((await send(method, path)).status, 429, path);
        assert.equal((await send('put', '/api/auth/profile')).status, 503, `${path} không chiếm bộ đếm tài khoản`);
    }
});
