import React, { useId } from 'react';
import { JERRY_GOLD, JERRY_INK } from '../../components/ui/jerry/jerryArt';

const BODY = 'M22 60Q22 47 36 47H84Q98 47 98 60V113Q98 129 82 129H38Q22 129 22 113Z';
const GLASS = '#F3FAF6';
const COIN_RING = '#B9770F';

// 18 chỗ đặt xu, xếp so le 4-3-4-3-4 từ đáy lên, mỗi hàng đặt từ giữa ra.
const COIN_SLOTS = [[118, 4, 0], [102.5, 3, 9.5], [87, 4, 0], [71.5, 3, 9.5], [58, 4, 0]]
  .flatMap(([y, count, shift]) => (count === 4 ? [1, 2, 0, 3] : [1, 0, 2]).map((i) => [31.5 + shift + i * 19, y]));

/**
 * Hũ nét mực đựng xu vàng, nắp mang màu của hũ.
 *
 * @param {number} percent - Phần trăm đã để dành (0 - 100). Có tiền là có ít nhất một xu.
 * @param {boolean} completed - Đã đạt mục tiêu. Nơi gọi truyền vào vì `percent` đã làm tròn (99,6 thành 100).
 * @param {string} color - Màu của hũ (nắp và nhãn phần trăm)
 * @param {number} width - Bề ngang khi vẽ (px), khung hình tỉ lệ 92:114
 * @param {number} height - Chiều cao khi vẽ (px)
 * @param {boolean} showPercent - Hiện nhãn % (tắt ở hình nhỏ cạnh tên hũ)
 */
export const JarGlassGraphic = React.memo(function JarGlassGraphic({
  percent = 0,
  completed = percent >= 100,
  color = '#5356F1',
  width = 68,
  height = 84,
  showPercent = true
}) {
  const clipId = `jar-clip-${useId().replace(/[^\w-]/g, '')}`;
  const clampedPercent = Math.max(0, Math.min(100, Number(percent) || 0));
  // Chưa đạt mục tiêu thì luôn chừa một chỗ, để không lẫn với hũ đã đầy.
  const maxCoins = completed ? COIN_SLOTS.length : COIN_SLOTS.length - 1;
  const coinCount = clampedPercent > 0
    ? Math.min(maxCoins, Math.max(1, Math.round((clampedPercent / 100) * COIN_SLOTS.length)))
    : 0;

  return (
    <div
      className="jar-glass-graphic-wrapper jar-glass-graphic-wrapper--layout"
      style={{ '--jar-glass-graphic-wrapper-width': width, '--jar-glass-graphic-wrapper-height': height }}
      aria-hidden="true"
    >
      <svg className="jar-glass-graphic-wrapper__svg--box"
        width={width}
        height={height}
        viewBox="14 20 92 114"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        focusable="false"
      >
        <defs>
          <clipPath id={clipId}><path d={BODY} /></clipPath>
        </defs>
        <path d={BODY} fill={GLASS} />
        <g clipPath={`url(#${clipId})`}>
          {COIN_SLOTS.slice(0, coinCount).map(([x, y]) => (
            <g key={`${x}-${y}`}>
              <circle cx={x} cy={y} r="10.4" fill={JERRY_GOLD} stroke={JERRY_INK} strokeWidth="3" />
              <circle cx={x} cy={y} r="4.8" stroke={COIN_RING} strokeWidth="2" />
            </g>
          ))}
        </g>
        <path d={clampedPercent > 0 ? 'M32 62V92' : 'M32 62V78'} stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" opacity=".9" />
        <path d={BODY} stroke={JERRY_INK} strokeWidth="4.6" strokeLinejoin="round" />
        <rect x="27" y="26" width="66" height="21" rx="7" fill={color} stroke={JERRY_INK} strokeWidth="4.6" />
        <path d="M36 33.5H66" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" opacity=".55" />
      </svg>

      {/* Floating Percentage Badge on top-right */}
      {showPercent && (
        <span className="jar-glass-graphic-wrapper__span--text"
          style={{ '--jar-glass-graphic-wrapper__span-color': color || '#5356F1' }}
        >
          {clampedPercent}%
        </span>
      )}
    </div>
  );
});
