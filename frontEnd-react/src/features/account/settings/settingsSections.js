/**
 * Một cấu trúc nhóm cho cả hai cỡ màn, để điện thoại và máy tính không xếp mục khác nhau.
 *
 * - `choice`: trên điện thoại mục này mở bảng chọn nhanh (SettingsChoiceSheet) thay vì một trang.
 * - `only`: mục chỉ có ở một cỡ màn. Máy tính gộp ngôn ngữ, tiền và bàn phím vào một trang ('general');
 *   điện thoại tách thành từng hàng để thấy ngay giá trị đang dùng. Trang trí theo mùa cũng vậy:
 *   máy tính đặt ở cuối trang Giao diện, điện thoại có hàng riêng.
 * - `action`: không phải một trang trong Cài đặt ('guide' mở thẳng hướng dẫn).
 */
export const SETTINGS_GROUPS = [
  {
    id: 'account', labelKey: 'settings.account',
    items: [
      { id: 'profile', labelKey: 'settings.profile', icon: 'profile', only: 'desktop' },
      { id: 'security', labelKey: 'settings.signInSecurity', icon: 'security' },
      { id: 'data', labelKey: 'settings.dataBackup', icon: 'data' },
    ],
  },
  {
    id: 'app', labelKey: 'settings.application',
    items: [
      { id: 'general', labelKey: 'settings.languageCurrency', icon: 'general', only: 'desktop' },
      { id: 'appearance', labelKey: 'settings.appearance', icon: 'appearance', choice: 'theme' },
      { id: 'season', labelKey: 'settings.seasonDecor', icon: 'season', only: 'phone', choice: 'season' },
      { id: 'language', labelKey: 'settings.language', icon: 'general', only: 'phone', choice: 'language' },
      { id: 'currency', labelKey: 'settings.displayCurrency', icon: 'currency', only: 'phone', choice: 'currency' },
      { id: 'notifications', labelKey: 'notify.title', icon: 'notifications' },
      { id: 'keypad', labelKey: 'settings.moneyKeypad', icon: 'keypad', only: 'phone', choice: 'keypad' },
    ],
  },
  {
    id: 'support', labelKey: 'settings.support',
    items: [
      { id: 'guide', labelKey: 'settings.guide', icon: 'guide', action: 'guide' },
      { id: 'about', labelKey: 'settings.about', icon: 'about' },
    ],
  },
];

export const settingsGroupsFor = (device) => SETTINGS_GROUPS.map((group) => ({
  ...group, items: group.items.filter((item) => !item.only || item.only === device),
}));

const ALL_ITEMS = SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, groupLabelKey: group.labelKey })));

/** Tên trang và tên nhóm của một mục, cho thanh tiêu đề của hộp Cài đặt. */
export const findSettingsSection = (id) => ALL_ITEMS.find((item) => item.id === id);
