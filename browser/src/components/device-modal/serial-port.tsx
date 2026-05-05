import { useEffect, useRef } from 'react';
import { Button } from 'antd';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';

import { serialStateAtom } from '@/jotai/device.ts';
import { Device, device } from '@/libs/device';

type SerialPortProps = {
  onDisconnect: () => void;
  setErrMsg: (msg: string) => void;
};

export const SerialPort = ({ setErrMsg, onDisconnect }: SerialPortProps) => {
  const { t } = useTranslation();

  const [serialState, setSerialState] = useAtom(serialStateAtom);
  const wsBridgeAttempted = useRef(false);

  useEffect(() => {
    // Only probe once per mount.
    if (wsBridgeAttempted.current) return;
    wsBridgeAttempted.current = true;

    const tryWsBridge = async () => {
      setSerialState('connecting');
      const wsPort = await Device.tryConnectWsBridge(onDisconnect);
      if (wsPort) {
        // Replace the SerialPort instance with the WsPort so Device uses it.
        // WsPort satisfies the same IPort interface used by SerialPort.
        device.setPort(wsPort);
        setSerialState('connected');
        return;
      }

      // Bridge unavailable — fall back to WebSerial.
      const isWebSerialSupported = 'serial' in navigator;
      setSerialState(isWebSerialSupported ? 'disconnected' : 'notSupported');
    };

    void tryWsBridge();
  }, [setSerialState, onDisconnect]);

  const selectSerialPort = async () => {
    if (serialState === 'connecting') return;
    setSerialState('connecting');
    setErrMsg('');

    try {
      const port = await navigator.serial.requestPort();
      await device.serialPort.init({ port, onDisconnect });
      setSerialState('connected');
    } catch (err) {
      console.error(err);
      setSerialState('disconnected');
      setErrMsg(t('serial.failed'));
    }
  };

  // Connected via WS bridge or WebSerial not supported — no button needed.
  if (serialState === 'notSupported' || serialState === 'connected') {
    return null;
  }

  return (
    <Button
      type="default"
      className="w-[250px]"
      loading={serialState === 'connecting'}
      onClick={selectSerialPort}
    >
      {t('modal.selectSerial')}
    </Button>
  );
};
