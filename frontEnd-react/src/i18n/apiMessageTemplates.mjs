// These are complete, reviewed business-message templates, not a blacklist of
// technical words. Variable parts are a category label, a formatted amount or a
// count; arbitrary exceptions and server text never pass through this boundary.
export const businessTemplates = [
  /^Hạn mức cho danh mục "[^"\r\n]{1,160}" (?:không hợp lệ\.|phải là số nguyên \(VNĐ không có phần thập phân\)\.|không được là số âm\.|vượt quá giới hạn tối đa cho phép \(100 tỷ VNĐ\)\.)$/u,
  /^The limit for category "[^"\r\n]{1,160}" (?:is invalid\.|must be a whole VND amount\.|cannot be negative\.|exceeds the maximum of 100 billion VND\.)$/u,
  /^分类“[^”\r\n]{1,160}”的限额(?:无效。|必须是 VND 整数。|不能为负数。|超过 1000 亿 VND 的上限。)$/u,
  /^Ví hiện đang có dư nợ \([\d.,\s₫VND-]+\)\. Vui lòng thanh toán hết dư nợ trước khi đóng ví\.$/u,
  /^Ví vẫn còn số dư \([\d.,\s₫VND-]+\)\. Vui lòng chọn ví nhận số dư trước khi đóng ví\.$/u,
  /^This wallet (?:has an outstanding balance \([\d.,\s₫VND-]+\)\. Pay it off before archiving the wallet\.|still has a balance \([\d.,\s₫VND-]+\)\. Choose a destination wallet before archiving it\.)$/u,
  /^此钱包(?:仍有欠款（[\d.,\s₫VND-]+）。归档前请先还清欠款。|仍有余额（[\d.,\s₫VND-]+）。归档前请选择接收余额的钱包。)$/u,
  /^Ví đang liên kết với \d+ khoản trả góp định kỳ\. Vui lòng chọn ví thanh toán thay thế\.$/u,
  /^This wallet is linked to \d+ recurring items\. Choose a replacement payment wallet\.$/u,
  /^此钱包关联 \d+ 个周期项目。请选择替代付款钱包。$/u,
];
