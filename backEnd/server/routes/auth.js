'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const User = require('../models/User');
const Invitation = require('../models/Invitation');
const Wallet = require('../models/Wallet');
const AuthSession = require('../models/AuthSession');
const AuthThrottle = require('../models/AuthThrottle');
const { protect } = require('../middleware/authMiddleware');
const { runWithTransaction } = require('../utils/mongoTransaction');
const { issueCsrf, createSession, setSession, sendSessionCookie, revokeSession, clearSession } = require('../utils/sessionSecurity');
const { validEmail, normalizeEmail } = require('../utils/emailAddress');
const { configuredProvider, sendAccountMail, notifyAccountChange } = require('../utils/accountEmail');
const mail = require('../utils/mailTransport');
const { runInBackground } = require('../utils/backgroundTasks');
const { normalizeLocale } = require('../utils/i18n');
const { PUBLIC_USER_FIELDS, publicPreferences, publicUser } = require('../utils/publicUser');
const { DEFAULT_SIDEBAR_PINNED_GROUPS, validPreferencesUpdate, preferenceUpdateFields } = require('../utils/cashFlowPreferences');
const PushSubscription = require('../models/PushSubscription');
const { validPushEndpoint, vapidConfig } = require('../utils/webPush');
const { applyReminderChoice, reminderStatus } = require('../utils/reminders');
const totp = require('../utils/totp');
const { passwordHashCost } = require('../utils/passwordHash');
const { runWithMoneyLock } = require('../utils/financialRequest');
const { deleteUserData } = require('../utils/userData');
const { logFailure } = require('../utils/requestLog');
const router = express.Router();

const validPassword = value => typeof value === 'string' && value.length >= 12 &&
    Buffer.byteLength(value, 'utf8') <= 72;
const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const avatarPresets = new Set(['💼', '🚀', '⚡', '🎯', '👑', '💎', '🏆', '☕', '🦁', '🦊', '🐱', '🌲', '🍀', '🛸', '🎮', '💻']);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

const VERIFY_LIFETIME = 24 * 60 * 60 * 1000;
const RESET_LIFETIME = 15 * 60 * 1000;
/** Đủ cấu hình để gửi thư có liên kết chưa. */
const mailReady = () => Boolean(configuredProvider() && process.env.CLIENT_URL);
const mailUnavailable = res => res.status(503).json({ success: false,
    message: 'Chức năng gửi email chưa sẵn sàng. Vui lòng liên hệ chủ ứng dụng.' });

function buildAccountLink(pathname, token, email) {
    const configured = process.env.CLIENT_URL;
    if (typeof configured !== 'string' || !/^https?:\/\//.test(configured)) throw new Error('Invalid link configuration.');
    const base = new URL(configured);
    const local = ['development', 'test'].includes(process.env.NODE_ENV) &&
        ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if (base.username || base.password || base.search || base.hash ||
        (base.protocol !== 'https:' && !(base.protocol === 'http:' && local))) throw new Error('Invalid link configuration.');
    base.pathname = base.pathname.replace(/\/+$/, '') + '/';
    const link = new URL(pathname, base);
    link.searchParams.set('token', token);
    link.searchParams.set('email', email);
    return link.toString();
}
/** Thư chứa liên kết xác minh hoặc đặt lại mật khẩu, bằng ngôn ngữ của trang người dùng vừa bấm. */
const sendLink = (user, link, verification, locale) =>
    sendAccountMail(verification ? 'verifyEmail' : 'resetPassword', { to: user.email, link, locale, anonymous: true });
/**
 * Đổi email đăng nhập: gửi link tới địa chỉ MỚI và trả về phần cần lưu. Người gọi chỉ lưu khi thư đã đi, nên
 * gửi hỏng thì tài khoản giữ nguyên. `change=1` để trang xác minh hỏi lại trước khi đổi thay vì tự chạy.
 */
async function sendPendingEmailLink(user, address) {
    const accountId = user.id || user._id;
    const allowed = await AuthThrottle.take('emailChange', accountId);
    if (!allowed || !await AuthThrottle.take('changeMail', address)) {
        if (allowed) await AuthThrottle.giveBack('emailChange', accountId);
        const error = new Error('Too many emails.'); error.code = 'MAIL_LIMIT'; throw error;
    }
    const token = crypto.randomBytes(32).toString('hex');
    try {
        const link = new URL(buildAccountLink('verify-email', token, address));
        link.searchParams.set('change', '1');
        await sendAccountMail('confirmEmail', { to: address, mention: user.email, link: link.toString(),
            locale: user.preferences?.notifications?.locale });
    } catch (error) {
        await AuthThrottle.giveBack('emailChange', accountId);
        await AuthThrottle.giveBack('changeMail', address);
        throw error;
    }
    return { pendingEmail: address, pendingEmailToken: hash(token), pendingEmailExpiry: new Date(Date.now() + VERIFY_LIFETIME) };
}
const PENDING_EMAIL_CLEARED = { pendingEmail: '', pendingEmailToken: '', pendingEmailExpiry: '' };
const EMAIL_TAKEN = 'Email này đã được dùng cho một tài khoản khác.';
const emailTaken = res => res.status(409).json({ success: false, code: 'EMAIL_TAKEN', message: EMAIL_TAKEN });
function pendingEmailNotSent(res, error) {
    if (error?.code === 'MAIL_LIMIT') return res.status(429).json({ success: false, code: 'TOO_MANY_ATTEMPTS',
        message: 'Vừa gửi thư tới địa chỉ này. Hãy đợi một phút rồi thử lại; mỗi ngày gửi được tối đa 5 thư.' });
    logFailure('[auth] email_delivery_failed', error);
    return res.status(503).json({ success: false,
        message: 'Chưa gửi được thư tới email mới nên email đăng nhập chưa thay đổi. Vui lòng thử lại sau.' });
}

function failure(res, event, error) {
    logFailure('[auth] ' + event, error);
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'Thông tin tài khoản đã được sử dụng.' });
    return res.status(500).json({ success: false, message: 'Không thể hoàn thành yêu cầu. Vui lòng thử lại.' });
}

