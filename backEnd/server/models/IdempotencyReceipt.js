'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    status: { type: Number, required: true },
    // Câu trả lời đã gửi, để phát lại đúng như vậy khi client gửi lại. Có đúng một trong hai dạng:
    // - body: câu trả lời ngắn, như mọi biên nhận cũ. bodyJson kèm theo khi có khóa mà Mongoose lược mất.
    // - bodyGzip: câu trả lời JSON dài hơn 2 KB, nén gzip (P2-12). Hũ trả về cả lịch sử nên không nén thì 200 lần
    //   nạp chiếm 2,5 MB.
    // Nếu phải lùi về bản server chưa biết bodyGzip: khóa vẫn khớp nên lệnh gửi lại KHÔNG ghi thêm lần nữa, nhưng
    // bản cũ không thấy body nên trả về thân rỗng; giao diện báo "chưa xác nhận" và tải lại trang là thấy đúng số
    // liệu. Biên nhận ngắn và biên nhận cũ vẫn phát lại bình thường. Không cần chuyển đổi dữ liệu theo chiều nào.
    body: { type: mongoose.Schema.Types.Mixed, required() { return !this.bodyGzip; } },
    bodyJson: { type: String },
    bodyGzip: { type: Buffer }
}, { timestamps: true });
// No TTL: an old retry must never create another financial entry.
schema.index({ userId: 1, key: 1 }, { unique: true });
module.exports = mongoose.model('IdempotencyReceipt', schema);
