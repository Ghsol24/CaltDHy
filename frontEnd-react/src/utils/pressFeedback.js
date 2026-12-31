// Phản hồi khi bấm cho cả app: nút lún rồi nảy lại, hàng rộng thì sáng nền.
// Dùng Web Animations thay vì :active trong CSS vì rất nhiều nút tự khai `transition` riêng, thêm
// `scale` bằng CSS sẽ bị đè; và chạm nhanh thì :active tắt trước khi kịp thấy gì.
// Chạy trên `scale` (không phải `transform`) để không đụng các nút đang tự đặt chỗ bằng transform.
const TARGETS = 'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"]';
// Những chỗ đã có kiểu phản hồi riêng.
const SKIP = '.money-keypad, .jerry, .signature-login, .home-hero-jerry__btn';
// Jerry bám trên mép ô này: ô lún mà Jerry đứng yên thì lệch.
const ALWAYS_ROW = '.jar-card-add-new';

const TOUCH_WAIT_MS = 60; // Ngón tay đặt xuống để cuộn thì nút không giật.
const SPRING = 'linear(0, .106, .358, .663, .945, 1.153, 1.269, 1.297, 1.257, 1.178, 1.087, 1.006, .948, .917, .912, .926, .951, .978, 1.001, 1.017, 1.025, 1.026, 1.021, 1.013, 1.005, .999, 1)';
const SINK = { duration: 85, easing: 'ease-out', fill: 'forwards' };
const EASE_BACK = { duration: 160, easing: 'ease-out' };
const ROW_FADE = { duration: 220, easing: 'ease-out' }; // Cộng lúc sáng lên là khoảng 300ms, xong trước khi hộp thoại vừa mở kịp đóng lại.

const running = new WeakMap();

/** Khung của phần tử như lúc không bị bấm; menu neo vào nút phải đo bằng hàm này kẻo lệch theo nút đang lún. */
export function restingRect(element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const scale = parseFloat(getComputedStyle(element).scale) || 1;
  const fullWidth = width / scale;
  const fullHeight = height / scale;
  return new DOMRect(left - (fullWidth - width) / 2, top - (fullHeight - height) / 2, fullWidth, fullHeight);
}

function pressedLook(element, style) {
  const width = element.offsetWidth;
  const isRow = width > 240 && style.textAlign !== 'center' && style.justifyContent !== 'center';
  if (isRow || element.matches(ALWAYS_ROW)) {
    // Hàng đang chọn hoặc đang rê chuột có sẵn nền xanh nhạt, tô brand-50 lên thì không thấy gì:
    // pha thêm màu vào chính nền đó.
    const tint = style.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'var(--color-brand-50)'
      : `color-mix(in srgb, ${style.backgroundColor}, var(--primary) 8%)`;
    return { frame: { backgroundColor: tint }, back: ROW_FADE };
  }
  // Link nằm giữa câu là hộp inline, trình duyệt không co được: mờ nhẹ thay cho lún.
  if (style.display === 'inline' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return { frame: { opacity: style.opacity * 0.6 }, back: EASE_BACK };
  }
  const scale = width <= 56 ? 0.9 : width <= 240 ? 0.955 : 0.975;
  const frame = { scale };
  // `scale` co luôn cả đoạn dời của transform (nút canh giữa bằng translate(-50%)): bù lại phần đó.
  const { e, f } = new DOMMatrix(style.transform);
  if (e || f) frame.translate = `${e * (1 - scale)}px ${f * (1 - scale)}px`;
  const easing = CSS.supports('transition-timing-function', SPRING) ? SPRING : 'cubic-bezier(.34, 1.8, .64, 1)';
  return { frame, back: { duration: 480, easing } };
}

// Giá trị đang hiện trên màn hình của những thuộc tính mà `frame` sẽ đổi.
const current = (style, frame) => Object.fromEntries(Object.keys(frame).map((key) => [key, style[key]]));

function sink(press) {
  const { element } = press;
  press.timer = 0;
  // Bấm liên tiếp: lún tiếp từ chỗ đang nảy dở, không giật về vị trí nghỉ.
  const style = getComputedStyle(element);
  const now = current(style, { scale: 0, translate: 0, opacity: 0, backgroundColor: 0 });
  running.get(element)?.cancel();
  press.look = pressedLook(element, style);
  press.motion = element.animate([current(now, press.look.frame), press.look.frame], SINK);
  running.set(element, press.motion);
  press.motion.onfinish = () => {
    press.sunk = true;
    if (press.released) rise(press);
  };
}

function rise({ element, look, motion }, from = look.frame, back = look.back) {
  running.set(element, element.animate([{ ...from, offset: 0 }], back));
  motion.cancel();
}

export function trackPress() {
  const options = { capture: true, passive: true };
  let active = null;
  let last = null;

  const release = () => {
    const press = active;
    active = null;
    if (!press) return;
    if (press.timer) {
      clearTimeout(press.timer);
      sink(press);
    }
    // Chạm nhanh: chờ lún trọn rồi mới nảy.
    press.released = true;
    if (press.sunk) rise(press);
  };
  // Trang bắt đầu cuộn: chưa lún thì thôi, đang lún dở thì về êm ngay từ chỗ đó, không nảy.
  const abandon = () => {
    const press = active;
    active = null;
    if (!press) return;
    if (press.timer) clearTimeout(press.timer);
    else rise(press, current(getComputedStyle(press.element), press.look.frame), EASE_BACK);
  };

  document.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    abandon();
    last = null;
    const element = event.target instanceof Element ? event.target.closest(TARGETS) : null;
    if (!element || element.closest(SKIP) || element.matches(':disabled, [aria-disabled="true"]')) return;
    active = { element, id: event.pointerId };
    last = { element, box: restingRect(element) };
    if (event.pointerType === 'mouse') sink(active);
    else active.timer = setTimeout(sink, TOUCH_WAIT_MS, active);
  }, options);
  document.addEventListener('pointerup', (event) => { if (event.pointerId === active?.id) release(); }, options);
  document.addEventListener('pointercancel', (event) => { if (event.pointerId === active?.id) abandon(); }, options);

  // Bấm sát mép: nút co lại vài px nên lúc buông con trỏ rơi ra ngoài và cú bấm trượt sang thứ phía sau.
  // Điểm đó vẫn thuộc nút lúc chưa lún thì trả cú bấm về cho nút.
  document.addEventListener('click', (event) => {
    const press = last;
    last = null;
    if (!press || !event.isTrusted || !press.element.isConnected || press.element.contains(event.target)) return;
    const { clientX: x, clientY: y } = event;
    const { left, right, top, bottom } = press.box;
    if (x < left || x > right || y < top || y > bottom) return;
    event.preventDefault();
    event.stopPropagation();
    press.element.click();
  }, true);
}
