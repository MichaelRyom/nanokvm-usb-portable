import type { Resolution, Rotation } from '@/types';
import type { MenuConfig } from '@/libs/menu-config';
import { DEFAULT_MENU_CONFIG, validateMenuConfig } from '@/libs/menu-config';

const LANGUAGE_KEY = 'nanokvm-usb-language';
const VIDEO_DEVICE_ID_KEY = 'nanokvm-usb-video-device-id';
const VIDEO_RESOLUTION_KEY = 'nanokvm-usb-video-resolution';
const CUSTOM_RESOLUTION_KEY = 'nanokvm-usb-custom-resolution';
const VIDEO_SCALE_KEY = 'nanokvm-usb-video-scale';
const VIDEO_ROTATION_KEY = 'nanokvm-usb-video-rotation';
const IS_MENU_OPEN_KEY = 'nanokvm-is-menu-open';
const MOUSE_STYLE_KEY = 'nanokvm-usb-mouse-style';
const MOUSE_MODE_KEY = 'nanokvm-usb-mouse-mode';
const MOUSE_SCROLL_DIRECTION_KEY = 'nanokvm-usb-mouse-scroll-direction';
const MOUSE_SCROLL_INTERVAL_KEY = 'nanokvm-usb-mouse-scroll-interval';
const MOUSE_JIGGLER_MODE_KEY = 'nanokvm-usb-mouse-jiggler-mode';
const KEYBOARD_SHORTCUT_KEY = 'nanokvm-usb-keyboard-shortcut';
const TARGET_KEYBOARD_LAYOUT_KEY = 'nanokvm-usb-target-keyboard-layout';
const PASTE_SPEED_KEY = 'nanokvm-usb-paste-speed';
const MENU_ORIENTATION_KEY = 'nanokvm-usb-menu-orientation';
const SHOW_TOOLTIPS_KEY = 'nanokvm-usb-show-tooltips';
const MENU_CONFIG_KEY = 'nanokvm-usb-menu-config';

export function getLanguage() {
  return localStorage.getItem(LANGUAGE_KEY);
}

export function setLanguage(language: string) {
  localStorage.setItem(LANGUAGE_KEY, language);
}

export function setVideoDevice(id: string) {
  localStorage.setItem(VIDEO_DEVICE_ID_KEY, id);
}

export function getVideoDevice() {
  return localStorage.getItem(VIDEO_DEVICE_ID_KEY);
}

export function setVideoResolution(width: number, height: number) {
  localStorage.setItem(VIDEO_RESOLUTION_KEY, window.JSON.stringify({ width, height }));
}

export function getVideoResolution() {
  const resolution = localStorage.getItem(VIDEO_RESOLUTION_KEY);
  if (!resolution) return;
  return window.JSON.parse(resolution) as Resolution;
}

export function getCustomResolutions() {
  const resolution = localStorage.getItem(CUSTOM_RESOLUTION_KEY);
  if (!resolution) return;
  return window.JSON.parse(resolution) as Resolution[];
}

export function setCustomResolution(width: number, height: number) {
  const resolutions = getCustomResolutions();
  if (resolutions?.some((r) => r.width === width && r.height === height)) {
    return;
  }

  const data = resolutions ? [...resolutions, { width, height }] : [{ width, height }];
  localStorage.setItem(CUSTOM_RESOLUTION_KEY, window.JSON.stringify(data));
}

export function removeCustomResolutions() {
  localStorage.removeItem(CUSTOM_RESOLUTION_KEY);
}

export function getVideoScale(): number | null {
  const scale = localStorage.getItem(VIDEO_SCALE_KEY);
  if (scale && Number(scale)) {
    return Number(scale);
  }
  return null;
}

export function setVideoScale(scale: number): void {
  localStorage.setItem(VIDEO_SCALE_KEY, String(scale));
}

export function getVideoRotation(): Rotation | null {
  const rotation = localStorage.getItem(VIDEO_ROTATION_KEY);
  if (rotation) {
    const value = Number(rotation);
    if (value === 0 || value === 90 || value === 180 || value === 270) {
      return value as Rotation;
    }
  }
  return null;
}

