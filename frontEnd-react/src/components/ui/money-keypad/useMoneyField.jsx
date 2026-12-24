import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/useTranslation';
import { formatInputNumber } from '../../../utils/formatters';
import { MoneyKeypadDock } from './MoneyKeypadDock';
import { getMoneyKeypadCopy } from './moneyKeypadCopy';
import { applyKey, evaluate, expressionFromValue, formatExpression, hasOperator } from './moneyKeypadModel';
import { useMoneyKeypadEnabled } from './moneyKeypadPref';
import { releaseMoneyField, setActiveMoneyField, useActiveMoneyField } from './moneyKeypadStore';

const EMPTY = [];

/**
 * Chrome Android khôi phục focus vào ô khi quay lại ứng dụng và bật bàn phím đầy đủ, bỏ qua
 * inputmode="none" (chồng lên bàn phím số riêng). Nên khi trang sắp ẩn, bỏ focus khỏi ô tiền dùng
 * bàn phím riêng; bàn phím số vẫn mở vì ô đang soạn nằm trong moneyKeypadStore, không phải focus DOM.
 */
let leaveGuardInstalled = false;
function installLeaveGuard() {
  if (leaveGuardInstalled || typeof document === 'undefined') return;
  leaveGuardInstalled = true;
  const release = () => {
    const el = document.activeElement;
    if (el?.matches?.('[data-money-field][inputmode="none"]')) el.blur();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') release();
  });
  window.addEventListener('blur', (event) => {
    if (event.target === window) release();
  });
  window.addEventListener('pagehide', release);
}
const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');

/** Slot gần nhất phía trên ô: con trực tiếp `.money-keypad-slot` của một tổ tiên (MoneyKeypadSlot). */
function findSlot(input) {
  let node = input?.parentElement;
  while (node) {
    const slot = node.querySelector(':scope > .money-keypad-slot');
    if (slot) return slot;
    node = node.parentElement;
  }
  return null;
}

/**
 * Một ô nhập tiền dùng bàn phím số riêng trên điện thoại (và bàn phím của máy ở nơi khác).
 *
 *   const field = useMoneyField({ inputRef, value: amount, onValueChange: (formatted, number) => …,
 *                                 action: 'submit' | 'done', actionLabel, suggestions, autoOpen });
 *   <input ref={inputRef} {...field.inputProps} … />
 *   {field.keypad}
 *
 * - `value` là chuỗi đã định dạng của form ("35.000"). `onValueChange` luôn nhận KẾT QUẢ đã tính
 *   (đang gõ "35.000 + 20.000" thì nhận "55.000"; kết quả không hợp lệ thì nhận ''), nên giá trị của
 *   form không bao giờ chứa phép tính. Biểu thức chỉ nằm trong hook và chỉ hiện trong ô.
 * - Bàn phím bật khi: điện thoại cảm ứng, chưa tắt trong Cài đặt, và có MoneyKeypadSlot phía trên ô.
 *   Khi đó ô dùng inputMode="none" (máy không bật bàn phím của nó) và chạm vào ô thì mở bàn phím số.
 * - `action: 'submit'` → phím hành động gửi form của ô (requestSubmit); 'done' → thu bàn phím lại.
 * - `suggestions`: [{ value: number, label? }] hiện thành chip trên dải gợi ý.
 * - `autoOpen`: bàn phím số mở cùng lúc với form (xem hiệu ứng "Mở sẵn" bên dưới).
 */
