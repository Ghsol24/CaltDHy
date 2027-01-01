'use strict';

const nodemailer = require('nodemailer');
const { validEmail } = require('./emailAddress');
const { logFailure } = require('./requestLog');

const BREVO_API = 'https://api.brevo.com/v3';
const CHECK_TIMEOUT_MS = 5000;
// Brevo tự tắt khóa sau 90 ngày không có lệnh gọi thành công; lần kiểm tra hằng ngày giữ khóa được dùng.
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
// Brevo Free cho 100 lần hỏi tài khoản mỗi giờ. Với hai mốc này, mailAvailable hỏi nhiều nhất 60 lần một giờ.
const OK_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const SEND_BLOCK_MS = 10 * 60 * 1000;

// Chỉ lỗi của dịch vụ mới được đánh dấu hỏng. Lỗi do riêng một thư (400 sai địa chỉ người nhận) mà tính vào thì
// một địa chỉ sai khóa chức năng của mọi người.
const DOWN_STATUSES = new Set([401, 402, 403]);
const DOWN_CODES = new Set(['unauthorized', 'permission_denied', 'not_enough_credits', 'account_under_validation',
    'EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS']);

let down = false;
let nextCheckAt = 0;
// Sau một lần gửi thật bị từ chối: hỏi tài khoản vẫn ổn (ví dụ đã hết lượt gửi) cũng chưa tin.
let blockedUntil = 0;
let inflight = null;

function configuredProvider() {
    const provider = process.env.EMAIL_PROVIDER || (process.env.BREVO_API_KEY ? 'brevo' : 'gmail');
    if (provider === 'brevo' && process.env.BREVO_API_KEY && validEmail(process.env.EMAIL_FROM)) {
        return 'brevo';
    }
    if (provider === 'gmail' && validEmail(process.env.GMAIL_USER) && process.env.GMAIL_PASS) {
        return 'gmail';
    }
    return null;
}

const gmailTransport = () => nodemailer.createTransport({
    service: 'gmail', logger: false, debug: false,
    disableFileAccess: true, disableUrlAccess: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_PASS }
});

/** Lỗi khi Brevo từ chối: chỉ giữ mã HTTP và trường `code`. Câu chữ của Brevo có thể chép lại địa chỉ người nhận. */
async function rejection(response) {
    /** @type {Error & { status?: number, code?: string }} */
    const error = new Error('Email delivery rejected.');
    error.status = response.status;
    try {
        const body = await response.json();
        if (typeof body?.code === 'string') error.code = body.code;
    } catch { /* thân không phải JSON: mã HTTP là đủ */ }
    return error;
}

/** fetch giấu mã lỗi mạng trong `cause`, nơi logFailure không đọc. */
function withNetworkCode(error) {
    if (error?.cause?.code && !error.code) error.code = error.cause.code;
    return error;
}

function serviceDown(error) {
    if (error?.status === 429) return false;
    return DOWN_STATUSES.has(error?.status) || error?.status >= 500 || DOWN_CODES.has(error?.code) ||
        // Hết giờ, và lỗi mạng của fetch (TypeError kèm `cause`).
        error?.name === 'TimeoutError' || (error?.name === 'TypeError' && Boolean(error.cause));
}

function report(error) {
    if (error) logFailure('[mail] rejected', error);
    else console.log('[mail] ok provider=' + configuredProvider());
}

/** Chỉ in khi đổi trạng thái. @returns {boolean} có in hay không */
function setHealth(error) {
    if (down === Boolean(error)) return false;
    down = Boolean(error);
    report(error);
    return true;
}

