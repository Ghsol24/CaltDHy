# CaltDHy — vận hành và phát hành

## Điều kiện triển khai

- Node.js 24 trở lên; MongoDB replica set hoặc sharded cluster có transaction. MongoDB standalone bị từ chối. Test dùng database tạm độc lập, không dùng database thật.
- Triển khai web cùng origin cho giao diện và `/api`, qua HTTPS. Cấp cấu hình riêng theo `backEnd/server/.env.example`; bật `COOKIE_SECURE=true` cho web HTTPS. Không đưa `.env` thật vào mã nguồn, CI artifact hoặc frontend.
- Khóa `JWT_SECRET` hiện dùng cho HMAC phiên opaque và CSRF, tên biến được giữ để tương thích cấu hình. Phiên có cookie HttpOnly, SameSite Strict; bearer JWT cũ không còn hợp lệ. Đổi khóa sẽ vô hiệu hóa các phiên cũ. Mật khẩu mới cần ít nhất 12 ký tự, tối đa 72 byte UTF-8.
- Rate limit hiện lưu trong từng tiến trình. `/api/auth` có hai bộ đếm theo IP trong 15 phút: đăng nhập, đăng ký, quên/đặt lại mật khẩu, xác minh và OAuth callback/complete chịu `AUTH_RATE_LIMIT_MAX` (mặc định 10); hồ sơ, 2FA, thiết bị nhận thông báo, liên kết/gỡ OAuth, đổi email và xóa tài khoản dùng bộ đếm riêng 30 lượt. IPv4 theo từng địa chỉ, IPv6 gộp theo /56 để đổi địa chỉ cùng dải không đặt lại bộ đếm. Theo dõi phản hồi 429 ở mạng dùng chung; điều chỉnh subnet cần có bằng chứng về cấp phát địa chỉ thực tế. Mặc định backend không tin `X-Forwarded-For`; sau reverse proxy, cấu hình `TRUST_PROXY_HOPS` theo đúng số lớp ingress được bảo vệ và kiểm tra IP thực tế trước khi mời người dùng. Không bật `trust proxy=true` vô điều kiện. Trước khi triển khai nhiều instance, cần shared rate-limit store và giới hạn tại gateway.
- Đặt `JWT_EXPIRES_IN=7d` trong **Render → Environment**. Đây là thời hạn tính từ lần dùng gần nhất: phiên tự gia hạn khi còn dùng, tối đa 30 ngày từ lúc đăng nhập. Bỏ trống thì mặc định là 1 giờ. `render.yaml` chỉ áp dụng cho dịch vụ tạo mới, không tự đổi dịch vụ đang chạy.
- Backend và giao diện phải lên **cùng một lần deploy**: server mới chặn font Google trong CSP và đòi giá trị xác nhận mà giao diện cũ không gửi. Build command trong `render.yaml` build cả hai nên một lần deploy thông thường là đủ; đừng phục vụ `dist` cũ bằng server mới hoặc ngược lại.
- Server tự đặt cache cho file tĩnh: `/assets/*` (tên có mã băm) giữ một năm; `index.html`, `sw.js`, `push-sw.js`, `manifest.json`, `theme-bootstrap.*` luôn kiểm lại. File tĩnh và HTML được nén; phản hồi `/api` không nén. Nếu đặt CDN hay proxy phía trước, giữ nguyên các header này và không bật nén cho `/api`. Font được phục vụ từ chính server.
- Khôi phục từ file sao lưu nhận tối đa 16 MB dữ liệu gửi lên (file tải về được thụt lề nên to hơn, khoảng 1,5 lần); các đường API khác 2 MB. Mức 16 MB được chọn theo bộ nhớ 512 MB của Render gói free: khôi phục 20.000 giao dịch kèm 10.000 bản sửa làm tiến trình dùng khoảng 470 MB. Tài khoản có nhiều bản sửa hơn thế xuất được file nhưng không khôi phục được qua giao diện.
- Launcher chỉ phục vụ ứng dụng HTTP trên máy cục bộ. Cookie Secure phải tắt cho bản loopback này. `CLIENT_URL` HTTPS hoặc `HOST` ngoài loopback luôn bắt buộc Secure, kể cả khi `COOKIE_SECURE=false`; phải tách cấu hình web HTTPS và launcher HTTP. Không dùng cấu hình launcher làm cấu hình website công khai.
- PWA cache tài nguyên giao diện tĩnh, không cache `/api` hay dữ liệu tài chính. Người dùng chọn thời điểm nạp bản giao diện mới để không mất biểu mẫu đang nhập. Xem [hướng dẫn triển khai PWA](PWA-DEPLOYMENT.md) trước khi gửi URL cài ứng dụng.

