// Chữ của bố cục máy tính "Phương án 3" (đợt 13: số tiền lớn + danh sách nhóm). Nằm cạnh form (tải
// theo nhu cầu) thay vì trong từ điển chung để ngân sách JavaScript khởi đầu không đổi.
const COPY = {
  vi: {
    rowCategory: 'Danh mục', rowIncomeSource: 'Nguồn thu',
    rowWallet: 'Tài khoản', rowIncomeWallet: 'Nhận vào ví',
    rowDate: 'Ngày', rowNote: 'Ghi chú', notePlaceholder: 'Thêm ghi chú',
    quickCategories: 'Danh mục hay dùng', quickDays: 'Chọn nhanh ngày',
    searchIn: (count) => `Tìm trong ${count} danh mục…`,
    balanceAfter: ({ wallet, amount }) => `Sau khi nạp · ${wallet} đạt ${amount}`,
    balanceNow: ({ wallet, amount }) => `Nhận vào ${wallet} · số dư ${amount}`,
    saveIncome: 'Lưu thu nhập', saveChanges: 'Lưu thay đổi',
    chooseCategory: 'Chọn danh mục', noCategories: 'Chưa có danh mục',
    nextCategories: 'Thường đi cùng ngày',
    keepAdding: 'Thêm tiếp', keepAddingRow: 'Thêm tiếp sau khi lưu',
    keepAddingHint: 'Giữ ngày và ví cho khoản kế tiếp',
    runSaved: (count) => `Đã lưu ${count} khoản`,
    // Số tiền đứng trước để màn hẹp có cắt "…" thì vẫn thấy khoản vừa lưu.
    runLast: ({ category, amount, date }) => `${amount} ${category} · ${date}`,
    runUndone: 'Đã hoàn tác khoản vừa lưu',
    runSummary: (count) => `Đã thêm ${count} giao dịch.`,
    draftRestored: 'Đã giữ lại khoản bạn đang nhập dở. Kiểm tra rồi bấm Lưu.',
    conflict: 'Giao dịch vừa được sửa ở nơi khác.', viewLatest: 'Xem bản mới',
    conflictGone: 'Khoản này không còn trong sổ đã tải. Đóng rồi kiểm tra Lịch sử.'
  },
  en: {
    rowCategory: 'Category', rowIncomeSource: 'Source',
    rowWallet: 'Account', rowIncomeWallet: 'Into',
    rowDate: 'Date', rowNote: 'Note', notePlaceholder: 'Add a note',
    quickCategories: 'Frequent categories', quickDays: 'Quick dates',
    searchIn: (count) => `Search ${count} categories…`,
    balanceAfter: ({ wallet, amount }) => `After this · ${wallet} reaches ${amount}`,
    balanceNow: ({ wallet, amount }) => `Into ${wallet} · balance ${amount}`,
    saveIncome: 'Save income', saveChanges: 'Save changes',
    chooseCategory: 'Choose a category', noCategories: 'No categories yet',
    nextCategories: 'Often on the same day',
    keepAdding: 'Add another', keepAddingRow: 'Keep adding after saving',
    keepAddingHint: 'Keeps the date and account for the next entry',
    runSaved: (count) => `${count} saved`,
    runLast: ({ category, amount, date }) => `${amount} ${category} · ${date}`,
    runUndone: 'Last entry undone',
    runSummary: (count) => (count === 1 ? 'Added 1 transaction.' : `Added ${count} transactions.`),
    draftRestored: 'We kept the entry you were typing. Check it, then save.',
    conflict: 'This entry was just edited somewhere else.', viewLatest: 'See latest',
    conflictGone: 'This entry is no longer in the loaded list. Close this and check History.'
  },
  'zh-CN': {
    rowCategory: '分类', rowIncomeSource: '来源',
    rowWallet: '账户', rowIncomeWallet: '存入',
    rowDate: '日期', rowNote: '备注', notePlaceholder: '添加备注',
    quickCategories: '常用分类', quickDays: '快速选择日期',
    searchIn: (count) => `在 ${count} 个分类中搜索…`,
    balanceAfter: ({ wallet, amount }) => `存入后 · ${wallet} 余额 ${amount}`,
    balanceNow: ({ wallet, amount }) => `存入 ${wallet} · 余额 ${amount}`,
    saveIncome: '保存收入', saveChanges: '保存更改',
    chooseCategory: '选择分类', noCategories: '暂无分类',
    nextCategories: '常在同一天记录',
    keepAdding: '继续添加', keepAddingRow: '保存后继续添加',
    keepAddingHint: '为下一笔保留日期和账户',
    runSaved: (count) => `已保存 ${count} 笔`,
    runLast: ({ category, amount, date }) => `${amount} ${category} · ${date}`,
    runUndone: '已撤销上一笔',
    runSummary: (count) => `已添加 ${count} 笔交易。`,
    draftRestored: '已保留你刚才未保存的记录，请核对后保存。',
    conflict: '该记录刚在别处被修改。', viewLatest: '查看最新版',
    conflictGone: '已加载的记录中找不到这一条。请关闭后到历史记录中查看。'
  }
};

export const getTransactionFormCopy = (lang) => COPY[lang] || (String(lang).startsWith('zh') ? COPY['zh-CN'] : COPY.vi);
