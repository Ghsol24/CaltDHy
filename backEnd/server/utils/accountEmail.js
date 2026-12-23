'use strict';

const nodemailer = require('nodemailer');
const { validEmail } = require('./emailAddress');
const { logFailure } = require('./requestLog');

function configuredProvider() {
    const provider = process.env.EMAIL_PROVIDER || (process.env.BREVO_API_KEY ? 'brevo' : 'gmail');
    if (provider === 'brevo' && process.env.BREVO_API_KEY && validEmail(process.env.EMAIL_FROM)) {
        return 'brevo';
    }
    if (provider === 'gmail' && validEmail(process.env.GMAIL_USER) && process.env.GMAIL_PASS) {
        return 'gmail';
    }
    return null;
}

async function sendAccountEmail({ to, subject, html, text }) {
    const provider = configuredProvider();
    if (!provider) throw new Error('Email unavailable.');

    if (provider === 'brevo') {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                accept: 'application/json',
                'content-type': 'application/json',
                'api-key': process.env.BREVO_API_KEY
            },
            body: JSON.stringify({
                sender: { name: 'CaltDHy', email: process.env.EMAIL_FROM },
                to: [{ email: to }], subject, htmlContent: html, textContent: text
            }),
            signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error('Email delivery rejected.');
        return;
    }

    const transporter = nodemailer.createTransport({
        service: 'gmail', logger: false, debug: false,
        disableFileAccess: true, disableUrlAccess: true,
        auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_PASS }
    });
    await transporter.sendMail({
        from: '"CaltDHy" <' + process.env.GMAIL_USER + '>', to, subject, html, text
    });
}

const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** e***@example.com: đủ để chủ tài khoản nhận ra, không đưa nguyên địa chỉ cho người nhận khác. */
const maskEmail = email => email.replace(/^(.)[^@]*/, '$1***');

/**
 * Thư về tài khoản, bằng ngôn ngữ thông báo người dùng đã chọn. Không đưa tên hiển thị vào: thư có thể tới
 * hộp thư của người khác, mà tên là chữ tự do do chủ tài khoản đặt.
 */
