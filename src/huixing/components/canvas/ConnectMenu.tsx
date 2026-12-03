/**
 * ConnectMenu — simplified menu that appears when dragging from a node handle
 * to empty canvas. Lets the user pick what type of node to create.
 *
 * When dragging to another node handle, a default edge is created immediately
 * without showing this menu.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { Node } from '@xyflow/react';
import {
  Clapperboard,
  Image,
  Video,
  PenSquare,
  Type,
  AudioLines,
  X,
} from 'lucide-react';
import { getConnectMenuOptions, type ConnectMenuOption } from './connectHelpers';

// ── Icon map ──

const ICON_MAP: Record<string, React.ComponentType<{ size?: number }>> = {
  Clapperboard,
  Image,
  Video,
  PenSquare,
  Type,
  AudioLines,
};

function OptionIcon({ icon, size = 16 }: { icon: string; size?: number }) {
  const Icon = ICON_MAP[icon];
  if (Icon) return <Icon size={size} />;
  return <Clapperboard size={size} />;
}

// ── Props ──

interface ConnectMenuProps {
  sourceNodeIds: string[];
  position: { x: number; y: number };
  nodes: Node[];
  onSelect: (option: ConnectMenuOption) => void;
  onClose: () => void;
}

// ── Component ──

export default function ConnectMenu({
  sourceNodeIds,
  position,
  nodes,
  onSelect,
  onClose,
}: ConnectMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  const sourceNodeTypes = useMemo(
    () =>
      sourceNodeIds
        .map((sourceNodeId) => nodes.find((node) => node.id === sourceNodeId))
        .map((node) => {
          const dataType = (node?.data as Record<string, unknown> | undefined)?.type;
          return typeof dataType === 'string' ? dataType : node?.type;
        })
        .filter(Boolean) as string[],
    [sourceNodeIds, nodes],
  );

  // Get menu options (only create options since we're dropping on empty canvas)
  const options = useMemo(
    () => {
      const seen = new Set<string>();
      return sourceNodeTypes
        .flatMap((type) => getConnectMenuOptions(type, false))
        .filter((option) => option.createsNode && !seen.has(option.id) && seen.add(option.id));
    },
    [sourceNodeTypes],
  );

  // ── Close on outside click / Escape ──
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as globalThis.Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const timer = setTimeout(() => {
      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleKeyDown);
    }, 0);
    // Clear dragConnStartRef in CanvasView on close (via onClose)
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // ── Viewport boundary detection ──
  const menuWidth = 208;
  const menuHeight = Math.min(options.length * 44 + 8, 420);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let x = Number.isFinite(position.x) ? position.x : 16;
  let y = Number.isFinite(position.y) ? position.y : 16;
  if (x + menuWidth > vw - 16) x = vw - menuWidth - 16;
  if (x < 16) x = 16;
  if (y + menuHeight > vh - 16) y = vh - menuHeight - 16;
  if (y < 16) y = 16;

  if (options.length === 0) return null;

  return (
    <div
      ref={menuRef}
      className="fixed z-[100] pointer-events-auto"
      style={{ left: x, top: y }}
    >
      <div
        className="canvas-overlay-panel canvas-connect-menu relative max-h-[min(70vh,420px)] overflow-y-auto"
        style={{
          width: `${menuWidth}px`,
          maxWidth: 'calc(100vw - 32px)',
        }}
      >
        <button
          aria-label="关闭创建菜单"
          onPointerDown={(e) => { e.stopPropagation(); onClose(); }}
          className="absolute right-1.5 top-1.5 z-10 rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)]"
        >
          <X size={12} />
        </button>

        {/* Create options */}
        {options.map((opt) => (
          <button
            key={opt.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onSelect(opt)}
            className="canvas-connect-menu-option w-full flex items-center gap-2 px-2.5 py-2 text-left text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] transition cursor-pointer"
          >
            <span className="canvas-connect-menu-icon shrink-0 w-6 h-6 flex items-center justify-center">
              <OptionIcon icon={opt.icon} />
            </span>
            <span className="min-w-0 overflow-visible whitespace-nowrap">
              <span className="block pr-6 font-medium text-[var(--color-workspace-text)]">{opt.label}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
