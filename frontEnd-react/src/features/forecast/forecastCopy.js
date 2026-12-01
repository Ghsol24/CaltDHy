// Text for the month-end forecast card. Loaded with that lazy screen only.
const COPY = {
  vi: {
    title: 'Dự báo cuối tháng', projected: 'Số dư dự kiến cuối tháng', projectedHint: (pace, days) => `Theo tốc độ chi ${pace}/ngày trong ${days} ngày còn lại, cộng các khoản định kỳ sắp đến hạn.`,
    lastDay: 'Hôm nay là ngày cuối tháng, đây là số dư hiện tại.', negative: 'Với tốc độ này bạn có thể thiếu tiền trước cuối tháng.',
    savingsRate: 'Tỷ lệ tiết kiệm tháng này', savingsNoIncome: 'Chưa có thu nhập tháng này', savingsHint: (income, expense) => `Thu ${income}, chi ${expense}`,
    upcoming: 'Sắp đến hạn trong tháng', upcomingNone: 'Không còn khoản định kỳ nào', upcomingMany: (count, date) => `${count} khoản, gần nhất ${date}`, overspent: 'Chi vượt thu', goalsShow: 'Xem ước tính ngày hũ đạt mục tiêu',
    noData: 'Ghi vài khoản chi trong tháng để có dự báo.',
    goalEta: (date, monthly) => `Dự kiến ${date} (khoảng ${monthly}/tháng)`, goalLate: 'Trễ hơn hạn đã đặt', goalStalled: 'Chưa đủ dữ liệu nạp gần đây để ước tính',
    goalDone: 'Đã đạt mục tiêu', expectedNote: 'Những ngày bạn đã đánh dấu “chi lớn có dự tính” không tính vào tốc độ chi.'
  },
  en: {
    title: 'Month-end forecast', projected: 'Projected month-end balance', projectedHint: (pace, days) => `At ${pace}/day for the ${days} days left, plus recurring items still due.`,
    lastDay: 'Today is the last day of the month; this is your current balance.', negative: 'At this pace you may run short before the month ends.',
    savingsRate: 'Savings rate this month', savingsNoIncome: 'No income recorded this month', savingsHint: (income, expense) => `In ${income}, out ${expense}`,
    upcoming: 'Still due this month', upcomingNone: 'No recurring items left', upcomingMany: (count, date) => `${count} items, next on ${date}`, overspent: 'Spent more than earned', goalsShow: 'See when your jars should reach their goals',
    noData: 'Record a few expenses this month to see a forecast.',
    goalEta: (date, monthly) => `Around ${date} (about ${monthly}/month)`, goalLate: 'Later than your target date', goalStalled: 'Not enough recent deposits to estimate',
    goalDone: 'Goal reached', expectedNote: 'Days you marked as expected high-spend days are left out of the pace.'
  },
  'zh-CN': {
    title: '月末预测', projected: '预计月末余额', projectedHint: (pace, days) => `按每天 ${pace} 的支出速度计算剩余 ${days} 天，并计入即将到期的周期项目。`,
    lastDay: '今天是本月最后一天，这是当前余额。', negative: '按此速度，月底前可能出现资金不足。',
    savingsRate: '本月储蓄率', savingsNoIncome: '本月尚无收入', savingsHint: (income, expense) => `收入 ${income}，支出 ${expense}`,
    upcoming: '本月即将到期', upcomingNone: '没有待处理的周期项目', upcomingMany: (count, date) => `${count} 项，最近一项 ${date}`, overspent: '支出超过收入', goalsShow: '查看储蓄罐预计达成时间',
    noData: '本月记录几笔支出后即可查看预测。',
    goalEta: (date, monthly) => `预计 ${date}（约每月 ${monthly}）`, goalLate: '晚于设定的期限', goalStalled: '近期存入数据不足，无法估算',
    goalDone: '已达成目标', expectedNote: '您标记为“预期大额支出”的日期不计入支出速度。'
  }
};
export const getForecastCopy = (lang) => COPY[lang] || (String(lang).startsWith('zh') ? COPY['zh-CN'] : COPY.vi);
