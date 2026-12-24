import React from 'react';
import { JerryFace } from './JerryMark';
import './jerry-peek.css';

/**
 * Jerry nấp sau mép trên của một thẻ: đúng khuôn mặt, đúng cỡ và hai bàn tay như ở Trang chủ (HomeJerry),
 * nhưng đứng yên và chỉ để trang trí. Đừng thu nhỏ hay vẽ lại: nhỏ hơn cỡ này thì mắt mũi mất nét.
 *
 *   <div className="jerry-peek-wrap">
 *     <JerryPeek />
 *     <div className="…thẻ… jerry-peek-card">…</div>
 *   </div>
 *
 * Thẻ phải có nền đặc: đầu nằm dưới thẻ, hai tay nằm trên mép.
 */
export const JerryPeek = React.memo(function JerryPeek() {
  return (
    <span className="jerry-peek" aria-hidden="true">
      <JerryFace mood="happy" className="jerry-peek__face" />
      <span className="jerry-peek__paw jerry-peek__paw--left" />
      <span className="jerry-peek__paw jerry-peek__paw--right" />
    </span>
  );
});
