import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

/**
 * 全屏浮层的关闭行为：Esc 键 + 点击遮罩空白处。
 * 返回的 backdropProps 挂到 .ui-overlay 上，panelProps 挂到 .ui-overlay__panel 上。
 */
export function useOverlayDismiss(open: boolean, onClose: () => void, enabled = true) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || !enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, open]);

  const handlePointerDown = (event: ReactMouseEvent<HTMLElement>) => {
    if (!enabled) return;
    // 只有点在遮罩本身（而非面板内部）时才关闭
    if (event.target === event.currentTarget) onCloseRef.current();
  };

  return {
    backdropProps: { onMouseDown: handlePointerDown },
    panelProps: {},
  };
}

export default useOverlayDismiss;
