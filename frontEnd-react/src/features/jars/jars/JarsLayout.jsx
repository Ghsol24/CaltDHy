import React, { useRef } from 'react';
import { useWalletSplit } from '../../plan/wallets/useWalletSplit';
import { JarsSplitContext } from './jarsSplitContext';

// Từ bề rộng này trang chia hai cột: hũ bên trái, lịch và nạp/rút bên phải.
const JARS_SPLIT_MIN_WIDTH = 900;

/**
 * Khung nội dung trang Hũ. Là component riêng để ref luôn có sẵn lúc mount: JarsView trả về
 * màn đang tải / trang trống trước, còn useWalletSplit chỉ gắn bộ đo một lần khi mount.
 */
export function JarsLayout({ main, side, children }) {
  const layoutRef = useRef(null);
  const isSplit = useWalletSplit(layoutRef, JARS_SPLIT_MIN_WIDTH);

  return (
    <JarsSplitContext.Provider value={isSplit}>
      <div ref={layoutRef} className={`jars-layout${isSplit ? ' is-split' : ''}`}>
        <div className="jars-layout__main">{main}</div>
        {side}
        {children}
      </div>
    </JarsSplitContext.Provider>
  );
}
