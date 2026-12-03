import { useCallback } from 'react';
import { NodeResizer, type ResizeParams } from '@xyflow/react';
import { useProjectStore } from '../../store/useProjectStore';

interface NodeResizeHandleProps {
  nodeId: string;
  isVisible: boolean;
  minWidth: number;
  minHeight: number;
  heightOffset?: number;
  maxWidth?: number;
  maxHeight?: number;
  keepAspectRatio?: boolean;
}

export default function NodeResizeHandle({
  nodeId,
  isVisible,
  minWidth,
  minHeight,
  heightOffset = 0,
  maxWidth,
  maxHeight,
  keepAspectRatio = false,
}: NodeResizeHandleProps) {
  const updateNodeSize = useCallback((params: ResizeParams, persist = false) => {
    const store = useProjectStore.getState();
    const width = Math.max(minWidth, Math.round(params.width));
    const height = Math.max(minHeight, Math.round(params.height) - heightOffset);
    const nodes = store.canvasNodes.map((node) =>
      node.id === nodeId
        ? { ...node, data: { ...node.data, width, height } }
        : node,
    );
    store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    if (persist) void store.persistCanvasState();
  }, [heightOffset, minHeight, minWidth, nodeId]);

  return (
    <NodeResizer
      isVisible={isVisible}
      minWidth={minWidth}
      minHeight={minHeight + heightOffset}
      maxWidth={maxWidth}
      maxHeight={maxHeight ? maxHeight + heightOffset : undefined}
      keepAspectRatio={keepAspectRatio}
      color="var(--color-accent)"
      handleStyle={{
        width: 8,
        height: 8,
        borderRadius: 'var(--r-sm)',
        border: '1px solid var(--color-accent-contrast)',
        background: 'var(--color-accent)',
      }}
      lineStyle={{
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: 'var(--color-accent)',
      }}
      onResizeStart={() => {
        useProjectStore.getState().pushState();
      }}
      onResize={(_event, params) => updateNodeSize(params)}
      onResizeEnd={(_event, params) => updateNodeSize(params, true)}
    />
  );
}
