import { useCallback, useEffect, useRef, useState } from 'react';
import { Divider } from 'antd';
import clsx from 'clsx';
import { useAtomValue } from 'jotai';
import { ChevronRightIcon, GripVerticalIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import Draggable from 'react-draggable';

import { menuConfigAtom, serialStateAtom } from '@/jotai/device.ts';
import { shortcutsAtom } from '@/jotai/shortcuts.ts';
import { type MenuItemId, type SubMenuItemId, SERIAL_REQUIRED_ITEMS, isSubMenuItem, getSubMenuItemMeta } from '@/libs/menu-config';
import * as analytics from '@/libs/analytics';
import { comboLabel } from '@/libs/shortcuts';
import * as storage from '@/libs/storage';

import { PromotedShortcutButton, PromotedShortcutsSubmenu } from './keyboard/shortcuts/promoted';

import { Audio } from './audio';
import { Fullscreen } from './fullscreen';
import { Keyboard } from './keyboard';
import { Mouse } from './mouse';
import { PromotedSubMenuItem } from './promoted-items';
import { Recorder } from './recorder';
import { Reset } from './reset';
import { Screenshot } from './screenshot';
import { SerialPort } from './serial-port';
import { Settings } from './settings';
import { Video } from './video';

// Map menu item IDs to their components
const MENU_COMPONENTS: Record<MenuItemId, React.FC> = {
  video: Video,
  audio: Audio,
  serialPort: SerialPort,
  keyboard: Keyboard,
  mouse: Mouse,
  recorder: Recorder,
  screenshot: Screenshot,
  reset: Reset,
  settings: Settings,
  fullscreen: Fullscreen,
};

export const Menu = () => {
  const serialState = useAtomValue(serialStateAtom);
  const menuConfig = useAtomValue(menuConfigAtom);
  const shortcuts = useAtomValue(shortcutsAtom);

  const [isMenuOpen, setIsMenuOpen] = useState(true);
  const [isVertical, setIsVertical] = useState(storage.getMenuOrientation() === 'vertical');
  const [menuBounds, setMenuBounds] = useState({ left: 0, right: 0, top: 0, bottom: 0 });
  const [dragPosition, setDragPosition] = useState({ x: 0, y: 0 });

  const nodeRef = useRef<HTMLDivElement | null>(null);
  const orientationChangeRef = useRef(false);
  // Saved grip position from horizontal mode, restored when rotating back
  const savedHorizontalPosRef = useRef<{ x: number; y: number } | null>(null);
  // Store position as ratio (0-1) of available space so it scales with window size
  const posRatioRef = useRef<{ x: number; y: number } | (() => { x: number; y: number })>(() => {
    const saved = storage.getMenuPosition();
    return saved ?? { x: 0, y: 0 };
  });

  const handleResize = useCallback(() => {
    if (!nodeRef.current) return;

    const elementRect = nodeRef.current.getBoundingClientRect();

    // Menu starts at left: 10px, top: 10px
    // Bounds are relative to starting position
    const maxX = window.innerWidth - elementRect.width - 10;
    const maxY = window.innerHeight - elementRect.height - 10;

    setMenuBounds({
      left: -10, // Can't go past left edge
      top: -10,  // Can't go past top edge
      right: maxX,
      bottom: maxY
    });

    if (orientationChangeRef.current) {
      // Orientation toggle: position was already set in toggleOrientation(),
      // just clamp to new bounds and update ratio.
      orientationChangeRef.current = false;
      setDragPosition(prev => {
        const x = Math.max(-10, Math.min(prev.x, maxX));
        const y = Math.max(-10, Math.min(prev.y, maxY));
        const rangeX = maxX + 10;
        const rangeY = maxY + 10;
        posRatioRef.current = {
          x: rangeX > 0 ? (x + 10) / rangeX : 0,
          y: rangeY > 0 ? (y + 10) / rangeY : 0
        };
        storage.setMenuPosition(
          rangeX > 0 ? (x + 10) / rangeX : 0,
          rangeY > 0 ? (y + 10) / rangeY : 0
        );
        return { x, y };
      });
    } else {
      // Window resize: reposition from stored ratio
      const ratio = typeof posRatioRef.current === 'function' ? posRatioRef.current() : posRatioRef.current;
      const newX = Math.max(-10, Math.min(ratio.x * (maxX + 10) - 10, maxX));
      const newY = Math.max(-10, Math.min(ratio.y * (maxY + 10) - 10, maxY));
      setDragPosition({ x: newX, y: newY });
    }
  }, []);

  useEffect(() => {
    const isOpen = storage.getIsMenuOpen();
    setIsMenuOpen(isOpen);

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [handleResize]);

  useEffect(() => {
    handleResize();
  }, [isMenuOpen, serialState, isVertical, menuConfig, shortcuts, handleResize]);

  // Filter visible items based on serial connection state
  const visibleItems = menuConfig.visibleItems.filter((itemId) => {
    // Check if it's a promoted submenu item
    if (isSubMenuItem(itemId)) {
      const meta = getSubMenuItemMeta(itemId);
      if (meta?.requiresSerial && serialState !== 'connected') {
        return false;
      }
      return true;
    }
    // If main menu item requires serial and we're not connected, hide it
    if (SERIAL_REQUIRED_ITEMS.includes(itemId as MenuItemId) && serialState !== 'connected') {
      return false;
    }
    return true;
  });

  // Promoted shortcuts become buttons in the menu bar. Sending a shortcut needs
  // a serial connection, so only show them when connected.
  const promotedShortcuts = serialState === 'connected' ? shortcuts.filter((s) => s.promoted) : [];
  const promotedMenuShortcuts = promotedShortcuts.filter((s) => (s.promoteTarget ?? 'menu') === 'menu');
  const promotedSubmenuShortcuts = promotedShortcuts.filter((s) => s.promoteTarget === 'submenu');

  // Record a feature click. The menubar uses a single delegated handler
  // (below) and attributes the click to the nearest [data-track] wrapper,
  // so we don't have to instrument every individual menu component.
  const handleMenubarClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement | null)?.closest?.('[data-track]');
    const id = el?.getAttribute('data-track');
    if (id) analytics.track(id);
  };

  // Render a menu item by ID (either main menu or promoted submenu item).
  // Each item is wrapped in a flex passthrough carrying its `data-track` id so
  // the delegated handler above can count usage per feature.
  const renderMenuItem = (itemId: MenuItemId | SubMenuItemId) => {
    let node: React.ReactNode;
    if (isSubMenuItem(itemId)) {
      node = <PromotedSubMenuItem itemId={itemId} />;
    } else {
      const Component = MENU_COMPONENTS[itemId as MenuItemId];
      if (!Component) return null;
      node = <Component />;
    }
    return (
      <span key={itemId} data-track={itemId} className="flex">
        {node}
      </span>
    );
  };

  function toggleMenu() {
    const isOpen = !isMenuOpen;

    setIsMenuOpen(isOpen);
    storage.setIsMenuOpen(isOpen);
  }

  function toggleOrientation() {
    orientationChangeRef.current = true;
    const newIsVertical = !isVertical;

    if (nodeRef.current) {
      const rect = nodeRef.current.getBoundingClientRect();

      if (newIsVertical) {
        // Horizontal → Vertical:
        // 1. Save current position for restoration later
        // 2. Left side: keep grip x. Right side: anchor right edge
        // 3. Shift y toward nearest edge (top or bottom)
        savedHorizontalPosRef.current = { ...dragPosition };

        const menuCenterX = rect.left + rect.width / 2;
        const menuCenterY = rect.top + rect.height / 2;
        const nearRight = menuCenterX > window.innerWidth / 2;
        const nearBottom = menuCenterY > window.innerHeight / 2;

        setDragPosition(prev => {
          let x = prev.x;
          let y = prev.y;

          if (nearRight) {
            // Anchor right edge: shift x so right edge stays in place
            x += rect.width - rect.height; // old_width - new_width (height ≈ new width)
          }

          if (nearBottom) {
            // Anchor bottom edge: shift up so bottom stays roughly in place
            y -= (rect.width - rect.height); // width becomes new height
          }

          return { x, y };
        });
      } else {
        // Vertical → Horizontal:
        // Restore saved horizontal grip position
        if (savedHorizontalPosRef.current) {
          setDragPosition(savedHorizontalPosRef.current);
          savedHorizontalPosRef.current = null;
        }
      }
    }

    setIsVertical(newIsVertical);
    storage.setMenuOrientation(newIsVertical ? 'vertical' : 'horizontal');
  }

  return (
    // Full-viewport wrapper with no transform of its own. The draggable menu is
    // positioned `absolute` inside it, so react-draggable's `transform` never
    // sits on a `position: fixed` element. A fixed+transform element gets its
    // own composited layer that Chromium (notably on Windows) fails to paint in
    // the top layer when entering fullscreen — which made the menu vanish.
    // pointer-events-none keeps this overlay from blocking the KVM canvas.
    <div className="pointer-events-none fixed inset-0 z-[1000]">
    <Draggable
      nodeRef={nodeRef}
      bounds={menuBounds}
      handle="strong"
      position={dragPosition}
      onDrag={(_, data) => {
        setDragPosition({ x: data.x, y: data.y });
        // Clear saved horizontal position — user moved the menu manually
        savedHorizontalPosRef.current = null;
        // Store as ratio of available space
        const rangeX = menuBounds.right + 10; // total available range (from -10 to right)
        const rangeY = menuBounds.bottom + 10;
        const ratioX = rangeX > 0 ? (data.x + 10) / rangeX : 0;
        const ratioY = rangeY > 0 ? (data.y + 10) / rangeY : 0;
        posRatioRef.current = { x: ratioX, y: ratioY };
        storage.setMenuPosition(ratioX, ratioY);
      }}
    >
      <div
        ref={nodeRef}
        // will-change/backface-visibility keep react-draggable's transform layer
        // permanently rasterized. Without it, Chromium on Windows discards the
        // static overlay layer over the continuously-repainting fullscreen video,
        // so the menu turns invisible until a click forces a repaint.
        className="pointer-events-auto absolute left-[10px] top-[10px] will-change-transform [backface-visibility:hidden]"
      >
        {/* Menubar */}
        <div className="sticky top-[10px] flex w-full justify-start">
          <div
            onClickCapture={handleMenubarClick}
            className={clsx(
              'items-center justify-between rounded bg-neutral-800/70 px-2',
              isMenuOpen ? 'flex' : 'hidden',
              isVertical ? 'flex-col space-y-1.5 py-2 w-[34px]' : 'flex-row space-x-1.5 h-[34px]'
            )}
          >
            <strong>
              <div className="flex h-[28px] w-[28px] cursor-move select-none items-center justify-center text-neutral-400">
                <GripVerticalIcon size={18} className={isVertical ? 'rotate-90' : ''} />
              </div>
            </strong>
            <Divider type={isVertical ? 'horizontal' : 'vertical'} className={isVertical ? 'my-0 w-full' : ''} />

            {visibleItems.map((itemId) => renderMenuItem(itemId))}

            {promotedMenuShortcuts.map((shortcut) => (
              <span key={shortcut.id} data-track={`shortcut:${comboLabel(shortcut)}`} className="flex">
                <PromotedShortcutButton shortcut={shortcut} isVertical={isVertical} />
              </span>
            ))}
            {promotedSubmenuShortcuts.length > 0 && (
              <span data-track="shortcut:submenu" className="flex">
                <PromotedShortcutsSubmenu shortcuts={promotedSubmenuShortcuts} />
              </span>
            )}

            <div
              className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-neutral-400 hover:bg-neutral-700/70 hover:text-white"
              onClick={toggleOrientation}
              title={isVertical ? 'Switch to horizontal' : 'Switch to vertical'}
            >
              <RotateCcwIcon size={16} />
            </div>
            <div
              className="flex h-[28px] w-[28px] cursor-pointer items-center justify-center rounded text-white hover:bg-neutral-700/70"
              onClick={toggleMenu}
            >
              <XIcon size={18} />
            </div>
          </div>

          {/* Menubar expand button */}
          {!isMenuOpen && (
            <div className={clsx(
              'flex items-center rounded-lg bg-neutral-800/50 p-1',
              isVertical ? 'flex-col' : 'flex-row'
            )}>
              <strong>
                <div className="flex size-[26px] cursor-move select-none items-center justify-center text-neutral-400">
                  <GripVerticalIcon size={18} className={isVertical ? 'rotate-90' : ''} />
                </div>
              </strong>
              <Divider type={isVertical ? 'horizontal' : 'vertical'} style={{ margin: isVertical ? '4px 0' : '0 4px' }} />
              <div
                className="flex size-[26px] cursor-pointer items-center justify-center rounded text-neutral-400 hover:bg-neutral-700/70 hover:text-white"
                onClick={toggleMenu}
              >
                <ChevronRightIcon size={18} className={isVertical ? 'rotate-90' : ''} />
              </div>
            </div>
          )}
        </div>
      </div>
    </Draggable>
    </div>
  );
};
