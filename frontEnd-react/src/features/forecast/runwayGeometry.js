// Khung vẽ của đường tiền (đơn vị của viewBox).
export const WIDTH = 326;
export const LEFT = 14;
export const RIGHT = WIDTH - LEFT;

/** Cắt đường tại 0 ₫: đoạn trên vẽ nét mực, đoạn dưới vẽ nét chấm đỏ và gạch chéo. */
export function splitAtZero(points) {
  const runs = [];
  let run = null;
  const push = (point, below) => {
    if (!run || run.below !== below) {
      run = { below, points: [] };
      runs.push(run);
    }
    run.points.push(point);
  };
  points.forEach((point, index) => {
    const previous = points[index - 1];
    const below = point.balance < 0;
    if (previous && (previous.balance < 0) !== below) {
      const ratio = previous.balance / (previous.balance - point.balance);
      const crossing = { day: previous.day + (point.day - previous.day) * ratio, balance: 0 };
      push(crossing, previous.balance < 0);
      push(crossing, below);
    }
    push(point, below);
  });
  return runs;
}

/** Nhãn chỉ đứng được bên phải đường khi không đụng chữ "Hôm nay" và không tràn mép; bề ngang chữ ước theo số ký tự. */
export const markerFits = (day, days, name) => {
  const x = LEFT + (day / days) * (RIGHT - LEFT);
  return x >= 92 && x + 5 + Math.max(5, name.length) * 6.6 <= WIDTH + 8;
};