export function setVideoRotation(rotation: Rotation): void {
  localStorage.setItem(VIDEO_ROTATION_KEY, String(rotation));
}

export function getIsMenuOpen(): boolean {
  const state = localStorage.getItem(IS_MENU_OPEN_KEY);
  if (!state) {
    return true;
  }
  return state === 'true';
}

export function setIsMenuOpen(isOpen: boolean) {
  localStorage.setItem(IS_MENU_OPEN_KEY, isOpen ? 'true' : 'false');
}

export function getMouseStyle() {
  return localStorage.getItem(MOUSE_STYLE_KEY);
}

export function setMouseStyle(mouse: string) {
  localStorage.setItem(MOUSE_STYLE_KEY, mouse);
}

export function getMouseMode() {
  return localStorage.getItem(MOUSE_MODE_KEY);
}

export function setMouseMode(mouse: string) {
  localStorage.setItem(MOUSE_MODE_KEY, mouse);
}

export function getMouseScrollDirection(): number | null {
  const direction = localStorage.getItem(MOUSE_SCROLL_DIRECTION_KEY);
  if (direction && Number(direction)) {
    return Number(direction);
  }
  return null;
}

export function setMouseScrollDirection(direction: number): void {
  localStorage.setItem(MOUSE_SCROLL_DIRECTION_KEY, String(direction));
}

export function getMouseScrollInterval(): number | null {
  const interval = localStorage.getItem(MOUSE_SCROLL_INTERVAL_KEY);
  if (interval && Number(interval)) {
    return Number(interval);
  }
  return null;
}

export function setMouseScrollInterval(interval: number): void {
  localStorage.setItem(MOUSE_SCROLL_INTERVAL_KEY, String(interval));
}

export function getShortcuts(): string | null {
  return localStorage.getItem(KEYBOARD_SHORTCUT_KEY);
}

export function setShortcuts(shortcuts: string): void {
  localStorage.setItem(KEYBOARD_SHORTCUT_KEY, shortcuts);
}

// One-time marker so the built-in shortcuts are seeded only on first run;
// once set, shortcuts the user deletes stay deleted.
const SHORTCUTS_SEEDED_KEY = 'nanokvm-usb-shortcuts-seeded';

export function getShortcutsSeeded(): boolean {
  return localStorage.getItem(SHORTCUTS_SEEDED_KEY) === 'true';
}

export function setShortcutsSeeded(seeded: boolean): void {
  localStorage.setItem(SHORTCUTS_SEEDED_KEY, seeded ? 'true' : 'false');
}

export function getMouseJigglerMode(): 'enable' | 'disable' {
  const jiggler = localStorage.getItem(MOUSE_JIGGLER_MODE_KEY);
  return jiggler && jiggler === 'enable' ? 'enable' : 'disable';
}

export function setMouseJigglerMode(jiggler: 'enable' | 'disable'): void {
  localStorage.setItem(MOUSE_JIGGLER_MODE_KEY, jiggler);
}

export function getTargetKeyboardLayout(): string {
  return localStorage.getItem(TARGET_KEYBOARD_LAYOUT_KEY) ?? 'us';
}

export function setTargetKeyboardLayout(layout: string): void {
  localStorage.setItem(TARGET_KEYBOARD_LAYOUT_KEY, layout);
}

// Paste speed in milliseconds (key down delay)
export function getPasteSpeed(): number {
  const speed = localStorage.getItem(PASTE_SPEED_KEY);
  if (speed) {
    const value = Number(speed);
    if (!isNaN(value) && value >= 1 && value <= 200) {
      return value;
    }
  }
  return 1; // Default to 1ms (fastest)
}

export function setPasteSpeed(speed: number): void {
  localStorage.setItem(PASTE_SPEED_KEY, String(speed));
}

export type MenuOrientation = 'horizontal' | 'vertical';

