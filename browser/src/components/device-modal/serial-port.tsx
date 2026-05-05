import { useEffect, useRef } from 'react';
import { Button, Select } from 'antd';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';

import { baudRateAtom, serialStateAtom } from '@/jotai/device.ts';
import { Device, device } from '@/libs/device';
import * as storage from '@/libs/storage';

const BAUD_RATE_OPTIONS = [
  { label: 'Auto', value: 'auto' },
  { label: '9600', value: 9600 },
  { label: '19200', value: 19200 },
  { label: '38400', value: 38400 },
  { label: '57600', value: 57600 },
  { label: '115200', value: 115200 }
];

type SerialPortProps = {
  onDisconnect: () => void;
  setErrMsg: (msg: string) => void;
};

export const SerialPort = ({ setErrMsg, onDisconnect }: SerialPortProps) => {
  const { t } = useTranslation();

  const [serialState, setSerialState] = useAtom(serialStateAtom);
  const [baudRate, setBaudRate] = useAtom(baudRateAtom);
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

  const handleBaudRateChange = (value: storage.BaudRateSetting) => {
    setBaudRate(value);
    storage.setBaudRate(value);
  };

  const selectSerialPort = async () => {
    if (serialState === 'connecting') return;
    setSerialState('connecting');
    setErrMsg('');

    try {
      const port = await navigator.serial.requestPort();

      if (baudRate === 'auto') {
        await device.autoDetectBaudRate({ port, onDisconnect });
      } else {
        await device.serialPort.init({ port, baudRate, onDisconnect });
      }

      setSerialState('connected');
    } catch (err) {
      console.error(err);
      setSerialState('disconnected');
      const msg = err instanceof Error ? err.message : t('serial.failed');
      setErrMsg(msg);
    }
  };

  // Connected via WS bridge or WebSerial not supported — no UI needed.
  if (serialState === 'notSupported' || serialState === 'connected') {
    return null;
  }

  const isConnecting = serialState === 'connecting';

  return (
    <div className="flex flex-col items-center space-y-3">
      <div className="flex items-center space-x-2">
        <span className="text-xs text-gray-400">Baud rate</span>
        <Select
          size="small"
          value={baudRate}
          onChange={handleBaudRateChange}
          disabled={isConnecting}
          options={BAUD_RATE_OPTIONS}
          className="w-28"
        />
      </div>
      <Button
        type="default"
        className="w-[250px]"
        loading={isConnecting}
        onClick={selectSerialPort}
      >
        {isConnecting && baudRate === 'auto'
          ? 'Scanning...'
          : t('modal.selectSerial')}
      </Button>
    </div>
  );
};
