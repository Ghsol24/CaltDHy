import React from 'react';

// Các mảnh vẽ của Jerry và chiếc ví, cùng nét và cùng khung 512×512 với logo
// (public/brand/caltdhy-logo-full.svg), tách lớp để giấy, hũ và xu nằm xen giữa được.

const INK = '#10281C';
const CREAM = '#F5F1E3';
const GOLD = '#F0B43B';

const BACK = 'M104 226V214Q104 192 128 192H350Q373 192 373 215V244H104Z';
const FRONT = 'M104 214C104 229 114 238 130 238H365Q390.5 238 390.5 263V398Q390.5 436 352.5 436H142Q104 436 104 398Z';
const FACE = 'M151.5 242Q154.5 198 165.5 171.5A48 48 0 1 1 213.3 127.8Q250.5 113.5 287.7 127.8A48 48 0 1 1 335.5 171.5Q346.5 198 349.5 242';
const NOSE = 'M239 204.5Q250.5 200.5 262 204.5Q263.4 207 259.2 212.8Q253.8 219 250.5 219Q247.2 219 241.8 212.8Q237.6 207 239 204.5Z';
const CLASP = 'M337 302H396Q408 302 408 314V362Q408 374 396 374H337A36 36 0 0 1 337 302Z';
const FINGERS = {
  open: 'M462 206L458 162M462 206L493 175M462 206L506 210',
  closed: 'M462 206L474 178M462 206L489 189M462 206L494 210',
};

function Layer({ className = '', layerRef, children }) {
  return (
    <svg ref={layerRef} className={`jerry-layer ${className}`} viewBox="0 0 512 512" fill="none" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const WalletBack = React.memo(function WalletBack() {
  return (
    <Layer>
      <path d="M104 270V214Q104 192 128 192H350Q373 192 373 215V270Z" fill="#0B3D2E" stroke={INK} strokeWidth="9" strokeLinejoin="round" />
    </Layer>
  );
});

// Mép cong bên trái của mặt trước ví, nơi nó gập ra từ lưng ví.
export const WalletLip = React.memo(function WalletLip() {
  return (
    <Layer>
      <path d="M104 216C104 230 115 238 132 238V247H104Z" fill="#54B48C" />
      <path d="M104 258V216C104 230 115 238 132 238" stroke={INK} strokeWidth="9" strokeLinecap="round" />
    </Layer>
  );
});

export const JerryHand = React.memo(function JerryHand({ fingers = 'open', partRef }) {
  return (
    <Layer className="jerry-hand">
      <g ref={partRef} className="jerry-hand__arm" strokeLinecap="round">
        <path d="M330 262L462 206" stroke={INK} strokeWidth="49" />
        <path d={FINGERS[fingers]} stroke={INK} strokeWidth="41" />
        <circle cx="462" cy="206" r="35.5" fill={INK} />
        <path d="M330 262L462 206" stroke={CREAM} strokeWidth="31" />
        <path d={FINGERS[fingers]} stroke={CREAM} strokeWidth="23" />
        <circle cx="462" cy="206" r="26.5" fill={CREAM} />
      </g>
    </Layer>
  );
});

const EYES = [211.5, 289.5];

/**
 * Đầu Jerry. Nét mặt đổi bằng class `is-sad|down|glad|joy` ở khung ngoài (welcome.css).
 * `headRef` là cả lớp hình: nghiêng và nhảy ở đó thì không phải vẽ lại (xem welcomeMotion.js).
 */
export const JerryHead = React.memo(function JerryHead({ headRef, eyesRef, gazeRef, noseRef }) {
  return (
    <Layer className="jerry-head" layerRef={headRef}>
      <g className="jerry-head__lift">
        <path d={`M151.5 264V242${FACE.slice(10)}V264Z`} fill={CREAM} stroke={INK} strokeWidth="9" strokeLinejoin="round" />
        <g ref={gazeRef} className="jerry-gaze">
          <g ref={eyesRef} className="jerry-eyes">
            {EYES.map((x) => (
              <g key={x} className="jerry-eye" style={{ '--eye-x': `${x}px` }}>
                <circle cx={x} cy="189" r="9.4" fill={INK} />
                <circle className="jerry-eye__glint" cx={x + 3.5} cy="185.3" r="3" fill="#fff" />
              </g>
            ))}
          </g>
          {EYES.map((x, index) => (
            <g key={x} className={`jerry-lid jerry-lid--${index ? 'right' : 'left'}`}>
              <path d="M-16 0V-22H16V0Z" fill={CREAM} />
              <path d="M-13 0H13" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
            </g>
          ))}
          <path className="jerry-brows" d="M195 169Q207 165 218 155M306 169Q294 165 283 155" stroke={INK} strokeWidth="6.5" strokeLinecap="round" />
          <path className="jerry-joy" d="M200 193Q211.5 178 223 193M278 193Q289.5 178 301 193" stroke={INK} strokeWidth="7.5" strokeLinecap="round" />
        </g>
        <g ref={noseRef} className="jerry-gaze"><path d={NOSE} fill={INK} /></g>
      </g>
    </Layer>
  );
});

/** Khuy cài: đồng xu vàng là nút đi tiếp của mọi bước. */
export function ClaspArt({ coinRef, ringRef, stroke }) {
  return (
    <svg className="jerry-clasp__art" viewBox="301 302 107 72" fill="none" aria-hidden="true" focusable="false">
      <path d={CLASP} fill="#398F6C" stroke={INK} strokeWidth={stroke} strokeLinejoin="round" />
      <g ref={coinRef} className="jerry-clasp__coin">
        <circle className="jerry-clasp__face" cx="338" cy="338" r="28" stroke={INK} strokeWidth="3" />
        <circle className="jerry-clasp__rim" cx="338" cy="338" r="24" strokeWidth="2" />
      </g>
      <circle ref={ringRef} className="jerry-clasp__ring" cx="338" cy="338" r="30" stroke="#FCE394" strokeWidth="6" />
    </svg>
  );
}

/** Logo nguyên vẹn (không có ô nền), dùng lúc màn hình thu về hoặc nở ra từ ô logo. */
export function FlyingLogo({ partRef, style }) {
  return (
    <div ref={partRef} className="jerry-fly" style={style} aria-hidden="true">
      <svg viewBox="0 0 512 512" fill="none" stroke={INK} strokeWidth="9" strokeLinejoin="round" focusable="false">
        <path d={BACK} fill="#0B3D2E" />
        <g data-part="head">
          <path d={`${FACE}Z`} fill={CREAM} />
          {EYES.map((x) => <circle key={x} cx={x} cy="189" r="9.4" fill={INK} stroke="none" />)}
          <path d={NOSE} fill={INK} stroke="none" />
        </g>
        <path d={FRONT} fill="#54B48C" />
        <path d={CLASP} fill="#398F6C" />
        <circle cx="338" cy="338" r="24" fill={GOLD} strokeWidth="3" />
      </svg>
    </div>
  );
}
