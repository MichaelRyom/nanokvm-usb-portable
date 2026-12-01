import { useCallback, useEffect, useRef } from 'react';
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

// Wait this long before actually pausing — prevents spurious triggers from
// brief focus loss (system dialogs, taskbar clicks, device pickers, etc.)
const PAUSE_DEBOUNCE_MS = 3000;

// Duration to keep capture active during a background refresh
const REFRESH_CAPTURE_DURATION = 800;

// If no frames for this long while active, restart capture
const WATCHDOG_TIMEOUT_MS = 5000;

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
  const pauseDebounceRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(Date.now());

  // Shared flag: visibility handler and watchdog both wait for the first frame
  const hasReceivedFrameRef = useRef(false);

  // Keep refs in sync for use in event callbacks
  const captureModeRef = useRef(captureMode);
  const isRecordingRef = useRef(isRecording);
  captureModeRef.current = captureMode;
  isRecordingRef.current = isRecording;

  const clearPauseDebounce = useCallback(() => {
    if (pauseDebounceRef.current !== null) {
      window.clearTimeout(pauseDebounceRef.current);
      pauseDebounceRef.current = null;
    }
  }, []);

  const stopBackgroundRefresh = useCallback(() => {
    if (refreshIntervalRef.current !== null) {
      window.clearInterval(refreshIntervalRef.current);
      refreshIntervalRef.current = null;
    }
    if (refreshTimeoutRef.current !== null) {
      window.clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = null;
    }
  }, []);

  const startBackgroundRefresh = useCallback(() => {
    stopBackgroundRefresh();

    const intervalMs = modeToIntervalMs(captureModeRef.current);
    if (intervalMs === null) return;

    refreshIntervalRef.current = window.setInterval(() => {
      if (isRecordingRef.current) return;
      startCapture().then(() => {
        refreshTimeoutRef.current = window.setTimeout(() => {
          if (document.hidden && !isRecordingRef.current) {
            stopCapture();
          }
        }, REFRESH_CAPTURE_DURATION);
      });
    }, intervalMs);
  }, [stopBackgroundRefresh]);

  // Visibility change handler
  useEffect(() => {
    if (videoState !== 'connected') return;
    if (captureMode === 'live') return;

    function handleVisibilityChange() {
      if (isRecordingRef.current) return;
      // Don't touch the camera until the first frame has been displayed
      if (!hasReceivedFrameRef.current) return;

      if (document.hidden) {
        clearPauseDebounce();
        pauseDebounceRef.current = window.setTimeout(() => {
          if (document.hidden && !isRecordingRef.current) {
            stopCapture().then(() => {
              startBackgroundRefresh();
            });
          }
        }, PAUSE_DEBOUNCE_MS);
      } else {
        clearPauseDebounce();
        stopBackgroundRefresh();
        if (camera.isPaused()) {
          startCapture().then(() => {
            lastFrameTimeRef.current = Date.now();
          });
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearPauseDebounce();
      stopBackgroundRefresh();
      if (camera.isPaused()) {
        startCapture();
      }
    };
  }, [captureMode, videoState, clearPauseDebounce, stopBackgroundRefresh, startBackgroundRefresh]);

  // Session watchdog + frame tracking
  useEffect(() => {
    if (videoState !== 'connected') return;

    const video = getVideoElement();
    if (!video) return;

    // Reset on each connection
    hasReceivedFrameRef.current = false;

    let vfcId: number | null = null;
    let pollingId: number | null = null;

    const videoEl = video as any;
    if (typeof videoEl.requestVideoFrameCallback === 'function') {
      function onFrame() {
        hasReceivedFrameRef.current = true;
        lastFrameTimeRef.current = Date.now();
        vfcId = videoEl.requestVideoFrameCallback(onFrame);
      }
      vfcId = videoEl.requestVideoFrameCallback(onFrame);
    } else {
      let lastTime = video.currentTime;
      pollingId = window.setInterval(() => {
        if (video.currentTime !== lastTime) {
          hasReceivedFrameRef.current = true;
          lastFrameTimeRef.current = Date.now();
          lastTime = video.currentTime;
        }
      }, 1000);
    }

    // Watchdog — only triggers after at least one frame has been received
    const watchdogId = window.setInterval(() => {
      if (!hasReceivedFrameRef.current) return;
      if (camera.isPaused()) return;
      if (!camera.isOpen()) return;

      const elapsed = Date.now() - lastFrameTimeRef.current;
      if (elapsed > WATCHDOG_TIMEOUT_MS) {
        console.warn('[watchdog] No frames for', elapsed, 'ms. Restarting capture.');
        hasReceivedFrameRef.current = false;
        // reacquire() survives device-id changes from USB re-enumeration
        // (host suspend/resume), which a plain re-open by old id does not.
        camera.reacquire().then((ok) => {
          if (!ok) {
            console.error('[watchdog] Capture device not found; will retry.');
            return;
          }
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
