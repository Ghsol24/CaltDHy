import React from 'react';
import { HEAD_BOX } from '../../components/ui/jerry/jerryArt';
import { Branch, EarFlower, Hat, LuckyMoney, Scarf, TetCakes } from './seasonArt';
import './season.css';

const VIEWBOX = `${HEAD_BOX.x} ${HEAD_BOX.y} ${HEAD_BOX.width} ${HEAD_BOX.height}`;

// Khăn và bánh nằm trên mép thẻ thì lún xuống; đồ cầm tay thì lắc quanh chỗ cầm.
const SINK = [
  { transform: 'none' },
  { transform: 'translateY(4px) scaleY(.94)', offset: 0.35 },
  { transform: 'translateY(-2px)', offset: 0.75 },
  { transform: 'none' },
];
const SWAY = [
  { transform: 'none' },
  { transform: 'rotate(5deg)', offset: 0.35 },
  { transform: 'rotate(-3deg)', offset: 0.75 },
  { transform: 'none' },
];

// head: đi theo đầu Jerry khi nhún. front: nằm trước mép thẻ, dưới hai tay.
const LOOKS = {
  winter: { head: <Hat />, front: <Scarf />, hop: SINK },
  beforeTet: { front: <Branch kind="dao" />, hop: SWAY },
  tetEve: { front: <TetCakes />, hop: SINK },
  tet: { head: <EarFlower />, front: <LuckyMoney />, hop: SWAY },
  spring: { front: <Branch kind="mai" />, hop: SWAY },
};

/** Món đội hoặc cài trên đầu Jerry, đặt chung khung nhún với khuôn mặt. */
export function SeasonHead({ season }) {
  const art = LOOKS[season].head;
  if (!art) return null;
  return <svg className="season-over" viewBox={VIEWBOX} fill="none" aria-hidden="true" focusable="false">{art}</svg>;
}

/** Khăn hoặc đồ cầm. `ref.current.hop(timing)` cho nó nhún nhẹ theo cú nhún của đầu. */
export function SeasonFront({ season, ref }) {
  const svgRef = React.useRef(null);
  const { front, hop } = LOOKS[season];
  React.useImperativeHandle(ref, () => ({ hop: (timing) => svgRef.current?.animate(hop, timing) }), [hop]);
  return (
    <svg ref={svgRef} className="season-over season-over--front" viewBox={VIEWBOX} fill="none" aria-hidden="true" focusable="false">
      {front}
    </svg>
  );
}
