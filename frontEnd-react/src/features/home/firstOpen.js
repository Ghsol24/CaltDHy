import React from 'react';
import { useSignatureLoginStore } from '../../stores/useSignatureLoginStore';
import { useWelcomeStore } from '../../stores/useWelcomeStore';
import { formatCurrency } from '../../utils/formatters';

const ROLL_MS = 650;
const START_AT = 0.8;

// Mỗi lần mở app chỉ một lần. Chạy xong mới tính, nên Trang chủ bị dựng lại giữa chừng vẫn được chạy trọn.
let played = false;

const canPlay = () => !played
  && document.visibilityState === 'visible'
  // Vừa đăng nhập thì mưa xu đã là màn mở đầu; còn màn Jerry chào thì đang che Trang chủ.
  && useSignatureLoginStore.getState().state === 'idle'
  && useWelcomeStore.getState().userId === null
  && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Trang chủ hiện ra lần đầu từ lúc mở app: cho số "Có thể chi" và các thanh chạy lên. */
export function useFirstOpen() {
  const [play] = React.useState(canPlay);
  React.useEffect(() => {
    const done = setTimeout(() => { played = true; }, play ? ROLL_MS : 0);
    return () => clearTimeout(done);
  }, [play]);
  return play;
}

/**
 * Cho con số chạy từ 80% tới đúng `amount`. Trả về ref của phần tử chỉ chứa số đó.
 * Ghi thẳng vào chữ nên thẻ không phải vẽ lại mỗi khung hình; `amount` đổi giữa chừng thì chạy tới số mới.
 */
export function useRollUp(play, amount) {
  const ref = React.useRef(null);
  const target = React.useRef(amount);
  React.useLayoutEffect(() => { target.current = amount; }, [amount]);
  React.useLayoutEffect(() => {
    if (!play) return undefined;
    const text = ref.current.firstChild;
    const startedAt = performance.now();
    let frame = 0;
    const settle = () => { text.nodeValue = formatCurrency(target.current); };
    const step = (now) => {
      const progress = Math.min(1, Math.max(0, now - startedAt) / ROLL_MS);
      if (progress === 1) {
        settle();
        return;
      }
      const share = START_AT + (1 - START_AT) * (1 - (1 - progress) ** 4);
      text.nodeValue = formatCurrency(Math.round(target.current * share));
      frame = requestAnimationFrame(step);
    };
    step(startedAt);
    return () => {
      cancelAnimationFrame(frame);
      settle();
    };
  }, [play]);
  return ref;
}
