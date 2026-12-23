'use strict';
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const MoneyLock = require('../models/MoneyLock');
const Receipt = require('../models/IdempotencyReceipt');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Jar = require('../models/Jar');
const Installment = require('../models/Installment');
const { runWithTransaction } = require('./mongoTransaction');
const { getAllWalletBalances } = require('./walletBalance');
const { isFiniteInteger } = require('./money');
const { isValidDateString } = require('./localDate');
const { logFailure } = require('./requestLog');

class Rejected extends Error {
    constructor(status, body) { super('Financial request rejected.'); this.status = status; this.body = body; }
}
function reject(message, status = 400) { throw new Rejected(status, { success: false, message }); }
function canonical(value, depth = 0) {
    if (depth > 32) reject('Dữ liệu yêu cầu có quá nhiều lớp lồng nhau.');
    if (Array.isArray(value)) return '[' + value.map(item => canonical(item, depth + 1)).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
        .map(key => JSON.stringify(key) + ':' + canonical(value[key], depth + 1)).join(',') + '}';
    return JSON.stringify(value);
}
async function validateInput(req) {
    const body = req.body || {};
    for (const key of ['nextDueDate', 'targetDate', 'endDate']) {
        const value = body[key];
        if (value === undefined || value === null) continue;
        if (value === '' && key !== 'endDate') continue;
        if (!isValidDateString(value)) reject('Ngày không hợp lệ.');
    }
    for (const key of ['amount', 'fee', 'initialBalance', 'creditLimit', 'target', 'current']) {
        if (body[key] !== undefined && (!isFiniteInteger(body[key]) ||
            (key !== 'initialBalance' && body[key] < 0))) reject('Số tiền phải là số nguyên VNĐ trong miền chính xác.');
    }
    for (const [key, Model] of Object.entries({ walletId: Wallet, toWalletId: Wallet,
        transferToWalletId: Wallet, replacementWalletId: Wallet, jarId: Jar, installmentId: Installment })) {
        const value = body[key];
        if (value === undefined || value === null || value === '') continue;
        if (key === 'walletId' && value === 'w_default_cash' && req.baseUrl === '/api/spending') continue;
        if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) reject('ID liên kết không hợp lệ.');
        const filter = { _id: value, userId: req.user.id };
        if (Model === Wallet) filter.archived = false;
        // Gộp kiểu 3 model làm TypeScript không chọn được chữ ký exists() của Mongoose 9.
        if (!await /** @type {import('mongoose').Model<any>} */ (Model).exists(filter)) reject('Dữ liệu liên kết không tồn tại hoặc không thuộc tài khoản.');
    }
    if (req.baseUrl.toLowerCase() === '/api/spending' && (body.jarId || body.installmentId)) {
        reject('Giao dịch hũ/khoản định kỳ phải được tạo từ API chuyên biệt.');
    }
}
async function verifyBalances(userId) {
    // Đọc lần lượt, không Promise.all: mọi truy vấn ở đây chạy chung một phiên transaction của MongoDB.
    const wallets = await Wallet.find({ userId }).lean();
    const balances = await getAllWalletBalances(userId, wallets);
    for (const wallet of wallets) {
        const balance = balances[wallet._id.toString()];
        if (!Number.isSafeInteger(balance)) reject('Số dư vượt miền số nguyên chính xác.', 409);
        if (wallet.archived && balance !== 0) reject('Không thể thay đổi số dư của ví đã đóng.', 409);
        const minimum = wallet.type === 'credit' ? -(wallet.creditLimit || 0) : 0;
        if (balance < minimum) reject('Số dư ví không đủ hoặc vượt hạn mức tín dụng.', 409);
    }
    let total = Object.values(balances).reduce((sum, value) => sum + BigInt(value), 0n);
    // select() bằng chuỗi làm kiểu mongoose suy ra mất kiểu từng trường; ở đây chỉ lấy hai trường số.
    const jars = /** @type {Array<{ current: number, target: number }>} */ (/** @type {unknown} */ (
        await Jar.find({ userId }).select('current target').lean()));
    for (const jar of jars) {
        if (!Number.isSafeInteger(jar.current) || jar.current < 0 || !Number.isSafeInteger(jar.target)) {
            reject('Số dư hũ không hợp lệ.', 409);
        }
        total += BigInt(jar.current);
    }
    if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
        reject('Tổng tài sản vượt miền số nguyên chính xác.', 409);
    }
    for (const item of await Installment.find({ userId }).select('amount totalPaid').lean()) {
        if (!Number.isSafeInteger(item.amount) || !Number.isSafeInteger(item.totalPaid)) reject('Tổng tiền định kỳ vượt miền chính xác.', 409);
    }
}
const RECEIPT_GZIP_BYTES = 2048;
/** Phần câu trả lời trong biên nhận (xem models/IdempotencyReceipt.js). */
function receiptBody(body) {
    let needsExactJson = false;
    const bodyJson = JSON.stringify(body, (property, value) => {
        if (['__proto__', 'constructor', 'prototype'].includes(property)) needsExactJson = true;
        return value;
    });
    if (Buffer.byteLength(bodyJson) > RECEIPT_GZIP_BYTES) return { bodyGzip: zlib.gzipSync(bodyJson) };
    return { body, ...(needsExactJson ? { bodyJson } : {}) };
}
/**
 * Đọc biên nhận dạng lean, gồm cả biên nhận tạo từ trước khi có bodyJson hay bodyGzip.
 * @param {{ body?: any, bodyJson?: string, bodyGzip?: any }} saved
 */
