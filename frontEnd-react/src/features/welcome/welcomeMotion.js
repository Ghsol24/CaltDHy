// Chuyển động của màn Jerry chào. Cùng quy tắc với signatureCoinMotion.js: chỉ đổi transform/opacity
// (thêm clip-path lúc màn hình thu về logo), và mọi promise đều có hạn giờ để không bao giờ kẹt màn.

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

export const waveHand = (hand) => play(hand, [
  { transform: 'rotate(0deg)' }, { transform: 'rotate(-13deg)' }, { transform: 'rotate(5deg)' },
  { transform: 'rotate(-13deg)' }, { transform: 'rotate(0deg)' },
], { duration: 720, easing: 'ease-in-out' });

export const hop = (head) => play(head, [
  { transform: 'none' }, { transform: 'translateY(-9px)' }, { transform: 'none' },
], { duration: 320, easing: 'ease-out' });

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
  play(head, [{ transform: 'none' }, { transform: `rotate(${Math.random() < 0.5 ? -4 : 4}deg)` }, { transform: 'none' }],
    { duration: 620, easing: 'ease-in-out' });
  window.setTimeout(() => play(body, [
    { transform: 'none' }, { transform: 'scale(1.015, .982)' }, { transform: 'scale(.995, 1.006)' }, { transform: 'none' },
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
