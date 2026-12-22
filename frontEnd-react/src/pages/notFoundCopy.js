const COPY = {
  vi: { title: 'Trang này không có trong ví.', home: 'Về Trang chủ', intro: 'Về trang giới thiệu', tab: 'Không tìm thấy trang – CaltDHy' },
  en: { title: 'This page isn’t in the wallet.', home: 'Go to Home', intro: 'Go to the start page', tab: 'Page not found – CaltDHy' },
  'zh-CN': { title: '钱包里没有这个页面。', home: '返回首页', intro: '返回介绍页', tab: '找不到页面 – CaltDHy' },
};

export const getNotFoundCopy = (lang) => COPY[lang] || COPY.vi;
