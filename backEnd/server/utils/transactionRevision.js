'use strict';
// Nhật ký sửa/xóa/khôi phục giao dịch. Mọi route đổi giao dịch đã có đều ghi qua đây, để bản chụp luôn cùng một dạng.
const TransactionRevision = require('../models/TransactionRevision');
const { snapshotTags } = require('./transactionExtras');

function transactionSnapshot(transaction) {
    const json = transaction.toJSON();
    return {
        id: json.id,
        type: json.type,
        desc: json.desc || '',
        amount: json.amount,
        category: json.category,
        date: json.date,
        walletId: json.walletId || null,
        toWalletId: json.toWalletId || null,
        fee: json.fee || 0,
        jarId: json.jarId || null,
        installmentId: json.installmentId || null,
        systemGenerated: Boolean(json.systemGenerated),
        period: json.period || null,
        tags: snapshotTags(json.tags),
        note: json.note || ''
    };
}

// before + after = update, before only = delete, after only = restore.
async function recordTransactionRevision(req, before, after) {
    const changedFields = Object.keys(before || after).filter(field => field !== 'id' &&
        (!before || !after || before[field] !== after[field]));
    if (!changedFields.length) return;
    // Mongoose's transactionAsyncLocalStorage joins the financialRequest session.
    // A failed balance check or retry rolls back both this audit and the ledger edit.
    await TransactionRevision.create({
        userId: req.user.id,
        transactionId: (before || after).id,
        action: !before ? 'restore' : after ? 'update' : 'delete',
        actorId: req.user.id,
        actorName: req.user.name,
        changedFields,
        before,
        after
    });
}

module.exports = { transactionSnapshot, recordTransactionRevision };
