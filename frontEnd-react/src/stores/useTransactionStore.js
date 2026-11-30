import { getUserErrorMessage } from '../utils/userErrors.js';
import { sessionEpoch, scopedSet, scopedGet } from '../services/sessionRuntime';
import { create } from 'zustand';
import { spendingService } from '../services/spendingService';
import { registerMonthLoader, useSpendingStore } from './useSpendingStore';
import { useWalletStore } from './useWalletStore';
import { useToastStore } from './useToastStore';
import { registerSessionStore } from './sessionStores';
import { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, getCategoryIcon } from '../utils/categories';
import { getLocalDateString, getLocalMonthString } from '../utils/formatters';
import { moneyInteger, MAX_MONEY } from '../utils/moneyPrecision';
import { isMonthString, shiftMonth, withBudgetEdit } from '../utils/budgetPeriod';

// Limits are cached per month for the session (logout resets the store), so the
// budget page can switch months without waiting. A month is refetched in the
// background once it is older than this.
const BUDGET_FRESH_MS = 60_000;
// One request per month while it is in flight, shared by page loads and prefetches.
const budgetRequests = new Map();
// Bumped by every limit save: a read that started before a save must not overwrite it.
let budgetMutationSeq = 0;

// Giao dịch được tải theo khoảng tháng, không tải cả sổ. Lúc mở app: tháng này và 6 tháng trước
// (đủ cho Trang chủ, ví 90 ngày, xu hướng 6 tháng). Một tháng hiện trên màn hình cần chính nó và
// 6 tháng trước nó (xu hướng 6 tháng, so với quý trước); tháng cũ hơn được tải thêm khi cần, nối
// liền về trước nên mọi tháng từ `loadedFrom` trở đi luôn đủ giao dịch.
const MONTHS_BEFORE = 6;
// Đang xem tháng cũ thì tải sẵn ở nền tới chừng này tháng trước nó, để lùi tiếp không phải chờ.
const PREFETCH_MONTHS_BEFORE = 9;
const monthOf = (date) => (typeof date === 'string' ? date.slice(0, 7) : '');
const lastDayBefore = (month) => {
  const [year, value] = month.split('-').map(Number);
  return new Date(Date.UTC(year, value - 1, 0)).toISOString().slice(0, 10);
};
// Có đủ giao dịch từ đầu tháng `month` trở đi chưa.
const covers = (state, month) => state.historyComplete || Boolean(state.loadedFrom && month >= state.loadedFrom);
// Giao dịch nằm trong phần sổ đã tải thì đưa vào danh sách; cũ hơn thì tải khi tháng đó được mở.
const inLoadedRange = (state, txn) => state.historyComplete || !state.loadedFrom || monthOf(txn.date) >= state.loadedFrom;
// Ngày giao dịch đầu tiên sau khi ghi thêm `date`; chưa biết (server không gửi) thì vẫn là chưa biết.
const earlierDate = (current, date) => (current === undefined || !date ? current : !current || date < current ? date : current);
// Một lần tải thêm tháng cũ tại một thời điểm; lần sau chờ lần trước xong.
let rangeRequest = null;

/** Phạm vi sổ giao dịch server gửi kèm (?range=1). */
function rangeState(range, from) {
  if (!range || typeof range !== 'object') return { historyComplete: !from };
  const earliestDate = typeof range.earliestDate === 'string' ? range.earliestDate : null;
  return {
    earliestDate,
    historyComplete: !from || !earliestDate || monthOf(earliestDate) >= from,
    transactionTotal: Number.isSafeInteger(range.total) ? range.total : null,
    hasUserTransactions: typeof range.hasUserTransactions === 'boolean' ? range.hasUserTransactions : null,
  };
}

// Server categories, plus any category the month has a limit for, else the defaults.
function mergeExpenseCategories(baseNames, current, budgetMap) {
  const serverCats = baseNames?.length
    ? baseNames.map((name) => ({ name, icon: getCategoryIcon(name, 'expense') }))
    : current?.length ? current : DEFAULT_EXPENSE_CATEGORIES;
  const known = new Set(serverCats.map((c) => c.name.toLowerCase()));
  const merged = [...serverCats];
  Object.keys(budgetMap || {}).forEach((name) => {
    if (!known.has(name.toLowerCase())) {
      known.add(name.toLowerCase());
      merged.push({ name, icon: getCategoryIcon(name, 'expense') });
    }
  });
  return merged.length ? merged : DEFAULT_EXPENSE_CATEGORIES.map(({ name, icon }) => ({ name, icon }));
}

