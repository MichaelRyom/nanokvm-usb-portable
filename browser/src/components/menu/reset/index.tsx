import { useRef, useState, useEffect } from 'react';
import { Button, Input, message, Modal, Popconfirm } from 'antd';
import { WrenchIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { device } from '@/libs/device';
import { CmdEvent, InfoPacket } from '@/libs/device/proto';

import { MenuTooltip } from '../menu-tooltip';

type LogLine = {
  ts: string;
  label: string;
  text: string;
};

const toHex = (b: number) => b.toString(16).padStart(2, '0');
const formatHex = (bytes: number[]) =>
  bytes.length === 0 ? '(no response)' : bytes.map(toHex).join(' ');

const formatString = (bytes: number[]): string => {
  if (bytes.length === 0) return '(no response)';
  // CH9329 string response: HEAD(2) + ADDR + CMD + LEN + TYPE + STRING(LEN-1) + SUM
  // Strip frame header and metadata, decode UTF-8 from the string body.
  if (bytes.length < 7 || bytes[0] !== 0x57 || bytes[1] !== 0xab) {
    return `[unparsed] ${formatHex(bytes)}`;
  }
  const len = bytes[4];
  if (len < 1 || bytes.length < 5 + len + 1) {
    return `[short frame] ${formatHex(bytes)}`;
  }
  const stringBytes = bytes.slice(6, 5 + len);
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(stringBytes));
  } catch {
    return `[decode error] ${formatHex(stringBytes)}`;
  }
};

export const Reset = () => {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = message.useMessage();
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customByte, setCustomByte] = useState('');
  const [log, setLog] = useState<LogLine[]>([]);
  const logRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll log to bottom when new lines arrive
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [log]);

  const append = (label: string, text: string) => {
    const ts = new Date().toLocaleTimeString();
    setLog((prev) => [...prev, { ts, label, text }]);
  };

  const runOp = async (label: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    append(label, 'sending...');
    try {
      const result = await fn();
      append(label, result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      append(label, `error: ${msg}`);
      messageApi.error(msg, 3);
    } finally {
      setBusy(false);
    }
  };

  const doGetInfo = () =>
    runOp('GET_INFO (0x01)', async () => {
      const info: InfoPacket = await device.getInfo();
      return `chip=${info.CHIP_VERSION}  connected=${info.IS_CONNECTED}  num=${info.NUM_LOCK}  caps=${info.CAPS_LOCK}  scroll=${info.SCROLL_LOCK}`;
    });

  const doGetParams = () =>
    runOp('GET_PARA_CFG (0x08)', async () => {
      const bytes = await device.getParaCfg();
      return `${bytes.length} bytes: ${formatHex(bytes)}`;
    });

  const doGetUsbStrings = async () => {
    if (busy) return;
    setBusy(true);
    const labels = ['manufacturer', 'product', 'serial'];
    for (let i = 0; i < 3; i++) {
      append(`GET_USB_STRING type=${i} (${labels[i]})`, 'sending...');
      try {
        const bytes = await device.getUsbString(i);
        append(`GET_USB_STRING type=${i}`, formatString(bytes));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        append(`GET_USB_STRING type=${i}`, `error: ${msg}`);
      }
    }
    setBusy(false);
  };

  const doSoftReset = () =>
    runOp('RESET (0x0F)', async () => {
      await device.reset();
      return 'sent';
    });

  const doFactoryReset = () =>
    runOp('SET_DEFAULT_CFG (0x0C) — destructive', async () => {
      await device.sendCommand(CmdEvent.SET_DEFAULT_CFG);
      return 'sent (chip will reset to factory defaults; reconnect device in app)';
    });

  const doCustomSend = () => {
    const trimmed = customByte.trim().replace(/^0x/i, '');
    const byte = parseInt(trimmed, 16);
    if (!Number.isFinite(byte) || byte < 0 || byte > 0xff) {
      messageApi.error(t('reset.invalidByte', 'Enter a hex byte 00-FF'));
      return;
    }
    runOp(`CUSTOM (0x${toHex(byte)})`, async () => {
      // Try with read in case command returns a response — fall back to silent send.
      const bytes = await device.sendAndRead(byte, [], 64);
      return bytes.length === 0 ? 'sent (no response)' : `${bytes.length} bytes: ${formatHex(bytes)}`;
    });
  };

  const clearLog = () => setLog([]);

  return (
    <>
      {contextHolder}
      <MenuTooltip title={t('menu.reset', 'Device tools')}>
        <div
          className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/70 hover:text-white"
          onClick={() => setIsOpen(true)}
        >
          <WrenchIcon size={18} />
        </div>
      </MenuTooltip>

      <Modal
        open={isOpen}
        title={t('menu.reset', 'Device tools')}
        onCancel={() => setIsOpen(false)}
        footer={null}
        width={640}
        destroyOnHidden
      >
        <div className="flex flex-col space-y-4 pt-2">
          {/* Diagnostics section */}
          <section>
            <div className="mb-2 text-sm font-semibold text-neutral-700">
              {t('reset.diagnostics', 'Read from chip')}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={doGetInfo} disabled={busy}>
                Get info
              </Button>
              <Button onClick={doGetParams} disabled={busy}>
                Get params
              </Button>
              <Button onClick={doGetUsbStrings} disabled={busy}>
                Get USB strings
              </Button>
            </div>
          </section>

          {/* Reset section */}
          <section>
            <div className="mb-2 text-sm font-semibold text-neutral-700">
              {t('reset.actions', 'Reset / write')}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={doSoftReset} disabled={busy}>
                Soft reset (0x0F)
              </Button>
              <Popconfirm
                title={t('reset.factoryConfirmTitle', 'Factory reset?')}
                description={t(
                  'reset.factoryConfirmDesc',
                  'Resets all CH9329 parameters (baud, USB descriptors) to factory defaults. The serial connection will likely drop and require reconnect in the app.'
                )}
                okText={t('reset.factoryConfirmOk', 'Yes, reset')}
                cancelText={t('reset.cancel', 'Cancel')}
                okButtonProps={{ danger: true }}
                onConfirm={doFactoryReset}
              >
                <Button danger disabled={busy}>
                  Factory reset (0x0C)
                </Button>
              </Popconfirm>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-sm text-neutral-600">Custom byte:</span>
              <Input
                size="small"
                placeholder="0F"
                value={customByte}
                onChange={(e) => setCustomByte(e.target.value)}
                onPressEnter={doCustomSend}
                style={{ width: 80 }}
                disabled={busy}
              />
              <Button size="small" onClick={doCustomSend} disabled={busy}>
                Send
              </Button>
            </div>
          </section>

          {/* Output log */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-neutral-700">
                {t('reset.output', 'Output')}
              </span>
              <Button size="small" type="text" onClick={clearLog} disabled={log.length === 0}>
                {t('reset.clear', 'Clear')}
              </Button>
            </div>
            <div
              ref={logRef}
              className="h-48 overflow-auto rounded border border-neutral-200 bg-neutral-900 p-2 font-mono text-xs text-neutral-100"
            >
              {log.length === 0 ? (
                <div className="text-neutral-500">
                  {t('reset.empty', 'No output yet. Try a read or send action above.')}
                </div>
              ) : (
                log.map((line, i) => (
                  <div key={i} className="whitespace-pre-wrap break-all">
                    <span className="text-neutral-500">{line.ts}</span>{' '}
                    <span className="text-amber-400">[{line.label}]</span>{' '}
                    <span>{line.text}</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </Modal>
    </>
  );
};
