const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden']);

/** Phần tử gõ chữ được: ô chữ, textarea, contenteditable. */
export function isTextField(element) {
  if (!element || typeof element.closest !== 'function') return false;
  if (element.isContentEditable || element.tagName === 'TEXTAREA') return true;
  return element.tagName === 'INPUT' && !NON_TEXT_INPUTS.has(String(element.type || 'text').toLowerCase());
}

/**
 * Đặt focus vào phần tử này bằng code thì máy cảm ứng bật bàn phím của nó. Android bật thật, che nửa form
 * ngay lúc form đang trượt lên; iPhone thì chặn. Ô khai inputmode="none" (bàn phím số riêng) không tính.
 */
export function raisesSystemKeyboard(element) {
  return isTextField(element) && element.inputMode !== 'none'
    && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
}
