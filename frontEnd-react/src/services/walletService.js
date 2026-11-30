import { api } from './api';

export const walletService = {
  getWallets: async (includeArchived = false) => {
    // api.get takes the query in the URL; it has no `params` option.
    return await api.get(includeArchived ? '/api/wallets?includeArchived=true' : '/api/wallets');
  },

  // Số dư hiện tại của mọi ví (kể cả đã lưu trữ), server tính trên toàn bộ sổ giao dịch.
  getBalances: async () => api.get('/api/wallets/balances'),

  getPreArchiveInfo: async (id) => {
    return await api.get(`/api/wallets/${id}/pre-archive`);
  },

  archiveWallet: async (id, data = {}) => {
    return await api.post(`/api/wallets/${id}/archive`, data);
  },

  unarchiveWallet: async (id) => {
    return await api.post(`/api/wallets/${id}/unarchive`);
  },

  createWallet: async (data) => {
    return await api.post('/api/wallets', data);
  },

  updateWallet: async (id, data) => {
    return await api.put(`/api/wallets/${id}`, data);
  },

  deleteWallet: async (id) => {
    return await api.delete(`/api/wallets/${id}`);
  }
};
