'use strict';

const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
if (process.env.NODE_ENV !== 'test') {
    require('dotenv').config({ path: path.join(__dirname, '.env') });
}
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const mongoose = require('mongoose');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { csrfProtection, sessionLifetime } = require('./utils/sessionSecurity');
const { localizeApiResponse, translateMessage, normalizeLocale } = require('./utils/i18n');
const { requestId, logFailure } = require('./utils/requestLog');
const { drainBackground } = require('./utils/backgroundTasks');

function integerSetting(name, fallback, maximum) {
    const value = process.env[name];
    if (value === undefined) return fallback;
    if (!/^[1-9]\d*$/.test(value)) throw new Error('Invalid configuration.');
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number > maximum) {
        throw new Error('Invalid configuration.');
    }
    return number;
}

function trustedProxyHops() {
    const value = process.env.TRUST_PROXY_HOPS || (process.env.RENDER === 'true' ? '1' : '0');
    if (!/^[0-3]$/.test(value)) throw new Error('Invalid proxy configuration.');
    return value === '0' ? false : Number(value);
}

function originSetting(value, production, allowPath = false) {
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!['http:', 'https:'].includes(url.protocol) || url.username ||
        url.password || url.search || url.hash ||
        (!allowPath && url.pathname !== '/') ||
        (production && !local && url.protocol !== 'https:')) {
        throw new Error('Invalid configuration.');
    }
    return url.origin;
}

let config;
try {
    const mode = process.env.NODE_ENV || 'production';
    if (!['production', 'development', 'test'].includes(mode)) {
        throw new Error('Invalid configuration.');
    }
    process.env.NODE_ENV = mode;
    sessionLifetime();
    if (process.env.COOKIE_SECURE && !['true', 'false'].includes(process.env.COOKIE_SECURE)) {
        throw new Error('Invalid cookie configuration.');
    }
    const registrationMode = process.env.REGISTRATION_MODE || 'open';
    if (!['open', 'invite'].includes(registrationMode)) throw new Error('Invalid registration configuration.');
    const onRender = process.env.RENDER === 'true';
    const port = integerSetting('PORT', onRender ? 10000 : 24127, 65535);
    const host = process.env.HOST || (onRender ? '0.0.0.0' : '127.0.0.1');
    if (!net.isIP(host)) throw new Error('Invalid configuration.');
    const origins = new Set([
        'http://localhost:' + port,
        'http://127.0.0.1:' + port,
        'http://[::1]:' + port
    ]);
    if (mode !== 'production') {
        for (const devPort of [5173, 4173, 3000]) {
            origins.add('http://localhost:' + devPort);
            origins.add('http://127.0.0.1:' + devPort);
        }
    }
    for (const value of (process.env.CORS_WHITELIST || '').split(',')) {
        if (value.trim()) origins.add(originSetting(value.trim(), mode === 'production'));
    }
    if (process.env.CLIENT_URL) {
        origins.add(originSetting(process.env.CLIENT_URL, mode === 'production', true));
    }
    config = {
        port, host, origins, registrationMode,
        proxyHops: trustedProxyHops(),
        apiLimit: integerSetting('API_RATE_LIMIT_MAX', 300, 100000),
        authLimit: integerSetting('AUTH_RATE_LIMIT_MAX', 10, 1000),
        publicProduction: mode === 'production' &&
            host !== '127.0.0.1' && host !== '::1'
    };
} catch {
    if (require.main === module) {
        console.error('[server] invalid_configuration');
        process.exit(1);
    }
    throw new Error('Invalid server configuration.');
}

const DEFAULT_BODY_LIMIT = 2 * 1024 * 1024;
// 16MB chứ không hơn: đo trên server thật, khôi phục 20.000 giao dịch + 10.000 bản sửa (16,6MB) đẩy bộ nhớ
// lên ~470MB, còn 20.000 + 20.000 (25MB) lên ~520MB, vượt 512MB của Render gói free.
// Đổi số này thì đổi cả câu báo 413 bên dưới và MAX_BACKUP_BYTES ở RestoreBackupPanel.jsx.
const RESTORE_BODY_LIMIT = 16 * 1024 * 1024;
mongoose.set('bufferCommands', false);
mongoose.set('autoCreate', false);
mongoose.set('autoIndex', false);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.proxyHops);
app.locals.registrationMode = config.registrationMode;

// Production: 'self' đã phủ chính server, nên chỉ liệt kê thêm origin thật đã cấu hình. Dev: bỏ địa chỉ dạng
// IPv6 vì Chrome không nhận nó trong CSP (báo lỗi ở console rồi bỏ qua). CORS phía dưới vẫn nhận đủ.
const connectOrigins = [...config.origins].filter(origin => {
    const { hostname } = new URL(origin);
    return process.env.NODE_ENV === 'production'
        ? !['localhost', '127.0.0.1', '[::1]'].includes(hostname)
        : hostname !== '[::1]';
});

