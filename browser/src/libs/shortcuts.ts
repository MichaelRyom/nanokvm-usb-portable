// Shared keyboard-shortcut model and helpers.
//
// A shortcut is a set of keys sent to the Target device as a combo (e.g.
// Ctrl+Alt+Del). Shortcuts live in a single user-managed list: every entry can
// be edited, deleted, and optionally "promoted" to its own button in the menu
// bar or a dedicated shortcuts submenu.

import { device } from '@/libs/device';
import { KeyboardReport } from '@/libs/keyboard/keyboard.ts';
import * as storage from '@/libs/storage';

export interface KeyInfo {
  code: string;
  label: string;
}

// Where a promoted shortcut appears in the UI.
export type PromoteTarget = 'menu' | 'submenu';

export interface Shortcut {
  id: string;
  keys: KeyInfo[];
  // When true, the shortcut is shown as its own button (in the menu bar or the
  // shortcuts submenu, per `promoteTarget`).
  promoted?: boolean;
  promoteTarget?: PromoteTarget;
}

// Built-in shortcuts seeded on first run. After seeding they behave like any
// other entry — the user can edit, delete, or promote them.
const BUILTIN_SHORTCUTS: Omit<Shortcut, 'id'>[] = [
  {
    keys: [
      { code: 'MetaLeft', label: 'Win' },
      { code: 'Tab', label: 'Tab' }
    ]
  },
  {
    keys: [
      { code: 'ControlLeft', label: 'Ctrl' },
      { code: 'AltLeft', label: 'Alt' },
      { code: 'Delete', label: 'Del' }
    ]
  },
  {
    // Was previously a fixed "app shortcut" reference; now a normal, deletable
    // entry that sends the combo to the Target. The global Ctrl+Shift+Insert
    // keyboard hotkey (paste-with-preview) is handled separately in App.tsx.
    keys: [
      { code: 'ControlLeft', label: 'Ctrl' },
      { code: 'ShiftLeft', label: 'Shift' },
      { code: 'Insert', label: 'Ins' }
    ]
  }
];

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  // Fallback id — uniqueness only needs to hold within one shortcut list.
  return `s_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`;
}

// Compare two shortcuts by their key codes (order-sensitive), so seeding can
// avoid duplicating a built-in the user already created.
function sameCombo(a: Pick<Shortcut, 'keys'>, b: Pick<Shortcut, 'keys'>): boolean {
  if (a.keys.length !== b.keys.length) return false;
  return a.keys.every((k, i) => k.code === b.keys[i].code);
}

// Normalize a possibly-legacy stored entry (older versions stored `{ keys }`
// with no id) into a full Shortcut.
function normalize(raw: unknown): Shortcut | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<Shortcut>;
  if (!Array.isArray(obj.keys) || obj.keys.length === 0) return null;
  const keys = obj.keys.filter(
    (k): k is KeyInfo => !!k && typeof k.code === 'string' && typeof k.label === 'string'
  );
  if (keys.length === 0) return null;
  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : newId(),
    keys,
    promoted: obj.promoted === true,
    promoteTarget: obj.promoteTarget === 'submenu' ? 'submenu' : 'menu'
  };
}

// Load shortcuts from storage, seeding the built-ins once. Migration-safe:
//  - brand new users (no stored value) get the three built-ins;
//  - existing users keep their custom list, with built-ins prepended once
//    (skipping any combo they already have);
//  - after the one-time seed, deleted built-ins stay deleted.
export function loadShortcuts(): Shortcut[] {
  const raw = storage.getShortcuts();
  let list: Shortcut[] = [];
  let changed = false;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        // Persist again if normalization had to add ids to legacy entries.
        changed = parsed.some((e) => !e || typeof (e as Shortcut).id !== 'string');
        list = parsed.map(normalize).filter((s): s is Shortcut => s !== null);
      }
    } catch {
      list = [];
    }
  }

  if (!storage.getShortcutsSeeded()) {
    const builtins = BUILTIN_SHORTCUTS.filter(
      (b) => !list.some((s) => sameCombo(s, b))
    ).map((b) => ({ ...b, id: newId(), promoteTarget: 'menu' as const }));
    list = [...builtins, ...list];
    storage.setShortcutsSeeded(true);
    changed = true;
  }

  if (changed) {
    saveShortcuts(list);
  }
  return list;
}

export function saveShortcuts(list: Shortcut[]): void {
  storage.setShortcuts(JSON.stringify(list));
}

// Build a new, non-promoted shortcut from recorded keys.
export function createShortcut(keys: KeyInfo[]): Shortcut {
  return { id: newId(), keys, promoted: false, promoteTarget: 'menu' };
}

// Human-readable representation of the combo, e.g. "Ctrl+Shift+Ins".
export function comboLabel(shortcut: Shortcut): string {
  return shortcut.keys.map((k) => k.label).join('+');
}

// Send the shortcut's key combo to the Target device.
export async function sendShortcut(shortcut: Shortcut): Promise<void> {
  const keyboard = new KeyboardReport();

  for (const key of shortcut.keys) {
    const report = keyboard.keyDown(key.code);
    await device.sendKeyboardData(report);
  }

  const report = keyboard.reset();
  await device.sendKeyboardData(report);
}
