import { useEffect, useRef } from 'react';
import { useAtomValue } from 'jotai';

import { captureModeAtom, isRecordingAtom, videoStateAtom } from '@/jotai/device';
import { camera } from '@/libs/media/camera';
import type { CaptureMode } from '@/libs/storage';

function modeToIntervalMs(mode: CaptureMode): number | null {
  switch (mode) {
    case '1s': return 1000;
    case '5s': return 5000;
    case '30s': return 30000;
    case '1min': return 60000;
    case '5min': return 300000;
    default: return null;
  }
}

// Duration to keep capture active during a background refresh
const REFRESH_CAPTURE_DURATION = 800;

// If no frames for this long while active, restart capture
const WATCHDOG_TIMEOUT_MS = 3000;

function getVideoElement(): HTMLVideoElement | null {
  return document.getElementById('video') as HTMLVideoElement | null;
}

async function stopCapture() {
  await camera.pause();
  const video = getVideoElement();
  if (video) video.srcObject = null;
}

async function startCapture() {
  await camera.resume();
  const video = getVideoElement();
  if (video) video.srcObject = camera.getStream();
}

export function useVisibilityCapture() {
  const captureMode = useAtomValue(captureModeAtom);
  const isRecording = useAtomValue(isRecordingAtom);
  const videoState = useAtomValue(videoStateAtom);

  const refreshIntervalRef = useRef<number | null>(null);
  const refreshTimeoutRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(Date.now());

  // Keep refs in sync for use in event callbacks
  const captureModeRef = useRef(captureMode);
  const isRecordingRef = useRef(isRecording);
  captureModeRef.current = captureMode;
  isRecordingRef.current = isRecording;

  function stopBackgroundRefresh() {
    if (refreshIntervalRef.current !== null) {
      window.clearInterval(refreshIntervalRef.current);
      refreshIntervalRef.current = null;
    }
    if (refreshTimeoutRef.current !== null) {
      window.clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = null;
    }
  }

  function startBackgroundRefresh() {
    stopBackgroundRefresh();

    const intervalMs = modeToIntervalMs(captureModeRef.current);
    if (intervalMs === null) return; // 'pause' mode = no periodic refresh

    refreshIntervalRef.current = window.setInterval(() => {
      if (isRecordingRef.current) return;
      // Briefly start capture to grab a frame, then stop again
      startCapture().then(() => {
        refreshTimeoutRef.current = window.setTimeout(() => {
          if (document.hidden && !isRecordingRef.current) {
            stopCapture();
          }
        }, REFRESH_CAPTURE_DURATION);
      });
    }, intervalMs);
  }

  // Visibility change handler
  useEffect(() => {
    if (videoState !== 'connected') return;
    if (captureMode === 'live') return;

    function handleVisibilityChange() {
      if (isRecordingRef.current) return;

      if (document.hidden) {
        stopCapture().then(() => {
          startBackgroundRefresh();
        });
      } else {
        stopBackgroundRefresh();
        startCapture().then(() => {
          lastFrameTimeRef.current = Date.now();
        });
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopBackgroundRefresh();
      // Ensure capture is running when effect cleans up (e.g., mode changed to 'live')
      if (camera.isPaused()) {
        startCapture();
      }
    };
  }, [captureMode, videoState]);

  // Session watchdog
  useEffect(() => {
    if (videoState !== 'connected') return;

    const video = getVideoElement();
    if (!video) return;

    let vfcId: number | null = null;
    let pollingId: number | null = null;

    // Track frame arrival using requestVideoFrameCallback (preferred) or currentTime polling
    const videoEl = video as any;
    if (typeof videoEl.requestVideoFrameCallback === 'function') {
      function onFrame() {
        lastFrameTimeRef.current = Date.now();
        vfcId = videoEl.requestVideoFrameCallback(onFrame);
      }
      vfcId = videoEl.requestVideoFrameCallback(onFrame);
    } else {
      let lastTime = video.currentTime;
      pollingId = window.setInterval(() => {
        if (video.currentTime !== lastTime) {
          lastFrameTimeRef.current = Date.now();
          lastTime = video.currentTime;
        }
      }, 1000);
    }

    // Watchdog check
    const watchdogId = window.setInterval(() => {
      if (camera.isPaused()) return;
      if (!camera.isOpen()) return;

      const elapsed = Date.now() - lastFrameTimeRef.current;
      if (elapsed > WATCHDOG_TIMEOUT_MS) {
        console.warn('[watchdog] No frames for', elapsed, 'ms. Restarting capture.');
        camera.open(camera.id, camera.width, camera.height, camera.audioId || undefined).then(() => {
          video.srcObject = camera.getStream();
          lastFrameTimeRef.current = Date.now();
        }).catch((err) => {
          console.error('[watchdog] Failed to restart capture:', err);
        });
      }
    }, WATCHDOG_TIMEOUT_MS);

    return () => {
      window.clearInterval(watchdogId);
      if (pollingId !== null) window.clearInterval(pollingId);
      if (vfcId !== null && typeof videoEl.cancelVideoFrameCallback === 'function') {
        videoEl.cancelVideoFrameCallback(vfcId);
      }
    };
  }, [videoState]);
}
