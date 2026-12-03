import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

const ChatPanel = lazy(() => import('../chat/ChatPanel'));

type FloatingPosition = {
  right: number;
  bottom: number;
};

type DragState = FloatingPosition & {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  triggerBounds?: DOMRect;
};

function writeFloatingPosition(element: HTMLElement | null, position: FloatingPosition) {
  if (!element) return;
  element.style.right = `${position.right}px`;
  element.style.bottom = `${position.bottom}px`;
}

function clampFloatingPosition(
  position: FloatingPosition,
  bounds: DOMRect | undefined,
): FloatingPosition {
  const width = bounds?.width || 50;
  const height = bounds?.height || 50;
  const maxRight = Math.max(8, window.innerWidth - width - 8);
  const maxBottom = Math.max(8, window.innerHeight - height - 8);
  return {
    right: Math.min(Math.max(8, position.right), maxRight),
    bottom: Math.min(Math.max(8, position.bottom), maxBottom),
  };
}

export default function FloatingAiAssistant() {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<FloatingPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const assistantRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const dragFrameRef = useRef<number | null>(null);
  const pendingPositionRef = useRef<FloatingPosition | null>(null);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!dragging) return;

    const flushPosition = () => {
      const pending = pendingPositionRef.current;
      if (pending) writeFloatingPosition(assistantRef.current, pending);
      dragFrameRef.current = null;
    };
    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;

      const deltaX = event.clientX - drag.startX;
      const deltaY = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(deltaX, deltaY) > 4) {
        drag.moved = true;
      }
      if (!drag.moved) return;

      event.preventDefault();
      pendingPositionRef.current = clampFloatingPosition({
        right: drag.right - deltaX,
        bottom: drag.bottom - deltaY,
      }, drag.triggerBounds);
      if (dragFrameRef.current === null) {
        dragFrameRef.current = window.requestAnimationFrame(flushPosition);
      }
    };
    const finishDrag = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (dragFrameRef.current !== null) {
        window.cancelAnimationFrame(dragFrameRef.current);
        flushPosition();
      }
      const finalPosition = pendingPositionRef.current;
      if (drag.moved && finalPosition) {
        setPosition(finalPosition);
        suppressClickRef.current = true;
      }
      if (triggerRef.current?.hasPointerCapture(event.pointerId)) {
        triggerRef.current.releasePointerCapture(event.pointerId);
      }
      pendingPositionRef.current = null;
      dragRef.current = null;
      setDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (dragFrameRef.current !== null) {
        window.cancelAnimationFrame(dragFrameRef.current);
        dragFrameRef.current = null;
      }
    };
  }, [dragging]);

  useEffect(() => {
    if (!position) return;
    const handleResize = () => {
        setPosition((current) => (
          current
          ? clampFloatingPosition(current, triggerRef.current?.getBoundingClientRect())
          : current
        ));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [position]);

  const handleTriggerPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const triggerBounds = triggerRef.current?.getBoundingClientRect();
    const startRight = triggerBounds ? window.innerWidth - triggerBounds.right : 24;
    const startBottom = triggerBounds ? window.innerHeight - triggerBounds.bottom : 28;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      right: startRight,
      bottom: startBottom,
      moved: false,
      triggerBounds,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
  };

  const handleTriggerClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setOpen((current) => !current);
  };

  return (
    <div
      ref={assistantRef}
      className={`floating-ai-assistant${open ? ' is-open' : ''}${dragging ? ' is-dragging' : ''}`}
      style={position ? { right: position.right, bottom: position.bottom } : undefined}
    >
      {open && (
        <section
          ref={panelRef}
          className="floating-ai-assistant__panel"
          role="dialog"
          aria-label="AI 工作栏"
          >
            <div className="floating-ai-assistant__body">
              <Suspense fallback={<div className="floating-ai-assistant__loading">AI 工作栏加载中...</div>}>
                <ChatPanel noHeader standalone />
              </Suspense>
            </div>
        </section>
      )}

      <button
        ref={triggerRef}
        type="button"
        className="floating-ai-assistant__trigger"
        onPointerDown={handleTriggerPointerDown}
        onClick={handleTriggerClick}
        aria-label={open ? '收起 AI 工作栏' : '打开 AI 工作栏'}
        aria-expanded={open}
        title={open ? '收起 AI 工作栏' : '打开 AI 工作栏'}
      >
        <StudioAICoreIcon size={20} aria-hidden="true" />
        <span className="sr-only">{open ? '收起 AI 工作栏' : '打开 AI 工作栏'}</span>
      </button>
    </div>
  );
}
