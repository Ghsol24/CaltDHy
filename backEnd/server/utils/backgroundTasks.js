'use strict';

const { logFailure } = require('./requestLog');

/**
 * Việc làm tiếp SAU khi đã trả lời người dùng. Được giữ lại ở đây để lúc tắt máy chủ (mỗi lần deploy) còn chờ nó
 * xong rồi mới ngắt database, và để test biết khi nào đã xong.
 * @type {Set<Promise<void>>}
 */
const pending = new Set();

/**
 * @param {string} event Tên sự kiện cố định ghi vào log khi `work` ném lỗi, ví dụ '[auth] email_request_failed'
 * @param {() => unknown} work
 */
function runInBackground(event, work) {
    /** @type {Promise<void>} */
    const task = Promise.resolve().then(work)
        .then(() => {}, error => logFailure(event, error))
        .finally(() => { pending.delete(task); });
    pending.add(task);
}

/** Chờ mọi việc nền, kể cả việc được thêm trong lúc chờ. */
async function drainBackground() {
    while (pending.size) await Promise.all(pending);
}

module.exports = { runInBackground, drainBackground };