// publicUser() báo tài khoản đã liên kết Google/Facebook nào và email nào đang chờ, nên mọi lần nạp user để trả về
// phải kèm các trường này.
const OAUTH_FIELDS = '+pendingEmail +oauth.googleId +oauth.facebookId';
const TWO_FACTOR_FIELDS = '+twoFactor.secret +twoFactor.pendingSecret +twoFactor.lastStep +twoFactor.recoveryCodes';
/**
 * Accepts a current authenticator code or an unused recovery code, and marks it used with a
 * conditional write so the same code can never be accepted twice, even by concurrent requests.
 */
async function consumeSecondFactor(user, supplied) {
    if (typeof supplied !== 'string' || supplied.length > 40 || !user.twoFactor?.secret) return false;
    const code = supplied.replace(/\s/g, '');
    if (/^\d{6}$/.test(code)) {
        const lastStep = user.twoFactor.lastStep || 0;
        const step = totp.verifyCode(totp.decryptSecret(user.twoFactor.secret), code, { lastStep });
        if (!step) return false;
        const updated = await User.updateOne({ _id: user._id, 'twoFactor.enabled': true,
            $or: [{ 'twoFactor.lastStep': { $lt: step } }, { 'twoFactor.lastStep': { $exists: false } }] },
        { $set: { 'twoFactor.lastStep': step } });
        return updated.modifiedCount === 1;
    }
    if (totp.normalizeRecoveryCode(code).length !== 10) return false;
    const hashed = totp.hashRecoveryCode(code);
    const updated = await User.updateOne({ _id: user._id, 'twoFactor.enabled': true, 'twoFactor.recoveryCodes': hashed },
        { $pull: { 'twoFactor.recoveryCodes': hashed } });
    return updated.modifiedCount === 1;
}
/** consumeSecondFactor kèm giới hạn lần thử theo tài khoản. @returns {Promise<'ok' | 'invalid' | 'limited'>} */
async function checkSecondFactor(user, supplied) {
    if (!await AuthThrottle.take('totp', user._id)) return 'limited';
    if (!await consumeSecondFactor(user, supplied)) return 'invalid';
    await AuthThrottle.clear('totp', user._id);
    return 'ok';
}
const tooManyLogins = res => res.status(429).json({ success: false, code: 'TOO_MANY_ATTEMPTS',
    message: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút hoặc đặt lại mật khẩu.' });
const tooManyCodes = res => res.status(429).json({ success: false, code: 'TOO_MANY_ATTEMPTS',
    message: 'Nhập sai mã xác thực quá nhiều lần. Vui lòng thử lại sau 15 phút.' });
async function passwordMatches(userId, supplied) {
    if (typeof supplied !== 'string' || !supplied || Buffer.byteLength(supplied, 'utf8') > 72) return null;
    const user = await User.findById(userId).select('+password ' + TWO_FACTOR_FIELDS);
    return user && user.password && await bcrypt.compare(supplied, user.password) ? user : null;
}
// Hash của một chuỗi ngẫu nhiên không ai biết, cùng cost với mật khẩu thật.
const DECOY_PASSWORD = crypto.randomBytes(32).toString('hex');
const DECOY_HASH = bcrypt.hash(DECOY_PASSWORD, passwordHashCost());
/**
 * So mật khẩu lúc đăng nhập. Email không tồn tại hoặc tài khoản không có mật khẩu vẫn chạy đủ một phép so, để
 * thời gian trả lời không cho biết email nào có tài khoản.
 */
async function loginPasswordMatches(user, supplied) {
    const matches = await bcrypt.compare(supplied, user?.password || await DECOY_HASH);
    return Boolean(user?.password) && matches;
}
const WRONG_PASSWORD = 'Mật khẩu hiện tại không đúng.';
// Tài khoản tạo bằng Google/Facebook chưa có mật khẩu: các thao tác cần "mật khẩu hiện tại" phải
// báo rõ lý do thay vì báo sai mật khẩu. Người dùng tạo mật khẩu qua email đặt lại mật khẩu.
const PASSWORD_NOT_SET = 'Tài khoản này chưa có mật khẩu. Hãy tạo mật khẩu qua email trước.';
const passwordNotSet = res => res.status(400).json({ success: false, code: 'PASSWORD_NOT_SET', message: PASSWORD_NOT_SET });

router.use('/oauth', require('./oauth')({ checkSecondFactor, tooManyLogins, tooManyCodes, TWO_FACTOR_FIELDS }));
router.get('/csrf', (req, res) => res.json({ success: true, csrfToken: issueCsrf(req, res) }));
router.get('/registration', (req, res) => res.json({
    success: true, inviteOnly: req.app.locals.registrationMode === 'invite'
}));
const sessionExpired = res => res.status(401).json({ success: false, code: 'SESSION_EXPIRED',
    message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
router.get(['/session', '/profile'], protect, async (req, res) => {
    try {
        // protect không nạp ảnh đại diện và email chờ, nên hai đường dẫn này đọc hồ sơ đầy đủ.
        const user = await User.findById(req.user.id).select(PUBLIC_USER_FIELDS).lean();
        if (!user) return sessionExpired(res);
        // Lần gia hạn trước có thể đã không về tới trình duyệt: mỗi lần mở app, cookie lấy lại đúng hạn trong database.
        sendSessionCookie(req, res, req.authSession.expiresAt);
        return res.json({ success: true, user: publicUser(user), csrfToken: issueCsrf(req, res) });
    } catch (error) { return failure(res, 'session_read_failed', error); }
});
router.post('/logout', async (req, res) => {
    try {
        await revokeSession(req);
        clearSession(res);
        return res.json({ success: true });
    } catch (error) { return failure(res, 'logout_failed', error); }
});

router.post('/register', async (req, res) => {
    try {
        const { name, email, password, inviteToken, locale } = req.body || {};
        // Language picked on the landing/sign-up page; reminder emails start in it.
        const notificationLocale = ['vi', 'en', 'zh-CN'].includes(locale) ? locale : 'vi';
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 ||
            !validEmail(email) || !validPassword(password)) {
            return res.status(400).json({ success: false,
                message: 'Tên/email không hợp lệ. Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte.' });
        }
        const inviteOnly = req.app.locals.registrationMode === 'invite';
        if (inviteOnly && (typeof inviteToken !== 'string' || !/^[a-f0-9]{64}$/.test(inviteToken))) {
            return res.status(403).json({ success: false, message: 'Cần liên kết mời hợp lệ để tạo tài khoản.' });
        }
        const passwordHash = await bcrypt.hash(password, passwordHashCost());
        const result = await runWithTransaction(async session => {
            if (inviteOnly) {
                const invitation = await Invitation.findOneAndUpdate({
                    tokenHash: hash(inviteToken), email: normalizeEmail(email),
                    expiresAt: { $gt: new Date() }, usedAt: null
                }, { $set: { usedAt: new Date() } }, { session, returnDocument: 'after' });
                if (!invitation) {
                    const error = new Error('Invalid invitation.');
                    error.code = 'INVITE_INVALID';
                    throw error;
                }
            }
            const [user] = await User.create([{
                name: name.trim(), email: normalizeEmail(email), password: passwordHash, emailVerified: false,
                preferences: {
                    sidebarPinnedGroups: [...DEFAULT_SIDEBAR_PINNED_GROUPS],
                    notifications: { locale: notificationLocale },
                    welcomePending: true
                }
            }], { session });
            await Wallet.create([{ userId: user._id, name: 'Tiền mặt', type: 'cash',
                icon: '💵', initialBalance: 0, isDefault: true }], { session });
            await revokeSession(req, session);
            return { user, issued: await createSession(user, session, req) };
        });
        return res.status(201).json({ success: true, message: 'Đăng ký thành công!',
            user: publicUser(result.user), csrfToken: setSession(req, res, result.issued) });
    } catch (error) {
        if (error?.code === 'INVITE_INVALID') {
            return res.status(403).json({ success: false, message: 'Liên kết mời không hợp lệ hoặc đã hết hạn.' });
        }
        return failure(res, 'register_failed', error);
    }
});

router.post('/login', async (req, res) => {
    try {
        const { email, password, totpCode } = req.body || {};
        if (!validEmail(email) || typeof password !== 'string' || password.length === 0 ||
            Buffer.byteLength(password, 'utf8') > 72) {
            return res.status(400).json({ success: false, message: 'Email hoặc mật khẩu không hợp lệ.' });
        }
        // Giữ lượt trước khi tìm tài khoản: email không tồn tại cũng bị đếm, nên câu trả lời không lộ điều gì.
        if (!await AuthThrottle.take('login', normalizeEmail(email))) return tooManyLogins(res);
        const user = await User.findOne({ email: normalizeEmail(email) }).select('+password +authVersion ' + OAUTH_FIELDS + ' ' + TWO_FACTOR_FIELDS);
        // Tài khoản chỉ có Google/Facebook không có mật khẩu: trả cùng một lỗi, không lộ cách đăng nhập của email đó.
        if (!await loginPasswordMatches(user, password)) {
            return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng.' });
        }
        await AuthThrottle.clear('login', user.email);
        // Lớp thứ hai chỉ được hỏi sau khi mật khẩu đúng, nên không lộ tài khoản nào đang bật 2FA.
        if (user.twoFactor?.enabled) {
            if (totpCode === undefined || totpCode === null || totpCode === '') {
                return res.status(401).json({ success: false, code: 'TOTP_REQUIRED',
                    message: 'Nhập mã 6 số từ ứng dụng xác thực để tiếp tục.' });
            }
            const second = await checkSecondFactor(user, totpCode);
            if (second === 'limited') return tooManyCodes(res);
            if (second !== 'ok') {
                return res.status(401).json({ success: false, code: 'TOTP_INVALID',
                    message: 'Mã xác thực không đúng hoặc đã hết hạn.' });
            }
        }
        const issued = await runWithTransaction(async session => {
            await revokeSession(req, session);
            return createSession(user, session, req);
        });
        return res.json({ success: true, message: 'Đăng nhập thành công!',
            user: publicUser(user), csrfToken: setSession(req, res, issued) });
    } catch (error) { return failure(res, 'login_failed', error); }
});

router.post('/verify-email', async (req, res) => {
    try {
        const { email, token } = req.body || {};
        if (!validEmail(email) || !validToken(token)) {
            return res.status(400).json({ success: false, message: 'Liên kết xác minh không hợp lệ.' });
        }
        const user = await User.findOneAndUpdate({
            email: normalizeEmail(email), emailVerificationToken: hash(token),
            emailVerificationExpiry: { $gt: new Date() }
        }, { $set: { emailVerified: true },
            $unset: { emailVerificationToken: '', emailVerificationExpiry: '' } });
        if (user) return res.json({ success: true, message: 'Email đã được xác minh.' });
        return await confirmPendingEmail(res, normalizeEmail(email), hash(token));
    } catch (error) { return failure(res, 'verify_email_failed', error); }
});
/** Link gửi tới email chờ đã được mở: chỉ lúc này email đăng nhập mới đổi. Một lệnh ghi nên token dùng được một lần. */
async function confirmPendingEmail(res, email, tokenHash) {
    try {
        const user = await User.findOneAndUpdate({
            pendingEmail: email, pendingEmailToken: tokenHash, pendingEmailExpiry: { $gt: new Date() }
        }, { $set: { email, emailVerified: true },
            $unset: { ...PENDING_EMAIL_CLEARED, emailVerificationToken: '', emailVerificationExpiry: '',
                resetPasswordToken: '', resetPasswordExpiry: '' } });
        if (!user) return res.status(400).json({ success: false, message: 'Liên kết không hợp lệ hoặc đã hết hạn.' });
        // `user` là bản trước khi đổi, nên thư tới đúng địa chỉ cũ.
        notifyAccountChange('emailChanged', user, { mention: email });
        return res.json({ success: true, message: 'Đã đổi email đăng nhập. Từ giờ hãy đăng nhập bằng email mới.' });
    } catch (error) {
        if (error?.code !== 11000) throw error;
        // Trong lúc chờ, địa chỉ này đã có tài khoản khác: yêu cầu đổi không còn thực hiện được nữa.
        await User.updateOne({ pendingEmail: email, pendingEmailToken: tokenHash }, { $unset: PENDING_EMAIL_CLEARED });
        return emailTaken(res);
    }
}

/**
 * Quên mật khẩu và gửi lại thư xác minh. Trả lời TRƯỚC khi xem email: mọi email nhận cùng một câu sau cùng một
 * khoảng chờ, nên cả nội dung lẫn thời gian đều không cho biết email nào có tài khoản.
 */
async function requestEmail(req, res, verification) {
    if (!mailReady()) return mailUnavailable(res);
    if (!await mail.mailAvailable()) return res.status(503).json({ success: false, code: 'MAIL_DOWN',
        message: 'Hệ thống gửi email đang gặp sự cố nên chưa gửi được liên kết. Vui lòng thử lại sau.' });
    const { email, token } = req.body || {};
    const locale = normalizeLocale(req.get('Accept-Language'));
    res.json({ success: true, message: 'Nếu email phù hợp, hệ thống sẽ xử lý yêu cầu gửi liên kết.' });
    runInBackground('[auth] email_request_failed', () => processEmailRequest({ email, token, locale, verification }));
}
/** Phần chạy sau câu trả lời của requestEmail. `token`: link đổi email đã hết hạn mà trang xác minh gửi kèm. */
async function processEmailRequest({ email, token, locale, verification }) {
    if (!validEmail(email)) return;
    const tokenField = verification ? 'emailVerificationToken' : 'resetPasswordToken';
    const expiryField = verification ? 'emailVerificationExpiry' : 'resetPasswordExpiry';
    const user = await User.findOne({ email: normalizeEmail(email) })
        .select('+authVersion +' + tokenField + ' +' + expiryField).lean();
    if (!user && verification && validToken(token)) await renewPendingEmail(normalizeEmail(email), hash(token));
    if (!user || (verification && user.emailVerified)) return;
    const mailKind = verification ? 'verifyMail' : 'resetMail';
    if (!await AuthThrottle.take(mailKind, user.email)) return;
    let sent = false;
    try { sent = await replaceLink(user, { tokenField, expiryField, verification, locale }); } finally {
        if (!sent) await AuthThrottle.giveBack(mailKind, user.email);
    }
}
/** Lưu liên kết mới rồi gửi thư. Trả về false khi thư không đi; lúc đó liên kết cũ còn hạn dùng lại được. */
async function replaceLink(user, { tokenField, expiryField, verification, locale }) {
    const token = crypto.randomBytes(32).toString('hex');
    const link = buildAccountLink(verification ? 'verify-email' : 'reset-password', token, user.email);
    // Do not install a token for a stale email/credential snapshot. A profile
    // change or reset may have committed after the lookup above.
    // Matching null also supports legacy accounts without authVersion, or without a link.
    const updated = await User.updateOne({
        _id: user._id, email: user.email, authVersion: user.authVersion ?? null, [tokenField]: user[tokenField] ?? null,
        ...(verification ? { emailVerified: { $ne: true } } : {})
    }, { $set: {
        [tokenField]: hash(token), [expiryField]: new Date(Date.now() + (verification ? VERIFY_LIFETIME : RESET_LIFETIME))
    } });
    if (!updated.matchedCount) return false;
    try { await sendLink(user, link, verification, locale); } catch (error) {
        logFailure('[auth] email_delivery_failed', error);
        // Chỉ khi liên kết đang lưu vẫn là cái vừa tạo: đổi mật khẩu, đổi email hay dùng liên kết đều xóa nó, và
        // liên kết cũ đã bị hủy như vậy thì không được sống lại.
        await User.updateOne({ _id: user._id, [tokenField]: hash(token) }, user[tokenField] && user[expiryField] > new Date()
            ? { $set: { [tokenField]: user[tokenField], [expiryField]: user[expiryField] } }
            : { $unset: { [tokenField]: '', [expiryField]: '' } });
        return false;
    }
    return true;
}
/**
 * Trang xác minh mở từ một link đổi email đã hết hạn: gửi link mới. Token cũ chỉ ra đúng yêu cầu nào, vì nhiều
 * tài khoản có thể cùng chờ một địa chỉ.
 */
async function renewPendingEmail(email, tokenHash) {
    const user = await User.findOne({ pendingEmail: email, pendingEmailToken: tokenHash }).lean();
    if (!user) return;
    const pending = await sendPendingEmailLink(user, email);
    await User.updateOne({ _id: user._id, pendingEmail: email, pendingEmailToken: tokenHash }, { $set: pending });
}
router.post('/resend-verification', (req, res) => requestEmail(req, res, true));
router.post('/forgot-password', (req, res) => requestEmail(req, res, false));

router.post('/reset-password', async (req, res) => {
    try {
        const { token, email, newPassword } = req.body || {};
        if (!validToken(token) || !validEmail(email) || !validPassword(newPassword)) {
            return res.status(400).json({ success: false, message: 'Thông tin không hợp lệ. Mật khẩu cần 12 ký tự, tối đa 72 byte.' });
        }
        const password = await bcrypt.hash(newPassword, passwordHashCost());
        // One transaction: concurrent requests cannot both use the same token, and a failure half-way
        // leaves the old password, the links and the token untouched.
        const result = await runWithTransaction(async session => {
            const before = await User.findOneAndUpdate({
                email: normalizeEmail(email), resetPasswordToken: hash(token),
                resetPasswordExpiry: { $gt: new Date() }
            }, {
                // Mở được link trong thư nghĩa là làm chủ hộp thư này.
                $set: { password, passwordChangedAt: new Date(), emailVerified: true }, $inc: { authVersion: 1 },
                $unset: { resetPasswordToken: '', resetPasswordExpiry: '', emailVerificationToken: '',
                    emailVerificationExpiry: '', ...PENDING_EMAIL_CLEARED }
            }, { session, returnDocument: 'before' }).select(OAUTH_FIELDS).lean();
            if (!before) return null;
            if (before.emailVerified === true) return { user: before, cleared: false };
            // Email chưa từng được xác minh: người tạo tài khoản có thể không phải chủ hộp thư. Gỡ mọi đường
            // vào và thiết bị họ đã cài sẵn, nếu không họ vẫn đăng nhập được sau khi chủ thật đặt mật khẩu.
            await User.updateOne({ _id: before._id }, { $set: { 'twoFactor.enabled': false, 'twoFactor.lastStep': 0 },
                $unset: { 'oauth.googleId': '', 'oauth.facebookId': '', 'twoFactor.secret': '',
                    'twoFactor.pendingSecret': '', 'twoFactor.recoveryCodes': '' } }, { session });
            await PushSubscription.deleteMany({ userId: before._id }, { session });
            return { user: before, cleared: Boolean(before.oauth?.googleId || before.oauth?.facebookId || before.twoFactor?.enabled) };
        });
        // `code` cho trang đặt lại mật khẩu biết lỗi nằm ở liên kết, để mời gửi liên kết mới.
        if (!result) return res.status(400).json({ success: false, code: 'LINK_INVALID', message: 'Liên kết không hợp lệ hoặc đã hết hạn.' });
        // Chủ hộp thư không phải chờ hết 15 phút do người khác dò mật khẩu gây ra.
        await AuthThrottle.clear('login', normalizeEmail(email));
        notifyAccountChange('passwordChanged', result.user, { unlinked: result.cleared });
        return res.json({ success: true, message: result.cleared
            ? 'Đã đặt lại mật khẩu. Email này trước đó chưa được xác minh nên liên kết Google/Facebook và xác thực hai lớp đã được gỡ. Vui lòng đăng nhập lại.'
            : 'Đã đặt lại mật khẩu. Vui lòng đăng nhập lại.' });
    } catch (error) { return failure(res, 'reset_password_failed', error); }
});

router.put('/preferences', protect, async (req, res) => {
    const body = req.body;
    if (!validPreferencesUpdate(body)) {
        return res.status(400).json({ success: false, message: 'Tùy chọn tài khoản không hợp lệ.' });
    }
    try {
        const user = await User.findOneAndUpdate(
            { _id: req.user.id },
            { $set: preferenceUpdateFields(body, req.user.preferences) },
            { returnDocument: 'after', runValidators: true, projection: { preferences: 1 } }
        ).lean();
        if (!user) return sessionExpired(res);
        return res.json({ success: true, preferences: publicPreferences(user.preferences) });
    } catch (error) { return failure(res, 'preferences_update_failed', error); }
});

// Trang "tạm dừng / tắt email nhắc" mở từ link trong email: không cần đăng nhập, chỉ cần mã có chữ ký.
router.post('/email-reminders', async (req, res) => {
    try {
        const { token, action } = req.body || {};
        if (!await applyReminderChoice(token, action)) {
            return res.status(400).json({ success: false, message: 'Liên kết quản lý email không hợp lệ.' });
        }
        return res.json({ success: true, message: 'Đã cập nhật lựa chọn email nhắc.' });
    } catch (error) { return failure(res, 'email_reminders_failed', error); }
});

// Thông báo đẩy: khóa công khai để trình duyệt đăng ký, và danh sách thiết bị của tài khoản.
// Chỉ đưa khóa khi máy chủ thật sự gửi: đăng ký thiết bị mà không gửi là lời hứa suông.
router.get('/push-config', protect, (req, res) => {
    const status = reminderStatus();
    res.json({ success: true, publicKey: status.push ? vapidConfig().publicKey : null, emailReminders: status.email });
});
router.post('/push-subscriptions', protect, async (req, res) => {
    try {
        const endpoint = req.body?.endpoint;
        if (!reminderStatus().push) return res.status(503).json({ success: false, message: 'Thông báo đẩy chưa được cấu hình.' });
        if (!validPushEndpoint(endpoint)) return res.status(400).json({ success: false, message: 'Thiết bị đăng ký thông báo không hợp lệ.' });
        const mine = await PushSubscription.find({ userId: req.user.id }).sort({ createdAt: 1 }).select('endpoint').lean();
        if (!mine.some(item => item.endpoint === endpoint)) {
            // Giữ tối đa 10 thiết bị; thiết bị cũ nhất nhường chỗ.
            if (mine.length >= 10) await PushSubscription.deleteOne({ _id: mine[0]._id });
            // Một endpoint thuộc về tài khoản đăng nhập gần nhất trên trình duyệt đó.
            await PushSubscription.findOneAndUpdate({ endpoint }, { $set: { userId: req.user.id } }, { upsert: true });
        }
        return res.json({ success: true });
    } catch (error) { return failure(res, 'push_subscribe_failed', error); }
});
router.post('/push-subscriptions/remove', protect, async (req, res) => {
    try {
        if (typeof req.body?.endpoint === 'string') {
            await PushSubscription.deleteOne({ userId: req.user.id, endpoint: req.body.endpoint });
        }
        return res.json({ success: true });
    } catch (error) { return failure(res, 'push_unsubscribe_failed', error); }
});

// =============================================
// Thiết bị đang đăng nhập
// =============================================
router.get('/sessions', protect, async (req, res) => {
    try {
        const sessions = await AuthSession.find({ userId: req.user.id, expiresAt: { $gt: new Date() } })
            .select('userAgent createdAt lastSeenAt expiresAt authVersion').sort({ lastSeenAt: -1 }).lean();
        // Phiên có authVersion cũ đã vô hiệu (đổi mật khẩu) nhưng chưa bị TTL dọn: không liệt kê.
        const live = sessions.filter(session => session.authVersion === req.authSession.authVersion);
        return res.json({ success: true, data: live.map(session => ({
            id: session._id.toString(), current: session._id.toString() === req.authSession._id.toString(),
            userAgent: session.userAgent || '', createdAt: session.createdAt,
            lastSeenAt: session.lastSeenAt || session.createdAt, expiresAt: session.expiresAt
        })) });
    } catch (error) { return failure(res, 'sessions_list_failed', error); }
});
router.post('/sessions/revoke', protect, async (req, res) => {
    try {
        const id = req.body?.id;
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id)) {
            return res.status(400).json({ success: false, message: 'Phiên đăng nhập không hợp lệ.' });
        }
        if (id === req.authSession._id.toString()) {
            return res.status(400).json({ success: false, message: 'Để thoát thiết bị này, hãy dùng nút Đăng xuất.' });
        }
        const result = await AuthSession.deleteOne({ _id: id, userId: req.user.id });
        if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Phiên đăng nhập không còn tồn tại.' });
        return res.json({ success: true, message: 'Đã đăng xuất thiết bị đó.' });
    } catch (error) { return failure(res, 'session_revoke_failed', error); }
});
router.post('/sessions/revoke-others', protect, async (req, res) => {
    try {
        const result = await AuthSession.deleteMany({ userId: req.user.id, _id: { $ne: req.authSession._id } });
        return res.json({ success: true, message: 'Đã đăng xuất các thiết bị khác.', revoked: result.deletedCount });
    } catch (error) { return failure(res, 'session_revoke_others_failed', error); }
});

// =============================================
// Xác thực hai lớp (TOTP)
// =============================================
router.post('/2fa/setup', protect, async (req, res) => {
    try {
        if (!req.user.hasPassword) return passwordNotSet(res);
        const user = await passwordMatches(req.user.id, req.body?.currentPassword);
        if (!user) return res.status(400).json({ success: false, message: WRONG_PASSWORD });
        if (user.twoFactor?.enabled) {
            return res.status(409).json({ success: false, message: 'Xác thực hai lớp đang bật. Hãy tắt trước khi thiết lập lại.' });
        }
        const secret = totp.generateSecret();
        await User.updateOne({ _id: user._id }, { $set: { 'twoFactor.pendingSecret': totp.encryptSecret(secret) } });
        return res.json({ success: true, secret, otpauthUri: totp.otpauthUri(secret, user.email) });
    } catch (error) { return failure(res, 'two_factor_setup_failed', error); }
});
router.post('/2fa/enable', protect, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select(TWO_FACTOR_FIELDS);
        const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\s/g, '') : '';
        if (!user?.twoFactor?.pendingSecret || user.twoFactor.enabled) {
            return res.status(400).json({ success: false, message: 'Hãy bắt đầu thiết lập xác thực hai lớp trước.' });
        }
        const step = totp.verifyCode(totp.decryptSecret(user.twoFactor.pendingSecret), code);
        if (!step) return res.status(400).json({ success: false, message: 'Mã xác thực không đúng hoặc đã hết hạn.' });
        const recoveryCodes = totp.generateRecoveryCodes();
        const updated = await User.updateOne(
            { _id: user._id, 'twoFactor.pendingSecret': user.twoFactor.pendingSecret, 'twoFactor.enabled': { $ne: true } },
            { $set: { 'twoFactor.enabled': true, 'twoFactor.secret': user.twoFactor.pendingSecret,
                'twoFactor.lastStep': step, 'twoFactor.recoveryCodes': recoveryCodes.map(totp.hashRecoveryCode) },
            $unset: { 'twoFactor.pendingSecret': '' } });
        if (!updated.modifiedCount) return res.status(409).json({ success: false, message: 'Phiên đăng nhập đã thay đổi.' });
        // Thiết bị khác phải đăng nhập lại bằng lớp thứ hai; thiết bị đang thao tác được giữ.
        await AuthSession.deleteMany({ userId: user._id, _id: { $ne: req.authSession._id } });
        return res.json({ success: true, message: 'Đã bật xác thực hai lớp.', recoveryCodes });
    } catch (error) { return failure(res, 'two_factor_enable_failed', error); }
});
router.post('/2fa/disable', protect, async (req, res) => {
    try {
        if (!req.user.hasPassword) return passwordNotSet(res);
        const user = await passwordMatches(req.user.id, req.body?.currentPassword);
        if (!user) return res.status(400).json({ success: false, message: WRONG_PASSWORD });
        if (!user.twoFactor?.enabled) {
            await User.updateOne({ _id: user._id }, { $unset: { 'twoFactor.pendingSecret': '' } });
            return res.json({ success: true, message: 'Đã tắt xác thực hai lớp.' });
        }
        const second = await checkSecondFactor(user, req.body?.code);
        if (second === 'limited') return tooManyCodes(res);
        if (second !== 'ok') {
            return res.status(400).json({ success: false, message: 'Mã xác thực không đúng hoặc đã hết hạn.' });
        }
        await User.updateOne({ _id: user._id }, { $set: { 'twoFactor.enabled': false, 'twoFactor.lastStep': 0 },
            $unset: { 'twoFactor.secret': '', 'twoFactor.pendingSecret': '', 'twoFactor.recoveryCodes': '' } });
        notifyAccountChange('twoFactorDisabled', user);
        return res.json({ success: true, message: 'Đã tắt xác thực hai lớp.' });
    } catch (error) { return failure(res, 'two_factor_disable_failed', error); }
});

