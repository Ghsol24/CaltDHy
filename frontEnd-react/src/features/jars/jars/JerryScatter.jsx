import React, { useContext } from 'react';
import { JerryOutline } from '../../../components/ui/jerry/JerryMark';
import { JarsSplitContext } from './jarsSplitContext';

// Khung lát đủ cho ô "Tạo hũ mới" lớn nhất ở bố cục hai cột; thẻ nhỏ hơn thì phần thừa bị cắt.
const COLS = 8;
const ROWS = 7;
const CELL = { width: 84, height: 64 };

// Số giả ngẫu nhiên cố định theo chỉ số: trông lộn xộn nhưng lần vẽ nào cũng như nhau.
const noise = (seed) => {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return value - Math.floor(value);
};

const HEADS = Array.from({ length: COLS * ROWS }, (_, index) => {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  return {
    left: Math.round((col + (row % 2) * 0.5 - 0.3) * CELL.width + (noise(index + 1) - 0.5) * 26),
    top: Math.round((row - 0.2) * CELL.height + (noise(index + 101) - 0.5) * 20),
    width: Math.round(54 + noise(index + 201) * 22),
    turn: Math.round((noise(index + 301) - 0.5) * 70),
    coins: noise(index + 401) > 0.82,
  };
});

/** Nhiều Jerry nét chìm nằm nghiêng ngả, lát kín nền một thẻ. Chỉ để trang trí, đứng yên, chỉ có ở bố cục hai cột. */
export const JerryScatter = React.memo(function JerryScatter() {
  // Hơn 500 phần tử: màn hẹp không tạo chúng chỉ để giấu đi (trang Hũ có giới hạn 800, xem browser-security).
  if (!useContext(JarsSplitContext)) return null;
  return (
    <span className="jerry-scatter" aria-hidden="true">
      {HEADS.map((head) => (
        <span
          key={`${head.left}:${head.top}`}
          className="jerry-scatter__head"
          style={{ '--x': `${head.left}px`, '--y': `${head.top}px`, '--w': `${head.width}px`, '--turn': `${head.turn}deg` }}
        >
          <JerryOutline coins={head.coins} />
        </span>
      ))}
    </span>
  );
});
