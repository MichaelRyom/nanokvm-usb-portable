import { useState } from 'react';
import { Modal } from 'antd';
import { PlugZapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { device } from '@/libs/device';

import { MenuTooltip } from '../menu-tooltip';

export const Reset = () => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const handleClick = () => {
    if (busy) return;
    Modal.confirm({
      title: t('menu.reset', 'Reset Device'),
      content: t(
        'reset.confirm',
        'Send a soft reset to the NanoKVM. This re-presents the USB interfaces to the target machine without unplugging the cable. Use it if the target stops responding to keyboard/mouse, or if the video stays blank.'
      ),
      okText: t('reset.ok', 'Reset'),
      cancelText: t('reset.cancel', 'Cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        setBusy(true);
        try {
          await device.reset();
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <MenuTooltip title={t('menu.reset', 'Reset Device')}>
      <div
        className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/70 hover:text-white"
        onClick={handleClick}
      >
        <PlugZapIcon size={18} />
      </div>
    </MenuTooltip>
  );
};
