'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const vite = path.join(root, 'frontEnd-react/node_modules/vite/bin/vite.js');
// --clearScreen false: mặc định Vite xóa màn hình khi khởi động, làm mất cảnh báo database vừa in.
const viteArgs = [vite, '--host', '127.0.0.1', '--port', '5173', '--strictPort', '--clearScreen', 'false'];

/** MONGODB_URI mà server.js sẽ dùng: biến môi trường thật trước, rồi tới backEnd/server/.env. */
function configuredUri(env = process.env, envFile = path.join(root, 'backEnd/server/.env')) {
    if (env.MONGODB_URI !== undefined) return env.MONGODB_URI;
    try {
        const dotenv = createRequire(path.join(root, 'backEnd/server/package.json'))('dotenv');
        return dotenv.parse(fs.readFileSync(envFile)).MONGODB_URI;
    } catch {
        return undefined; // chưa có file .env
    }
}

/**
 * Máy chủ và tên database trong URI; không bao giờ trả về tài khoản, mật khẩu hay tham số. Mọi nhóm của mẫu
 * đều loại ký tự "@", nên URI có mật khẩu viết sai (chưa mã hóa @ / ? #) không khớp và không in ra gì.
 */
function parseDatabaseUri(uri) {
    const match = /^mongodb(\+srv)?:\/\/(?:[^/?#@]*@)?([^/?#@]+)(?:\/([^/?#@]*))?(?:\?[^#@]*)?$/.exec(uri);
    if (!match) return null;
    const [, srv, authority, name] = match;
    const hosts = authority.split(',');
    if (!hosts.every(host => /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(:\d+)?$/i.test(host))) return null;
    const local = !srv && hosts.every(host =>
        /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\]|[a-z0-9-]+\.localhost)(:\d+)?$/i.test(host));
    return { hosts: hosts.join(', '), database: name || 'test', local };
}

const DEV_DATABASE_HELP = [
    'Muốn thử mà không đụng dữ liệu thật, dùng database dev riêng trong backEnd/server/.env:',
    '  - đổi tên database ở cuối MONGODB_URI thành caltdhy_dev (ví dụ .../caltdhy_dev?retryWrites=true),',
    '  - hoặc trỏ tới MongoDB replica set chạy ngay trên máy (mongodb://127.0.0.1:27017/caltdhy_dev?replicaSet=rs0).'
];

/** Những dòng in ra trước khi chạy. Chỉ cảnh báo, không chặn. */
function databaseNotice(uri) {
    if (!uri) return { warning: false, lines: ['Chưa đặt MONGODB_URI: backend sẽ không khởi động được.'] };
    const found = parseDatabaseUri(uri);
    if (!found) {
        return { warning: true, lines: ['CẢNH BÁO: không đọc được máy chủ trong MONGODB_URI nên không biết đây có phải database thật không.',
            'Tài khoản và mật khẩu có ký tự đặc biệt phải được mã hóa (percent-encode).', ...DEV_DATABASE_HELP] };
    }
    const summary = 'Database: máy chủ ' + found.hosts + ' · database ' + found.database;
    if (found.local) return { warning: false, lines: [summary] };
    return { warning: true, lines: [summary,
        'CẢNH BÁO: database TỪ XA, không nằm trên máy này. Thao tác ở localhost sẽ ghi thẳng vào đó.',
        ...DEV_DATABASE_HELP,
        'Nếu đây đã là database dev riêng thì bỏ qua cảnh báo này.'] };
}

function printNotice({ warning, lines }) {
    if (!warning) return console.log(lines.join('\n'));
    const rule = '='.repeat(78);
    const text = [rule, ...lines, rule].join('\n');
    console.warn(process.stderr.isTTY ? '\x1b[1;33m' + text + '\x1b[0m' : text);
}

function main() {
    if (Number(process.versions.node.split('.')[0]) < 24 || !fs.existsSync(vite)) {
        console.error('Development requires Node.js 24+ and installed project dependencies.');
        process.exit(1);
    }
    printNotice(databaseNotice(configuredUri()));
    // Vite's API proxy targets this fixed local backend port.
    const env = { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '24127' };
    const children = new Set();
    let stopping = false;
    let exitCode = 0;
    let deadline;
    function stop(code) {
        if (stopping) return;
        stopping = true;
        exitCode = code;
        for (const child of children) child.kill('SIGTERM');
        deadline = setTimeout(() => {
            for (const child of children) child.kill('SIGKILL');
        }, 5000);
        deadline.unref();
        if (!children.size) process.exitCode = exitCode;
    }
    function start(args, cwd) {
        const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
        children.add(child);
        const finished = (code) => {
            if (!children.delete(child)) return;
            if (!stopping) stop(code || 1);
            if (!children.size) {
                clearTimeout(deadline);
                process.exitCode = exitCode;
            }
        };
        child.once('error', () => finished(1));
        child.once('exit', finished);
    }
    process.once('SIGINT', () => stop(130));
    process.once('SIGTERM', () => stop(143));
    start(['server.js'], path.join(root, 'backEnd/server'));
    start(viteArgs, path.join(root, 'frontEnd-react'));
    console.log('Development UI: http://127.0.0.1:5173. Wait for both services to report ready.');
}

if (require.main === module) main();

module.exports = { configuredUri, databaseNotice, viteArgs };
