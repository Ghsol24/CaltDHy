const COPY = {
  vi: {
    title: 'Chưa kết nối được',
    offline: 'Máy đang không có mạng. Có mạng lại là CaltDHy tự vào tiếp.',
    server: 'Máy chủ chưa trả lời. CaltDHy sẽ tự thử lại.',
    waking: 'Máy chủ đang khởi động, có thể mất gần một phút. Bạn cứ để trang này mở.',
    retry: 'Thử lại', retrying: 'Đang thử lại…',
  },
  en: {
    title: 'Not connected yet',
    offline: 'This device is offline. CaltDHy will continue once you are back online.',
    server: 'The server has not answered. CaltDHy will keep trying.',
    waking: 'The server is starting up, which can take about a minute. Keep this page open.',
    retry: 'Try again', retrying: 'Trying again…',
  },
  'zh-CN': {
    title: '暂时无法连接',
    offline: '设备当前离线。网络恢复后，CaltDHy 会自动继续。',
    server: '服务器暂未响应，CaltDHy 会自动重试。',
    waking: '服务器正在启动，可能需要近一分钟。请保持此页面打开。',
    retry: '重试', retrying: '正在重试…',
  },
};

export const getConnectionCopy = (lang) => COPY[lang] || COPY.vi;
