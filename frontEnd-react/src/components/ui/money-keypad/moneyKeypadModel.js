import { formatNumber } from '../../../utils/formatters.js';

/**
 * Bàn phím số riêng: biểu thức là chuỗi ASCII gồm chữ số và `+` / `-` (vd `35000+20000`).
 * Mọi hàm ở đây thuần, không phụ thuộc React, để test bằng node:test.
 */

/** Mỗi toán hạng (và kết quả) tối đa 15 chữ số: dưới Number.MAX_SAFE_INTEGER (16 chữ số). */
export const MAX_MONEY_DIGITS = 15;
/** Giới hạn độ dài cả biểu thức, để ô số tiền không phình vô hạn. */
export const MAX_EXPRESSION_LENGTH = 64;

const MAX_RESULT = 10n ** BigInt(MAX_MONEY_DIGITS) - 1n;
const OPERATORS = new Set(['+', '-']);
const DIGIT = /^[0-9]$/;

const isOperator = (char) => OPERATORS.has(char);

/** Toán hạng đang gõ: phần chữ số sau toán tử cuối cùng. */
function currentOperand(expr) {
  const match = /[0-9]*$/.exec(expr);
  return match ? match[0] : '';
}

/** Có ít nhất một phép tính chưa chốt (kể cả `35000+` đang chờ toán hạng sau). */
export function hasOperator(expr) {
  return /[+-]/.test(String(expr || ''));
}

/** Giá trị form ("35.000", "35,000", 35000) → biểu thức chỉ có chữ số, bỏ số 0 đầu, cắt ở 15 chữ số. */
export function expressionFromValue(value) {
  const digits = String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return digits.slice(0, MAX_MONEY_DIGITS);
}

/**
 * Áp một phím lên biểu thức.
 * Phím: '0'–'9', '000', '+', '-', 'back', 'clear', '='.
 */
export function applyKey(expr, key) {
  const current = String(expr || '');
  if (key === 'clear') return '';
  if (key === 'back') return current.slice(0, -1);
  if (key === '=') {
    if (!hasOperator(current)) return current;
    const { value, error } = evaluate(current);
    if (error || value === null) return current;
    return String(value);
  }
  if (isOperator(key)) {
    if (!current) return current;
    const last = current.at(-1);
    if (isOperator(last)) return current.slice(0, -1) + key;
    if (current.length >= MAX_EXPRESSION_LENGTH) return current;
    return current + key;
  }
  if (key === '000' || DIGIT.test(key)) {
    const operand = currentOperand(current);
    // Không có số 0 đứng đầu: "0" hay "000" khi toán hạng còn trống thì bỏ qua.
    if (!operand && key.startsWith('0')) return current;
    const room = Math.min(MAX_MONEY_DIGITS - operand.length, MAX_EXPRESSION_LENGTH - current.length);
    if (room <= 0) return current;
    return current + key.slice(0, room);
  }
  return current;
}

/**
 * Tính biểu thức. Toán tử treo ở cuối (`35000+`) được bỏ qua, nên kết quả luôn có khi đang gõ.
 * Trả về { value: number|null, error: null|'nonPositive'|'tooLarge' }; biểu thức trống → value null, không lỗi.
 */
export function evaluate(expr) {
  const trimmed = String(expr || '').replace(/[+-]+$/, '');
  if (!trimmed) return { value: null, error: null };
  const tokens = trimmed.split(/([+-])/);
  let total = 0n;
  let sign = 1n;
  for (const token of tokens) {
    if (token === '+') sign = 1n;
    else if (token === '-') sign = -1n;
    else if (token) total += sign * BigInt(token);
  }
  if (total <= 0n) return { value: null, error: 'nonPositive' };
  if (total > MAX_RESULT) return { value: null, error: 'tooLarge' };
  return { value: Number(total), error: null };
}

/** Hiển thị biểu thức theo ngôn ngữ: vi `35.000 + 20.000`, en `35,000 + 20,000`; dấu trừ là U+2212. */
export function formatExpression(expr, options = {}) {
  const text = String(expr || '');
  if (!text) return '';
  return text.split(/([+-])/).filter((part) => part !== '').map((part) => {
    if (part === '+') return ' + ';
    if (part === '-') return ' − ';
    return formatNumber(Number(part), options);
  }).join('').replace(/\s+$/, ' ');
}
