import { CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Result, Spin } from 'antd';
import clsx from 'clsx';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'react-responsive';

import { DeviceModal } from '@/components/device-modal';
import { Keyboard } from '@/components/keyboard';
import { Menu } from '@/components/menu';
import { Mouse } from '@/components/mouse';
import { PasteDialog } from '@/components/paste-dialog';
import { pasteStateAtom } from '@/libs/paste';
import { VirtualKeyboard } from '@/components/virtual-keyboard';
import { renderingModeAtom } from '@/jotai/video';
import {
  hidConnectedAtom,
  resolutionAtom,
  serialStateAtom,
  videoRotationAtom,
  videoScaleAtom,
  videoStateAtom
} from '@/jotai/device.ts';
import { isKeyboardEnableAtom, targetKeyboardLayoutAtom } from '@/jotai/keyboard.ts';
import { mouseStyleAtom } from '@/jotai/mouse.ts';
import { device } from '@/libs/device';
import { camera } from '@/libs/media/camera';
import { checkPermission, requestCameraPermission } from '@/libs/media/permission.ts';
import { useVisibilityCapture } from '@/libs/media/useVisibilityCapture';
import * as storage from '@/libs/storage';
import type { Resolution } from '@/types.ts';

const App = () => {
  const { t } = useTranslation();
  const isBigScreen = useMediaQuery({ minWidth: 850 });

  const mouseStyle = useAtomValue(mouseStyleAtom);
  const videoScale = useAtomValue(videoScaleAtom);
  const videoState = useAtomValue(videoStateAtom);
  const serialState = useAtomValue(serialStateAtom);
  const isKeyboardEnable = useAtomValue(isKeyboardEnableAtom);
  const targetLayout = useAtomValue(targetKeyboardLayoutAtom);
  const renderingMode = useAtomValue(renderingModeAtom);
  const setPasteState = useSetAtom(pasteStateAtom);
  const setResolution = useSetAtom(resolutionAtom);
  const [videoRotation, setVideoRotation] = useAtom(videoRotationAtom);

  const [hidConnected, setHidConnected] = useAtom(hidConnectedAtom);

  const [isLoading, setIsLoading] = useState(true);
  const [isCameraGranted, setIsCameraGranted] = useState(false);
  const [shouldSwapDimensions, setShouldSwapDimensions] = useState(false);
  const [noSignal, setNoSignal] = useState(false);
  const [hidAlertDismissed, setHidAlertDismissed] = useState(false);

  useVisibilityCapture();

  useEffect(() => {
    setShouldSwapDimensions(videoRotation === 90 || videoRotation === 270);
  }, [videoRotation]);

  // Detect when the video device isn't producing frames (Linux V4L2 firmware issue)
  useEffect(() => {
    if (videoState !== 'connected') {
      setNoSignal(false);
      return;
    }

    const video = document.getElementById('video') as HTMLVideoElement | null;
    if (!video) return;

    let gotFrame = false;
    const videoEl = video as any;

    // Use requestVideoFrameCallback to detect first frame
    let vfcId: number | null = null;
    if (typeof videoEl.requestVideoFrameCallback === 'function') {
      vfcId = videoEl.requestVideoFrameCallback(() => {
        gotFrame = true;
        setNoSignal(false);
      });
    } else {
      // Fallback: check currentTime after a delay
      setTimeout(() => {
        if (video.currentTime > 0) {
          gotFrame = true;
          setNoSignal(false);
        }
      }, 2000);
    }

    // If no frame after 10 seconds, show the no-signal warning
    const timerId = window.setTimeout(() => {
      if (!gotFrame) {
        setNoSignal(true);
      }
    }, 10000);

    return () => {
      window.clearTimeout(timerId);
      if (vfcId !== null && typeof videoEl.cancelVideoFrameCallback === 'function') {
        videoEl.cancelVideoFrameCallback(vfcId);
      }
    };
  }, [videoState]);

  // Poll the CH9329's Target-side USB status (GET_INFO `connected` byte) so a
  // dead mouse/keyboard shows an on-screen warning instead of failing silently.
  // Uses getInfoQuiet(): it must never trigger the RESET auto-recover, which
  // would re-enumerate the HID device on the Target mid-use.
  useEffect(() => {
    if (serialState !== 'connected') {
      setHidConnected(null);
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let falseStreak = 0;

    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const info = await device.getInfoQuiet();
        if (cancelled || !info) return; // no response → keep last known state
        if (info.IS_CONNECTED) {
          falseStreak = 0;
          setHidConnected(true);
        } else {
          falseStreak += 1;
          // Two consecutive readings before warning, so a transient blip
          // (e.g. Target rebooting) doesn't flash the banner.
          if (falseStreak >= 2) {
            setHidConnected(false);
          }
        }
      } catch {
        // Serial hiccup/disconnect — handled by the serialState machinery
      } finally {
        inFlight = false;
      }
    };

    poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [serialState, setHidConnected]);

  // Re-arm the warning once the HID link comes back, so a later drop warns again
  useEffect(() => {
    if (hidConnected) {
      setHidAlertDismissed(false);
    }
  }, [hidConnected]);

  // Global Ctrl+V handler - intercept paste when serial is connected
  useEffect(() => {
    if (serialState !== 'connected') return;

    const handleKeyDown = async (e: KeyboardEvent) => {
      // Check for Ctrl+Shift+Insert to paste to target (avoids browser's built-in Ctrl+Shift+V)
      const isPasteShortcut = e.ctrlKey && e.shiftKey && e.code === 'Insert';

      if (isPasteShortcut) {
        const target = e.target as HTMLElement;
        // Don't intercept in input fields
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        try {
          const text = await navigator.clipboard.readText();
          if (text) {
            // Show paste confirmation dialog
            setPasteState({
              isOpen: true,
              text,
              layoutId: targetLayout,
              isPasting: false,
              progress: 0,
              currentChar: 0,
              totalChars: text.length
            });
          }
        } catch (err) {
          console.error('Failed to read clipboard:', err);
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [serialState, targetLayout, setPasteState]);

  const videoStyle = useMemo(() => {
    const baseStyle = {
      transformOrigin: 'center',
      maxWidth: shouldSwapDimensions ? '100vh' : '100%',
      maxHeight: shouldSwapDimensions ? '100vw' : '100%',
      imageRendering: renderingMode
    };

    if (videoScale === 0) {
      return {
        ...baseStyle,
        width: shouldSwapDimensions ? '100vh' : '100%',
        height: shouldSwapDimensions ? '100vw' : '100%',
        objectFit: 'contain',
        transform: `rotate(${videoRotation}deg)`
      };
    }

    return {
      ...baseStyle,
      objectFit: 'scale-down',
      transform: `scale(${videoScale}) rotate(${videoRotation}deg)`
    };
  }, [videoScale, videoRotation, shouldSwapDimensions, renderingMode]);

  const requestPermission = useCallback(async (resolution?: Resolution) => {
    try {
      const isGranted = await checkPermission('camera');
      if (isGranted) {
        setIsCameraGranted(true);
        return;
      }

      const isSuccess = await requestCameraPermission(resolution);
      setIsCameraGranted(isSuccess);
    } catch (err: any) {
      console.error('failed to request media permissions: ', err);
    } finally {
      setIsLoading(false);
    }
  }, [setIsCameraGranted, setIsLoading]);

  const initResolution = useCallback(() => {
    const resolution = storage.getVideoResolution();
    if (resolution) {
      setResolution(resolution);
    }

    requestPermission(resolution);
  }, [setResolution, requestPermission]);

  const initRotation = useCallback(() => {
    const rotation = storage.getVideoRotation();
    if (rotation) {
      setVideoRotation(rotation);
    }
  }, [setVideoRotation]);

  useEffect(() => {
    initResolution();
    initRotation();

    return () => {
      camera.close();
      device.serialPort.close();
    };
  }, [initResolution, initRotation]);

  if (isLoading) {
    return <Spin size="large" spinning={isLoading} tip={t('camera.tip')} fullscreen />;
  }

  if (!isCameraGranted) {
    return (
      <Result
        status="info"
        title={t('camera.denied')}
        extra={[<h2 className="text-xl text-white">{t('camera.authorize')}</h2>]}
      />
    );
  }

  return (
    <>
      <DeviceModal />
      <PasteDialog />

      {noSignal && (
        <Alert
          message="No video signal detected. Try unplugging and replugging the NanoKVM USB cable."
          type="warning"
          banner
          closable
          onClose={() => setNoSignal(false)}
        />
      )}

      {videoState === 'connected' && (
        <>
          <Menu />

          {serialState === 'notSupported' && (
            <Alert message={t('serial.notSupported')} type="warning" banner closable />
          )}

          {serialState === 'connected' && hidConnected === false && !hidAlertDismissed && (
            <Alert
              message={t(
                'serial.hidNotConnected',
                'The target has not detected the USB keyboard/mouse. Check the USB cable between the NanoKVM and the target, or power-cycle the NanoKVM (unplug both ends).'
              )}
              type="warning"
              banner
              closable
              onClose={() => setHidAlertDismissed(true)}
            />
          )}

          {serialState === 'connected' && (
            <>
              <Mouse />
              {isKeyboardEnable && <Keyboard />}
            </>
          )}
        </>
      )}

      <video
        id="video"
        className={clsx(
          'block select-none',
          shouldSwapDimensions ? 'min-h-[640px] min-w-[360px]' : 'min-h-[360px] min-w-[640px]',
          mouseStyle
        )}
        style={videoStyle as CSSProperties}
        autoPlay
        playsInline
      />

      <VirtualKeyboard isBigScreen={isBigScreen} />
    </>
  );
};

export default App;
