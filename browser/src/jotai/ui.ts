import { atom } from 'jotai';

import * as storage from '@/libs/storage';

// Atom for tooltip visibility
export const showTooltipsAtom = atom(storage.getShowTooltips());
