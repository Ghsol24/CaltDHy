import { api } from './api';

export const spendingService = {
  exportFinancialData: async () => api.get('/api/spending/export'),

  getTransactions: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    const url = query ? `/api/spending?${query}` : '/api/spending';
    return await api.get(url);
  },

  getExpectedDays: async (month) => api.get(`/api/spending/expected-days?month=${encodeURIComponent(month)}`),

  getTransactionHistory: async (id, page = 1) => api.get(`/api/spending/${encodeURIComponent(id)}/history?page=${page}`),

  setExpectedDay: async (date, expected) => api.put(`/api/spending/expected-days/${encodeURIComponent(date)}`, { expected }),

  importTransactions: async (data) => api.post('/api/spending/import', data),

  createTransaction: async (data) => {
    return await api.post('/api/spending', data);
  },

  updateTransaction: async (id, data) => {
    return await api.put(`/api/spending/${id}`, data);
  },

  deleteTransaction: async (id) => {
    return await api.delete(`/api/spending/${id}`);
  },

  restoreTransaction: async (id) => api.post(`/api/spending/${encodeURIComponent(id)}/restore`, {}),

  getBudgets: async (month = null) => {
    const url = month ? `/api/spending/budget?month=${encodeURIComponent(month)}` : '/api/spending/budget';
    return await api.get(url);
  },

  /**
   * `base`, `baseCategories`: bản đã mở ra sửa; server chỉ áp phần khác đi, không ghi đè thay đổi từ thiết bị khác.
   * @param {Record<string, number>} budgetsObj
   * @param {string | null} [month]
   * @param {{ categories?: string[], base?: Record<string, number>, baseCategories?: string[] }} [options]
   */
  updateBudgets: async (budgetsObj, month = null, { categories, base, baseCategories } = {}) => {
    const url = month ? `/api/spending/budget?month=${encodeURIComponent(month)}` : '/api/spending/budget';
    if (!categories && !base) return await api.put(url, budgetsObj);
    return await api.put(url, { budgets: budgetsObj, base, ...(categories ? { categories, baseCategories } : {}) });
  },

  getCategories: async () => {
    return await api.get('/api/spending/categories');
  },

  updateCategories: async (categories) => {
    return await api.put('/api/spending/categories', { categories });
  },

  resetFinancialData: async () => {
    return await api.post('/api/spending/reset-data', { confirm: 'RESET' });
  }
};
