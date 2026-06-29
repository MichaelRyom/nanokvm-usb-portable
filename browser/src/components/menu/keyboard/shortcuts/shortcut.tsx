import { useState } from 'react';

import { Kbd, KbdGroup } from '@/components/ui/kbd.tsx';
import { sendShortcut, type Shortcut as ShortcutInterface } from '@/libs/shortcuts';

type ShortcutProps = {
  shortcut: ShortcutInterface;
  onAction?: () => void;
};

export const Shortcut = ({ shortcut, onAction }: ShortcutProps) => {
  const [isLoading, setIsLoading] = useState(false);

  async function handleClick(): Promise<void> {
    if (isLoading) return;
    setIsLoading(true);

    try {
      await sendShortcut(shortcut);
      onAction?.();
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div
      className="flex h-[32px] w-full cursor-pointer items-center space-x-1 rounded px-3 hover:bg-neutral-700/30"
      onClick={handleClick}
    >
      {shortcut.keys.map((key, index) => (
        <KbdGroup key={index}>
          <Kbd>{key.label}</Kbd>
        </KbdGroup>
      ))}
    </div>
  );
};
