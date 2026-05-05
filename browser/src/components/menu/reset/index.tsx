import { useState } from 'react';
import { message, Modal } from 'antd';
import { PlugZapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { device } from '@/libs/device';

import { MenuTooltip } from '../menu-tooltip';

export const Reset = () => {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = message.useMessage();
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
        // Use console.warn so the trace shows at default DevTools log level.
        // eslint-disable-next-line no-console
        console.warn('[reset] sending RESET (0x0f)');
        try {
          await device.reset();
          // eslint-disable-next-line no-console
          console.warn('[reset] sent ok');
          messageApi.success(t('reset.sent', 'Reset sent'), 2);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // eslint-disable-next-line no-console
          console.error('[reset] failed:', err);
          messageApi.error(
            t('reset.failed', { defaultValue: 'Reset failed: {{msg}}', msg }),
            4
          );
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <>
      {contextHolder}
      <MenuTooltip title={t('menu.reset', 'Reset Device')}>
        <div
          className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/70 hover:text-white"
          onClick={handleClick}
        >
          <PlugZapIcon size={18} />
        </div>
      </MenuTooltip>
    </>
  );
};
