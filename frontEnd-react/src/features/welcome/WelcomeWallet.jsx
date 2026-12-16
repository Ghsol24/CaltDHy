import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../../i18n/welcomeTranslations';
import './welcome.css';
import { landOnMark } from '../../components/ui/signatureCoinMotion';
import { useCloseWatcher } from '../../hooks/useCloseWatcher';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useTranslation } from '../../i18n/useTranslation';
import { formatCurrency, formatInputNumber, getLocalMonthString } from '../../utils/formatters';
import { getUserErrorMessage } from '../../utils/userErrors';
import {
  POCKETS, HOUSING_CATEGORY, cleanAmount, getEmergencyFund, getJerryMood, getPocketAmounts,
  getWelcomeLimits, getWelcomePlan, shareCoins,
} from '../../utils/welcomePlan';
import { ClaspArt, FlyingLogo, JerryHand, JerryHead, WalletBack, WalletLip } from './JerryScene';
import { markWelcomeSeen, saveWelcomePlan } from './saveWelcomePlan';
import { COIN_LABEL_WIDTH, WIDE_FROM, fitText, getBillPath, getJarLayout, getJarMarks, getWelcomeGeometry } from './welcomeGeometry';
import {
  BLINK_EVERY_MS, blink, createDropLimiter, findLogo, flyScreen, hop, motionOff, nextFrame, snapClasp, tossCoins, wait, waveHand,
} from './welcomeMotion';

// closed (ví đóng) → hello → income → housing → saving → pockets → done
const QUESTIONS = ['income', 'housing', 'saving', 'pockets'];
const NEXT = { hello: 'income', income: 'housing', housing: 'saving', saving: 'pockets' };
const BACK = { housing: 'income', saving: 'housing', pockets: 'saving', done: 'pockets' };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'delete'];
const DROOP = { sad: 5, down: 12 };
const CHEER = { glad: 1, joy: 2 };
const LOOK_BACK_MS = 2600;
const GAZE_MS = 160; // nhịp trượt của mắt, khớp `.jerry-gaze` trong welcome.css

const px = (value) => `${Math.round(value * 100) / 100}px`;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sum = (list) => list.reduce((total, value) => total + value, 0);
// Tên của những xu vừa thêm, để biết xu nào được rơi (createDropLimiter).
const newCoins = (place, from, to) => Array.from({ length: Math.max(0, to - from) }, (_, index) => `${place}:${from + index}`);
const tileOf = (node) => {
  const box = node?.getBoundingClientRect();
  return box ? { left: box.left, top: box.top, size: box.width } : null;
};

function readView() {
  const { innerWidth: width, innerHeight: height } = window;
  return { width, height, keypad: width < WIDE_FROM || window.matchMedia('(pointer: coarse)').matches };
}

/**
 * Màn Jerry chào: 3 câu hỏi rồi chia sẵn hạn mức tháng, diễn ra ngay bên trong logo phóng to.
 * `origin`: ô logo mà màn hình nở ra từ đó; `intro`: có màn tự giới thiệu hay vào thẳng câu 1.
 */
