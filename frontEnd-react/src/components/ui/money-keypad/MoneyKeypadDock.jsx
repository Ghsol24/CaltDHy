import React, { useEffect, useRef } from 'react';
import { Icon } from '../AppIcons';
import { formatInputNumber } from '../../../utils/formatters';
import './money-keypad.css';

const REPEAT_DELAY_MS = 450;
const REPEAT_EVERY_MS = 60;

// Giữ focus (và con trỏ) trong ô số tiền: bấm phím không được lấy focus của input.
const keepFocus = (event) => event.preventDefault();

function BackspaceIcon() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z" />
      <path d="m12 9 6 6" />
      <path d="m18 9-6 6" />
    </svg>
  );
}

const cx = (...names) => names.filter(Boolean).join(' ');

/**
 * Bàn phím số kiểu app ngân hàng: dải gợi ý / kết quả phép tính, rồi lưới 4 cột
 *   1 2 3 ⌫ · 4 5 6 − · 7 8 9 + · 000 0 ⌄ [hành động]
 * Phím hành động là "Lưu"/"Xong", và thành "=" khi đang có phép tính.
 * `still`: mở cùng lúc với tấm form nên không tự trượt lên nữa.
 */
export function MoneyKeypadDock({
  copy, result, suggestions, suggestionsLabel, selectedValue, action, announcement,
  onKey, onAction, onSuggestion, still = false,
}) {
  const repeat = useRef({ timer: null, interval: null, fired: false });

  const stopRepeat = () => {
    clearTimeout(repeat.current.timer);
    clearInterval(repeat.current.interval);
    repeat.current.timer = null;
    repeat.current.interval = null;
  };
  useEffect(() => stopRepeat, []);

  // Giữ ⌫: sau 450ms xoá liên tục mỗi 60ms; nhả tay thì dừng (lần click khi nhả không xoá thêm).
  const startRepeat = (event) => {
    keepFocus(event);
    stopRepeat();
    repeat.current.fired = false;
    repeat.current.timer = setTimeout(() => {
      repeat.current.fired = true;
      onKey('back');
      repeat.current.interval = setInterval(() => onKey('back'), REPEAT_EVERY_MS);
    }, REPEAT_DELAY_MS);
  };
  const clickBack = () => {
    if (repeat.current.fired) {
      repeat.current.fired = false;
      return;
    }
    onKey('back');
  };

  const keyProps = (key) => ({
    type: 'button',
    tabIndex: -1,
    onPointerDown: keepFocus,
    onMouseDown: keepFocus,
    onClick: () => onKey(key),
  });

  const digit = (key) => (
    <button key={key} {...keyProps(key)} className="money-keypad__key" data-key={key}
      aria-label={key === '000' ? copy.thousand : undefined}>
      {key}
    </button>
  );

  return (
    <div className={cx('money-keypad', still && 'money-keypad--still')} role="group" aria-label={copy.keypad} onContextMenu={keepFocus}>
      <div className="money-keypad__strip">
        {result ? (
          <p className={cx('money-keypad__result', result.error && 'is-error')}>{result.text}</p>
        ) : suggestions.length > 0 ? (
          <div className="money-keypad__chips" role="group" aria-label={suggestionsLabel}>
            {suggestions.map((item) => (
              <button
                key={`${item.value}-${item.label || ''}`}
                type="button"
                tabIndex={-1}
                className="money-keypad__chip"
                aria-pressed={selectedValue === item.value}
                onPointerDown={keepFocus}
                onMouseDown={keepFocus}
                onClick={() => onSuggestion(item.value)}
              >
                {item.label || formatInputNumber(item.value)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="money-keypad__grid">
        {['1', '2', '3'].map(digit)}
        <button
          type="button"
          tabIndex={-1}
          className="money-keypad__key money-keypad__key--fn"
          data-key="back"
          aria-label={copy.backspace}
          onPointerDown={startRepeat}
          onPointerUp={stopRepeat}
          onPointerLeave={stopRepeat}
          onPointerCancel={stopRepeat}
          onMouseDown={keepFocus}
          onClick={clickBack}
        >
          <BackspaceIcon />
        </button>
        {['4', '5', '6'].map(digit)}
        <button {...keyProps('-')} className="money-keypad__key money-keypad__key--fn" data-key="-" aria-label={copy.minus}>−</button>
        {['7', '8', '9'].map(digit)}
        <button {...keyProps('+')} className="money-keypad__key money-keypad__key--fn" data-key="+" aria-label={copy.plus}>+</button>
        {digit('000')}
        {digit('0')}
        <button {...keyProps('hide')} className="money-keypad__key money-keypad__key--fn" data-key="hide" aria-label={copy.hide}>
          <Icon name="chevronDown" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          className={cx('money-keypad__key', 'money-keypad__key--action', `is-${action.kind}`, action.tone === 'income' && 'is-income')}
          data-key="action"
          aria-label={action.aria}
          aria-disabled={action.disabled || undefined}
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={() => { if (!action.disabled) onAction(); }}
        >
          {action.label}
        </button>
      </div>
      <span className="u-sr-only" aria-live="polite">{announcement}</span>
    </div>
  );
}
