# Kiểm tra kiểu (JSDoc + TypeScript)

Mã vẫn là JavaScript. TypeScript chỉ đọc mã và chú thích JSDoc để bắt lỗi kiểu; không biên dịch, không sinh file, không đổi cách chạy.

## Cách chạy

```bash
npm run typecheck
```

Lệnh chạy lần lượt hai cấu hình ở root:

| Cấu hình | Môi trường | Phạm vi |
|---|---|---|
| `tsconfig.frontend.json` | trình duyệt, ES module, Vite (`import.meta.env`) | `frontEnd-react/src/utils/`, `stores/`, `services/` (trừ `services/authBootstrap.js`) |
| `tsconfig.backend.json` | Node 24, CommonJS | `backEnd/server/utils/`, `models/` |

Cả hai dùng `allowJs`, `checkJs`, `noEmit`, `strict: false`. CI chạy lệnh này trong job `lint` của `.github/workflows/test.yml`.

Cần cài đủ ba bộ phụ thuộc (root, `frontEnd-react`, `backEnd/server`): TypeScript nằm ở root, còn kiểu của `zustand`, `vite`, `mongoose`… nằm trong `node_modules` của từng phần.

Chỉ kiểm tra file `.js`/`.mjs`; chưa kiểm tra `.jsx` và `routes/`.

**Phạm vi thực tế rộng hơn `include`:** TypeScript kiểm tra cả những file mà phạm vi import tới. Vì vậy:

- `services/` và `models/` được đưa thẳng vào `include` (đợt 18A): `stores/` import `services/`, `backEnd/server/utils/` import `models/`, nên đằng nào hai thư mục này cũng bị kiểm tra.
- `services/authBootstrap.js` nằm trong `exclude`: file này import động các trang `.jsx` (`LoginPage`, `SignupPage`), đưa vào sẽ kéo JSX vào lần kiểm tra. Chưa file nào trong phạm vi import nó.
- Hiện còn bốn file ngoài `include` bị kiểm tra gián tiếp: `i18n/translations.js`, `i18n/apiMessages.mjs` (cả frontend lẫn backend), `components/layout/sidebarGroups.js`, `features/plan/debts/debtModel.js`.

Thêm import mới từ một file trong phạm vi có thể kéo thêm file vào lần kiểm tra. Xem danh sách file thực tế bằng:

```bash
npx tsc -p tsconfig.frontend.json --listFilesOnly | grep -v node_modules
```

## Quy ước khi sửa lỗi kiểu

- Không đổi hành vi. Ưu tiên thêm JSDoc (`@param`, `@returns`, `@typedef`, `@type`) hơn là sửa mã.
- Tham số kiểu `{ a, b } = {}` mà không có giá trị mặc định cho từng trường cần `@param {{ a?: …, b?: … }} [options]`, nếu không TypeScript coi `{}` là kiểu của tham số.
- Ép kiểu (`/** @type {…} */ (biểu thức)`) chỉ dùng khi kiểu của thư viện sai hoặc thiếu, kèm một dòng chú thích lý do. Ví dụ: `select('a b')` của mongoose làm mất kiểu từng trường sau `lean()`.
- Lỗi gắn thêm thuộc tính (`error.code = …`) cần khai báo kiểu ngay khi tạo: `/** @type {Error & { code?: string }} */ const error = new Error(…)`.
- `toJSON.transform` của model mongoose: khai báo `ret` là `Record<string, any>` vì hàm này biến document thành object trả về cho client (thêm `id`, đổi ObjectId thành chuỗi, xoá trường).
- Lỗi kiểu nào hoá ra là bug thật thì sửa trong commit riêng, ghi rõ bug.

## Bước mở rộng tiếp

Làm từng bước, mỗi bước một nhánh, `npm run typecheck` phải sạch trước khi gộp:

1. **Frontend còn lại không phải JSX:** `hooks/`, `features/**/*.js` (ví dụ `features/plan/debts/debtModel.js`), `i18n/*.js`, `components/**/*.js`. Thêm vào `include` của `tsconfig.frontend.json`.
2. **Backend còn lại:** `middleware/`, `scripts/`, rồi `routes/` (sau khi đợt 18B tách xong `routes/spending.js` và `routes/jars.js`) và `server.js`. Thêm vào `include` của `tsconfig.backend.json`.
3. **Component React (`.jsx`):** thêm `"jsx": "react-jsx"` vào `tsconfig.frontend.json`, mở rộng `include` sang `**/*.jsx` theo từng thư mục (`components/`, `pages/`, rồi từng `features/*`). Kiểu của React đã có sẵn (`@types/react` trong `frontEnd-react`). Khi đó bỏ `services/authBootstrap.js` khỏi `exclude`.
4. **Bật `strict`:** bật dần từng cờ thay vì bật cả `strict` một lần: `noImplicitThis`, `strictBindCallApply`, `strictFunctionTypes`, rồi `strictNullChecks` (nhiều lỗi nhất, cần JSDoc cho state ban đầu `null` của store), cuối cùng `noImplicitAny`. Khi đủ các cờ thì thay bằng `"strict": true`.