export function WelcomeWallet({ origin, intro, onCovered, onClose }) {
  const { t, label } = useTranslation();
  const titleId = useId();

  const [screen, setScreen] = useState(readView);
  const [view, setView] = useState(() => ({ step: 'closed', awake: false, hand: 'hide', flying: !motionOff(), saving: false, error: '' }));
  const [income, setIncome] = useState('');
  const [housing, setHousing] = useState('');
  const [jarCoins, setJarCoins] = useState(0);
  const [sorted, setSorted] = useState(null);
  const [picked, setPicked] = useState(0);
  const [drops] = useState(createDropLimiter);
  const patch = useCallback((next) => setView((current) => ({ ...current, ...next })), []);

  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const logoRef = useRef(null);
  const bodyRef = useRef(null);
  const coinsRef = useRef(null);
  const headRef = useRef(null);
  const eyesRef = useRef(null);
  const gazeRef = useRef(null);
  const noseRef = useRef(null);
  const handRef = useRef(null);
  const claspCoinRef = useRef(null);
  const claspRingRef = useRef(null);
  const headingRef = useRef(null);
  const inputRef = useRef(null);
  const turnRef = useRef(0);
  const dragRef = useRef(null);
  const aliveRef = useRef(false);
  const busyRef = useRef(true);
  const fundRef = useRef({ id: null, retrying: false });
  const lookRef = useRef({ timer: 0, following: false, since: 0 });

  const { step, awake, flying } = view;
  const daysInMonth = useMemo(() => {
    const [year, month] = getLocalMonthString().split('-').map(Number);
    return new Date(year, month, 0).getDate();
  }, []);
  const plan = getWelcomePlan({ income, housing, jarCoins, daysInMonth });
  const planKey = `${plan.pocketCoins}x${plan.coin}`;
  const pockets = sorted?.key === planKey ? sorted.coins : shareCoins(plan.pocketCoins);
  const freeCoins = plan.pocketCoins - sum(pockets);
  const amounts = getPocketAmounts(plan, pockets);
  const limits = getWelcomeLimits(plan, pockets);
  const mood = getJerryMood(step, plan);
  const hasBill = plan.housing > 0;
  const geometry = getWelcomeGeometry({
    ...screen, step, awake, hasBill, pocketCount: POCKETS.length + (hasBill ? 1 : 0), droop: DROOP[mood] || 0,
  });
  const { keypad } = geometry;
  const money = (value) => formatCurrency(value, { currency: 'VND' });

  // Giá trị mới nhất cho các hàm chạy sau `await`.
  const latest = useRef(null);
  latest.current = { step, geometry, mood, look: income.length % 2 ? -3 : 3, hasIncome: Boolean(income) };

  const blocked = step === 'closed' || (step === 'income' && !plan.enoughIncome) || (step === 'housing' && plan.nothingLeft);

  // ── Mắt Jerry: nhìn theo con trỏ hoặc ngón tay, một lúc sau thì nhìn lại chỗ cần nhìn. ──
  // Làm tròn nửa đơn vị: nhích quá nhỏ để thấy thì khỏi vẽ lại cả cái đầu.
  const lookAt = useCallback((x, y) => {
    const half = (value) => Math.round(value * 2) / 2;
    if (gazeRef.current) gazeRef.current.style.transform = `translate(${half(x)}px, ${half(y)}px)`;
    if (noseRef.current) noseRef.current.style.transform = `translate(${half(x * 0.4)}px, ${half(y * 0.4)}px)`;
  }, []);
  const restGaze = useCallback(() => {
    const { step: at, mood: feeling, look, hasIncome } = latest.current;
    if (feeling === 'sad' || feeling === 'down') lookAt(0, 5);
    else if (at === 'housing') lookAt(2, -5);
    else if (at === 'saving') lookAt(0, -5);
    else if (at === 'pockets') lookAt(0, 6);
    else if (at === 'income' && hasIncome) lookAt(look, -4);
    else lookAt(0, 0);
  }, [lookAt]);
  const releaseGaze = useCallback((after) => {
    window.clearTimeout(lookRef.current.timer);
    lookRef.current.timer = window.setTimeout(() => {
      lookRef.current.following = false;
      rootRef.current?.removeAttribute('data-following');
      restGaze();
    }, after);
  }, [restGaze]);
  const followPointer = (event) => {
    if (motionOff() || !stageRef.current) return;
    const { geometry: g, mood: feeling } = latest.current;
    const frame = stageRef.current.getBoundingClientRect();
    const dx = (event.clientX - frame.left - g.eye.x) / g.scale;
    const dy = (event.clientY - frame.top - g.eye.y) / g.scale;
    const pull = (feeling === 'sad' || feeling === 'down' ? 0.65 : 1) / (Math.hypot(dx, dy) + 60);
    const now = performance.now();
    if (!lookRef.current.following) lookRef.current = { ...lookRef.current, following: true, since: now };
    // Mắt trượt tới chỗ ngón tay trước, rồi bám sát: trượt lại từ đầu ở mỗi lần nhích là vẽ lại đầu liên tục.
    else if (now - lookRef.current.since > GAZE_MS) rootRef.current?.setAttribute('data-following', '');
    lookAt(dx * pull * 14, dy * pull * 11);
    releaseGaze(event.pointerType === 'touch' ? 900 : LOOK_BACK_MS);
  };
  useEffect(() => { if (!lookRef.current.following) restGaze(); });
  useEffect(() => () => window.clearTimeout(lookRef.current.timer), []);
  useEffect(() => {
    const timer = window.setInterval(() => blink(eyesRef.current), BLINK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);

  // ── Kích thước màn hình. Đổi cỡ cửa sổ thì nhảy thẳng tới chỗ mới, không trượt. ──
  useEffect(() => {
    let timer = 0;
    const measure = () => {
      rootRef.current?.setAttribute('data-resizing', '');
      setScreen(readView());
      window.clearTimeout(timer);
      timer = window.setTimeout(() => rootRef.current?.removeAttribute('data-resizing'), 160);
    };
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.clearTimeout(timer);
    };
  }, []);

  const toss = (count, into) => tossCoins({
    coins: coinsRef.current ? [...coinsRef.current.children] : [], turnRef, count, into,
    walletWidth: latest.current.geometry.walletWidth, top: latest.current.geometry.top, head: headRef.current, body: bodyRef.current,
  });

  // ── Mở màn: ô logo nở ra thành cả màn hình, Jerry ló lên. Chạy trước lần vẽ đầu để không lóe. ──
  const openingRef = useRef({ origin, intro, onCovered });
  useLayoutEffect(() => {
    aliveRef.current = true;
    const opening = openingRef.current;
    const run = async () => {
      const tile = opening.origin || tileOf(findLogo());
      await flyScreen({ stage: stageRef.current, logo: logoRef.current, tile, open: true });
      if (!aliveRef.current) return;
      patch({ flying: false });
      opening.onCovered();
      await wait(motionOff() ? 0 : 300);
      if (!aliveRef.current) return;
      patch({ awake: true, hand: 'wave', ...(opening.intro ? { step: 'hello' } : {}) });
      // Nút đã hiện thì bấm được ngay, không đợi Jerry vẫy tay xong.
      if (opening.intro) busyRef.current = false;
      await wait(motionOff() ? 0 : 300);
      await waveHand(handRef.current);
      if (!aliveRef.current || opening.intro) return;
      patch({ step: 'income', hand: 'hide' });
      busyRef.current = false;
    };
    run();
    return () => { aliveRef.current = false; };
  }, [patch]);

  // ── Đi lại giữa các bước ──
  const go = (next) => {
    if (next === 'saving') setJarCoins(plan.jar);
    drops.clear();
    patch({ step: next, hand: next === 'housing' ? 'hold' : 'hide', error: '' });
  };

  const save = async () => {
    busyRef.current = true;
    // Ví khép lại trong lúc lưu; lỗi thì mở ra lại đúng chỗ cũ.
    patch({ step: 'closed', awake: false, saving: true, error: '' });
    try {
      const [id] = await Promise.all([
        saveWelcomePlan({ limits, fund: getEmergencyFund(plan), fundName: t('welcome.fundName'), fundId: fundRef.current.id, retrying: fundRef.current.retrying }),
        wait(motionOff() ? 0 : 650),
      ]);
      fundRef.current = { id, retrying: false };
      markWelcomeSeen();
      if (!aliveRef.current) return;
      patch({ step: 'done', awake: true, hand: 'wave', saving: false });
      busyRef.current = false;
      await wait(motionOff() ? 0 : 420);
      if (!aliveRef.current) return;
      toss(5, true);
      waveHand(handRef.current);
    } catch (error) {
      fundRef.current.retrying = true;
      if (aliveRef.current) patch({ step: 'pockets', awake: true, saving: false, error: getUserErrorMessage(error, 'error.save') });
      busyRef.current = false;
    }
  };

  // ── Rời màn: ví đóng, cả màn hình thu lại thành logo của app ──
  const leave = async () => {
    busyRef.current = true;
    markWelcomeSeen();
    if (motionOff()) { onClose(); return; }
    patch({ step: 'closed', awake: false, hand: 'hide', error: '' });
    await wait(500);
    if (!aliveRef.current) return;
    snapClasp(claspCoinRef.current, claspRingRef.current);
    await wait(180);
    if (!aliveRef.current) return;
    const mark = findLogo();
    patch({ flying: true });
    await nextFrame();
    if (!aliveRef.current) return;
    if (mark) {
      mark.style.opacity = '0';
      await flyScreen({ stage: stageRef.current, logo: logoRef.current, tile: tileOf(mark), open: false });
      mark.style.opacity = '';
      landOnMark(mark);
    }
    if (aliveRef.current) onClose();
  };

  const next = () => {
    if (busyRef.current || blocked) return;
    snapClasp(claspCoinRef.current, claspRingRef.current);
    if (step === 'pockets') save();
    else if (step === 'done') leave();
    else go(NEXT[step]);
  };
  const stepBack = () => {
    if (busyRef.current) return;
    if (BACK[step]) go(BACK[step]);
    else leave();
  };

  useFocusTrap(rootRef, true, { onEscape: stepBack, initialFocusRef: rootRef });
  useCloseWatcher(true);
  useEffect(() => {
    if (flying || step === 'closed') return;
    (inputRef.current || headingRef.current)?.focus({ preventScroll: true });
  }, [step, flying]);

  // ── Câu 1 và 2: nhập số ──
  const typed = step === 'income' ? income : housing;
  const write = (text) => {
    const value = cleanAmount(text);
    if (value === typed) return;
    const grew = value.length > typed.length;
    (step === 'income' ? setIncome : setHousing)(value);
    // Câu 1 tiền rơi vào ví, câu 2 tiền nhà lấy ra; xóa số thì ngược lại.
    toss(clamp(Math.abs(value.length - typed.length), 1, 3), step === 'income' ? grew : !grew);
    if (!keypad) releaseGaze(0);
  };
  const press = (key) => write(key === 'delete' ? typed.slice(0, -1) : typed + key);
  const isAmountStep = step === 'income' || step === 'housing';
  const onKeyDown = (event) => {
    if (event.target.tagName === 'INPUT' && event.target.type !== 'range') {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); next(); }
      return;
    }
    if (!isAmountStep || event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^\d$/.test(event.key)) press(event.key);
    else if (event.key === 'Backspace') press('delete');
  };

  // ── Câu 3: hũ ──
  const jar = getJarLayout(geometry.jarScale);
  const changeJar = (value) => {
    const coins = clamp(Math.round(value), 0, plan.jarMax);
    if (coins === plan.jar) return;
    const before = CHEER[mood] || 0;
    const after = CHEER[getJerryMood('saving', getWelcomePlan({ income, housing, jarCoins: coins, daysInMonth }))] || 0;
    if (after > before) hop(headRef.current);
    drops.add(newCoins('jar', plan.jar, coins));
    setJarCoins(coins);
  };
  const jarFromPointer = (event) => changeJar(jar.coinsAt(event.clientY - event.currentTarget.getBoundingClientRect().top));

  // ── Câu 4: ngăn ví ──
  const pocketGap = clamp((geometry.walletWidth - 70) / Math.max(12, ...pockets.map((count) => count + 5)), 9, 22);
  const changePocket = (index, value) => {
    const count = clamp(Math.round(value), 0, pockets[index] + freeCoins);
    setPicked(index);
    drops.add(newCoins(index, pockets[index], count));
    if (count !== pockets[index]) setSorted({ key: planKey, coins: pockets.map((old, at) => (at === index ? count : old)) });
  };
  const grab = (event, drag) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { startX: event.clientX, ...drag };
  };
  const release = () => { dragRef.current = null; };

  const limitCount = Object.keys(limits).length;
  const pickedName = label(POCKETS[picked].category);
  const claspText = t({ hello: 'welcome.start', pockets: 'welcome.closeWallet', done: 'welcome.enter' }[step] || 'welcome.next');
  const claspLabel = t({ hello: 'welcome.start', pockets: 'welcome.closeWalletLabel', done: 'welcome.enterLabel' }[step] || 'welcome.next').replace('\n', ' ');
  const large = geometry.scale > 1.6;
  const titleFont = keypad ? (geometry.short ? 25 : 29) : large ? 44 : 38;
  const panelWidth = geometry.claspLeft;
  const questionIndex = QUESTIONS.indexOf(step);
  const stitchLength = geometry.walletWidth - 24 - 30 * geometry.scale;
  const incomeText = money(plan.income);
  const housingText = money(plan.housing);
  const savingText = money(plan.saving);
  const billLeft = plan.nothingLeft ? t('welcome.housingTooMuch') : housing ? t('welcome.percentOfIncome', { percent: plan.housingPercent }) : t('welcome.housingEmpty');
  const billRight = plan.nothingLeft ? '' : t('welcome.left', { amount: money(plan.rest) });

  const vars = {
    '--jerry-height': px(geometry.height), '--jerry-box': px(geometry.box), '--jerry-box-left': px(geometry.boxLeft - geometry.left),
    '--jerry-box-top': px(-238 * geometry.scale), '--jerry-left': px(geometry.left), '--jerry-top': px(geometry.top),
    '--jerry-wallet': px(geometry.walletWidth), '--jerry-leather': px(geometry.leatherHeight), '--jerry-line': px(9 * geometry.scale),
    '--jerry-corner': px(25 * geometry.scale), '--jerry-bottom-corner': px(geometry.whole ? 38 * geometry.scale : 0),
    '--jerry-sink': `${geometry.sink}px`,
    '--jerry-clasp-left': px(geometry.claspLeft), '--jerry-clasp-top': px(geometry.claspTop),
    '--jerry-clasp-width': px(geometry.claspWidth), '--jerry-clasp-height': px(geometry.claspHeight),
    '--jerry-coin-label': px(COIN_LABEL_WIDTH * geometry.claspScale),
    '--jerry-text-top': px(geometry.textTop), '--jerry-text-height': px(geometry.textHeight), '--jerry-title': px(titleFont),
    '--jerry-panel-width': px(panelWidth),
  };

  const talk = step === 'hello' || step === 'done';
  const heading = (text, className = '') => (
    <h1 id={titleId} ref={headingRef} tabIndex={-1} className={`jerry-title ${className}`}>{text}</h1>
  );

  return createPortal(
    <div ref={rootRef} className="jerry" role="dialog" aria-modal="true" tabIndex={-1} style={vars}
      aria-labelledby={step === 'closed' ? undefined : titleId} aria-label={step === 'closed' ? 'Jerry' : undefined}
      data-step={step} data-mood={mood} data-hand={view.hand} data-flying={flying || undefined} data-keypad={keypad || undefined}
      data-short={geometry.short || undefined} data-large={large || undefined}
      onKeyDown={onKeyDown} onPointerMove={followPointer} onPointerDown={followPointer} onPointerLeave={() => releaseGaze(300)}>
      <div ref={stageRef} className="jerry-stage">
        <div className="jerry-wallet">
          <div ref={bodyRef} className="jerry-wallet__body">
            <WalletBack />
            <div ref={coinsRef} aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((index) => <span key={index} className="jerry-coin jerry-coin--falling" />)}
            </div>

            <div className="jerry-bill" aria-hidden={step !== 'housing' || undefined}
              style={{ '--bill-left': px(geometry.billLeft), '--bill-top': px(geometry.billTop), '--bill-width': px(geometry.billWidth), '--bill-height': px(geometry.billHeight), '--bill-text': px(geometry.billTextHeight) }}>
              <svg width={geometry.billWidth} height={geometry.billHeight} aria-hidden="true" focusable="false">
                <path d={getBillPath(geometry.billWidth, geometry.billHeight)} />
              </svg>
              {step === 'housing' && (
                <div className="jerry-bill__text">
                  {heading(t('welcome.housingTitle'), `jerry-title--bill${t('welcome.housingTitle').length > 46 ? ' is-long' : ''}`)}
                  {keypad && (
                    <output className={`jerry-bill__amount${housing ? '' : ' is-empty'}`} aria-live="polite"
                      style={{ '--fit': px(fitText(housingText, geometry.short ? 36 : 44, geometry.billWidth - 60)) }}>{housingText}</output>
                  )}
                  <p className="jerry-bill__rest" style={{ '--fit': px(fitText(billLeft + billRight, 14, geometry.billWidth - 54, 12)) }}>
                    <span>{billLeft}</span><strong>{billRight}</strong>
                  </p>
                </div>
              )}
            </div>

            <JerryHand partRef={handRef} fingers={view.hand === 'hold' ? 'closed' : 'open'} />
            <JerryHead headRef={headRef} eyesRef={eyesRef} gazeRef={gazeRef} noseRef={noseRef} />

            {step === 'saving' && (
              <div className="jerry-jar" style={{ '--jar-left': px(geometry.jarLeft), '--jar-top': px(geometry.jarTop), '--jar-width': px(jar.width), '--jar-height': px(jar.height), '--coin': px(jar.coin) }}
                onPointerDown={(event) => { grab(event, { jar: true }); jarFromPointer(event); }}
                onPointerMove={(event) => { if (dragRef.current?.jar) jarFromPointer(event); }}
                onPointerUp={release} onPointerCancel={release}>
                <input type="range" className="jerry-range" min="0" max={plan.jarMax} step="1" value={plan.jar}
                  aria-label={t('welcome.savingLabel')} aria-valuetext={savingText} onChange={(event) => changeJar(Number(event.target.value))} />
                <svg viewBox="0 18 100 80" aria-hidden="true" focusable="false"><path className="jerry-jar__glass" d="M22 36C22 34 24 32 26 32H74C76 32 78 34 78 36V82C78 90 72 96 64 96H36C28 96 22 90 22 82V36Z" /></svg>
                {getJarMarks(jar, geometry.jarScale, plan.income / 10 / plan.coin, plan.jarMax).map(({ percent, y }) => (
                  <span key={percent} className="jerry-jar__mark" aria-hidden="true" style={{ '--y': px(y) }}>{percent}%</span>
                ))}
                {Array.from({ length: plan.jar }, (_, index) => {
                  const { x, y } = jar.coinAt(index);
                  return <span key={index} className={`jerry-coin jerry-coin--jar${drops.has(`jar:${index}`) ? ' is-dropping' : ''}`} aria-hidden="true" style={{ '--x': px(x), '--y': px(y) }} />;
                })}
                <svg className="jerry-jar__front" viewBox="0 18 100 80" aria-hidden="true" focusable="false">
                  <path d="M22 36C22 34 24 32 26 32H74C76 32 78 34 78 36V82C78 90 72 96 64 96H36C28 96 22 90 22 82V36Z" />
                  <path className="jerry-jar__neck" d="M28 32V27.5Q28 25 30.5 25H69.5Q72 25 72 27.5V32Z" />
                  <path className="jerry-jar__shine" d="M28.5 42V76" />
                </svg>
                {plan.jar === 0 && <span className="jerry-jar__tip" aria-hidden="true">{t('welcome.savingDrag')}</span>}
              </div>
            )}

            <div className="jerry-leather" />
            <WalletLip />

            <div className="jerry-panel">
              <svg className="jerry-stitches" aria-hidden="true" focusable="false">
                <line x1={30 * geometry.scale} x2={geometry.walletWidth - 24} y1="4" y2="4" />
                {questionIndex >= 0 && (
                  <line className="is-done" x1={30 * geometry.scale} y1="4" y2="4"
                    x2={30 * geometry.scale + Math.round((stitchLength * (questionIndex + 1)) / QUESTIONS.length / 21) * 21 - 10} />
                )}
              </svg>

              {talk && (
                <p className="jerry-talk" style={{ '--talk-top': px(keypad || geometry.whole ? 32 : 66), '--talk-height': px(keypad || geometry.whole ? 198 * geometry.scale - 64 : 130) }}>
                  {t(step === 'done' ? 'welcome.doneBody' : 'welcome.helloBody')}
                </p>
              )}

              {isAmountStep && keypad && (
                <div className="jerry-keys" style={{ '--key-height': px(geometry.keyHeight) }}>
                  {KEYS.map((key) => (
                    <button key={key} type="button" className={`jerry-key${key === '000' ? ' is-small' : ''}`} onClick={() => press(key)}
                      aria-label={key === 'delete' ? t('welcome.deleteDigit') : key}>
                      {key === 'delete' ? (
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                          <path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1ZM17 9l-5 6M12 9l5 6" />
                        </svg>
                      ) : key}
                    </button>
                  ))}
                </div>
              )}

              {isAmountStep && !keypad && (
                <label className="jerry-amount">
                  <input ref={inputRef} type="text" inputMode="numeric" autoComplete="off" placeholder="0" value={formatInputNumber(typed)}
                    aria-label={t(step === 'income' ? 'welcome.incomeLabel' : 'welcome.housingLabel')}
                    style={{ '--fit': px(fitText(`${formatInputNumber(typed)}0`, 56, panelWidth - 94)) }}
                    onChange={(event) => write(event.target.value)} />
                  <span aria-hidden="true">₫</span>
                </label>
              )}

              {step === 'saving' && (
                <>
                  <div className="jerry-saving">
                    <output aria-live="polite" style={{ '--fit': px(fitText(savingText, keypad ? 32 : 46, panelWidth - 34)) }}>{savingText}</output>
                    <span>{!plan.jar ? t('welcome.savingNone') : panelWidth > 210 ? t('welcome.savingMonthlyPercent', { percent: plan.savingPercent }) : t('welcome.savingMonthly')}</span>
                    <span>{t(mood === 'sad' ? 'welcome.perDayTight' : 'welcome.perDay', { amount: money(plan.perDay) })}</span>
                  </div>
                  <div className="jerry-steppers">
                    <button type="button" className="jerry-key" aria-label={t('welcome.jarLess')} onClick={() => changeJar(plan.jar - 1)}>−</button>
                    <button type="button" className="jerry-key" aria-label={t('welcome.jarMore')} onClick={() => changeJar(plan.jar + 1)}>+</button>
                  </div>
                </>
              )}

              {step === 'pockets' && (
                <>
                  <div className="jerry-pockets__head">
                    {heading(t('welcome.pocketsTitle'), 'jerry-title--pockets')}
                    {view.error
                      ? <p role="alert" className="jerry-pockets__error">{view.error}</p>
                      : <p aria-live="polite">{freeCoins > 0 ? t('welcome.pocketsLeft', { amount: money(freeCoins * plan.coin) }) : t('welcome.pocketsHint', { amount: money(plan.coin) })}</p>}
                  </div>
                  <div className="jerry-pockets" style={{ '--band': px(geometry.pocketHeight), '--peek': px(geometry.pocketPeek), '--pockets-top': px(geometry.bandTop) }}>
                    {hasBill && (
                      <div className="jerry-pocket">
                        <span className="jerry-pocket__bill" aria-hidden="true" />
                        <div className="jerry-pocket__front"><span>{label(HOUSING_CATEGORY)}</span><strong>{housingText}</strong></div>
                      </div>
                    )}
                    {POCKETS.map((pocket, index) => (
                      <div key={pocket.category} className={`jerry-pocket is-adjustable${picked === index ? ' is-picked' : ''}`}
                        onPointerDown={(event) => { grab(event, { index, from: pockets[index] }); setPicked(index); }}
                        onPointerMove={(event) => { const drag = dragRef.current; if (drag?.index === index) changePocket(index, drag.from + (event.clientX - drag.startX) / pocketGap); }}
                        onPointerUp={release} onPointerCancel={release}>
                        {Array.from({ length: pockets[index] }, (_, at) => (
                          <span key={at} className={`jerry-coin jerry-coin--pocket${drops.has(`${index}:${at}`) ? ' is-dropping' : ''}`} aria-hidden="true" style={{ '--x': px(12 + at * pocketGap) }} />
                        ))}
                        <div className="jerry-pocket__front"><span>{label(pocket.category)}</span><strong>{money(amounts[index])}</strong></div>
                        <input type="range" className="jerry-range" min="0" max={pockets[index] + freeCoins} step="1" value={pockets[index]}
                          aria-label={label(pocket.category)} aria-valuetext={money(amounts[index])}
                          onFocus={() => setPicked(index)} onChange={(event) => changePocket(index, Number(event.target.value))} />
                      </div>
                    ))}
                  </div>
                  <div className="jerry-pockets__foot" style={{ '--foot-top': px(geometry.footTop) }}>
                    <span aria-hidden="true">{pickedName}</span>
                    <div>
                      <button type="button" className="jerry-key" aria-label={t('welcome.pocketLess', { name: pickedName })} onClick={() => changePocket(picked, pockets[picked] - 1)}>−</button>
                      <button type="button" className="jerry-key" aria-label={t('welcome.pocketMore', { name: pickedName })} onClick={() => changePocket(picked, pockets[picked] + 1)}>+</button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <button type="button" className="jerry-clasp" aria-label={claspLabel} disabled={blocked} onClick={next}>
              <ClaspArt coinRef={claspCoinRef} ringRef={claspRingRef} stroke={geometry.claspStroke} />
              <span className="jerry-clasp__label" aria-hidden="true">{claspText}</span>
            </button>
          </div>
        </div>

        {step === 'income' && (
          <div className="jerry-text">
            {heading(t('welcome.incomeTitle'))}
            {keypad && (
              <output className={`jerry-income${income ? '' : ' is-empty'}`} aria-live="polite"
                style={{ '--fit': px(fitText(incomeText, geometry.short ? 44 : 54, geometry.width - 40)) }}>{incomeText}</output>
            )}
            <p>{t('welcome.incomeHint')}</p>
          </div>
        )}
        {talk && (
          <div className="jerry-text jerry-text--talk">
            {heading(t(step === 'done' ? 'welcome.doneTitle' : 'welcome.helloTitle', { count: limitCount }))}
            <p>{step === 'done' ? t('welcome.doneLead', { amount: money(plan.perDay) }) : t('welcome.helloLead')}</p>
          </div>
        )}
        {step === 'saving' && <div className="jerry-text jerry-text--top">{heading(t('welcome.savingTitle'))}</div>}
        <p className="jerry-saving-note" role="status">{view.saving ? t('welcome.saving') : ''}</p>

        {step !== 'closed' && (
          <div className="jerry-bar">
            {BACK[step] ? <button type="button" onClick={stepBack}>{t('welcome.back')}</button> : <span />}
            {questionIndex >= 0 && <p className="u-sr-only">{t('welcome.stepOf', { step: questionIndex + 1, total: QUESTIONS.length })}</p>}
            {step !== 'done' && <button type="button" onClick={() => { if (!busyRef.current) leave(); }}>{t('welcome.later')}</button>}
          </div>
        )}
      </div>
      {flying && <FlyingLogo partRef={logoRef} style={{ '--fly-left': px(geometry.boxLeft), '--fly-top': px(geometry.closedBoxTop) }} />}
    </div>,
    document.body,
  );
}
