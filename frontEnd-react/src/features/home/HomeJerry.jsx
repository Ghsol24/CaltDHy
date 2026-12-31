import React from 'react';
import { JerryFace } from '../../components/ui/jerry/JerryMark';
import { useTranslation } from '../../i18n/useTranslation';
import { seasonFor } from '../season/seasonCalendar';
import { isSeasonDecorOn, useSeasonDecor } from '../season/seasonPref';
import { greetingKey, jerryLine } from './homeGreeting';

// Đồ theo mùa nằm ở một chunk riêng, chỉ tải khi đang trong mùa. Là phần thêm nên tải hỏng thì coi như không có:
// Jerry như ngày thường, Trang chủ không bị ảnh hưởng.
let loading;
let loadedParts = null;
const loadSeasonParts = () => (loading ??= import('../season/seasonParts').catch(() => ({})).then((parts) => (loadedParts = parts)));

// Không dùng React.lazy: khi file về trễ một nhịp, Suspense hoãn tới 0,3 giây mới hiện, thành ra thấy Jerry trơ
// rồi mới có mũ. Ở đây tải xong từ trước thì có ngay trong lượt vẽ đầu, về trễ thì hiện ngay khi về.
function useSeasonParts(wanted) {
  const [parts, setParts] = React.useState(loadedParts);
  React.useEffect(() => {
    if (!wanted || parts) return undefined;
    let mounted = true;
    loadSeasonParts().then((next) => { if (mounted) setParts(next); });
    return () => { mounted = false; };
  }, [wanted, parts]);
  return (wanted && parts) || {};
}

const HOP_TIMING = { duration: 420, easing: 'ease-out' };
const JOY_AT_MS = 150;
const JOY_HOLD_MS = 1300;
const HOP_FRAMES = [
  { transform: 'none' },
  { transform: 'translateY(45%)', offset: 0.35 },
  { transform: 'translateY(-9%)', offset: 0.75 },
  { transform: 'none' },
];

// Số bốc thăm câu chào, giữ nguyên trong một buổi: Trang chủ bị dựng lại cũng không nhảy sang câu khác.
let greetingRoll = { key: null, value: 0 };
const rollFor = (key) => {
  if (greetingRoll.key !== key) greetingRoll = { key, value: Math.random() };
  return greetingRoll.value;
};

// Mã của Trang chủ vừa nạp là tải luôn đồ của hôm nay, để Jerry hiện ra đã mặc sẵn.
if (isSeasonDecorOn() && seasonFor(greetingKey().split(':')[0])) loadSeasonParts();

/**
 * Bong bóng lời ôm sát chữ. Câu phải xuống dòng thì trình duyệt vẫn để ô rộng hết cỡ, chữ dồn về một bên; nên
 * đo dòng dài nhất rồi thu ô lại. Theo dõi chính cái ô chứ không nghe sự kiện `resize`: lúc sự kiện đó tới,
 * Chrome còn trả `100vw` cũ.
 * `ready`: ô đã đúng cỡ. Cánh hoa đậu trên ô nên phải đợi.
 */
function useSnugBubble(line) {
  const textRef = React.useRef(null);
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const text = textRef.current;
    const bubble = text.parentElement;
    const fit = () => {
      bubble.style.width = '';
      // +1: offsetWidth đã làm tròn, thiếu nửa điểm ảnh là chữ rớt thêm một dòng.
      if (text.getClientRects().length > 1) bubble.style.width = `${text.offsetWidth + 1}px`;
    };
    fit();
    setReady(true);
    document.fonts?.ready.then(fit);
    if (typeof ResizeObserver !== 'function') return undefined;
    // Đợi khung hình sau: đổi cỡ ô ngay trong lúc báo thì trình duyệt phát sự kiện lỗi.
    const observer = new ResizeObserver(() => requestAnimationFrame(fit));
    observer.observe(bubble);
    return () => observer.disconnect();
  }, [line]);
  return { textRef, ready };
}

/** Jerry nấp sau thẻ "Có thể chi": câu chào theo buổi, bấm vào thì nhún một cái rồi cười tít. */
export const HomeJerry = React.memo(function HomeJerry() {
  const { t, lang } = useTranslation();
  // Khóa buổi (ngày:buổi) của câu đang hiện; sang buổi mới thì câu đổi theo.
  const [key, setKey] = React.useState(greetingKey);
  const [joy, setJoy] = React.useState(false);
  const keyRef = React.useRef(key);
  const headRef = React.useRef(null);
  const frontRef = React.useRef(null);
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
      setKey(key);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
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
    // Nhún khung đầu (mặt cùng mũ, hoa cài tai), không nhún nút, để vùng bấm đứng yên.
    const head = headRef.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!head || typeof head.animate !== 'function' || reduced) {
      holdJoy();
      return;
    }
    if (hoppingRef.current) return;
    hoppingRef.current = true;
    // Bấm lại lúc đang cười: huỷ hẹn giờ cũ, đoạn cười tính lại từ khi nhún xong.
    clearTimeout(faceTimerRef.current);
    faceTimerRef.current = setTimeout(() => setJoy(true), JOY_AT_MS);
    const hop = head.animate(HOP_FRAMES, HOP_TIMING);
    hopRef.current = hop;
    frontRef.current?.hop(HOP_TIMING);
    const done = () => {
      hoppingRef.current = false;
      hopRef.current = null;
      holdJoy();
    };
    hop.finished.then(done, () => { hoppingRef.current = false; });
  };

  const [day, slot] = key.split(':');
  const decorOn = useSeasonDecor();
  const season = decorOn ? seasonFor(day) : null;
  const { SeasonHead, SeasonFront, SeasonPetals } = useSeasonParts(Boolean(season));
  const line = jerryLine(lang, season, slot, rollFor(key));
  const { textRef, ready } = useSnugBubble(line);

  return (
    <>
      {ready && SeasonPetals && <SeasonPetals season={season} day={day} />}
      <div className="home-hero-jerry">
        <button type="button" className="home-hero-jerry__btn" onClick={onTap} aria-label={t('home.jerry.hello')}>
          <span ref={headRef} className="home-hero-jerry__head">
            <JerryFace mood={joy ? 'joy' : 'happy'} className="home-hero-jerry__face" />
            {SeasonHead && <SeasonHead season={season} />}
          </span>
        </button>
        {SeasonFront && <SeasonFront ref={frontRef} season={season} />}
        <span className="home-hero-jerry__paw home-hero-jerry__paw--left" aria-hidden="true" />
        <span className="home-hero-jerry__paw home-hero-jerry__paw--right" aria-hidden="true" />
        <p className="home-hero-jerry__bubble"><span ref={textRef}>{line}</span></p>
      </div>
    </>
  );
});
