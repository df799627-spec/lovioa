import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  MiniMap,
  type ReactFlowInstance,
  type Edge,
  type Node,
  type Viewport,
  type ConnectionLineComponentProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { LayoutGrid, Plus, Search, X } from 'lucide-react';
import { nodeTypes } from '../nodes/nodeTypes';
import { edgeTypes } from '../edges/edgeTypes';
import { CanvasContextMenu, type CanvasContextMenuAction } from './CanvasContextMenu';
import FloatingToolbar from '../toolbar/FloatingToolbar';
import { useActionHandler } from '../toolbar/useActionHandler';
import { applyNodeChangesLocal, genId, useProjectStore } from '../../store/useProjectStore';
import { useAlignment, canvasNodesRef } from './useAlignment';
import { organizeCanvasNodes as buildOrganizedCanvasNodes } from './canvasLayout';
import { useToast } from '../Toast';
import { buildChapterCanvasLayout } from '../../lib/chapterCanvasLayout';
import AlignmentGuidesOverlay from './AlignmentGuidesOverlay';
import {
  clampCanvasFloatingX,
  computeFloatingLayout,
  FLOATING_TOOLBAR_GAP,
  FLOATING_TOOLBAR_HEIGHT,
  FLOATING_VIEWPORT_MARGIN,
  getCanvasFloatingLeftInset,
} from './floatingPosition';
import api from '../../api/client';
import { CanvasActionProvider } from './CanvasActionContext';
import ConnectMenu from './ConnectMenu';
import EdgeEditPanel from '../edges/EdgeEditPanel';
import {
  FRAME_BATCH_IMAGE_ACTION,
  FRAME_BATCH_VIDEO_ACTION,
  getActionsForType,
} from '../toolbar/actionRegistry';
import {
  type ConnectMenuOption,
  createDefaultEdge,
  getConnectionRelation,
  buildNewNode,
} from './connectHelpers';
import { inheritNodeInputs } from './nodeInputInheritance';
import {
  createDerivedCanvasNode,
  createDerivedCanvasNodes,
  createStoryboardVideoNodes,
  createExtractedResourceCanvasNodes,
} from '../nodes/nodeData';
import { matchesShotSelection } from '../../utils/matchesShotSelection';
import { defaultNodeData } from '../nodes/nodeDefaults';
import { CANVAS_FRAMES_ENABLED } from '../../lib/canvasFeatures';
import {
  FRAME_MIN_HEIGHT,
  FRAME_MIN_WIDTH,
  collectCanvasFrameDescendants,
  expandCanvasFramesForDraggedNodes,
  getCanvasFrameContentMinSize,
  getCanvasFrameAncestor,
  isCanvasFrameNode,
  isCanvasFrameBoundaryEdge,
  tightenCanvasFrames,
} from '../../lib/canvasFrame';
import { sameFlowNodeList, useCanvasFlowState } from './useCanvasFlowState';
import {
  getBuiltInCanvasProviderConfig,
  isUsableCanvasProviderConfig,
} from '../../lib/canvasProviderConfig';

import { CANVAS_CHAPTER_MIME, type CanvasChapterDragPayload } from '../panels/CanvasNovelPanel';
import type {
  ContextMenuPosition,
  CanvasNode,
  CanvasNodeType,
  CanvasNodeData,
  NodeAction,
  AssetLibraryItem,
  Chapter,
} from '../../types';

const EMPTY_CANVAS_NODES: CanvasNode[] = [];
const EMPTY_CANVAS_EDGES: Edge[] = [];

// ── Canvas Loading Skeleton ──────────────────────────────────────
function CanvasLoadingSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center z-50 pointer-events-none select-none"
      style={{ background: 'var(--color-workspace-canvas)' }}>
      <div className="w-10 h-10 border-2 border-[var(--color-workspace-muted)] border-t-[var(--color-canvas-accent)] rounded-[var(--r-full)] animate-spin mb-4" />
      <div className="text-base" style={{ color: 'var(--color-text-tertiary)' }}>加载画布中...</div>
    </div>
  );
}