app.use('/api', requestId);
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            scriptSrcAttr: ["'none'"],
            // React uses inline styles; scripts still cannot run inline.
            styleSrc: ["'self'", "'unsafe-inline'"],
            fontSrc: ["'self'"],
            imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
            connectSrc: ["'self'", ...connectOrigins],
            objectSrc: ["'none'"],
            baseUri: ["'none'"],
            frameAncestors: ["'none'"],
            formAction: ["'self'"],
            upgradeInsecureRequests: config.publicProduction ? [] : null
        }
    },
    strictTransportSecurity: config.publicProduction
        ? { maxAge: 31536000, includeSubDomains: false } : false,
    referrerPolicy: { policy: 'no-referrer' }
}));

app.use(cors({
    origin(origin, callback) {
        if (!origin || config.origins.has(origin)) return callback(null, true);
        const error = new Error('Origin denied.');
        error.code = 'CORS_ORIGIN_DENIED';
        return callback(error);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Accept-Language', 'X-CSRF-Token', 'Idempotency-Key'],
    credentials: true
}));

app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
app.use('/api', localizeApiResponse);
const limitMessage = {
    success: false,
    message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.'
};
// Every API path is counted, including auth paths with unusual casing.
app.use('/api', rateLimit({
    windowMs: 15 * 60 * 1000,
    max: config.apiLimit,
    ipv6Subnet: 56,
    standardHeaders: 'draft-6',
    legacyHeaders: false,
    message: limitMessage
}));
// Hai bộ đếm theo IP cho /api/auth. Mọi đường dẫn mặc định chịu mức chặt (đăng nhập, đăng ký, quên/đặt lại
// mật khẩu, xác minh, OAuth callback/complete); chỉ các thao tác của người đã đăng nhập liệt kê dưới đây
// dùng bộ đếm rộng hơn, để đổi hồ sơ hay bật thông báo không ăn vào số lần đăng nhập của cả mạng.
const ACCOUNT_PATHS = /^\/(?:profile|account|2fa\/(?:setup|enable|disable)|push-subscriptions(?:\/remove)?|email-change\/(?:resend|cancel)|oauth\/[^/]+\/(?:link|unlink))$/;
const UNCOUNTED_PATHS = ['/logout', '/preferences', '/sessions/revoke', '/sessions/revoke-others', '/oauth/cancel'];
// Express chọn route không phân biệt hoa thường và bỏ qua một dấu "/" cuối, nên bộ đếm cũng phải vậy.
const routePath = req => req.path.toLowerCase().replace(/(?<=.)\/$/, '');
function authRateLimit(max, counts) {
    return rateLimit({
        windowMs: 15 * 60 * 1000,
        max,
        ipv6Subnet: 56,
        standardHeaders: 'draft-6',
        legacyHeaders: false,
        message: limitMessage,
        skip: req => !counts(req, routePath(req))
    });
}
const authLimiters = [
    authRateLimit(config.authLimit, (req, path) => {
        // Callback của Google/Facebook là GET nhưng thực hiện đăng nhập và gọi ra ngoài, nên vẫn bị đếm.
        if (['GET', 'HEAD'].includes(req.method)) return /^\/oauth\/[a-z]+\/callback$/.test(path);
        return !UNCOUNTED_PATHS.includes(path) && !ACCOUNT_PATHS.test(path);
    }),
    // Không bao giờ chặt hơn mức đăng nhập, kể cả khi AUTH_RATE_LIMIT_MAX được nới.
    authRateLimit(Math.max(30, config.authLimit),
        (req, path) => !['GET', 'HEAD'].includes(req.method) && ACCOUNT_PATHS.test(path))
];

app.use('/api', csrfProtection);
// Một file sao lưu đầy đủ lớn hơn giới hạn 2MB chung; chỉ riêng đường dẫn khôi phục được nới. Thân lớn chỉ
// được đọc SAU khi phiên đã xác thực, để người chưa đăng nhập không bắt server nhận và phân tích hàng chục MB.
// Bộ phân tích 2MB bên dưới tự bỏ qua thân đã đọc ở đây.
app.post('/api/spending/restore-backup', checkDbReady,
    require('./middleware/authMiddleware').protect, express.json({ limit: RESTORE_BODY_LIMIT }));
app.use(express.json({ limit: DEFAULT_BODY_LIMIT }));
function checkDbReady(req, res, next) {
    if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({
            success: false,
            message: 'Dịch vụ dữ liệu chưa sẵn sàng. Vui lòng thử lại sau.'
        });
    }
    return next();
}

