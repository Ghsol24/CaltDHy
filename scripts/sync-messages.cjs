'use strict';
// Chép danh sách thông báo từ backend (bản gốc) sang frontend. Hai nửa giữ bản riêng để chạy độc lập được.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const MESSAGES_SOURCE = path.join(root, 'backEnd/server/i18n/apiMessages.mjs');
const MESSAGES_COPY = path.join(root, 'frontEnd-react/src/i18n/apiMessages.mjs');
if (require.main === module) {
    fs.copyFileSync(MESSAGES_SOURCE, MESSAGES_COPY);
    console.log('Đã chép thông báo từ backend sang frontend.');
}
module.exports = { MESSAGES_SOURCE, MESSAGES_COPY };
