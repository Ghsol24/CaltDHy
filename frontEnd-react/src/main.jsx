import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// CSS toàn cục: chỉ phần dùng chung. Thứ tự nạp chính là thứ tự cascade: đừng đảo các dòng.
// CSS riêng của từng màn hình/hộp thoại (Trang chủ, Kế hoạch, Phân tích, Hũ, Cài đặt, hộp
// thoại giao dịch, Hướng dẫn, Landing, đăng nhập…) được import trong component của nó và tải
// cùng chunk (đợt 17E). CSS tải lười luôn đứng SAU mọi file dưới đây, nên rule cùng độ đặc hiệu
// trong file tải lười sẽ thắng; class dùng chung cho nhiều trang đặt ở components/ui/*.
// Nền tảng: token (giá trị theo theme), base, khung ứng dụng (topbar, rail)
import './assets/css/fonts.css'
import './assets/css/tokens.css'
import './assets/css/base.css'
import './assets/css/app-shell.css'
// Thành phần UI dùng chung và hộp thoại
import './components/ui/toast.css'
import './components/ui/confirm-dialog.css'
import './components/ui/button.css'
import './components/ui/primitives.css'
import './components/ui/form-dialog-shell.css'
import './components/ui/txn-fields.css'
import './components/ui/custom-wallet-dropdown.css'
// Phần chung còn lại của components.css; điều hướng tháng (Kế hoạch + Phân tích)
import './assets/css/components.css'
import './components/ui/month-nav.css'
import './components/ui/custom-select.css'
// Màu chữ/nhãn trạng thái (Kế hoạch + Phân tích), khung hộp thoại, in ấn, responsive
import './components/ui/text-tone.css'
import './components/ui/dialog-shell.css'
import './components/ui/status-pill.css'
import './assets/css/print.css'
import './assets/css/modals.css'
import './assets/css/responsive.css'
import './assets/css/pwa.css'
import './assets/css/spa-overrides.css'  // Must be LAST — fixes body conflicts in SPA

// Restore the saved theme on public routes as well as authenticated pages.
import './stores/useThemeStore'
import { trackInputModality } from './utils/inputModality'
import { trackScrollActivity } from './utils/scrollActivity'
import { trackPress } from './utils/pressFeedback'
import App from './App.jsx'

// Vòng focus của nút chỉ hiện khi dùng bàn phím (đợt 15a).
trackInputModality()
// Cuộn mượt: tắt hover và kính mờ trong lúc đang cuộn (đợt 15h).
trackScrollActivity()
// Bấm nút nào cũng thấy phản hồi: nút lún rồi nảy, hàng sáng nền.
trackPress()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
