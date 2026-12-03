import type { Edge, Viewport } from '@xyflow/react';
import type { CanvasNode } from '../types';
import { disableCanvasFrames } from './canvasFrame';

const DEFAULT_X = 420;
const DEFAULT_Y = 120;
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

function finiteNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function defaultNodeSize(node: CanvasNode): { width: number; height: number } {
  const type = node.type || node.data?.type;
  if (type === 'frameNode') return { width: 960, height: 420 };
  if (type === 'shotContainer') return { width: 400, height: 300 };
  return { width: 280, height: 200 };
}

export function sanitizeCanvasNode(node: CanvasNode, index = 0): CanvasNode {
  const defaults = defaultNodeSize(node);
  const hasObjectData = Boolean(node.data && typeof node.data === 'object');
  const data = hasObjectData ? node.data as Record<string, unknown> : {};
  const width = positiveNumber(data.width ?? node.width, defaults.width);
  const height = positiveNumber(data.height ?? node.height, defaults.height);
  const nextPosition = {
    x: finiteNumber(node.position?.x, DEFAULT_X + (index % 2) * 420),
    y: finiteNumber(node.position?.y, DEFAULT_Y + Math.floor(index / 2) * 280),
  };
  const positionChanged = node.position?.x !== nextPosition.x || node.position?.y !== nextPosition.y;
  const dataChanged = !hasObjectData
    || (Object.prototype.hasOwnProperty.call(data, 'width') && data.width !== width)
    || (Object.prototype.hasOwnProperty.call(data, 'height') && data.height !== height);

  // Persisted graphs may contain string dimensions or stale NaN values from
  // older React Flow measurements. Always normalize the user-facing geometry
  // instead of only repairing values that are already invalid.
  const nextData = dataChanged
    ? {
        ...data,
        ...(Object.prototype.hasOwnProperty.call(data, 'width') ? { width } : {}),
        ...(Object.prototype.hasOwnProperty.call(data, 'height') ? { height } : {}),
      } as CanvasNode['data']
    : node.data;
  const nodeWidthChanged = node.width !== undefined && node.width !== width;
  const nodeHeightChanged = node.height !== undefined && node.height !== height;

  let nextMeasured = node.measured;
  let measuredChanged = false;
  if (node.measured && typeof node.measured === 'object') {
    const measuredWidth = node.measured.width !== undefined
      ? positiveNumber(node.measured.width, width)
      : undefined;
    const measuredHeight = node.measured.height !== undefined
      ? positiveNumber(node.measured.height, height)
      : undefined;
    measuredChanged = (
      (measuredWidth !== undefined && measuredWidth !== node.measured.width)
      || (measuredHeight !== undefined && measuredHeight !== node.measured.height)
    );
    if (measuredChanged) {
      nextMeasured = {
        ...node.measured,
        ...(measuredWidth !== undefined ? { width: measuredWidth } : {}),
        ...(measuredHeight !== undefined ? { height: measuredHeight } : {}),
      };
    }
  }

  if (!positionChanged && !dataChanged && !nodeWidthChanged && !nodeHeightChanged && !measuredChanged) {
    return node;
  }

  return {
    ...node,
    ...(positionChanged ? { position: nextPosition } : {}),
    ...(dataChanged ? { data: nextData } : {}),
    ...(nodeWidthChanged ? { width } : {}),
    ...(nodeHeightChanged ? { height } : {}),
    ...(measuredChanged ? { measured: nextMeasured } : {}),
  };
}

export function sanitizeCanvasViewport(viewport: Viewport | null | undefined): Viewport | null {
  if (!viewport || typeof viewport !== 'object') return null;
  const zoom = positiveNumber(viewport.zoom, 1);
  const nextViewport = {
    x: finiteNumber(viewport.x, 0),
    y: finiteNumber(viewport.y, 0),
    zoom,
  };
  return viewport.x === nextViewport.x
    && viewport.y === nextViewport.y
    && viewport.zoom === nextViewport.zoom
    ? viewport
    : nextViewport;
}

