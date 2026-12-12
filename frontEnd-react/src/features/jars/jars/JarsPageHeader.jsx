import React from 'react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Icon } from '../../../components/ui/AppIcons';
import { useTranslation } from '../../../i18n/useTranslation';

/**
 * Hàng tiêu đề duy nhất của trang Hũ tiết kiệm: icon + H1 + nút phụ mở Drawer lịch sử
 * và nút chính "Tạo hũ mới". Trên điện thoại cả ba nằm trên một hàng: nút lịch sử chỉ còn
 * icon (chữ vẫn đọc được bằng trình đọc màn hình), nút chính dùng nhãn ngắn.
 */
export function JarsPageHeader({
  icon = 'jarList',
  title,
  onCreate,
  onOpenHistory,
  historyOpen = false,
  hideTitle = false,
}) {
  const { t } = useTranslation();
  const hasActions = Boolean(onCreate || onOpenHistory);

  return (
    <PageHeader
      icon={icon}
      className="jars-overview-header"
      title={title}
      titleClassName="jars-hero-heading"
      hideTitle={hideTitle}
      actions={hasActions && (
        <div className="jars-header-actions">
          {onOpenHistory && (
            <button
              type="button"
              className="jars-history-trigger-btn"
              onClick={onOpenHistory}
              title={t('nav.history')}
              aria-expanded={historyOpen}
              aria-controls="jar-history-drawer"
            >
              <Icon name="history" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <span className="jars-history-trigger-label">{t('nav.history')}</span>
            </button>
          )}
          {onCreate && (
            <button type="button" className="jars-hero-cta-btn" onClick={onCreate}>
              <Icon name="plus" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              <span className="jars-cta-label">Tạo hũ mới</span>
              <span className="jars-cta-label--short">Tạo hũ</span>
            </button>
          )}
        </div>
      )}
    />
  );
}
