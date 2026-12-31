import { getUserErrorMessage } from '../utils/userErrors.js';
import { sessionEpoch, scopedSet, scopedGet } from '../services/sessionRuntime';
import { create } from 'zustand';
import { readFresh } from '../services/api';
import { walletService } from '../services/walletService';
import { spendingService } from '../services/spendingService';
import { ledger, registerLedgerLinks } from './ledgerLinks';
import { registerSessionStore } from './sessionStores';
import { calculateWalletBalances, walletBalanceDelta } from '../utils/financeMath';
import { getLocalDateString } from '../utils/formatters';

const normalizeWallet = (w) => ({
  id: w._id || w.id,
  name: w.name || '',
  type: w.type || 'cash',
  icon: w.icon || w.type || 'cash',
  color: w.color || '#078A59',
  initialBalance: Number(w.initialBalance ?? w.balance ?? 0),
  creditLimit: Number(w.creditLimit ?? 0),
  isExcludedFromTotal: Boolean(w.isExcludedFromTotal),
  isDefault: Boolean(w.isDefault),
  archived: Boolean(w.archived)
});

const isBalanceMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
// Số dư server tính cho từng ví; ví server chưa kịp tính (vừa tạo) thì là số dư ban đầu.
const withServerBalances = (list, balances) => list.map((w) => ({
  ...w, currentBalance: Number.isSafeInteger(balances[w.id]) ? balances[w.id] : w.initialBalance
}));
const shiftBalances = (list, delta) => list.map((w) => (delta[w.id]
  ? { ...w, currentBalance: (Number(w.currentBalance) || 0) + delta[w.id] } : w));
// Tự cộng từ giao dịch đã tải: chỉ dùng khi server không gửi số dư (bản server cũ, môi trường test).
const localBalances = (list) => calculateWalletBalances(list, ledger.transactions()).wallets;

// Mỗi lần hỏi số dư được đánh số; chỉ câu trả lời của lần hỏi mới nhất được ghi vào store.
let balanceSeq = 0;

