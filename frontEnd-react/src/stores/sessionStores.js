// Store giữ dữ liệu của một tài khoản (giao dịch, ví, hũ) tự đăng ký ở đây; đăng xuất thì đưa
// tất cả về trạng thái ban đầu. Nhờ vậy store đăng nhập không phải import các store đó, và chúng
// không bị kéo vào gói JS tải lần đầu (ngân sách 350 KiB) — chỉ tải cùng màn hình cần đến.
const stores = new Set();

export function registerSessionStore(store) {
  stores.add(store);
  return store;
}

export function resetSessionStores() {
  for (const store of stores) store.setState(store.getInitialState(), true);
}
