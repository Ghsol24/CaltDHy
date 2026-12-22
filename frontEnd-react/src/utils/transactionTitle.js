/**
 * Chữ HIỂN THỊ của một dòng giao dịch: tiền đi từ đâu tới đâu. Chỉ đổi lúc vẽ, không đổi dữ liệu.
 */
const COPY = {
  vi: {
    jar: (name) => `Hũ ${name}`, savingsJar: 'Hũ tiết kiệm',
    goneWallet: 'Ví đã xóa', noWallet: 'Không gắn ví',
  },
  en: {
    jar: (name) => `${name} jar`, savingsJar: 'Savings jar',
    goneWallet: 'Deleted account', noWallet: 'No account',
  },
  'zh-CN': {
    jar: (name) => `储蓄罐「${name}」`, savingsJar: '储蓄罐',
    goneWallet: '已删除的账户', noWallet: '未关联账户',
  },
};
export const getTransactionTitleCopy = (lang) => COPY[lang] || (String(lang).startsWith('zh') ? COPY['zh-CN'] : COPY.vi);

// Danh mục server đặt cho nạp/rút hũ. Xoá hũ thì server bỏ `jarId` của các dòng cũ (giữ
// `systemGenerated`), nên chỉ còn danh mục này cho biết đó là tiền của hũ.
const JAR_CATEGORIES = ['Chuyển vào hũ', 'Chuyển từ hũ'];

export const isJarTransaction = (tx) => Boolean(tx.jarId)
  || Boolean(tx.systemGenerated && tx.type === 'transfer' && JAR_CATEGORIES.includes(tx.category));

/**
 * Tên hai đầu của một giao dịch, dựng từ dữ liệu của các store (chỉ đọc).
 * `wallet(id, storedName)`: ví đã lưu trữ vẫn hiện tên thật; ví không còn hay dòng không gắn ví hiện
 * chữ trung tính, không giả làm "Tiền mặt". Ví chưa tải xong thì để trống.
 * `jarRoute(tx)`: [nơi đi, nơi đến] của một lần nạp/rút hũ, null nếu không phải của hũ.
 */
export function transactionParties({ wallets = [], archivedWallets = [], jars = [], lang = 'vi' }) {
  const copy = getTransactionTitleCopy(lang);
  const names = new Map([...wallets, ...archivedWallets].map((item) => [item.id, item.name]));
  const wallet = (id, storedName) => {
    if (id) return names.get(id) || storedName || (names.size ? copy.goneWallet : '');
    return storedName || copy.noWallet;
  };
  const jarName = (id) => {
    const name = id ? jars.find((jar) => jar.id === id)?.name : '';
    if (!name) return copy.savingsJar;
    // Hũ đã tự đặt tên "Hũ …" thì không lặp chữ.
    return /^hũ(\s|$)/i.test(name) ? name : copy.jar(name);
  };
  const jarRoute = (tx) => {
    if (!isJarTransaction(tx)) return null;
    const jar = jarName(tx.jarId);
    // Rút hũ chỉ có ví nhận; nạp hũ chỉ có ví nguồn.
    if (tx.type === 'income' || (!tx.walletId && tx.toWalletId)) return [jar, wallet(tx.toWalletId || tx.walletId)];
    return [wallet(tx.walletId), jar];
  };
  return { wallet, jarRoute };
}
