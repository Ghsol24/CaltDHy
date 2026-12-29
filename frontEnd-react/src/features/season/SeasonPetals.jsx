import React from 'react';
import { useSignatureLoginStore } from '../../stores/useSignatureLoginStore';
import { useWelcomeStore } from '../../stores/useWelcomeStore';
import { flyingPetals, petalFrames, petalTransform, restingPetals } from './petalScatter';
import { Petal } from './seasonArt';

const KINDS = { beforeTet: ['dao'], tet: ['mai', 'dao'], spring: ['mai'] };

const STORAGE_KEY = 'caltdhy_season_petals';
const COUNT_AFTER_MS = 1200;

// Ngày đã rơi gần nhất, giữ cả trong bộ nhớ phòng khi không dùng được localStorage.
let lastFallDay = null;

function hasFallen(day) {
  if (lastFallDay === day) return true;
  try {
    return localStorage.getItem(STORAGE_KEY) === day;
  } catch {
    return false;
  }
}

function rememberFall(day) {
  lastFallDay = day;
  try {
    localStorage.setItem(STORAGE_KEY, day);
  } catch {
    // Không lưu được (chế độ riêng tư…): vẫn nhớ trong lúc trang còn mở.
  }
}

function canFall() {
  return typeof Element.prototype.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const subscribeVisibility = (listener) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const isVisible = () => document.visibilityState === 'visible';

/** Người dùng đang thật sự nhìn thấy Trang chủ: thẻ đang mở, không bị màn đăng nhập hay màn Jerry chào che. */
function useHomeInSight() {
  const visible = React.useSyncExternalStore(subscribeVisibility, isVisible, () => true);
  const loginDone = useSignatureLoginStore((store) => store.state === 'idle');
  const welcomeClosed = useWelcomeStore((store) => store.userId === null);
  return visible && loginDone && welcomeClosed;
}

/** Đo bằng offset* chứ không bằng getBoundingClientRect: không lệch khi trang đang trượt vào hay thẻ đang nhấc lên. */
function measure(wrap) {
  const jerry = wrap.querySelector('.home-hero-jerry');
  const bubble = wrap.querySelector('.home-hero-jerry__bubble');
  const card = wrap.querySelector('.home-hero-balance-card');
  if (!jerry || !bubble || !card || !wrap.offsetWidth) return null;
  const phone = window.innerWidth < 700;
  return {
    phone,
    petal: phone ? 11 : 13,
    width: wrap.offsetWidth,
    edge: card.offsetTop,
    jerryRight: jerry.offsetLeft + jerry.offsetWidth,
    bubbleLeft: jerry.offsetLeft + bubble.offsetLeft,
    bubbleTop: jerry.offsetTop + bubble.offsetTop,
    bubbleWidth: bubble.offsetWidth,
  };
}

const sameBox = (a, b) => a === b || Boolean(a && b && Object.keys(a).every((key) => a[key] === b[key]));

const PetalLayer = ({ petals, className, ref }) => (
  <div ref={ref} className={className} aria-hidden="true">
    {petals.map((petal) => (
      <span key={petal.id} className="season-petals__petal"
        style={{ width: petal.size, height: petal.size, transform: petalTransform(petal) }}>
        <Petal kind={petal.kind} />
      </span>
    ))}
  </div>
);

/**
 * Cánh hoa rơi một lần mỗi ngày rồi dừng hẳn, vài cánh đậu lại trên mép thẻ và bong bóng.
 * Đặt trực tiếp trong `.home-hero-wrap`; đổi ngày thì đổi `key` để tính lại từ đầu.
 */
function PetalFall({ day, kinds }) {
  const inSight = useHomeInSight();
  // due: hôm nay chưa rơi. counted: đang rơi, đã tính cho hôm nay. done: chỉ còn cánh đậu.
  const [stage, setStage] = React.useState(() => (hasFallen(day) || !canFall() ? 'done' : 'due'));
  const [box, setBox] = React.useState(null);
  const flyingRef = React.useRef(null);
  const restingRef = React.useRef(null);

  const waiting = stage === 'due' && !inSight;
  const falling = Boolean(box) && !waiting && stage !== 'done';

  const resting = React.useMemo(() => (box ? restingPetals(day, kinds, box) : []), [day, kinds, box]);
  const flying = React.useMemo(
    () => (falling ? flyingPetals(day, kinds, box, resting.length) : []),
    [falling, day, kinds, box, resting],
  );

  // Đang rơi thì giữ nguyên số đo để cánh không đổi hướng giữa chừng; rơi xong thì đo lại.
  React.useLayoutEffect(() => {
    if (falling) return undefined;
    const wrap = restingRef.current.parentElement;
    const update = () => {
      const next = measure(wrap);
      setBox((current) => (sameBox(current, next) ? current : next));
    };
    update();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(wrap);
    const bubble = wrap.querySelector('.home-hero-jerry__bubble');
    if (bubble) observer.observe(bubble);
    return () => observer.disconnect();
  }, [falling]);

  React.useLayoutEffect(() => {
    if (!falling) return undefined;
    const fall = (layer, petals) => petals.map((petal, i) => layer.children[i].animate(
      petalFrames(petal),
      { duration: petal.duration, delay: petal.delay, easing: 'linear', fill: 'backwards' },
    ));
    const animations = [...fall(restingRef.current, resting), ...fall(flyingRef.current, flying)];
    // Rời trang trước mốc này thì coi như chưa xem, lần sau rơi lại.
    const counted = setTimeout(() => {
      rememberFall(day);
      setStage('counted');
    }, COUNT_AFTER_MS);
    Promise.all(animations.map((animation) => animation.finished)).then(() => setStage('done'), () => {});
    return () => {
      clearTimeout(counted);
      animations.forEach((animation) => animation.cancel());
    };
  }, [falling, resting, flying, day]);

  return (
    <>
      {falling && <PetalLayer ref={flyingRef} petals={flying} className="season-petals" />}
      <PetalLayer ref={restingRef} petals={waiting ? [] : resting} className="season-petals season-petals--resting" />
    </>
  );
}

export function SeasonPetals({ season, day }) {
  const kinds = KINDS[season];
  return kinds ? <PetalFall key={`${day}:${season}`} day={day} kinds={kinds} /> : null;
}
