// Bố cục màn Jerry chào: logo phóng to hết màn hình, nên mọi kích thước tính từ khung 512×512 của logo
// (public/brand/caltdhy-logo-full.svg). `scale` là số pixel cho một đơn vị của khung đó. Hàm thuần.

const LOGO = 512;
// Mặt trước của ví trong logo: góc trên trái (104, 238), rộng 286,5, cao 198; khuy cài lồi ra 17,5.
export const WALLET = { left: 104, top: 238, width: 286.5, height: 198, claspOut: 17.5 };
const HEAD_HEIGHT = WALLET.top - 80;          // từ mép ví lên tới đỉnh tai
const HEAD_TOP = WALLET.top - 117;            // từ mép ví lên tới đỉnh đầu (chỗ đặt hũ)
const CLASP = { width: 107, height: 72, top: 64 };
export const COIN_LABEL_WIDTH = 74;           // bề ngang đồng xu trên khuy, theo khung logo

export const WIDE_FROM = 700;
// Thấp hơn mức này (điện thoại nằm ngang) thì giữ nguyên bố cục và cho cuộn.
export const MIN_HEIGHT = 640;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Cỡ chữ lớn nhất (≤ `max`) để `text` nằm gọn trên một dòng rộng `room`. */
export function fitText(text, max, room, min = 0) {
  return Math.max(min, Math.min(max, Math.floor((room / (Math.max(1, text.length) * 0.56)) * 10) / 10));
}

/**
 * @param {{ width: number, height: number, keypad: boolean, step: string, awake: boolean, pocketCount: number, hasBill: boolean, droop?: number }} view
 * `keypad`: mặt ví là bàn phím số (điện thoại, máy cảm ứng); ngược lại có ô nhập thật.
 * `awake`: Jerry đang ló lên; `droop`: đầu thụt thêm khi buồn.
 */
export function getWelcomeGeometry({ width, height: rawHeight, keypad, step, awake, pocketCount, hasBill, droop = 0 }) {
  const height = Math.max(MIN_HEIGHT, rawHeight);
  const short = keypad && height < 760;
  const scale = keypad
    ? Math.min((width - 24) / (WALLET.width + WALLET.claspOut), short ? 1.02 : 1.35)
    : clamp((height - 460) / HEAD_HEIGHT, 1.2, 1.9);

  const closed = step === 'closed';
  const talking = step === 'hello' || step === 'done';
  const pockets = step === 'pockets';
  const saving = step === 'saving';

  const walletWidth = WALLET.width * scale;
  const left = (width - (WALLET.width + WALLET.claspOut) * scale) / 2;
  const keyHeight = short ? 54 : 62;

  // Phần mặt ví lộ ra dưới đáy màn hình ở từng câu.
  const visible = {
    income: keypad ? 4 * keyHeight + (short ? 62 : 92) : 240,
    saving: keypad ? (short ? 222 : 232) : 236,
    pockets: height - 138 * scale - (keypad ? 52 : 20),
  };
  visible.housing = visible.income;

  const talkTop = Math.max(keypad ? height * 0.52 : height / 2 - 18 * scale,
    (keypad ? (short ? 178 : 204) : 196) + HEAD_HEIGHT * scale);
  const whole = closed || (talking && talkTop + WALLET.height * scale + 22 <= height);
  const top = closed ? height / 2 - 18 * scale : talking ? talkTop : height - visible[step];
  const leatherHeight = whole ? WALLET.height * scale : height - top + 60;

  let sink = 0;
  if (closed) sink = awake ? 0 : 166;
  else if (pockets) sink = 20;
  else if (saving) sink = 16;
  // Máy thấp: Jerry thụt xuống một chút để nhường chỗ cho chữ, nhưng mắt vẫn phải ló ra.
  else if (step === 'income') sink = clamp(((short ? 232 : 214) + HEAD_HEIGHT * scale - top) / scale, 0, 34);
  else if (step === 'housing') sink = Math.max(droop, keypad ? clamp((222 + HEAD_HEIGHT * scale - top) / scale, 0, 24) : 0);

  // Các ngăn ví: `bandTop` là vạch trên của ngăn đầu tiên.
  const bandTop = short ? 96 : hasBill ? 106 : 98;
  const bandCount = Math.max(1, pocketCount);
  const pocketHeight = pockets
    ? clamp(Math.floor((visible.pockets - bandTop - 102 - (short ? 2 : 10)) / bandCount), 34, 62) : 0;
  const footTop = bandTop + pocketHeight * bandCount;

  // Khuy cài.
  const claspScale = closed ? scale : !keypad && !pockets ? Math.min(1.72, scale * 0.92) : 1.3;
  const claspWidth = CLASP.width * claspScale;
  const claspHeight = CLASP.height * claspScale;
  const claspLeft = walletWidth + WALLET.claspOut * scale - claspWidth;
  let claspTop = 72;
  if (closed) claspTop = CLASP.top * scale;
  else if (talking) claspTop = keypad || whole ? 99 * scale - claspHeight / 2 : 72;
  else if (pockets) claspTop = footTop + 4;
  else if (keypad) claspTop = saving ? 70 : 42 + 2 * keyHeight - claspHeight / 2;

  // Hóa đơn thò ra sau lưng Jerry.
  const billTop = keypad ? 56 : 44;
  const billWidth = walletWidth - (keypad ? 26 : 52);
  const billHeight = Math.max(120, top - billTop + 60);

  // Hũ đứng trên đầu Jerry.
  const headTop = -(HEAD_TOP - sink) * scale;
  const jarRoom = top + headTop - (keypad ? (short ? 120 : 134) : 112);
  const jarScale = clamp(jarRoom, 120, 262) / 80;

  return {
    width, height, keypad, short, scale, closed, talking, whole,
    box: LOGO * scale, boxLeft: left - WALLET.left * scale, closedBoxTop: height / 2 - 256 * scale,
    left, top, walletWidth, leatherHeight, sink, keyHeight, visible: visible[step] ?? 0,
    textTop: keypad ? 54 : 48,
    textHeight: top - HEAD_HEIGHT * scale + sink * scale - (keypad ? 54 : 48) - 4,
    claspScale, claspWidth, claspHeight, claspLeft, claspTop, claspStroke: closed ? 9 : (9 * scale) / claspScale,
    bandTop, pocketHeight, footTop, pocketPeek: clamp(pocketHeight - 27, 8, 17),
    billTop: billTop - top, billWidth, billHeight, billLeft: keypad ? 8 : 26,
    billTextHeight: Math.max(120, top - (HEAD_HEIGHT - sink) * scale - billTop + (short ? 4 : 14)),
    jarScale, jarLeft: (250.5 - WALLET.left) * scale - 50 * jarScale, jarTop: headTop - 80 * jarScale + 6,
    eye: { x: left + 146.5 * scale, y: top + (sink - 49) * scale },
  };
}

