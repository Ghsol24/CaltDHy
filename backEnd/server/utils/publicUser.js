'use strict';
const { publicCashFlowPreferences, publicNotifications, publicSidebarPinnedGroups } = require('./cashFlowPreferences');

function publicPreferences(preferences) {
    return {
        analyticsExcludeRecurring: preferences?.analyticsExcludeRecurring === true,
        cashFlow: publicCashFlowPreferences(preferences?.cashFlow),
        sidebarPinnedGroups: publicSidebarPinnedGroups(preferences?.sidebarPinnedGroups),
        homeOnboardingDismissed: preferences?.homeOnboardingDismissed === true,
        welcomePending: preferences?.welcomePending === true,
        notifications: publicNotifications(preferences?.notifications)
    };
}

/** Các trường phải nạp để publicUser() trả lời đầy đủ. */
const PUBLIC_USER_FIELDS = 'name email avatar emailVerified preferences twoFactor.enabled ' +
    '+password +pendingEmail +oauth.googleId +oauth.facebookId';
/** Phần middleware cần cho MỌI request: không có ảnh đại diện (tới 1,5 MB). Chỉ /session và /profile đọc ảnh. */
const REQUEST_USER_FIELDS = 'name email emailVerified preferences twoFactor.enabled ' +
    '+authVersion +password +oauth.googleId +oauth.facebookId';
/** req.user. Thiếu hẳn `avatar` và `pendingEmail` thay vì để trống, để không route nào trả nhầm nó cho giao diện. */
function requestUser(user) {
    const { avatar, pendingEmail, ...known } = publicUser(user);
    return known;
}

function publicUser(user) {
    return {
        id: user._id?.toString() || user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar || '',
        emailVerified: user.emailVerified === true,
        // Địa chỉ đang chờ xác minh để thay `email` ; null khi không có.
        pendingEmail: typeof user.pendingEmail === 'string' && user.pendingEmail ? user.pendingEmail : null,
        twoFactorEnabled: user.twoFactor?.enabled === true,
        // Chỉ kết quả đúng/sai được trả ra ngoài.
        hasPassword: typeof user.password === 'string' && user.password.length > 0,
        linkedProviders: ['google', 'facebook'].filter(provider => Boolean(user.oauth?.[provider + 'Id'])),
        preferences: publicPreferences(user.preferences)
    };
}

module.exports = { PUBLIC_USER_FIELDS, REQUEST_USER_FIELDS, publicPreferences, publicUser, requestUser };
