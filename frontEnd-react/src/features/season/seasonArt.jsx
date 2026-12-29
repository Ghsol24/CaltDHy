import React from 'react';
import { JERRY_CREAM as CREAM, JERRY_GOLD as GOLD, JERRY_INK as INK } from '../../components/ui/jerry/jerryArt';

// Đồ theo mùa đắp thêm cho Jerry, cùng khung 512×512 và cùng nét mực với logo. Mặt Jerry luôn là hình gốc
// (JerryFace); ở đây không có nét nào của khuôn mặt.
const WOOL = '#D9402E';
const WOOL_DEEP = '#A82A1E';
const WOOL_SOFT = '#EE6B55';
const GOLD_LIGHT = '#FCE394';
const LEAF_LIGHT = '#6DB76C';
const LEAF_DEEP = '#2E7440';

const FLOWERS = {
  dao: { petal: '#F58CA6', deep: '#D9446C', heart: '#FCE394' },
  mai: { petal: '#F9C846', deep: '#E08A1E', heart: '#B4431C' },
};

const fixed = (n) => Number(n.toFixed(1));

/** Nét vẽ đầu tròn, không tô. */
const Line = (props) => <path fill="none" strokeLinecap="round" strokeLinejoin="round" {...props} />;

// ── Mùa đông ──

const HAT_BODY = 'M204 136C198 92 214 60 250.5 60S303 92 297 136Z';
const HAT_CUFF = 'M203 122Q250.5 104 298 122Q308 126 308 136V145Q308 156 297 153Q250.5 136 204 153Q193 156 193 145V136Q193 126 203 122Z';

function pompomPath(cx, cy, r, bumps = 9) {
  const at = (k, q) => {
    const angle = (k * 2 * Math.PI) / bumps - Math.PI / 2;
    return `${fixed(cx + Math.cos(angle) * q)} ${fixed(cy + Math.sin(angle) * q)}`;
  };
  const curves = Array.from({ length: bumps }, (_, i) => `Q${at(i + 0.5, r * 1.32)} ${at(i + 1, r)}`);
  return `M${at(0, r)}${curves.join('')}Z`;
}
const POMPOM = pompomPath(250.5, 47, 16);

/** Mũ len: thân lọt giữa hai tai, gấu ôm theo đỉnh đầu. */
export const Hat = () => (
  <g transform="rotate(-5 250 140)">
    <path d={HAT_BODY} fill={WOOL} />
    <Line d="M226 118C224 96 231 78 242 68M275 118C277 96 270 78 259 68M250.5 112V72" stroke={WOOL_DEEP} strokeWidth="6.5" />
    <path d={HAT_BODY} stroke={INK} strokeWidth="10" strokeLinejoin="round" />
    <path d={HAT_CUFF} fill={WOOL_SOFT} stroke={INK} strokeWidth="10" strokeLinejoin="round" />
    <Line d="M214 129V141M232 124V135M250.5 122.5V133M269 124V135M287 129V141" stroke={WOOL_DEEP} strokeWidth="6.5" />
    <path d={POMPOM} fill={CREAM} stroke={INK} strokeWidth="9" strokeLinejoin="round" />
  </g>
);

const SCARF_WRAP = 'M160 240Q250.5 254 341 240Q349 239 349 247V262Q349 270 341 271.5Q250.5 287 160 271.5Q152 270 152 262V247Q152 239 160 240Z';