export function useMoneyField({
  inputRef,
  value,
  onValueChange,
  action = 'done',
  actionLabel,
  actionTone,
  suggestions = EMPTY,
  suggestionsLabel,
  autoOpen = false,
}) {
  const id = useId();
  installLeaveGuard();
  const { lang } = useTranslation();
  const copy = getMoneyKeypadCopy(lang);
  const keypadOn = useMoneyKeypadEnabled();
  const activeId = useActiveMoneyField();
  const [slot, setSlot] = useState(null);

  // Tìm slot sau mỗi lần render (ô có thể xuất hiện muộn, hoặc nằm trong hộp thoại không có slot).
  // Cố ý không có danh sách phụ thuộc: setSlot bỏ qua khi slot không đổi nên không lặp vô hạn.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const next = keypadOn ? findSlot(inputRef?.current) : null;
    setSlot((prev) => (prev === next ? prev : next));
  });

  const enabled = keypadOn && Boolean(slot);
  const isActive = enabled && activeId === id;
  const text = value === null || value === undefined ? '' : String(value);

  // Phép tính đang gõ dở: { expr, emitted }. Bàn phím thu lại, hoặc giá trị bị đổi từ ngoài (lưu xong,
  // chọn chip, form đặt lại) thì bỏ biểu thức — giá trị form đã là kết quả rồi.
  const [pending, setPending] = useState(null);
  if (pending && (!isActive || digitsOf(text) !== digitsOf(pending.emitted))) setPending(null);

  const exprRef = useRef('');
  exprRef.current = pending ? pending.expr : expressionFromValue(text);
  const changeRef = useRef(onValueChange);
  changeRef.current = onValueChange;
  const actionRef = useRef(action);
  actionRef.current = action;

  const emit = useCallback((next) => {
    exprRef.current = next;
    if (hasOperator(next)) {
      const { value: result } = evaluate(next);
      const formatted = result ? formatInputNumber(result) : '';
      setPending({ expr: next, emitted: formatted });
      changeRef.current?.(formatted, result || 0);
      return;
    }
    setPending(null);
    changeRef.current?.(next ? formatInputNumber(next) : '', Number(next || 0));
  }, []);

  const open = useCallback(() => {
    if (enabled) setActiveMoneyField(id);
  }, [enabled, id]);
  const close = useCallback(() => releaseMoneyField(id), [id]);

  useEffect(() => () => releaseMoneyField(id), [id]);
  useEffect(() => {
    if (!enabled) releaseMoneyField(id);
  }, [enabled, id]);

  // Mở sẵn (Thêm giao dịch, Nạp/Rút hũ, Chuyển tiền): focus ô rồi mở bàn phím số trước khi trình duyệt vẽ,
  // nên bàn phím có mặt từ khung hình đầu. Mở trễ thì nó chen vào lúc tấm form đang trượt, form giật một nhịp.
  const openedWithForm = useRef(false);
  useLayoutEffect(() => {
    if (!autoOpen || !enabled) return;
    const input = inputRef?.current;
    if (!input) return;
    openedWithForm.current = true;
    input.focus({ preventScroll: true });
    setActiveMoneyField(id);
  }, [autoOpen, enabled, id, inputRef]);

  // Bàn phím vừa mở làm thân form ngắn lại: giữ ô số tiền trong tầm nhìn. Thu lại rồi mở lần nữa thì bàn
  // phím trượt lên như thường, chỉ lần mở cùng form là đứng yên theo tấm form.
  useEffect(() => {
    if (!isActive) return undefined;
    const frame = requestAnimationFrame(() => inputRef?.current?.scrollIntoView?.({ block: 'nearest' }));
    return () => {
      cancelAnimationFrame(frame);
      openedWithForm.current = false;
    };
  }, [isActive, inputRef]);

  const display = pending ? formatExpression(pending.expr) : text;

  // Con trỏ luôn ở cuối, như bàn phím ngân hàng: phím số chỉ thêm/xoá ở cuối.
  useLayoutEffect(() => {
    const input = inputRef?.current;
    if (!isActive || !input || document.activeElement !== input) return;
    const end = input.value.length;
    try { input.setSelectionRange(end, end); } catch { /* ô không hỗ trợ chọn */ }
  }, [isActive, display, inputRef]);

  const press = useCallback((key) => {
    if (key === 'hide') {
      releaseMoneyField(id);
      return;
    }
    const base = exprRef.current;
    const next = applyKey(base, key);
    if (next !== base) emit(next);
  }, [emit, id]);

  const runAction = useCallback(() => {
    const expr = exprRef.current;
    if (hasOperator(expr)) {
      const settled = applyKey(expr, '=');
      if (settled !== expr) emit(settled);
      return;
    }
    if (actionRef.current === 'submit') {
      const form = inputRef?.current?.form;
      if (form?.requestSubmit) form.requestSubmit();
      return;
    }
    releaseMoneyField(id);
  }, [emit, id, inputRef]);

  const pickSuggestion = useCallback((amount) => emit(String(amount)), [emit]);

  // Gõ bằng bàn phím vật lý / dán / .fill() của test: chỉ giữ chữ số, bỏ phép tính.
  const handleChange = useCallback((event) => emit(expressionFromValue(event.target.value)), [emit]);

  const inputProps = {
    value: display,
    onChange: handleChange,
    // autoOpen khai "none" ngay lần vẽ đầu, khi slot còn chưa tìm thấy: hộp thoại đặt focus vào ô trước lúc đó,
    // còn "numeric" thì Android bật bàn phím của máy rồi phải cất đi.
    inputMode: enabled || (keypadOn && autoOpen) ? 'none' : 'numeric',
    'data-money-field': '',
    'data-expression': pending ? '' : undefined,
    ...(enabled ? { onFocus: open, onClick: open, 'data-keypad': isActive ? 'open' : 'closed' } : {}),
  };

  let keypad = null;
  if (isActive && slot) {
    const evaluated = pending ? evaluate(pending.expr) : null;
    const operatorPending = Boolean(pending && hasOperator(pending.expr));
    const result = !evaluated ? null
      : evaluated.error ? { text: copy[evaluated.error], error: true }
        : evaluated.value ? { text: `= ${formatInputNumber(evaluated.value)} ₫`, error: false } : null;
    const actionInfo = operatorPending
      ? { kind: 'equals', label: '=', aria: copy.equals, disabled: Boolean(evaluated?.error) }
      : action === 'submit'
        ? { kind: 'submit', label: actionLabel || copy.done, aria: actionLabel || copy.done, tone: actionTone }
        : { kind: 'done', label: actionLabel || copy.done, aria: actionLabel || copy.done };
    const selected = Number(digitsOf(text)) || null;
    keypad = createPortal(
      <MoneyKeypadDock
        copy={copy}
        result={result}
        suggestions={suggestions}
        suggestionsLabel={suggestionsLabel || copy.suggestions('')}
        selectedValue={selected}
        action={actionInfo}
        announcement={result ? result.text : display}
        still={openedWithForm.current}
        onKey={press}
        onAction={runAction}
        onSuggestion={pickSuggestion}
      />,
      slot,
    );
  }

  return { inputProps, keypad, isActive, enabled, open, close };
}
