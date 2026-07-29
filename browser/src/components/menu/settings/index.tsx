import { Popover } from 'antd';
import { useAtomValue } from 'jotai';
import { BookIcon, DownloadIcon, SettingsIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { menuConfigAtom } from '@/jotai/device';
import type { SettingsSubItemId } from '@/libs/menu-config';

import { MenuTooltip } from '../menu-tooltip';
import { CaptureModeSetting } from './capture-mode.tsx';
import { KeyboardLayout } from './keyboard-layout.tsx';
import { Language } from './language.tsx';
import { CrispRenderingSetting } from './crisp-rendering.tsx';
import { MenuCustomization } from './menu-customization.tsx';
import { PasteSpeedSetting } from './paste-speed.tsx';
import { TooltipsSetting } from './tooltips.tsx';
import { UsageStats } from './usage-stats.tsx';

const SUB_COMPONENTS: Record<SettingsSubItemId, React.FC> = {
  'settings.language': Language,
  'settings.keyboardLayout': KeyboardLayout,
  'settings.pasteSpeed': PasteSpeedSetting,
  'settings.tooltips': TooltipsSetting,
  'settings.crispRendering': CrispRenderingSetting,
  'settings.captureMode': CaptureModeSetting,
  'settings.menuCustomization': MenuCustomization,
};

export const Settings = () => {
  const { t } = useTranslation();
  const menuConfig = useAtomValue(menuConfigAtom);

  function openPage(url: string) {
    window.open(url, '_blank');
  }

  const content = (
    <div className="flex flex-col space-y-0.5">
      {menuConfig.subMenus.settings.map((itemId) => {
        const Component = SUB_COMPONENTS[itemId];
        return Component ? <Component key={itemId} /> : null;
      })}

      <UsageStats />

      <div
        className="flex h-[32px] cursor-pointer items-center space-x-2 rounded px-3 text-neutral-300 hover:bg-neutral-700/50"
        onClick={() => openPage('https://wiki.sipeed.com/nanokvmusb')}
      >
        <BookIcon size={16} />
        <span>{t('settings.document')}</span>
      </div>

      <div
        className="flex h-[32px] cursor-pointer items-center space-x-2 rounded px-3 text-neutral-300 hover:bg-neutral-700/50"
        onClick={() => openPage('https://github.com/sipeed/NanoKVM-USB/releases')}
      >
        <DownloadIcon size={16} />
        <span>{t('settings.download')}</span>
      </div>

      <div className="px-3 pb-1 pt-2 text-right text-[10px] text-neutral-500">
        v{__APP_VERSION__}
      </div>
    </div>
  );

  return (
    <MenuTooltip title={t('menu.settings', 'Settings')}>
      <Popover content={content} placement="bottomLeft" trigger="click" arrow={false}>
        <div className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/50 hover:text-white">
          <SettingsIcon size={18} />
        </div>
      </Popover>
    </MenuTooltip>
  );
};
