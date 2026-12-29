// Tính chỗ đậu và đường rơi của cánh hoa. Số ngẫu nhiên gieo từ ngày: trong một ngày, mở lại Trang chủ
// thì cánh hoa vẫn nằm đúng chỗ cũ.

/** Mulberry32: bộ số ngẫu nhiên nhỏ, cùng `seed` thì cùng dãy số. */
function dice(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// Mỗi cánh có dãy số riêng theo số thứ tự, nên thêm bớt một cánh không làm các cánh khác nhảy chỗ.
const petalDice = (day, index) => dice(Number(day.replaceAll('-', '')) * 64 + index);

const signed = (roll) => (roll() < 0.5 ? -1 : 1);

function makePetal(roll, index, kinds, box, spot) {
  return {
    id: index,
    kind: kinds[index % kinds.length],
    x: spot[0],
    y: spot[1],
    size: box.petal * (0.88 + roll() * 0.26),
    turn: signed(roll) * (62 + roll() * 46),
    startY: -23 + roll() * 7,
    sway: 9 + roll() * 11,
    phase: roll() * Math.PI * 2,
    spin: signed(roll) * (120 + roll() * 160),
    duration: 2300 + roll() * 1100,
    delay: index === 0 ? 0 : roll() * 1100,
  };
}

// Số thứ tự cố định của từng chỗ đậu: 0–4 trên mép thẻ, rồi hai cánh trên bong bóng, một cánh bên phải Jerry.
const MAX_ON_EDGE = 5;
const ON_BUBBLE = [5, 6];
const ON_RIGHT = 7;
const FIRST_FLYING = 8;

/** Cánh đậu lại: trên mép thẻ và trên bong bóng, chừa chỗ Jerry đứng. `box` do SeasonPetals đo. */
export function restingPetals(day, kinds, box) {
  const lie = box.petal * 0.74;
  const petals = [];
  const add = (index, place) => {
    const roll = petalDice(day, index);
    petals.push(makePetal(roll, index, kinds, box, place(roll())));
  };

  const room = box.bubbleLeft - box.petal - 22;
  const onEdge = room < 8 ? 0 : Math.min(MAX_ON_EDGE, 1 + Math.floor(room / 46));
  for (let i = 0; i < onEdge; i++) add(i, (r) => [14 + (room / onEdge) * (i + 0.1 + r * 0.75), box.edge - lie]);

  add(ON_BUBBLE[0], (r) => [box.bubbleLeft + box.bubbleWidth * (0.1 + r * 0.14), box.bubbleTop - lie]);
  if (box.bubbleWidth > 110) add(ON_BUBBLE[1], (r) => [box.bubbleLeft + box.bubbleWidth * (0.5 + r * 0.24), box.bubbleTop - lie]);

  const right = box.jerryRight + 44; // chừa cành hoa, bao lì xì
  const rightRoom = box.width - right - 16 - box.petal;
  if (rightRoom > 0) add(ON_RIGHT, (r) => [right + rightRoom * r, box.edge - lie]);
  return petals;
}

/** Cánh chỉ bay qua rồi khuất sau thẻ. */
export function flyingPetals(day, kinds, box, restingCount) {
  const count = Math.max(7, (box.phone ? 13 : 19) - restingCount);
  return Array.from({ length: count }, (_, i) => {
    const roll = petalDice(day, FIRST_FLYING + i);
    return makePetal(roll, FIRST_FLYING + i, kinds, box, [box.petal + roll() * (box.width - box.petal * 3), box.edge + 6]);
  });
}

const place = (x, y, turn) => `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${turn.toFixed(0)}deg)`;

export const petalTransform = (petal) => place(petal.x, petal.y, petal.turn);

const STEPS = 9;

/** Đường rơi: chao qua lại, càng gần chỗ đậu càng êm. Chỉ có transform và opacity. */
export function petalFrames(petal) {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const t = step / STEPS;
    const x = petal.x + Math.sin(petal.phase + t * 7) * petal.sway * (1 - t ** 3);
    const y = petal.startY + (petal.y - petal.startY) * (1 - (1 - t) ** 1.15);
    return { transform: place(x, y, petal.turn + petal.spin * (1 - t)), opacity: t < 0.12 ? t / 0.12 : 1, offset: t };
  });
}
