'use strict';

const { configuredProvider, sendAccountEmail } = require('./mailTransport');
const { logFailure } = require('./requestLog');

const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** e***@example.com: đủ để chủ tài khoản nhận ra, không đưa nguyên địa chỉ cho người nhận khác. */
const maskEmail = email => email.replace(/^(.)[^@]*/, '$1***');

/**
 * Thư về tài khoản, bằng ngôn ngữ nơi gọi truyền vào. Không đưa tên hiển thị vào: thư có thể tới
 * hộp thư của người khác, mà tên là chữ tự do do chủ tài khoản đặt.
 * Hạn 15 phút / 24 giờ ghi trong thư là RESET_LIFETIME / VERIFY_LIFETIME của routes/auth.js: đổi thì đổi cả hai chỗ.
 * Thư resetPassword cũng là thư tạo mật khẩu đầu tiên cho tài khoản Google/Facebook.
 *
 * `title`: tiêu đề lớn, mặc định là `subject`. `note`: câu dưới nút, **đoạn đậm**. `warning`: dành cho người không
 * tự làm việc này.
 */
const ACCOUNT_MAIL = {
    vi: {
        hello: 'Xin chào,',
        notRequested: 'Bạn không thực hiện yêu cầu này?', notChanged: 'Bạn không thực hiện thay đổi này?',
        fallback: 'Nếu nút bấm không hoạt động, bạn có thể sao chép và dán đường dẫn sau vào trình duyệt:',
        automatic: 'Email được gửi tự động từ CaltDHy – Sổ thu chi cá nhân.',
        resetPassword: () => ({
            subject: 'Đặt lại mật khẩu – CaltDHy', title: 'Đặt lại mật khẩu', action: 'Đặt lại mật khẩu',
            lines: ['Chúng tôi vừa nhận được yêu cầu đặt lại mật khẩu cho tài khoản CaltDHy liên kết với email này. Nhấn vào nút bên dưới để tiếp tục:'],
            note: 'Lưu ý: Liên kết này có hiệu lực trong **15 phút** và chỉ sử dụng được một lần.',
            warning: 'Hãy bỏ qua email này — mật khẩu của bạn vẫn an toàn và không có thay đổi nào. Tuyệt đối không chia sẻ hay chuyển tiếp email này cho người khác, vì bất kỳ ai có liên kết đều có thể đặt lại mật khẩu của bạn.'
        }),
        verifyEmail: () => ({
            subject: 'Xác minh email – CaltDHy', title: 'Xác minh email', action: 'Xác minh email',
            lines: ['Vui lòng xác minh rằng email này thuộc về bạn để hoàn tất thiết lập tài khoản CaltDHy. Nhấn vào nút bên dưới để tiếp tục:'],
            note: 'Lưu ý: Liên kết này có hiệu lực trong **24 giờ** và chỉ sử dụng được một lần.',
            warning: 'Hãy bỏ qua email này — địa chỉ email của bạn sẽ không được xác minh cho bất kỳ tài khoản nào.'
        }),
        confirmEmail: ({ mention }) => ({
            subject: 'Xác nhận email đăng nhập mới – CaltDHy', title: 'Xác nhận email đăng nhập mới', action: 'Xem và xác nhận',
            lines: ['Tài khoản CaltDHy đang đăng nhập bằng ' + mention + ' vừa yêu cầu chuyển sang dùng email này làm email đăng nhập. Email chỉ thay đổi sau khi bạn xác nhận. Nhấn vào nút bên dưới để tiếp tục:'],
            note: 'Lưu ý: Liên kết này có hiệu lực trong **24 giờ** và chỉ sử dụng được một lần.',
            warning: 'Hãy bỏ qua email này và không nhấn xác nhận — địa chỉ email của bạn sẽ không được liên kết với tài khoản đó.'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: 'Mật khẩu CaltDHy của bạn đã được thay đổi',
            lines: ['Mật khẩu của tài khoản CaltDHy liên kết với email này vừa được thay đổi. Các thiết bị khác đã được đăng xuất.',
                ...(unlinked ? ['Do email này chưa được xác minh trước đó, liên kết Google/Facebook và xác thực hai lớp đã được gỡ bỏ. Bạn có thể bật lại trong mục Cài đặt.'] : [])],
            warning: 'Hãy mở CaltDHy, chọn “Quên mật khẩu” và đặt lại mật khẩu ngay.'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'Email đăng nhập CaltDHy đã được thay đổi',
            lines: ['Tài khoản CaltDHy từng dùng email này vừa chuyển sang đăng nhập bằng ' + mention + '. Bạn không thể đăng nhập bằng email này nữa.'],
            warning: 'Hãy liên hệ ngay với chúng tôi qua thông tin tại trang Quyền riêng tư của CaltDHy.'
        }),
        twoFactorDisabled: () => ({
            subject: 'Đã tắt xác thực hai lớp',
            lines: ['Xác thực hai lớp của tài khoản CaltDHy liên kết với email này vừa được tắt. Từ giờ, tài khoản chỉ cần mật khẩu để đăng nhập.'],
            warning: 'Hãy đặt lại mật khẩu ngay, sau đó bật lại xác thực hai lớp trong Cài đặt.'
        })
    },
    en: {
        hello: 'Hello,',
        notRequested: 'Didn’t make this request?', notChanged: 'Didn’t make this change?',
        fallback: 'If the button doesn’t work, copy and paste this link into your browser:',
        automatic: 'This is an automated email from CaltDHy – your personal money tracker.',
        resetPassword: () => ({
            subject: 'Reset your password – CaltDHy', title: 'Reset your password', action: 'Reset password',
            lines: ['We just received a request to reset the password for the CaltDHy account linked to this email. Click the button below to continue:'],
            note: 'Note: This link is valid for **15 minutes** and can be used only once.',
            warning: 'You can safely ignore this email. Your password is safe and nothing has changed. Never share or forward this email, because anyone with the link can reset your password.'
        }),
        verifyEmail: () => ({
            subject: 'Verify your email – CaltDHy', title: 'Verify your email', action: 'Verify email',
            lines: ['Please verify that this email belongs to you to finish setting up your CaltDHy account. Click the button below to continue:'],
            note: 'Note: This link is valid for **24 hours** and can be used only once.',
            warning: 'You can safely ignore this email. Your address will not be verified for any account.'
        }),
        confirmEmail: ({ mention }) => ({
            subject: 'Confirm your new sign-in email – CaltDHy', title: 'Confirm your new sign-in email', action: 'Review and confirm',
            lines: ['The CaltDHy account that signs in with ' + mention + ' asked to use this address as its sign-in email. Nothing changes until you confirm. Click the button below to continue:'],
            note: 'Note: This link is valid for **24 hours** and can be used only once.',
            warning: 'You can safely ignore this email. Your address will not be attached to that account unless you confirm.'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: 'Your CaltDHy password was changed',
            lines: ['The password for the CaltDHy account linked to this email was just changed. Other devices were signed out.',
                ...(unlinked ? ['This email had never been verified, so linked Google/Facebook sign-in and two-factor sign-in were removed. You can turn them on again in Settings.'] : [])],
            warning: 'Open CaltDHy, choose “Forgot password” and reset your password right away.'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'Your CaltDHy sign-in email was changed',
            lines: ['The CaltDHy account that used this email now signs in with ' + mention + '. You can no longer sign in with this email.'],
            warning: 'Contact us right away using the address on the CaltDHy Privacy page.'
        }),
        twoFactorDisabled: () => ({
            subject: 'Two-factor sign-in was turned off',
            lines: ['Two-factor sign-in was just turned off for the CaltDHy account linked to this email. A password is now enough to sign in.'],
            warning: 'Reset your password right away, then turn two-factor sign-in on again in Settings.'
        })
    },
    'zh-CN': {
        hello: '您好，',
        notRequested: '不是您本人的请求？', notChanged: '不是您本人的操作？',
        fallback: '如果按钮无法点击，请将以下链接复制并粘贴到浏览器中：',
        automatic: '此邮件由 CaltDHy（个人记账本）自动发送。',
        resetPassword: () => ({
            subject: '重置密码 – CaltDHy', title: '重置密码', action: '重置密码',
            lines: ['我们刚刚收到为此邮箱关联的 CaltDHy 账户重置密码的请求。请点击下方按钮继续：'],
            note: '注意：此链接在 **15 分钟**内有效，且只能使用一次。',
            warning: '请忽略此邮件，您的密码仍然安全，没有任何更改。切勿与他人分享或转发此邮件，因为持有此链接的任何人都可以重置您的密码。'
        }),
        verifyEmail: () => ({
            subject: '验证邮箱 – CaltDHy', title: '验证邮箱', action: '验证邮箱',
            lines: ['请验证此邮箱属于您本人，以完成 CaltDHy 账户设置。请点击下方按钮继续：'],
            note: '注意：此链接在 **24 小时**内有效，且只能使用一次。',
            warning: '请忽略此邮件。您的地址不会为任何账户完成验证。'
        }),
        confirmEmail: ({ mention }) => ({
            subject: '确认新的登录邮箱 – CaltDHy', title: '确认新的登录邮箱', action: '查看并确认',
            lines: ['使用 ' + mention + ' 登录的 CaltDHy 账户请求将此地址用作登录邮箱。在您确认之前不会有任何更改。请点击下方按钮继续：'],
            note: '注意：此链接在 **24 小时**内有效，且只能使用一次。',
            warning: '请忽略此邮件且不要确认。您的地址不会被关联到该账户。'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: '您的 CaltDHy 密码已更改',
            lines: ['此邮箱关联的 CaltDHy 账户的密码刚刚被更改。其他设备已退出登录。',
                ...(unlinked ? ['此邮箱此前从未验证，因此已移除关联的 Google/Facebook 登录和两步验证。您可以在设置中重新开启。'] : [])],
            warning: '请立即打开 CaltDHy，选择“忘记密码”并重置密码。'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'CaltDHy 登录邮箱已更改',
            lines: ['曾使用此邮箱的 CaltDHy 账户现已改用 ' + mention + ' 登录。您无法再使用此邮箱登录。'],
            warning: '请立即通过 CaltDHy 隐私政策页面上的地址联系我们。'
        }),
        twoFactorDisabled: () => ({
            subject: '两步验证已关闭',
            lines: ['此邮箱关联的 CaltDHy 账户的两步验证刚刚被关闭。现在仅凭密码即可登录。'],
            warning: '请立即重置密码，然后在设置中重新开启两步验证。'
        })
    }
};

