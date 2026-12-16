import { useEffect, useRef } from 'react';

const LOCK_PX = 10;        // đi quá mức này mới biết là kéo ngang hay kéo dọc
const COMMIT_PX = 48;
const FLICK_PX = 20;
const FLICK_SPEED = 0.45;  // px/ms
const LEAVE_MS = 120;
const ENTER_MS = 200;

/** Hướng của cử chỉ: null khi chưa rõ, 'y' là người dùng đang cuộn trang. */
export function swipeAxis(dx, dy) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

/** Nhấc tay thì đi đâu: 1 = kế tiếp (kéo sang trái), -1 = trước đó, 0 = ở lại. */
export function swipeOutcome({ dx, ms, canPrev, canNext }) {
  const distance = Math.abs(dx);
  const flicked = distance >= FLICK_PX && distance / Math.max(1, ms) >= FLICK_SPEED;
  if (distance < COMMIT_PX && !flicked) return 0;
  if (dx < 0) return canNext ? 1 : 0;
  return canPrev ? -1 : 0;
}

/** Hình chạy theo ngón tay; phía đã hết thì nặng tay và chỉ nhích một chút. */
export function swipeOffset(dx, { canPrev, canNext }) {
  if (dx < 0 ? canNext : canPrev) return dx;
  return Math.sign(dx) * Math.min(32, Math.abs(dx) * 0.25);
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Tab ẩn thì animation đứng: có hạn giờ để không bao giờ kẹt giữa chừng.
const settled = (animation, ms) => Promise.race([
  animation.finished.catch(() => {}), new Promise((resolve) => { window.setTimeout(resolve, ms + 200); }),
]);

/**
 * Vuốt ngang để sang phần trước / kế tiếp. Trải `handlers` lên khung đứng yên (đặt `touch-action: pan-y`
 * để kéo dọc vẫn cuộn trang) và gắn `trackRef` vào phần chạy theo ngón tay. Vị trí ghi thẳng vào `style`,
 * không qua state, nên không dựng lại React theo từng lần nhích. Luôn cần nút bấm làm cách thay thế.
 */
export function useHorizontalSwipe({ enabled = true, canPrev, canNext, onStep }) {
  const trackRef = useRef(null);
  const dragRef = useRef(null);
  const swallowClickRef = useRef(false);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const springBack = () => {
    const track = trackRef.current;
    if (!track?.style.transform) return;
    const from = track.style.transform;
    track.style.transform = '';
    if (!reducedMotion()) track.animate([{ transform: from }, { transform: 'none' }], { duration: ENTER_MS, easing: 'ease-out' });
  };

  const leaveTo = async (step) => {
    const track = trackRef.current;
    const from = track.style.transform || 'none';
    if (reducedMotion()) {
      track.style.transform = '';
      onStep(step);
      return;
    }
    busyRef.current = true;
    const away = -step * track.clientWidth * 0.45;
    const leaving = track.animate([{ transform: from, opacity: 1 }, { transform: `translateX(${away}px)`, opacity: 0 }],
      { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' });
    await settled(leaving, LEAVE_MS);
    track.style.transform = '';
    if (aliveRef.current) {
      onStep(step);
      // Chờ phần mới được vẽ rồi mới trượt vào từ phía đối diện.
      await new Promise((resolve) => { requestAnimationFrame(resolve); window.setTimeout(resolve, 100); });
      if (aliveRef.current) {
        track.animate([{ transform: `translateX(${-away}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: ENTER_MS, easing: 'ease-out' });
      }
    }
    leaving.cancel();
    busyRef.current = false;
  };

  const onPointerDown = (event) => {
    swallowClickRef.current = false;
    if (!enabled || busyRef.current || !event.isPrimary || event.button > 0) return;
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, axis: null };
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.axis) {
      drag.axis = swipeAxis(dx, event.clientY - drag.y);
      if (drag.axis === 'y') dragRef.current = null;
      if (drag.axis !== 'x') return;
      swallowClickRef.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    if (trackRef.current && !reducedMotion()) {
      trackRef.current.style.transform = `translateX(${Math.round(swipeOffset(dx, { canPrev, canNext }))}px)`;
    }
  };
  const onPointerUp = (event) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.axis !== 'x') return;
    const step = swipeOutcome({ dx: event.clientX - drag.x, ms: event.timeStamp - drag.time, canPrev, canNext });
    if (step) leaveTo(step);
    else springBack();
  };
  const onPointerCancel = () => {
    dragRef.current = null;
    springBack();
  };
  // Vuốt xong không được tính là bấm vào thứ nằm dưới ngón tay.
  const onClickCapture = (event) => {
    if (!swallowClickRef.current) return;
    swallowClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return { trackRef, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture } };
}
