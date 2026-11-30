import { create } from 'zustand';
import { debtsService } from '../services/debtsService';
import { sessionEpoch, scopedSet, scopedGet } from '../services/sessionRuntime';
import { getUserErrorMessage } from '../utils/userErrors.js';
import { enrichDebt } from '../features/plan/debts/debtModel';
import { registerSessionStore } from './sessionStores';

// Sổ nợ chỉ được import từ màn Sổ nợ, nên không nằm trong gói JS tải lần đầu. Đây là sổ ghi nhớ:
// không đụng tới số dư ví hay giao dịch.

const byNewest = (a, b) => b.createdAt.localeCompare(a.createdAt);

export const useDebtStore = create((storeSet, storeGet) => {
  const replaceDebt = (get, set, data) => {
    const debt = enrichDebt(data);
    const others = get().debts.filter((item) => item.id !== debt.id);
    set({ debts: [debt, ...others].sort(byNewest) });
    return debt;
  };

  /**
   * Chạy một lệnh ghi. Khoản đã đổi ở tab khác (409) hoặc đã bị xoá (404) thì tải lại sổ để màn
   * hình đúng với máy chủ, rồi vẫn báo lỗi cho người dùng.
   */
  const write = async (work) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    try {
      return await work(get, set);
    } catch (error) {
      if (error?.status === 409 || error?.status === 404) await storeGet().fetchDebts();
      throw error;
    }
  };

  return {
    debts: [],
    isLoading: false,
    hasLoaded: false,
    loadFailed: false,
    error: null,

    fetchDebts: async () => {
      const epoch = sessionEpoch();
      const set = scopedSet(epoch, storeSet);
      set({ isLoading: true, error: null });
      try {
        const response = await debtsService.list();
        const debts = (Array.isArray(response.data) ? response.data : []).map(enrichDebt).sort(byNewest);
        set({ debts, isLoading: false, hasLoaded: true, loadFailed: false });
        return { success: true };
      } catch (error) {
        const message = getUserErrorMessage(error, 'error.generic');
        set({ isLoading: false, hasLoaded: true, loadFailed: true, error: message });
        return { success: false, error: message };
      }
    },

    createDebt: (data) => write(async (get, set) => replaceDebt(get, set, (await debtsService.create(data)).data)),

    updateDebt: (id, data) => write(async (get, set) => replaceDebt(get, set, (await debtsService.update(id, data)).data)),

    deleteDebt: (id) => write(async (get, set) => {
      await debtsService.remove(id);
      set({ debts: get().debts.filter((debt) => debt.id !== id) });
    }),

    addPayment: (id, payment) => write(async (get, set) => replaceDebt(get, set, (await debtsService.addPayment(id, payment)).data)),

    deletePayment: (id, paymentId) => write(async (get, set) => replaceDebt(get, set, (await debtsService.deletePayment(id, paymentId)).data)),
  };
});

// Đăng xuất thì đưa về trạng thái ban đầu (sessionStores.js).
registerSessionStore(useDebtStore);