// Hũ: khung vẽ 100×80 (xu nằm trong lòng hũ, so le 4 và 5 đồng mỗi hàng).
export function getJarLayout(jarScale) {
  const coin = (56 * jarScale) / 5.45;
  const rowHeight = coin * 0.87;
  const floor = 76.5 * jarScale;
  const levelOf = (count) => floor - (count / 4.5) * rowHeight;
  const coinAt = (index) => {
    const inPair = index % 9;
    const row = Math.floor(index / 9) * 2 + (inPair < 4 ? 0 : 1);
    const column = inPair < 4 ? inPair : inPair - 4;
    return {
      x: 22 * jarScale + coin * 0.22 + column * coin + (row % 2 ? 0 : coin / 2),
      y: floor - coin - row * rowHeight,
    };
  };
  return { coin, width: 100 * jarScale, height: 80 * jarScale, levelOf, coinAt, coinsAt: (y) => ((floor - y) / rowHeight) * 4.5 };
}

/** Các vạch phần trăm thu nhập khắc trong lòng hũ; bỏ bớt khi chúng nằm sát nhau quá. */
export function getJarMarks({ levelOf }, jarScale, coinsPerTenPercent, jarMax) {
  const gap = levelOf(0) - levelOf(coinsPerTenPercent);
  const percents = gap >= 15 ? [10, 20, 30] : gap >= 8 ? [10, 30] : [30];
  return percents
    .map((percent) => ({ percent, count: (coinsPerTenPercent * percent) / 10 }))
    .filter(({ count }) => count <= jarMax && levelOf(count) > 16 * jarScale)
    .map(({ percent, count }) => ({ percent, y: levelOf(count) }));
}

/** Mép răng cưa của tờ hóa đơn. */
export function getBillPath(width, height) {
  const teeth = Math.max(6, Math.round(width / 22));
  const tooth = width / teeth;
  let path = `M0 ${height}V10`;
  for (let i = 0; i < teeth; i += 1) path += `L${((i + 0.5) * tooth).toFixed(1)} 0L${((i + 1) * tooth).toFixed(1)} 10`;
  return `${path}V${height}Z`;
}
