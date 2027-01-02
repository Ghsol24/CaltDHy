import { getUserErrorMessage } from '../utils/userErrors.js';
import { sessionEpoch, scopedSet, scopedGet } from '../services/sessionRuntime';
import { create } from 'zustand';
import { readFresh } from '../services/api';
import { jarsService } from '../services/jarsService';
import { ledger } from './ledgerLinks';
import { registerSessionStore } from './sessionStores';

const normalizeJar = (j) => ({
  id: j._id || j.id,
  name: j.name || '',
  category: j.category || 'Mục tiêu chung',
  target: Number(j.target) || 0,
  current: Number(j.current) || 0,
  targetDate: j.targetDate || null,
  icon: j.icon || '🫙',
  color: j.color || '#5356F1',
  history: Array.isArray(j.history)
    ? j.history.map((h) => ({
        id: h._id || h.id || `hist_${Date.now()}_${Math.random()}`,
        type: h.type,
        amount: Number(h.amount) || 0,
        reason: h.reason || '',
        date: h.date || new Date().toISOString()
      }))
    : [],
  createdAt: j.createdAt || null,
  updatedAt: j.updatedAt || null
});

const normalizeInstallment = (i) => ({
  id: i._id || i.id,
  type: i.type === 'income' ? 'income' : 'expense',
  name: i.name || '',
  category: i.category || (i.type === 'income' ? 'Salary' : 'Housing & Bills'),
  icon: i.icon || 'recurring',
  amount: Number(i.amount) || 0,
  cycle: i.cycle || 'monthly',
  nextDueDate: i.nextDueDate || null,
  // Ngày gốc trong tháng: khoản ngày 31 vẫn là 31 khi kỳ này rơi vào 28/2. Thiếu khi server bản cũ.
  dueDay: Number(i.dueDay) || null,
  endDate: i.endDate || null,
  note: i.note || '',
  active: i.active !== undefined ? i.active : (i.isActive !== undefined ? i.isActive : true),
  totalPaid: Number(i.totalPaid) || 0,
  history: Array.isArray(i.history) ? i.history : [],
  totalAmount: Number(i.totalAmount || i.amount) || 0,
  remainingAmount: Number(i.remainingAmount) || 0,
  monthlyAmount: Number(i.monthlyAmount || i.amount) || 0,
  dueDate: i.dueDate || i.nextDueDate || null,
  totalMonths: Number(i.totalMonths) || 0,
  paidMonths: Number(i.paidMonths) || 0,
  walletId: (i.walletId && typeof i.walletId === 'object') ? (i.walletId._id || i.walletId.id) : (i.walletId || null),
  isActive: i.active !== undefined ? i.active : (i.isActive !== undefined ? i.isActive : true)
});

export const useJarStore = create((storeSet, storeGet) => {
return ({
  jars: [],
  installments: [],
  isLoading: false,
  hasLoaded: false,
  loadFailed: false,
  error: null,

  fetchData: async () => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    set({ isLoading: true, error: null });
    try {
      const [jarsResponse, installmentsResponse] = await readFresh(() => Promise.all([
        jarsService.getJars(),
        jarsService.getInstallments()
      ]));
      const jarsData = (jarsResponse.data || []).map(normalizeJar);
      const instData = (installmentsResponse.data || []).map(normalizeInstallment);

      set({
        jars: jarsData,
        installments: instData,
        isLoading: false,
        hasLoaded: true,
        loadFailed: false
      });
    } catch (error) { set({ isLoading: false, hasLoaded: true, loadFailed: true, error: getUserErrorMessage(error, 'error.generic') }); return { success: false, error: getUserErrorMessage(error, 'error.generic') }; }
  },

  createJar: async (data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.createJar(data);
      const newJar = normalizeJar(response.data);
      const updated = [newJar, ...get().jars.filter((jar) => jar.id !== newJar.id)];
      set({ jars: updated });
      return { success: true, data: newJar };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateJar: async (id, data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.updateJar(id, data);
      const updatedJar = normalizeJar(response.data);
      const updated = get().jars.map((jar) => (jar.id === id ? updatedJar : jar));
      set({ jars: updated });
      return { success: true, data: updatedJar };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateJarBalance: async (id, action, amount, reason, walletId = null) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = action === 'deposit'
        ? await jarsService.deposit(id, amount, reason, walletId)
        : await jarsService.withdraw(id, amount, reason, walletId);
      const updatedJar = normalizeJar(response.data);
      const updated = get().jars.map((jar) => (jar.id === id ? updatedJar : jar));
      set({ jars: updated });
      // Tự động đồng bộ giao dịch và số dư ví sau khi nạp/rút hũ
      void ledger.reloadTransactions();
      void ledger.reloadWallets();
      return { success: true, data: updatedJar };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  deleteJar: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      await jarsService.deleteJar(id);
      const updated = get().jars.filter((jar) => jar.id !== id);
      set({ jars: updated });
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  createInstallment: async (data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.createInstallment(data);
      const newInst = normalizeInstallment(response.data);
      const updated = [...get().installments.filter((item) => item.id !== newInst.id), newInst];
      set({ installments: updated });
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateInstallment: async (id, data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.updateInstallment(id, data);
      const updatedInst = normalizeInstallment(response.data);
      const updated = get().installments.map((item) => (item.id === id ? updatedInst : item));
      set({ installments: updated });

      // Đồng bộ lại transactions và budgets nếu category hoặc name có thay đổi
      if (data && (data.category !== undefined || data.name !== undefined)) {
        void ledger.reloadTransactions();
        void ledger.reloadBudgets();
      }

      return { success: true, data: updatedInst };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  payInstallment: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.payInstallment(id, get().installments.find(item => item.id === id)?.nextDueDate);
      const updatedInst = normalizeInstallment(response.data);
      const updated = get().installments.map((item) => (item.id === id ? updatedInst : item));
      set({ installments: updated });
      // Tự động đồng bộ giao dịch chi tiêu mới và số dư ví sau khi thanh toán định kỳ
      void ledger.reloadTransactions();
      void ledger.reloadWallets();
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  // `period` là kỳ của lần trả cần hoàn tác; server chỉ nhận lần trả gần nhất.
  undoInstallmentPayment: async (id, period) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.undoInstallmentPayment(id, period);
      const updatedInst = normalizeInstallment(response.data);
      set({ installments: get().installments.map((item) => (item.id === id ? updatedInst : item)) });
      void ledger.reloadTransactions();
      void ledger.reloadWallets();
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  toggleInstallment: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      const response = await jarsService.toggleInstallment(id);
      const updatedInst = normalizeInstallment(response.data);
      const updated = get().installments.map((item) => (item.id === id ? updatedInst : item));
      set({ installments: updated });
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  deleteInstallment: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      await jarsService.deleteInstallment(id);
      const updated = get().installments.filter((item) => item.id !== id);
      set({ installments: updated });
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  }
});
});

// Đăng xuất thì đưa về trạng thái ban đầu (sessionStores.js).
registerSessionStore(useJarStore);