app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
        status: connected ? 'OK' : 'UNAVAILABLE',
        db: connected ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString()
    });
});
app.use('/api/auth', ...authLimiters, checkDbReady, require('./routes/auth'));
app.use('/api/spending', checkDbReady, require('./routes/spending'));
app.use('/api/debts', checkDbReady, require('./routes/debts'));
app.use('/api/jars', checkDbReady, require('./routes/jars'));
app.use('/api/wallets', checkDbReady, require('./routes/wallets'));
// Không dùng checkDbReady: khi Mongo chưa sẵn sàng vẫn trả được bản tỷ giá trong bộ nhớ.
app.use('/api/fx', require('./routes/fx'));
app.use('/api', (req, res) => {
    res.status(404).json({ success: false, message: 'API không tồn tại.' });
});

// Test dựng bản build giả ở thư mục tạm; ngoài test luôn là bản build của frontend.
const reactDistPath = (process.env.NODE_ENV === 'test' && process.env.TEST_CLIENT_DIST) ||
    path.join(__dirname, '..', '..', 'frontEnd-react', 'dist');
// Nén đặt SAU khối /api (đã kết thúc ở trên) nên chỉ chạm file tĩnh và trang HTML. Không nén phản hồi API:
// chúng mang token CSRF cạnh dữ liệu người dùng nhập, và kích thước sau nén có thể làm lộ token.
app.use(compression());
const reactIndexPath = path.join(reactDistPath, 'index.html');
// Do not publish dotfiles, source maps or configuration accidentally in dist.
app.use((req, res, next) => {
    let pathname;
    try { pathname = decodeURIComponent(req.path); } catch {
        return res.status(400).json({ success: false, message: 'Đường dẫn không hợp lệ.' });
    }
    if (pathname.split('/').some(segment => segment.startsWith('.')) ||
        /\.(?:map|pem|key|p12|pfx|zip|sql|bak)$/i.test(pathname)) {
        res.set('Cache-Control', 'no-store');
        return res.status(404).end();
    }
    return next();
});
if (fs.existsSync(reactIndexPath)) {
    // Vite đặt mã băm vào tên mọi file trong assets/, nên nội dung của một tên không bao giờ đổi. Các file
    // còn lại giữ nguyên tên qua mỗi bản (index.html, sw.js, manifest...) phải luôn hỏi lại server.
    const assetsPath = path.join(reactDistPath, 'assets') + path.sep;
    app.use(express.static(reactDistPath, {
        dotfiles: 'deny',
        index: false,
        setHeaders(res, filePath) {
            res.setHeader('Cache-Control', filePath.startsWith(assetsPath)
                ? 'public, max-age=31536000, immutable' : 'no-cache');
        }
    }));
    // File trong assets/ không còn (bản cũ sau khi deploy): trả 404 thật, không lưu đệm và không trả
    // index.html thay cho một file JavaScript.
    app.use('/assets', (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.status(404).end();
    });
    app.get('*', (req, res, next) => {
        if (!req.accepts('html')) return next();
        res.set('Cache-Control', 'no-store');
        return res.sendFile(reactIndexPath);
    });
}
app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài nguyên.' });
});

app.use((err, req, res, next) => {
    // Never log the message, URL, body, headers, connection URI or stack: logFailure keeps only the error name and code.
    let status = 500;
    let message = 'Lỗi server. Vui lòng thử lại.';
    let event = 'request_failed';
    if (err.code === 'CORS_ORIGIN_DENIED') {
        status = 403;
        message = 'Yêu cầu bị từ chối bởi chính sách bảo mật CORS.';
        event = 'origin_denied';
    } else if (err.type === 'entity.too.large') {
        status = 413;
        // err.limit là giới hạn của chính bộ phân tích đã từ chối, nên câu báo đúng theo từng đường dẫn.
        message = err.limit > DEFAULT_BODY_LIMIT
            ? 'File sao lưu quá lớn để khôi phục (tối đa 16MB).'
            : 'Dung lượng yêu cầu quá lớn. Vui lòng giảm kích thước dữ liệu (tối đa 2MB).';
        event = 'body_too_large';
    } else if (err.type === 'entity.parse.failed' || err instanceof URIError) {
        status = 400;
        message = 'Dữ liệu yêu cầu không hợp lệ.';
        event = 'invalid_request';
    } else if (err.status === 400 || err.status === 415) {
        status = err.status;
        message = 'Định dạng yêu cầu không được hỗ trợ.';
        event = 'unsupported_request';
    }
    logFailure('[server] ' + event, err);
    if (res.headersSent) {
        res.destroy();
        return;
    }
    res.set('Cache-Control', 'no-store');
    res.status(status).json({ success: false, message: translateMessage(normalizeLocale(req.get('Accept-Language')), message) });
});

