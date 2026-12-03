import { useCallback, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { Plus } from 'lucide-react';

interface NodeConnectHandleProps {
  nodeId: string;
  isVisible?: boolean;
  topPercent?: string;
}

/**
 * Shared output handle for the canvas pipeline.
 * Dragging it uses React Flow's connection line; clicking it opens the
 * source-specific generation menu without requiring a hidden toolbar.
 */
export default function NodeConnectHandle({ nodeId, isVisible = false, topPercent }: NodeConnectHandleProps) {
  const [isHovered, setIsHovered] = useState(false);

  const handlePointerEnter = useCallback(() => {
    setIsHovered(true);
  }, []);

  const handlePointerLeave = useCallback(() => {
    setIsHovered(false);
  }, []);

  const handleClick = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(
        new CustomEvent('canvas:openConnectMenu', {
          detail: {
            sourceNodeId: nodeId,
            screenPos: { x: event.clientX, y: event.clientY },
          },
        }),
      );
    },
    [nodeId],
  );

  return (
    <Handle
      id="pipeline-output"
      type="source"
      position={Position.Right}
      onClick={handleClick}
      aria-label="连接下一个节点"
      title="拖拽 / 点击连接节点"
      className={`canvas-connect-handle ${
        isVisible || isHovered ? 'is-forced-visible' : ''
      }`}
      style={{
        right: -4,
        ...(topPercent ? { top: topPercent } : {}),
      } as React.CSSProperties}
    >
      <span
        className="canvas-connect-handle-hotspot"
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <span className="canvas-connect-handle-visual" aria-hidden="true">
          <span className="canvas-connect-handle-plus">
            <Plus size={14} strokeWidth={2} />
          </span>
        </span>
      </span>
    </Handle>
  );
}
