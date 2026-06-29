import { useState } from 'react';
import { Divider, Popover } from 'antd';
import { useAtom } from 'jotai';
import { CommandIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ScrollArea } from '@/components/ui/scroll-area';
import { shortcutsAtom } from '@/jotai/shortcuts.ts';
import type { Shortcut as ShortcutInterface } from '@/libs/shortcuts';

import { Recorder } from './recorder.tsx';
import { Shortcut } from './shortcut.tsx';

interface ShortcutsContentProps {
  onAction?: () => void;
}

// Content component for direct use in promoted items
export const ShortcutsContent = ({ onAction }: ShortcutsContentProps = {}) => {
  const [shortcuts, setShortcuts] = useAtom(shortcutsAtom);
  const [, setIsRecording] = useState(false);

  function addShortcut(shortcut: ShortcutInterface): void {
    setShortcuts([...shortcuts, shortcut]);
  }

  function delShortcut(id: string): void {
    setShortcuts(shortcuts.filter((s) => s.id !== id));
  }

  function updateShortcut(updated: ShortcutInterface): void {
    setShortcuts(shortcuts.map((s) => (s.id === updated.id ? updated : s)));
  }

  return (
    <ScrollArea className="max-w-[400px] [&>[data-radix-scroll-area-viewport]]:max-h-[350px]">
      {shortcuts.map((shortcut) => (
        <Shortcut key={shortcut.id} shortcut={shortcut} onAction={onAction} />
      ))}
      <Divider style={{ margin: '5px 0 5px 0' }} />
      <Recorder
        shortcuts={shortcuts}
        addShortcut={addShortcut}
        delShortcut={delShortcut}
        updateShortcut={updateShortcut}
        setIsRecording={setIsRecording}
      />
    </ScrollArea>
  );
};

export const Shortcuts = () => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [isRecording] = useState(false);

  function handleOpenChange(open: boolean): void {
    if (open) {
      setIsOpen(true);
      return;
    }
    if (isRecording) {
      return;
    }
    setIsOpen(false);
  }
  
  const closeMenu = () => setIsOpen(false);

  return (
    <Popover
      content={<ShortcutsContent onAction={closeMenu} />}
      trigger="hover"
      placement="rightTop"
      align={{ offset: [14, 0] }}
      open={isOpen}
      onOpenChange={handleOpenChange}
      arrow={false}
    >
      <div className="flex h-[32px] cursor-pointer items-center space-x-2 rounded px-3 text-neutral-300 hover:bg-neutral-700/50">
        <CommandIcon size={16} />
        <span>{t('keyboard.shortcut.title')}</span>
      </div>
    </Popover>
  );
};
