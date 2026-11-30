import { api } from './api';

// Sổ nợ: sổ ghi nhớ, không đổi số dư ví. Lệnh ghi tự có Idempotency-Key (api.js).
export const debtsService = {
  list: () => api.get('/api/debts'),
  create: (data) => api.post('/api/debts', data),
  update: (id, data) => api.put(`/api/debts/${id}`, data),
  remove: (id) => api.delete(`/api/debts/${id}`),
  addPayment: (id, payment) => api.post(`/api/debts/${id}/payments`, payment),
  deletePayment: (id, paymentId) => api.delete(`/api/debts/${id}/payments/${paymentId}`),
};