function ScarfTail({ x, y, w, h, turn }) {
  const body = `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  const fringe = [[0.2, 11], [0.5, 12], [0.8, 11]].map(([at, long]) => `M${fixed(x + w * at)} ${y + h - 2}v${long}`).join('');
  return (
    <g transform={`rotate(${turn} ${x + w / 2} ${y})`}>
      <Line d={fringe} stroke={INK} strokeWidth="7" />
      <path d={body} fill={WOOL} />
      <path d={`M${x} ${fixed(y + h * 0.62)}H${x + w}`} stroke={CREAM} strokeWidth="9" />
      <path d={body} stroke={INK} strokeWidth="9" strokeLinejoin="round" />
    </g>
  );
}

/** Khăn quấn dưới cằm, nút lệch phải, hai đuôi vắt qua mép thẻ. */
export const Scarf = () => (
  <>
    <ScarfTail x={306} y={262} w={30} h={58} turn={-16} />
    <ScarfTail x={281} y={264} w={32} h={66} turn={7} />
    <path d={SCARF_WRAP} fill={WOOL} />
    <path d="M184 246L180 273M210 249L207 277M236 250.5L235 279" stroke={CREAM} strokeWidth="9" />
    <path d={SCARF_WRAP} stroke={INK} strokeWidth="9.5" strokeLinejoin="round" />
    <path d="M282 243Q300 236 318 243Q325 246 324 258Q323 274 316 278Q300 284 285 278Q277 274 276 258Q275 246 282 243Z"
      fill={WOOL_SOFT} stroke={INK} strokeWidth="9.5" strokeLinejoin="round" />
    <Line d="M291 252Q288 261 291 270" stroke={WOOL_DEEP} strokeWidth="6" />
  </>
);

// ── Hoa đào, hoa mai ──

function Flower({ x, y, r, kind, turn }) {
  const color = FLOWERS[kind];
  const petals = [0, 1, 2, 3, 4].map((i) => {
    const angle = ((i * 72 - 90 + turn) * Math.PI) / 180;
    const at = (q) => [fixed(x + Math.cos(angle) * r * q), fixed(y + Math.sin(angle) * r * q)];
    return { i, tip: at(0.62), vein: at(0.58) };
  });
  const petalR = fixed(r * 0.5);
  // Lượt viền mực trước, lượt màu sau: viền chỉ còn ở ngoài, giữa các cánh không có vạch đen.
  return (
    <g>
      {petals.map(({ i, tip }) => <circle key={i} cx={tip[0]} cy={tip[1]} r={petalR} fill={INK} stroke={INK} strokeWidth="12" />)}
      {petals.map(({ i, tip }) => <circle key={i} cx={tip[0]} cy={tip[1]} r={petalR} fill={color.petal} />)}
      <Line d={petals.map(({ vein }) => `M${x} ${y}L${vein[0]} ${vein[1]}`).join('')} stroke={color.deep} strokeWidth={fixed(r * 0.13)} />
      <circle cx={x} cy={y} r={fixed(r * 0.24)} fill={color.heart} />
    </g>
  );
}

const Bud = ({ x, y, kind, r = 8.5 }) => <circle cx={x} cy={y} r={r} fill={FLOWERS[kind].petal} stroke={INK} strokeWidth="7" />;

const Leaf = ({ x, y, turn }) => (
  <path transform={`translate(${x} ${y}) rotate(${turn})`} d="M0 0Q10 -13 28 -9Q21 7 0 0Z"
    fill="#54B48C" stroke={INK} strokeWidth="6.5" strokeLinejoin="round" />
);

const TWIGS = 'M352 284Q372 226 398 178Q420 138 426 78M398 178Q430 160 484 150M412 150Q394 116 388 84M412 148Q444 122 470 74';

/** Cành hoa cầm bên phải. `kind`: dao | mai. */
export const Branch = ({ kind }) => (
  <>
    <Line d={TWIGS} stroke={INK} strokeWidth="15" />
    <Line d={TWIGS} stroke="#9A6238" strokeWidth="5.5" />
    <Leaf x={376} y={218} turn={-30} />
    <Leaf x={436} y={156} turn={26} />
    <Bud x={387} y={80} kind={kind} r={9} />
    <Bud x={488} y={149} kind={kind} />
    <Bud x={473} y={70} kind={kind} />
    <Flower x={427} y={56} r={28} kind={kind} turn={8} />
    <Flower x={397} y={160} r={23} kind={kind} turn={-14} />
    <Flower x={462} y={108} r={25} kind={kind} turn={24} />
    <Flower x={452} y={176} r={22} kind={kind} turn={40} />
  </>
);

/** Hoa mai cài bên tai trái. */
export const EarFlower = () => (
  <>
    <Leaf x={196} y={128} turn={150} />
    <Flower x={210} y={116} r={25} kind="mai" turn={-10} />
  </>
);

/** Một cánh hoa rơi, khung riêng 24×24. */
export const Petal = ({ kind }) => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    <path d="M12 21.4C6.6 17.6 3.6 13 5.4 8.4C6.6 5.4 9.4 4.4 12 7C14.6 4.4 17.4 5.4 18.6 8.4C20.4 13 17.4 17.6 12 21.4Z"
      fill={FLOWERS[kind].petal} stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M12 18V12.6" stroke={FLOWERS[kind].deep} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

// ── Tết ──

/** Bao lì xì đỏ, đồng xu vàng ở giữa. */
export const LuckyMoney = () => (
  <g transform="rotate(11 396 200)">
    <rect x="356" y="128" width="80" height="124" rx="10" fill={WOOL} />
    <path d="M358 138Q396 182 434 138V136Q434 128 426 128H366Q358 128 358 136Z" fill={WOOL_DEEP} />
    <Line d="M360 141Q396 182 432 141" stroke={GOLD} strokeWidth="6" />
    <Line d="M369 236H423M369 226V236M423 226V236" stroke={GOLD} strokeWidth="5" />
    <rect x="356" y="128" width="80" height="124" rx="10" stroke={INK} strokeWidth="10" strokeLinejoin="round" />
    <circle cx="396" cy="194" r="21" fill={GOLD} stroke={INK} strokeWidth="7.5" />
    <circle cx="396" cy="194" r="10" stroke={GOLD_LIGHT} strokeWidth="4.5" />
  </g>
);

const CHUNG = 'M9 1Q52 -3 95 1Q103 2 103 10Q106 52 103 94Q102 102 94 103Q52 106 10 103Q2 102 1 94Q-2 52 1 10Q2 2 9 1Z';
const CHUNG_STRINGS = 'M35 0Q33 52 35 104M71 0Q73 52 70 104M0 34Q52 32 104 35M0 71Q52 73 104 70';
const GIAY = 'M14 36Q13 6 50 5Q87 6 86 36Q84 49 50 50Q16 49 14 36Z';

/** Giao thừa: bánh chưng buộc lạt dán giấy đỏ, bánh giầy lót lá đặt phía trước. */
export const TetCakes = () => (
  <>
    <g transform="translate(368 144) rotate(-7)">
      <path d={CHUNG} fill="#4E9C57" />
      <path d="M9 1Q52 -3 95 1Q99 1 101 4L4 100Q1 98 1 94Q-2 52 1 10Q2 2 9 1Z" fill={LEAF_LIGHT} />
      <path d="M103 80Q104 90 103 94Q102 102 94 103Q52 106 10 103Q4 102 2 98Q50 98 88 95Q98 94 103 80Z" fill={LEAF_DEEP} />
      <Line d="M8 44Q24 26 44 8M7 66Q36 38 66 7M44 96Q72 72 97 42M68 97Q84 84 98 66" stroke={LEAF_DEEP} strokeWidth="3.4" opacity=".55" />
      <Line d={CHUNG_STRINGS} stroke={LEAF_DEEP} strokeWidth="10" />
      <Line d={CHUNG_STRINGS} stroke="#F6E6B4" strokeWidth="6.4" />
      <path d="M52.5 27L78 52.5L52.5 78L27 52.5Z" fill={WOOL} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <circle cx="52.5" cy="52.5" r="8.5" fill={GOLD} />
      <path d={CHUNG} stroke={INK} strokeWidth="10" strokeLinejoin="round" />
    </g>
    <g transform="translate(424 203) rotate(2)">
      <path d="M50 30Q86 30 97 43Q99 48 94 51Q74 62 50 62Q26 62 6 51Q1 48 3 43Q14 30 50 30Z"
        fill={LEAF_LIGHT} stroke={INK} strokeWidth="9" strokeLinejoin="round" />
      <Line d="M14 47L22 45M86 45L79 44M30 55L36 52M70 54L65 52" stroke={LEAF_DEEP} strokeWidth="4" />
      <path d={GIAY} fill="#FFFDF5" />
      <path d="M86 36Q84 49 50 50Q26 50 17 42Q48 46 66 36Q78 28 76 13Q87 22 86 36Z" fill="#E5DDC7" />
      <Line d="M27 23Q32 15 42 13" stroke="#FFFFFF" strokeWidth="6" />
      <path d={GIAY} stroke={INK} strokeWidth="9.5" strokeLinejoin="round" />
      <circle cx="50" cy="22" r="7.5" fill={WOOL} />
      {[[58.8, 28.4], [41.2, 28.4], [41.2, 15.6], [58.8, 15.6]].map(([x, y]) => (
        <circle key={`${x}:${y}`} cx={x} cy={y} r="2.8" fill={WOOL} />
      ))}
    </g>
  </>
);
