import React, { useEffect, useRef } from 'react';

export interface ContextMenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export interface NodeContextMenuProps {
  position: { x: number; y: number };
  items: ContextMenuItem[];
  onClose: () => void;
  menuId?: string;
}

/**
 * NodeContextMenu - 节点内的补充操作菜单。
 * 与画布级菜单使用同一套无标题、无装饰的极简视觉。
 */
export const NodeContextMenu: React.FC<NodeContextMenuProps> = ({
  position,
  items,
  onClose,
  menuId = 'node-menu',
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOtherMenuOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ menuId?: string }>).detail;
      if (detail?.menuId && detail.menuId !== menuId) {
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu && !event.composedPath().includes(menu)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('canvas:nodeMenuOpen', onOtherMenuOpen);
    window.dispatchEvent(new CustomEvent('canvas:nodeMenuOpen', { detail: { menuId } }));
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('canvas:nodeMenuOpen', onOtherMenuOpen);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuId, onClose]);

  // Viewport boundary clamping
  const menuWidth = 160;
  const menuHeight = items.length * 36 + 12;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let adjustedX = position.x;
  let adjustedY = position.y;

  if (adjustedX + menuWidth > viewportWidth - 8) {
    adjustedX = viewportWidth - menuWidth - 8;
  }
  if (adjustedX < 8) {
    adjustedX = 8;
  }
  if (adjustedY + menuHeight > viewportHeight - 8) {
    adjustedY = viewportHeight - menuHeight - 8;
  }
  if (adjustedY < 8) {
    adjustedY = 8;
  }

  return (
    <div
      ref={menuRef}
      data-node-menu={menuId}
      className="canvas-context-menu fixed z-50"
      role="menu"
      style={{ left: adjustedX, top: adjustedY }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {items.map((item, index) => (
        <button
          key={index}
          type="button"
          role="menuitem"
          className={`canvas-context-menu-item ${
            item.disabled
              ? 'is-disabled'
              : item.danger
                ? 'is-danger'
                : ''
          }`}
          disabled={item.disabled}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            if (!item.disabled) {
              item.onClick();
              onClose();
            }
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
};
