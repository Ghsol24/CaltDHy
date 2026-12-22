'use strict';
// Serves the built frontend (frontEnd-react/dist) together with an in-memory
// fixture API, so UI checks can run in a browser without MongoDB or the real
// backend. Data is generated relative to the current month so it never ages.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'
};

const pad = (n) => String(n).padStart(2, '0');
// `now` (tuỳ chọn) ghim "hôm nay" của dữ liệu mẫu. Mặc định là thời điểm chạy, nên
// ngày giao dịch bị kẹp về hôm nay (pastDay) và kết quả đổi theo ngày trong tháng;
// test nào kiểm tra số liệu theo ngày nên truyền một ngày cố định (và ghim đồng hồ trang).
function monthDateAt(monthOffset, day, now = new Date()) {
  const base = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(Math.min(day, last))}`;
}

function buildFixtures({ now = new Date(), empty = false } = {}) {
  const monthDate = (monthOffset, day) => monthDateAt(monthOffset, day, now);
  // Keep fixture days in the past so "today" logic stays meaningful.
  const pastDay = (day) => Math.max(1, Math.min(day, now.getDate()));
  const wallets = [
    { _id: 'w-zalo', name: 'ZaloPay', type: 'ewallet', initialBalance: 1200000, isDefault: true },
    { _id: 'w-cash', name: 'Tiền mặt', type: 'cash', initialBalance: 300000 },
    { _id: 'w-momo', name: 'Momo(tg)', type: 'ewallet', initialBalance: 150000 },
    { _id: 'w-tcb', name: 'Techcombank (Định kỳ).', type: 'bank', initialBalance: 1500000 },
    { _id: 'w-bidv', name: 'BIDV(Hũ)', type: 'bank', initialBalance: 0 },
    { _id: 'w-mb', name: 'MBbank', type: 'bank', initialBalance: 2500000 }
  ];
  let seq = 0;
  const tx = (type, amount, category, day, walletId, desc, extra = {}) => ({
    _id: `t-${++seq}`, type, amount, category, date: monthDate(extra.monthOffset || 0, day), walletId, desc, ...extra
  });
  const transactions = [
    tx('income', 1500000, 'Gift & Bonus', pastDay(24), 'w-mb', 'ba mẹ gửi tiền sinh nhật'),
    tx('expense', 35000, 'Coffee', pastDay(26), 'w-zalo', 'cf'),
    tx('expense', 32000, 'Food & Dining', pastDay(26), 'w-zalo', 'cơm'),
    tx('expense', 67000, 'Food & Dining', pastDay(25), 'w-zalo', 'cơm'),
    tx('expense', 40000, 'Coffee', pastDay(25), 'w-zalo', 'cf'),
    tx('expense', 420000, 'Shopping', pastDay(20), 'w-momo', 'áo khoác'),
    tx('expense', 1108484, 'Shopping', pastDay(12), 'w-tcb', 'tai nghe'),
    tx('expense', 529000, 'Health & Beauty', pastDay(15), 'w-zalo', 'khám răng'),
    tx('expense', 1919224, 'Other Expense', pastDay(9), 'w-mb', 'linh tinh'),
    tx('expense', 698000, 'Coffee', pastDay(8), 'w-cash', 'cf tuần'),
    tx('transfer', 300000, 'Transfer', pastDay(26), 'w-mb', 'Chuyển tiền ví', { toWalletId: 'w-zalo' }),
    tx('income', 6000000, 'Salary', 5, 'w-mb', 'lương', { monthOffset: -1 }),
    tx('expense', 120000, 'Food & Dining', 18, 'w-zalo', 'ăn tối', { monthOffset: -1 })
  ];
  const iso = (offset, day) => `${monthDate(offset, day)}T09:00:00.000Z`;
  const jars = [
    {
      _id: 'j-health', name: 'Sức khoẻ', category: 'Mục tiêu chung', target: 7000000, current: 1500000,
      color: '#E2557A', createdAt: iso(0, 1),
      history: [{ _id: 'h1', type: 'deposit', amount: 1500000, reason: '', date: iso(0, pastDay(2)) }]
    },
    {
      _id: 'j-travel', name: 'Du Lịch (Tích trữ ở BIDV)', category: 'Mục tiêu chung', target: 5000000, current: 500000,
      color: '#3B82F6', createdAt: iso(0, 1),
      history: [
        { _id: 'h2', type: 'deposit', amount: 1000000, reason: '', date: iso(0, pastDay(11)) },
        { _id: 'h3', type: 'withdraw', amount: 765000, reason: '', date: iso(0, pastDay(19)) },
        { _id: 'h4', type: 'withdraw', amount: 5000, reason: '', date: iso(0, pastDay(19)) },
        { _id: 'h5', type: 'withdraw', amount: 100000, reason: '', date: iso(0, pastDay(19)) },
        { _id: 'h6', type: 'deposit', amount: 370000, reason: '', date: iso(0, pastDay(26)) }
      ]
    }
  ];
  const installments = [
    { _id: 'i1', name: 'Giữ xe định kỳ', category: 'Transportation', amount: 50000, cycle: 'monthly', nextDueDate: monthDate(1, 7) },
    { _id: 'i2', name: 'Góp đt', category: 'Shopping', amount: 917000, cycle: 'monthly', nextDueDate: monthDate(0, Math.min(now.getDate() + 2, 28)) },
    { _id: 'i3', name: 'Youtube Pre', category: 'Entertainment', amount: 54444, cycle: 'monthly', nextDueDate: monthDate(1, 13) },
    { _id: 'i4', name: 'Trả góp cái bàn', category: 'Shopping', amount: 180484, cycle: 'monthly', nextDueDate: monthDate(1, 24) }
  ];
  const budgets = {
    'Other Expense': 200000, Shopping: 300000, Coffee: 500000, 'Health & Beauty': 400000,
    'Food & Dining': 1500000, Transportation: 1000000
  };
  const user = {
    id: '64b7f0c2a1d3e4f5a6b7c8d9', name: 'Trần Gia Huy', email: 'fixture@example.com', avatar: '', emailVerified: true,
    preferences: { analyticsExcludeRecurring: false, cashFlow: { lastUsed: null, pinnedDefault: null }, sidebarPinnedGroups: ['group_plan', 'group_analytics'] }
  };
  // Sổ nợ: ngày tính lùi / tiến từ "hôm nay" để tình trạng hạn (quá hạn, sắp hạn) luôn đúng.
  // Có một người vừa cho vay vừa đi vay (Minh Quân), một người có hai khoản cùng chiều (Gia Bảo)
  // và một người đã xong (Khánh Linh).
  const dayAt = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  let paySeq = 0;
  const pay = (amount, offset, note = '') => ({ id: `p-${++paySeq}`, amount, date: dayAt(offset), note });
  const debt = (id, direction, person, amount, start, due, note, payments = []) => ({
    id, direction, person, amount, startDate: dayAt(start), dueDate: due === null ? null : dayAt(due), note, payments,
    createdAt: `${dayAt(start)}T08:00:00.000Z`
  });
  const debts = [
    debt('d1', 'lent', 'Minh Quân', 5000000, -46, -2, 'Vé máy bay Đà Nẵng',
      [pay(1500000, -29, 'Tiền mặt đợt 1'), pay(1500000, -12, 'Chuyển khoản Vietcombank')]),
    debt('d7', 'borrowed', 'Minh Quân', 800000, -20, null, 'Quân ứng tiền ăn nhóm'),
    debt('d2', 'lent', 'Gia Bảo', 10000000, -81, 20, 'Xoay vốn nhập hàng', [pay(5000000, -36, 'Trả một nửa đợt 1')]),
    debt('d8', 'lent', 'Gia Bảo', 1200000, -10, 40, 'Tiền điện thoại'),
    debt('d3', 'borrowed', 'Thu Hà', 3000000, -29, 3, 'Đặt cọc homestay', [pay(1000000, -15, 'Chuyển khoản đợt 1')]),
    debt('d4', 'borrowed', 'Anh Tuấn', 2200000, -20, 15, 'Sửa xe máy'),
    debt('d5', 'lent', 'Hoàng Nam', 500000, -8, null, 'Ứng tiền ăn trưa nhóm'),
    debt('d6', 'lent', 'Khánh Linh', 2000000, -117, -61, 'Học phí tiếng Anh', [pay(2000000, -66, 'Tất toán qua Techcombank')])
  ];
  // `empty`: tài khoản vừa đăng ký — chỉ có ví "Tiền mặt" 0 đ server tự tạo, chưa có gì khác
  // (dùng để xem thẻ "Bắt đầu trong 3 bước" ở Trang chủ).
  if (empty) {
    return {
      wallets: [{ _id: 'w-cash', name: 'Tiền mặt', type: 'cash', initialBalance: 0, isDefault: true }],
      transactions: [], jars: [], installments: [], budgets: {}, debts: [], user
    };
  }
  return { wallets, transactions, jars, installments, budgets, debts, user };
}

// Như toJSON của model Debt: thêm đã trả / còn lại / đã xong.
function fixtureDebt(debt) {
  const paid = debt.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const remaining = Math.max(0, debt.amount - paid);
  return { ...debt, paid, remaining, settled: remaining === 0 };
}

// Sổ nợ trong bộ nhớ: đủ để thử thêm / sửa / xoá khoản và lần trả trên trình duyệt.
function handleDebts(req, res, db, p, body) {
  const send = (status, data, message) => json(res, status, { success: status < 400, ...(message ? { message } : {}), ...(data ? { data } : {}) });
  let input = {};
  try { input = body ? JSON.parse(body) : {}; } catch { return send(400, null, 'Thông tin khoản nợ không hợp lệ.'); }
  if (p === '/api/debts') {
    if (req.method === 'GET') return send(200, db.debts.map(fixtureDebt));
    if (req.method === 'POST') {
      const created = {
        id: `d-${Date.now()}`, direction: input.direction === 'borrowed' ? 'borrowed' : 'lent',
        person: String(input.person || '').normalize('NFC').replace(/\s+/g, ' ').trim(), amount: Number(input.amount),
        startDate: input.startDate, dueDate: input.dueDate || null, note: input.note || '', payments: [],
        createdAt: new Date().toISOString()
      };
      db.debts.unshift(created);
      return send(201, fixtureDebt(created), 'Đã thêm khoản nợ.');
    }
  }
  const [, id, sub, paymentId] = p.match(/^\/api\/debts\/([^/]+)(?:\/(payments)(?:\/([^/]+))?)?$/) || [];
  const found = db.debts.find((item) => item.id === id);
  if (!found) return send(404, null, 'Không tìm thấy khoản nợ.');
  if (!sub && req.method === 'PUT') {
    for (const key of ['person', 'amount', 'startDate', 'dueDate', 'note']) if (input[key] !== undefined) found[key] = input[key];
    return send(200, fixtureDebt(found), 'Đã cập nhật khoản nợ.');
  }
  if (!sub && req.method === 'DELETE') {
    db.debts = db.debts.filter((item) => item !== found);
    return send(200, null, 'Đã xóa khoản nợ.');
  }
  if (sub && !paymentId && req.method === 'POST') {
    if (Number(input.amount) > fixtureDebt(found).remaining) return send(400, null, 'Số tiền trả vượt quá số còn nợ.');
    found.payments.push({ id: `p-${Date.now()}`, amount: Number(input.amount), date: input.date, note: input.note || '' });
    return send(201, fixtureDebt(found), 'Đã ghi lần trả.');
  }
  if (sub && paymentId && req.method === 'DELETE') {
    found.payments = found.payments.filter((payment) => payment.id !== paymentId);
    return send(200, fixtureDebt(found), 'Đã xóa lần trả.');
  }
  return send(404, null, 'Không tìm thấy khoản nợ.');
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// Như server thật: số dư mọi ví do server tính trên toàn bộ sổ giao dịch (client chỉ tải giao dịch
// theo khoảng tháng nên không tự cộng được).
function fixtureBalances(db) {
  const balances = Object.fromEntries(db.wallets.map((w) => [w._id || w.id, Number(w.initialBalance) || 0]));
  const add = (id, change) => { if (id && id in balances) balances[id] += change; };
  for (const t of db.transactions) {
    const amount = Number(t.amount) || 0, fee = Number(t.fee) || 0;
    if (t.type === 'income') add(t.walletId, amount);
    else if (t.type === 'expense') add(t.walletId, -amount - fee);
    else if (t.type === 'transfer') { add(t.walletId, -amount - fee); add(t.toWalletId, amount); }
  }
  return balances;
}

// Như GET /api/spending thật: lọc theo startDate/endDate, ?range=1 kèm phạm vi của cả sổ.
function fixtureTransactions(db, url) {
  const day = (t) => String(t.date || '').slice(0, 10);
  const from = url.searchParams.get('startDate'), to = url.searchParams.get('endDate');
  const data = db.transactions.filter((t) => (!from || day(t) >= from) && (!to || day(t) <= to));
  if (url.searchParams.get('range') !== '1') return { data };
  const days = db.transactions.map(day).filter(Boolean).sort();
  return { data, range: { earliestDate: days[0] || null, total: db.transactions.length,
    hasUserTransactions: db.transactions.some((t) => !t.systemGenerated) } };
}

function handleApi(req, res, db, body = '') {
  const url = new URL(req.url, 'http://local');
  const p = url.pathname;
  const ok = (data, extra = {}) => json(res, 200, { success: true, data, ...extra });
  if (p === '/api/auth/csrf') return json(res, 200, { success: true, csrfToken: 'fixture-csrf' });
  if (p === '/api/auth/registration') return json(res, 200, { success: true, inviteOnly: false });
  if (p === '/api/auth/oauth/providers') return ok([]);
  // `signedOut`: khách chưa có phiên, cho tới khi đăng ký hoặc đăng nhập (dùng để xem trọn đường vào app).
  if (db.signedOut && p === '/api/auth/session') return json(res, 401, { success: false, message: 'Chưa đăng nhập.' });
  if (p === '/api/auth/register' || p === '/api/auth/login') db.signedOut = false;
  if (p === '/api/auth/register') return json(res, 201, { success: true, user: db.user, csrfToken: 'fixture-csrf' });
  if (p === '/api/auth/session' || p === '/api/auth/profile' || p === '/api/auth/login') return json(res, 200, { success: true, user: db.user, csrfToken: 'fixture-csrf' });
  if (p === '/api/auth/preferences') {
    if (req.method === 'PUT' && body) {
      try {
        const patch = JSON.parse(body);
        if (patch && typeof patch === 'object') {
          db.user.preferences = {
            ...db.user.preferences,
            ...patch,
            ...(patch.cashFlow ? { cashFlow: { ...db.user.preferences.cashFlow, ...patch.cashFlow } } : {})
          };
        }
      } catch { /* ignore malformed test body */ }
    }
    return json(res, 200, { success: true, user: db.user, preferences: db.user.preferences });
  }
  if (p === '/api/auth/logout') return json(res, 200, { success: true });
  if (p === '/api/wallets' && req.method === 'GET') return ok(db.wallets, { history: [], balances: fixtureBalances(db) });
  if (p === '/api/wallets/balances' && req.method === 'GET') return ok(fixtureBalances(db));
  if (p === '/api/jars' && req.method === 'GET') return ok(db.jars);
  if (p === '/api/jars/installments' && req.method === 'GET') return ok(db.installments);
  if (p === '/api/jars' && req.method === 'POST') {
    const jar = { _id: `j-new-${db.jars.length + 1}`, current: 0, history: [], ...JSON.parse(body || '{}') };
    db.jars.unshift(jar);
    return json(res, 201, { success: true, data: jar });
  }
  const jarId = /^\/api\/jars\/([^/]+)$/.exec(p)?.[1];
  if (jarId && req.method === 'PUT') return ok(Object.assign(db.jars.find((jar) => jar._id === jarId) || {}, JSON.parse(body || '{}')));
  if (jarId && req.method === 'DELETE') {
    db.jars = db.jars.filter((jar) => jar._id !== jarId);
    return ok(null);
  }
  if (p === '/api/spending' && req.method === 'GET') {
    const { data, range } = fixtureTransactions(db, url);
    return ok(data, range ? { range } : {});
  }
  if (p === '/api/spending/budget') {
    if (req.method === 'PUT' && body) {
      // Như server thật: nhận cả { budgets: {...} } lẫn bảng hạn mức gửi thẳng.
      const payload = JSON.parse(body);
      db.budgets = Object.fromEntries(Object.entries(payload.budgets || payload).filter(([, limit]) => Number(limit) > 0));
      if (payload.budgets && payload.categories) {
        db.categories = payload.categories;
        return ok(db.budgets, { categories: db.categories });
      }
    }
    return ok(db.budgets);
  }
  if (p === '/api/spending/categories') {
    // Như server thật: chưa tự lập danh sách thì `configured: false`, giao diện gộp thêm bộ mặc định.
    if (req.method === 'PUT') db.categories = JSON.parse(body || '{}').categories || [];
    return ok(db.categories || [], { configured: Boolean(db.categories?.length) });
  }
  if (p === '/api/spending/expected-days') return ok([]);
  if (p === '/api/debts' || p.startsWith('/api/debts/')) return handleDebts(req, res, db, p, body);
  if (p === '/api/health') return json(res, 200, { ok: true });
  return ok(null);
}

// `welcome`: tài khoản vừa tạo, còn chờ màn Jerry chào. `signedOut`: bắt đầu ở trạng thái chưa đăng nhập.
async function startUiFixtureServer({ distDir = path.join(__dirname, '..', 'frontEnd-react', 'dist'), now, empty = false, welcome = false, signedOut = false } = {}) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`Missing build at ${distDir}. Run "npm run build --prefix frontEnd-react" first.`);
  }
  const fixtureNow = now ? new Date(now) : null;
  const db = buildFixtures({ now: fixtureNow || new Date(), empty: empty || welcome });
  if (welcome) db.user.preferences = { ...db.user.preferences, welcomePending: true };
  db.signedOut = signedOut;
  // "Hôm nay" (YYYY-MM-DD) theo cùng mốc với dữ liệu mẫu.
  const today = () => { const d = fixtureNow || new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => handleApi(req, res, db, body));
      return;
    }
    const clean = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    let file = path.normalize(path.join(distDir, clean));
    if (!file.startsWith(distDir)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, db, close: () => new Promise((resolve) => server.close(resolve)), today };
}

module.exports = { startUiFixtureServer, buildFixtures, monthDate: monthDateAt };