// Email mới đang chờ xác minh: gửi lại link hoặc bỏ yêu cầu. Mật khẩu đã được hỏi lúc đặt yêu cầu.
router.post('/email-change/resend', protect, async (req, res) => {
    if (!mailReady()) return mailUnavailable(res);
    try {
        const user = await User.findById(req.user.id).select('email preferences +pendingEmail').lean();
        const address = user?.pendingEmail;
        if (!address) return res.status(400).json({ success: false, message: 'Không có email nào đang chờ xác minh.' });
        let pending;
        try { pending = await sendPendingEmailLink(user, address); } catch (error) { return pendingEmailNotSent(res, error); }
        await User.updateOne({ _id: user._id, pendingEmail: address }, { $set: pending });
        return res.json({ success: true, message: 'Đã gửi lại liên kết xác minh.' });
    } catch (error) { return failure(res, 'email_change_resend_failed', error); }
});
router.post('/email-change/cancel', protect, async (req, res) => {
    try {
        await User.updateOne({ _id: req.user.id }, { $unset: PENDING_EMAIL_CLEARED });
        return res.json({ success: true, message: 'Đã hủy yêu cầu đổi email.' });
    } catch (error) { return failure(res, 'email_change_cancel_failed', error); }
});

router.put('/profile', protect, async (req, res) => {
    try {
        const { name, email, avatar, currentPassword, newPassword } = req.body || {};
        if ((name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 100)) ||
            (email !== undefined && !validEmail(email)) ||
            (newPassword !== undefined && newPassword !== '' && !validPassword(newPassword)) ||
            (avatar !== undefined && (typeof avatar !== 'string' ||
                (avatar && !avatarPresets.has(avatar) && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(avatar))))) {
            return res.status(400).json({ success: false, message: 'Thông tin tài khoản không hợp lệ.' });
        }
        if (avatar && Buffer.byteLength(avatar, 'utf8') > 1.5 * 1024 * 1024) {
            return res.status(400).json({ success: false, message: 'Kích thước ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 1MB.' });
        }
        // Kiểm mật khẩu ngoài transaction (bcrypt chậm). Bên trong, authVersion phải còn đúng như lúc xác thực
        // phiên, nên mật khẩu vừa kiểm vẫn là mật khẩu hiện hành.
        const requestedEmail = email === undefined ? req.user.email : normalizeEmail(email);
        const changedEmail = requestedEmail !== req.user.email;
        const sensitive = Boolean(newPassword) || changedEmail;
        if (sensitive) {
            if (!req.user.hasPassword) return passwordNotSet(res);
            if (!await passwordMatches(req.user.id, currentPassword)) return res.status(400).json({ success: false,
                message: 'Cần mật khẩu hiện tại chính xác để đổi email/mật khẩu.' });
        }
        const passwordHash = newPassword ? await bcrypt.hash(newPassword, passwordHashCost()) : null;
        let pending = null;
        if (changedEmail) {
            if (!mailReady()) return mailUnavailable(res);
            if (await User.exists({ email: requestedEmail })) return emailTaken(res);
            try { pending = await sendPendingEmailLink(req.user, requestedEmail); } catch (error) { return pendingEmailNotSent(res, error); }
        }
        const result = await runWithTransaction(async session => {
            const user = await User.findById(req.user.id).select('+password +authVersion ' + OAUTH_FIELDS).session(session);
            const currentSession = await AuthSession.findById(req.authSession._id).session(session);
            if (!currentSession || currentSession.expiresAt <= new Date() || !user ||
                currentSession.authVersion !== (user.authVersion || 0) ||
                (user.authVersion || 0) !== req.authSession.authVersion) {
                const error = new Error('Session changed.'); error.status = 401; throw error;
            }
            if (sensitive) {
                user.authVersion = (user.authVersion || 0) + 1;
                user.passwordChangedAt = new Date();
                user.resetPasswordToken = undefined;
                user.resetPasswordExpiry = undefined;
                // Đổi mật khẩu là việc người dùng làm khi nghi bị xâm nhập, nên email chờ có sẵn cũng bị hủy;
                // yêu cầu đổi email mới (nếu có) thay chỗ nó. `email` chỉ đổi khi link được mở.
                Object.assign(user, { pendingEmail: undefined, pendingEmailToken: undefined, pendingEmailExpiry: undefined, ...pending });
            }
            if (newPassword) user.password = passwordHash;
            if (name !== undefined) user.name = name.trim();
            if (avatar !== undefined) user.avatar = avatar;
            await user.save({ session });
            if (sensitive) {
                // Rotate the credential itself: upgrading the old session's
                // authVersion would also preserve every stolen copy of it.
                await AuthSession.deleteOne({ _id: currentSession._id }, { session });
                return { user, issued: await createSession(user, session, req) };
            }
            return { user };
        });
        if (newPassword) notifyAccountChange('passwordChanged', result.user);
        return res.json({ success: true, message: 'Cập nhật tài khoản thành công!',
            user: publicUser(result.user),
            csrfToken: result.issued ? setSession(req, res, result.issued) : issueCsrf(req, res) });
    } catch (error) {
        if (error.status === 401) return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã thay đổi.' });
        return failure(res, 'profile_update_failed', error);
    }
});
// =============================================
// Xóa tài khoản: xóa ngay, không có thời gian chờ
// =============================================
router.delete('/account', protect, async (req, res) => {
    try {
        const { currentPassword, code, confirm } = req.body || {};
        if (!req.user.hasPassword) return passwordNotSet(res);
        if (confirm !== 'DELETE') return res.status(400).json({ success: false, message: 'Cần nhập chữ DELETE để xác nhận xóa tài khoản.' });
        const user = await passwordMatches(req.user.id, currentPassword);
        if (!user) return res.status(400).json({ success: false, message: WRONG_PASSWORD });
        if (user.twoFactor?.enabled) {
            if (!code) return res.status(400).json({ success: false, code: 'TOTP_REQUIRED',
                message: 'Nhập mã 6 số từ ứng dụng xác thực để tiếp tục.' });
            const second = await checkSecondFactor(user, code);
            if (second === 'limited') return tooManyCodes(res);
            if (second !== 'ok') return res.status(400).json({ success: false, code: 'TOTP_INVALID',
                message: 'Mã xác thực không đúng hoặc đã hết hạn.' });
        }
        // Cầm khóa tiền của tài khoản để không lệnh ghi nào chen vào giữa lúc xóa.
        const { authVersion } = req.authSession;
        await runWithMoneyLock(req.user.id, async () => {
            await deleteUserData(req.user.id);
            // Mật khẩu vừa đổi ở nơi khác thì lần xác nhận trên không còn giá trị: hủy cả transaction.
            const removed = await User.deleteOne({ _id: req.user.id, authVersion: authVersion || { $in: [0, null] } });
            if (!removed.deletedCount) { const error = new Error('Session changed.'); error.status = 401; throw error; }
        });
        clearSession(res);
        return res.json({ success: true, message: 'Đã xóa tài khoản và toàn bộ dữ liệu.' });
    } catch (error) {
        if (error?.status === 401) return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã thay đổi.' });
        return failure(res, 'account_delete_failed', error);
    }
});
module.exports = router;
