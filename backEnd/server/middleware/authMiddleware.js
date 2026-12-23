'use strict';
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const { hash, sessionToken, extendSession, clearSession } = require('../utils/sessionSecurity');
const { REQUEST_USER_FIELDS, requestUser } = require('../utils/publicUser');
const { logFailure } = require('../utils/requestLog');

async function protect(req, res, next) {
    try {
        const token = sessionToken(req);
        const session = token && await AuthSession.findOne({
            tokenHash: hash(token), expiresAt: { $gt: new Date() }
        }).lean();
        const user = session && await User.findById(session.userId)
            .select(REQUEST_USER_FIELDS).lean();
        if (!user || session.authVersion !== (user.authVersion || 0)) {
            clearSession(res);
            return res.status(401).json({
                success: false, code: 'SESSION_EXPIRED',
                message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
            });
        }
        // Không gia hạn được thì phiên vẫn còn hiệu lực tới hạn cũ: request này vẫn chạy tiếp.
        try { await extendSession(req, res, session); } catch (error) { logFailure('[auth] session_extend_failed', error); }
        req.user = requestUser(user);
        req.authSession = session;
        // "Hoạt động gần nhất" trong danh sách thiết bị: ghi thưa (5 phút/lần), không chặn request.
        if (!session.lastSeenAt || Date.now() - new Date(session.lastSeenAt).getTime() > 5 * 60 * 1000) {
            AuthSession.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
        }
        return next();
    } catch (error) {
        logFailure('[auth] session_lookup_failed', error);
        return res.status(503).json({ success: false,
            message: 'Dịch vụ xác thực chưa sẵn sàng. Vui lòng thử lại.' });
    }
}
module.exports = { protect };
