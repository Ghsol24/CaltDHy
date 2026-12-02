import { useEffect, useRef } from 'react';
import { useLangStore } from '../stores/useLangStore';

const sourceText = new WeakMap();
const appliedText = new WeakMap();
const sourceAttributes = new WeakMap();
const appliedAttributes = new WeakMap();
const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'data-hover-label', 'data-tooltip'];

// Chế độ báo chuỗi cứng (chỉ khi chạy dev, bật bằng `?i18nReport=1`, xem docs/i18n-display-currency.md).
// Mọi chỗ dùng đều nằm sau `import.meta.env.DEV`, nên bản build production bỏ hẳn phần này.
let report = null;
if (import.meta.env.DEV) report = createI18nReport();

function preserveWhitespace(original, translated) {
  const leading = original.match(/^\s*/)?.[0] || '';
  const trailing = original.match(/\s*$/)?.[0] || '';
  return `${leading}${translated}${trailing}`;
}

function localizeTextNode(node, locale, translateLegacyText) {
  const current = node.nodeValue || '';
  if (!current.trim()) return;
  if (appliedText.get(node) !== current) sourceText.set(node, current);
  const source = sourceText.get(node) || current;
  const result = translateLegacyText(locale, source.trim());
  if (import.meta.env.DEV && report) report.record(node.parentElement, 'text', source.trim(), result, locale);
  const translated = preserveWhitespace(source, result);
  appliedText.set(node, translated);
  if (current !== translated) node.nodeValue = translated;
}

function localizeElement(element, locale, translateLegacyText) {
  const sources = sourceAttributes.get(element) || {};
  const applied = appliedAttributes.get(element) || {};
  for (const attribute of ATTRIBUTES) {
    if (!element.hasAttribute(attribute)) continue;
    const current = element.getAttribute(attribute) || '';
    if (applied[attribute] !== current) sources[attribute] = current;
    const translated = translateLegacyText(locale, sources[attribute]);
    if (import.meta.env.DEV && report) report.record(element, attribute, sources[attribute], translated, locale);
    applied[attribute] = translated;
    if (current !== translated) element.setAttribute(attribute, translated);
  }
  sourceAttributes.set(element, sources);
  appliedAttributes.set(element, applied);
}

function localizeTree(root, locale, translateLegacyText) {
  if (root.nodeType === Node.TEXT_NODE) {
    localizeTextNode(root, locale, translateLegacyText);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) localizeElement(root, locale, translateLegacyText);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) localizeTextNode(node, locale, translateLegacyText);
    else localizeElement(node, locale, translateLegacyText);
    node = walker.nextNode();
  }
}

/**
 * Dev only. Ghi mọi chuỗi observer phải dịch, gom theo màn (pathname, cộng hộp thoại
 * đang mở), để đợt 19 đo mỗi màn còn bao nhiêu chuỗi tiếng Việt cứng. `?i18nReport=1`
 * bật cho cả phiên của tab (giữ qua điều hướng trong app và tải lại), `?i18nReport=0` tắt.
 */
