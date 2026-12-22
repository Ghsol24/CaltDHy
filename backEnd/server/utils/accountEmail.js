'use strict';

const nodemailer = require('nodemailer');
const { validEmail } = require('./emailAddress');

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
        confirmEmail: ({ from }) => ({
            subject: 'Xác nhận email đăng nhập mới – CaltDHy', action: 'Xem và xác nhận email mới',
            lines: ['Tài khoản CaltDHy đang đăng nhập bằng ' + from + ' muốn chuyển sang dùng địa chỉ này làm email đăng nhập.',
                'Email chỉ đổi sau khi bạn xác nhận. Liên kết có hạn 24 giờ.'],
            footer: 'Nếu bạn không yêu cầu, hãy bỏ qua thư này và đừng xác nhận: địa chỉ của bạn sẽ không bị gắn vào tài khoản đó.'
        })
    },
    en: {
        hello: 'Hello,',
        confirmEmail: ({ from }) => ({
            subject: 'Confirm your new sign-in email – CaltDHy', action: 'Review and confirm the new email',
            lines: ['The CaltDHy account that signs in with ' + from + ' asked to use this address as its sign-in email.',
                'Nothing changes until you confirm. The link lasts 24 hours.'],
            footer: 'If you did not ask for this, ignore this email and do not confirm: your address will not be attached to that account.'
        })
    },
    'zh-CN': {
        hello: '您好，',
        confirmEmail: ({ from }) => ({
            subject: '确认新的登录邮箱 – CaltDHy', action: '查看并确认新邮箱',
            lines: ['使用 ' + from + ' 登录的 CaltDHy 账户请求将此地址用作登录邮箱。', '在您确认之前不会有任何更改。链接有效期为 24 小时。'],
            footer: '如果这不是您本人的请求，请忽略此邮件且不要确认：您的地址不会被关联到该账户。'
        })
    }
};
/**
 * @param {'confirmEmail'} kind
 * @param {{ to: string, locale?: string, link?: string, from?: string }} options `from` là email hiện tại, được che bớt.
 */
async function sendAccountMail(kind, { to, locale, link, from }) {
    const copy = ACCOUNT_MAIL[locale] || ACCOUNT_MAIL.vi;
    const { subject, action, lines, footer } = copy[kind]({ from: from ? maskEmail(from) : '' });
    const paragraph = text => '<p>' + escapeHtml(text) + '</p>';
    await sendAccountEmail({
        to, subject,
        html: [copy.hello, ...lines].map(paragraph).join('') +
            (link ? '<p><a href="' + escapeHtml(link) + '">' + escapeHtml(action) + '</a></p>' : '') + paragraph(footer),
        text: [copy.hello, ...lines, ...(link ? [action + ': ' + link] : []), footer].join('\n\n')
    });
}

module.exports = { configuredProvider, sendAccountEmail, sendAccountMail, escapeHtml };
