import React from 'react';
import {
  COINS, EYES, HEAD_BOX, HEAD_FILLED, HEAD_OUTLINE, HORIZON, JERRY_CREAM, JERRY_INK, JOY_EYES, NOSE, SMILE, SURPRISED_BROWS,
} from './jerryArt';

const HEAD_VIEWBOX = `${HEAD_BOX.x} ${HEAD_BOX.y} ${HEAD_BOX.width} ${HEAD_BOX.height}`;

/**
 * Đầu Jerry bản màu (kem, nét mực) như trong logo. `mood`: calm | happy | joy | surprised.
 * calm là mặt trơn của biểu đồ Dòng tiền; happy và joy có miệng cười; surprised có mày nhướn.
 * Chỉ để trang trí: lời Jerry nói (nếu có) nằm ở chữ bên cạnh.
 */
export const JerryFace = React.memo(function JerryFace({ mood = 'calm', className }) {
  const surprised = mood === 'surprised';
  // Mắt calm giữ nguyên như cũ; happy và surprised to hơn một chút, đốm sáng theo cỡ mắt.
  const eye = surprised ? { cy: 190, r: 13 } : mood === 'happy' ? { cy: 187, r: 11 } : { cy: 189, r: 10 };
  const glintR = mood === 'calm' ? 3.4 : eye.r * 0.34;
  return (
    <svg className={className} viewBox={HEAD_VIEWBOX} fill="none" aria-hidden="true" focusable="false">
      <path d={HEAD_FILLED} fill={JERRY_CREAM} stroke={JERRY_INK} strokeWidth="10" strokeLinejoin="round" />
      {mood === 'joy' ? (
        <path d={JOY_EYES} stroke={JERRY_INK} strokeWidth="10" strokeLinecap="round" />
      ) : EYES.map((x) => (
        <g key={x}>
          <circle cx={x} cy={eye.cy} r={eye.r} fill={JERRY_INK} />
          <circle cx={x + 3.5} cy={eye.cy - 4} r={glintR} fill="#FFFFFF" />
        </g>
      ))}
      {surprised && <path d={SURPRISED_BROWS} stroke={JERRY_INK} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />}
      {(mood === 'happy' || mood === 'joy') && <path d={SMILE} stroke={JERRY_INK} strokeWidth="6.5" strokeLinecap="round" />}
      {surprised && <ellipse cx="250.5" cy="238" rx="6.5" ry="8" fill={JERRY_INK} />}
      <path d={NOSE} fill={JERRY_INK} />
    </svg>
  );
});

/**
 * Jerry nét chìm: chỉ đường viền theo `currentColor`, cằm đặt trên một đường ngang.
 * `mood`: calm | joy. `coins` thêm hai đồng xu cạnh cằm (khung rộng hơn về bên phải).
 */
export const JerryOutline = React.memo(function JerryOutline({ mood = 'calm', coins = false, className }) {
  const width = coins ? HEAD_BOX.width + 50 : HEAD_BOX.width;
  return (
    <svg className={className} viewBox={`${HEAD_BOX.x} ${HEAD_BOX.y} ${width} ${HEAD_BOX.height}`} fill="none"
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <g strokeWidth="1.5" vectorEffect="non-scaling-stroke">
        <path d={HEAD_OUTLINE} vectorEffect="non-scaling-stroke" />
        <path d={HORIZON} vectorEffect="non-scaling-stroke" />
        {mood === 'joy' && <path d={JOY_EYES} vectorEffect="non-scaling-stroke" />}
        {coins && COINS.map((coin) => (
          <g key={coin.cx}>
            <circle cx={coin.cx} cy={coin.cy} r={coin.r} vectorEffect="non-scaling-stroke" />
            <circle cx={coin.cx} cy={coin.cy} r={coin.ring} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </g>
      {mood !== 'joy' && EYES.map((x) => <circle key={x} cx={x} cy="192" r="10" fill="currentColor" stroke="none" />)}
      <path d={NOSE} fill="currentColor" stroke="none" />
    </svg>
  );
});
