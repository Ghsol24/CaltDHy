'use strict';
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const { hash, sessionToken, extendSession, clearSession } = require('../utils/sessionSecurity');
const { publicUser } = require('../utils/publicUser');

async function protect(req, res, next) {
    try {
        const token = sessionToken(req);
        const session = token && await AuthSession.findOne({
            tokenHash: hash(token), expiresAt: { $gt: new Date() }
        }).lean();
        const user = session && await User.findById(session.userId)
            .select('name email avatar emailVerified preferences twoFactor.enabled +authVersion +password +pendingEmail +oauth.googleId +oauth.facebookId').lean();
        if (!user || session.authVersion !== (user.authVersion || 0)) {
            clearSession(res);
            return res.status(401).json({
                success: false, code: 'SESSION_EXPIRED',
                message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
            });
        }
        // Không gia hạn được thì phiên vẫn còn hiệu lực tới hạn cũ: request này vẫn chạy tiếp.
        try { await extendSession(req, res, session); } catch { console.error('[auth] session_extend_failed'); }
        req.user = publicUser(user);
        req.authSession = session;
        // "Hoạt động gần nhất" trong danh sách thiết bị: ghi thưa (5 phút/lần), không chặn request.
        if (!session.lastSeenAt || Date.now() - new Date(session.lastSeenAt).getTime() > 5 * 60 * 1000) {
            AuthSession.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
        }
        return next();
    } catch {
        console.error('[auth] session_lookup_failed');
        return res.status(503).json({ success: false,
            message: 'Dịch vụ xác thực chưa sẵn sàng. Vui lòng thử lại.' });
    }
}
module.exports = { protect };