const SANS = "font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
const INK = '#14261E', SOFT = '#4A5F55', GREEN = '#00734A';
const TABLE = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** Địa chỉ app để ghi ở chân thư và tải logo. Chỉ HTTPS: ứng dụng email không tải ảnh từ máy chủ thử nghiệm. */
function appSite() {
    try {
        const url = new URL(process.env.CLIENT_URL);
        return url.protocol === 'https:' ? { host: url.host, logo: url.origin + '/apple-touch-icon.png' } : null;
    } catch { return null; }
}

/**
 * Khung HTML chung. Bố cục bằng bảng và style viết thẳng vào thẻ vì nhiều ứng dụng email bỏ qua CSS khác. Địa chỉ app
 * ở chân thư là chữ thường, không phải liên kết: thư báo bảo mật không mang liên kết nào.
 */
function mailHtml({ lang, title, hello, lines, action, link, note, warningTitle, warning, fallback, automatic }) {
    const site = appSite();
    const paragraph = (text, style) => '<p style="margin:0 0 14px;' + style + '">' + text + '</p>';
    const body = [hello, ...lines].map(text => paragraph(escapeHtml(text), 'font-size:16px;line-height:1.6')).join('');
    const button = link ? TABLE + '><tr><td bgcolor="' + GREEN + '" style="border-radius:8px"><a href="' + escapeHtml(link) +
        '" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">' +
        escapeHtml(action) + '</a></td></tr></table>' : '';
    const small = 'font-size:14px;line-height:1.6;color:' + SOFT;
    return '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHtml(title) + '</title></head>' +
        '<body style="margin:0;padding:0;background:#F1FBF6">' +
        TABLE + ' width="100%" style="background:#F1FBF6"><tr><td align="center" style="padding:28px 14px">' +
        TABLE + ' width="100%" style="max-width:520px;background:#ffffff;text-align:left;color:' + INK + ';' + SANS + '">' +
        '<tr><td style="padding:26px 30px 18px">' + TABLE + '><tr>' +
        (site ? '<td style="padding-right:12px"><img src="' + escapeHtml(site.logo) + '" width="44" height="44" alt="" style="display:block;border-radius:10px"></td>' : '') +
        '<td style="font-size:19px;font-weight:700">CaltDHy</td></tr></table></td></tr>' +
        '<tr><td style="padding:0 30px 10px"><h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;font-weight:700">' +
        escapeHtml(title) + '</h1>' + body + button +
        (note ? paragraph(escapeHtml(note).replace(/\*\*(.+?)\*\*/g, '<b style="white-space:nowrap;color:' + INK + '">$1</b>'), 'padding-top:14px;' + small) : '') +
        '</td></tr><tr><td style="padding:0 30px 14px"><div style="border-top:2px dashed #B9D8C9;padding-top:20px">' +
        '<p style="margin:0 0 6px;font-size:15px;font-weight:700">' + escapeHtml(warningTitle) + '</p>' + paragraph(escapeHtml(warning), small) +
        (link ? '<p style="margin:20px 0 4px;font-size:13px;line-height:1.5;color:' + SOFT + '">' + escapeHtml(fallback) + '</p>' +
            '<p style="margin:0 0 14px;font-size:12px;line-height:1.5;word-break:break-all"><a href="' + escapeHtml(link) + '" style="color:' + GREEN + '">' +
            escapeHtml(link) + '</a></p>' : '') +
        '</div></td></tr></table><p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:' + SOFT + ';' + SANS + '">' +
        escapeHtml(automatic) + (site ? '<br>' + escapeHtml(site.host) : '') + '</p></td></tr></table></body></html>';
}
/** @typedef {'resetPassword' | 'verifyEmail' | 'confirmEmail' | 'passwordChanged' | 'emailChanged' | 'twoFactorDisabled'} AccountMailKind */
/**
 * @param {AccountMailKind} kind
 * @param {{ to: string, locale?: string, link?: string, mention?: string, unlinked?: boolean, anonymous?: boolean }} options
 *   `anonymous`: người chưa đăng nhập yêu cầu, xem sendAccountEmail.
 *   `mention`: địa chỉ còn lại của lần đổi email, chỉ hiện dạng che bớt.
 */
