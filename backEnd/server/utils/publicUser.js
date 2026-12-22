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

function publicUser(user) {
    return {
        id: user._id?.toString() || user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar || '',
        emailVerified: user.emailVerified === true,
        // Địa chỉ đang chờ xác minh để thay `email` (cần nạp với '+pendingEmail'); null khi không có.
        pendingEmail: typeof user.pendingEmail === 'string' && user.pendingEmail ? user.pendingEmail : null,
        twoFactorEnabled: user.twoFactor?.enabled === true,
        // Cần nạp user với '+password +oauth.googleId +oauth.facebookId'; chỉ kết quả đúng/sai được trả ra ngoài.
        hasPassword: typeof user.password === 'string' && user.password.length > 0,
        linkedProviders: ['google', 'facebook'].filter(provider => Boolean(user.oauth?.[provider + 'Id'])),
        preferences: publicPreferences(user.preferences)
    };
}

module.exports = { publicPreferences, publicUser };