export function getMenuOrientation(): MenuOrientation {
  const orientation = localStorage.getItem(MENU_ORIENTATION_KEY);
  if (orientation === 'vertical') return 'vertical';
  return 'horizontal';
}

export function setMenuOrientation(orientation: MenuOrientation): void {
  localStorage.setItem(MENU_ORIENTATION_KEY, orientation);
}

export function getShowTooltips(): boolean {
  const value = localStorage.getItem(SHOW_TOOLTIPS_KEY);
  return value !== 'false'; // Default to true
}

export function setShowTooltips(show: boolean): void {
  localStorage.setItem(SHOW_TOOLTIPS_KEY, show ? 'true' : 'false');
}

export function getMenuConfig(): MenuConfig {
  const config = localStorage.getItem(MENU_CONFIG_KEY);
  if (config) {
    try {
      const parsed = JSON.parse(config) as MenuConfig;
      return validateMenuConfig(parsed);
    } catch {
      return DEFAULT_MENU_CONFIG;
    }
  }
  return DEFAULT_MENU_CONFIG;
}

export function setMenuConfig(config: MenuConfig): void {
  const validated = validateMenuConfig(config);
  localStorage.setItem(MENU_CONFIG_KEY, JSON.stringify(validated));
}

const RENDERING_MODE_KEY = 'nanokvm-usb-rendering-mode';

export type RenderingMode = 'auto' | 'pixelated';

export function getRenderingMode(): RenderingMode {
  const value = localStorage.getItem(RENDERING_MODE_KEY);
  if (value === 'auto' || value === 'pixelated') return value;
  return 'auto'; // Default to smooth
}

export function setRenderingMode(mode: RenderingMode): void {
  localStorage.setItem(RENDERING_MODE_KEY, mode);
}

const MENU_POSITION_KEY = 'nanokvm-usb-menu-position';

export function getMenuPosition(): { x: number; y: number } | null {
  const pos = localStorage.getItem(MENU_POSITION_KEY);
  if (!pos) return null;
  try {
    const parsed = JSON.parse(pos) as { x: number; y: number };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return parsed;
    }
  } catch { /* ignore */ }
  return null;
}

export function setMenuPosition(x: number, y: number): void {
  localStorage.setItem(MENU_POSITION_KEY, JSON.stringify({ x, y }));
}

const BAUD_RATE_KEY = 'nanokvm-usb-baud-rate';

export type BaudRateSetting = 'auto' | 9600 | 19200 | 38400 | 57600 | 115200;
const VALID_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const;

export function getBaudRate(): BaudRateSetting {
  const value = localStorage.getItem(BAUD_RATE_KEY);
  if (!value || value === 'auto') return 'auto';
  const num = Number(value);
  if ((VALID_BAUD_RATES as readonly number[]).includes(num)) return num as BaudRateSetting;
  return 'auto';
}

export function setBaudRate(rate: BaudRateSetting): void {
  localStorage.setItem(BAUD_RATE_KEY, String(rate));
}

const CAPTURE_MODE_KEY = 'nanokvm-usb-capture-mode';

export type CaptureMode = 'live' | 'pause' | '1s' | '5s' | '30s' | '1min' | '5min';

const VALID_CAPTURE_MODES: CaptureMode[] = ['live', 'pause', '1s', '5s', '30s', '1min', '5min'];

export function getCaptureMode(): CaptureMode {
  const value = localStorage.getItem(CAPTURE_MODE_KEY);
  // Only return stored value if user explicitly set it (not the old default 'pause')
  if (value && value !== 'pause' && VALID_CAPTURE_MODES.includes(value as CaptureMode)) {
    return value as CaptureMode;
  }
  // Clear any leftover 'pause' from earlier versions where it was the default
  if (value === 'pause') {
    localStorage.removeItem(CAPTURE_MODE_KEY);
  }
  return 'live';
}

export function setCaptureMode(mode: CaptureMode): void {
  localStorage.setItem(CAPTURE_MODE_KEY, mode);
}