## Kiểm tra dữ liệu trước nâng cấp

Sao lưu và thử khôi phục trên môi trường cô lập trước khi thay phiên bản. Đối soát tổng tiền của từng tài khoản/ví/hũ và giao dịch liên kết. Tiền hiện là số nguyên VND trong miền số nguyên an toàn của JavaScript; không tự làm tròn hay chuyển đổi dữ liệu cũ có phần thập phân. Ví tiền mặt âm, hũ âm, số quá giới hạn, liên kết thiếu hoặc sai chủ sở hữu cần được điều tra và điều chỉnh có dấu vết trước khi mở ghi.

Backend tạo collection/index được khai báo khi khởi động. Unique index bảo vệ ví mặc định đang hoạt động, kỳ thanh toán định kỳ và biên nhận idempotency. Dữ liệu trùng có thể làm tạo index thất bại và backend dừng khởi động. Phải đối soát, xử lý dữ liệu trùng có kiểm soát rồi mới khởi động lại; không xóa index hay bỏ transaction để vượt qua lỗi.

Mọi thay đổi tiền của một người dùng được tuần tự hóa trong transaction; phản hồi thành công chỉ phát ra sau commit. Lệnh đọc không cầm khóa này mà đọc một snapshot đã commit, nên không chặn lệnh ghi; vì vậy handler GET không được ghi dữ liệu. Client gửi UUID trong `Idempotency-Key`; API giữ biên nhận lâu dài. Không tự xóa biên nhận nếu vẫn cần bảo đảm chống lặp cho khóa cũ. Client giữ khóa retry trong bộ nhớ trang; sau lỗi mạng và reload, cần kiểm tra lịch sử trước khi tạo lại thao tác, vì một thao tác mới với khóa mới không được coi là retry của thao tác cũ.

Giao diện cộng tiền bằng số nguyên chính xác trước khi chuyển sang số cho biểu đồ. Nếu tổng doanh số/tài sản vượt miền hiển thị an toàn, giao diện báo giới hạn thay vì hiển thị kết quả đã làm tròn. Số dư từng ví còn hợp lệ không đồng nghĩa tổng doanh số lịch sử còn nằm trong miền đó. Cần thu hẹp phạm vi báo cáo hoặc mở rộng pipeline hiển thị số nguyên trước khi dùng tập dữ liệu quá lớn; không sửa database chỉ để che cảnh báo.

## Tra một lỗi trong log

Mỗi câu trả lời của `/api` có header `X-Request-Id` (xem trong tab Network của trình duyệt). Tìm mã đó trong log của Render sẽ ra dòng dạng:

```
[finance] route_failed request=<mã> route="PUT /api/wallets/:id" error=MongoServerError code=11000
```

Log cố ý không có nội dung lỗi, địa chỉ thật, dữ liệu gửi lên, email hay ID, vì message của MongoDB thường chép lại giá trị người dùng nhập. Muốn biết thêm thì dựng lại thao tác đó trên database thử nghiệm.

## Index và collection sau bản cập nhật 12/2026

Server tự tạo khi khởi động: collection `auththrottles` (đếm lần đăng nhập sai và số thư đã gửi, tự xóa theo TTL `expiresAt`), index sparse `users.pendingEmail` (email đang chờ xác minh) và index `transactions.{userId, createdAt}` (nhắc nhở).

Server **không** tự xóa index cũ. Ba index dưới đây đã được index ghép phủ; sau khi bản mới chạy ổn, xóa tay bằng `mongosh` trên đúng database của ứng dụng (hoặc Atlas → Browse Collections → Indexes):

```js
db.transactions.dropIndex("userId_1")
db.budgets.dropIndex("month_1")
db.budgets.dropIndex("userId_1")
```