const ACCOUNT_MAIL = {
    vi: {
        hello: 'Xin chào,',
        confirmEmail: ({ mention }) => ({
            subject: 'Xác nhận email đăng nhập mới – CaltDHy', action: 'Xem và xác nhận email mới',
            lines: ['Tài khoản CaltDHy đang đăng nhập bằng ' + mention + ' muốn chuyển sang dùng địa chỉ này làm email đăng nhập.',
                'Email chỉ đổi sau khi bạn xác nhận. Liên kết có hạn 24 giờ.'],
            footer: 'Nếu bạn không yêu cầu, hãy bỏ qua thư này và đừng xác nhận: địa chỉ của bạn sẽ không bị gắn vào tài khoản đó.'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: 'Mật khẩu CaltDHy của bạn đã được thay đổi',
            lines: ['Mật khẩu của tài khoản CaltDHy dùng địa chỉ này vừa được thay đổi. Các thiết bị khác đã bị đăng xuất.',
                ...(unlinked ? ['Email này trước đó chưa được xác minh nên liên kết Google/Facebook và xác thực hai lớp đã được gỡ. Bạn có thể bật lại trong Cài đặt.'] : [])],
            footer: 'Nếu không phải bạn, hãy mở CaltDHy, chọn “Quên mật khẩu” và đặt lại mật khẩu ngay.'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'Email đăng nhập CaltDHy đã được thay đổi',
            lines: ['Tài khoản CaltDHy từng dùng địa chỉ này vừa chuyển sang đăng nhập bằng ' + mention + '. Địa chỉ này không còn đăng nhập được nữa.'],
            footer: 'Nếu không phải bạn, hãy liên hệ ngay với chúng tôi theo địa chỉ ở trang Quyền riêng tư của CaltDHy.'
        }),
        twoFactorDisabled: () => ({
            subject: 'Đã tắt xác thực hai lớp',
            lines: ['Xác thực hai lớp của tài khoản CaltDHy dùng địa chỉ này vừa bị tắt. Từ giờ chỉ cần mật khẩu để đăng nhập.'],
            footer: 'Nếu không phải bạn, hãy đặt lại mật khẩu ngay rồi bật lại xác thực hai lớp trong Cài đặt.'
        })
    },
    en: {
        hello: 'Hello,',
        confirmEmail: ({ mention }) => ({
            subject: 'Confirm your new sign-in email – CaltDHy', action: 'Review and confirm the new email',
            lines: ['The CaltDHy account that signs in with ' + mention + ' asked to use this address as its sign-in email.',
                'Nothing changes until you confirm. The link lasts 24 hours.'],
            footer: 'If you did not ask for this, ignore this email and do not confirm: your address will not be attached to that account.'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: 'Your CaltDHy password was changed',
            lines: ['The password of the CaltDHy account that uses this address was just changed. Other devices were signed out.',
                ...(unlinked ? ['This email had never been verified, so linked Google/Facebook sign-in and two-factor sign-in were removed. You can turn them on again in Settings.'] : [])],
            footer: 'If this was not you, open CaltDHy, choose “Forgot password” and reset the password right away.'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'Your CaltDHy sign-in email was changed',
            lines: ['The CaltDHy account that used this address now signs in with ' + mention + '. This address can no longer sign in.'],
            footer: 'If this was not you, contact us right away using the address on the CaltDHy Privacy page.'
        }),
        twoFactorDisabled: () => ({
            subject: 'Two-factor sign-in was turned off',
            lines: ['Two-factor sign-in was just turned off for the CaltDHy account that uses this address. A password is now enough to sign in.'],
            footer: 'If this was not you, reset your password right away and turn two-factor sign-in on again in Settings.'
        })
    },
    'zh-CN': {
        hello: '您好，',
        confirmEmail: ({ mention }) => ({
            subject: '确认新的登录邮箱 – CaltDHy', action: '查看并确认新邮箱',
            lines: ['使用 ' + mention + ' 登录的 CaltDHy 账户请求将此地址用作登录邮箱。', '在您确认之前不会有任何更改。链接有效期为 24 小时。'],
            footer: '如果这不是您本人的请求，请忽略此邮件且不要确认：您的地址不会被关联到该账户。'
        }),
        passwordChanged: ({ unlinked }) => ({
            subject: '您的 CaltDHy 密码已更改',
            lines: ['使用此地址的 CaltDHy 账户的密码刚刚被更改。其他设备已退出登录。',
                ...(unlinked ? ['此邮箱此前从未验证，因此已移除关联的 Google/Facebook 登录和两步验证。您可以在设置中重新开启。'] : [])],
            footer: '如果这不是您本人的操作，请立即打开 CaltDHy，选择“忘记密码”并重置密码。'
        }),
        emailChanged: ({ mention }) => ({
            subject: 'CaltDHy 登录邮箱已更改',
            lines: ['曾使用此地址的 CaltDHy 账户现已改用 ' + mention + ' 登录。此地址已无法登录。'],
            footer: '如果这不是您本人的操作，请立即通过 CaltDHy 隐私政策页面上的地址联系我们。'
        }),
        twoFactorDisabled: () => ({
            subject: '两步验证已关闭',
            lines: ['使用此地址的 CaltDHy 账户的两步验证刚刚被关闭。现在仅凭密码即可登录。'],
            footer: '如果这不是您本人的操作，请立即重置密码，并在设置中重新开启两步验证。'
        })
    }
};
/** @typedef {'confirmEmail' | 'passwordChanged' | 'emailChanged' | 'twoFactorDisabled'} AccountMailKind */
/**
 * @param {AccountMailKind} kind
 * @param {{ to: string, locale?: string, link?: string, mention?: string, unlinked?: boolean }} options
 *   `mention`: địa chỉ còn lại của lần đổi email, chỉ hiện dạng che bớt.
 */
async function sendAccountMail(kind, { to, locale, link, mention, unlinked }) {
    const copy = ACCOUNT_MAIL[locale] || ACCOUNT_MAIL.vi;
    const { subject, action, lines, footer } = copy[kind]({ mention: mention ? maskEmail(mention) : '', unlinked });
    const paragraph = text => '<p>' + escapeHtml(text) + '</p>';
    await sendAccountEmail({
        to, subject,
        html: [copy.hello, ...lines].map(paragraph).join('') +
            (link ? '<p><a href="' + escapeHtml(link) + '">' + escapeHtml(action) + '</a></p>' : '') + paragraph(footer),
        text: [copy.hello, ...lines, ...(link ? [action + ': ' + link] : []), footer].join('\n\n')
    });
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

module.exports = { configuredProvider, sendAccountEmail, sendAccountMail, notifyAccountChange, escapeHtml };