async function sendAccountMail(kind, { to, locale, link, mention, unlinked, anonymous }) {
    const lang = Object.hasOwn(ACCOUNT_MAIL, locale || '') ? locale : 'vi';
    const copy = ACCOUNT_MAIL[lang];
    const { subject, title = subject, action, lines, note, warning } = copy[kind]({ mention: mention ? maskEmail(mention) : '', unlinked });
    // Thư có liên kết là một yêu cầu đang chờ; thư không có liên kết báo một việc đã xong.
    const warningTitle = link ? copy.notRequested : copy.notChanged;
    await sendAccountEmail({
        to, subject,
        html: mailHtml({ lang, title, hello: copy.hello, lines, action, link, note, warningTitle, warning,
            fallback: copy.fallback, automatic: copy.automatic }),
        text: [copy.hello, ...lines, ...(link ? [action + ': ' + link] : []), ...(note ? [note.replaceAll('**', '')] : []),
            warningTitle + '\n' + warning, [copy.automatic, appSite()?.host].filter(Boolean).join('\n')].join('\n\n')
    }, { anonymous });
}

/**
 * Báo cho chủ tài khoản một thay đổi bảo mật ĐÃ xong. Không chờ và không ném lỗi: thư chậm hay hỏng không được làm
 * hỏng thao tác chính. Chưa cấu hình gửi thư thì bỏ qua.
 * @param {AccountMailKind} kind
 * @param {{ email: string, preferences?: any }} user người nhận, ở địa chỉ `email`
 * @param {{ mention?: string, unlinked?: boolean }} [details]
 */
function notifyAccountChange(kind, user, details = {}) {
    if (!configuredProvider()) return;
    sendAccountMail(kind, { to: user.email, locale: user.preferences?.notifications?.locale, ...details })
        .catch(error => logFailure('[auth] notice_delivery_failed', error));
}

module.exports = { configuredProvider, sendAccountEmail, sendAccountMail, notifyAccountChange };
