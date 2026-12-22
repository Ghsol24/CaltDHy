import React, { useState } from 'react';
import { ImportCsvDialog } from './ImportCsvDialog';
import { RestoreBackupPanel } from './RestoreBackupPanel';
import { SettingsGroup, SettingsRow, SettingsRowPanel } from './SettingsRow';
import { getSecurityCopy } from './securityCopy';
import { useTranslation } from '../../../i18n/useTranslation';

/** Dữ liệu & sao lưu: mỗi việc một hàng bấm được; phần xoá dữ liệu tách thành nhóm riêng ở cuối. */
export function SettingsDataTab({ activeTab, exportError, handleExportData, isExporting, onDeleteAccount, setIsResetDialogOpen, setResetConfirmInput, setResetError }) {
  const { t, lang } = useTranslation();
  const copy = getSecurityCopy(lang);
  const [isImportOpen, setIsImportOpen] = useState(false);
  if (activeTab !== 'data') return null;
  return (
    <div className="account-tab-pane">
      <div className="account-tab-intro">
        <h3 className="account-tab-intro-title">{t('settings.dataBackup')}</h3>
      </div>

      <SettingsGroup title={t('settings.backupGroup')}>
        <SettingsRow icon="download" title={t('settings.downloadBackup')} hint={t('settings.downloadBackupHint')}
          value={isExporting ? t('settings.exportPreparing') : 'JSON'} disabled={isExporting} onClick={handleExportData} />
        {exportError && <SettingsRowPanel><div className="account-feedback-msg error" role="alert">{exportError}</div></SettingsRowPanel>}
        <RestoreBackupPanel />
      </SettingsGroup>

      <SettingsGroup title={t('settings.importGroup')}>
        <SettingsRow icon="table" title={t('settings.importCsv')} hint={t('settings.importCsvHint')} onClick={() => setIsImportOpen(true)} />
      </SettingsGroup>
      {isImportOpen && <ImportCsvDialog isOpen onClose={() => setIsImportOpen(false)} />}

      <SettingsGroup title={t('settings.dangerGroup')}>
        <SettingsRow icon="trash" tone="danger" title={t('settings.resetData')} hint={t('settings.resetDataHint')}
          onClick={() => {
            setResetConfirmInput('');
            setResetError('');
            setIsResetDialogOpen(true);
          }} />
        <SettingsRow icon="trash" tone="danger" title={copy.deleteTitle} hint={copy.deleteHint} onClick={onDeleteAccount} />
      </SettingsGroup>
    </div>
  );
}
