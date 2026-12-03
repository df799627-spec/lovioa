import { memo, useCallback, useMemo } from 'react';
import { Handle, NodeResizeControl, Position, type NodeProps } from '@xyflow/react';
import { Image as ImageIcon, Video } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import {
  FRAME_MIN_HEIGHT,
  FRAME_MIN_WIDTH,
  collectCanvasFrameDescendants,
  getCanvasFrameDescendantIds,
} from '../../lib/canvasFrame';
import type { CanvasFlowNode, FrameNodeData } from '../../types';

type FrameNodeProps = NodeProps<CanvasFlowNode<FrameNodeData>>;

function FrameNode({ data, id, selected, width, height }: FrameNodeProps) {
  const frameWidth = width ?? data.width;
  const frameHeight = height ?? data.height;
  const canvasNodes = useProjectStore((state) => state.canvasNodes);

  // Count from the subscribed graph so the compact stats refresh after children
  // are deleted or reparented.
  const stats = useMemo(() => {
    const descendants = collectCanvasFrameDescendants(id, canvasNodes);
    const isType = (node: { type?: string; data?: unknown }, type: string) =>
      node.type === type
      || (node.data as Record<string, unknown> | undefined)?.type === type;
    const images = descendants.filter((node) => isType(node, 'imageNode'));
    const videos = descendants.filter((node) => isType(node, 'videoNode'));
    return {
      images: images.length,
      videos: videos.length,
      isEmpty: descendants.length === 0,
    };
  }, [canvasNodes, id]);

  const handleGenerate = useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    window.dispatchEvent(
      new CustomEvent('canvas:generateFrame', { detail: { frameId: id } }),
    );
  }, [id]);

  const handleDissolve = useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    useProjectStore.getState().dissolveFrame(id);
  }, [id]);

  const handleDelete = useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    const total = getCanvasFrameDescendantIds(id, useProjectStore.getState().canvasNodes).length;
    if (total === 0) {
      // Nothing inside, so there is no data loss to confirm. Removing the empty
      // container is the only sensible action.
      useProjectStore.getState().dissolveFrame(id);
      return;
    }
    if (window.confirm(`删除该分组及其中 ${total} 个节点？`)) {
      useProjectStore.getState().deleteFrameWithChildren(id);
    }
  }, [id]);

  return (
    <div
      className={`canvas-frame-node ${selected ? 'is-selected' : ''} ${stats.isEmpty ? 'is-empty' : ''}`}
      style={{ width: frameWidth, height: frameHeight }}
      data-frame-id={id}
      aria-label={stats.isEmpty ? '空分组' : data.title || '批量生成组'}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        id="pipeline-output"
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-0 !bg-transparent !opacity-0"
      />

      <div
        className="canvas-frame-drag-handle"
        aria-label={`移动分组${data.title ? `：${data.title}` : ''}`}
        title="拖动此处移动分组"
      >
        <span className="canvas-frame-drag-handle-mark" aria-hidden="true" />
        <span className="canvas-frame-title">{data.title || '批量生成组'}</span>
      </div>

      {/* Four corner brackets — the whole visual identity of the frame. */}
      <span className="canvas-frame-bracket canvas-frame-bracket--tl" aria-hidden="true" />
      <span className="canvas-frame-bracket canvas-frame-bracket--tr" aria-hidden="true" />
      <span className="canvas-frame-bracket canvas-frame-bracket--bl" aria-hidden="true" />
      <span className="canvas-frame-bracket canvas-frame-bracket--br" aria-hidden="true" />

      <div className="canvas-frame-actions">
        {!stats.isEmpty && (
          <div className="canvas-frame-stats" aria-label={`${stats.images} 个图像，${stats.videos} 个视频`}>
            <span className="canvas-frame-stats-item" title={`${stats.images} 个图像`}>
              <ImageIcon size={12} aria-hidden="true" />
              <strong>{stats.images}</strong>
            </span>
            <span className="canvas-frame-stats-item" title={`${stats.videos} 个视频`}>
              <Video size={12} aria-hidden="true" />
              <strong>{stats.videos}</strong>
            </span>
          </div>
        )}
        <button
          type="button"
          className="canvas-frame-btn is-primary nodrag nopan"
          onClick={handleGenerate}
          disabled={stats.isEmpty}
          aria-label="批量生成"
          title={stats.isEmpty ? '分组内没有可生成的节点' : '为组内未出图的节点批量生成'}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button
          type="button"
          className="canvas-frame-btn nodrag nopan"
          onClick={handleDissolve}
          disabled={stats.isEmpty}
          aria-label="解散分组"
          title={stats.isEmpty ? '分组内没有节点' : '解组（保留组内节点）'}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="3" y="3" width="8" height="8" rx="1" />
            <rect x="13" y="13" width="8" height="8" rx="1" />
          </svg>
        </button>
        <button
          type="button"
          className="canvas-frame-btn is-danger nodrag nopan"
          onClick={handleDelete}
          aria-label={stats.isEmpty ? '删除空分组' : '删除分组及组内节点'}
          title={stats.isEmpty ? '删除空分组' : '删除分组及组内节点'}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <NodeResizeControl
        nodeId={id}
        position="bottom-right"
        className="canvas-frame-resize-control"
        minWidth={FRAME_MIN_WIDTH}
        minHeight={FRAME_MIN_HEIGHT}
        onResizeStart={() => {
          useProjectStore.getState().pushState();
        }}
      />
    </div>
  );
}

export default memo(FrameNode);