if (require.main === module) {
    let server;
    let stopping = false;
    let reminderTimer;
    let mailTimer;

    // Nhắc nhở (tùy chọn): 10 phút kiểm tra một lần. Thông báo đẩy hằng ngày gửi theo giờ từng người
    // chọn; email chỉ gửi từ 08:00 giờ Việt Nam. Cả hai tự chống gửi trùng nên chạy nhiều lần hoặc
    // nhiều instance vẫn an toàn.
    function startReminders() {
        const mode = process.env.REMINDERS_ENABLED;
        if (mode !== 'true' && mode !== 'external') { console.log('[reminders] off'); return; }
        const { sendReminderEmails, sendDailyPushReminders, reminderStatus } = require('./utils/reminders');
        // Một dòng lúc khởi động để thấy ngay cấu hình còn thiếu; không in giá trị nào.
        const status = reminderStatus();
        console.log('[reminders] ' + (mode === 'true' ? 'on' : 'external') +
            ' email=' + (status.email ? 'yes' : 'no') + ' push=' + (status.push ? 'yes' : 'no'));
        if (mode !== 'true') return;
        const { getAppHour } = require('./utils/localDate');
        const EMAIL_START_HOUR = 8; // giờ Việt Nam (APP_TIMEZONE)
        const tick = () => {
            if (stopping) return;
            sendDailyPushReminders().catch(error => logFailure('[reminders] push_failed', error));
            if (getAppHour() < EMAIL_START_HOUR) return;
            sendReminderEmails().then(result => {
                if (result.sent || result.failed) console.log('[reminders] sent=' + result.sent + ' failed=' + result.failed);
            }).catch(error => logFailure('[reminders] email_failed', error));
        };
        reminderTimer = setInterval(tick, 10 * 60 * 1000);
        reminderTimer.unref();
        tick();
    }

    async function stop(exitCode) {
        if (stopping) return;
        stopping = true;
        clearInterval(reminderTimer);
        clearInterval(mailTimer);
        const deadline = setTimeout(() => {
            console.error('[server] shutdown_timeout');
            process.exit(1);
        }, 10000);
        try {
            if (server && server.listening) {
                await new Promise(resolve => {
                    server.close(resolve);
                    if (server.closeIdleConnections) server.closeIdleConnections();
                });
            }
            // Thư còn đang gửi sau khi đã trả lời người dùng vẫn cần database; `deadline` ở trên giữ cho việc chờ có hạn.
            await drainBackground();
            await mongoose.disconnect();
        } catch (error) {
            exitCode = 1;
            logFailure('[server] shutdown_failed', error);
        } finally {
            clearTimeout(deadline);
            process.exit(exitCode);
        }
    }

    process.once('SIGINT', () => { void stop(0); });
    process.once('SIGTERM', () => { void stop(0); });
    mongoose.connection.on('error', error => {
        logFailure('[server] database_error', error);
    });
    mongoose.connection.on('disconnected', () => {
        if (!stopping) console.error('[server] database_disconnected');
    });

    async function start() {
        const uri = process.env.MONGODB_URI;
        const secret = process.env.JWT_SECRET;
        if (typeof uri !== 'string' || !/^mongodb(?:\+srv)?:\/\//.test(uri) ||
            typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32 ||
            secret === 'projectcanhan_super_secret_key_2024') {
            throw new Error('Invalid startup configuration.');
        }
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
        const topology = await mongoose.connection.db.admin().command({ hello: 1 });
        if (!topology.setName && topology.msg !== 'isdbgrid') throw new Error('Transactions require a replica set.');
        for (const model of Object.values(mongoose.models)) {
            await model.createCollection();
            await model.createIndexes();
        }
        if (stopping) return;
        await new Promise((resolve, reject) => {
            server = app.listen(config.port, config.host);
            server.once('error', reject);
            server.once('listening', () => {
                server.removeListener('error', reject);
                server.on('error', error => {
                    logFailure('[server] listener_failed', error);
                    void stop(1);
                });
                resolve();
            });
        });
        console.log('[server] ready');
        startReminders();
        // Không chờ: Brevo chậm hay hỏng không được làm server lên chậm.
        mailTimer = require('./utils/mailTransport').startMailCheck();
        // Lấy sẵn tỷ giá ở nền; lỗi hay chậm cũng không ảnh hưởng việc phục vụ request.
        require('./utils/exchangeRate').getUsdRate().catch(error => logFailure('[fx] warmup_failed', error));
    }

    void start().catch(error => {
        logFailure('[server] startup_failed', error);
        void stop(1);
    });
}

module.exports = app;
