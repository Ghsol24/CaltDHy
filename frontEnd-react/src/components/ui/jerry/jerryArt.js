// Hình Jerry dùng ngoài màn chào: cùng khung 512×512 và cùng nét với logo
// (public/brand/caltdhy-logo-full.svg, features/welcome/JerryScene.jsx).

export const JERRY_INK = '#10281C';
export const JERRY_CREAM = '#F5F1E3';
export const JERRY_GOLD = '#F0B43B';

/** Khung bao quanh đầu (tai tới cằm) trong hệ toạ độ của logo. */
export const HEAD_BOX = { x: 108, y: 66, width: 284, height: 200 };

/** Đầu có cằm phẳng ở y = 264 (bản màu, nấp sau một mép). */
export const HEAD_FILLED = 'M151.5 264V242Q154.5 198 165.5 171.5A48 48 0 1 1 213.3 127.8Q250.5 113.5 287.7 127.8A48 48 0 1 1 335.5 171.5Q346.5 198 349.5 242V264Z';
/** Đường viền đầu, hở ở cằm: bản nét chìm đặt cằm lên một đường ngang. */
export const HEAD_OUTLINE = 'M153 252Q154.5 198 165.5 171.5A48 48 0 1 1 213.3 127.8Q250.5 113.5 287.7 127.8A48 48 0 1 1 335.5 171.5Q346.5 198 348 252';
export const HORIZON = 'M124 252H376';
export const NOSE = 'M239 204.5Q250.5 200.5 262 204.5Q263.4 207 259.2 212.8Q253.8 219 250.5 219Q247.2 219 241.8 212.8Q237.6 207 239 204.5Z';
export const EYES = [211.5, 289.5];
export const JOY_EYES = 'M197 194Q211.5 175 226 194M275 194Q289.5 175 304 194';
export const SMILE = 'M235 231Q250.5 245 266 231';
export const SURPRISED_BROWS = 'M196 162Q210 151 224 158M277 158Q291 151 305 162';

/** Hai đồng xu cạnh cằm (bản nét chìm ở thẻ Hũ). */
export const COINS = [
  { cx: 382, cy: 226, r: 20, ring: 10 },
  { cx: 418, cy: 242, r: 14, ring: 6.5 },
];

const canvasPaths = new Map();
function path2d(d) {
  if (typeof Path2D === 'undefined') return null;
  if (!canvasPaths.has(d)) canvasPaths.set(d, new Path2D(d));
  return canvasPaths.get(d);
}

/**
 * Vẽ đầu Jerry nét chìm lên canvas (biểu đồ). `centerX` là giữa đầu, `baseY` là đường cằm,
 * `width` là bề ngang đầu tính bằng px. Không vẽ gì nếu trình duyệt không có Path2D.
 */
export function drawJerryOutline(ctx, { centerX, baseY, width, color, alpha = 0.32, lineWidth = 1.5 }) {
  const outline = path2d(HEAD_OUTLINE);
  const nose = path2d(NOSE);
  if (!outline || !nose) return;
  const scale = width / HEAD_BOX.width;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(centerX - 250.5 * scale, baseY - 252 * scale);
  ctx.scale(scale, scale);
  ctx.lineWidth = lineWidth / scale;
  ctx.stroke(outline);
  ctx.beginPath();
  EYES.forEach((x) => {
    ctx.moveTo(x + 10, 192);
    ctx.arc(x, 192, 10, 0, Math.PI * 2);
  });
  ctx.fill();
  ctx.fill(nose);
  ctx.restore();
}
