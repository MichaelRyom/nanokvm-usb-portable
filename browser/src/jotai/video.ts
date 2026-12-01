import { atom } from 'jotai';

import * as storage from '@/libs/storage';

// Atom for video rendering mode
export const renderingModeAtom = atom(storage.getRenderingMode());
