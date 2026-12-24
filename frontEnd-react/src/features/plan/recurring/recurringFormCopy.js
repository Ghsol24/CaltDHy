const copy = {
  vi: {
    expenseName: 'Tên khoản chi', incomeName: 'Tên khoản thu',
    expensePlaceholder: 'VD: Tiền nhà, Netflix', incomePlaceholder: 'VD: Lương, cho thuê nhà',
    amount: 'Số tiền mỗi kỳ', periods: 'Các kỳ tới', noPeriods: 'Không còn kỳ nào trước ngày kết thúc.',
    category: 'Danh mục', incomeCategory: 'Danh mục thu nhập', chooseCategory: 'Chọn danh mục',
    expenseWallet: 'Ví trừ tiền', incomeWallet: 'Ví nhận tiền', chooseWallet: 'Chọn ví',
    archivedWallet: 'Ví trước đây đã lưu trữ. Hãy chọn ví mới trước khi gia hạn khoản này.',
    repeat: 'Lặp lại', cycles: { monthly: 'Hàng tháng', quarterly: 'Hàng quý (3 tháng)', yearly: 'Hàng năm' },
    nextDue: 'Kỳ tới', hasEnd: 'Có kỳ hạn', endDate: 'Ngày kết thúc', endHint: 'Kỳ đến hạn đúng ngày này vẫn được tính.',
    note: 'Ghi chú', notePlaceholder: 'Thêm ghi chú',
  },
  en: {
    expenseName: 'Expense name', incomeName: 'Income name',
    expensePlaceholder: 'E.g. Rent, Netflix', incomePlaceholder: 'E.g. Salary, rental income',
    amount: 'Amount per period', periods: 'Upcoming periods', noPeriods: 'No periods left before the end date.',
    category: 'Category', incomeCategory: 'Income category', chooseCategory: 'Choose a category',
    expenseWallet: 'Payment wallet', incomeWallet: 'Receiving wallet', chooseWallet: 'Choose a wallet',
    archivedWallet: 'The previous wallet was archived. Choose a new wallet before extending this item.',
    repeat: 'Repeats', cycles: { monthly: 'Monthly', quarterly: 'Quarterly (3 months)', yearly: 'Yearly' },
    nextDue: 'Next due', hasEnd: 'Has an end date', endDate: 'End date', endHint: 'A payment due on this day is still included.',
    note: 'Note', notePlaceholder: 'Add a note',
  },
  'zh-CN': {
    expenseName: '支出名称', incomeName: '收入名称',
    expensePlaceholder: '例如：房租、Netflix', incomePlaceholder: '例如：工资、房租收入',
    amount: '每期金额', periods: '接下来的周期', noPeriods: '结束日期前已没有周期。',
    category: '分类', incomeCategory: '收入分类', chooseCategory: '选择分类',
    expenseWallet: '付款钱包', incomeWallet: '收款钱包', chooseWallet: '选择钱包',
    archivedWallet: '原钱包已归档。延长此项目前，请选择新的钱包。',
    repeat: '重复', cycles: { monthly: '每月', quarterly: '每季度（3 个月）', yearly: '每年' },
    nextDue: '下次到期', hasEnd: '有结束日期', endDate: '结束日期', endHint: '此日期到期的款项仍会计入。',
    note: '备注', notePlaceholder: '添加备注',
  },
};

export const getRecurringFormCopy = (lang) => copy[lang] || copy.vi;
