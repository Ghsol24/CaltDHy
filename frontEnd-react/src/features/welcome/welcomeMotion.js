// Chuyển động của màn Jerry chào. Cùng quy tắc với signatureCoinMotion.js: chỉ đổi transform/opacity
// (thêm clip-path lúc màn hình thu về logo), và mọi promise đều có hạn giờ để không bao giờ kẹt màn.
//
// Giữ nhẹ cho Android tầm trung (đo ngày 16/12/2026, đừng phá):
// - Đầu và thân ví chỉ chạy một nhịp một lúc (`playAlone`). Nhịp chồng nhau thì Chrome thôi giao cho
//   luồng đồ hoạ và vẽ lại từng khung hình.
// - Chuyển động đặt trên cả lớp svg, không đặt trên nhóm g bên trong: nhóm đó xoay là vẽ lại cả hình.
// - Mắt đang bám ngón tay thì tắt nhịp trượt (`data-following`), vì lý do tương tự.
// - Thân ví dịch chuyển chứ không co giãn: đổi tỷ lệ thì mọi lớp bên trong phải vẽ lại.

export const motionOff = () => document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
export const nextFrame = () => Promise.race([
  new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }), wait(120),
]);

const FLIGHT_MS = 620;
const TILE_RADIUS = 116 / 512;

function play(element, frames, options) {
  if (!element || motionOff()) return Promise.resolve();
  const settings = typeof options === 'number' ? { duration: options, easing: 'ease' } : options;
  return Promise.race([
    element.animate(frames, settings).finished.catch(() => {}),
    wait(settings.duration + (settings.delay || 0) + 400),
  ]);
}

const moving = new WeakSet();
function playAlone(element, frames, options) {
  if (!element || moving.has(element)) return Promise.resolve();
  moving.add(element);
  return play(element, frames, options).finally(() => moving.delete(element));
}

export const waveHand = (hand) => play(hand, [
  { transform: 'rotate(0deg)' }, { transform: 'rotate(-13deg)' }, { transform: 'rotate(5deg)' },
  { transform: 'rotate(-13deg)' }, { transform: 'rotate(0deg)' },
], { duration: 720, easing: 'ease-in-out' });

export const hop = (head) => playAlone(head, [
  { transform: 'none' }, { transform: 'translateY(-1.76%)' }, { transform: 'none' },
], { duration: 320, easing: 'ease-out' });

export const BLINK_EVERY_MS = 5000;
export const blink = (eyes) => play(eyes, [
  { transform: 'scaleY(1)' }, { transform: 'scaleY(.1)' }, { transform: 'scaleY(1)' },
], 200);

/**
 * Xu trong hũ và trong ngăn ví: mỗi xu đang rơi là một lớp hình riêng, nên chỉ `max` xu rơi cùng lúc,
 * xu còn lại hiện ngay tại chỗ. Thêm một loạt lúc đang yên thì `max` xu sau cùng rơi; đang kéo thì lượt
 * rơi rải đều, để suốt lúc kéo luôn thấy xu tuôn vào thay vì rơi hết ở đầu.
 * Mức 6: kéo nhanh thấy khoảng 9 trên 17 xu rơi (mức 4 chỉ 6 xu), thời gian xử lý đo được ngang nhau.
 */
export function createDropLimiter(max = 6, ms = 420) {
  const dropping = new Set();
  let landings = [];
  return {
    add(keys, now = performance.now()) {
      landings = landings.filter((time) => time > now);
      const lastStart = landings.length ? landings[landings.length - 1] - ms : -Infinity;
      const turns = !landings.length ? max : landings.length < max && now - lastStart >= ms / max ? 1 : 0;
      const first = keys.length - Math.min(keys.length, turns);
      keys.forEach((key, index) => {
        if (index < first) { dropping.delete(key); return; }
        dropping.add(key);
        landings.push(now + ms);
      });
    },
    has: (key) => dropping.has(key),
    clear() { dropping.clear(); landings = []; },
  };
}

// Khuy cài "tách" một cái, loé vòng sáng.
export function snapClasp(coin, ring) {
  play(coin, [{ transform: 'scale(1)' }, { transform: 'scale(.8)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], 300);
  play(ring, [{ opacity: 0.95, transform: 'scale(.8)' }, { opacity: 0, transform: 'scale(2)' }], { duration: 420, easing: 'ease-out' });
}

/** Xu rơi vào ví (`into`) hoặc bật ra khỏi ví. `turnRef` để lần lượt dùng hết các đồng xu có sẵn. */
export function tossCoins({ coins, turnRef, count, into, walletWidth, top, head, body }) {
  if (motionOff() || !coins.length) return;
  for (let i = 0; i < count; i += 1) {
    turnRef.current = (turnRef.current + 1) % coins.length;
    const far = walletWidth * (0.12 + Math.random() * 0.7);
    const near = walletWidth * (0.22 + Math.random() * 0.5);
    const sky = -top - 60;
    const frames = [];
    for (let step = 0; step <= 8; step += 1) {
      const t = step / 8;
      const x = into ? far + (near - far) * t : near + (far - near) * 1.8 * t;
      const y = into ? sky + (30 - sky) * t * t : 20 + (sky - 20) * (1 - (1 - t) ** 2);
      frames.push({ opacity: 1, transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scaleX(${Math.max(0.2, Math.abs(Math.cos(t * 9))).toFixed(2)})` });
    }
    play(coins[turnRef.current], frames, { duration: into ? 520 : 460, delay: i * 90, easing: 'linear' });
  }
  if (!into) return;
  playAlone(head, [{ transform: 'none' }, { transform: `rotate(${Math.random() < 0.5 ? -4 : 4}deg)` }, { transform: 'none' }],
    { duration: 620, easing: 'ease-in-out' });
  window.setTimeout(() => playAlone(body, [
    { transform: 'none' }, { transform: 'translateY(3px)' }, { transform: 'translateY(-1px)' }, { transform: 'none' },
  ], 200), 500);
}

/** Logo đang hiển thị của app: trong sidebar trên máy tính, trên thanh đầu trang ở điện thoại. */
export const findLogo = () => [...document.querySelectorAll('[data-brand-mark]')].find((node) => node.getClientRects().length > 0) || null;

/**
 * Cả màn hình thu lại thành ô logo, hoặc (`open`) ô logo nở ra thành cả màn hình.
 * `tile`: vị trí ô logo trên màn hình { left, top, size }.
 */
export async function flyScreen({ stage, logo, tile, open }) {
  if (!stage || !logo || !tile || motionOff()) return;
  const frame = stage.getBoundingClientRect();
  const start = logo.getBoundingClientRect();
  const left = tile.left - frame.left;
  const top = tile.top - frame.top;
  const small = `inset(${top}px ${frame.width - left - tile.size}px ${frame.height - top - tile.size}px ${left}px round ${tile.size * TILE_RADIUS}px)`;
  const options = { duration: FLIGHT_MS, direction: open ? 'reverse' : 'normal', fill: 'both', easing: 'cubic-bezier(.5,0,.25,1)' };
  play(logo.querySelector('[data-part="head"]'), [
    { transform: 'translateY(150px)' }, { transform: 'translateY(150px)', offset: 0.45 }, { transform: 'none' },
  ], options);
  play(stage, [{ clipPath: 'inset(0px 0px 0px 0px round 0px)' }, { clipPath: small }], options);
  await play(logo, [
    { transform: 'none' },
    { transform: `translate(${tile.left - start.left}px, ${tile.top - start.top}px) scale(${tile.size / start.width})` },
  ], options);
}
