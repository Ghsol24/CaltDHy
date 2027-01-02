// BẢN GỐC: backEnd/server/i18n/apiMessages.mjs. Bản ở frontEnd-react/src/i18n/ là bản chép y hệt, đừng sửa ở đó.
// Sửa bản gốc xong thì chạy `npm run sync:messages`; tests/release-guards.cjs báo lỗi nếu hai bản lệch nhau.
//
// Explicitly reviewed public messages. Keys also support older API responses.
// Raw exceptions must never be added to this catalog.
export const apiMessages = {
  "Không thể hoàn thành yêu cầu.": [
    "Không thể hoàn thành yêu cầu.",
    "Unable to complete the request.",
    "无法完成请求。"
  ],
  "Không thể hoàn thành yêu cầu. Vui lòng thử lại.": [
    "Không thể hoàn thành yêu cầu. Vui lòng thử lại.",
    "Unable to complete the request. Please try again.",
    "无法完成请求，请重试。"
  ],
  "Dữ liệu không hợp lệ.": [
    "Dữ liệu không hợp lệ.",
    "Invalid data.",
    "数据无效。"
  ],
  "Dữ liệu yêu cầu không hợp lệ.": [
    "Dữ liệu yêu cầu không hợp lệ.",
    "Invalid request data.",
    "请求数据无效。"
  ],
  "Ngày không hợp lệ.": [
    "Ngày không hợp lệ.",
    "Invalid date.",
    "日期无效。"
  ],
  "Ngày kết thúc không hợp lệ.": [
    "Ngày kết thúc không hợp lệ.",
    "Invalid end date.",
    "结束日期无效。"
  ],
  "Ngày kết thúc phải từ ngày đến hạn đầu tiên trở đi.": [
    "Ngày kết thúc phải từ ngày đến hạn đầu tiên trở đi.",
    "The end date must be on or after the first due date.",
    "结束日期不得早于首次到期日。"
  ],
  "Ngày kết thúc không được trước kỳ đã thanh toán.": [
    "Ngày kết thúc không được trước kỳ đã thanh toán.",
    "The end date cannot be before a paid period.",
    "结束日期不得早于已付款期。"
  ],
  "Khoản định kỳ đã hết hạn.": [
    "Khoản định kỳ đã hết hạn.",
    "This recurring item has ended.",
    "此周期项目已结束。"
  ],
  "Cần chọn ví đang hoạt động khi mở lại khoản định kỳ.": [
    "Cần chọn ví đang hoạt động khi mở lại khoản định kỳ.",
    "Choose an active wallet when resuming this recurring item.",
    "重新启用此周期项目时，请选择一个有效钱包。"
  ],
  "Định dạng ngày không hợp lệ (YYYY-MM-DD).": [
    "Ngày đã chọn không hợp lệ. Vui lòng chọn lại.",
    "The selected date is invalid. Please choose another date.",
    "所选日期无效，请重新选择。"
  ],
  "Vui lòng điền đầy đủ thông tin bắt buộc.": [
    "Vui lòng điền đầy đủ thông tin bắt buộc.",
    "Complete all required fields.",
    "请填写所有必填信息。"
  ],
  "Vui lòng điền đầy đủ các thông tin bắt buộc.": [
    "Vui lòng điền đầy đủ các thông tin bắt buộc.",
    "Complete all required fields.",
    "请填写所有必填信息。"
  ],
  "Số tiền phải là số nguyên lớn hơn 0.": [
    "Số tiền phải là số nguyên lớn hơn 0.",
    "The amount must be a whole number greater than zero.",
    "金额必须是大于零的整数。"
  ],
  "Số tiền phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).": [
    "Số tiền phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).",
    "The amount must be a whole VND value greater than zero.",
    "金额必须是大于零的 VND 整数。"
  ],
  "Số tiền phải là số nguyên VNĐ trong miền chính xác.": [
    "Vui lòng nhập số tiền VNĐ hợp lệ, không có phần thập phân và trong giới hạn cho phép.",
    "Enter a valid whole VND amount within the supported limit.",
    "请输入有效且在支持范围内的 VND 整数金额。"
  ],
  "Loại khoản định kỳ không hợp lệ.": [
    "Loại khoản định kỳ không hợp lệ.",
    "Invalid recurring item type.",
    "周期项目类型无效。"
  ],
  "Không thể đổi loại của khoản định kỳ đã tạo.": [
    "Không thể đổi loại của khoản định kỳ đã tạo.",
    "The type of an existing recurring item cannot be changed.",
    "无法更改已创建周期项目的类型。"
  ],
  "Đã đánh dấu đã nhận và ghi nhận thu nhập!": [
    "Đã đánh dấu đã nhận và ghi nhận thu nhập!",
    "Marked as received and income recorded.",
    "已标记收款并记录收入。"
  ],
  "Cần chọn ví để nhập giao dịch.": [
    "Cần chọn ví để nhập giao dịch.",
    "Choose a wallet to import transactions into.",
    "请选择要导入交易的钱包。"
  ],
  "Mỗi lần nhập cần từ 1 đến 500 giao dịch.": [
    "Mỗi lần nhập cần từ 1 đến 500 giao dịch.",
    "Each import needs between 1 and 500 transactions.",
    "每次导入需包含 1 至 500 笔交易。"
  ],
  "File có dòng không hợp lệ nên chưa nhập giao dịch nào.": [
    "File có dòng không hợp lệ nên chưa nhập giao dịch nào.",
    "The file has invalid rows, so nothing was imported.",
    "文件包含无效行，因此未导入任何交易。"
  ],
  "Đã nhập giao dịch từ file.": [
    "Đã nhập giao dịch từ file.",
    "Transactions imported from the file.",
    "已从文件导入交易。"
  ],
  "Lỗi khi nhập giao dịch.": [
    "Lỗi khi nhập giao dịch.",
    "Unable to import the transactions.",
    "无法导入交易。"
  ],
  "Ví đã chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.": [
    "Ví đã chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.",
    "The selected wallet does not exist or does not belong to you.",
    "所选钱包不存在或不属于您。"
  ],
  "Liên kết quản lý email không hợp lệ.": [
    "Liên kết quản lý email không hợp lệ.",
    "This email settings link is not valid.",
    "此邮件设置链接无效。"
  ],
  "Đã cập nhật lựa chọn email nhắc.": [
    "Đã cập nhật lựa chọn email nhắc.",
    "Your reminder email choice has been saved.",
    "已保存您的提醒邮件设置。"
  ],
  "Thông báo đẩy chưa được cấu hình.": [
    "Thông báo đẩy chưa được cấu hình.",
    "Push notifications are not set up on this server.",
    "此服务器尚未配置推送通知。"
  ],
  "Thiết bị đăng ký thông báo không hợp lệ.": [
    "Thiết bị đăng ký thông báo không hợp lệ.",
    "This device could not be registered for notifications.",
    "此设备无法注册通知。"
  ],
  "Chu kỳ không hợp lệ.": [
    "Chu kỳ không hợp lệ.",
    "Invalid recurrence cycle.",
    "周期无效。"
  ],
  "Danh mục không hợp lệ.": [
    "Danh mục không hợp lệ.",
    "Invalid category.",
    "分类无效。"
  ],
  "Tên không được để trống.": [
    "Tên không được để trống.",
    "Name is required.",
    "名称不能为空。"
  ],
  "API không tồn tại.": [
    "Chức năng này hiện không khả dụng. Vui lòng tải lại trang.",
    "This feature is currently unavailable. Reload the page.",
    "此功能暂时不可用，请重新加载页面。"
  ],
  "Không tìm thấy tài nguyên.": [
    "Không tìm thấy tài nguyên.",
    "Resource not found.",
    "未找到资源。"
  ],
  "Đường dẫn không hợp lệ.": [
    "Đường dẫn không hợp lệ.",
    "Invalid path.",
    "路径无效。"
  ],
  "Quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.": [
    "Quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.",
    "Too many requests. Try again in 15 minutes.",
    "请求过多，请在 15 分钟后重试。"
  ],
  "Chưa có tỷ giá tham chiếu. Vui lòng thử lại sau.": [
    "Chưa có tỷ giá tham chiếu. Vui lòng thử lại sau.",
    "No reference exchange rate is available yet. Please try again later.",
    "暂无参考汇率，请稍后重试。"
  ],
  "Dịch vụ dữ liệu chưa sẵn sàng. Vui lòng thử lại sau.": [
    "Dịch vụ dữ liệu chưa sẵn sàng. Vui lòng thử lại sau.",
    "The data service is not ready. Please try again later.",
    "数据服务尚未就绪，请稍后重试。"
  ],
  "Dịch vụ xác thực chưa sẵn sàng. Vui lòng thử lại.": [
    "Dịch vụ xác thực chưa sẵn sàng. Vui lòng thử lại.",
    "The authentication service is not ready. Please try again.",
    "身份验证服务尚未就绪，请重试。"
  ],
  "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.": [
    "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.",
    "Your session is invalid or has expired. Sign in again.",
    "登录会话无效或已过期，请重新登录。"
  ],
  "Phiên xác thực yêu cầu đã thay đổi. Vui lòng thử lại.": [
    "Phiên làm việc đã thay đổi. Vui lòng thử lại.",
    "Your session has changed. Please try again.",
    "会话已更改，请重试。"
  ],
  "Giao dịch chưa được xác nhận. Hãy thử lại với cùng mã yêu cầu.": [
    "Chưa xác nhận được kết quả giao dịch. Hãy kiểm tra kết nối và thử lại.",
    "The transaction result could not be confirmed. Check your connection and try again.",
    "尚无法确认交易结果，请检查网络连接后重试。"
  ],
  "Số dư ví không đủ hoặc vượt hạn mức tín dụng.": [
    "Số dư ví không đủ hoặc vượt hạn mức tín dụng.",
    "The wallet balance is insufficient or exceeds its credit limit.",
    "钱包余额不足或已超出信用额度。"
  ],
  "Số dư hũ không hợp lệ.": [
    "Số dư hũ không hợp lệ.",
    "The jar balance is invalid.",
    "储蓄罐余额无效。"
  ],
  "Tổng tài sản vượt miền số nguyên chính xác.": [
    "Tổng tài sản vượt giới hạn ứng dụng có thể xử lý. Vui lòng kiểm tra lại số tiền.",
    "Total assets exceed the supported limit. Please check the amounts.",
    "总资产超出应用支持范围，请检查金额。"
  ],
  "Dữ liệu liên kết không tồn tại hoặc không thuộc tài khoản.": [
    "Dữ liệu liên kết không tồn tại hoặc không thuộc tài khoản.",
    "Linked data does not exist or does not belong to this account.",
    "关联数据不存在或不属于此账户。"
  ],
  "ID liên kết không hợp lệ.": [
    "Thông tin đã chọn không còn khả dụng. Vui lòng chọn lại.",
    "The selected information is no longer available. Please choose again.",
    "所选信息已不可用，请重新选择。"
  ],
  "Thông tin tài khoản đã được sử dụng.": [
    "Thông tin tài khoản đã được sử dụng.",
    "These account details are already in use.",
    "该账户信息已被使用。"
  ],
  "Tên/email không hợp lệ. Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte.": [
    "Vui lòng kiểm tra thông tin đã nhập. Mật khẩu cần ít nhất 12 ký tự; nếu mật khẩu quá dài, hãy rút ngắn rồi thử lại.",
    "Please check your details. Use at least 12 password characters; if the password is too long, shorten it and try again.",
    "请检查输入的信息。密码至少需要 12 个字符；如果密码过长，请缩短后重试。"
  ],
  "Đăng ký thành công!": [
    "Đăng ký thành công!",
    "Account created successfully.",
    "注册成功！"
  ],
  "Cần liên kết mời hợp lệ để tạo tài khoản.": [
    "Cần liên kết mời hợp lệ để tạo tài khoản.",
    "A valid invitation link is required to create an account.",
    "创建账户需要有效的邀请链接。"
  ],
  "Liên kết mời không hợp lệ hoặc đã hết hạn.": [
    "Liên kết mời không hợp lệ hoặc đã hết hạn.",
    "The invitation link is invalid or has expired.",
    "邀请链接无效或已过期。"
  ],
  "Chức năng gửi email chưa sẵn sàng. Vui lòng liên hệ chủ ứng dụng.": [
    "Chức năng gửi email chưa sẵn sàng. Vui lòng liên hệ chủ ứng dụng.",
    "Email is not available yet. Please contact the app owner.",
    "邮件功能尚未就绪，请联系应用所有者。"
  ],
  "Hệ thống gửi email đang gặp sự cố nên chưa gửi được liên kết. Vui lòng thử lại sau.": [
    "Hệ thống gửi email đang gặp sự cố nên chưa gửi được liên kết. Vui lòng thử lại sau.",
    "Our email service is having a problem, so the link was not sent. Please try again later.",
    "邮件服务出现问题，链接未能发送。请稍后重试。"
  ],
  "Email hoặc mật khẩu không hợp lệ.": [
    "Email hoặc mật khẩu không hợp lệ.",
    "Invalid email or password.",
    "邮箱或密码无效。"
  ],
  "Email hoặc mật khẩu không đúng.": [
    "Email hoặc mật khẩu không đúng.",
    "Incorrect email or password.",
    "邮箱或密码错误。"
  ],
  "Đăng nhập thành công!": [
    "Đăng nhập thành công!",
    "Signed in successfully.",
    "登录成功！"
  ],
  "Liên kết xác minh không hợp lệ.": [
    "Liên kết xác minh không hợp lệ.",
    "Invalid verification link.",
    "验证链接无效。"
  ],
  "Liên kết không hợp lệ hoặc đã hết hạn.": [
    "Liên kết không hợp lệ hoặc đã hết hạn.",
    "The link is invalid or has expired.",
    "链接无效或已过期。"
  ],
  "Email đã được xác minh.": [
    "Email đã được xác minh.",
    "Email verified.",
    "邮箱已验证。"
  ],
  "Nếu email phù hợp, hệ thống sẽ xử lý yêu cầu gửi liên kết.": [
    "Nếu email phù hợp, hệ thống sẽ xử lý yêu cầu gửi liên kết.",
    "If the email matches an account, a link request will be processed.",
    "如果邮箱与账户匹配，系统将处理链接请求。"
  ],
  "Thông tin không hợp lệ. Mật khẩu cần 12 ký tự, tối đa 72 byte.": [
    "Vui lòng kiểm tra thông tin đã nhập. Mật khẩu cần ít nhất 12 ký tự; nếu mật khẩu quá dài, hãy rút ngắn rồi thử lại.",
    "Please check your details. Use at least 12 password characters; if the password is too long, shorten it and try again.",
    "请检查输入的信息。密码至少需要 12 个字符；如果密码过长，请缩短后重试。"
  ],
  "Đã đặt lại mật khẩu. Vui lòng đăng nhập lại.": [
    "Đã đặt lại mật khẩu. Vui lòng đăng nhập lại.",
    "Password reset. Please sign in again.",
    "密码已重置，请重新登录。"
  ],
  "Thông tin tài khoản không hợp lệ.": [
    "Thông tin tài khoản không hợp lệ.",
    "Invalid account information.",
    "账户信息无效。"
  ],
  "Tùy chọn tài khoản không hợp lệ.": [
    "Tùy chọn tài khoản không hợp lệ.",
    "Invalid account preference.",
    "账户偏好设置无效。"
  ],
  "Kích thước ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 1MB.": [
    "Kích thước ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 1MB.",
    "The image is too large. Choose an image under 1 MB.",
    "图片过大，请选择小于 1 MB 的图片。"
  ],
  "Cập nhật tài khoản thành công!": [
    "Cập nhật tài khoản thành công!",
    "Account updated successfully.",
    "账户更新成功！"
  ],
  "Không tìm thấy ví.": [
    "Không tìm thấy ví.",
    "Wallet not found.",
    "未找到钱包。"
  ],
  "ID ví không hợp lệ.": [
    "Không thể mở ví đã chọn. Vui lòng tải lại danh sách.",
    "Could not open the selected wallet. Please reload the list.",
    "无法打开所选钱包，请重新加载列表。"
  ],
  "Tên ví không được để trống.": [
    "Tên ví không được để trống.",
    "Wallet name is required.",
    "钱包名称不能为空。"
  ],
  "Tạo ví mới thành công!": [
    "Tạo ví mới thành công!",
    "Wallet created successfully.",
    "钱包创建成功！"
  ],
  "Cập nhật ví thành công!": [
    "Cập nhật ví thành công!",
    "Wallet updated successfully.",
    "钱包更新成功！"
  ],
  "Lỗi khi lấy danh sách ví.": [
    "Lỗi khi lấy danh sách ví.",
    "Unable to load wallets.",
    "无法加载钱包列表。"
  ],
  "Lỗi khi tạo ví mới.": [
    "Lỗi khi tạo ví mới.",
    "Unable to create the wallet.",
    "无法创建钱包。"
  ],
  "Lỗi khi cập nhật ví.": [
    "Lỗi khi cập nhật ví.",
    "Unable to update the wallet.",
    "无法更新钱包。"
  ],
  "Lỗi khi xóa ví.": [
    "Lỗi khi xóa ví.",
    "Unable to delete the wallet.",
    "无法删除钱包。"
  ],
  "Lỗi khi đóng ví.": [
    "Lỗi khi đóng ví.",
    "Unable to archive the wallet.",
    "无法归档钱包。"
  ],
  "Lỗi khi mở lại ví.": [
    "Lỗi khi mở lại ví.",
    "Unable to reopen the wallet.",
    "无法重新打开钱包。"
  ],
  "Bạn không thể xóa ví duy nhất còn lại.": [
    "Bạn không thể xóa ví duy nhất còn lại.",
    "You cannot delete the only remaining wallet.",
    "不能删除唯一剩余的钱包。"
  ],
  "Không thể đóng ví mặc định. Vui lòng chọn một ví khác làm mặc định trước.": [
    "Không thể đóng ví mặc định. Vui lòng chọn một ví khác làm mặc định trước.",
    "The default wallet cannot be archived. Choose another default wallet first.",
    "无法归档默认钱包，请先选择另一个默认钱包。"
  ],
  "Bạn không thể đóng ví hoạt động duy nhất còn lại.": [
    "Bạn không thể đóng ví hoạt động duy nhất còn lại.",
    "You cannot archive the only active wallet.",
    "不能归档唯一仍在使用的钱包。"
  ],
  "Không tìm thấy hũ.": [
    "Không tìm thấy hũ.",
    "Jar not found.",
    "未找到储蓄罐。"
  ],
  "ID hũ không hợp lệ.": [
    "Không thể mở hũ đã chọn. Vui lòng tải lại danh sách.",
    "Could not open the selected jar. Please reload the list.",
    "无法打开所选储蓄罐，请重新加载列表。"
  ],
  "Tên và mục tiêu không được để trống.": [
    "Tên và mục tiêu không được để trống.",
    "Jar name and target are required.",
    "储蓄罐名称和目标不能为空。"
  ],
  "Mục tiêu phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).": [
    "Mục tiêu phải là số nguyên lớn hơn 0 (VNĐ không có phần thập phân).",
    "The target must be a whole VND value greater than zero.",
    "目标必须是大于零的 VND 整数。"
  ],
  "Đã tạo hũ mới!": [
    "Đã tạo hũ mới!",
    "Jar created successfully.",
    "储蓄罐创建成功！"
  ],
  "Đã cập nhật hũ!": [
    "Đã cập nhật hũ!",
    "Jar updated successfully.",
    "储蓄罐更新成功！"
  ],
  "Đã nạp tiền vào hũ!": [
    "Đã nạp tiền vào hũ!",
    "Money added to the jar.",
    "已存入储蓄罐！"
  ],
  "Đã rút tiền từ hũ!": [
    "Đã rút tiền từ hũ!",
    "Money withdrawn from the jar.",
    "已从储蓄罐取出资金！"
  ],
  "Số tiền rút vượt quá số dư trong hũ.": [
    "Số tiền rút vượt quá số dư trong hũ.",
    "The withdrawal exceeds the jar balance.",
    "取出金额超过储蓄罐余额。"
  ],
  "Cần chọn ví liên kết khi nạp/rút hũ.": [
    "Cần chọn ví liên kết khi nạp/rút hũ.",
    "Select a linked wallet to deposit into or withdraw from a jar.",
    "存入或取出储蓄罐资金时，请选择关联钱包。"
  ],
  "Hãy rút hết tiền về ví trước khi xóa hũ.": [
    "Hãy rút hết tiền về ví trước khi xóa hũ.",
    "Withdraw all money to a wallet before deleting the jar.",
    "删除储蓄罐前，请先将全部资金转回钱包。"
  ],
  "Lỗi khi lấy danh sách hũ.": [
    "Lỗi khi lấy danh sách hũ.",
    "Unable to load jars.",
    "无法加载储蓄罐列表。"
  ],
  "Lỗi khi tạo hũ.": [
    "Lỗi khi tạo hũ.",
    "Unable to create the jar.",
    "无法创建储蓄罐。"
  ],
  "Lỗi khi cập nhật hũ.": [
    "Lỗi khi cập nhật hũ.",
    "Unable to update the jar.",
    "无法更新储蓄罐。"
  ],
  "Lỗi khi nạp tiền.": [
    "Lỗi khi nạp tiền.",
    "Unable to add money.",
    "无法存入资金。"
  ],
  "Lỗi khi rút tiền.": [
    "Lỗi khi rút tiền.",
    "Unable to withdraw money.",
    "无法取出资金。"
  ],
  "Lỗi khi xóa hũ.": [
    "Lỗi khi xóa hũ.",
    "Unable to delete the jar.",
    "无法删除储蓄罐。"
  ],
  "Không tìm thấy khoản định kỳ.": [
    "Không tìm thấy khoản định kỳ.",
    "Recurring item not found.",
    "未找到周期项目。"
  ],
  "Tên khoản định kỳ phải là chữ, tối đa 60 ký tự.": [
    "Tên khoản định kỳ phải là chữ, tối đa 60 ký tự.",
    "The recurring item name must be text of at most 60 characters.",
    "周期项目名称必须为文字，最多 60 个字符。"
  ],
  "Biểu tượng khoản định kỳ không hợp lệ.": [
    "Biểu tượng khoản định kỳ không hợp lệ.",
    "The recurring item icon is invalid.",
    "周期项目图标无效。"
  ],
  "Danh mục khoản định kỳ phải là chữ, tối đa 50 ký tự.": [
    "Danh mục khoản định kỳ phải là chữ, tối đa 50 ký tự.",
    "The recurring item category must be text of at most 50 characters.",
    "周期项目分类必须为文字，最多 50 个字符。"
  ],
  "Ghi chú khoản định kỳ phải là chữ, tối đa 100 ký tự.": [
    "Ghi chú khoản định kỳ phải là chữ, tối đa 100 ký tự.",
    "The recurring item note must be text of at most 100 characters.",
    "周期项目备注必须为文字，最多 100 个字符。"
  ],
  "Kỳ cần hoàn tác không hợp lệ.": [
    "Kỳ cần hoàn tác không hợp lệ.",
    "The payment period to undo is invalid.",
    "要撤销的期次无效。"
  ],
  "Chỉ hoàn tác được lần trả gần nhất.": [
    "Chỉ hoàn tác được lần trả gần nhất.",
    "Only the latest payment can be undone.",
    "只能撤销最近一次付款。"
  ],
  "Lịch của khoản này đã được sửa sau lần trả đó, nên không hoàn tác được.": [
    "Lịch của khoản này đã được sửa sau lần trả đó, nên không hoàn tác được.",
    "This item's schedule was changed after that payment, so it can't be undone.",
    "该项目的日程在那次付款后已更改，无法撤销。"
  ],
  "Không còn giao dịch của lần trả này trong sổ, nên không hoàn tác được.": [
    "Không còn giao dịch của lần trả này trong sổ, nên không hoàn tác được.",
    "The transaction for this payment is no longer in your records, so it can't be undone.",
    "账本中已没有这次付款的交易，无法撤销。"
  ],
  "Ví của lần trả này đã đóng. Hãy mở lại ví trước khi hoàn tác.": [
    "Ví của lần trả này đã đóng. Hãy mở lại ví trước khi hoàn tác.",
    "The wallet used for this payment is closed. Reopen it before undoing.",
    "这次付款所用的钱包已关闭，请先重新开启再撤销。"
  ],
  "Tiền của khoản thu này đã được dùng, số dư ví không đủ để hoàn tác.": [
    "Tiền của khoản thu này đã được dùng, số dư ví không đủ để hoàn tác.",
    "This income has already been spent, so the wallet balance is too low to undo it.",
    "这笔收入已被使用，钱包余额不足以撤销。"
  ],
  "Đã hoàn tác lần trả gần nhất.": [
    "Đã hoàn tác lần trả gần nhất.",
    "Latest payment undone.",
    "已撤销最近一次付款。"
  ],
  "Đã hoàn tác lần nhận gần nhất.": [
    "Đã hoàn tác lần nhận gần nhất.",
    "Latest receipt undone.",
    "已撤销最近一次收款。"
  ],
  "Lỗi khi hoàn tác lần trả.": [
    "Lỗi khi hoàn tác lần trả.",
    "Unable to undo the payment.",
    "无法撤销付款。"
  ],
  "ID khoản định kỳ không hợp lệ.": [
    "Không thể mở khoản định kỳ đã chọn. Vui lòng tải lại danh sách.",
    "Could not open the selected recurring item. Please reload the list.",
    "无法打开所选周期项目，请重新加载列表。"
  ],
  "Đã thêm khoản định kỳ!": [
    "Đã thêm khoản định kỳ!",
    "Recurring item created.",
    "周期项目已创建！"
  ],
  "Đã cập nhật khoản định kỳ!": [
    "Đã cập nhật khoản định kỳ!",
    "Recurring item updated.",
    "周期项目已更新！"
  ],
  "Lỗi khi tạo khoản định kỳ.": [
    "Lỗi khi tạo khoản định kỳ.",
    "Unable to create the recurring item.",
    "无法创建周期项目。"
  ],
  "Lỗi khi cập nhật khoản định kỳ.": [
    "Lỗi khi cập nhật khoản định kỳ.",
    "Unable to update the recurring item.",
    "无法更新周期项目。"
  ],
  "Lỗi khi xóa khoản định kỳ.": [
    "Lỗi khi xóa khoản định kỳ.",
    "Unable to delete the recurring item.",
    "无法删除周期项目。"
  ],
  "Không tìm thấy giao dịch hoặc bạn không có quyền chỉnh sửa.": [
    "Không tìm thấy giao dịch hoặc bạn không có quyền chỉnh sửa.",
    "Transaction not found or you cannot edit it.",
    "未找到交易，或您无权编辑。"
  ],
  "Không tìm thấy giao dịch hoặc bạn không có quyền xóa.": [
    "Không tìm thấy giao dịch hoặc bạn không có quyền xóa.",
    "Transaction not found or you cannot delete it.",
    "未找到交易，或您无权删除。"
  ],
  "Không tìm thấy giao dịch hoặc lịch sử thay đổi.": [
    "Không tìm thấy giao dịch hoặc lịch sử thay đổi.",
    "Transaction or change history not found.",
    "未找到交易或修改历史。"
  ],
  "Không thể tải lịch sử thay đổi giao dịch.": [
    "Không thể tải lịch sử thay đổi giao dịch.",
    "Unable to load transaction change history.",
    "无法加载交易修改历史。"
  ],
  "Tham số phân trang không hợp lệ.": [
    "Chưa thể mở trang dữ liệu này. Vui lòng tải lại danh sách.",
    "Could not open this page of results. Please reload the list.",
    "无法打开此页数据，请重新加载列表。"
  ],
  "ID giao dịch không hợp lệ.": [
    "Không thể mở giao dịch đã chọn. Vui lòng tải lại danh sách.",
    "Could not open the selected transaction. Please reload the list.",
    "无法打开所选交易，请重新加载列表。"
  ],
  "Đã lưu giao dịch!": [
    "Đã lưu giao dịch!",
    "Transaction saved.",
    "交易已保存！"
  ],
  "Đã cập nhật giao dịch!": [
    "Đã cập nhật giao dịch!",
    "Transaction updated.",
    "交易已更新！"
  ],
  "Đã xóa giao dịch thành công!": [
    "Đã xóa giao dịch thành công!",
    "Transaction deleted.",
    "交易已删除！"
  ],
  "Lỗi khi tải danh sách giao dịch.": [
    "Lỗi khi tải danh sách giao dịch.",
    "Unable to load transactions.",
    "无法加载交易列表。"
  ],
  "Lỗi khi tạo giao dịch.": [
    "Lỗi khi tạo giao dịch.",
    "Unable to create the transaction.",
    "无法创建交易。"
  ],
  "Lỗi khi cập nhật giao dịch.": [
    "Lỗi khi cập nhật giao dịch.",
    "Unable to update the transaction.",
    "无法更新交易。"
  ],
  "Lỗi khi xóa giao dịch.": [
    "Lỗi khi xóa giao dịch.",
    "Unable to delete the transaction.",
    "无法删除交易。"
  ],
  "Đã khôi phục giao dịch!": [
    "Đã khôi phục giao dịch!",
    "Transaction restored.",
    "交易已恢复！"
  ],
  "Lỗi khi khôi phục giao dịch.": [
    "Lỗi khi khôi phục giao dịch.",
    "Unable to restore the transaction.",
    "无法恢复交易。"
  ],
  "Giao dịch này vẫn còn trong sổ, không cần khôi phục.": [
    "Giao dịch này vẫn còn trong sổ, không cần khôi phục.",
    "This transaction still exists, so there is nothing to restore.",
    "该交易仍然存在，无需恢复。"
  ],
  "Giao dịch vừa được sửa ở nơi khác. Hãy mở lại để xem bản mới.": [
    "Giao dịch vừa được sửa ở nơi khác. Hãy mở lại để xem bản mới.",
    "This transaction was just edited somewhere else. Reopen it to see the latest version.",
    "该交易刚在其他地方被修改。请重新打开以查看最新版本。"
  ],
  "Cần xác nhận trước khi đặt lại dữ liệu. Hãy tải lại trang rồi thử lại.": [
    "Cần xác nhận trước khi đặt lại dữ liệu. Hãy tải lại trang rồi thử lại.",
    "Resetting your data needs confirmation. Reload the page and try again.",
    "重置数据前需要确认。请刷新页面后重试。"
  ],
  "Đây là khoản chuyển số dư khi đóng ví nên không thể sửa hoặc xóa.": [
    "Đây là khoản chuyển số dư khi đóng ví nên không thể sửa hoặc xóa.",
    "This transfer moved the balance when a wallet was closed, so it cannot be edited or deleted.",
    "这是关闭钱包时转出余额的记录，无法修改或删除。"
  ],
  "Giao dịch này do ứng dụng tự tạo nên không thể sửa hoặc xóa.": [
    "Giao dịch này do ứng dụng tự tạo nên không thể sửa hoặc xóa.",
    "The app created this transaction, so it cannot be edited or deleted.",
    "此交易由应用自动生成，无法修改或删除。"
  ],
  "Mô tả tối đa 200 ký tự.": [
    "Mô tả tối đa 200 ký tự.",
    "The description can have at most 200 characters.",
    "描述最多 200 个字符。"
  ],
  "Tên danh mục tối đa 50 ký tự.": [
    "Tên danh mục tối đa 50 ký tự.",
    "A category name can have at most 50 characters.",
    "分类名称最多 50 个字符。"
  ],
  "Tối đa 100 danh mục. Hãy xóa bớt danh mục không dùng trước khi thêm.": [
    "Tối đa 100 danh mục. Hãy xóa bớt danh mục không dùng trước khi thêm.",
    "You can have at most 100 categories. Delete some you do not use before adding more.",
    "最多 100 个分类。请先删除不用的分类再添加。"
  ],
  "Ngày giao dịch phải từ 01/01/2000.": [
    "Ngày giao dịch phải từ 01/01/2000.",
    "The transaction date must be 1 January 2000 or later.",
    "交易日期不能早于 2000 年 1 月 1 日。"
  ],
  "Không tìm thấy giao dịch đã xóa để khôi phục.": [
    "Không tìm thấy giao dịch đã xóa để khôi phục.",
    "No deleted transaction was found to restore.",
    "未找到可恢复的已删除交易。"
  ],
  "Không thể khôi phục giao dịch của Hũ hoặc Khoản định kỳ tại đây.": [
    "Không thể khôi phục giao dịch của Hũ hoặc Khoản định kỳ tại đây.",
    "Jar and recurring transactions cannot be restored here.",
    "无法在此恢复储蓄罐或周期项目的交易。"
  ],
  "Không thể khôi phục vì ví của giao dịch đã đóng hoặc không còn tồn tại.": [
    "Không thể khôi phục vì ví của giao dịch đã đóng hoặc không còn tồn tại.",
    "Unable to restore: the transaction's wallet is closed or no longer exists.",
    "无法恢复：该交易的钱包已关闭或不存在。"
  ],
  "Kỳ ngân sách của tháng trước đã kết thúc. Không thể chỉnh sửa ngân sách quá khứ.": [
    "Kỳ ngân sách của tháng trước đã kết thúc. Không thể chỉnh sửa ngân sách quá khứ.",
    "This past budget period is closed and cannot be edited.",
    "过去的预算周期已关闭，无法编辑。"
  ],
  "Đã cập nhật hạn mức chi tiêu thành công!": [
    "Đã cập nhật hạn mức chi tiêu thành công!",
    "Budget limits updated.",
    "预算限额已更新！"
  ],
  "Lỗi khi tải ngân sách.": [
    "Lỗi khi tải ngân sách.",
    "Unable to load budgets.",
    "无法加载预算。"
  ],
  "Lỗi khi lưu hạn mức chi tiêu.": [
    "Lỗi khi lưu hạn mức chi tiêu.",
    "Unable to save budget limits.",
    "无法保存预算限额。"
  ],
  "Tháng không hợp lệ.": [
    "Tháng không hợp lệ.",
    "Invalid month.",
    "月份无效。"
  ],
  "Không thể tải các ngày đã xác nhận.": [
    "Không thể tải các ngày đã xác nhận.",
    "Unable to load expected days.",
    "无法加载已确认日期。"
  ],
  "Ngày hoặc trạng thái không hợp lệ.": [
    "Ngày hoặc trạng thái không hợp lệ.",
    "Invalid date or status.",
    "日期或状态无效。"
  ],
  "Không thể lưu trạng thái ngày.": [
    "Không thể lưu trạng thái ngày.",
    "Unable to save day status.",
    "无法保存日期状态。"
  ],
  "Số tiền nạp phải là số nguyên lớn hơn 0.": [
    "Số tiền nạp phải là số nguyên lớn hơn 0.",
    "The deposit must be a whole number greater than zero.",
    "存入金额必须是大于零的整数。"
  ],
  "Số tiền rút phải là số nguyên lớn hơn 0.": [
    "Số tiền rút phải là số nguyên lớn hơn 0.",
    "The withdrawal must be a whole number greater than zero.",
    "取出金额必须是大于零的整数。"
  ],
  "Ví đã chọn không tồn tại hoặc không hợp lệ.": [
    "Ví đã chọn không tồn tại hoặc không hợp lệ.",
    "The selected wallet does not exist or is invalid.",
    "所选钱包不存在或无效。"
  ],
  "Ví thanh toán đã chọn không tồn tại hoặc không hợp lệ.": [
    "Ví thanh toán đã chọn không tồn tại hoặc không hợp lệ.",
    "The selected payment wallet does not exist or is invalid.",
    "所选付款钱包不存在或无效。"
  ],
  "Đã xóa hũ và bảo toàn lịch sử giao dịch liên quan!": [
    "Đã xóa hũ và bảo toàn lịch sử giao dịch liên quan!",
    "Jar deleted; related transaction history was preserved.",
    "已删除储蓄罐，相关交易记录已保留。"
  ],
  "Lỗi khi lấy danh sách trả góp.": [
    "Lỗi khi lấy danh sách trả góp.",
    "Unable to load recurring items.",
    "无法加载周期项目列表。"
  ],
  "Danh mục khoản định kỳ không được để trống.": [
    "Danh mục khoản định kỳ không được để trống.",
    "A recurring-item category is required.",
    "周期项目分类不能为空。"
  ],
  "Danh mục không được để trống.": [
    "Danh mục không được để trống.",
    "A category is required.",
    "分类不能为空。"
  ],
  "Đã đánh dấu thanh toán và ghi nhận chi tiêu!": [
    "Đã đánh dấu thanh toán và ghi nhận chi tiêu!",
    "Payment marked and expense recorded.",
    "已标记付款并记录支出。"
  ],
  "Lỗi khi cập nhật kỳ thanh toán.": [
    "Lỗi khi cập nhật kỳ thanh toán.",
    "Unable to update the payment period.",
    "无法更新付款周期。"
  ],
  "Lỗi khi cập nhật trạng thái.": [
    "Lỗi khi cập nhật trạng thái.",
    "Unable to update the status.",
    "无法更新状态。"
  ],
  "Đã xóa khoản định kỳ và bảo toàn lịch sử chi tiêu liên quan!": [
    "Đã xóa khoản định kỳ và bảo toàn lịch sử chi tiêu liên quan!",
    "Recurring item deleted; related expense history was preserved.",
    "已删除周期项目，相关支出记录已保留。"
  ],
  "Không tìm thấy user.": [
    "Không tìm thấy tài khoản.",
    "Account not found.",
    "未找到账户。"
  ],
  "Không tìm thấy tài khoản.": [
    "Không tìm thấy tài khoản.",
    "Account not found.",
    "未找到账户。"
  ],
  "Không thể sao lưu dữ liệu.": [
    "Không thể sao lưu dữ liệu.",
    "Unable to back up data.",
    "无法备份数据。"
  ],
  "Lỗi khi tải danh mục.": [
    "Lỗi khi tải danh mục.",
    "Unable to load categories.",
    "无法加载分类。"
  ],
  "Dữ liệu danh mục không hợp lệ.": [
    "Dữ liệu danh mục không hợp lệ.",
    "Invalid category data.",
    "分类数据无效。"
  ],
  "Đã cập nhật danh mục thành công!": [
    "Đã cập nhật danh mục thành công!",
    "Categories updated.",
    "分类已更新！"
  ],
  "Lỗi khi lưu danh mục.": [
    "Lỗi khi lưu danh mục.",
    "Unable to save categories.",
    "无法保存分类。"
  ],
  "Tháng ngân sách không hợp lệ.": [
    "Tháng ngân sách không hợp lệ.",
    "Invalid budget month.",
    "预算月份无效。"
  ],
  "Tên danh mục không hợp lệ.": [
    "Tên danh mục không hợp lệ.",
    "Invalid category name.",
    "分类名称无效。"
  ],
  "Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút \"Rút\" để hoàn tác thay vì sửa trực tiếp ở đây.": [
    "Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút \"Rút\" để hoàn tác thay vì sửa trực tiếp ở đây.",
    "This transaction belongs to a savings jar. Use Withdraw in Jars to reverse it instead of editing it here.",
    "此交易属于储蓄罐。请在储蓄罐页面使用“取出”撤销，而不要在此直接编辑。"
  ],
  "Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần trả gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn \"Hoàn tác lần trả gần nhất\".": [
    "Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần trả gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn \"Hoàn tác lần trả gần nhất\".",
    "This transaction belongs to a recurring item, so it cannot be edited or deleted here. If it is the latest payment, open the ⋮ menu in Recurring items and choose \"Undo latest payment\".",
    "此交易属于周期项目，无法在此修改或删除。如果是最近一次付款，请在周期项目页面打开 ⋮ 菜单，选择“撤销最近一次付款”。"
  ],
  "Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần nhận gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn \"Hoàn tác lần nhận gần nhất\".": [
    "Giao dịch này thuộc về một Khoản định kỳ nên không thể sửa hoặc xóa ở đây. Nếu là lần nhận gần nhất, hãy vào trang Khoản định kỳ, mở menu ⋮ và chọn \"Hoàn tác lần nhận gần nhất\".",
    "This transaction belongs to a recurring item, so it cannot be edited or deleted here. If it is the latest receipt, open the ⋮ menu in Recurring items and choose \"Undo latest receipt\".",
    "此交易属于周期项目，无法在此修改或删除。如果是最近一次收款，请在周期项目页面打开 ⋮ 菜单，选择“撤销最近一次收款”。"
  ],
  "Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút \"Rút\" để hoàn tác thay vì xóa trực tiếp ở đây.": [
    "Giao dịch này thuộc về một Hũ tiết kiệm. Vào trang Hũ và dùng nút \"Rút\" để hoàn tác thay vì xóa trực tiếp ở đây.",
    "This transaction belongs to a savings jar. Use Withdraw in Jars to reverse it instead of deleting it here.",
    "此交易属于储蓄罐。请在储蓄罐页面使用“取出”撤销，而不要在此直接删除。"
  ],
  "Đã xóa toàn bộ giao dịch, ngân sách, và đặt lại số dư hũ tiết kiệm, tiến độ khoản định kỳ về 0.": [
    "Đã xóa toàn bộ giao dịch, ngân sách, và đặt lại số dư hũ tiết kiệm, tiến độ khoản định kỳ về 0.",
    "Transactions and budgets were deleted; jar balances and recurring progress were reset to zero.",
    "已删除所有交易与预算，并将储蓄罐余额和周期项目进度重置为零。"
  ],
  "Lỗi server khi đặt lại dữ liệu chi tiêu.": [
    "Không thể đặt lại dữ liệu chi tiêu. Vui lòng thử lại.",
    "Unable to reset spending data. Please try again.",
    "无法重置支出数据，请重试。"
  ],
  "Lỗi khi kiểm tra thông tin ví.": [
    "Lỗi khi kiểm tra thông tin ví.",
    "Unable to check wallet details.",
    "无法检查钱包信息。"
  ],
  "Không tìm thấy ví hoặc ví đã được lưu trữ trước đó.": [
    "Không tìm thấy ví hoặc ví đã được lưu trữ trước đó.",
    "Wallet not found or already archived.",
    "未找到钱包，或钱包已归档。"
  ],
  "Ví nhận số dư phải khác ví đang đóng.": [
    "Ví nhận số dư phải khác ví đang đóng.",
    "The destination wallet must differ from the wallet being archived.",
    "接收余额的钱包不能是正在归档的钱包。"
  ],
  "Ví nhận số dư không tồn tại hoặc đã bị lưu trữ.": [
    "Ví nhận số dư không tồn tại hoặc đã bị lưu trữ.",
    "The destination wallet does not exist or is archived.",
    "接收余额的钱包不存在或已归档。"
  ],
  "Ví thay thế cho các khoản định kỳ phải khác ví đang đóng.": [
    "Ví thay thế cho các khoản định kỳ phải khác ví đang đóng.",
    "The replacement payment wallet must differ from the wallet being archived.",
    "替代付款钱包不能是正在归档的钱包。"
  ],
  "Ví thay thế cho các khoản định kỳ không tồn tại hoặc đã bị lưu trữ.": [
    "Ví thay thế cho các khoản định kỳ không tồn tại hoặc đã bị lưu trữ.",
    "The replacement payment wallet does not exist or is archived.",
    "替代付款钱包不存在或已归档。"
  ],
  "Không tìm thấy ví đã lưu trữ.": [
    "Không tìm thấy ví đã lưu trữ.",
    "Archived wallet not found.",
    "未找到已归档的钱包。"
  ],
  "Lỗi khi tính số dư ví.": [
    "Lỗi khi tính số dư ví.",
    "Unable to calculate wallet balances.",
    "无法计算钱包余额。"
  ],
  "Đã xóa ví, bảo toàn số dư gốc và chuyển các giao dịch liên quan về ví mặc định!": [
    "Đã xóa ví, bảo toàn số dư gốc và chuyển các giao dịch liên quan về ví mặc định!",
    "Wallet deleted; its original balance was preserved and related transactions moved to the default wallet.",
    "已删除钱包，保留原始余额，并将相关交易移至默认钱包。"
  ],
  "Không tìm thấy ví cần xóa.": [
    "Không tìm thấy ví cần xóa.",
    "Wallet to delete not found.",
    "未找到要删除的钱包。"
  ],
  "Tên ví không được vượt quá 50 ký tự.": [
    "Tên ví không được vượt quá 50 ký tự.",
    "Wallet names can be at most 50 characters.",
    "钱包名称最多 50 个字符。"
  ],
  "Tên ví phải là chữ.": [
    "Tên ví phải là chữ.",
    "Wallet name must be text.",
    "钱包名称必须是文字。"
  ],
  "Loại ví không hợp lệ.": [
    "Loại ví không hợp lệ.",
    "Invalid wallet type.",
    "钱包类型无效。"
  ],
  "Biểu tượng không hợp lệ.": [
    "Biểu tượng không hợp lệ.",
    "Invalid icon.",
    "图标无效。"
  ],
  "Màu không hợp lệ.": [
    "Màu không hợp lệ.",
    "Invalid color.",
    "颜色无效。"
  ],
  "Tên hũ không được để trống.": [
    "Tên hũ không được để trống.",
    "Jar name is required.",
    "储蓄罐名称不能为空。"
  ],
  "Tên hũ phải là chữ.": [
    "Tên hũ phải là chữ.",
    "Jar name must be text.",
    "储蓄罐名称必须是文字。"
  ],
  "Tên hũ không được vượt quá 50 ký tự.": [
    "Tên hũ không được vượt quá 50 ký tự.",
    "Jar names can be at most 50 characters.",
    "储蓄罐名称最多 50 个字符。"
  ],
  "Phân loại hũ phải là chữ, tối đa 50 ký tự.": [
    "Phân loại hũ phải là chữ, tối đa 50 ký tự.",
    "Jar category must be text of at most 50 characters.",
    "储蓄罐分类须为文字，且最多 50 个字符。"
  ],
  "Ghi chú phải là chữ.": [
    "Ghi chú phải là chữ.",
    "Note must be text.",
    "备注必须是文字。"
  ],
  "Không tìm thấy ví thay thế hợp lệ.": [
    "Không tìm thấy ví thay thế hợp lệ.",
    "No valid replacement wallet found.",
    "未找到有效的替代钱包。"
  ],
  "Cần Idempotency-Key dạng UUID cho thao tác ghi.": [
    "Chưa thể thực hiện thao tác này. Vui lòng tải lại trang rồi thử lại.",
    "This action is not available yet. Reload the page and try again.",
    "暂时无法执行此操作，请重新加载页面后重试。"
  ],
  "Idempotency-Key đã dùng với nội dung khác.": [
    "Thông tin thao tác đã thay đổi. Vui lòng đóng cửa sổ này rồi thử lại.",
    "The action details have changed. Close this dialog and try again.",
    "操作信息已更改，请关闭此窗口后重试。"
  ],
  "Yêu cầu bị từ chối bởi chính sách bảo mật CORS.": [
    "Chưa thể kết nối với ứng dụng. Vui lòng tải lại trang và thử lại.",
    "Could not connect to the app. Reload the page and try again.",
    "无法连接到应用，请重新加载页面后重试。"
  ],
  "Lỗi server. Vui lòng thử lại.": [
    "Ứng dụng đang gặp sự cố. Vui lòng thử lại sau.",
    "The app is having a problem. Please try again later.",
    "应用暂时出现问题，请稍后重试。"
  ],
  "Dữ liệu yêu cầu có quá nhiều lớp lồng nhau.": [
    "Chưa thể xử lý dữ liệu này. Vui lòng tải lại trang và thử lại.",
    "Could not process this data. Reload the page and try again.",
    "无法处理此数据，请重新加载页面后重试。"
  ],
  "Giao dịch hũ/khoản định kỳ phải được tạo từ API chuyên biệt.": [
    "Vui lòng thực hiện giao dịch này trong mục Hũ hoặc Khoản định kỳ.",
    "Complete this transaction in Jars or Recurring items.",
    "请在储蓄罐或周期项目中执行此交易。"
  ],
  "Số dư vượt miền số nguyên chính xác.": [
    "Số dư vượt giới hạn ứng dụng có thể xử lý. Vui lòng kiểm tra lại số tiền.",
    "The balance exceeds the supported limit. Please check the amount.",
    "余额超出应用支持范围，请检查金额。"
  ],
  "Tổng tiền định kỳ vượt miền chính xác.": [
    "Tổng tiền định kỳ vượt giới hạn ứng dụng có thể xử lý. Vui lòng kiểm tra lại số tiền.",
    "The recurring total exceeds the supported limit. Please check the amounts.",
    "周期项目总金额超出应用支持范围，请检查金额。"
  ],
  "Không thể thay đổi số dư của ví đã đóng.": [
    "Không thể thay đổi số dư của ví đã đóng.",
    "The balance of an archived wallet cannot be changed.",
    "无法更改已归档钱包的余额。"
  ],
  "Cần mật khẩu hiện tại chính xác để đổi email/mật khẩu.": [
    "Mật khẩu hiện tại chưa đúng. Vui lòng kiểm tra lại.",
    "Your current password is incorrect. Please check it.",
    "当前密码不正确，请检查。"
  ],
  "Phiên đăng nhập đã thay đổi.": [
    "Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.",
    "Your session has changed. Please sign in again.",
    "登录会话已更改，请重新登录。"
  ],
  "Dung lượng yêu cầu quá lớn. Vui lòng giảm kích thước dữ liệu (tối đa 2MB).": [
    "Dữ liệu quá lớn. Vui lòng chọn nội dung nhỏ hơn 2 MB rồi thử lại.",
    "The data is too large. Choose content smaller than 2 MB and try again.",
    "数据过大，请选择小于 2 MB 的内容后重试。"
  ],
  "File sao lưu quá lớn để khôi phục (tối đa 16MB).": [
    "File sao lưu quá lớn để khôi phục. Giới hạn là 16 MB.",
    "The backup is too large to restore. The limit is 16 MB.",
    "备份文件过大，无法恢复。上限为 16 MB。"
  ],
  "Định dạng yêu cầu không được hỗ trợ.": [
    "Chưa thể xử lý thông tin này. Vui lòng tải lại trang và thử lại.",
    "Could not process this information. Reload the page and try again.",
    "无法处理此信息，请重新加载页面后重试。"
  ],
  "Nhập mã 6 số từ ứng dụng xác thực để tiếp tục.": [
    "Nhập mã 6 số từ ứng dụng xác thực để tiếp tục.",
    "Enter the 6-digit code from your authenticator app to continue.",
    "请输入身份验证器应用中的 6 位验证码以继续。"
  ],
  "Mã xác thực không đúng hoặc đã hết hạn.": [
    "Mã xác thực không đúng hoặc đã hết hạn.",
    "That code is incorrect or has expired.",
    "验证码不正确或已过期。"
  ],
  "Phiên đăng nhập không hợp lệ.": [
    "Phiên đăng nhập không hợp lệ.",
    "That sign-in session is not valid.",
    "登录会话无效。"
  ],
  "Để thoát thiết bị này, hãy dùng nút Đăng xuất.": [
    "Để thoát thiết bị này, hãy dùng nút Đăng xuất.",
    "To sign out of this device, use the Log out button.",
    "要退出此设备，请使用“退出登录”按钮。"
  ],
  "Phiên đăng nhập không còn tồn tại.": [
    "Phiên đăng nhập không còn tồn tại.",
    "That sign-in session no longer exists.",
    "该登录会话已不存在。"
  ],
  "Đã đăng xuất thiết bị đó.": [
    "Đã đăng xuất thiết bị đó.",
    "That device has been signed out.",
    "已退出该设备。"
  ],
  "Đã đăng xuất các thiết bị khác.": [
    "Đã đăng xuất các thiết bị khác.",
    "All other devices have been signed out.",
    "已退出其他所有设备。"
  ],
  "Xác thực hai lớp đang bật. Hãy tắt trước khi thiết lập lại.": [
    "Xác thực hai lớp đang bật. Hãy tắt trước khi thiết lập lại.",
    "Two-step verification is already on. Turn it off before setting it up again.",
    "两步验证已开启。请先关闭再重新设置。"
  ],
  "Hãy bắt đầu thiết lập xác thực hai lớp trước.": [
    "Hãy bắt đầu thiết lập xác thực hai lớp trước.",
    "Start setting up two-step verification first.",
    "请先开始设置两步验证。"
  ],
  "Đã bật xác thực hai lớp.": [
    "Đã bật xác thực hai lớp.",
    "Two-step verification is on.",
    "两步验证已开启。"
  ],
  "Đã tắt xác thực hai lớp.": [
    "Đã tắt xác thực hai lớp.",
    "Two-step verification is off.",
    "两步验证已关闭。"
  ],
  "Mật khẩu hiện tại không đúng.": [
    "Mật khẩu hiện tại không đúng.",
    "The current password is incorrect.",
    "当前密码不正确。"
  ],
  "Không tìm thấy khoản nợ.": [
    "Không tìm thấy khoản nợ.",
    "Debt record not found.",
    "未找到该借贷记录。"
  ],
  "Thông tin khoản nợ không hợp lệ.": [
    "Thông tin khoản nợ không hợp lệ.",
    "The debt details are not valid.",
    "借贷信息无效。"
  ],
  "Sổ nợ đã đạt giới hạn 300 khoản. Hãy xóa bớt khoản đã tất toán.": [
    "Sổ nợ đã đạt giới hạn 300 khoản. Hãy xóa bớt khoản đã tất toán.",
    "The debt book has reached its limit of 300 records. Delete some settled ones first.",
    "借贷记录已达 300 条上限。请先删除部分已结清的记录。"
  ],
  "Đã thêm khoản nợ.": [
    "Đã thêm khoản nợ.",
    "Debt record added.",
    "已添加借贷记录。"
  ],
  "Số tiền gốc không thể nhỏ hơn số đã trả.": [
    "Số tiền gốc không thể nhỏ hơn số đã trả.",
    "The original amount cannot be less than what has already been repaid.",
    "本金不能小于已还金额。"
  ],
  "Đã cập nhật khoản nợ.": [
    "Đã cập nhật khoản nợ.",
    "Debt record updated.",
    "借贷记录已更新。"
  ],
  "Khoản nợ vừa thay đổi. Vui lòng tải lại và thử lại.": [
    "Khoản nợ vừa thay đổi. Vui lòng tải lại và thử lại.",
    "This debt record just changed. Reload and try again.",
    "该借贷记录刚刚发生变化。请刷新后重试。"
  ],
  "Đã xóa khoản nợ.": [
    "Đã xóa khoản nợ.",
    "Debt record deleted.",
    "借贷记录已删除。"
  ],
  "Số tiền trả vượt quá số còn nợ.": [
    "Số tiền trả vượt quá số còn nợ.",
    "The repayment is more than the amount still owed.",
    "还款金额超过剩余欠款。"
  ],
  "Ngày trả không thể trước ngày bắt đầu khoản nợ.": [
    "Ngày trả không thể trước ngày bắt đầu khoản nợ.",
    "The repayment date cannot be before the debt's start date.",
    "还款日期不能早于借贷开始日期。"
  ],
  "Đã ghi lần trả.": [
    "Đã ghi lần trả.",
    "Repayment recorded.",
    "已记录还款。"
  ],
  "Đã xóa lần trả.": [
    "Đã xóa lần trả.",
    "Repayment deleted.",
    "还款记录已删除。"
  ],
  "Nhãn hoặc ghi chú không hợp lệ.": [
    "Nhãn hoặc ghi chú không hợp lệ.",
    "The tags or note are not valid.",
    "标签或备注无效。"
  ],
  "Chỉ lưu được tối đa 12 bộ lọc.": [
    "Chỉ lưu được tối đa 12 bộ lọc.",
    "You can save up to 12 filters.",
    "最多可保存 12 个筛选条件。"
  ],
  "Bộ lọc không hợp lệ.": [
    "Bộ lọc không hợp lệ.",
    "That filter is not valid.",
    "筛选条件无效。"
  ],
  "Đã lưu bộ lọc.": [
    "Đã lưu bộ lọc.",
    "Filter saved.",
    "筛选条件已保存。"
  ],
  "Không thể lưu bộ lọc.": [
    "Không thể lưu bộ lọc.",
    "Unable to save the filter.",
    "无法保存筛选条件。"
  ],
  "Không thể tải tùy chọn.": [
    "Không thể tải tùy chọn.",
    "Unable to load your options.",
    "无法加载选项。"
  ],
  "Cần xác nhận trước khi khôi phục dữ liệu.": [
    "Cần xác nhận trước khi khôi phục dữ liệu.",
    "Confirm before restoring your data.",
    "恢复数据前需要确认。"
  ],
  "Đã khôi phục dữ liệu từ file sao lưu.": [
    "Đã khôi phục dữ liệu từ file sao lưu.",
    "Your data has been restored from the backup file.",
    "已从备份文件恢复数据。"
  ],
  "File sao lưu không hợp lệ hoặc không phải do CaltDHy xuất ra.": [
    "File sao lưu không hợp lệ hoặc không phải do CaltDHy xuất ra.",
    "That backup file is not valid or was not exported by CaltDHy.",
    "备份文件无效，或不是由 CaltDHy 导出的。"
  ],
  "Không thể khôi phục dữ liệu. Dữ liệu hiện tại được giữ nguyên.": [
    "Không thể khôi phục dữ liệu. Dữ liệu hiện tại được giữ nguyên.",
    "Unable to restore the data. Your current data has not been changed.",
    "无法恢复数据。当前数据保持不变。"
  ],
  "Phiên liên kết đã hết hạn. Hãy đăng nhập lại bằng Google hoặc Facebook.": [
    "Phiên liên kết đã hết hạn. Hãy đăng nhập lại bằng Google hoặc Facebook.",
    "This sign-in step has expired. Please sign in with Google or Facebook again.",
    "此登录步骤已过期。请重新使用 Google 或 Facebook 登录。"
  ],
  "Mật khẩu không đúng.": [
    "Mật khẩu không đúng.",
    "That password is incorrect.",
    "密码不正确。"
  ],
  "Tài khoản này chưa có mật khẩu. Hãy tạo mật khẩu qua email trước.": [
    "Tài khoản này chưa có mật khẩu. Hãy tạo mật khẩu qua email trước.",
    "This account has no password yet. Create one by email first.",
    "此账户尚未设置密码。请先通过电子邮件创建密码。"
  ],
  "Liên kết tài khoản thành công!": [
    "Liên kết tài khoản thành công!",
    "Your account is now linked.",
    "账户关联成功！"
  ],
  "Tài khoản Google/Facebook này đã được liên kết với một tài khoản CaltDHy khác.": [
    "Tài khoản Google/Facebook này đã được liên kết với một tài khoản CaltDHy khác.",
    "This Google/Facebook account is already linked to another CaltDHy account.",
    "此 Google/Facebook 账户已关联到另一个 CaltDHy 账户。"
  ],
  "Cách đăng nhập này hiện chưa được bật.": [
    "Cách đăng nhập này hiện chưa được bật.",
    "This sign-in option is not turned on yet.",
    "此登录方式尚未启用。"
  ],
  "Tài khoản đã liên kết với Google.": [
    "Tài khoản đã liên kết với Google.",
    "This account is already linked to Google.",
    "此账户已关联 Google。"
  ],
  "Tài khoản đã liên kết với Facebook.": [
    "Tài khoản đã liên kết với Facebook.",
    "This account is already linked to Facebook.",
    "此账户已关联 Facebook。"
  ],
  "Đã gỡ liên kết Google.": [
    "Đã gỡ liên kết Google.",
    "Google has been unlinked.",
    "已解除关联 Google。"
  ],
  "Đã gỡ liên kết Facebook.": [
    "Đã gỡ liên kết Facebook.",
    "Facebook has been unlinked.",
    "已解除关联 Facebook。"
  ],
  "Tài khoản chưa liên kết cách đăng nhập này.": [
    "Tài khoản chưa liên kết cách đăng nhập này.",
    "This sign-in option is not linked to your account.",
    "此登录方式尚未关联到您的账户。"
  ],
  "Đây là cách đăng nhập duy nhất. Hãy tạo mật khẩu trước khi gỡ.": [
    "Đây là cách đăng nhập duy nhất. Hãy tạo mật khẩu trước khi gỡ.",
    "This is your only way to sign in. Create a password before unlinking it.",
    "这是您唯一的登录方式。请先创建密码再解除关联。"
  ],
  "Đã đổi email đăng nhập. Từ giờ hãy đăng nhập bằng email mới.": [
    "Đã đổi email đăng nhập. Từ giờ hãy đăng nhập bằng email mới.",
    "Your sign-in email has been changed. Use the new email from now on.",
    "登录邮箱已更改。请从现在起使用新邮箱登录。"
  ],
  "Email này đã được dùng cho một tài khoản khác.": [
    "Email này đã được dùng cho một tài khoản khác.",
    "This email is already used by another account.",
    "此邮箱已被其他账户使用。"
  ],
  "Chưa gửi được thư tới email mới nên email đăng nhập chưa thay đổi. Vui lòng thử lại sau.": [
    "Chưa gửi được thư tới email mới nên email đăng nhập chưa thay đổi. Vui lòng thử lại sau.",
    "The email to your new address could not be sent, so your sign-in email has not changed. Please try again later.",
    "未能向新邮箱发送邮件，因此登录邮箱未更改。请稍后重试。"
  ],
  "Không có email nào đang chờ xác minh.": [
    "Không có email nào đang chờ xác minh.",
    "No email is waiting to be verified.",
    "没有等待验证的邮箱。"
  ],
  "Đã gửi lại liên kết xác minh.": [
    "Đã gửi lại liên kết xác minh.",
    "The verification link was sent again.",
    "验证链接已重新发送。"
  ],
  "Đã hủy yêu cầu đổi email.": [
    "Đã hủy yêu cầu đổi email.",
    "The email change was cancelled.",
    "已取消更改邮箱。"
  ],
  "Đã đặt lại mật khẩu. Email này trước đó chưa được xác minh nên liên kết Google/Facebook và xác thực hai lớp đã được gỡ. Vui lòng đăng nhập lại.": [
    "Đã đặt lại mật khẩu. Email này trước đó chưa được xác minh nên liên kết Google/Facebook và xác thực hai lớp đã được gỡ. Vui lòng đăng nhập lại.",
    "Your password has been reset. This email had never been verified, so linked Google/Facebook sign-in and two-factor sign-in were removed. Please sign in again.",
    "密码已重置。此邮箱此前从未验证，因此已移除关联的 Google/Facebook 登录和两步验证。请重新登录。"
  ],
  "Vừa gửi thư tới địa chỉ này. Hãy đợi một phút rồi thử lại; mỗi ngày gửi được tối đa 5 thư.": [
    "Vừa gửi thư tới địa chỉ này. Hãy đợi một phút rồi thử lại; mỗi ngày gửi được tối đa 5 thư.",
    "An email was just sent to this address. Wait a minute and try again; at most 5 emails can be sent per day.",
    "刚刚已向此地址发送邮件。请等待一分钟后重试；每天最多可发送 5 封邮件。"
  ],
  "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút hoặc đặt lại mật khẩu.": [
    "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút hoặc đặt lại mật khẩu.",
    "Too many failed sign-in attempts. Try again in 15 minutes or reset your password.",
    "登录失败次数过多。请 15 分钟后重试，或重置密码。"
  ],
  "Nhập sai mã xác thực quá nhiều lần. Vui lòng thử lại sau 15 phút.": [
    "Nhập sai mã xác thực quá nhiều lần. Vui lòng thử lại sau 15 phút.",
    "Too many wrong verification codes. Please try again in 15 minutes.",
    "验证码错误次数过多。请 15 分钟后重试。"
  ],
  "Cần nhập chữ DELETE để xác nhận xóa tài khoản.": [
    "Cần nhập chữ DELETE để xác nhận xóa tài khoản.",
    "Type DELETE to confirm that you want to delete the account.",
    "请输入 DELETE 以确认删除账户。"
  ],
  "Đã xóa tài khoản và toàn bộ dữ liệu.": [
    "Đã xóa tài khoản và toàn bộ dữ liệu.",
    "Your account and all of its data have been deleted.",
    "您的账户及全部数据已删除。"
  ]
};
