import { useState } from 'react';
import { Popover } from 'antd';
import { CommandIcon } from 'lucide-react';

import { MenuTooltip } from '../../menu-tooltip';
import { comboLabel, sendShortcut, type Shortcut as ShortcutInterface } from '@/libs/shortcuts';

import { Shortcut } from './shortcut.tsx';

// A single promoted shortcut rendered directly in the menu bar. In horizontal
// mode it shows the key combo as text (e.g. "Ctrl+Shift+Ins"); in the narrow
// vertical bar it collapses to an icon with the combo in a tooltip.
export const PromotedShortcutButton = ({
  shortcut,
  isVertical
}: {
  shortcut: ShortcutInterface;
  isVertical: boolean;
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const combo = comboLabel(shortcut);

  async function handleClick(): Promise<void> {
    if (isLoading) return;
    setIsLoading(true);
    try {
      await sendShortcut(shortcut);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <MenuTooltip title={combo}>
      {isVertical ? (
        <div
          className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/70 hover:text-white"
          onClick={handleClick}
        >
          <CommandIcon size={16} />
        </div>
      ) : (
        <div
          className="flex h-[28px] cursor-pointer items-center whitespace-nowrap rounded px-2 text-xs text-neutral-300 hover:bg-neutral-700/70 hover:text-white"
          onClick={handleClick}
        >
          {combo}
        </div>
      )}
    </MenuTooltip>
  );
};

// A single menu-bar button that groups every shortcut promoted to the submenu.
export const PromotedShortcutsSubmenu = ({
  shortcuts
}: {
  shortcuts: ShortcutInterface[];
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const content = (
    <div className="flex flex-col space-y-0.5">
      {shortcuts.map((shortcut) => (
        <Shortcut key={shortcut.id} shortcut={shortcut} onAction={() => setIsOpen(false)} />
      ))}
    </div>
  );

  return (
    <MenuTooltip title="Shortcuts">
      <Popover
        content={content}
        placement="bottomLeft"
        trigger="click"
        arrow={false}
        open={isOpen}
        onOpenChange={setIsOpen}
      >
        <div className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-300 hover:bg-neutral-700/70 hover:text-white">
          <CommandIcon size={18} />
        </div>
      </Popover>
    </MenuTooltip>
  );
};
