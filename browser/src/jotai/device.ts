import { atom } from 'jotai';

import type { MenuConfig } from '@/libs/menu-config';
import { DEFAULT_MENU_CONFIG } from '@/libs/menu-config';
import * as storage from '@/libs/storage';
import type { BaudRateSetting } from '@/libs/storage';
import type { Resolution, Rotation } from '@/types.ts';

type VideoState = 'disconnected' | 'connecting' | 'connected';
type SerialState = 'notSupported' | 'disconnected' | 'connecting' | 'connected';

export const resolutionAtom = atom<Resolution>({
  width: 1920,
  height: 1080
});

export const videoScaleAtom = atom<number>(0); // 0 = auto (fit to window)

export const videoRotationAtom = atom<Rotation>(0);

export const videoDeviceIdAtom = atom('');
export const videoStateAtom = atom<VideoState>('disconnected');

export const serialStateAtom = atom<SerialState>('disconnected');

// Whether the Target has enumerated the CH9329's USB HID side (GET_INFO
// `connected` byte). null = unknown (not yet polled / no response).
export const hidConnectedAtom = atom<boolean | null>(null);

export type { BaudRateSetting };
export const baudRateAtom = atom<BaudRateSetting>(storage.getBaudRate());

// Menu configuration atom - initialized from storage
export const menuConfigAtom = atom<MenuConfig>(storage.getMenuConfig() ?? DEFAULT_MENU_CONFIG);

// Recording state - shared so visibility hook can avoid pausing during recording
export const isRecordingAtom = atom(false);

// Capture mode - controls background behavior when tab is hidden
export type { CaptureMode } from '@/libs/storage';
export const captureModeAtom = atom<storage.CaptureMode>(storage.getCaptureMode());