async function deliver(provider, { to, subject, html, text }) {
    if (provider === 'gmail') {
        await gmailTransport().sendMail({
            from: '"CaltDHy" <' + process.env.GMAIL_USER + '>', to, subject, html, text
        });
        return;
    }
    const response = await fetch(BREVO_API + '/smtp/email', {
        method: 'POST',
        headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'api-key': process.env.BREVO_API_KEY
        },
        body: JSON.stringify({
            sender: { name: 'CaltDHy', email: process.env.EMAIL_FROM },
            to: [{ email: to }], subject, htmlContent: html, textContent: text
        }),
        signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw await rejection(response);
}

/**
 * `anonymous`: thư do người chưa đăng nhập yêu cầu. Chỉ email CÓ tài khoản mới dẫn tới một lần gửi, nên kết quả của
 * nó, dù hỏng hay thành công, không được đổi trạng thái chung: nếu đổi, hỏi tiếp một email bất kỳ là biết email
 * trước có tài khoản hay không (qua câu 503, hoặc qua việc lần đó có phải chờ hỏi lại dịch vụ).
 * @param {{ to: string, subject: string, html: string, text: string }} message
 * @param {{ anonymous?: boolean }} [options]
 */
// Không thêm await nào trước lệnh gửi: nơi gọi không chờ thư báo, nhưng thư phải được gửi đi ngay trong cùng lượt.
async function sendAccountEmail(message, { anonymous = false } = {}) {
    const provider = configuredProvider();
    if (!provider) throw new Error('Email unavailable.');
    try {
        await deliver(provider, message);
    } catch (error) {
        withNetworkCode(error);
        if (!anonymous && serviceDown(error)) {
            blockedUntil = Date.now() + SEND_BLOCK_MS;
            setHealth(error);
        }
        throw error;
    }
    if (anonymous) return;
    blockedUntil = 0;
    nextCheckAt = Date.now() + OK_MS;
    setHealth(null);
}

/** Hỏi xem dịch vụ còn nhận khóa hay mật khẩu không, không gửi thư nào. Ném lỗi nếu không. */
async function ask(provider) {
    if (provider === 'gmail') {
        let timer;
        const timeout = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('Email check timed out.'), { code: 'ETIMEDOUT' })),
                CHECK_TIMEOUT_MS);
        });
        try { await Promise.race([gmailTransport().verify(), timeout]); } finally { clearTimeout(timer); }
        return;
    }
    const response = await fetch(BREVO_API + '/account', {
        headers: { accept: 'application/json', 'api-key': process.env.BREVO_API_KEY },
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
    if (!response.ok) throw await rejection(response);
    // Thân là thông tin tài khoản Brevo: bỏ đi, không đọc.
    response.body?.cancel().catch(() => {});
}

function settle(error) {
    const now = Date.now();
    let reported = false;
    if (error) {
        if (serviceDown(withNetworkCode(error))) reported = setHealth(error);
    } else if (now >= blockedUntil) {
        reported = setHealth(null);
    }
    nextCheckAt = now + (down ? RETRY_MS : OK_MS);
    return { error, reported };
}

/** Một lần hỏi dịch vụ; các lời gọi cùng lúc dùng chung. Không bao giờ ném lỗi. */
function checkMail() {
    if (!inflight) {
        inflight = ask(configuredProvider()).then(() => settle(null), settle).finally(() => { inflight = null; });
    }
    return inflight;
}

/**
 * Dịch vụ gửi thư có nhận việc lúc này không. Câu trả lời KHÔNG phụ thuộc email đang hỏi và hàm không bao giờ ném
 * lỗi, nên nơi gọi báo thẳng cho người dùng được mà không làm lộ email nào có tài khoản.
 * @returns {Promise<boolean>}
 */
async function mailAvailable() {
    const provider = configuredProvider();
    if (!provider) return false;
    const due = Date.now() >= Math.max(nextCheckAt, blockedUntil);
    // Gmail không bị hỏi trước mỗi yêu cầu: hết thời gian chờ thì nhận việc lại, để lần gửi thật trả lời.
    if (provider === 'gmail') return !down || due;
    if (due) await checkMail();
    return !down;
}

/** Kiểm tra dịch vụ gửi thư lúc khởi động rồi định kỳ. @returns {NodeJS.Timeout} bộ hẹn giờ */
function startMailCheck() {
    // Lần nào cũng in kết quả, để log sau mỗi lần deploy cho biết gửi thư có đang ổn không.
    const tick = () => {
        if (!configuredProvider()) { console.log('[mail] off'); return; }
        void checkMail().then(({ error, reported }) => { if (!reported) report(error); });
    };
    const timer = setInterval(tick, CHECK_INTERVAL_MS);
    timer.unref();
    tick();
    return timer;
}

/** Quên kết quả đã nhớ; dùng giữa các ca test. */
function resetMailHealth() {
    down = false;
    nextCheckAt = 0;
    blockedUntil = 0;
    inflight = null;
}

module.exports = { configuredProvider, sendAccountEmail, mailAvailable, startMailCheck, resetMailHealth };