Kiểm tra lại bằng `db.transactions.getIndexes()` và `db.budgets.getIndexes()`. Giữ nguyên mọi index khác. Nếu quay về bản cũ, server cũ tự tạo lại các index này lúc khởi động.

## Cài đặt và kiểm tra trên máy phát triển

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix backEnd/server
npm ci --ignore-scripts --prefix frontEnd-react
npx --no-install playwright install chromium
npm run test:all
```

Test backend và browser tạo MongoDB replica set tạm. Lần đầu có thể tải binary MongoDB; đặt `MONGOMS_VERSION=8.2.6` để dùng cùng phiên bản CI. Máy có binary tương thích có thể cấp `MONGOMS_SYSTEM_BINARY` và `MONGOMS_RUNTIME_DOWNLOAD=false`. Browser test hỗ trợ `PLAYWRIGHT_CHROMIUM_EXECUTABLE`; trên macOS có thể dùng Google Chrome đã cài sẵn.

`npm run dev` chạy hai tiến trình con do runner sở hữu, backend development tại 127.0.0.1:24127 và Vite tại 127.0.0.1:5173. Runner không cài dependency, không dọn cổng, không tự mở trình duyệt; nếu một dịch vụ dừng thì dịch vụ còn lại được dừng theo. Cấp URI database phát triển và khóa riêng trước khi chạy. Trước khi chạy, runner in tên máy chủ và tên database đang dùng, và cảnh báo nếu máy chủ không nằm trên máy này; nên dùng database riêng `caltdhy_dev`. Sau khi cập nhật mã nguồn có thêm gói, chạy lại ba lệnh `npm ci` ở trên, nếu không launcher và server báo thiếu dependency.

Cổng kiểm tra hiện dùng test thật trong `backEnd/server/tests/*.test.js`, `tests/release-guards.cjs` và `tests/browser-security.cjs`. Chạy toàn bộ bằng `npm run test:all`.

## Phát hành sạch

```sh
npm run test:all
npm run prepare:release
npm run package:source
```

`prepare:release` sao chép nguồn theo allowlist sang thư mục mới trong `release/`, cài dependency backend từ lockfile, build frontend trong môi trường đã lọc bỏ bí mật, không chạy lifecycle script của dependency, quét bundle và xóa dependency build frontend. Chỉ build script đã có trong dự án được chạy. Không dùng lại `dist` có sẵn hay cấu hình `.env` của workspace. Cấp bí mật riêng cho thư mục runtime sau khi hoàn tất kiểm tra; chạy `npm start` tại thư mục đó hoặc launcher macOS đặt cạnh project. Runtime Node phải được cung cấp riêng hoặc đặt đúng cấu trúc bundle mà launcher hỗ trợ.

`package:source` chỉ đóng **mã nguồn sạch** và manifest SHA-256, kiểm tra danh sách ZIP rồi xuất checksum cạnh ZIP. Gói này không chứa `node_modules`, `dist`, `.env` thật, dump database, khóa riêng hoặc archive cũ. Hướng dẫn cho trợ lý, kế hoạch/báo cáo nội bộ, ảnh kiểm thử và test mô phỏng đã nghỉ dùng chỉ lưu trên máy, được loại khỏi Git và gói phát hành. Tài liệu trong ZIP được chọn rõ trong `scripts/release.cjs`; khi thêm hướng dẫn công khai mới, cập nhật danh sách đó. Manifest được tạo mới trong mỗi ZIP, không cần lưu ở thư mục gốc repository. Gói này không phải ứng dụng macOS độc lập đã ký/notarize; người nhận cần cài dependency và build có kiểm soát. Quét tĩnh chỉ nhận diện các mẫu bí mật đã biết, không thay thế việc kiểm tra và quản lý secret.

CI có bốn job: **Frontend lint** (lint và `npm run typecheck`), **Backend security and money integrity**, **Browser session and failure safety**, **Verified source release**. Job phát hành phụ thuộc ba job kia, chuẩn bị build sạch trước khi tạo ZIP và chỉ upload ZIP/checksum. Sau khi đưa workflow lên GitHub, bật branch protection/ruleset yêu cầu cả bốn check này trước merge; chỉnh file workflow không tự bật quy tắc trên repository. CI không triển khai server và không nhận production credential.

## Phiên người dùng, email và script quản trị

Client xác minh phiên với server trước khi mở trang bảo vệ, bỏ credential/cache tài chính cũ khỏi localStorage, hủy request cũ khi chuyển phiên và đồng bộ đăng xuất giữa tab. Logout khi mất mạng vẫn khóa đăng nhập tự động trên trình duyệt đó cho tới lần đăng nhập có chủ ý tiếp theo; phiên máy chủ chỉ bị thu hồi khi request logout đến được server hoặc phiên hết hạn.

Code mặc định `REGISTRATION_MODE=open` khi không cấp biến; mẫu `.env.example` chọn `invite`, còn `render.yaml` chọn `open`. Muốn giới hạn đăng ký phải đặt rõ `REGISTRATION_MODE=invite`. Chế độ lời mời dùng token một lần, gắn với email và hết hạn; script quản trị tạo URL mời được mô tả trong [hướng dẫn PWA](PWA-DEPLOYMENT.md). Đăng ký tạo tài khoản chưa xác minh email. Không coi cờ đăng nhập là bằng chứng email đã xác minh. Luồng gửi lại email xác minh và đặt lại mật khẩu cần `CLIENT_URL` hợp lệ cùng Brevo API qua HTTPS hoặc Gmail SMTP ở môi trường cho phép SMTP; khi chưa cấu hình, API trả 503. Render Free không cho kết nối các cổng SMTP thông dụng, nên chọn Brevo tại đây. Phản hồi chung khi đã cấu hình không bảo đảm thư đã gửi. Không ghi token/link reset hoặc API key vào log. Gửi thư production cần được kiểm tra riêng bằng tài khoản thử nghiệm được phép.

Đổi email/mật khẩu có kiểm tra mật khẩu hiện tại và thay cookie phiên trong cùng transaction. Cookie cũ (kể cả bản sao của phiên đang dùng) và phiên khác bị vô hiệu hóa; trình duyệt nhận cookie/CSRF mới vẫn tiếp tục làm việc. Token gửi email chỉ được cấp nếu email và phiên bản xác thực chưa thay đổi từ khi đọc tài khoản.

Cleanup và seed demo chỉ cho phép development/test trên database `caltdhy_dev` hoặc `caltdhy_test` và dùng URI riêng. Migration có thể chạy môi trường khác theo các tham số bảo vệ riêng, dry-run và xác nhận phạm vi; đọc hướng dẫn của từng script trước khi thực thi. Không cấp production URI cho tác vụ demo. Không tự động chạy các script này trong launcher hay CI.

Nếu ZIP cũ hoặc `.env` từng ra ngoài phạm vi tin cậy, chủ hệ thống phải xoay credential MongoDB/SMTP và khóa phiên tại nhà cung cấp, thu hồi credential cũ, rồi cập nhật cấu hình runtime. Sửa mã nguồn hoặc tạo ZIP sạch không tự thu hồi các bí mật đã lộ.

## Gửi email

**Các dòng `[mail]` trong log.** Server kiểm tra dịch vụ gửi thư lúc khởi động rồi mỗi 24 giờ, không gửi thư nào. Ngoài hai thời điểm đó chỉ in khi trạng thái đổi (từ ổn sang hỏng hoặc ngược lại).

| Dòng | Ý nghĩa |
| --- | --- |
| `[mail] ok provider=brevo` (hoặc `gmail`) | Dịch vụ nhận khóa/mật khẩu, hoặc vừa gửi được thư trở lại. Không chứng minh thư đã tới nơi; lần kiểm tra định kỳ cũng không chứng minh còn lượt gửi. |
| `[mail] rejected error=... code=... status=...` | Dịch vụ không nhận. Xem mã bên dưới. Dòng in trong lúc xử lý một yêu cầu có thêm `request=` và `route=`. |
| `[mail] off` | Chưa cấu hình gửi email. |

Đọc mã ở dòng `rejected`:

- `status=401 code=unauthorized`: khóa API sai, đã bị tắt (xem dưới) hoặc bị chặn vì IP lạ.
- `status=402 code=not_enough_credits`: hết lượt gửi. `status=403 code=permission_denied` hoặc `code=account_under_validation`: tài khoản Brevo bị giới hạn hoặc đang được duyệt. Khi đó lần kiểm tra hằng ngày vẫn có thể in `ok` trong khi gửi thư bị từ chối.
- `status=5...`, `error=TimeoutError`, `error=TypeError code=ENOTFOUND` (hay mã mạng khác): dịch vụ hoặc đường mạng đang lỗi.
- Gmail: `code=EAUTH` là sai mật khẩu ứng dụng; `ECONNECTION`, `ETIMEDOUT`, `ESOCKET`, `EDNS` là không kết nối được.
- Mã khác ở lần kiểm tra định kỳ (ví dụ `status=429`, hỏi quá nhiều) không làm app đổi trạng thái.

Khi đang hỏng, app hỏi lại Brevo sớm nhất sau 1 phút, và chỉ khi có người cần gửi thư. Sau một lần gửi thật bị từ chối, app giữ trạng thái hỏng 10 phút. Ngoại lệ: thư đặt lại mật khẩu và xác minh email không đổi trạng thái chung, vì nếu đổi thì người ngoài suy ra được email nào có tài khoản; lý do chúng bị từ chối nằm ở dòng `[auth] email_delivery_failed`. Vì vậy khi khóa vẫn đúng mà Brevo không cho gửi (ví dụ hết lượt trong ngày), người quên mật khẩu vẫn thấy câu chung. Gmail không được hỏi trước: hết thời gian trên thì lần gửi thật tiếp theo quyết định. Lỗi riêng của một thư (ví dụ địa chỉ người nhận sai, `status=400`) không làm đổi trạng thái và không có dòng `[mail]`; tìm nó ở dòng `..._failed` của nơi gửi (`[auth]` hoặc `[reminders]`).

**Brevo tự tắt khóa sau 90 ngày** không có lệnh gọi thành công nào. App tự gọi Brevo mỗi ngày (và mỗi lần khởi động) để tránh việc này; server phải đang chạy thì lệnh gọi mới diễn ra.

**Bật lại khóa đã bị tắt:** Brevo → **Settings → SMTP & API → API keys & MCP** → menu ba chấm ở dòng của khóa → **Activate API Key**. [Hướng dẫn của Brevo](https://help.brevo.com/hc/en-us/articles/209467485-Create-and-manage-your-API-keys).

**Đừng bấm nút đen "Activate for API keys" ở khung tím phía trên.** Đó là bật chặn IP lạ, không phải bật lại khóa. Render gửi đi từ dải IP chung, nên app có thể bị chặn.

**Kiểm chứng:** ở trang API keys, cột **"Last used on"** của khóa nhảy sang ngày mới. Muốn chắc thư tới nơi thì dùng tài khoản thử nghiệm yêu cầu đặt lại mật khẩu và xem hộp thư.

## Nhắc nhở (email và thông báo đẩy)

Múi giờ nghiệp vụ của ứng dụng cố định là giờ Việt Nam (`APP_TIMEZONE = 'Asia/Ho_Chi_Minh'`, UTC+7, không đặt bằng biến môi trường); mọi phép tính giờ/ngày phía server đi qua `backEnd/server/utils/localDate.js`.

**Cách chạy hiện tại.** Tiến trình web tự kiểm tra bằng `setInterval` mỗi 10 phút (`server.js`). Thông báo đẩy "hôm nay chưa ghi gì" gửi từ giờ người dùng chọn; email chỉ gửi từ 08:00 giờ Việt Nam. Cả hai tự chống gửi trùng nên chạy nhiều lần hoặc nhiều instance vẫn an toàn. Điều kiện:

- Phải đặt `REMINDERS_ENABLED=true` trên dịch vụ web (hoặc `external` khi dùng lịch ngoài, xem dưới). Mặc định (và trong `render.yaml`) biến này không bật nên không có nhắc nhở nào được gửi.
- `setInterval` chỉ chạy khi tiến trình đang thức. Render Free cho dịch vụ web ngủ sau khoảng 15 phút không có truy cập, nên cần dịch vụ ping bên ngoài gọi `/api/health` khoảng 10 phút một lần để giữ server thức. Dịch vụ ping hiện có của dự án đảm nhiệm việc này; nếu ngừng ping thì nhắc nhở ngừng theo.
- Render Free có 750 giờ instance mỗi tháng và một dịch vụ chạy liên tục 31 ngày tốn 744 giờ, nên chỉ vừa đủ cho **một** dịch vụ chạy không nghỉ. Không thêm dịch vụ Free thứ hai trong cùng workspace nếu cần giữ server thức cả tháng.
- Email còn cần cấu hình gửi email (Brevo/Gmail); thông báo đẩy cần cặp khóa VAPID. Thiếu phần nào thì phần đó bị bỏ qua, và Cài đặt > Thông báo khóa công tắc tương ứng kèm ghi chú "chưa dùng được trên máy chủ này" (công tắc đang bật vẫn tắt được).

**Kiểm tra nhắc nhở đang bật.** Sau mỗi lần deploy hoặc đổi biến môi trường:

1. Trong log của dịch vụ web, tìm dòng in lúc khởi động. Đúng một trong ba dạng: `[reminders] on email=yes push=yes`, `[reminders] external email=yes push=yes` hoặc `[reminders] off`. `email=no` là thiếu cấu hình gửi email; `push=no` là thiếu hoặc sai khóa VAPID (hay không xác định được `VAPID_SUBJECT`). Dòng này không in giá trị cấu hình nào.
2. Đăng nhập app, mở Cài đặt > Thông báo: không có ghi chú "chưa dùng được trên máy chủ này".
3. Khi soát biến trên trang Environment của Render, bấm **"Show more"**: trang cắt bớt danh sách, nên biến đã có hoặc còn thiếu dễ bị nhìn nhầm.

Các bước trên chỉ xác nhận cấu hình có mặt, không chứng minh thư hay thông báo đã tới nơi.

**Nếu bỏ dịch vụ ping.** Đặt `REMINDERS_ENABLED=external` trên dịch vụ web (web không tự hẹn giờ nhưng app vẫn cho bật nhắc; để trống/`false` thì app báo là chưa dùng được) và chạy `node backEnd/server/scripts/send-reminders.js` theo lịch ngoài, cần `MONGODB_URI` và cấu hình email/VAPID trong môi trường chạy. Dịch vụ web cũng phải giữ cấu hình email/VAPID, vì app dựa vào đó để cho bật công tắc:

- chạy mỗi giờ để thông báo đẩy đúng giờ từng người chọn;
- ngoài khung 08:00 giờ Việt Nam thì thêm `--push-only` (email vẫn tự chặn trùng nhưng không nên gửi trước 08:00);
- script thoát với mã 1 nếu có email gửi lỗi, để lịch chạy bên ngoài báo được.

**Thiết kế dự phòng, chưa xây: GitHub Actions gọi endpoint.** Workflow `schedule` chạy mỗi giờ (cron `0 * * * *`, tính theo UTC) gọi `POST /api/internal/reminders/run` với header `Authorization: Bearer ${{ secrets.REMINDERS_RUN_KEY }}`. Endpoint sẽ cần: khóa bí mật `REMINDERS_RUN_KEY` do server đọc từ biến môi trường và so sánh bằng `crypto.timingSafeEqual`; trả 404 khi chưa cấu hình khóa; có rate limit riêng; chỉ gọi `sendDailyPushReminders()` và `sendReminderEmails()` (email chỉ khi `getAppHour() >= 8`); không nhận tham số từ body; không ghi khóa vào log. Lần gọi đầu có thể đánh thức server đang ngủ nên workflow cần retry và timeout khoảng 60 giây. Lịch của GitHub Actions có thể trễ vài phút đến hơn một giờ lúc tải cao, và workflow bị tắt sau 60 ngày repo không hoạt động, nên cách này không chính xác hơn dịch vụ ping.

## Giới hạn cần theo dõi

Kiểm thử cục bộ và CI không chứng minh cấu hình HTTPS, backup/restore, gửi thư, giám sát hoặc phân quyền hạ tầng production. Cần xác nhận các mục này trên môi trường triển khai. Hiện việc đối soát số dư đọc lịch sử giao dịch của tài khoản trong transaction; theo dõi độ trễ/kích thước dữ liệu và thiết kế ledger tổng hợp có kiểm chứng khi tải tăng. Không tuyên bố chịu tải nhiều instance trước khi có kiểm thử tải và rate limit dùng chung.
