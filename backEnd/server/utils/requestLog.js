'use strict';
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');

/**
 * Log lỗi đủ để tìm nguyên nhân mà không lộ dữ liệu: mã request (client thấy ở header X-Request-Id), route dạng
 * mẫu, tên lỗi và mã lỗi. KHÔNG ghi message, stack, URL thật, query, thân request, header, email hay ID: message của
 * MongoDB và Mongoose thường chép lại giá trị người dùng nhập, và URL thật chứa ID bản ghi.
 */
const current = new AsyncLocalStorage();

/** Mã luôn do server sinh: nhận mã của client thì client viết được vào log. */
function requestId(req, res, next) {
    const id = crypto.randomUUID();
    res.set('X-Request-Id', id);
    current.run({ id, req }, next);
}

const TOKEN = /^[A-Za-z0-9_]{1,60}$/;
const token = value => ((typeof value === 'string' && TOKEN.test(value)) || Number.isSafeInteger(value) ? String(value) : null);

/** "PUT /api/wallets/:id". Chưa khớp route nào (lỗi ở middleware) thì chỉ có method: đường dẫn thật có thể chứa ID. */
function routeOf(req) {
    const pattern = typeof req.route?.path === 'string' ? req.route.path : Array.isArray(req.route?.path) ? req.route.path[0] : null;
    return req.method + (pattern === null ? '' : ' ' + (req.baseUrl.toLowerCase() + pattern).replace(/(?<=.)\/$/, ''));
}

/**
 * @param {string} event Tên sự kiện cố định, ví dụ '[finance] route_failed'
 * @param {any} [error]
 */
function logFailure(event, error) {
    const context = current.getStore();
    const parts = [event];
    if (context) parts.push('request=' + context.id, 'route="' + routeOf(context.req) + '"');
    const name = token(error?.name), code = token(error?.code), status = token(error?.status);
    if (name) parts.push('error=' + name);
    if (code) parts.push('code=' + code);
    if (status) parts.push('status=' + status);
    console.error(parts.join(' '));
}

module.exports = { requestId, logFailure };
