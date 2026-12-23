import React from 'react';
import { JerryFace } from '../../components/ui/jerry/JerryMark';
import { translateChoice } from '../../i18n/translations';
import { useTranslation } from '../../i18n/useTranslation';
import { useSpendingStore } from '../../stores/useSpendingStore';
import { greetingKey } from './homeGreeting';

const HOP_MS = 420;
const JOY_AT_MS = 150;
const JOY_HOLD_MS = 1300;
const HOP_FRAMES = [
  { transform: 'none' },
  { transform: 'translateY(45%)', offset: 0.35 },
  { transform: 'translateY(-9%)', offset: 0.75 },
  { transform: 'none' },
];

// Khóa buổi đã chào gần nhất, chỉ nằm trong bộ nhớ: rời Trang chủ rồi quay lại cùng buổi thì không chào nữa.
let lastGreetedKey = null;

// Số bốc thăm câu chào, giữ nguyên trong một buổi: Trang chủ bị dựng lại cũng không nhảy sang câu khác.
let greetingRoll = { key: null, value: 0 };
const rollFor = (key) => {
  if (greetingRoll.key !== key) greetingRoll = { key, value: Math.random() };
  return greetingRoll.value;
};

/** Jerry nấp sau thẻ "Có thể chi": câu chào theo buổi, bấm vào thì nhún một cái rồi cười tít. */
export const HomeJerry = React.memo(function HomeJerry() {
  const { t, lang } = useTranslation();
  const [greeting, setGreeting] = React.useState(() => {
    const key = greetingKey();
    return { key, visible: key !== lastGreetedKey };
  });
  const [joy, setJoy] = React.useState(false);
  const keyRef = React.useRef(greeting.key);
  const buttonRef = React.useRef(null);
  const hopRef = React.useRef(null);
  const hoppingRef = React.useRef(false);
  // Một hẹn giờ duy nhất: đổi sang cười tít lúc đang nhún, rồi trở về cười nhẹ.
  const faceTimerRef = React.useRef(0);

  React.useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const key = greetingKey();
      if (key === keyRef.current) return;
      keyRef.current = key;
      setGreeting({ key, visible: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      // Chỉ tính là đã chào khi người dùng sang mục khác. Trang chủ còn bị dựng lại lúc đang tải dữ liệu
      // hoặc đổi ngôn ngữ; tính cả những lần đó thì câu chào mất ngay khi vừa mở app.
      if (useSpendingStore.getState().activeView !== 'home') lastGreetedKey = keyRef.current;
    };
  }, []);

  React.useEffect(() => () => {
    clearTimeout(faceTimerRef.current);
    hopRef.current?.cancel();
  }, []);

  const holdJoy = () => {
    setJoy(true);
    clearTimeout(faceTimerRef.current);
    faceTimerRef.current = setTimeout(() => setJoy(false), JOY_HOLD_MS);
  };

  const onTap = () => {
    // Chỉ nhún cái svg, không nhún nút, để vùng bấm đứng yên.
    const face = buttonRef.current?.querySelector('svg');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!face || typeof face.animate !== 'function' || reduced) {
      holdJoy();
      return;
    }
    if (hoppingRef.current) return;
    hoppingRef.current = true;
    // Bấm lại lúc đang cười: huỷ hẹn giờ cũ, đoạn cười tính lại từ khi nhún xong.
    clearTimeout(faceTimerRef.current);
    faceTimerRef.current = setTimeout(() => setJoy(true), JOY_AT_MS);
    const hop = face.animate(HOP_FRAMES, { duration: HOP_MS, easing: 'ease-out' });
    hopRef.current = hop;
    const done = () => {
      hoppingRef.current = false;
      hopRef.current = null;
      holdJoy();
    };
    hop.finished.then(done, () => { hoppingRef.current = false; });
  };

  const slot = greeting.key.split(':')[1];

  return (
    <div className="home-hero-jerry">
      <button ref={buttonRef} type="button" className="home-hero-jerry__btn" onClick={onTap} aria-label={t('home.jerry.hello')}>
        <JerryFace mood={joy ? 'joy' : 'happy'} className="home-hero-jerry__face" />
      </button>
      <span className="home-hero-jerry__paw home-hero-jerry__paw--left" aria-hidden="true" />
      <span className="home-hero-jerry__paw home-hero-jerry__paw--right" aria-hidden="true" />
      {greeting.visible && <p className="home-hero-jerry__bubble">{translateChoice(lang, `home.jerry.${slot}`, rollFor(greeting.key))}</p>}
    </div>
  );
});
