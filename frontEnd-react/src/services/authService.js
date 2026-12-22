import { apiFetch } from './api';

export const authService = {
  registration: async () => apiFetch('/api/auth/registration'),
  /**
   * @param {{ email: string, password: string, totpCode?: string }} credentials
   * @param {{ signal?: AbortSignal }} [options]
   */
  login: async (credentials, { signal } = {}) => {
    return await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
      signal
    });
  },

  register: async (userData) => {
    return await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData)
    });
  },

  forgotPassword: async (data) => {
    return await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  resetPassword: async (data) => {
    return await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  verifyEmail: async (data) => {
    return await apiFetch('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  /** `token` của link đổi email đã hết hạn: cho server biết gửi lại cho yêu cầu nào. */
  resendVerification: async (email, token) => {
    return await apiFetch('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify(token ? { email, token } : { email })
    });
  },

  resendEmailChange: async () => apiFetch('/api/auth/email-change/resend', { method: 'POST', body: '{}' }),
  cancelEmailChange: async () => apiFetch('/api/auth/email-change/cancel', { method: 'POST', body: '{}' }),

  getProfile: async () => {
    return await apiFetch('/api/auth/profile', {
      method: 'GET'
    });
  },

  updateProfile: async (profileData) => {
    return await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(profileData)
    });
  },

  /** @param {{ currentPassword: string, code?: string, confirm: string }} data */
  deleteAccount: async (data) => apiFetch('/api/auth/account', { method: 'DELETE', body: JSON.stringify(data) }),

  getPushConfig: async () => apiFetch('/api/auth/push-config'),
  addPushSubscription: async (endpoint) => apiFetch('/api/auth/push-subscriptions', {
    method: 'POST', body: JSON.stringify({ endpoint })
  }),
  removePushSubscription: async (endpoint) => apiFetch('/api/auth/push-subscriptions/remove', {
    method: 'POST', body: JSON.stringify({ endpoint })
  }),
  updateEmailReminders: async (data) => apiFetch('/api/auth/email-reminders', {
    method: 'POST', body: JSON.stringify(data)
  }),

  updatePreferences: async (preferences) => {
    return await apiFetch('/api/auth/preferences', {
      method: 'PUT',
      body: JSON.stringify(preferences)
    });
  }
};