export const useWalletStore = create((storeSet, storeGet) => {
const set = storeSet;
const get = storeGet;
return ({
  wallets: [],
  archivedWallets: [],
  walletHistory: [],
  selectedWalletId: null,
  isLoading: false,
  hasLoaded: false,
  loadFailed: false,
  error: null,
  // true khi số dư lấy từ server (client chỉ tải giao dịch theo khoảng tháng nên không tự cộng được).
  balancesFromServer: false,

  setSelectedWalletId: (id) => set({ selectedWalletId: id }),

  /** Số dư theo sổ giao dịch: hỏi lại server, hoặc tự cộng khi server không gửi số dư. */
  syncWalletBalances: () => {
    if (get().balancesFromServer) return get().refreshBalances();
    set({ wallets: localBalances(get().wallets), archivedWallets: localBalances(get().archivedWallets) });
    return Promise.resolve(true);
  },

  /** Cập nhật ngay số dư server đã tính theo giao dịch vừa đổi; syncWalletBalances xác nhận lại sau. */
  applyBalanceChange: (removed = [], added = []) => {
    if (!get().balancesFromServer) return;
    const delta = walletBalanceDelta(removed, added);
    set((state) => ({ wallets: shiftBalances(state.wallets, delta), archivedWallets: shiftBalances(state.archivedWallets, delta) }));
  },

  refreshBalances: async () => {
    const set = scopedSet(sessionEpoch(), storeSet);
    const seq = ++balanceSeq;
    try {
      const res = await walletService.getBalances();
      if (seq !== balanceSeq || !res?.success || !isBalanceMap(res.data)) return false;
      set((state) => ({ wallets: withServerBalances(state.wallets, res.data),
        archivedWallets: withServerBalances(state.archivedWallets, res.data) }));
      return true;
    } catch {
      // Giữ số dư đang hiện (đã cộng phần chênh); lần tải ví sau sẽ đồng bộ lại.
      return false;
    }
  },

  fetchWallets: async () => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    set({ isLoading: true, error: null });
    try {
      const res = await readFresh(() => walletService.getWallets(true));
      if (res.success && Array.isArray(res.data)) {
        const normalized = res.data.map(normalizeWallet);
        const fromServer = isBalanceMap(res.balances);
        const withBalances = (list) => (fromServer ? withServerBalances(list, res.balances) : localBalances(list));
        const calculatedActive = withBalances(normalized.filter((w) => !w.archived));
        const calculatedArchived = withBalances(normalized.filter((w) => w.archived));
        // Không có lệnh ghi nào xen vào (readFresh), nên bản này ít nhất cũng mới bằng mọi lần hỏi số dư đang chạy.
        balanceSeq += 1;

        set({
          wallets: calculatedActive,
          archivedWallets: calculatedArchived,
          walletHistory: res.history || [],
          balancesFromServer: fromServer,
          isLoading: false,
          hasLoaded: true,
          loadFailed: false
        });
        return { success: true, data: calculatedActive, archived: calculatedArchived };
      } else {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
    } catch (error) { set({ isLoading: false, hasLoaded: true, loadFailed: true, error: getUserErrorMessage(error, 'error.generic') }); return { success: false, error: getUserErrorMessage(error, 'error.generic') }; }
  },

  createWallet: async (data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await walletService.createWallet(data);
      if (res.success && res.data) {
        const newWallet = normalizeWallet(res.data);
        const prevWallets = get().wallets.filter((w) => w.id !== newWallet.id).map((w) =>
          data.isDefault ? { ...w, isDefault: false } : w
        );
        const updated = [...prevWallets, newWallet];
        // Ví mới chưa có giao dịch: số dư hiện tại là số dư ban đầu.
        const calculated = get().balancesFromServer
          ? updated.map((w) => (w === newWallet ? { ...w, currentBalance: w.initialBalance } : w))
          : localBalances(updated);
        const walletHistory = get().walletHistory;
        set({ wallets: calculated, isLoading: false,
          walletHistory: res.activity
            ? [res.activity, ...walletHistory.filter((event) => event.id !== res.activity.id)]
            : walletHistory });
        return { success: true, data: newWallet };
      } else {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateWallet: async (id, data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await walletService.updateWallet(id, data);
      if (!res.success || !res.data) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
      const updatedWallet = normalizeWallet(res.data);
      const serverMode = get().balancesFromServer;
      const updated = get().wallets.map((w) => {
        if (w.id === id) {
          // Đổi số dư ban đầu thì số dư hiện tại lệch đúng bằng phần đổi đó.
          return serverMode
            ? { ...updatedWallet, currentBalance: (Number(w.currentBalance) || 0) + updatedWallet.initialBalance - w.initialBalance }
            : updatedWallet;
        }
        if (data.isDefault) return { ...w, isDefault: false };
        return w;
      });
      set({ wallets: serverMode ? updated : localBalances(updated), isLoading: false });
      if (serverMode) void get().refreshBalances();
      return { success: true, data: updatedWallet };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  deleteWallet: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await walletService.deleteWallet(id);
      if (!res.success) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
      // Re-fetch transactions because backend moved orphaned transactions to fallback wallet
      await ledger.reloadTransactions();

      // Tải lại danh sách ví từ server để cập nhật initialBalance mới của ví mặc định (đã được cộng dồn)
      await get().fetchWallets();
      set({ isLoading: false });
      return { success: true };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  archiveWallet: async (id, options = {}) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await walletService.archiveWallet(id, options);
      if (!res.success) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }

      // Nếu có chuyển tiền tất toán, fetch lại transactions
      if (options.transferToWalletId) await ledger.reloadTransactions();

      // Tải lại danh sách ví
      await get().fetchWallets();
      set({ isLoading: false });
      return { success: true, data: res.data };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  unarchiveWallet: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await walletService.unarchiveWallet(id);
      if (!res.success) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
      await get().fetchWallets();
      set({ isLoading: false });
      return { success: true, data: res.data };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  transferMoney: async ({ fromWalletId, toWalletId, amount, date, desc, fee }) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await spendingService.createTransaction({
        type: 'transfer',
        amount: Number(amount),
        date: date || getLocalDateString(),
        walletId: fromWalletId,
        toWalletId,
        desc: desc || 'Chuyển tiền',
        category: 'Chuyển tiền',
        fee: Number(fee) || 0
      });
      if (!res.success) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }

      // Fetch lại cả transactions và wallets sau khi chuyển tiền thành công
      await ledger.reloadTransactions();
      await get().fetchWallets();
      set({ isLoading: false });
      return { success: true, data: res.data };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  }
});
});

// Đăng xuất thì đưa về trạng thái ban đầu (sessionStores.js).
registerSessionStore(useWalletStore);

// Việc kho giao dịch và kho hũ được nhờ kho này làm (ledgerLinks.js).
registerLedgerLinks({
  reloadWallets: () => useWalletStore.getState().fetchWallets(),
  // Số dư theo thay đổi vừa ghi: cập nhật ngay, rồi để server (hoặc sổ đã tải) xác nhận lại.
  transactionsChanged: (removed, added) => {
    const { applyBalanceChange, syncWalletBalances } = useWalletStore.getState();
    applyBalanceChange(removed, added);
    void syncWalletBalances();
  },
  // Số dư server tính không đổi khi chỉ tải lại giao dịch; tự cộng thì cần cộng lại theo sổ mới.
  transactionsReloaded: () => {
    const { balancesFromServer, syncWalletBalances } = useWalletStore.getState();
    if (!balancesFromServer) void syncWalletBalances();
  },
  ledgerCleared: () => {
    useWalletStore.setState({ walletHistory: [] });
    void useWalletStore.getState().syncWalletBalances();
  },
});
