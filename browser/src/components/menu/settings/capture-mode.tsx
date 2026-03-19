import { Select } from 'antd';
import { useAtom } from 'jotai';
import { EyeIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { captureModeAtom } from '@/jotai/device';
import * as storage from '@/libs/storage';
import type { CaptureMode } from '@/libs/storage';

export const CaptureModeSetting = () => {
  const { t } = useTranslation();
  const [mode, setMode] = useAtom(captureModeAtom);

  function handleChange(value: CaptureMode) {
    setMode(value);
    storage.setCaptureMode(value);
  }

  return (
    <div className="flex h-[32px] items-center space-x-2 rounded px-3 text-neutral-300">
      <EyeIcon size={16} />
      <span className="text-sm">{t('settings.captureMode.title', 'Background')}:</span>
      <Select
        size="small"
        value={mode}
        onChange={handleChange}
        style={{ width: 160 }}
        options={[
          { value: 'live', label: t('settings.captureMode.live', 'Always Live') },
          { value: 'pause', label: t('settings.captureMode.pause', 'Pause when hidden') },
          { value: '1s', label: t('settings.captureMode.1s', 'Refresh 1s') },
          { value: '5s', label: t('settings.captureMode.5s', 'Refresh 5s') },
          { value: '30s', label: t('settings.captureMode.30s', 'Refresh 30s') },
          { value: '1min', label: t('settings.captureMode.1min', 'Refresh 1min') },
          { value: '5min', label: t('settings.captureMode.5min', 'Refresh 5min') },
        ]}
      />
    </div>
  );
};