export function sanitizeCanvasGraph(
  nodes: CanvasNode[] | unknown,
  edges: Edge[] | unknown,
  viewport: Viewport | null | undefined,
): { nodes: CanvasNode[]; edges: Edge[]; viewport: Viewport | null } {
  const seenNodeIds = new Set<string>();
  const sourceNodes = Array.isArray(nodes) ? nodes.filter(Boolean) as CanvasNode[] : [];
  const normalizedNodes = sourceNodes
    .map((node, index) => sanitizeCanvasNode(node, index))
    .filter((node) => {
      const id = String(node.id ?? '').trim();
      if (!id || seenNodeIds.has(id)) return false;
      seenNodeIds.add(id);
      return true;
  });
  const frameSafeGraph = disableCanvasFrames(
    normalizedNodes,
    Array.isArray(edges) ? edges as Edge[] : [],
  );
  const frameSafeNodes = frameSafeGraph.nodes;
  const frameSafeEdges = frameSafeGraph.edges;
  const normalizedNodeIds = new Set(frameSafeNodes.map((node) => node.id));
  const safeNodesWithParents = frameSafeNodes.map((node) => {
    // `extent: 'parent'` clamps a node inside its parent's bounds. Frame
    // children must stay free to move past the border because the frame grows
    // to follow them, so drop any extent left behind by older graphs. This is
    // the single choke point every loaded graph passes through, which keeps
    // the behaviour from depending on which code path created the node.
    const dropExtent = node.extent !== undefined || node.expandParent !== undefined;
    const withoutBounds = dropExtent
      ? (({ extent: _extent, expandParent: _expandParent, ...rest }) => rest)(node)
      : node;

    if (!withoutBounds.parentId || withoutBounds.parentId === withoutBounds.id) {
      return withoutBounds as CanvasNode;
    }
    if (!normalizedNodeIds.has(withoutBounds.parentId)) {
      const { parentId: _parentId, ...withoutParent } = withoutBounds;
      return withoutParent as CanvasNode;
    }
    return withoutBounds as CanvasNode;
  });
  const canReuseNodes = Array.isArray(nodes)
    && safeNodesWithParents.length === nodes.length
    && safeNodesWithParents.every((node, index) => node === nodes[index]);
  const finalNodes = canReuseNodes ? nodes as CanvasNode[] : safeNodesWithParents;
  const nodeIds = new Set(finalNodes.map((node) => node.id));
  const finalNodeById = new Map(finalNodes.map((node) => [node.id, node] as const));
  const seenEdgeKeys = new Set<string>();
  const normalizedEdges = frameSafeEdges.filter((edge): edge is Edge => {
    if (!edge || typeof edge !== 'object') return false;
    const candidate = edge as Edge;
    if (
      typeof candidate.source !== 'string' ||
      typeof candidate.target !== 'string' ||
      candidate.source === candidate.target ||
      !nodeIds.has(candidate.source) ||
      !nodeIds.has(candidate.target)
    ) {
      return false;
    }
    const relationType = (candidate.data as any)?.relation?.type
      ?? (candidate.type === 'relation' ? 'related' : candidate.type ?? 'edge');
    const edgeKey = `${candidate.source}|${candidate.target}|${relationType}`;
    if (seenEdgeKeys.has(edgeKey)) return false;
    seenEdgeKeys.add(edgeKey);
    return true;
  });
  const normalizedEdgesWithHandles = normalizedEdges.map((edge) => {
    const sourceNode = finalNodeById.get(edge.source);
    const sourceDataType = (sourceNode?.data as Record<string, unknown> | undefined)?.type;
    const sourceType = typeof sourceDataType === 'string' && sourceDataType
      ? sourceDataType
      : sourceNode?.type;
    if (sourceType && PIPELINE_SOURCE_NODE_TYPES.has(sourceType)) {
      return edge.sourceHandle === 'pipeline-output'
        ? edge
        : { ...edge, sourceHandle: 'pipeline-output' };
    }
    if (!edge.sourceHandle) return edge;
    const { sourceHandle: _sourceHandle, ...withoutSourceHandle } = edge;
    return withoutSourceHandle;
  });
  const canReuseEdges = Array.isArray(edges)
    && normalizedEdgesWithHandles.length === edges.length
    && normalizedEdgesWithHandles.every((edge, index) => edge === edges[index]);
  const finalEdges = canReuseEdges ? edges as Edge[] : normalizedEdgesWithHandles;

  return {
    nodes: finalNodes,
    edges: finalEdges,
    viewport: sanitizeCanvasViewport(viewport),
  };
}