function createI18nReport() {
  const KEY = 'caltdhy_i18n_report';
  const flag = new URLSearchParams(window.location.search).get('i18nReport');
  try {
    if (flag === '1') sessionStorage.setItem(KEY, '1');
    if (flag === '0') sessionStorage.removeItem(KEY);
    if (sessionStorage.getItem(KEY) !== '1') return null;
  } catch {
    if (flag !== '1') return null;
  }

  const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
  const entries = new Map();

  const describe = (element) => {
    if (element.id) return `#${CSS.escape(element.id)}`;
    const tag = element.tagName.toLowerCase();
    const testId = element.getAttribute('data-testid');
    if (testId) return `${tag}[data-testid="${testId}"]`;
    return tag + [...element.classList].slice(0, 2).map((name) => `.${CSS.escape(name)}`).join('');
  };
  // Phần tử chứa chuỗi cùng tối đa hai tổ tiên, dừng ở phần tử có id hoặc data-testid.
  const selectorOf = (element) => {
    const parts = [];
    for (let node = element; node && node !== document.body && parts.length < 3; node = node.parentElement) {
      parts.unshift(describe(node));
      if (node.id || node.hasAttribute('data-testid')) break;
    }
    return parts.join(' > ') || 'body';
  };
  // Màn = pathname; hộp thoại đang mở là một màn riêng trên pathname đó. Khung chung của
  // /spending (sidebar, thanh điều hướng, toast: ngoài #main-content) dựng một lần cho mọi
  // màn nên gom riêng, không tính vào màn mở đầu tiên.
  const screenOf = (element) => {
    const path = window.location.pathname;
    const dialog = element.closest('[role="dialog"], [role="alertdialog"], dialog');
    if (dialog) {
      const labelledBy = dialog.getAttribute('aria-labelledby')?.trim().split(/\s+/)[0];
      return `${path} › ${labelledBy ? `#${labelledBy}` : describe(dialog)}`;
    }
    const main = document.getElementById('main-content');
    if (path.startsWith('/spending') && main && !main.contains(element)) return '/spending (khung)';
    return path;
  };
  // Số và số tiền đổi theo dữ liệu: "Còn 3 ngày" và "Còn 12 ngày" là một chuỗi.
  const patternOf = (text) => text.replace(/\d+(?:[.,]\d+)*/g, '#');

  const record = (element, where, source, translated, locale) => {
    // Nút đã bị gỡ khỏi trang trước khi observer kịp xử lý thì không thuộc màn nào.
    if (locale === 'vi' || !element?.isConnected || !source) return;
    const kind = translated !== source ? 'translated' : VIETNAMESE.test(source) ? 'missing' : null;
    if (!kind) return;
    const screen = screenOf(element);
    const selector = selectorOf(element);
    const pattern = patternOf(source);
    const key = [locale, screen, kind, where, pattern, selector].join('\u0001');
    if (!entries.has(key)) entries.set(key, { screen, locale, kind, where, text: source, translated, selector, pattern });
  };

  const matches = (entry, filter) => !filter || entry.screen.includes(filter) || entry.locale === filter;
  const rowsOf = (kind, filter) => [...entries.values()]
    .filter((entry) => entry.kind === kind && matches(entry, filter))
    .sort((a, b) => a.screen.localeCompare(b.screen) || a.locale.localeCompare(b.locale) || a.selector.localeCompare(b.selector))
    .map(({ screen, locale, where, text, translated, selector }) => ({ screen, locale, where, text, translated, selector }));
  // strings: số chuỗi khác nhau observer phải dịch trên màn (đây là số đo của đợt 19).
  // places: cùng chuỗi ở phần tử khác nhau tính riêng. missing: tiếng Việt observer để
  // nguyên — thường là dữ liệu người dùng (tên ví, ghi chú), đôi khi là chỗ catalog thiếu.
  const summarize = (filter) => {
    const groups = new Map();
    for (const entry of entries.values()) {
      if (!matches(entry, filter)) continue;
      const id = `${entry.screen}\u0001${entry.locale}`;
      if (!groups.has(id)) groups.set(id, { screen: entry.screen, locale: entry.locale, strings: new Set(), places: 0, missing: new Set() });
      const group = groups.get(id);
      const text = `${entry.where}\u0001${entry.pattern}`;
      if (entry.kind === 'missing') group.missing.add(text);
      else { group.strings.add(text); group.places += 1; }
    }
    return [...groups.values()]
      .sort((a, b) => a.screen.localeCompare(b.screen) || a.locale.localeCompare(b.locale))
      .map((group) => ({ ...group, strings: group.strings.size, missing: group.missing.size }));
  };
  const show = (rows) => { console.table(rows); return rows; };

  window.__i18nReport = {
    summary: (filter) => show(summarize(filter)),
    list: (filter) => show(rowsOf('translated', filter)),
    missing: (filter) => show(rowsOf('missing', filter)),
    reset: () => entries.clear(),
    toJSON: () => ({ summary: summarize(), translated: rowsOf('translated'), missing: rowsOf('missing') }),
  };
  console.info('[i18nReport] Đang ghi chuỗi tiếng Việt cứng mà LocalizationObserver phải dịch (chỉ ở en và zh-CN). '
    + 'Xem: __i18nReport.summary(), __i18nReport.list("/spending/plan"), __i18nReport.missing(), '
    + 'copy(JSON.stringify(__i18nReport)). Tắt: ?i18nReport=0');
  return { record };
}

export function LocalizationObserver() {
  const locale = useLangStore((state) => state.lang);
  const previousLocaleRef = useRef(locale);

  useEffect(() => {
    const previousLocale = previousLocaleRef.current;
    previousLocaleRef.current = locale;
    // Vietnamese is the legacy DOM's source language. Initial vi needs no
    // catalog download, DOM walk or long-lived observer.
    if (locale === 'vi' && previousLocale === 'vi') return undefined;

    let cancelled = false;
    let observer;
    import('./legacyTranslations').then(({ translateLegacyText }) => {
      if (cancelled) return;
      localizeTree(document.body, locale, translateLegacyText);
      // When returning to vi, restore existing translated nodes once. New
      // React nodes already contain the original Vietnamese source text.
      if (locale === 'vi') return;
      observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === 'characterData') localizeTextNode(mutation.target, locale, translateLegacyText);
          else if (mutation.type === 'attributes') localizeElement(mutation.target, locale, translateLegacyText);
          else for (const node of mutation.addedNodes) localizeTree(node, locale, translateLegacyText);
        }
      });
      observer.observe(document.body, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES,
      });
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [locale]);

  return null;
}
