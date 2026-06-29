import { atom } from 'jotai';

import { loadShortcuts, saveShortcuts, type Shortcut } from '@/libs/shortcuts';

// Shared shortcut list. Both the shortcuts management UI and the menu bar
// (which renders promoted shortcuts as buttons) read from this atom, so
// promoting/deleting updates the menu live. Writes persist to storage.
const baseShortcutsAtom = atom<Shortcut[]>(loadShortcuts());

export const shortcutsAtom = atom(
  (get) => get(baseShortcutsAtom),
  (_get, set, next: Shortcut[]) => {
    set(baseShortcutsAtom, next);
    saveShortcuts(next);
  }
);