function replayBody({ body, bodyJson, bodyGzip }) {
    if (bodyGzip) return JSON.parse(zlib.gunzipSync(Buffer.isBuffer(bodyGzip) ? bodyGzip : bodyGzip.value()).toString('utf8'));
    return bodyJson === undefined ? body : JSON.parse(bodyJson);
}
/**
 * Lệnh ghi tiền của một tài khoản chạy lần lượt: ai cũng phải đổi cùng một bản ghi MoneyLock trước khi
 * đọc sổ, nên hai lệnh chồng nhau thì MongoDB huỷ một lệnh và chạy lại sau khi lệnh kia xong.
 *
 * Xóa tài khoản cũng cầm khoá này rồi xóa luôn nó. Lệnh ghi bị chạy lại sau đó không còn thấy khoá, nên phải
 * dừng, nếu không nó để lại ví/hũ/khoản nợ không của ai. Chưa có khoá còn có thể là lần ghi đầu tiên của tài
 * khoản mới: phân biệt bằng User. Khoá được tạo ngay trong transaction (không tạo trước ở ngoài), để lệnh tới
 * muộn không dựng lại khoá của tài khoản đã mất.
 */
async function runWithMoneyLock(userId, work) {
    return runWithTransaction(async () => {
        // All wallet/jar/ledger writes acquire the same fence before reading.
        // A random token always writes, even after arbitrarily many requests.
        // A numeric revision could eventually round to an unchanged value.
        const token = crypto.randomUUID();
        const lock = await MoneyLock.updateOne({ _id: userId }, { $set: { token } });
        if (lock.matchedCount === 0) {
            if (!await User.exists({ _id: userId })) {
                throw new Rejected(401, { success: false, code: 'SESSION_EXPIRED',
                    message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
            }
            try { await MoneyLock.create({ _id: userId, token }); }
            catch (error) {
                // Một lệnh ghi đầu tiên khác vừa tạo khoá xong: chạy lại từ đầu để xếp hàng sau nó.
                if (error?.code === 11000) error.addErrorLabel?.('TransientTransactionError');
                throw error;
            }
        }
        return work();
    });
}
/**
 * Bọc một route tiền trong transaction. Lệnh ghi cầm khoá của tài khoản. Lệnh đọc (GET/HEAD) không cầm
 * khoá: nó đọc một snapshot đã commit nên các truy vấn trong cùng request luôn khớp nhau, và không
 * chặn lệnh nào. Vì vậy handler GET không được ghi dữ liệu.
 *
 * Sau mỗi lệnh ghi, số dư mọi ví và hũ được cộng lại từ sổ để kiểm. Chỉ tắt (`verifyBalances: false`) cho route
 * chắc chắn không ghi vào ví, giao dịch, hũ hay số tiền của khoản định kỳ; khoá tiền, Idempotency-Key và
 * transaction vẫn giữ nguyên. Danh sách route được tắt bị khoá bởi tests/money-integrity.test.js.
 * @param {(req: any, res: any, next: (error?: unknown) => void) => unknown} handler
 * @param {{ verifyBalances?: boolean }} [options]
 */
function financialRequest(handler, { verifyBalances: checkBalances = true } = {}) {
    async function transactionHandler(req, res, next) {
        const write = !['GET', 'HEAD'].includes(req.method);
        const key = req.get('Idempotency-Key');
        if (write && (typeof key !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key))) {
            return res.status(400).json({ success: false, message: 'Cần Idempotency-Key dạng UUID cho thao tác ghi.' });
        }
        try {
            const fingerprint = crypto.createHash('sha256').update(canonical({
                method: req.method, path: req.baseUrl.toLowerCase() + req.path,
                query: req.query, body: req.body || {}
            })).digest('hex');
            const work = async () => {
                if (write) {
                    const saved = await Receipt.findOne({ userId: req.user.id, key }).lean();
                    if (saved) {
                        if (saved.fingerprint !== fingerprint) reject('Idempotency-Key đã dùng với nội dung khác.', 409);
                        return { status: saved.status, body: replayBody(saved) };
                    }
                }
                await validateInput(req);
                let result;
                const reply = {
                    statusCode: 200,
                    status(code) { this.statusCode = code; return this; },
                    json(body) { result = { status: this.statusCode, body }; return this; }
                };
                await handler(req, reply, error => { throw error || new Error('Unexpected handler fallthrough.'); });
                if (!result) throw new Error('Missing financial response.');
                if (result.status >= 400) throw new Rejected(result.status, result.body);
                if (write) {
                    if (checkBalances) await verifyBalances(req.user.id);
                    await Receipt.create({ userId: req.user.id, key, fingerprint,
                        status: result.status, ...receiptBody(result.body) });
                }
                return result;
            };
            const response = await (write ? runWithMoneyLock(req.user.id, work) : runWithTransaction(work));
            return res.status(response.status).json(response.body);
        } catch (error) {
            if (error instanceof Rejected) return res.status(error.status).json(error.body);
            logFailure('[finance] transaction_failed', error);
            return res.status(503).json({ success: false, code: 'TRANSACTION_FAILED',
                message: 'Giao dịch chưa được xác nhận. Hãy thử lại với cùng mã yêu cầu.' });
        }
    }
    transactionHandler.verifiesBalances = checkBalances;
    return transactionHandler;
}
module.exports = { financialRequest, runWithMoneyLock };
