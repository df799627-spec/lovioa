import React, { useRef, useEffect, useCallback } from 'react';

// ── Types ──────────────────────────────────────────────────────────
export interface ContentPopoverProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Reference to the trigger button element for positioning */
  triggerRef?: React.RefObject<HTMLElement | null>;
  /** Container element for boundary detection */
  containerRef?: React.RefObject<HTMLElement | null>;
}

// ── Component ──────────────────────────────────────────────────────
const ContentPopover: React.FC<ContentPopoverProps> = ({
  open,
  onClose,
  children,
  triggerRef,
  containerRef: _containerRef,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  // Click outside to close
  const handleClickOutside = useCallback(
    (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        (!triggerRef?.current || !triggerRef.current.contains(target))
      ) {
        onClose();
      }
    },
    [onClose, triggerRef],
  );

  // Escape key to close
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose],
  );

  useEffect(() => {
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, handleClickOutside, handleKeyDown]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      className="home-chat-content-popover"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: '100%',
        marginBottom: 10,
        zIndex: 1000,
        maxHeight: 'min(78vh, 760px)',
      }}
    >
      {children}
    </div>
  );
};

export default ContentPopover;
