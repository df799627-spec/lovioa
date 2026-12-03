import { useState, useCallback, useRef, useMemo, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Maximize2, Minimize2, X, FileText, Table, Image as ImageIcon, Music, Video, ZoomIn, ZoomOut, LayoutGrid, Eye, EyeOff } from 'lucide-react';
import {
  ReactFlow,
  Background,
  MiniMap,
  useNodesInitialized,
  type Edge,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { CanvasNode } from '../../types';
import { nodeTypes } from '../nodes/nodeTypes';

type CanvasPreviewNodeType = 'text' | 'table' | 'image' | 'audio' | 'video';

export interface CanvasPreviewPanelProps {
  projectId?: string;
  onClose?: () => void;
  /** 双击画布预览时触发的行为 */
  onDoubleClick?: () => void;
  /** 在 Home 内切换预览全屏状态 */
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  /** 真实节点数据 */
  nodes?: CanvasNode[];
  /** 真实边数据 */
  edges?: Edge[];
  /** 画布视口 */
  viewport?: Viewport | null;
  /** 节点统计 */
  nodeStats?: {
    text: number;
    table: number;
    image: number;
    audio: number;
    video: number;
    total: number;
  };
  /** 点击节点类型时要聚焦的真实节点 id 列表 */
  nodeIdsByType?: Partial<Record<CanvasPreviewNodeType, string[]>>;
}

export default function CanvasPreviewPanel({
  projectId,
  onClose,
  onDoubleClick,
  isFullscreen = false,
  onToggleFullscreen,
  nodes = [],
  edges = [],
  viewport: _viewport,
  nodeStats,
  nodeIdsByType,
}: CanvasPreviewPanelProps) {
  const navigate = useNavigate();
  const [zoom, setZoom] = useState(1);
  const [thumbnailMode, setThumbnailMode] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  // 跟随 data-theme 切换，让 ReactFlow 使用正确的主题色
  const [colorMode, setColorMode] = useState<'light' | 'dark'>(() =>
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
  );

  // 监听 data-theme 变化
  useEffect(() => {
    const el = document.documentElement;
    const cb = () => setColorMode(el.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
    const observer = new MutationObserver(cb);
    observer.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isFullscreen || !onToggleFullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onToggleFullscreen();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isFullscreen, onToggleFullscreen]);

  const zoomIn = useCallback(() => setZoom((z) => Math.min(z + 0.25, 3)), []);
  const zoomOut = useCallback(() => setZoom((z) => Math.max(z - 0.25, 0.25)), []);

  // 节点初始化后自动 fitView
  const nodesInitialized = useNodesInitialized();
  const rfFitViewKey = useMemo(() => {
    if (nodesInitialized && nodes.length > 0) return 'ready';
    return nodes.length > 0 ? 'loading' : 'empty';
  }, [nodesInitialized, nodes.length]);

  const handleDoubleClick = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else if (onDoubleClick) {
      onDoubleClick();
    } else if (projectId) {
      navigate(`/workspace/${projectId}`);
    }
  };

  const handleFullScreen = () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
    } else if (projectId) {
      navigate(`/workspace/${projectId}`);
    }
  };

  const openWorkspaceWithFocus = useCallback((nodeIds: string[]) => {
    if (!projectId || nodeIds.length === 0) return;
    navigate(`/workspace/${projectId}`, {
      state: { focusNodeIds: nodeIds },
    });
  }, [navigate, projectId]);

  // 默认节点统计，如果没有传入则从 nodes 实时计算
  const stats = useMemo(() => {
    if (nodeStats) return nodeStats;
    const s = { text: 0, table: 0, image: 0, audio: 0, video: 0, total: 0 };
    for (const node of nodes) {
      const t = String(node.data?.type ?? node.type ?? '');
      if (t === 'textNode' || t === 'chapterNode') s.text += 1;
      else if (t === 'storyboardTableNode' || t === 'shotContainer' || t === 'shotNode') s.table += 1;
      else if (t === 'imageNode') s.image += 1;
      else if (t === 'videoNode') s.video += 1;
      s.total += 1;
    }
    return s;
  }, [nodes, nodeStats]);

  const nodeItems: Array<{
    key: CanvasPreviewNodeType;
    icon: ReactNode;
    label: string;
    count: number;
    color: string;
  }> = [
    { key: 'text', icon: <FileText size={14} />, label: '剧本', count: stats.text, color: 'var(--color-accent)' },
    { key: 'table', icon: <Table size={14} />, label: '分镜', count: stats.table, color: 'var(--color-text-secondary)' },
    { key: 'image', icon: <ImageIcon size={14} />, label: '图片', count: stats.image, color: 'var(--color-text-secondary)' },
    { key: 'audio', icon: <Music size={14} />, label: '音频', count: stats.audio, color: 'var(--color-text-secondary)' },
    { key: 'video', icon: <Video size={14} />, label: '视频', count: stats.video, color: 'var(--color-text-secondary)' },
  ];

  const hasContent = nodes.length > 0;

  return (
    <div
      className={`canvas-preview-panel${isFullscreen ? ' is-fullscreen' : ''}`}
      style={{
        width: isFullscreen ? '100vw' : 400,
        minWidth: isFullscreen ? 0 : 400,
        height: isFullscreen ? '100vh' : '100%',
        background: 'var(--color-bg-tertiary)',
        borderLeft: isFullscreen ? 'none' : '1px solid var(--color-border-default)',
        display: 'flex',
        flexDirection: 'column',
        animation: 'slideInRight 0.25s ease',
      }}
    >
      {/* 标题栏 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'var(--spacing-3) var(--spacing-4)',
          borderBottom: '1px solid var(--color-border-default)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          <span style={{ fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-primary)' }}>画布预览</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', background: 'var(--color-border-subtle)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)'}}>
            {stats.total} 节点
          </span>
        </div>
        <div style={{ display: 'flex', gap: 'var(--spacing-1)' }}>
          <button
            onClick={handleFullScreen}
            style={{
              width: 28, height: 28, borderRadius: 'var(--r-sm)', border: 'none',
              background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: '0.2s',
            }}
            aria-label={isFullscreen ? '退出全屏预览' : '全屏预览'}
            title={isFullscreen ? '退出全屏预览' : '全屏预览'}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--color-accent-muted)'; e.currentTarget.style.color = 'var(--color-text-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          {onClose && (
            <button
              onClick={onClose}
              style={{
                width: 28, height: 28, borderRadius: 'var(--r-sm)', border: 'none',
                background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', transition: '0.2s',
              }}
              title="关闭预览"
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--color-accent-muted)'; e.currentTarget.style.color = 'var(--color-text-primary)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* 缩放控制 & 显示选项 */}
      <div
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: 'var(--spacing-2) var(--spacing-4)', borderBottom: '1px solid var(--color-border-default)', flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          <button
            onClick={() => setThumbnailMode((m) => !m)}
            style={{
              display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-1) var(--spacing-2)',
              borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
              background: thumbnailMode ? 'var(--color-choice-muted)' : 'transparent',
              color: thumbnailMode ? 'var(--color-accent)' : 'var(--color-text-secondary)', cursor: 'pointer', fontSize: 'var(--text-xs)',
              transition: '0.2s',
            }}
            title="切换缩略图模式"
          >
            <LayoutGrid size={12} />
            缩略图
          </button>
          <button
            onClick={() => setShowEdges((m) => !m)}
            style={{
              display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-1) var(--spacing-2)',
              borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
              background: 'transparent',
              color: showEdges ? 'var(--color-text-secondary)' : 'var(--color-accent)', cursor: 'pointer', fontSize: 'var(--text-xs)',
              transition: '0.2s',
            }}
            title={showEdges ? '隐藏连线' : '显示连线'}
          >
            {showEdges ? <EyeOff size={12} /> : <Eye size={12} />}
            {showEdges ? '连线' : '连线'}
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
          <button
            onClick={zoomOut}
            disabled={zoom <= 0.25}
            style={{
              width: 24, height: 24, borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
              background: 'transparent',
              color: zoom <= 0.25 ? 'var(--color-text-muted)' : 'var(--color-text-secondary)',
              cursor: zoom <= 0.25 ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: '0.2s',
            }}
            title="缩小"
          >
            <ZoomOut size={12} />
          </button>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', minWidth: 32, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={zoomIn}
            disabled={zoom >= 3}
            style={{
              width: 24, height: 24, borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
              background: 'transparent',
              color: zoom >= 3 ? 'var(--color-text-muted)' : 'var(--color-text-secondary)',
              cursor: zoom >= 3 ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: '0.2s',
            }}
            title="放大"
          >
            <ZoomIn size={12} />
          </button>
        </div>
      </div>

      {/* 画布预览区域 —— 用 ReactFlow 渲染真实节点 */}
      <div
        ref={reactFlowWrapper}
        style={{
          flex: 1,
          position: 'relative',
          background: 'var(--color-workspace-canvas)',
          backgroundImage: 'radial-gradient(circle, var(--color-border-default) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          minHeight: 200,
          overflow: 'hidden',
        }}
        onDoubleClick={handleDoubleClick}
      >
        {hasContent ? (
          <div
            style={{
              width: '100%',
              height: '100%',
              opacity: rfFitViewKey === 'loading' ? 0.6 : 1,
              transition: 'opacity 0.3s',
            }}
          >
            <ReactFlow<CanvasNode, Edge>
              nodes={nodes}
              edges={showEdges ? edges : []}
              nodeTypes={nodeTypes}
              fitView
              fitViewOptions={{ padding: 0.3, duration: 200 }}
              minZoom={0.05}
              maxZoom={4}
              panOnDrag={false}
              zoomOnScroll={false}
              zoomOnPinch={false}
              panOnScroll={false}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              draggable={false}
              connectOnClick={false}
              colorMode={colorMode}
              // 覆盖 pointer-events 让双击穿透到父容器
              style={{ pointerEvents: 'none' } as React.CSSProperties}
            >
              <Background color="var(--color-border-default)" gap={28} />
              <MiniMap
                position="bottom-right"
                style={{
                  background: 'var(--color-bg-elevated)',
                  border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--r-sm)',
                  margin: 'var(--spacing-2)',
                }}
                nodeStrokeColor="var(--color-text-muted)"
                nodeColor="var(--color-text-tertiary)"
                maskColor="var(--color-overlay-medium)"
                pannable={false}
                zoomable={false}
              />
            </ReactFlow>
          </div>
        ) : (
          <div
            style={{
              position: 'absolute', inset: 0,
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center',
              color: 'var(--color-text-secondary)',
            }}
          >
            <div style={{ fontSize: 'var(--text-display)', marginBottom: 'var(--spacing-3)', opacity: 0.3 }}>🖼️</div>
            <div style={{ fontSize: 'var(--text-base)' }}>发送消息生成画布内容</div>
          </div>
        )}
      </div>

      {/* 节点列表 — 横向短标签 */}
      <div
        style={{
          padding: 'var(--spacing-3) var(--spacing-4)', borderTop: '1px solid var(--color-border-default)', flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-2)' }}>
          {nodeItems.map((item) => (
            <button
              key={item.label}
              onClick={() => {
                const ids = nodeIdsByType?.[item.key];
                if (!ids?.length) return;
                openWorkspaceWithFocus(ids);
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: '3px var(--spacing-3)',
                borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-subtle)',
                background: 'transparent', cursor: item.count > 0 ? 'pointer' : 'default',
                fontSize: 'var(--text-xs)', color: item.count > 0 ? 'var(--color-text-secondary)' : 'var(--color-text-muted)',
                transition: '0.15s', fontFamily: 'inherit',
                opacity: item.count > 0 ? 1 : 0.4,
              }}
              onMouseEnter={(e) => { if (item.count > 0) e.currentTarget.style.background = 'var(--color-border-subtle)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <span style={{ color: item.count > 0 ? item.color : 'var(--color-text-muted)', display: 'flex' }}>{item.icon}</span>
              <span>{item.label}</span>
              <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>{item.count}</span>
            </button>
          ))}
        </div>
      </div>

      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(20px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
