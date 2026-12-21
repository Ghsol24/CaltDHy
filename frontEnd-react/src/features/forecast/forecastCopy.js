// Chữ trên tờ giấy dự báo ở Trang chủ. Chỉ tải cùng màn đó.
const COPY = {
  vi: {
    kicker: 'Từ giờ tới cuối tháng', kickerScheduled: 'Sau khoản định kỳ tháng này', kickerLast: 'Hôm nay là ngày cuối tháng',
    enoughUntil: (date) => `Đủ tiền tới khoảng ${date}`, left: (amount) => `Còn khoảng ${amount}`, leftExact: (amount) => `Còn ${amount}`,
    leftLast: (amount) => `Còn lại ${amount}`, out: 'Tiền có thể chi đã hết', empty: 'Chưa đủ dữ liệu để ước tính',
    today: 'Hôm nay', recentPace: 'Gần đây chi', safePace: (date) => `Vừa đủ tới ${date}`, perDay: (amount) => `${amount}/ngày`,
    okNote: (amount) => `Theo mức chi gần đây, ${amount}/ngày, đã trừ khoản định kỳ.`,
    okNoteNoItems: (amount) => `Theo mức chi gần đây, ${amount}/ngày.`,
    earlyNote: (day) => `Từ ngày ${day}, đường này sẽ tính thêm mức chi hằng ngày của bạn.`,
    emptyNote: 'Ghi vài khoản chi để thấy tiền còn đủ tới ngày nào.',
    scheduledOver: 'Khoản định kỳ sắp tới nhiều hơn số tiền đang có.',
    outNote: 'Khi có thu nhập mới, đường này sẽ tính lại.',
    lastNote: (income, expense) => `Tháng này thu ${income}, chi ${expense}.`,
    oneItem: (name, date, amount) => `${date} · ${name} · ${amount}`,
    manyItems: (count, date) => `${count} khoản định kỳ, gần nhất ${date}`,
    overdue: (count) => `${count} khoản định kỳ đã tới hạn, chưa xác nhận`,
    chart: (now, date, end) => `Đường tiền: hôm nay ${now}, tới ${date} còn ${end}`
  },
  en: {
    kicker: 'From now to month end', kickerScheduled: 'After this month’s recurring items', kickerLast: 'Today is the last day of the month',
    enoughUntil: (date) => `Enough until about ${date}`, left: (amount) => `About ${amount} left`, leftExact: (amount) => `${amount} left`,
    leftLast: (amount) => `${amount} left`, out: 'Nothing left to spend', empty: 'Not enough data to estimate yet',
    today: 'Today', recentPace: 'Recent spending', safePace: (date) => `To last until ${date}`, perDay: (amount) => `${amount}/day`,
    okNote: (amount) => `At your recent pace of ${amount}/day, after recurring items.`,
    okNoteNoItems: (amount) => `At your recent pace of ${amount}/day.`,
    earlyNote: (day) => `From day ${day}, this line will also include your daily spending.`,
    emptyNote: 'Record a few expenses to see how long your money lasts.',
    scheduledOver: 'Upcoming recurring items are more than what you have.',
    outNote: 'This line is worked out again when new income comes in.',
    lastNote: (income, expense) => `This month: ${income} in, ${expense} out.`,
    oneItem: (name, date, amount) => `${date} · ${name} · ${amount}`,
    manyItems: (count, date) => `${count} recurring items, next on ${date}`,
    overdue: (count) => `${count} recurring item${count === 1 ? '' : 's'} due and not confirmed`,
    chart: (now, date, end) => `Money line: ${now} today, ${end} by ${date}`
  },
  'zh-CN': {
    kicker: '从现在到月底', kickerScheduled: '扣除本月周期项目后', kickerLast: '今天是本月最后一天',
    enoughUntil: (date) => `大约够用到${date}`, left: (amount) => `约剩 ${amount}`, leftExact: (amount) => `剩余 ${amount}`,
    leftLast: (amount) => `剩余 ${amount}`, out: '可用金额已用完', empty: '数据不足，暂无法估算',
    today: '今天', recentPace: '近期支出', safePace: (date) => `刚好够到${date}`, perDay: (amount) => `${amount}/天`,
    okNote: (amount) => `按近期每天 ${amount} 的支出计算，已扣除周期项目。`,
    okNoteNoItems: (amount) => `按近期每天 ${amount} 的支出计算。`,
    earlyNote: (day) => `从 ${day} 日起，这条线会计入您的日常支出。`,
    emptyNote: '记录几笔支出，就能看到钱够用到哪天。',
    scheduledOver: '即将到期的周期项目超过了现有金额。',
    outNote: '有新收入后，这条线会重新计算。',
    lastNote: (income, expense) => `本月收入 ${income}，支出 ${expense}。`,
    oneItem: (name, date, amount) => `${date} · ${name} · ${amount}`,
    manyItems: (count, date) => `${count} 个周期项目，最近一项 ${date}`,
    overdue: (count) => `${count} 个周期项目已到期，尚未确认`,
    chart: (now, date, end) => `资金走势：今天 ${now}，到${date}剩 ${end}`
  }
};
export const getForecastCopy = (lang) => COPY[lang] || (String(lang).startsWith('zh') ? COPY['zh-CN'] : COPY.vi);
