import React, { useEffect, useRef } from 'react';
import {
  AudioLines,
  Clapperboard,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileText,
  Image,
  LayoutGrid,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type { ContextMenuPosition, CanvasNodeType } from '../../types';
import { StudioLensIcon } from '../icons/WorkspaceIcons';

export type CanvasContextMenuMode = 'canvas' | 'node';
export type CanvasContextMenuAction = 'copy' | 'duplicate' | 'paste' | 'delete' | 'organize';

interface CanvasContextMenuProps {
  position: ContextMenuPosition;
  onClose: () => void;
  onCreateNode: (type: CanvasNodeType, position: { x: number; y: number }, parentId?: string) => void;
  onAction?: (action: CanvasContextMenuAction) => void;
  mode?: CanvasContextMenuMode;
  hasSelectedNodes?: boolean;
  hasClipboard?: boolean;
  parentId?: string;
}

interface MenuSection {
  label: string;
  items: { label: string; type: MenuNodeType }[];
}

type MenuNodeType = 'storyboardTableNode' | 'imageNode' | 'videoNode' | 'audioNode' | 'textNode';

const menuSections: MenuSection[] = [
  {
    label: '媒体元素',
    items: [
      { label: '分镜脚本', type: 'storyboardTableNode' },
      { label: '图片', type: 'imageNode' },
      { label: '视频', type: 'videoNode' },
      { label: '音频', type: 'audioNode' },
      { label: '文本', type: 'textNode' },
    ],
  },
];

const menuIcons: Record<MenuNodeType, typeof Clapperboard> = {
  storyboardTableNode: Clapperboard,
  imageNode: Image,
  videoNode: Video,
  audioNode: AudioLines,
  textNode: FileText,
} as const;

export const CanvasContextMenu: React.FC<CanvasContextMenuProps> = ({
  position,
  onClose,
  onCreateNode,
  onAction,
  mode = 'canvas',
  hasSelectedNodes = false,
  hasClipboard = false,
  parentId,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = 'canvas-context-menu';

  useEffect(() => {
    const onOtherMenuOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ menuId?: string }>).detail;
      if (detail?.menuId && detail.menuId !== menuId) onClose();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (menuRef.current && !event.composedPath().includes(menuRef.current)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('canvas:nodeMenuOpen', onOtherMenuOpen);
    window.dispatchEvent(new CustomEvent('canvas:nodeMenuOpen', { detail: { menuId } }));
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('canvas:nodeMenuOpen', onOtherMenuOpen);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // ── Viewport boundary clamping ──
  const menuWidth = mode === 'node' ? 184 : 208;
  const menuHeight = mode === 'node' ? 188 : 430;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  let adjustedX = Number.isFinite(position.x) ? position.x : 8;
  let adjustedY = Number.isFinite(position.y) ? position.y : 8;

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

  const handleAction = (action: CanvasContextMenuAction) => {
    onAction?.(action);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      className="canvas-context-menu fixed z-50"
      role="menu"
      aria-label={mode === 'node' ? '节点操作' : '画布操作'}
      style={{ left: adjustedX, top: adjustedY }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {mode === 'canvas' ? (
        <>
          {menuSections.map((section, si) => (
            <div key={section.label}>
              {si > 0 && <div className="canvas-context-menu-divider" />}
              {section.items.map((item) => (
                <button
                  key={item.type}
                  className="canvas-context-menu-item"
                  role="menuitem"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    if (parentId) {
                      onCreateNode(item.type, { x: position.x, y: position.y }, parentId);
                    } else {
                      onCreateNode(item.type, { x: position.x, y: position.y });
                    }
                    onClose();
                  }}
                >
                  {React.createElement(menuIcons[item.type], { size: 16, strokeWidth: 1.8 })}
                  {item.label}
                </button>
              ))}
            </div>
          ))}

          <div className="canvas-context-menu-divider" />
          <button
            className="canvas-context-menu-item"
            role="menuitem"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              window.dispatchEvent(new CustomEvent('canvas:openAssetPanel', {
                detail: { mode: 'upload' },
              }));
              onClose();
            }}
          >
            <Upload size={16} strokeWidth={1.75} />
            上传
          </button>
          <button
            className="canvas-context-menu-item"
            role="menuitem"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              window.dispatchEvent(new CustomEvent('canvas:openAssetPanel', {
                detail: { mode: 'select' },
              }));
              onClose();
            }}
          >
            <StudioLensIcon size={17} />
            从素材库选择
          </button>

          <div className="canvas-context-menu-divider" />
        </>
      ) : null}

      {mode === 'canvas' && (
        <ContextMenuAction
          icon={LayoutGrid}
          label="整理选中节点"
          disabled={!hasSelectedNodes}
          onClick={() => {
            handleAction('organize');
          }}
        />
      )}

      <ContextMenuAction
        icon={Copy}
        label="复制节点"
        disabled={!hasSelectedNodes}
        onClick={() => handleAction('copy')}
      />
      {mode === 'node' && (
        <ContextMenuAction
          icon={CopyPlus}
          label="创建副本"
          disabled={!hasSelectedNodes}
          onClick={() => handleAction('duplicate')}
        />
      )}
      <ContextMenuAction
        icon={ClipboardPaste}
        label="粘贴"
        disabled={!hasClipboard}
        onClick={() => handleAction('paste')}
      />
      <div className="canvas-context-menu-divider" />
      <ContextMenuAction
        icon={Trash2}
        label="删除节点"
        disabled={!hasSelectedNodes}
        danger
        onClick={() => handleAction('delete')}
      />
    </div>
  );
};

function ContextMenuAction({
  icon: Icon,
  label,
  disabled = false,
  danger = false,
  onClick,
}: {
  icon: typeof Copy;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`canvas-context-menu-item${disabled ? ' is-disabled' : ''}${danger ? ' is-danger' : ''}`}
      role="menuitem"
      type="button"
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      <Icon size={16} strokeWidth={1.8} />
      {label}
    </button>
  );
}