const normalizeTxn = (t) => ({
  id: t._id || t.id,
  type: t.type,
  desc: t.desc || '',
  amount: Number(t.amount),
  category: t.category,
  date: t.date
    ? typeof t.date === 'string'
      ? t.date.slice(0, 10)
      : getLocalDateString(t.date)
    : '',
  walletId: t.walletId?._id || t.walletId || null,
  toWalletId: t.toWalletId?._id || t.toWalletId || null,
  fee: Number(t.fee) || 0,
  jarId: t.jarId || null,
  installmentId: t.installmentId || null,
  systemGenerated: Boolean(t.systemGenerated),
  tags: Array.isArray(t.tags) ? t.tags : [],
  note: t.note || '',
  splitGroupId: t.splitGroupId || null
});

/** Số dư ví theo thay đổi vừa ghi: cập nhật ngay, rồi để server (hoặc sổ đã tải) xác nhận lại. */
function syncBalances(removed, added) {
  const walletStore = useWalletStore.getState();
  walletStore?.applyBalanceChange?.(removed, added);
  walletStore?.syncWalletBalances?.();
}

export const useTransactionStore = create((storeSet, storeGet) => {
const set = storeSet;
const get = storeGet;
return ({
  transactions: [],
  // Tháng sớm nhất đã tải ('YYYY-MM'); mọi giao dịch từ đầu tháng đó trở đi đều có trong `transactions`.
  loadedFrom: null,
  // true khi đã tải hết sổ (không còn giao dịch nào cũ hơn `loadedFrom`).
  historyComplete: false,
  // Ngày giao dịch đầu tiên của cả sổ; undefined khi server chưa cho biết.
  earliestDate: undefined,
  // Tổng số giao dịch của cả sổ và người dùng đã tự ghi giao dịch nào chưa; null khi chưa biết.
  transactionTotal: null,
  hasUserTransactions: null,
  budgets: {},
  budgetMonth: null,
  // { 'YYYY-MM': { data, fetchedAt } }; `budgets` above stays the selected month's.
  budgetsByMonth: {},
  budgetCategoryBase: null, // { names, fetchedAt } from the server category list
  expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
  incomeCategories: DEFAULT_INCOME_CATEGORIES,
  categories: [],
  isLoading: false,
  hasLoadedTransactions: false,
  // True while the last full transaction load failed; screens then show an error, not empty data.
  loadFailed: false,
  financialResetVersion: 0,
  error: null,
  editingTransaction: null,

  setExpenseCategories: async (cats) => {
    const epoch = sessionEpoch();
    await spendingService.updateCategories(cats.map(c => c.name));
    scopedSet(epoch, storeSet)({ expenseCategories: cats,
      budgetCategoryBase: { names: cats.map((c) => c.name), fetchedAt: Date.now() } });
  },

  openEditTransaction: (transaction) => set({ editingTransaction: transaction }),
  closeEditTransaction: () => set({ editingTransaction: null }),

  updateSpendingMetrics: (txnsList) => {
    const list = txnsList || get().transactions;
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const curPrefix = `${curYear}-${curMonth}`;

    let totalNet = 0n;
    let monthInc = 0n;
    let monthExp = 0n;

    list.forEach((t) => {
      const amt = moneyInteger(t.amount);
      const fee = moneyInteger(t.fee ?? 0);
      if (t.type === 'income') {
        totalNet += amt;
        if (t.date && t.date.startsWith(curPrefix)) {
          monthInc += amt;
        }
      } else if (t.type === 'expense') {
        totalNet -= (amt + fee);
        if (t.date && t.date.startsWith(curPrefix)) {
          monthExp += (amt + fee);
        }
      }
    });

    const displayValue = value => value > MAX_MONEY || value < -MAX_MONEY ? value : Number(value);
    useSpendingStore.getState().setMetrics({
      balance: displayValue(totalNet),
      income: displayValue(monthInc),
      expense: displayValue(monthExp)
    });
  },

  /** Tải (lại) giao dịch từ `loadedFrom` trở đi — lần đầu là tháng này và 6 tháng trước. */
  fetchTransactions: async () => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true, error: null });
    // Đã tải hết sổ thì tải lại cả sổ; nếu không, giữ nguyên phần đã tải (kể cả tháng cũ đã mở thêm).
    const from = get().historyComplete && get().hasLoadedTransactions ? null
      : (get().loadedFrom || shiftMonth(getLocalMonthString(), -MONTHS_BEFORE));
    try {
      const res = await spendingService.getTransactions(from ? { startDate: `${from}-01`, range: '1' } : { range: '1' });
      if (res.success && Array.isArray(res.data)) {
        const txns = res.data.map(normalizeTxn);
        set({ transactions: txns, loadedFrom: from, ...rangeState(res.range, from),
          isLoading: false, hasLoadedTransactions: true, loadFailed: false });
        get().updateSpendingMetrics(txns);

        // Số dư server tính không đổi khi chỉ tải lại; tự cộng thì cần cộng lại theo sổ mới.
        const walletStore = useWalletStore.getState();
        if (walletStore && !walletStore.balancesFromServer) walletStore.syncWalletBalances?.();
        return { success: true, data: txns };
      } else {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
    } catch (error) { set({ isLoading: false, hasLoadedTransactions: true, loadFailed: true, error: getUserErrorMessage(error, 'error.generic') }); return { success: false, error: getUserErrorMessage(error, 'error.generic') }; }
  },

  /** Đã có đủ giao dịch từ đầu tháng `month` trở đi chưa. */
  coversMonth: (month) => covers(get(), month),

  /** Tải thêm giao dịch cũ để có đủ từ đầu tháng `month`. Kết quả: true khi đã đủ. */
  ensureFrom: (month) => {
    const state = get();
    if (!isMonthString(month) || covers(state, month)) return Promise.resolve(true);
    if (!state.hasLoadedTransactions || !state.loadedFrom) return Promise.resolve(false);
    const epoch = sessionEpoch();
    if (rangeRequest?.epoch === epoch) return rangeRequest.promise.then(() => storeGet().ensureFrom(month));
    const set = scopedSet(epoch, storeSet);
    const read = scopedGet(epoch, storeGet);
    const until = state.loadedFrom;
    const earliest = monthOf(state.earliestDate || '');
    // Không có giao dịch nào trước ngày đầu tiên của sổ.
    const target = earliest && month < earliest ? earliest : month;
    if (target >= until) {
      set({ historyComplete: true });
      return Promise.resolve(true);
    }
    const promise = spendingService.getTransactions({ startDate: `${target}-01`, endDate: lastDayBefore(until) })
      .then((res) => {
        if (!res.success || !Array.isArray(res.data)) return false;
        const current = read();
        // Sổ vừa được tải lại hoặc đặt lại trong lúc chờ: phần này không còn nối liền nữa.
        if (current.loadedFrom !== until) return covers(current, month);
        const known = new Set(current.transactions.map((t) => t.id));
        set({
          transactions: [...current.transactions, ...res.data.map(normalizeTxn).filter((t) => !known.has(t.id))],
          loadedFrom: target,
          historyComplete: current.historyComplete || target === earliest,
        });
        return covers(read(), month);
      })
      .catch(() => false)
      .finally(() => { if (rangeRequest?.promise === promise) rangeRequest = null; });
    rangeRequest = { epoch, promise };
    return promise;
  },

  /** Tải thêm 6 tháng cũ hơn phần đã tải (Lịch sử giao dịch). */
  loadOlder: () => {
    const state = get();
    if (state.historyComplete || !state.loadedFrom) return Promise.resolve(true);
    return get().ensureFrom(shiftMonth(state.loadedFrom, -MONTHS_BEFORE));
  },

  /** Fills the month cache only; never changes what other screens show. */
  loadBudgetMonth: async (month, { force = false } = {}) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    if (!isMonthString(month)) return { success: false };
    const cached = get().budgetsByMonth[month];
    if (!force && cached && Date.now() - cached.fetchedAt < BUDGET_FRESH_MS) {
      return { success: true, data: cached.data };
    }
    const key = `${epoch}:${month}`;
    if (budgetRequests.has(key)) return budgetRequests.get(key);
    const request = (async () => {
      const seq = budgetMutationSeq;
      try {
        const base = get().budgetCategoryBase;
        const refreshCategories = !base || Date.now() - base.fetchedAt >= BUDGET_FRESH_MS;
        const [budgetRes, catRes] = await Promise.all([
          spendingService.getBudgets(month),
          refreshCategories ? spendingService.getCategories().catch(() => null) : null
        ]);
        if (!budgetRes?.success || !budgetRes.data) return { success: false };
        const update = {};
        if (catRes?.success && Array.isArray(catRes.data)) {
          update.budgetCategoryBase = { names: catRes.data, fetchedAt: Date.now() };
        }
        // A save during this read already put the newer limits in the cache.
        if (seq === budgetMutationSeq) {
          update.budgetsByMonth = { ...get().budgetsByMonth, [month]: { data: budgetRes.data, fetchedAt: Date.now() } };
        }
        set(update);
        return { success: true, data: get().budgetsByMonth[month]?.data || budgetRes.data };
      } catch (error) {
        return { success: false, error: getUserErrorMessage(error, 'error.generic') };
      } finally {
        budgetRequests.delete(key);
      }
    })();
    budgetRequests.set(key, request);
    return request;
  },

  /** Warm the cache for months the person is likely to open next. */
  prefetchBudgetMonths: (months) => {
    for (const month of months) void storeGet().loadBudgetMonth(month);
  },

  /**
   * Make `month` the shared `budgets` (when it is the selected month): instantly
   * from the cache when possible, then again once the network confirms it.
   */
  fetchBudgets: async (month = null) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    const targetMonth = (typeof month === 'string' && month.trim())
      ? month.trim()
      : (useSpendingStore.getState().selectedMonth || getLocalMonthString());
    const isSelected = () => targetMonth === useSpendingStore.getState().selectedMonth;
    const apply = () => {
      const entry = get().budgetsByMonth[targetMonth];
      if (!entry || !isSelected()) return;
      if (get().budgetMonth === targetMonth && get().budgets === entry.data) return;
      const merged = mergeExpenseCategories(get().budgetCategoryBase?.names, get().expenseCategories, entry.data);
      set({ budgets: entry.data, budgetMonth: targetMonth, expenseCategories: merged });
    };

    try {
      apply();
      const result = await get().loadBudgetMonth(targetMonth);
      if (result.success) apply();
      else if (isSelected()) set({ isLoading: false, error: result.error || getUserErrorMessage(null, 'error.generic') });
      return result.success ? { success: true, data: result.data } : { success: false, error: result.error };
    } catch (error) {
      return { success: false, error: getUserErrorMessage(error, 'error.generic') };
    }
  },

  updateBudgets: async (budgetsObj, month = null) => {
    budgetMutationSeq += 1;
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const targetMonth = (typeof month === 'string' && month.trim())
      ? month.trim()
      : (useSpendingStore.getState().selectedMonth || getLocalMonthString());
    set({ isLoading: true });
    try {
      const res = await spendingService.updateBudgets(budgetsObj, targetMonth);
      if (res.success) {
        budgetMutationSeq += 1;
        set((state) => ({ budgets: budgetsObj, budgetMonth: targetMonth, isLoading: false,
          budgetsByMonth: withBudgetEdit(state.budgetsByMonth, targetMonth, budgetsObj) }));
        return { success: true, data: budgetsObj };
      } else {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateBudgetsAndCategories: async (budgetsObj, expenseCats, month = null) => {
    budgetMutationSeq += 1;
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const targetMonth = (typeof month === 'string' && month.trim())
      ? month.trim()
      : (useSpendingStore.getState().selectedMonth || getLocalMonthString());
    set({ isLoading: true });
    try {
      await spendingService.updateBudgets(budgetsObj, targetMonth, expenseCats?.map(c => c.name));
      budgetMutationSeq += 1;
      set((state) => ({
        budgets: budgetsObj,
        budgetMonth: targetMonth,
        budgetsByMonth: withBudgetEdit(state.budgetsByMonth, targetMonth, budgetsObj),
        ...(expenseCats ? {
          expenseCategories: expenseCats,
          budgetCategoryBase: { names: expenseCats.map((c) => c.name), fetchedAt: Date.now() }
        } : {}),
        isLoading: false
      }));
      return { success: true, data: budgetsObj };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  addTransaction: async (data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await spendingService.createTransaction(data);
      if (res.success && res.data) {
        const newTxn = normalizeTxn(res.data);
        const state = get();
        const updated = inLoadedRange(state, newTxn) ? [newTxn, ...state.transactions] : state.transactions;
        set({ transactions: updated, isLoading: false,
          earliestDate: earlierDate(state.earliestDate, newTxn.date),
          transactionTotal: state.transactionTotal === null ? null : state.transactionTotal + 1,
          hasUserTransactions: newTxn.systemGenerated ? state.hasUserTransactions : true });
        get().updateSpendingMetrics(updated);
        syncBalances([], [newTxn]);
        return { success: true, data: newTxn };
      } else {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  updateTransaction: async (id, data) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      const res = await spendingService.updateTransaction(id, data);
      if (!res.success || !res.data) {
        throw new Error(getUserErrorMessage(res, 'error.generic'));
      }
      const updatedTxn = normalizeTxn(res.data);
      const state = get();
      const previous = state.transactions.find((t) => t.id === id);
      // Đổi ngày ra ngoài phần sổ đã tải thì bỏ khỏi danh sách; tháng đó sẽ được tải khi mở.
      const updated = !inLoadedRange(state, updatedTxn) ? state.transactions.filter((t) => t.id !== id)
        : previous ? state.transactions.map((t) => (t.id === id ? updatedTxn : t))
          : [updatedTxn, ...state.transactions];
      set({ transactions: updated, editingTransaction: null, isLoading: false,
        earliestDate: earlierDate(state.earliestDate, updatedTxn.date) });
      get().updateSpendingMetrics(updated);
      syncBalances(previous ? [previous] : [], [updatedTxn]);
      return { success: true, data: updatedTxn };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  deleteTransaction: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      await spendingService.deleteTransaction(id);
      const state = get();
      const previous = state.transactions.find((t) => t.id === id);
      const updated = state.transactions.filter((t) => t.id !== id);
      set({ transactions: updated, isLoading: false,
        transactionTotal: state.transactionTotal === null ? null : Math.max(0, state.transactionTotal - 1) });
      get().updateSpendingMetrics(updated);
      syncBalances(previous ? [previous] : [], []);
      return { success: true };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  },

  // Undo a delete. The server rebuilds the entry under its original ID, so its
  // change history stays attached; callers show the success/failure toast.
  restoreTransaction: async (id) => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    const res = await spendingService.restoreTransaction(id);
    if (!res.success || !res.data) {
      throw new Error(getUserErrorMessage(res, 'transaction.restoreFailed'));
    }
    const restored = normalizeTxn(res.data);
    const state = get();
    const others = state.transactions.filter((t) => t.id !== restored.id);
    const updated = inLoadedRange(state, restored) ? [...others, restored] : others;
    set({ transactions: updated, earliestDate: earlierDate(state.earliestDate, restored.date),
      transactionTotal: state.transactionTotal === null ? null : state.transactionTotal + 1 });
    get().updateSpendingMetrics(updated);
    syncBalances([], [restored]);
    return { success: true, data: restored };
  },

  undoAddTransaction: async (txnId) => {
    const epoch = sessionEpoch();
    const get = scopedGet(epoch, storeGet);
    if (!txnId) return;
    await get().deleteTransaction(txnId);
    useToastStore.getState().addToast({
      type: 'info',
      message: 'Đã hoàn tác thêm giao dịch.'
    });
  },

  resetAllFinancialData: async () => {
    const epoch = sessionEpoch();
    const set = scopedSet(epoch, storeSet);
    const get = scopedGet(epoch, storeGet);
    set({ isLoading: true });
    try {
      await spendingService.resetFinancialData();
      budgetMutationSeq += 1; // reads started before the reset must not refill the cache
      set((state) => ({
        transactions: [],
        // Sổ trống: đã "tải hết".
        historyComplete: true,
        earliestDate: null,
        transactionTotal: 0,
        hasUserTransactions: false,
        budgets: {},
        budgetMonth: null,
        budgetsByMonth: {},
        financialResetVersion: state.financialResetVersion + 1,
        isLoading: false
      }));
      get().updateSpendingMetrics([]);
      const walletStore = useWalletStore.getState();
      useWalletStore.setState({ walletHistory: [] });
      if (walletStore?.syncWalletBalances) {
        walletStore.syncWalletBalances();
      }
      return { success: true };
    } catch (error) { set({ isLoading: false, error: getUserErrorMessage(error, 'error.generic') }); throw error; }
  }
});
});

// Đăng xuất thì đưa về trạng thái ban đầu (sessionStores.js).
registerSessionStore(useTransactionStore);

// Đổi tháng đang xem (useSpendingStore.setSelectedMonth): tháng đó và 6 tháng trước đã có thì đổi
// ngay; chưa có thì tải xong mới đổi, để màn hình không bao giờ hiện một tháng thiếu giao dịch.
registerMonthLoader((month) => {
  const state = useTransactionStore.getState();
  if (!state.hasLoadedTransactions || state.loadFailed || !isMonthString(month)) return true;
  const needed = shiftMonth(month, -MONTHS_BEFORE);
  if (covers(state, needed)) {
    const ahead = shiftMonth(month, -PREFETCH_MONTHS_BEFORE);
    if (month < getLocalMonthString() && !covers(state, ahead)) void state.ensureFrom(ahead);
    return true;
  }
  return state.ensureFrom(needed).then((ok) => {
    if (!ok) useToastStore.getState().addToast({ type: 'error', message: getUserErrorMessage(null, 'error.load') });
    return ok;
  });
});
