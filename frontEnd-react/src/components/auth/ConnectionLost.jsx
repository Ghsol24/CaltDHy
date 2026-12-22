import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useAuthStore } from '../../stores/useAuthStore';
import { useTranslation } from '../../i18n/useTranslation';
import { JerryFace } from '../ui/jerry/JerryMark';
import { getConnectionCopy } from './connectionLostCopy';
import './connection-lost.css';

const FIRST_WAIT_MS = 3000;
const LONGEST_WAIT_MS = 60000;
const SLOW_MS = 8000;
// Mất mạng thì yêu cầu hỏng ngay lập tức; giữ nút ở "Đang thử lại…" đủ lâu để mắt kịp thấy.
const MIN_BUSY_MS = 600;

const subscribeOnline = (listener) => {
  window.addEventListener('online', listener); window.addEventListener('offline', listener);
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener); };
};

/**
 * Chưa hỏi được máy chủ là phiên còn hạn không. Địa chỉ và dữ liệu trên máy giữ nguyên: nối được là vào thẳng
 * trang đang xem. Tự thử lại thưa dần (3, 6, 12… tối đa 60 giây), và thử ngay khi có mạng hoặc quay lại tab.
 */
export function ConnectionLost() {
  const { lang } = useTranslation();
  const copy = getConnectionCopy(lang);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine !== false, () => true);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);

  const retry = useCallback(async () => {
    setBusy(true);
    // Nối được thì trạng thái đăng nhập đổi và màn này tự biến mất.
    await Promise.all([useAuthStore.getState().initialize(),
      new Promise((resolve) => { window.setTimeout(resolve, MIN_BUSY_MS); })]);
    setBusy(false);
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (busy) {
      const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
      return () => { window.clearTimeout(timer); setSlow(false); };
    }
    // Tab ẩn thì thôi, không gọi máy chủ đều đặn; lúc quay lại tab sẽ thử ngay.
    const retryIfSeen = () => { if (!document.hidden) void retry(); };
    const retryOnline = () => { setAttempt(0); void retry(); };
    const timer = window.setTimeout(retryIfSeen, Math.min(FIRST_WAIT_MS * 2 ** attempt, LONGEST_WAIT_MS));
    window.addEventListener('online', retryOnline);
    document.addEventListener('visibilitychange', retryIfSeen);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', retryOnline);
      document.removeEventListener('visibilitychange', retryIfSeen);
    };
  }, [busy, attempt, retry]);

  return (
    <main className="conn-lost">
      {/* Jerry nấp sau sợi dây nối; dây đứt và đồng xu rơi vào chỗ đứt. */}
      <div className={`conn-lost__scene${busy ? ' is-trying' : ''}`} aria-hidden="true">
        <span className="conn-lost__wire" />
        <div className="conn-lost__art">
          <JerryFace mood="surprised" className="conn-lost__jerry" />
          <svg viewBox="0 0 300 160" fill="none" focusable="false">
            <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M0 110H182C194 110 199 115 201 124S198 138 191 137" />
              <path d="M300 110H270C259 110 254 116 253 125S257 139 264 137" />
            </g>
            <g className="conn-lost__paws">
              <rect x="56" y="101" width="22" height="18" rx="9" />
              <rect x="126" y="101" width="22" height="18" rx="9" />
            </g>
            <g className="conn-lost__coin">
              <circle cx="227" cy="108" r="14" />
              <circle cx="227" cy="108" r="8" />
            </g>
          </svg>
        </div>
        <span className="conn-lost__wire" />
      </div>
      <h1 className="conn-lost__title">{copy.title}</h1>
      <p className="conn-lost__text" role="status">{slow ? copy.waking : online ? copy.server : copy.offline}</p>
      <button type="button" className="btn btn--primary btn--lg conn-lost__retry" onClick={() => void retry()} disabled={busy} aria-busy={busy || undefined}>
        {busy ? copy.retrying : copy.retry}
      </button>
    </main>
  );
}
