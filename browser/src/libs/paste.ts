import { atom } from 'jotai';

// Paste state atom
export const pasteStateAtom = atom<{
  isOpen: boolean;
  text: string;
  layoutId: string;
  isPasting: boolean;
  progress: number;
  currentChar: number;
  totalChars: number;
}>({
  isOpen: false,
  text: '',
  layoutId: 'auto',
  isPasting: false,
  progress: 0,
  currentChar: 0,
  totalChars: 0
});

// Request to show paste dialog
export function requestPaste(text: string, layoutId: string, setState: (state: any) => void) {
  setState({
    isOpen: true,
    text,
    layoutId,
    isPasting: false,
    progress: 0,
    currentChar: 0,
    totalChars: text.length
  });
}