function getNodeDimension(node: CanvasNode, key: 'width' | 'height', fallback: number): number {
  const value = (node.data as Record<string, unknown> | undefined)?.[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return fallback;
  if (key === 'height' && String(node.data?.type ?? node.type) === 'shotContainer') {
    return value + 32;
  }
  return value;
}

function getNodeShotId(node: CanvasNode): string {
  const data = node.data as Record<string, unknown> | undefined;
  const shotId = data?.shotId ?? data?.shot_id;
  return typeof shotId === 'string' && shotId ? shotId : node.id;
}

function getNodeCanvasType(node: CanvasNode | undefined): CanvasNodeType | null {
  if (!node) return null;
  const dataType = node.data?.type;
  const nodeType = node.type;
  const type = typeof dataType === 'string' && dataType ? dataType : nodeType;
  return type ? (type as CanvasNodeType) : null;
}

function getAbsoluteNodePosition(node: CanvasNode, nodeById: Map<string, CanvasNode>): { x: number; y: number } {
  let x = node.position?.x ?? 0;
  let y = node.position?.y ?? 0;
  let current: CanvasNode | undefined = node;
  let safety = 0;

  while (current?.parentId && safety < 20) {
    const parent = nodeById.get(current.parentId);
    if (!parent) break;
    x += parent.position?.x ?? 0;
    y += parent.position?.y ?? 0;
    current = parent;
    safety += 1;
  }

  return { x, y };
}

function calculateCanvasFitViewport(
  nodes: CanvasNode[],
  nodeById: Map<string, CanvasNode>,
  width: number,
  height: number,
): Viewport | null {
  if (nodes.length === 0 || width <= 0 || height <= 0) return null;

  const bounds = nodes.reduce(
    (result, node) => {
      const position = getAbsoluteNodePosition(node, nodeById);
      const nodeWidth = getNodeDimension(node, 'width', 280);
      const nodeHeight = getNodeDimension(node, 'height', 200);
      return {
        left: Math.min(result.left, position.x),
        top: Math.min(result.top, position.y),
        right: Math.max(result.right, position.x + nodeWidth),
        bottom: Math.max(result.bottom, position.y + nodeHeight),
      };
    },
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  );
  const graphWidth = Math.max(bounds.right - bounds.left, 1);
  const graphHeight = Math.max(bounds.bottom - bounds.top, 1);
  const padding = 0.2;
  const zoom = Math.min(
    (width * (1 - padding)) / graphWidth,
    (height * (1 - padding)) / graphHeight,
    4,
  );
  const safeZoom = Math.max(0.1, zoom);
  return {
    x: width / 2 - ((bounds.left + bounds.right) / 2) * safeZoom,
    y: height / 2 - ((bounds.top + bounds.bottom) / 2) * safeZoom,
    zoom: safeZoom,
  };
}

const CANVAS_CULL_THRESHOLD = 120;
const CANVAS_CULL_OVERSCAN = 1.25;
const PIPELINE_SOURCE_NODE_TYPES = new Set([
  'textNode',
  'chapterNode',
  'shotContainer',
  'shotNode',
  'storyboardTableNode',
  'imageNode',
  'videoNode',
  'audioNode',
]);
const FRAME_BOUNDARY_EDGE_Z_INDEX = 1;

function getViewportNodeIds(
  nodes: CanvasNode[],
  nodeById: Map<string, CanvasNode>,
  viewport: Viewport,
  width: number,
  height: number,
): Set<string> {
  const zoom = Math.max(viewport.zoom, 0.01);
  const overscanX = (width / zoom) * CANVAS_CULL_OVERSCAN;
  const overscanY = (height / zoom) * CANVAS_CULL_OVERSCAN;
  const bounds = {
    left: (-viewport.x / zoom) - overscanX,
    top: (-viewport.y / zoom) - overscanY,
    right: ((width - viewport.x) / zoom) + overscanX,
    bottom: ((height - viewport.y) / zoom) + overscanY,
  };
  const visible = new Set<string>();

  for (const node of nodes) {
    const position = getAbsoluteNodePosition(node, nodeById);
    const nodeWidth = getNodeDimension(node, 'width', 280);
    const nodeHeight = getNodeDimension(node, 'height', 200);
    const intersects = position.x < bounds.right
      && position.x + nodeWidth > bounds.left
      && position.y < bounds.bottom
      && position.y + nodeHeight > bounds.top;
    if (!intersects) continue;

    visible.add(node.id);
    let parentId = node.parentId;
    let safety = 0;
    while (parentId && safety < 20) {
      visible.add(parentId);
      parentId = nodeById.get(parentId)?.parentId;
      safety += 1;
    }
  }

  return visible;
}

function isScriptNodeSelected(node: CanvasNode, selectedScriptNodeId: string): boolean {
  if (!selectedScriptNodeId) return false;
  if (node.data?.type !== 'textNode') return false;
  const textData = node.data as Record<string, unknown>;
  return (
    selectedScriptNodeId === node.id ||
    selectedScriptNodeId === String(textData.chapterId ?? '') ||
    selectedScriptNodeId === `text_${String(textData.chapterId ?? '')}`
  );
}

function getSemanticSelectionForNode(node: CanvasNode): { shotId?: string; scriptNodeId?: string } {
  const nodeType = getNodeCanvasType(node);
  if (nodeType === 'shotContainer' || nodeType === 'shotNode' || nodeType === 'storyboardTableNode') {
    const data = node.data as Record<string, unknown> | undefined;
    const shotIds = Array.isArray(data?.shotIds) ? data.shotIds : [];
    return {
      shotId: nodeType === 'storyboardTableNode' && shotIds.length > 0
        ? String(shotIds[0])
        : getNodeShotId(node),
    };
  }
  if (nodeType === 'textNode' || nodeType === 'chapterNode') {
    return { scriptNodeId: node.id };
  }
  return {};
}

/**
 * Derive canvas nodes and edges from business data (chapters + shots).
 * Uses a simple vertical layout: chapters stacked vertically, shots flowing right.
 */
function useDerivedCanvasNodes(chapters: Chapter[]): { nodes: CanvasNode[]; edges: Edge[] } {
  return useMemo(() => {
    return buildChapterCanvasLayout(chapters, [], [], {
      enableFrames: CANVAS_FRAMES_ENABLED,
    });
  }, [chapters]);
}

type CanvasContextMenuState = ContextMenuPosition & {
  nodeId?: string;
};

/**
 * `useToast` throws when no provider is mounted, which would make CanvasView
 * unusable in isolated mounts (tests, embedded previews). Fall back to a no-op
 * so the organizer still works and only the notification is skipped.
 */
function useCanvasToast(): ReturnType<typeof useToast> {
  try {
    return useToast();
  } catch {
    return { toast: () => {} } as unknown as ReturnType<typeof useToast>;
  }
}

function normalizeCanvasChanges(changes: unknown): any[] {
  if (Array.isArray(changes)) return changes;
  if (
    changes
    && typeof changes === 'object'
    && 'toArray' in changes
    && typeof (changes as { toArray?: unknown }).toArray === 'function'
  ) {
    return (changes as { toArray: () => any[] }).toArray();
  }
  return [];
}

// ── Clipboard is managed by useProjectStore.copySelected / pasteFromClipboard ──

export default function CanvasView() {
  // Read nodes/edges directly from zustand store (single source of truth)
  const nodes = useProjectStore((s) => (
    Array.isArray(s.canvasNodes) ? s.canvasNodes : EMPTY_CANVAS_NODES
  ));
  const edges = useProjectStore((s) => (
    Array.isArray(s.canvasEdges) ? s.canvasEdges : EMPTY_CANVAS_EDGES
  ));
  const canvasMode = useProjectStore((s) => s.canvasMode);
  const activeContainerId = useProjectStore((s) => s.activeContainerId);
  const onNodesChange = useProjectStore((s) => s.onNodesChange);
  const onEdgesChange = useProjectStore((s) => s.onEdgesChange);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [canvasSearchQuery, setCanvasSearchQuery] = useState('');
  const [renderViewport, setRenderViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const renderViewportRef = useRef<Viewport>({ x: 0, y: 0, zoom: 1 });
  const renderViewportRafRef = useRef<number | null>(null);
  const edgeDetailModeRef = useRef<'full' | 'compact'>('compact');
  const [edgeDetailMode, setEdgeDetailMode] = useState<'full' | 'compact'>('compact');
  const [viewportCullingReady, setViewportCullingReady] = useState(false);
  const { toast } = useCanvasToast();
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  // Keep drag positions local. Writing the full graph to Zustand for every
  // pointer event makes every canvas subscriber and node renderer re-evaluate.
  const {
    flowNodes,
    setFlowNodes,
    flowNodesRef,
    isNodeDraggingRef,
  } = useCanvasFlowState(nodes);

  const updateEdgeDetailMode = useCallback((zoom: number) => {
    const nextMode = zoom >= 1.1 ? 'full' : 'compact';
    if (edgeDetailModeRef.current === nextMode) return;
    edgeDetailModeRef.current = nextMode;
    setEdgeDetailMode(nextMode);
  }, []);

  // Container mode shows the active shot and all descendants only.
  const containerNodeIds = useMemo(() => {
    if (canvasMode !== 'container' || !activeContainerId) return null;

    const ids = new Set<string>([activeContainerId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) {
        if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
          ids.add(node.id);
          changed = true;
        }
      }
    }
    return ids;
  }, [activeContainerId, canvasMode, nodes]);

  const canvasNodesForMode = useMemo(
    () => (containerNodeIds ? nodes.filter((node) => containerNodeIds.has(node.id)) : nodes),
    [containerNodeIds, nodes],
  );
  const visibleNodeIds = useMemo(
    () => new Set(canvasNodesForMode.map((node) => node.id)),
    [canvasNodesForMode],
  );

  // Filter visible nodes by search query.
  const filteredNodes = useMemo(() => {
    if (!canvasSearchQuery.trim()) return canvasNodesForMode;
    const q = canvasSearchQuery.toLowerCase();
    return canvasNodesForMode.filter((n) => {
      const d = n.data as Record<string, unknown>;
      const text = [
        d.description, d.title, d.text, d.dialogue, d.label,
        (d as any).shotId, (d as any).name,
      ].filter(Boolean).join(' ').toLowerCase();
      return text.includes(q);
    });
  }, [canvasNodesForMode, canvasSearchQuery]);
  const filteredNodeIds = useMemo(
    () => new Set(filteredNodes.map((node) => node.id)),
    [filteredNodes],
  );
  const collapsedChildIds = useMemo(() => {
    const collapsedParents = new Set(
      nodes
        .filter((node) => (
          (node.type === 'shotContainer' || node.data?.type === 'shotContainer') &&
          (node.data as Record<string, unknown> | undefined)?.expanded === false
        ))
        .map((node) => node.id),
    );
    const hidden = new Set<string>();
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of nodes) {
        if (!node.parentId) continue;
        if (collapsedParents.has(node.parentId) || hidden.has(node.parentId)) {
          if (!hidden.has(node.id)) {
            hidden.add(node.id);
            changed = true;
          }
        }
      }
    }
    return hidden;
  }, [nodes]);
  const flowNodesById = useMemo(
    () => new Map(flowNodes.map((node) => [node.id, node] as const)),
    [flowNodes],
  );
  const selectedNodeIds = useMemo(
    () => flowNodes.filter((node) => node.selected).map((node) => node.id),
    [flowNodes],
  );
  const selectedNodeTypes = useMemo(
    () => [
      ...new Set(
        flowNodes
          .filter((node) => node.selected)
          .map((node) => getNodeCanvasType(node))
          .filter(Boolean),
      ),
    ] as CanvasNodeType[],
    [flowNodes],
  );
  const selectedNodeIdSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedCanvasNodes = useMemo(
    () => flowNodes
      .filter((node) => !containerNodeIds || containerNodeIds.has(node.id))
      .filter((node) => (
      node.selected
      && !node.parentId
      && !collapsedChildIds.has(node.id)
      )),
    [collapsedChildIds, containerNodeIds, flowNodes],
  );
  const selectionToolbarPos = useMemo(() => {
    if (selectedCanvasNodes.length < 2) return null;
    const selectedNodeById = new Map(flowNodes.map((node) => [node.id, node] as const));
    const bounds = selectedCanvasNodes.reduce(
      (result, node) => {
        const liveNode = selectedNodeById.get(node.id) ?? node;
        const position = getAbsoluteNodePosition(liveNode, selectedNodeById);
        const width = getNodeDimension(liveNode, 'width', 280);
        const height = getNodeDimension(liveNode, 'height', 200);
        return {
          left: Math.min(result.left, position.x),
          top: Math.min(result.top, position.y),
          right: Math.max(result.right, position.x + width),
          bottom: Math.max(result.bottom, position.y + height),
        };
      },
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
    const centerX = ((bounds.left + bounds.right) / 2) * renderViewport.zoom + renderViewport.x;
    const top = bounds.top * renderViewport.zoom + renderViewport.y;
    const bottom = bounds.bottom * renderViewport.zoom + renderViewport.y;
    return computeFloatingLayout(
      { x: centerX, top, bottom },
      window.innerHeight,
    ).toolbarPos;
  }, [flowNodes, renderViewport, selectedCanvasNodes]);
  const viewportNodeIds = useMemo(() => {
    if (!viewportCullingReady || flowNodes.length <= CANVAS_CULL_THRESHOLD) return null;
    const width = reactFlowWrapper.current?.clientWidth ?? 0;
    const height = reactFlowWrapper.current?.clientHeight ?? 0;
    if (width <= 0 || height <= 0) return null;
    return getViewportNodeIds(flowNodes, flowNodesById, renderViewport, width, height);
  }, [
    flowNodes,
    flowNodesById,
    renderViewport,
    viewportCullingReady,
  ]);
  const renderedNodes = useMemo(
    () => {
      const canReuseFlowNodes = (
        canvasMode === 'overview'
        && !canvasSearchQuery.trim()
        && !viewportNodeIds
        && collapsedChildIds.size === 0
        && !flowNodes.some((node) => (
          getNodeCanvasType(node) === 'frameNode'
          && node.dragHandle !== '.canvas-frame-drag-handle'
        ))
      );
      if (canReuseFlowNodes) return flowNodes;

      return filteredNodes
      .filter((node) => (
        !viewportNodeIds
        || viewportNodeIds.has(node.id)
        || selectedNodeIdSet.has(node.id)
      ))
      .map((node) => {
      const flowNode = flowNodesById.get(node.id) ?? node;
      // React Flow owns the actual selection state. `selectedNodeIds` is only
      // a local mirror used to keep selected nodes inside a culled viewport;
      // using it to override `selected` makes deselection bounce forever.
      const isSelected = Boolean(flowNode.selected);
      const isFrame = getNodeCanvasType(flowNode) === 'frameNode';
      const dragHandle = isFrame ? '.canvas-frame-drag-handle' : undefined;
      // Frames must paint underneath the nodes they contain. Express that with
      // an explicit z-index instead of reordering the node array, because
      // reordering makes React Flow remount and re-measure the whole graph.
      const nextZIndex = isFrame ? 0 : 1;
      const isHidden = collapsedChildIds.has(node.id);

      // Reuse the existing object whenever nothing about this node changed.
      // Building a fresh object for every node on every selection change made
      // React Flow treat the whole graph as new, which re-measured nodes and
      // nudged the layout.
      if (
        flowNode.selected === isSelected
        && flowNode.zIndex === nextZIndex
        && flowNode.dragHandle === dragHandle
        && Boolean(flowNode.hidden) === isHidden
      ) {
        return flowNode;
      }

      return {
        ...flowNode,
        zIndex: nextZIndex,
        ...(dragHandle ? { dragHandle } : null),
        ...(isHidden ? { hidden: true } : null),
        selected: isSelected,
      };
      });
    },
    [
      canvasMode,
      canvasSearchQuery,
      collapsedChildIds,
      filteredNodes,
      flowNodes,
      flowNodesById,
      selectedNodeIdSet,
      viewportNodeIds,
    ],
  );
  const renderedNodeIds = useMemo(
    () => new Set(renderedNodes.filter((node) => !node.hidden).map((node) => node.id)),
    [renderedNodes],
  );
  const visibleEdges = useMemo(
    () => edges
      .filter((edge) => {
        if (!renderedNodeIds.has(edge.source) || !renderedNodeIds.has(edge.target)) return false;
        return !canvasSearchQuery.trim()
          || (filteredNodeIds.has(edge.source) && filteredNodeIds.has(edge.target));
      })
      // Older persisted edges may omit their handle, while all current
      // pipeline nodes expose the shared right-side handle. Normalize those
      // edges at the render boundary so old graphs remain connectable.
      .map((edge) => {
        const sourceType = getNodeCanvasType(flowNodesById.get(edge.source));
        const normalizedEdge = sourceType && PIPELINE_SOURCE_NODE_TYPES.has(sourceType)
          ? edge.sourceHandle === 'pipeline-output'
            ? edge
            : { ...edge, sourceHandle: 'pipeline-output' }
          : edge;
        const edgeWithFrameLayer = isCanvasFrameBoundaryEdge(edge, flowNodes)
          ? {
              ...normalizedEdge,
              zIndex: Math.max(
                typeof normalizedEdge.zIndex === 'number' && Number.isFinite(normalizedEdge.zIndex)
                  ? normalizedEdge.zIndex
                  : 0,
                FRAME_BOUNDARY_EDGE_Z_INDEX,
              ),
            }
          : normalizedEdge;
        return {
          ...edgeWithFrameLayer,
          data: {
            ...edgeWithFrameLayer.data,
            showEdgeDetails: edgeDetailMode === 'full',
          },
        };
      }),
    [canvasSearchQuery, edgeDetailMode, edges, filteredNodeIds, flowNodes, flowNodesById, renderedNodeIds],
  );

  const [connectMenu, setConnectMenu] = useState<{
    sourceNodeIds: string[];
    targetNodeId: string | null;
    screenPos: { x: number; y: number };
  } | null>(null);
  const [edgeEditPanel, setEdgeEditPanel] = useState<{
    edge: Edge;
    screenPos: { x: number; y: number };
  } | null>(null);
  const handleExtractedBusinessAction = useCallback((
    businessAction: string,
    payload: Record<string, unknown>,
    sourceNodeIds: string[],
  ) => {
    if (businessAction !== 'batch_create_assets') return;
    if (String(payload.source ?? '') !== 'ai_extract_resources') return;
    const sourceNodeId = sourceNodeIds[0];
    const assets = Array.isArray(payload.assets) ? payload.assets : [];
    if (!sourceNodeId || assets.length === 0) return;
    createExtractedResourceCanvasNodes(sourceNodeId, assets);
  }, []);
  const { handleAction, handleBatchAction, runningActionId, batchProgress } = useActionHandler({
    onBusinessAction: handleExtractedBusinessAction,
  });
  const [batchDialog, setBatchDialog] = useState<{ action: string; nodes: { id: string; data: CanvasNodeData }[] } | null>(null);
  const setGlobalProviderConfig = useProjectStore((s) => s.setProviderConfig);
  const setProviderConfigStatus = useProjectStore((s) => s.setProviderConfigStatus);
  const contextMenuOpenRef = useRef(false);
  const dragHappenedRef = useRef(false);
  const pushState = useProjectStore((s) => s.pushState);
  const handleChainAction = useProjectStore((s) => s.handleChainAction);

  const handleFrameGenerate = useCallback((
    frameId: string,
    targetType: 'imageNode' | 'videoNode' = 'imageNode',
  ) => {
    if (!CANVAS_FRAMES_ENABLED) return;
    const store = useProjectStore.getState();
    const frame = store.canvasNodes.find((node) => node.id === frameId);
    if (!frame) return;
    const targetNodes = collectCanvasFrameDescendants(frameId, store.canvasNodes)
      .filter((node) => {
        if (node.type !== targetType && node.data?.type !== targetType) return false;
        const data = node.data as Record<string, unknown>;
        const status = String(store.nodeStatusMap[node.id] ?? data.status ?? '').toLowerCase();
        const mediaUrl = targetType === 'imageNode'
          ? String(data.src ?? data.imageUrl ?? '').trim()
          : String(data.src ?? data.videoUrl ?? '').trim();
        return !mediaUrl && !status.includes('generating');
      });
    if (targetNodes.length === 0) {
      return;
    }
    setToolbarPos(null);
    void handleBatchAction(
      targetType === 'imageNode' ? FRAME_BATCH_IMAGE_ACTION : FRAME_BATCH_VIDEO_ACTION,
      targetNodes.map((node) => ({ id: node.id, data: node.data as CanvasNodeData })),
    );
  }, [handleBatchAction]);

  useEffect(() => {
    const handler = (event: Event) => {
      const frameId = String(
        (event as CustomEvent<{ frameId?: string }>).detail?.frameId ?? '',
      ).trim();
      if (frameId) handleFrameGenerate(frameId);
    };
    window.addEventListener('canvas:generateFrame', handler);
    return () => window.removeEventListener('canvas:generateFrame', handler);
  }, [handleFrameGenerate]);

  const handleDerivedToolbarAction = useCallback((
    action: NodeAction,
    selectedNodes: { id: string; data: CanvasNodeData }[],
  ): boolean => {
    type DerivedTargetType = Exclude<CanvasNodeType, 'shotContainer' | 'shotNode' | 'chapterNode'>;
    if (action.id === 'generate_shot_videos' || action.id === 'chain_shot_to_video') {
      if (selectedNodes.length !== 1) return false;
      const source = selectedNodes[0];
      const sourceType = String(source.data.type ?? '');
      if (
        action.id === 'generate_shot_videos'
        && sourceType !== 'storyboardTableNode'
      ) return false;
      if (
        action.id === 'chain_shot_to_video'
        && sourceType !== 'shotContainer'
      ) return false;

      const targetNodeIds = sourceType === 'storyboardTableNode'
        ? createStoryboardVideoNodes(source.id)
        : [
            createDerivedCanvasNode(source.id, 'videoNode', {
              generationMode: 'text_to_video',
              source: 'shot_to_video',
              lastActionId: 'gen_video',
            }),
          ].filter((nodeId): nodeId is string => Boolean(nodeId));
      if (targetNodeIds.length === 0) {
        useProjectStore.getState().setNodeStatus(
          source.id,
          'failed',
          sourceType === 'storyboardTableNode'
            ? '分镜表中没有可转换的镜头'
            : '当前分镜没有可处理的内容',
        );
        return true;
      }

      setToolbarPos(null);
      const canvasStore = useProjectStore.getState();
      canvasStore.setSelectedShotId('');
      canvasStore.setSelectedScriptNodeId('');
      canvasStore.setActiveCanvasNodeId(targetNodeIds[0]);
      const videoAction: NodeAction = {
        id: 'gen_video',
        label: '生成分镜视频',
        icon: 'Video',
        nodeTypes: ['videoNode'],
      };

      void (async () => {
        for (const targetNodeId of targetNodeIds) {
          const current = useProjectStore.getState();
          const targetNode = current.canvasNodes.find((node) => node.id === targetNodeId);
          if (!targetNode || String(targetNode.data?.type ?? targetNode.type) !== 'videoNode') continue;
          const targetData = targetNode.data as Record<string, unknown>;
          const status = String(current.nodeStatusMap[targetNodeId] ?? targetData.status ?? '').toLowerCase();
          const videoUrl = String(targetData.src ?? targetData.videoUrl ?? '').trim();
          if (status.includes('generating') || videoUrl) continue;
          await handleAction(videoAction, [{
            id: targetNode.id,
            data: targetNode.data as CanvasNodeData,
          }]);
        }
      })();
      return true;
    }

    const derivedTargetTypes: Record<string, DerivedTargetType> = {
      novel_to_script: 'textNode',
      gen_narration_1st: 'textNode',
      gen_narration_3rd: 'textNode',
      expand: 'textNode',
      polish: 'textNode',
      optimize_prompt: 'textNode',
      rewrite_shot: 'textNode',
      expand_shot: 'textNode',
      gen_shot_prompt: 'textNode',
      split_shot: 'textNode',
      generate_storyboard_table: 'storyboardTableNode',
      gen_shot_image: 'imageNode',
      gen_three_view: 'imageNode',
      gen_scene: 'imageNode',
      gen_storyboard: 'imageNode',
      style_transfer: 'imageNode',
      remove_bg: 'imageNode',
      image_to_image: 'imageNode',
      image_upscale: 'imageNode',
      portrait_retouch: 'imageNode',
      cinematic_color_grade: 'imageNode',
      gen_video: 'videoNode',
      adjust_camera: 'videoNode',
      add_voiceover: 'videoNode',
      adjust_speed: 'videoNode',
      set_transition: 'videoNode',
      gen_audio: 'audioNode',
      audio_to_video: 'videoNode',
    };
    const targetType = derivedTargetTypes[action.id];
    const isMerge = action.id === 'merge_images';

    if (!targetType && !isMerge) {
      return false;
    }
    if (isMerge && selectedNodes.length < 2) return false;
    if (!isMerge && selectedNodes.length !== 1) return false;
    const resolvedTargetType: DerivedTargetType = isMerge ? 'imageNode' : targetType!;

    const source = selectedNodes[0];
    const sourceData = source.data as Record<string, unknown>;
    const sourceText = [
      sourceData.text,
      sourceData.prompt,
      sourceData.description,
      sourceData.content,
    ]
      .map((value) => String(value ?? '').trim())
      .find(Boolean) ?? '';
    const sourceType = String(sourceData.type ?? '');
    if (
      !sourceText
      && ['textNode', 'shotContainer', 'shotNode', 'storyboardTableNode'].includes(sourceType)
      && action.id !== 'generate_storyboard_table'
    ) {
      useProjectStore.getState().setNodeStatus(source.id, 'failed', '当前节点没有可处理的内容');
      return true;
    }

    const isCharacter = action.id === 'gen_character_sheet';
    const isScene = action.id === 'gen_scene_sheet';
    const targetPrompt = isCharacter
      ? `请从以下文本中提取主要人物，并生成角色设定图。重点表现人物的服装、发型、体态和关键道具。\n\n${sourceText}`
      : isScene
        ? `请从以下文本中提取核心场景，并生成场景设定图。重点表现空间布局、材质、光源和陈设。\n\n${sourceText}`
        : undefined;
    const targetNodeId = createDerivedCanvasNode(
      isMerge ? selectedNodes.map((node) => node.id) : source.id,
      resolvedTargetType,
      {
        ...(targetPrompt ? { prompt: targetPrompt } : {}),
        ...(action.id === 'novel_to_script'
          ? { conversionType: 'script', text: '' }
          : {}),
        ...(isCharacter || isScene
          ? {
              extractionType: isCharacter ? 'character' : 'scene',
              generationMode: 'text_to_image',
            }
          : {}),
        ...(targetType === 'textNode' && action.id !== 'novel_to_script'
          ? { text: '' }
          : {}),
      },
    );
    if (!targetNodeId) {
      useProjectStore.getState().setNodeStatus(source.id, 'failed', '无法创建派生节点');
      return true;
    }

    const targetNode = useProjectStore.getState().canvasNodes.find((node) => node.id === targetNodeId);
    if (!targetNode) return true;
    setToolbarPos(null);
    // The source may still be selected by the script panel. Clear that
    // semantic selection before React Flow observes the newly selected output
    // node, otherwise the selection-sync effect toggles source/output forever.
    const canvasStore = useProjectStore.getState();
    canvasStore.setSelectedShotId('');
    canvasStore.setSelectedScriptNodeId('');
    canvasStore.setActiveCanvasNodeId(targetNode.id);
    const targetAction = action.id === 'merge_images'
      ? { ...action, nodeTypes: ['imageNode'] as CanvasNodeType[] }
      : action;
    void handleAction(targetAction, [{
      id: targetNode.id,
      data: targetNode.data as CanvasNodeData,
    }]);
    return true;
  }, [handleAction]);

  const handleBatchGenerateImages = useCallback((
    action: NodeAction,
    selectedNodes: { id: string; data: CanvasNodeData }[],
  ): boolean => {
    if (action.id !== 'batch_generate_images' || selectedNodes.length < 2) return false;
    const targetIds = createDerivedCanvasNodes(selectedNodes.map((source, index) => ({
      sourceNodeId: source.id,
      targetType: 'imageNode',
      updates: {
        generationMode: 'storyboard_to_image',
      },
      positionOffset: { y: index * 220 },
    })));
    const targetNodes = targetIds
      .map((targetId) => {
        return useProjectStore.getState().canvasNodes.find((node) => node.id === targetId);
      })
      .filter((node): node is CanvasNode => Boolean(node));
    if (targetNodes.length === 0) return true;
    setToolbarPos(null);
    void handleBatchAction(action, targetNodes.map((node) => ({
      id: node.id,
      data: node.data as CanvasNodeData,
    })));
    return true;
  }, [handleBatchAction]);
  useEffect(() => {
    const hiddenSelected = nodes.filter((node) => node.selected && collapsedChildIds.has(node.id));
    if (hiddenSelected.length === 0) return;
    const store = useProjectStore.getState();
    store.onNodesChange(
      hiddenSelected.map((node) => ({
        id: node.id,
        type: 'select',
        selected: false,
      }) as any),
    );
    setToolbarPos(null);
  }, [collapsedChildIds, nodes]);

  const handleRetryNode = useCallback((nodeId: string) => {
    const node = useProjectStore.getState().canvasNodes.find((candidate) => candidate.id === nodeId);
    if (!node) return;
    const nodeType = getNodeCanvasType(node);
    if (!nodeType) return;
    const lastActionId = typeof (node.data as Record<string, unknown>)?.lastActionId === 'string'
      ? String((node.data as Record<string, unknown>).lastActionId)
      : '';
    if (lastActionId.startsWith('chain_')) {
      const chainSourceTypes: Record<string, string> = {
        chain_text_to_shot: 'textNode',
        chain_shot_to_image: 'shotContainer',
        chain_split_shot: 'shotContainer',
      };
      let sourceNode = chainSourceTypes[lastActionId] === nodeType ? node : undefined;
      if (!sourceNode) {
        const incoming = useProjectStore.getState().canvasEdges.find((edge) =>
          edge.target === nodeId
            && (edge.data as any)?.relation?.metadata?.generatedBy === lastActionId,
        );
        sourceNode = incoming
          ? useProjectStore.getState().canvasNodes.find((candidate) => candidate.id === incoming.source)
          : undefined;
      }
      if (sourceNode && chainSourceTypes[lastActionId] === getNodeCanvasType(sourceNode)) {
        useProjectStore.getState().setNodeStatus(sourceNode.id, 'generating', '重试中...');
        void handleChainAction(lastActionId, [{
          id: sourceNode.id,
          data: sourceNode.data as CanvasNodeData,
        }]);
      }
      return;
    }
    const retryAction = getActionsForType(nodeType).find((action) => action.id === lastActionId)
      ?? (lastActionId
        ? {
            id: lastActionId,
            label: '重试上次动作',
            icon: 'Sparkles',
            nodeTypes: [nodeType],
          } as NodeAction
        : getActionsForType(nodeType).find((action) => (
            ['gen_shot_image', 'gen_scene', 'gen_video', 'gen_audio', 'polish', 'generate_shot_images'].includes(action.id)
          )));
    if (!retryAction) return;
    useProjectStore.getState().setNodeStatus(nodeId, 'generating', '重试中...');
    void handleAction(retryAction, [{ id: node.id, data: node.data as CanvasNodeData }]);
  }, [handleAction, handleChainAction]);

  useEffect(() => {
    const handler = (event: Event) => {
      const nodeId = String((event as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '');
      if (nodeId) handleRetryNode(nodeId);
    };
    window.addEventListener('canvas:retryNode', handler);
    return () => window.removeEventListener('canvas:retryNode', handler);
  }, [handleRetryNode]);

  const { onNodeDrag, onNodeDragStop: onAlignmentDragStop } = useAlignment();

  const reactFlowInstance = useRef<ReactFlowInstance<CanvasNode, Edge> | null>(null);

  const selectedShotId = useProjectStore((s) => s.selectedShotId);
  const setSelectedShotId = useProjectStore((s) => s.setSelectedShotId);
  const selectedScriptNodeId = useProjectStore((s) => s.selectedScriptNodeId);
  const setSelectedScriptNodeId = useProjectStore((s) => s.setSelectedScriptNodeId);
  // ProjectStore always exposes this action. Do not create a fallback
  // function inside the selector: Zustand uses selector results as the
  // external-store snapshot, and a new fallback on every read can make React
  // 19 consider the snapshot changed forever.
  const setActiveCanvasNodeId = useProjectStore((s) => s.setActiveCanvasNodeId);
  const project = useProjectStore((s) => s.project);
  const isLocalCanvasProject = Boolean(
    project?.localOnly
      || project?.id === 'lovioa-canvas-workspace'
      || project?.id === 'lovioa-workspace-canvas',
  );
  const chapters = useProjectStore((s) => s.chapters);
  const loadCanvasStateFromApi = useProjectStore((s) => s.loadCanvasStateFromApi);
  const storedCanvasNodes = nodes;
  const storedCanvasViewport = useProjectStore((s) => s.canvasViewport);
  const canvasProjectId = useProjectStore((s) => s.canvasProjectId);
  const canvasSource = useProjectStore((s) => s.canvasSource);
  const hasClipboard = useProjectStore((s) => Boolean(s.clipboard?.nodes.length));
  const setCanvasState = useProjectStore((s) => s.setCanvasState);
  const setCanvasViewport = useProjectStore((s) => s.setCanvasViewport);

  // Search should operate on the visible graph only. Hidden selected nodes
  // otherwise remain active and can be deleted or pasted over unexpectedly.
  useEffect(() => {
    if (!canvasSearchQuery.trim()) return;
    const hiddenSelected = canvasNodesForMode.some(
      (node) => node.selected && !filteredNodeIds.has(node.id),
    );
    if (!hiddenSelected) return;

    const store = useProjectStore.getState();
    store.onNodesChange(
      store.canvasNodes
        .filter((node) => node.selected && !filteredNodeIds.has(node.id))
        .map((node) => ({
        id: node.id,
        type: 'select',
        selected: false,
        }) as any),
    );
    setToolbarPos(null);
    setSelectedShotId('');
    setSelectedScriptNodeId('');
  }, [
    canvasSearchQuery,
    filteredNodeIds,
    canvasNodesForMode,
    setSelectedScriptNodeId,
    setSelectedShotId,
  ]);

  // Do not carry overview selections into a focused container. Hidden nodes
  // must not remain targets for the floating toolbar or keyboard shortcuts.
  useEffect(() => {
    if (canvasMode !== 'container') return;
    const hiddenSelected = nodes.some((node) => node.selected && !visibleNodeIds.has(node.id));
    if (!hiddenSelected) return;

    const store = useProjectStore.getState();
    store.onNodesChange(
      store.canvasNodes
        .filter((node) => node.selected && !visibleNodeIds.has(node.id))
        .map((node) => ({
        id: node.id,
        type: 'select',
        selected: false,
        }) as any),
    );
    setToolbarPos(null);
    setSelectedShotId('');
    setSelectedScriptNodeId('');
  }, [
    canvasMode,
    nodes,
    setSelectedScriptNodeId,
    setSelectedShotId,
    visibleNodeIds,
  ]);

  const syncSemanticSelection = useCallback(
    (node: CanvasNode | null | undefined) => {
      const store = useProjectStore.getState();
      const selection = node ? getSemanticSelectionForNode(node) : {};

      if (selection.shotId) {
        if (store.selectedShotId !== selection.shotId || store.selectedScriptNodeId) {
          setSelectedShotId(selection.shotId);
        }
        return;
      }

      if (selection.scriptNodeId) {
        if (store.selectedScriptNodeId !== selection.scriptNodeId || store.selectedShotId) {
          setSelectedScriptNodeId(selection.scriptNodeId);
        }
        return;
      }

      if (store.selectedShotId || store.selectedScriptNodeId) {
        setSelectedShotId('');
      }
    },
    [setSelectedScriptNodeId, setSelectedShotId],
  );

  const loadedCanvasProjectIdRef = useRef<string | null>(null);
  const derived = useDerivedCanvasNodes(chapters);
  const [canvasLoading, setCanvasLoading] = useState(true);
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node] as const)), [nodes]);

  // Entering a container should move the active shot into a usable editing
  // position. Exiting returns to an overview of the full graph.
  const previousCanvasModeRef = useRef(canvasMode);
  useEffect(() => {
    const instance = reactFlowInstance.current;
    if (!instance) {
      previousCanvasModeRef.current = canvasMode;
      return;
    }

    if (canvasMode === 'container' && activeContainerId) {
      const activeNode = nodes.find((node) => node.id === activeContainerId);
      if (activeNode) {
        const position = getAbsoluteNodePosition(activeNode, nodeById);
        const width = getNodeDimension(activeNode, 'width', 400);
        const height = getNodeDimension(activeNode, 'height', 300);
        void instance.setCenter(
          position.x + width / 2,
          position.y + height / 2,
          { zoom: 1.15, duration: 350 },
        );
      }
    } else if (
      canvasMode === 'overview'
      && previousCanvasModeRef.current === 'container'
      && nodes.length > 0
    ) {
      void instance.fitView({ padding: 0.2, duration: 350 });
    }

    previousCanvasModeRef.current = canvasMode;
  }, [activeContainerId, canvasMode, nodeById, nodes]);

  // ── When derived nodes change AND the canvas is empty, populate the canvas ──
  useEffect(() => {
    if (derived.nodes.length === 0) return;
    if (nodes.length > 0) return;
    if (canvasProjectId === project?.id && storedCanvasNodes.length > 0) return;

    setCanvasState(derived.nodes, derived.edges, null, project?.id ?? null, 'derived');
  }, [derived, nodes.length, canvasProjectId, project?.id, storedCanvasNodes.length, setCanvasState]);

  // ── Canvas loading state: show skeleton until nodes are ready ──
  useEffect(() => {
    const hasReadyCanvas = project?.id
      && canvasProjectId === project.id
      && (canvasSource !== 'none' || nodes.length > 0);
    if (hasReadyCanvas) {
      // The API may legitimately return an empty canvas for a new project.
      // A restored graph is also ready as soon as its nodes are available.
      if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = setTimeout(() => setCanvasLoading(false), 100);
    } else if (!project?.id) {
      // No project — show skeleton
      setCanvasLoading(true);
    }
    return () => {
      if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
    };
  }, [canvasProjectId, project?.id, canvasSource, nodes.length]);

  // ── Load provider config when project changes ──
  useEffect(() => {
    if (!project?.id) {
      setGlobalProviderConfig(null);
      setProviderConfigStatus('idle');
      return;
    }

    const builtInConfig = getBuiltInCanvasProviderConfig();
    let cancelled = false;
    setGlobalProviderConfig(builtInConfig);
    setProviderConfigStatus('ready');

    // The standalone canvas uses the models already wired into this app.
    // Do not block its node controls on the optional comic provider endpoint.
    if (isLocalCanvasProject) return;

    setProviderConfigStatus('loading');
    const request = api.getProviderConfig(project.id);

    request.then((res) => {
      if (cancelled) return;

      const succeeded = res.ok === true || ('code' in res && res.code === 0);
      if (succeeded && isUsableCanvasProviderConfig(res.data)) {
        setGlobalProviderConfig(
          res.data,
        );
        setProviderConfigStatus('ready');
        return;
      }

      setGlobalProviderConfig(builtInConfig);
      setProviderConfigStatus('ready');
    }).catch((error) => {
      if (cancelled) return;
      setGlobalProviderConfig(builtInConfig);
      setProviderConfigStatus('ready');
    });

    return () => {
      cancelled = true;
    };
  }, [
    isLocalCanvasProject,
    project?.id,
    setGlobalProviderConfig,
    setProviderConfigStatus,
  ]);

  // ── Restore persisted canvas state on mount (before chapter sync) ──
  useEffect(() => {
    if (!project?.id || isLocalCanvasProject) return;

    // Project changed: load API state
    if (loadedCanvasProjectIdRef.current !== project.id) {
      loadedCanvasProjectIdRef.current = project.id;
      const hasCurrentProjectCanvas = canvasProjectId === project.id
        && (canvasSource !== 'none' || nodes.length > 0);
      if (hasCurrentProjectCanvas) {
        return;
      }
      // Clear stale nodes before starting hydration. A cached layout can be
      // applied synchronously, so clearing after the call would erase it.
      setCanvasState([], [], null, project.id, 'api');
      // Workspace already loads chapters before restoring the canvas. Avoid
      // reloading them here because setChapters syncs a derived graph and can
      // overwrite a persisted graph with custom media nodes during startup.
      loadCanvasStateFromApi(project.id, { skipLoadChapters: true }).catch((e) =>
        console.warn('[CanvasView] Failed to load canvas state:', e)
      );
      return;
    }

  }, [
    canvasProjectId,
    canvasSource,
    isLocalCanvasProject,
    nodes.length,
    project?.id,
    loadCanvasStateFromApi,
    setCanvasState,
  ]);

  // ── canvas:focusNode custom event listener (e.g. from RelationPanel) ──
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const targetIds = Array.isArray(detail?.nodeIds)
        ? detail.nodeIds.map(String).filter(Boolean)
        : detail?.nodeId
          ? [String(detail.nodeId)]
          : [];
      if (targetIds.length === 0) return;

      const store = useProjectStore.getState();
      setToolbarPos(null);
      // Select only the target node, deselect all others
      store.onNodesChange(
        store.canvasNodes.map((n) => ({
          id: n.id,
          type: 'select',
          selected: targetIds.includes(n.id),
        }) as any),
      );

      const currentNode = store.canvasNodes.find((node) => targetIds.includes(node.id));
      const primaryNode = currentNode;
      setActiveCanvasNodeId(primaryNode?.id ?? '');
      if (primaryNode && reactFlowInstance.current) {
        const nodeById = new Map(store.canvasNodes.map((node) => [node.id, node] as const));
        const absolutePosition = getAbsoluteNodePosition(primaryNode, nodeById);
        reactFlowInstance.current.setCenter(
          absolutePosition.x + getNodeDimension(primaryNode, 'width', 200) / 2,
          absolutePosition.y + getNodeDimension(primaryNode, 'height', 200) / 2,
          { zoom: 1.5, duration: 400 },
        );
        if (targetIds.length === 1) {
          syncSemanticSelection(primaryNode);
        } else {
          setSelectedShotId('');
        }
      }
    };
    window.addEventListener('canvas:focusNode', handler);
    return () => window.removeEventListener('canvas:focusNode', handler);
  }, [setActiveCanvasNodeId, setSelectedShotId, syncSemanticSelection]);

  // ── canvas:autoLayout event listener — frame the reorganized graph ──
  useEffect(() => {
    const handleAutoLayout = () => {
      const instance = reactFlowInstance.current;
      if (!instance) return;
      window.setTimeout(() => {
        instance.fitView({ padding: 0.2, duration: 350 });
      }, 260);
    };
    window.addEventListener('canvas:autoLayout', handleAutoLayout);
    return () => window.removeEventListener('canvas:autoLayout', handleAutoLayout);
  }, []);

  // Expose a fit-only command for the lightweight canvas workspace toolbar.
  useEffect(() => {
    const handleFitView = () => {
      const instance = reactFlowInstance.current;
      if (!instance) return;
      void instance.fitView({ padding: 0.2, duration: 300 });
    };
    window.addEventListener('canvas:fitView', handleFitView);
    return () => window.removeEventListener('canvas:fitView', handleFitView);
  }, []);

  // ── canvas:zoomIn / canvas:zoomOut custom event listeners ──
  useEffect(() => {
    const zoomInHandler = () => {
      const instance = reactFlowInstance.current;
      if (!instance) return;
      const { zoomIn } = instance;
      zoomIn({ duration: 200 });
    };
    const zoomOutHandler = () => {
      const instance = reactFlowInstance.current;
      if (!instance) return;
      const { zoomOut } = instance;
      zoomOut({ duration: 200 });
    };
    window.addEventListener('canvas:zoomIn', zoomInHandler);
    window.addEventListener('canvas:zoomOut', zoomOutHandler);
    return () => {
      window.removeEventListener('canvas:zoomIn', zoomInHandler);
      window.removeEventListener('canvas:zoomOut', zoomOutHandler);
    };
  }, []);

  // ── canvas:shotsReordered custom event listener (from GalleryPanel) ──
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const shotIds: string[] = Array.isArray(detail?.shotIds)
        ? detail.shotIds.map(String).filter(Boolean)
        : [];
      const nodeIds: string[] = Array.isArray(detail?.nodeIds)
        ? detail.nodeIds.map(String).filter(Boolean)
        : [];

      if (shotIds.length === 0) return;

      const store = useProjectStore.getState();
      const prevNodes = store.canvasNodes;
      const nodeIdOrder = nodeIds.length === shotIds.length
        ? nodeIds
        : shotIds;
      // Reorder shotContainer nodes to match the new order
      const shotContainerNodes = prevNodes.filter(
        (n) => n.type === 'shotContainer' || n.data?.type === 'shotContainer'
      );
      const otherNodes = prevNodes.filter(
        (n) => n.type !== 'shotContainer' && n.data?.type !== 'shotContainer'
      );

      // Build a map for quick lookup
      const nodeById = new Map(shotContainerNodes.map((n) => [n.id, n]));
      const nodeByShotId = new Map(
        shotContainerNodes.map((n) => {
          const shotId = n.data?.shotId || n.data?.shot_id || n.id;
          return [shotId, n];
        })
      );

      // Reorder shot containers based on shotIds
      const reorderedShotContainers: CanvasNode[] = [];
      for (let i = 0; i < shotIds.length; i++) {
        const shotId = shotIds[i];
        const node = nodeById.get(nodeIdOrder[i])
          || nodeByShotId.get(shotId)
          || nodeById.get(shotId);
        if (node) {
          // Gallery order is a visual left-to-right storyboard lane.
          const baseY = 40;
          const spacing = 300;
          reorderedShotContainers.push({
            ...node,
            position: {
              x: 680 + i * spacing,
              y: node.position?.y ?? baseY,
            },
          });
        }
      }

      // Keep the chapter/shot source of truth aligned with the gallery order.
      // The backend reorder endpoint applies this order within each chapter.
      const orderByShotId = new Map(shotIds.map((shotId, index) => [shotId, index]));
      const nextChapters = store.chapters.map((chapter) => {
        const original = [...chapter.shots];
        const ordered = original
          .map((shot, originalIndex) => ({
            shot,
            originalIndex,
            order: orderByShotId.get(String(shot.id)),
          }))
          .sort((a, b) => {
            if (a.order === undefined && b.order === undefined) return a.originalIndex - b.originalIndex;
            if (a.order === undefined) return 1;
            if (b.order === undefined) return -1;
            return a.order - b.order;
          })
          .map(({ shot }, index) => ({ ...shot, shotIndex: index }));
        return { ...chapter, shots: ordered };
      });

      store.pushState();
      store.setChapters(nextChapters);
      store.setCanvasState(
        [...otherNodes, ...reorderedShotContainers],
        store.canvasEdges,
        null,
        store.canvasProjectId,
      );
      void store.persistCanvasState();
      if (store.project?.id) {
        void store.syncChaptersToBackend(store.project.id);
      }
    };

    window.addEventListener('canvas:shotsReordered', handler);
    return () => window.removeEventListener('canvas:shotsReordered', handler);
  }, []);

  // onInit stored via onInit callback
  // const onInit = useCallback...

  const onMoveEnd = useCallback(
    (_event: any, viewport: Viewport) => {
      const store = useProjectStore.getState();
      // React Flow emits an initial move event before the persisted graph and
      // viewport have been reconciled. Treating it as a user mutation can
      // abort the restore request and leave every node outside the render
      // culling window.
      if (
        !fitViewExecutedRef.current
        || !store.project?.id
        || store.canvasProjectId !== store.project.id
        || store.canvasNodes.length === 0
      ) {
        return;
      }
      setRenderViewport(viewport);
      updateEdgeDetailMode(viewport.zoom);
      setViewportCullingReady(true);
      // 保存视口到 store
      setCanvasViewport(viewport);
    },
    [setCanvasViewport, updateEdgeDetailMode],
  );

  const onMove = useCallback(
    (_event: any, viewport: Viewport) => {
      // Keep the external toolbar visually attached while panning or zooming.
      // Do not update culling or persistence during the initial restore pass.
      if (!fitViewExecutedRef.current) return;
      renderViewportRef.current = viewport;
      if (renderViewportRafRef.current !== null) return;
      renderViewportRafRef.current = requestAnimationFrame(() => {
        renderViewportRafRef.current = null;
        const nextViewport = renderViewportRef.current;
        setRenderViewport(nextViewport);
        updateEdgeDetailMode(nextViewport.zoom);
      });
    },
    [updateEdgeDetailMode],
  );

  useEffect(() => () => {
    if (renderViewportRafRef.current !== null) {
      cancelAnimationFrame(renderViewportRafRef.current);
    }
  }, []);

  const onCanvasDoubleClick = useCallback((event: React.MouseEvent) => {
    // React Flow does not expose a pane double-click callback. The root
    // double-click bubbles from the pane, so ignore anything inside a node.
    if ((event.target as HTMLElement).closest('.react-flow__node')) return;
    event.preventDefault();
    contextMenuOpenRef.current = true;
    setToolbarPos(null);
    setContextMenu({ x: event.clientX, y: event.clientY, parentId: undefined });
  }, []);

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: CanvasNode) => {
      event.preventDefault();
      event.stopPropagation();

      const store = useProjectStore.getState();
      const targetNode = store.canvasNodes.find((candidate) => candidate.id === node.id) ?? node;
      const selectedNodes = store.canvasNodes.filter((candidate) => candidate.selected);
      const keepSelection = targetNode.selected && selectedNodes.length > 1;
      const nextSelectedNodes = keepSelection ? selectedNodes : [targetNode];

      if (!keepSelection) {
        store.onNodesChange(
          store.canvasNodes.map((candidate) => ({
            id: candidate.id,
            type: 'select',
            selected: candidate.id === targetNode.id,
          }) as any),
        );
      }

      contextMenuOpenRef.current = true;
      setToolbarPos(null);
      setConnectMenu(null);
      setEdgeEditPanel(null);
      setContextMenu({ x: event.clientX, y: event.clientY, nodeId: targetNode.id });
      setActiveCanvasNodeId(targetNode.id);

      if (nextSelectedNodes.length === 1) {
        syncSemanticSelection(targetNode);
      } else {
        setSelectedShotId('');
        setSelectedScriptNodeId('');
      }
    },
    [
      setActiveCanvasNodeId,
      setSelectedScriptNodeId,
      setSelectedShotId,
      syncSemanticSelection,
    ],
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    const types = Array.from(event.dataTransfer.types ?? []);
    const effectAllowed = String(event.dataTransfer.effectAllowed || '').toLowerCase();
    const isCopyPayload = types.includes(CANVAS_CHAPTER_MIME)
      || types.includes('application/moodboard-item');
    // Chapter previews and moodboard items create new nodes. Asset-library
    // items retain their move semantics.
    event.dataTransfer.dropEffect = isCopyPayload
      || !['move', 'copymove'].includes(effectAllowed)
      ? 'copy'
      : 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const instance = reactFlowInstance.current;
      if (!instance) return;
      const position = instance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const chapterRaw = event.dataTransfer.getData(CANVAS_CHAPTER_MIME);
      if (chapterRaw) {
        try {
          const chapter = JSON.parse(chapterRaw) as CanvasChapterDragPayload;
          if (!chapter.title || typeof chapter.content !== 'string') return;
          const newNode: CanvasNode = {
            id: `text_${genId().replace(/^id_/, '')}`,
            type: 'textNode',
            position,
            data: {
              ...defaultNodeData('textNode'),
              type: 'textNode',
              text: chapter.content,
              title: chapter.title,
              label: chapter.title,
              chapterId: chapter.id,
              chapterIndex: chapter.index,
              sourceTitle: chapter.title,
              width: 420,
              height: 280,
              source: 'canvas_novel_preview',
            } as CanvasNodeData,
          };
          const store = useProjectStore.getState();
          store.pushState();
          store.setCanvasState(
            [...store.canvasNodes, newNode],
            store.canvasEdges,
            null,
            store.canvasProjectId,
          );
          void store.persistCanvasState();
          return;
        } catch {
          return;
        }
      }

      // 处理从灵感板拖入
      const moodboardRaw = event.dataTransfer.getData('application/moodboard-item');
      if (moodboardRaw) {
        try {
          const item = JSON.parse(moodboardRaw);
          const newNode: CanvasNode = {
            id: `node_${Date.now()}`,
            type: 'imageNode',
            position,
            data: {
              type: 'imageNode',
              src: item.imageUrl || '',
              alt: item.label || '灵感图',
              width: 200,
              height: 200,
              label: item.label,
              tags: item.tags,
            } as CanvasNodeData,
          };
          const store = useProjectStore.getState();
          store.pushState();
          store.setCanvasState([...store.canvasNodes, newNode], store.canvasEdges, null, store.canvasProjectId);
          void store.persistCanvasState();
          return;
        } catch {
          // fall through to default handling
        }
      }

      const raw = event.dataTransfer.getData('application/json');
      if (!raw) return;
      let item: AssetLibraryItem;
      try {
        item = JSON.parse(raw);
      } catch {
        return;
      }

      // 验证节点类型是否有效
      const VALID_NODE_TYPES: CanvasNodeType[] = [
        'shotContainer', 'imageNode', 'videoNode', 'textNode',
        'audioNode', 'storyboardTableNode', 'shotNode', 'chapterNode',
      ];
      if (!VALID_NODE_TYPES.includes(item.nodeType)) {
        console.warn('无效的节点类型:', item.nodeType);
        return;
      }

      const createdType = item.nodeType === 'shotContainer' ? 'storyboardTableNode' : item.nodeType;
      const mergedData = {
        ...(defaultNodeData(createdType) as CanvasNodeData),
        ...item.nodeData,
        type: createdType,
      } as CanvasNodeData;
      const newNode: CanvasNode = {
        id: `node_${genId().replace(/^id_/, '')}`,
        type: createdType,
        position,
        data: mergedData,
      };
      const store = useProjectStore.getState();
      store.pushState();
      store.setCanvasState([...store.canvasNodes, newNode], store.canvasEdges, null, store.canvasProjectId);
      void store.persistCanvasState();
    },
    [],
  );

  const handleCreateNode = useCallback(
    (type: CanvasNodeType, screenPos: { x: number; y: number }, shotId?: string, parentId?: string) => {
      if (type === 'frameNode' && !CANVAS_FRAMES_ENABLED) return;
      const instance = reactFlowInstance.current;
      if (!instance) return;
      const flowPosition = instance.screenToFlowPosition({
        x: screenPos.x,
        y: screenPos.y,
      });
      const createdType = type === 'shotContainer' ? 'storyboardTableNode' : type;
      const baseData = defaultNodeData(createdType);
      const nodeId = `node_${genId().replace(/^id_/, '')}`;
      const resolvedShotId = createdType === 'storyboardTableNode' ? shotId : undefined;
      const store = useProjectStore.getState();

      let position = flowPosition;
      if (parentId) {
        const parentNode = store.canvasNodes.find((n) => n.id === parentId);
        if (parentNode) {
          position = {
            x: flowPosition.x - parentNode.position.x,
          y: flowPosition.y - parentNode.position.y,
        };
        }
      }

      const newNode: CanvasNode = {
        id: nodeId,
        type: createdType,
        position,
        ...(parentId ? { parentId } : {}),
        data: {
          ...baseData,
          ...(resolvedShotId ? { shotId: resolvedShotId, shotIds: [resolvedShotId] } : {}),
        } as CanvasNodeData,
      };
      store.pushState();
      store.setCanvasState([...store.canvasNodes, newNode], store.canvasEdges, null, store.canvasProjectId);
      void store.persistCanvasState();
    },
    [],
  );

  const handleSelectionChange = useCallback(
    ({ nodes: selected }: { nodes: Node[] }) => {
      const selectedCanvasNodes = selected as CanvasNode[];
      setToolbarPos(null);
      const currentActiveNodeId = useProjectStore.getState().activeCanvasNodeId;
      setActiveCanvasNodeId(
        selectedCanvasNodes.some((node) => node.id === currentActiveNodeId)
          ? currentActiveNodeId
          : selectedCanvasNodes.at(-1)?.id ?? '',
      );
      if (selectedCanvasNodes.length === 1) {
        syncSemanticSelection(selectedCanvasNodes[0]);
      } else if (selectedCanvasNodes.length === 0) {
        setSelectedShotId('');
        setSelectedScriptNodeId('');
      } else {
        setSelectedShotId('');
        setSelectedScriptNodeId('');
      }
    },
    [setActiveCanvasNodeId, setSelectedScriptNodeId, setSelectedShotId, syncSemanticSelection],
  );

  // closeContextMenu — may be wired later
  // const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const commitFlowNodePositions = useCallback(() => {
    const store = useProjectStore.getState();
    const flowNodeById = new Map(flowNodesRef.current.map((node) => [node.id, node] as const));
    let changed = false;
    const nextNodes = store.canvasNodes.map((node) => {
      const flowNode = flowNodeById.get(node.id);
      if (!flowNode) {
        return node;
      }

      const positionChanged = flowNode.position.x !== node.position.x
        || flowNode.position.y !== node.position.y;
      const isFrame = getNodeCanvasType(node) === 'frameNode';
      const flowWidth = Number(flowNode.measured?.width ?? flowNode.width);
      const flowHeight = Number(flowNode.measured?.height ?? flowNode.height);
      const frameWidth = isFrame && Number.isFinite(flowWidth) && flowWidth > 0
        ? flowWidth
        : Number((node.data as Record<string, unknown>)?.width ?? node.width);
      const frameHeight = isFrame && Number.isFinite(flowHeight) && flowHeight > 0
        ? flowHeight
        : Number((node.data as Record<string, unknown>)?.height ?? node.height);
      const currentData = node.data as Record<string, unknown>;
      const frameSizeChanged = isFrame
        && Number.isFinite(frameWidth)
        && Number.isFinite(frameHeight)
        && (Number(currentData.width) !== frameWidth || Number(currentData.height) !== frameHeight);

      if (!positionChanged && !frameSizeChanged) return node;

      changed = true;
      const nextNode: CanvasNode = {
        ...node,
        position: { ...flowNode.position },
      };
      if (frameSizeChanged) {
        nextNode.width = frameWidth;
        nextNode.height = frameHeight;
        nextNode.data = {
          ...currentData,
          width: frameWidth,
          height: frameHeight,
        } as CanvasNodeData;
      }
      return nextNode;
    });

    if (!changed) return;
    flowNodesRef.current = nextNodes;
    setFlowNodes(nextNodes);
    store.setCanvasState(nextNodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
  }, [flowNodesRef, setFlowNodes]);

  // ── Handle selection changes (drag-select, click-off) ──
  const handleNodesChange = useCallback(
    (changeSet: any) => {
      const changes = normalizeCanvasChanges(changeSet);
      const geometryChanges = changes.filter(
        (c: any) => c.type === 'position' || c.type === 'dimensions',
      );
      if (geometryChanges.length > 0) {
        const changedNodeIds = [
          ...new Set(geometryChanges.map((change: any) => String(change.id))),
        ];
        window.dispatchEvent(new CustomEvent('canvas:nodeGeometryChanged', {
          detail: { nodeIds: changedNodeIds },
        }));
        setFlowNodes((currentNodes) => {
          const changedNodeIds = geometryChanges
            .filter((change: any) => change.type === 'position')
            .map((change: any) => String(change.id));
          const changedNodes = applyNodeChangesLocal(geometryChanges, currentNodes) as CanvasNode[];
          const nextNodes = expandCanvasFramesForDraggedNodes(changedNodes, changedNodeIds);
          if (sameFlowNodeList(currentNodes, nextNodes)) {
            flowNodesRef.current = currentNodes;
            return currentNodes;
          }
          flowNodesRef.current = nextNodes;
          return nextNodes;
        });
      }

      // A resize only touches `dimensions`. Those changes have to reach the
      // store, otherwise the next render restores the stored size and the
      // handle appears to do nothing. Only frame geometry is committed here:
      // every other node reports dimensions when its media finishes loading,
      // and those are already derived from the rendered element.
      const frameResizeChanges = changes.filter((c: any) => (
        c.type === 'dimensions'
        && c.dimensions
        && c.resizing === false
        && getNodeCanvasType(
          flowNodesRef.current.find((n) => n.id === c.id),
        ) === 'frameNode'
      ));
      for (const change of frameResizeChanges) {
        const store = useProjectStore.getState();
        const contentMin = getCanvasFrameContentMinSize(change.id, store.canvasNodes);
        const width = Math.max(
          FRAME_MIN_WIDTH,
          contentMin.width,
          Math.round(Number(change.dimensions.width)),
        );
        const height = Math.max(
          FRAME_MIN_HEIGHT,
          contentMin.height,
          Math.round(Number(change.dimensions.height)),
        );
        if (!Number.isFinite(width) || !Number.isFinite(height)) continue;
        store.updateCanvasNodeData(change.id, { width, height });
      }

      // Position and frame expansion changes stay local until drag stop.
      // Persisting them during every pointer event makes the canvas lag.
      const persistedChanges = changes.filter(
        (c: any) => c.type !== 'position' && c.type !== 'dimensions',
      );
      if (persistedChanges.length === 0) return;

      // Keep the controlled React Flow value in sync immediately. The Zustand
      // update below is observable on the next render, which otherwise lets
      // the semantic-selection effect issue a competing selection update
      // during the same click.
      setFlowNodes((currentNodes) => {
        const nextNodes = applyNodeChangesLocal(persistedChanges, currentNodes) as CanvasNode[];
        if (sameFlowNodeList(currentNodes, nextNodes)) {
          flowNodesRef.current = currentNodes;
          return currentNodes;
        }
        flowNodesRef.current = nextNodes;
        return nextNodes;
      });

      const hasSelectionChange = persistedChanges.some((c: any) => c.type === 'select');
      const hasStructuralChange = persistedChanges.some(
        (c: any) => c.type === 'add' || c.type === 'remove' || c.type === 'replace',
      );

      // Capture which frames own the nodes about to be removed. The ownership
      // link disappears with the node, so it has to be read beforehand.
      const removedNodeIds: string[] = persistedChanges
        .filter((c: any) => c.type === 'remove')
        .map((c: any) => String(c.id));
      const framesToRefit = new Set<string>();
      if (removedNodeIds.length > 0) {
        const preDeleteNodes = useProjectStore.getState().canvasNodes;
        const preDeleteById = new Map(preDeleteNodes.map((n) => [n.id, n] as const));
        for (const removedId of removedNodeIds) {
          const owner = getCanvasFrameAncestor(
            preDeleteById.get(removedId),
            preDeleteById,
          );
          if (owner) framesToRefit.add(owner.id);
        }
      }

      // React Flow emits the change before this callback updates the store.
      // Capture the pre-change graph so undo restores the actual previous state.
      if (hasStructuralChange) {
        pushState();
      }
      onNodesChange(persistedChanges);

      // Removing a child leaves slack in its frame. Re-fit once the store has
      // the post-delete graph so the border does not keep an empty gap.
      if (framesToRefit.size > 0) {
        const store = useProjectStore.getState();
        const survivingFrames = new Set(
          store.canvasNodes.filter((n) => framesToRefit.has(n.id)).map((n) => n.id),
        );
        if (survivingFrames.size > 0) {
          const tightened = tightenCanvasFrames(store.canvasNodes, survivingFrames);
          if (tightened !== store.canvasNodes) {
            store.setCanvasState(
              tightened,
              store.canvasEdges,
              store.canvasViewport,
              store.canvasProjectId,
            );
            flowNodesRef.current = tightened;
          }
        }
      }

      if (hasSelectionChange) {
        const store = useProjectStore.getState();
        const selectedNodes = store.canvasNodes.filter((n) => n.selected);
        if (selectedNodes.length === 1) {
          syncSemanticSelection(selectedNodes[0]);
        } else if (selectedNodes.length === 0) {
          if (store.selectedShotId || store.selectedScriptNodeId) {
            setSelectedShotId('');
          }
        } else if (store.selectedShotId || store.selectedScriptNodeId) {
          setSelectedShotId('');
        }
      }

    },
    [flowNodesRef, onNodesChange, pushState, setFlowNodes, setSelectedShotId, syncSemanticSelection],
  );

  // ── Track drag start/stop for pushState once per drag ──
  const dragOriginRef = useRef<{ id: string; x: number; y: number } | null>(null);

  const handleNodeDragStop = useCallback(
    (_event: any, node: CanvasNode) => {
      onAlignmentDragStop();
      if (dragHappenedRef.current) {
        dragHappenedRef.current = false;
        commitFlowNodePositions();
        isNodeDraggingRef.current = false;

        // A click that merely selects a node also reports as a drag start and
        // stop. Only re-fit frames when the node actually moved, otherwise
        // selecting a frame would silently resize it under the user.
        const origin = dragOriginRef.current;
        dragOriginRef.current = null;
        const moved = !origin
          || origin.id !== node.id
          || Math.abs(origin.x - node.position.x) > 0.5
          || Math.abs(origin.y - node.position.y) > 0.5;

        // Dragging a frame translates it without changing its contents, so
        // there is nothing to re-fit. Re-fitting here would resize the frame
        // out from under a user who only wanted to move it.
        const draggedNodeIsFrame = isCanvasFrameNode(node);

        if (moved && !draggedNodeIsFrame) {
          // Frames only grow during a drag so the border does not chase the
          // pointer. Once the committed geometry has landed, re-fit any frame
          // that now has slack. This must run after commitFlowNodePositions,
          // otherwise the commit overwrites the tightened geometry with the
          // in-flight snapshot and the frame visibly snaps back and forth.
          const store = useProjectStore.getState();
          const tightened = tightenCanvasFrames(store.canvasNodes, [node.id]);
          if (tightened !== store.canvasNodes) {
            store.setCanvasState(
              tightened,
              store.canvasEdges,
              store.canvasViewport,
              store.canvasProjectId,
            );
            // Keep the drag-local mirror in step so the tightened geometry is
            // what the next render diffs against.
            flowNodesRef.current = tightened;
          }
        }
        // 拖拽后持久化位置
        void useProjectStore.getState().persistCanvasState();
      }
      isNodeDraggingRef.current = false;
      const currentStore = useProjectStore.getState();
      // 如果拖拽的是 shotContainer 类型的节点，同步位置到 chapters 排序
      if (node.data?.type === 'shotContainer' || node.type === 'shotContainer') {
        const nodeData = node.data as Record<string, unknown>;
        const chapterId = nodeData.chapterId as string | undefined;
        if (chapterId) {
          const chapterIndex = currentStore.chapters.findIndex((ch) => ch.id === chapterId);
          if (chapterIndex >= 0) {
            // 按 x 坐标排序同一章节内的所有 shotContainer
            const chapterShots = currentStore.canvasNodes
              .filter((n) => {
                const d = n.data as Record<string, unknown>;
                return (n.type === 'shotContainer' || d?.type === 'shotContainer') && d.chapterId === chapterId;
              })
              .sort((a, b) => a.position.x - b.position.x);
            const shotIds = chapterShots.map((n) => {
              const d = n.data as Record<string, unknown>;
              return (d.shotId || d.shot_id || n.id) as string;
            }).filter(Boolean);
            if (shotIds.length > 0) {
              currentStore.reorderShots(chapterIndex, shotIds);
            }
          }
        }
      }
    },
    [commitFlowNodePositions, flowNodesRef, isNodeDraggingRef, onAlignmentDragStop],
  );

  const handleNodeDragStart = useCallback((_event: any, node: CanvasNode) => {
    isNodeDraggingRef.current = true;
    dragHappenedRef.current = true;
    dragOriginRef.current = {
      id: node.id,
      x: node.position.x,
      y: node.position.y,
    };
    // Capture the graph before React Flow starts emitting position changes.
    // A click that merely selects a node also reports as a drag start/stop
    // pair, so this snapshot may be a duplicate; undo tolerates that but does
    // not shrink the stack, and the alternative (deferring the snapshot until
    // a move is confirmed) loses the pre-drag graph React Flow has already
    // mutated by then.
    pushState();
  }, [isNodeDraggingRef, pushState]);

  // ── Edges change handler with persistence ──
  const handleEdgesChange = useCallback(
    (changeSet: any) => {
      const changes = normalizeCanvasChanges(changeSet);
      const hasChange = changes.some(
        (c: any) => c.type === 'add' || c.type === 'remove' || c.type === 'replace',
      );
      if (hasChange) {
        pushState();
      }
      onEdgesChange(changes);
    },
    [onEdgesChange, pushState],
  );

  // ── Drag-to-connect: track drag start for creating nodes on empty canvas ──
  const dragConnStartRef = useRef<{ nodeId: string | null; handleId: string | null } | null>(null);

  const openConnectMenuForNode = useCallback(
    (sourceNodeId: string, screenPos: { x: number; y: number }) => {
      const store = useProjectStore.getState();
      const selectedIds = store.canvasNodes
        .filter((node) => node.selected)
        .map((node) => node.id);
      const sourceNodeIds = selectedIds.includes(sourceNodeId) && selectedIds.length > 1
        ? selectedIds
        : [sourceNodeId];

      contextMenuOpenRef.current = false;
      setContextMenu(null);
      setEdgeEditPanel(null);
      setToolbarPos(null);
      setConnectMenu({
        sourceNodeIds,
        targetNodeId: null,
        screenPos,
      });
    },
    [],
  );

  // The visible plus handle dispatches this event so node renderers stay
  // decoupled from the canvas-level menu and persistence logic.
  useEffect(() => {
    const handleOpenConnectMenu = (event: Event) => {
      const detail = (event as CustomEvent<{
        sourceNodeId?: string;
        screenPos?: { x: number; y: number };
      }>).detail;
      if (!detail?.sourceNodeId || !detail.screenPos) return;
      openConnectMenuForNode(detail.sourceNodeId, detail.screenPos);
    };

    window.addEventListener('canvas:openConnectMenu', handleOpenConnectMenu);
    return () => window.removeEventListener('canvas:openConnectMenu', handleOpenConnectMenu);
  }, [openConnectMenuForNode]);

  const onConnectStart = useCallback((_event: any, params: { nodeId: string | null; handleId: string | null }) => {
    setConnectMenu(null);
    dragConnStartRef.current = { nodeId: params.nodeId, handleId: params.handleId };
  }, []);

  const onConnectEnd = useCallback(
    (event: any, connectionState: any) => {
      const source = dragConnStartRef.current;
      dragConnStartRef.current = null;
      if (!source?.nodeId) return;

      const store = useProjectStore.getState();
      const selectedIds = store.canvasNodes
        .filter((node) => node.selected)
        .map((node) => node.id);
      const sourceNodeIds = selectedIds.includes(source.nodeId) && selectedIds.length > 1
        ? selectedIds
        : [source.nodeId];

      // Dropped on an existing node handle → create default edge immediately
      if (connectionState?.toNode?.id) {
        const targetNode = store.canvasNodes.find((node) => node.id === connectionState.toNode.id);
        const nextEdges = sourceNodeIds
          .filter((sourceNodeId) => sourceNodeId !== connectionState.toNode.id)
          .map((sourceNodeId) => {
            const sourceNode = store.canvasNodes.find((node) => node.id === sourceNodeId);
            return createDefaultEdge(
              sourceNodeId,
              connectionState.toNode.id,
              getConnectionRelation(
                sourceNode?.data?.type ?? sourceNode?.type,
                targetNode?.data?.type ?? targetNode?.type,
              ),
            );
          })
          .filter((candidate) => !store.canvasEdges.some(
            (edge) => edge.source === candidate.source
              && edge.target === candidate.target
              && (edge.data as any)?.relation?.type === (candidate.data as any)?.relation?.type,
          ));

        if (nextEdges.length > 0) {
          const sourceNodes = sourceNodeIds
            .map((sourceNodeId) => store.canvasNodes.find((node) => node.id === sourceNodeId))
            .filter(Boolean) as CanvasNode[];
          const inheritedTargetData = targetNode
            ? inheritNodeInputs(
                sourceNodes,
                targetNode.data?.type ?? targetNode.type ?? '',
              )
            : {};
          const updatedNodes = inheritedTargetData && Object.keys(inheritedTargetData).length > 0
            ? store.canvasNodes.map((node) =>
                node.id === targetNode?.id
                  ? { ...node, data: { ...node.data, ...inheritedTargetData } }
                  : node,
              )
            : store.canvasNodes;
          store.pushState();
          store.setCanvasState(
            updatedNodes,
            [...store.canvasEdges, ...nextEdges],
            store.canvasViewport,
            store.canvasProjectId,
          );
          void store.persistCanvasState();
          store.syncCanvasContainersToChapters();
        }
        return;
      }

      // Dropped on empty canvas → show menu to pick what node to create
      const screenPos = { x: event.clientX, y: event.clientY };
      setConnectMenu({
        sourceNodeIds,
        targetNodeId: null,
        screenPos,
      });
    },
    [],
  );

  // ── Handle menu selection when dragging to empty canvas ──
  const handleConnectMenuSelect = useCallback(
    (option: ConnectMenuOption) => {
      const ctx = connectMenu;
      if (!ctx) return;

      const { sourceNodeIds, screenPos } = ctx;
      const instance = reactFlowInstance.current;
      if (!instance || !option.createsNode || !option.nodeType) {
        setConnectMenu(null);
        return;
      }

      // Create a new node at the drop position
      const store = useProjectStore.getState();
      const flowPos = instance.screenToFlowPosition({ x: screenPos.x, y: screenPos.y });
      const sourceNodes = sourceNodeIds
        .map((sourceNodeId) => store.canvasNodes.find((node) => node.id === sourceNodeId))
        .filter(Boolean) as CanvasNode[];
      const newNode = buildNewNode(option.nodeType, flowPos, {
        ...option.defaultData,
        ...inheritNodeInputs(sourceNodes, option.nodeType),
      });

      store.pushState();

      // Move focus to the new output node so the next action is obvious.
      // Keeping the source selected after creation makes the graph feel
      // disconnected even though the edge was created successfully.
      const updatedNodes = [
        ...store.canvasNodes.map((node) => ({ ...node, selected: false })),
        { ...newNode, selected: true },
      ] as CanvasNode[];
      const updatedEdges = [
        ...store.canvasEdges,
        ...sourceNodes.map((sourceNode) =>
          createDefaultEdge(
            sourceNode.id,
            newNode.id,
            getConnectionRelation(
              sourceNode.data?.type ?? sourceNode.type,
              option.nodeType,
            ),
          ),
        ),
      ];

      store.setCanvasState(
        updatedNodes,
        updatedEdges,
        store.canvasViewport,
        store.canvasProjectId,
      );
      store.syncCanvasContainersToChapters();
      void store.persistCanvasState();
      // A source text/shot can also be selected by the script or shot panel.
      // Clear that semantic selection or it will immediately pull focus back
      // to the source node on the next render.
      setSelectedShotId('');
      setSelectedScriptNodeId('');
      setToolbarPos(null);
      // Creating through a connection never runs AI; the selected node's
      // composer is the explicit entry point for prompt submission.
      setConnectMenu(null);
    },
    [connectMenu, setSelectedScriptNodeId, setSelectedShotId],
  );

  // ── Custom connection line for visual feedback while dragging ──
  const ConnectLine = useCallback(
    ({ fromX, fromY, toX, toY }: ConnectionLineComponentProps) => {
      const sourceColor = 'var(--color-text-muted)'; // grey wire, understated
      return (
        <path
          fill="none"
          stroke={sourceColor}
          strokeWidth={2}
          strokeDasharray="5 5"
          className="animated"
          d={`M${fromX},${fromY} C${fromX + Math.abs(toX - fromX) / 2},${fromY} ${toX - Math.abs(toX - fromX) / 2},${toY} ${toX},${toY}`}
        />
      );
    },
    [],
  );

  // ── Calculate toolbar position using React Flow API (no DOM query) ──
  const computeToolbarPos = useCallback((node: CanvasNode) => {
    const instance = reactFlowInstance.current;
    if (!instance && node.data?.type === 'shotContainer') {
      return null;
    }
    const viewport = renderViewport;
    const liveNode = flowNodesById.get(node.id) ?? node;
    const nodePos = getAbsoluteNodePosition(liveNode, flowNodesById);
    const nodeX = nodePos.x;
    const nodeY = nodePos.y;
    const nodeWidth = getNodeDimension(liveNode, 'width', 200);
    const nodeHeight = getNodeDimension(liveNode, 'height', 200);
    const screenX = (nodeX + nodeWidth / 2) * viewport.zoom + viewport.x;
    const screenY = nodeY * viewport.zoom + viewport.y;
    const screenBottom = (nodeY + nodeHeight) * viewport.zoom + viewport.y;
    const layout = computeFloatingLayout(
      { x: screenX, top: screenY, bottom: screenBottom },
      window.innerHeight,
    );

    const visibleComposer = typeof document === 'undefined'
      ? null
      : Array.from(document.querySelectorAll<HTMLElement>('.canvas-node-composer.is-visible'))
        .find((element) => (
          element.dataset.nodeId === node.id
          || element.closest<HTMLElement>('.react-flow__node')?.dataset.id === node.id
        ));

    if (!visibleComposer) return layout;

    const composerIsAbove = visibleComposer.classList.contains('is-above');
    const preferredToolbarY = composerIsAbove
      ? screenBottom + FLOATING_TOOLBAR_GAP
      : screenY - FLOATING_TOOLBAR_HEIGHT - FLOATING_TOOLBAR_GAP;
    const maxToolbarY = Math.max(
      FLOATING_VIEWPORT_MARGIN,
      window.innerHeight - FLOATING_VIEWPORT_MARGIN - FLOATING_TOOLBAR_HEIGHT,
    );

    return {
      ...layout,
      toolbarPos: {
        x: screenX,
        y: Math.min(
          maxToolbarY,
          Math.max(FLOATING_VIEWPORT_MARGIN, preferredToolbarY),
        ),
      },
    };
  }, [flowNodesById, renderViewport]);

  // Kept as an event-based entry point for node-specific integrations.
  // Normal selection opens the external toolbar directly.
  const openNodeActions = useCallback((nodeId: string, screenPos: { x: number; y: number }) => {
    const store = useProjectStore.getState();
    const selectedNode = store.canvasNodes.find((node) => node.id === nodeId);
    if (!selectedNode) return;

    contextMenuOpenRef.current = false;
    setContextMenu(null);
    setConnectMenu(null);
    setEdgeEditPanel(null);
    store.onNodesChange(
      store.canvasNodes.map((node) => ({
        id: node.id,
        type: 'select',
        selected: node.id === nodeId,
      }) as any),
    );
    const layout = computeToolbarPos(selectedNode);
    setToolbarPos(layout?.toolbarPos ?? {
      x: Number.isFinite(screenPos.x) ? screenPos.x : window.innerWidth / 2,
      y: Number.isFinite(screenPos.y) ? screenPos.y + 8 : window.innerHeight / 2,
    });
  }, [computeToolbarPos]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{
        nodeId?: string;
        screenPos?: { x: number; y: number };
      }>).detail;
      if (!detail?.nodeId || !detail.screenPos) return;
      openNodeActions(String(detail.nodeId), detail.screenPos);
    };

    window.addEventListener('canvas:openNodeActions', handler);
    return () => window.removeEventListener('canvas:openNodeActions', handler);
  }, [openNodeActions]);

  useEffect(() => {
    const handler = (event: Event) => {
      const nodeId = String(
        (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '',
      ).trim();
      if (!nodeId) return;
      const node = canvasNodesForMode.find((candidate) => candidate.id === nodeId);
      if (!node) return;
      const layout = computeToolbarPos(node);
      setToolbarPos(layout?.toolbarPos ?? null);
    };

    window.addEventListener('canvas:composerPlacementChanged', handler);
    return () => window.removeEventListener('canvas:composerPlacementChanged', handler);
  }, [canvasNodesForMode, computeToolbarPos]);

  // ── Sync selection state and external toolbar after render ──
  useEffect(() => {
    if (contextMenuOpenRef.current) return;
    const selected = canvasNodesForMode.filter((n) => n.selected);
    if (selected.length > 0) {
      const layout = computeToolbarPos(selected[0]);
      const nextToolbarPos = layout?.toolbarPos ?? null;
      setToolbarPos((currentPos) => {
        if (!currentPos && !nextToolbarPos) return currentPos;
        if (
          currentPos
          && nextToolbarPos
          && currentPos.x === nextToolbarPos.x
          && currentPos.y === nextToolbarPos.y
        ) {
          return currentPos;
        }
        return nextToolbarPos;
      });
    } else {
      setToolbarPos((currentPos) => currentPos === null ? currentPos : null);
    }
  }, [canvasNodesForMode, computeToolbarPos]);

  // ── Keep React Flow selection aligned with semantic selection from panels ──
  useEffect(() => {
    if (contextMenuOpenRef.current) return;
    if (!selectedShotId && !selectedScriptNodeId) return;

    const targetNode = selectedShotId
      ? canvasNodesForMode.find((node) => {
        const data = (node.data ?? {}) as Record<string, unknown>;
        const shotIds = Array.isArray(data.shotIds)
          ? data.shotIds.map((shotId) => String(shotId))
          : [];
        return (
          shotIds.includes(String(selectedShotId)) ||
          matchesShotSelection(
            selectedShotId,
            data.shotId ?? data.shot_id ?? node.id,
            shotIds,
          )
        );
      })
      : canvasNodesForMode.find((node) => isScriptNodeSelected(node, selectedScriptNodeId));

    if (!targetNode) {
      if (canvasProjectId === project?.id && canvasSource !== 'none' && nodes.length > 0) {
        if (selectedShotId) setSelectedShotId('');
        if (selectedScriptNodeId) setSelectedScriptNodeId('');
      }
      return;
    }

    const selected = canvasNodesForMode.filter((node) => node.selected);
    if (selected.length === 1 && selected[0].id === targetNode.id) return;

    const store = useProjectStore.getState();
    store.onNodesChange(
      nodes
        .filter((node) => node.selected !== (node.id === targetNode.id))
        .map((node) => ({
        id: node.id,
        type: 'select',
        selected: node.id === targetNode.id,
        }) as any),
    );
  }, [
    canvasProjectId,
    canvasSource,
    nodes,
    project?.id,
    selectedScriptNodeId,
    selectedShotId,
    canvasNodesForMode,
    setSelectedScriptNodeId,
    setSelectedShotId,
  ]);

  // ── Keep canvasNodesRef in sync for alignment snap logic ──
  useEffect(() => {
    canvasNodesRef.current = nodes;
  }, [nodes]);

  const clearCanvasSelection = useCallback(() => {
    const store = useProjectStore.getState();
    const selectedNodes = store.canvasNodes.filter((node) => node.selected);
    if (selectedNodes.length > 0) {
      store.onNodesChange(
        selectedNodes.map((node) => ({
          id: node.id,
          type: 'select',
          selected: false,
        }) as any),
      );
    }

    contextMenuOpenRef.current = false;
    setContextMenu(null);
    setConnectMenu(null);
    setEdgeEditPanel(null);
    setToolbarPos(null);
    setActiveCanvasNodeId('');
    setSelectedShotId('');
    setSelectedScriptNodeId('');
  }, [setActiveCanvasNodeId, setSelectedScriptNodeId, setSelectedShotId]);

  const handlePaneClick = useCallback(() => {
    clearCanvasSelection();
    // Save state to store when user clicks off
    const store = useProjectStore.getState();
    store.setCanvasState(store.canvasNodes, store.canvasEdges, null, store.canvasProjectId);
  }, [clearCanvasSelection]);

  const deleteSelectedNodes = useCallback(() => {
    const store = useProjectStore.getState();
    const selectedNodes = store.canvasNodes.filter((n) => n.selected);
    if (selectedNodes.length === 0) return;

    const selectedIds = new Set(selectedNodes.map((n) => n.id));
    const idsToRemove = new Set(selectedIds);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const node of store.canvasNodes) {
        if (node.parentId && idsToRemove.has(node.parentId) && !idsToRemove.has(node.id)) {
          idsToRemove.add(node.id);
          expanded = true;
        }
      }
    }
    const removedShotIds = new Set(
      store.canvasNodes
        .filter((node) => idsToRemove.has(node.id))
        .filter((n) => n.type === 'shotContainer' || n.data?.type === 'shotContainer')
        .map((n) => String((n.data as Record<string, unknown>)?.shotId || n.id)),
    );

    store.pushState();
    store.setCanvasState(
      store.canvasNodes.filter((n) => !idsToRemove.has(n.id)),
      store.canvasEdges.filter((e) => !idsToRemove.has(e.source) && !idsToRemove.has(e.target)),
      null,
      store.canvasProjectId,
    );
    void store.persistCanvasState();

    if (removedShotIds.size > 0) {
      store.setChapters(
        store.chapters.map((chapter) => ({
          ...chapter,
          shots: chapter.shots.filter((shot) => !removedShotIds.has(String(shot.id))),
        })),
      );
    }

    setToolbarPos(null);
    setSelectedShotId('');
    setSelectedScriptNodeId('');
  }, [setSelectedScriptNodeId, setSelectedShotId]);

  // ── One-click canvas organizer ──
  const handleOrganizeCanvas = useCallback(() => {
    const store = useProjectStore.getState();
    if (store.canvasNodes.length === 0) {
      toast('info', '画布上没有可整理的节点');
      return;
    }

    const result = buildOrganizedCanvasNodes(store.canvasNodes, store.canvasEdges);
    if (result.movedCount === 0) {
      toast('info', '画布已经很整齐了');
      window.dispatchEvent(new CustomEvent('canvas:autoLayout'));
      return;
    }

    store.pushState();
    store.setCanvasState(result.nodes, store.canvasEdges, null, store.canvasProjectId);
    void store.persistCanvasState();
    window.dispatchEvent(new CustomEvent('canvas:autoLayout'));

    const scopeLabel = result.strategy === 'selection' ? '已整理选中节点' : '已整理画布节点';
    toast('success', `${scopeLabel} · ${result.movedCount} 个 · Ctrl+Z 撤销`);
  }, [toast]);

  const handleContextMenuAction = useCallback(
    (action: CanvasContextMenuAction) => {
      const store = useProjectStore.getState();

      switch (action) {
        case 'organize':
          handleOrganizeCanvas();
          return;
        case 'delete':
          deleteSelectedNodes();
          return;
        case 'copy':
          store.copySelected();
          return;
        case 'duplicate': {
          const duplicatedIds = store.duplicateSelected();
          if (duplicatedIds.length === 0) return;
          void store.persistCanvasState();
          setSelectedShotId('');
          setSelectedScriptNodeId('');
          return;
        }
        case 'paste': {
          if (!store.clipboard?.nodes.length) return;
          store.pushState();
          store.pasteFromClipboard(reactFlowInstance.current?.getViewport() ?? null);
          void store.persistCanvasState();
          setSelectedShotId('');
          setSelectedScriptNodeId('');
          return;
        }
      }
    },
    [
      deleteSelectedNodes,
      handleOrganizeCanvas,
      setSelectedScriptNodeId,
      setSelectedShotId,
    ],
  );

  // ── Save canvas state to store on pane context menu close ──
  const handleCreateNodeWithSave = useCallback(
    (type: CanvasNodeType, screenPos: { x: number; y: number }, shotId?: string, parentId?: string) => {
      handleCreateNode(type, screenPos, shotId, parentId);
    },
    [handleCreateNode],
  );

  // ── CustomEvent 'canvas:agentAction' handler (used by context menu actions) ──
  useEffect(() => {
    const handleCreateNodeRequest = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { type?: CanvasNodeType; shotId?: string; screenPosition?: { x: number; y: number }; parentId?: string }
        | undefined;
      if (!detail?.type || !detail.screenPosition) return;
      handleCreateNodeWithSave(detail.type, detail.screenPosition, detail.shotId, detail.parentId);
    };

    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail || !detail.action) return;
      if (['delete', 'copy', 'duplicate', 'paste', 'organize'].includes(detail.action)) {
        handleContextMenuAction(detail.action as CanvasContextMenuAction);
      }
    };
    window.addEventListener('canvas:createNodeRequest', handleCreateNodeRequest);
    window.addEventListener('canvas:agentAction', handler);
    return () => {
      window.removeEventListener('canvas:createNodeRequest', handleCreateNodeRequest);
      window.removeEventListener('canvas:agentAction', handler);
    };
  }, [handleContextMenuAction, handleCreateNodeWithSave]);

  // ── Canvas keyboard shortcuts ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isTextField = e.target instanceof HTMLInputElement
        || e.target instanceof HTMLTextAreaElement
        || (e.target instanceof HTMLElement && e.target.isContentEditable);

      // Escape closes transient canvas UI and clears the node selection.
      // Text fields keep Escape for their own edit-cancel behavior.
      if (e.key === 'Escape') {
        if (isTextField) return;
        e.preventDefault();
        clearCanvasSelection();
        return;
      }

      // Enter opens the selected node's primary editing surface.
      if (e.key === 'Enter' && !isTextField) {
        const selectedNode = useProjectStore.getState().canvasNodes.find((node) => node.selected);
        if (selectedNode) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('canvas:editNode', {
            detail: { nodeId: selectedNode.id },
          }));
          return;
        }
      }

      // ── Ctrl/Cmd+Z: undo canvas mutations ──
      const isUndoRedoKey = (e.ctrlKey || e.metaKey)
        && ['z', 'y'].includes(e.key.toLowerCase());
      if (isUndoRedoKey && !isTextField) {
        e.preventDefault();
        const store = useProjectStore.getState();
        if (e.key.toLowerCase() === 'y' || e.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }

      // ── Delete / Backspace: remove selected nodes, their children, and connected edges ──
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // Don't delete while editing an input/textarea
        if (isTextField) return;
        e.preventDefault();

        deleteSelectedNodes();
        return;
      }

      // ── Ctrl+C: copy selected nodes ──
      if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        // Don't copy while editing an input/textarea
        if (isTextField) return;
        e.preventDefault();

        useProjectStore.getState().copySelected();
        return;
      }

      // ── Ctrl+V: paste copied nodes near viewport center ──
      if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        if (isTextField) return;
        e.preventDefault();

        const viewport = reactFlowInstance.current?.getViewport() ?? null;
        const store = useProjectStore.getState();
        if (!store.clipboard?.nodes.length) return;
        store.pushState();
        store.pasteFromClipboard(viewport);
        void store.persistCanvasState();
        return;
      }

      // ── Ctrl+A: select all non-structural nodes ──
      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        if (isTextField) return;
        e.preventDefault();

        const store2 = useProjectStore.getState();
        store2.onNodesChange(
          store2.canvasNodes.map((n) => ({
            id: n.id,
            type: 'select',
            selected: visibleNodeIds.has(n.id)
              && (!canvasSearchQuery.trim() || filteredNodeIds.has(n.id)),
          } as any)),
        );
        return;
      }

      // Arrow keys nudge the current selection without entering node edit mode.
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (isTextField) return;
        const store = useProjectStore.getState();
        const selectedIds = new Set(store.canvasNodes.filter((node) => node.selected).map((node) => node.id));
        if (selectedIds.size === 0) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        store.pushState();
        store.setCanvasState(
          store.canvasNodes.map((node) =>
            selectedIds.has(node.id)
              ? { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } }
              : node,
          ),
          store.canvasEdges,
          store.canvasViewport,
          store.canvasProjectId,
        );
        void store.persistCanvasState();
        return;
      }

      // ── Ctrl+Shift+L: one-click organize nodes ──
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'L') {
        e.preventDefault();
        handleOrganizeCanvas();
        return;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    canvasSearchQuery,
    clearCanvasSelection,
    deleteSelectedNodes,
    filteredNodeIds,
    handleOrganizeCanvas,
    pushState,
    visibleNodeIds,
  ]);

  const handleCloseContextMenu = useCallback(() => {
    contextMenuOpenRef.current = false;
    setContextMenu(null);
    setToolbarPos(null);
  }, []);

  // ── Restore a usable viewport or fit the graph on first load ──
  const fitViewExecutedRef = useRef(false);
  const [reactFlowReady, setReactFlowReady] = useState(false);
  const onInitWithFitView = useCallback((instance: ReactFlowInstance<CanvasNode, Edge>) => {
    reactFlowInstance.current = instance;
    setReactFlowReady(true);
  }, []);

  useEffect(() => {
    fitViewExecutedRef.current = false;
    setViewportCullingReady(false);
  }, [project?.id]);

  useEffect(() => {
    if (fitViewExecutedRef.current) return;
    if (!reactFlowReady) return;
    if (!reactFlowInstance.current) return;
    if (canvasProjectId !== project?.id) return;
    if (nodes.length === 0) return;

    const timer = setTimeout(() => {
      const instance = reactFlowInstance.current;
      if (!instance) return;

      const wrapper = reactFlowWrapper.current;
      const viewport = storedCanvasViewport;
      const nodeById = new Map(nodes.map((node) => [node.id, node]));
      const canvasWidth = wrapper?.clientWidth ?? 0;
      const canvasHeight = wrapper?.clientHeight ?? 0;

      fitViewExecutedRef.current = true;
      const actionNodes = nodes.filter((node) => {
        const type = getNodeCanvasType(node);
        return type === 'imageNode' || type === 'shotContainer';
      });
      const hasAccessibleShotAction = viewport && canvasWidth > 0 && canvasHeight > 0
        ? (actionNodes.length > 0 ? actionNodes : nodes).some((node) => {
          const position = getAbsoluteNodePosition(node, nodeById);
          const width = getNodeDimension(node, 'width', 280);
          const height = getNodeDimension(node, 'height', 200);
          const left = position.x * viewport.zoom + viewport.x;
          const top = position.y * viewport.zoom + viewport.y;
          const right = left + width * viewport.zoom;
          const bottom = top + height * viewport.zoom;
          // A visible table is not enough: pending image outputs must also be
          // reachable, otherwise an old {0, 0, 1} viewport hides the action.
          return right > 0 && bottom > 48 && left < canvasWidth && top >= 16 && top < canvasHeight - 32;
        })
        : false;

      if (viewport && hasAccessibleShotAction) {
        setRenderViewport(viewport);
        updateEdgeDetailMode(viewport.zoom);
        setViewportCullingReady(true);
        void instance.setViewport(viewport);
        return;
      }

      const fitViewport = calculateCanvasFitViewport(
        nodes,
        nodeById,
        canvasWidth,
        canvasHeight,
      );
      const fitPromise = fitViewport
        ? instance.setViewport(fitViewport, { duration: 300 })
        : instance.fitView({ padding: 0.2, duration: 300 });
      void fitPromise.then(() => {
        const nextViewport = instance.getViewport();
        setRenderViewport(nextViewport);
        updateEdgeDetailMode(nextViewport.zoom);
        setViewportCullingReady(true);
        const store = useProjectStore.getState();
        store.setCanvasState(
          store.canvasNodes,
          store.canvasEdges,
          nextViewport,
          store.canvasProjectId,
        );
        void store.persistCanvasState();
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [
    canvasSource,
    nodes,
    canvasProjectId,
    project?.id,
    reactFlowReady,
    storedCanvasViewport,
    updateEdgeDetailMode,
  ]);

  return (
    <div ref={reactFlowWrapper} className="canvas-workspace w-full h-full min-w-0 min-h-0 relative">
      {canvasLoading && <CanvasLoadingSkeleton />}
      {/* Canvas search bar */}
      <div className="canvas-search-bar" style={{
        position: 'absolute', top: 12, right: 12, zIndex: 20,
        display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
        background: 'var(--color-workspace-panel)',
        border: '1px solid var(--color-workspace-border)',
        borderRadius: 'var(--r-md)', padding: 'var(--spacing-1) var(--spacing-3)',
        maxWidth: 240, width: canvasSearchQuery ? 240 : 120,
        transition: 'opacity 0.2s',
        opacity: 0.7,
        boxShadow: 'var(--shadow-md)',
      }}
        onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
        onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.7')}
      >
        <Search size={14} style={{ color: 'var(--color-workspace-muted)', flexShrink: 0 }} />
        <input
          className="canvas-search-input"
          value={canvasSearchQuery}
          onChange={(e) => setCanvasSearchQuery(e.target.value)}
          placeholder="搜索节点..."
          style={{
            flex: 1, background: 'transparent', border: 'none', outline: 'none',
            color: 'var(--color-workspace-text)', fontSize: 'var(--text-xs)',
            width: '100%', minWidth: 0,
          }}
        />
        {canvasSearchQuery && (
          <button onClick={() => setCanvasSearchQuery('')}
            style={{ background: 'none', border: 'none', color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: 0, display: 'flex' }}>
            <X size={14} />
          </button>
        )}
      </div>
      {canvasSearchQuery.trim() && filteredNodes.length === 0 && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6"
          aria-live="polite"
        >
          <div className="rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-bg-elevated)]/90 px-5 py-4 text-center shadow-lg backdrop-blur">
            <div className="text-base text-[var(--color-workspace-secondary)]">没有找到匹配的节点</div>
            <div className="mt-1 text-xs text-[var(--color-workspace-muted)]">试试搜索分镜标题、描述或节点名称</div>
          </div>
        </div>
      )}
      <CanvasActionProvider
        nodes={canvasNodesForMode}
        edges={visibleEdges}
      >
        <ReactFlow<CanvasNode, Edge>
          nodes={renderedNodes}
          edges={visibleEdges}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onConnectStart={onConnectStart}
          onConnectEnd={onConnectEnd}
          connectionLineComponent={ConnectLine}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={onInitWithFitView}
          onDoubleClick={onCanvasDoubleClick}
          onNodeContextMenu={onNodeContextMenu}
          onContextMenu={(event) => event.preventDefault()}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onNodeDrag={onNodeDrag}
          onNodeDragStart={handleNodeDragStart}
          onNodeDragStop={handleNodeDragStop}
          onMove={onMove}
          onMoveEnd={onMoveEnd}
          onPaneClick={handlePaneClick}
          onSelectionChange={handleSelectionChange}
          onEdgeClick={(event: React.MouseEvent, edge: Edge) => {
            // Show edit panel for all edge types
            event.stopPropagation();
            // For non-relation edges, initialize with default relation data if missing
            const edgeWithData = edge.type === 'relation' || edge.data?.relation
              ? edge
              : { ...edge, data: { ...edge.data, relation: { type: 'related', label: '关联' } } };
            setEdgeEditPanel({
              edge: edgeWithData,
              screenPos: { x: event.clientX, y: event.clientY },
            });
          }}
          minZoom={0.1}
          maxZoom={4}
          // Delay library-level culling until the persisted viewport has been
          // reconciled. The custom preview/culling logic handles the initial
          // restore pass without hiding nodes prematurely.
          onlyRenderVisibleElements={viewportCullingReady}
          panOnDrag={[2]}
          selectionOnDrag
          selectionMode={'partial' as any}
          // Dragging on empty canvas should always start a selection rectangle.
          // Modifier keys remain available for additive click-selection below.
          selectionKeyCode={null}
          multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
          panOnScroll={false}
          zoomOnDoubleClick={false}
          zoomOnScroll
          selectNodesOnDrag
        >
        <Background color="var(--color-workspace-grid)" gap={28} />
        <MiniMap
          position="bottom-right"
          className="canvas-minimap"
          style={{
            background: 'var(--color-workspace-panel)',
            marginBottom: 'var(--spacing-3)',
            zIndex: 5,
            opacity: 0.58,
            border: '1px solid var(--color-workspace-border)',
            borderRadius: 'var(--r-lg)',
          }}
          nodeStrokeColor="var(--color-workspace-muted)"
          nodeColor="var(--color-workspace-muted)"
          zoomable
          pannable
        />
        <AlignmentGuidesOverlay />
      </ReactFlow>
      </CanvasActionProvider>

      <button
        type="button"
        className="canvas-add-node-trigger"
        aria-label="添加节点"
        title="添加节点"
        onClick={(event) => {
          event.stopPropagation();
          const triggerRect = event.currentTarget.getBoundingClientRect();
          setContextMenu({
            x: triggerRect.right + 12,
            y: triggerRect.top - 402,
          });
        }}
      >
        <Plus size={20} />
        <span className="canvas-add-node-trigger-label">添加节点</span>
      </button>

      {/* Batch dialog for setting duration/camera */}
      {batchDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-overlay)] backdrop-blur-sm"
          onClick={() => setBatchDialog(null)}>
          <div className="bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)] rounded-[var(--r-md)] p-6 max-w-sm w-full mx-4"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-[var(--color-text-primary)] mb-4">
              {batchDialog.action === 'batch_set_duration' ? '批量设置时长' : '批量设置运镜'}
            </h3>
            <input
              autoFocus
              placeholder={batchDialog.action === 'batch_set_duration' ? '输入时长，如 3s' : '输入运镜方式，如 推拉'}
              className="canvas-batch-input w-full bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)] rounded-[var(--r-sm)] px-4 py-2.5 text-base text-[var(--color-text-primary)] outline-none mb-4"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const val = (e.target as HTMLInputElement).value.trim();
                  if (!val) return;
                  const store = useProjectStore.getState();
                  store.pushState();
                  const field = batchDialog.action === 'batch_set_duration' ? 'duration' : 'cameraAngle';
                  const value = field === 'duration'
                    ? Number(val.match(/[\d.]+/)?.[0] || 0)
                    : val;
                  for (const target of batchDialog.nodes) {
                    store.updateCanvasNodeData(target.id, { [field]: value });
                  }
                  void store.persistCanvasState();
                  if (store.project?.id) {
                    void store.syncChaptersToBackend(store.project.id);
                  }
                  setBatchDialog(null);
                }
                if (e.key === 'Escape') setBatchDialog(null);
              }}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setBatchDialog(null)}
                className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] border border-[var(--color-border-default)] text-[var(--color-text-secondary)] hover:text-[var(--color-accent)] cursor-pointer">
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edge edit panel for transition/camera motion */}
      {edgeEditPanel && (
        <EdgeEditPanel
          edge={edgeEditPanel.edge}
          position={edgeEditPanel.screenPos}
          onChange={(edgeId, newData) => {
            const store = useProjectStore.getState();
            const updatedEdges = store.canvasEdges.map((ed) =>
              ed.id === edgeId
                ? { ...ed, data: { ...ed.data, ...newData } }
                : ed,
            );
            store.pushState();
            store.setCanvasState(store.canvasNodes, updatedEdges, null, store.canvasProjectId);
            void store.persistCanvasState();
          }}
          onClose={() => setEdgeEditPanel(null)}
        />
      )}

      {contextMenu && (
        <CanvasContextMenu
          position={contextMenu}
          onClose={handleCloseContextMenu}
          onCreateNode={handleCreateNodeWithSave}
          onAction={handleContextMenuAction}
          mode={contextMenu.nodeId ? 'node' : 'canvas'}
          hasSelectedNodes={selectedNodeIds.length > 0}
          hasClipboard={hasClipboard}
          parentId={contextMenu.parentId}
        />
      )}

      {selectionToolbarPos && selectedCanvasNodes.length >= 2 && (
        <div
          className="fixed z-[60] pointer-events-auto"
          style={{
            left: clampCanvasFloatingX(
              selectionToolbarPos.x,
              420,
              window.innerWidth,
              getCanvasFloatingLeftInset(),
            ),
            top: selectionToolbarPos.y,
          }}
          data-testid="canvas-selection-organize-toolbar"
        >
          <div
            className="canvas-head-commandbar canvas-selection-toolbar"
            onClick={(event) => event.stopPropagation()}
            role="toolbar"
            aria-label="选区工具"
          >
            <span className="canvas-selection-toolbar-count">
              已选 {selectedCanvasNodes.length} 个节点
            </span>
            <div className="canvas-head-divider" aria-hidden="true" />
            <button
              type="button"
              className="canvas-head-button canvas-toolbar-button canvas-toolbar-action is-active"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={handleOrganizeCanvas}
              aria-label="整理选中节点"
              title="按当前选区重新排列节点"
            >
              <LayoutGrid size={14} className="shrink-0" />
              <span className="canvas-toolbar-action-label">整理选中</span>
            </button>
            <button
              type="button"
              className="canvas-head-button canvas-toolbar-button"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={clearCanvasSelection}
              aria-label="取消选择"
              title="取消选择"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {toolbarPos && selectedNodeTypes.length > 0 && selectedNodeIds.length < 2 && (
        <>
          <FloatingToolbar
            position={toolbarPos}
            nodeTypes={selectedNodeTypes}
            selectedCount={selectedNodeIds.length}
            onAction={(action) => {
              const selectedNodes = nodes
                .filter((n) => selectedNodeIds.includes(n.id))
                .map((n) => ({ id: n.id, data: n.data as CanvasNodeData }));
              if (handleDerivedToolbarAction(action, selectedNodes)) {
                return;
              }
              if (handleBatchGenerateImages(action, selectedNodes)) {
                return;
              }
              // Handle chain actions
              if (action.id.startsWith('chain_')) {
                handleChainAction(action.id, selectedNodes);
                return;
              }
              if (action.id === 'extract_resources') {
                setToolbarPos(null);
                void handleAction(action, selectedNodes);
                return;
              }
              if (action.id === 'generate_shot_images') {
                const tableNodeId = selectedNodeIds.find((id) =>
                  nodes.some((node) => node.id === id && node.data?.type === 'storyboardTableNode'),
                );
                if (tableNodeId) {
                  useProjectStore.getState().generateFromTableRows(tableNodeId);
                }
                return;
              }
              if (
                action.id === FRAME_BATCH_IMAGE_ACTION.id
                || action.id === FRAME_BATCH_VIDEO_ACTION.id
              ) {
                const frameId = selectedNodeIds.find((id) =>
                  nodes.some((node) => node.id === id && node.data?.type === 'frameNode'),
                );
                if (frameId) {
                  handleFrameGenerate(
                    frameId,
                    action.id === FRAME_BATCH_VIDEO_ACTION.id ? 'videoNode' : 'imageNode',
                  );
                }
                return;
              }
              // These are local multi-select edits, not AI actions. Handle
              // them before the generic batch-action branch.
              if (action.id === 'batch_set_duration' || action.id === 'batch_set_camera') {
                const selNodes = nodes
                  .filter((n) => selectedNodeIds.includes(n.id))
                  .map((n) => ({ id: n.id, data: n.data as CanvasNodeData }));
                setBatchDialog({ action: action.id, nodes: selNodes });
                return;
              }
              // Handle batch actions
              if (action.isBatch) {
                handleBatchAction(action, selectedNodes);
                return;
              }
              // Handle batch_delete locally (not an AI action)
              if (action.id === 'batch_delete') {
                deleteSelectedNodes();
                return;
              }
              // Reordering is a canvas-level AI operation, not a generated
              // artifact, so it intentionally keeps the current selection.
              if (action.id === 'suggest_storyboard_order') {
                setToolbarPos(null);
                handleAction(action, selectedNodes);
                return;
              }
              // Do not let an unregistered AI action fall through and mutate
              // the source node. Every artifact-producing action must have a
              // derived-node route above.
              for (const node of selectedNodes) {
                useProjectStore.getState().setNodeStatus(
                  node.id,
                  'failed',
                  '该工具暂未配置派生节点输出',
                );
              }
            }}
            runningActionId={runningActionId}
            batchProgress={batchProgress}
            onClose={() => {
              setToolbarPos(null);
            }}
          />
        </>
      )}

      {/* Drag-to-connect menu */}
      {connectMenu && (
        <ConnectMenu
          sourceNodeIds={connectMenu.sourceNodeIds}
          position={connectMenu.screenPos}
          nodes={nodes}
          onSelect={handleConnectMenuSelect}
          onClose={() => { dragConnStartRef.current = null; setConnectMenu(null); }}
        />
      )}
    </div>
  );
}
