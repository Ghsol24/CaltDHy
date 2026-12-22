/**
 * Khoản THÊM MỚI đang nhập dở, giữ để hết phiên giữa chừng không mất (P1-6). Đây là dữ liệu tài chính
 * nên chỉ nằm trong bộ nhớ của trang: không localStorage, không sessionStorage, tải lại trang là mất.
 * Luôn gắn với đúng một tài khoản.
 */
let draft = null;

const typedSomething = (fields) => Boolean(String(fields.amount || '').replace(/\D/g, '') || String(fields.desc || '').trim());

/** Chép lại form đang mở. Chưa biết chủ (phiên vừa mất) thì giữ nguyên bản cũ; form trống thì bỏ. */
export function keepTransactionDraft(userId, fields) {
  if (!userId) return;
  draft = typedSomething(fields) ? { userId, fields: { ...fields } } : null;
}

export function dropTransactionDraft() {
  draft = null;
}

/** Lấy ra đúng một lần. Bản nháp của tài khoản khác bị xoá luôn, không trả về. */
export function takeTransactionDraft(userId) {
  if (!userId || !draft) return null;
  const { userId: owner, fields } = draft;
  draft = null;
  return owner === userId ? fields : null;
}
