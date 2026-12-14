'use strict';
const mongoose = require('mongoose');
const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');

const SAFE = Number.MAX_SAFE_INTEGER;

function integer(value) {
    if (!Number.isSafeInteger(value)) throw new Error('Invalid stored money value.');
    return BigInt(value);
}

// An aggregation sum is a plain number while it fits, or a BSON Long once it is large.
function sumValue(value) {
    if (typeof value === 'number') return integer(value);
    if (value && value._bsontype === 'Long') return BigInt(value.toString());
    throw new Error('Invalid stored money value.');
}

// A stored amount or fee that is not a number, has a fraction or leaves the safe integer range.
const invalidMoney = field => ({
    $or: [
        { $not: [{ $isNumber: field }] },
        { $ne: [field, { $trunc: [field, 0] }] },
        { $gt: [{ $abs: field }, SAFE] }
    ]
});

// Số dư mỗi ví = số dư ban đầu + tổng các "chân" tiền của giao dịch, cộng gộp ngay trong MongoDB
// thay vì kéo toàn bộ giao dịch về server. Thu nhập cộng vào ví; chi tiêu trừ tiền + phí; chuyển
// khoản trừ tiền + phí ở ví nguồn và cộng tiền ở ví đích. Cộng bằng số nguyên 64 bit ($toLong) nên
// không sai số; giá trị lưu sai (lẻ, ngoài miền an toàn) vẫn bị từ chối như trước. Chạy trong phiên
// transaction đang mở nhờ transactionAsyncLocalStorage, nên thấy đúng dữ liệu vừa ghi.
//
// Đã đo 12/2026: 1.000 giao dịch ~4 ms, 5.000 ~17 ms, 20.000 ~70 ms. Thời gian nằm ở việc kiểm và cộng từng số
// tiền, không ở việc đọc: index phủ đủ các trường { userId, type, walletId, toWalletId, amount, fee } không
// phải mở giao dịch nào nhưng lại chậm hơn khoảng 15%, nên không thêm.
/**
 * @param {unknown} userId
 * @param {Array<{ _id: unknown, initialBalance: number }> | null} [knownWallets] Mọi ví của tài khoản, KỂ CẢ ví
 *   đã đóng, nếu người gọi vừa đọc xong; thiếu ví thì giao dịch trỏ tới ví đó bị coi là sổ hỏng và báo lỗi.
 * @returns {Promise<Record<string, number>>}
 */
async function getAllWalletBalances(userId, knownWallets = null) {
    const wallets = knownWallets || await Wallet.find({ userId }).select('_id initialBalance').lean();
    const balances = new Map(wallets.map(wallet => [wallet._id.toString(), integer(wallet.initialBalance)]));
    const badMoney = { $or: [invalidMoney('$amount'), invalidMoney('$fee')] };
    const legs = await Transaction.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
        { $project: {
            _id: 0,
            amount: { $ifNull: ['$amount', 0] },
            fee: { $ifNull: ['$fee', 0] },
            leg: { $switch: {
                branches: [
                    { case: { $eq: ['$type', 'income'] }, then: [{ wallet: '$walletId', sign: 1, withFee: 0 }] },
                    { case: { $eq: ['$type', 'expense'] }, then: [{ wallet: '$walletId', sign: -1, withFee: 1 }] },
                    { case: { $eq: ['$type', 'transfer'] }, then: [
                        { wallet: '$walletId', sign: -1, withFee: 1 },
                        { wallet: '$toWalletId', sign: 1, withFee: 0 }
                    ] }
                ],
                default: []
            } }
        } },
        { $unwind: '$leg' },
        { $match: { 'leg.wallet': { $ne: null } } },
        { $group: {
            _id: '$leg.wallet',
            invalid: { $sum: { $cond: [badMoney, 1, 0] } },
            total: { $sum: { $cond: [badMoney, 0, { $multiply: ['$leg.sign', { $add: [
                { $toLong: '$amount' },
                { $multiply: ['$leg.withFee', { $toLong: '$fee' }] }
            ] }] }] } }
        } }
    ]);
    for (const row of legs) {
        if (row.invalid) throw new Error('Invalid stored money value.');
        const key = row._id.toString();
        if (!balances.has(key)) throw new Error('Ledger references a missing wallet.');
        balances.set(key, balances.get(key) + sumValue(row.total));
    }
    const result = {};
    let total = 0n;
    for (const [id, value] of balances) {
        if (value > BigInt(SAFE) || value < BigInt(-SAFE)) {
            throw new Error('Balance exceeds safe integer range.');
        }
        result[id] = Number(value);
        total += value;
    }
    if (total > BigInt(SAFE) || total < BigInt(-SAFE)) {
        throw new Error('Total exceeds safe integer range.');
    }
    return result;
}
async function getWalletBalance(userId, walletId) {
    const balances = await getAllWalletBalances(userId);
    const value = balances[String(walletId)];
    if (value === undefined) throw new Error('Wallet not found.');
    return value;
}
module.exports = { getWalletBalance, getAllWalletBalances };
