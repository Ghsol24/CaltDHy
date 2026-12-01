'use strict';

/**
 * Dọn dữ liệu của ba tính năng đã gỡ: chia hóa đơn, ảnh hóa đơn và ngân sách nâng cao.
 *  - xóa collection transactionattachments;
 *  - $unset splitGroupId trong transactions (và trong ảnh chụp before/after của
 *    transactionrevisions), xóa index userId_1_splitGroupId_1;
 *  - $unset budget trong financesettings.
 * Mặc định dry-run: chỉ đếm và in số bản ghi sẽ đổi. Thêm --apply mới ghi thật.
 * Không tự nạp .env và không dùng connection của ứng dụng. Sao lưu DB trước khi --apply;
 * chỉ chạy trên production khi chủ dự án đã đồng ý.
 */
const mongoose = require('mongoose');

const QUERY_TIMEOUT_MS = 10000;
const ENVIRONMENTS = new Set(['development', 'test', 'staging', 'production']);
const SYSTEM_DATABASES = new Set(['admin', 'config', 'local']);
const ATTACHMENTS = 'transactionattachments';
const SPLIT_INDEX = 'userId_1_splitGroupId_1';

class MigrationError extends Error {
    constructor(message) {
        super(message);
        this.name = 'MigrationError';
    }
}

function validateOptions({ mongoUri, expectedDb, apply }) {
    if (!ENVIRONMENTS.has(process.env.NODE_ENV)) {
        throw new MigrationError('Phải đặt NODE_ENV: development, test, staging hoặc production.');
    }
    if (typeof mongoUri !== 'string' || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
        throw new MigrationError('Cần DROP_EXTRAS_MONGODB_URI riêng cho migration.');
    }
    if (typeof expectedDb !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(expectedDb) ||
        SYSTEM_DATABASES.has(expectedDb.toLowerCase())) {
        throw new MigrationError('Cần --database là tên database ứng dụng hợp lệ; không dùng database hệ thống.');
    }
    if (typeof apply !== 'boolean') {
        throw new MigrationError('apply phải là boolean.');
    }
}

async function migrate({ mongoUri = process.env.DROP_EXTRAS_MONGODB_URI, expectedDb, apply = false } = {}) {
    validateOptions({ mongoUri, expectedDb, apply });
    const connection = mongoose.createConnection(mongoUri, {
        autoCreate: false,
        autoIndex: false,
        bufferCommands: false,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 30000,
        maxPoolSize: 2
    });

    try {
        await connection.asPromise();
        if (connection.name !== expectedDb) {
            throw new MigrationError('Database trong URI không khớp --database; đã dừng.');
        }
        const db = connection.db;
        const options = { maxTimeMS: QUERY_TIMEOUT_MS };
        const exists = async name => (await db.listCollections({ name }, { nameOnly: true }).toArray()).length > 0;

        const hasAttachments = await exists(ATTACHMENTS);
        const hasTransactions = await exists('transactions');
        const splitFilter = { splitGroupId: { $exists: true } };
        const revisionFilter = { $or: [{ 'before.splitGroupId': { $exists: true } }, { 'after.splitGroupId': { $exists: true } }] };
        const budgetFilter = { budget: { $exists: true } };
        const counts = {
            attachments: hasAttachments ? await db.collection(ATTACHMENTS).countDocuments({}, options) : 0,
            transactionsWithSplitGroupId: await db.collection('transactions').countDocuments(splitFilter, options),
            revisionsWithSplitGroupId: await db.collection('transactionrevisions').countDocuments(revisionFilter, options),
            financeSettingsWithBudget: await db.collection('financesettings').countDocuments(budgetFilter, options)
        };
        const splitIndex = hasTransactions &&
            (await db.collection('transactions').indexes()).some(index => index.name === SPLIT_INDEX);
        const plan = { dropAttachmentsCollection: hasAttachments, dropSplitGroupIndex: splitIndex };

        if (!apply) return { mode: 'dry-run', database: expectedDb, counts, plan };

        // Mỗi bước tự an toàn khi chạy lại: điều kiện $exists sẽ không còn khớp ở lần sau.
        const result = {
            transactions: (await db.collection('transactions').updateMany(splitFilter,
                { $unset: { splitGroupId: '' } }, options)).modifiedCount,
            revisions: (await db.collection('transactionrevisions').updateMany(revisionFilter,
                { $unset: { 'before.splitGroupId': '', 'after.splitGroupId': '' } }, options)).modifiedCount,
            financeSettings: (await db.collection('financesettings').updateMany(budgetFilter,
                { $unset: { budget: '' } }, options)).modifiedCount,
            droppedSplitGroupIndex: false,
            droppedAttachmentsCollection: false
        };
        if (splitIndex) {
            await db.collection('transactions').dropIndex(SPLIT_INDEX);
            result.droppedSplitGroupIndex = true;
        }
        if (hasAttachments) {
            result.droppedAttachmentsCollection = await db.collection(ATTACHMENTS).drop();
        }
        return { mode: 'applied', database: expectedDb, counts, result };
    } finally {
        await connection.close().catch(() => {
            console.error('Cảnh báo: không thể xác nhận kết nối migration đã đóng.');
        });
    }
}

function parseArgs(args) {
    const options = { apply: false };
    const seen = new Set();
    for (let i = 0; i < args.length; i += 1) {
        const flag = args[i];
        if (!['--database', '--apply', '--dry-run'].includes(flag)) {
            throw new MigrationError('Tham số không hợp lệ. Dùng --help để xem hướng dẫn.');
        }
        if (seen.has(flag)) throw new MigrationError('Không được lặp lại tham số.');
        seen.add(flag);
        if (flag === '--apply') options.apply = true;
        if (flag === '--database') {
            const value = args[++i];
            if (!value || value.startsWith('--')) throw new MigrationError('Thiếu giá trị cho --database.');
            options.expectedDb = value;
        }
    }
    if (seen.has('--apply') && seen.has('--dry-run')) {
        throw new MigrationError('Không dùng --apply và --dry-run cùng lúc.');
    }
    return options;
}

async function main() {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--help') {
        console.log([
            'Dọn dữ liệu chia hóa đơn, ảnh hóa đơn và ngân sách nâng cao; mặc định dry-run.',
            'Đặt NODE_ENV và DROP_EXTRAS_MONGODB_URI qua môi trường; không tự đọc .env.',
            'Không truyền URI hoặc credential trên dòng lệnh.',
            'Xem trước: npm run migrate:drop-extras -- --database <database>',
            'Thực thi:  npm run migrate:drop-extras -- --database <database> --apply',
            'Sao lưu DB trước khi --apply. Chạy lại an toàn: bước đã xong sẽ không đổi gì thêm.'
        ].join('\n'));
        return;
    }
    console.log(JSON.stringify(await migrate(parseArgs(args)), null, 2));
}

if (require.main === module) {
    main().catch(error => {
        process.exitCode = 1;
        console.error(error instanceof MigrationError
            ? error.message
            : 'Migration không xác nhận thành công. Đối soát database trước khi chạy lại; chi tiết lỗi nhạy cảm không được in ra.');
    });
}

module.exports = { migrate };
