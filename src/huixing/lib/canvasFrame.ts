import type { Edge } from '@xyflow/react';
import type { CanvasNode, FrameNodeData } from '../types';
import { CANVAS_FRAMES_ENABLED } from './canvasFeatures';

const FRAME_LEFT_PADDING = 32;
const FRAME_RIGHT_PADDING = 32;
const FRAME_TOP_PADDING = 56;
const FRAME_BOTTOM_PADDING = 32;
/**
 * Smallest frame the layout can hold without crowding its children.
 * Exported so the resize control enforces the same floor the geometry helpers
 * use; letting a user drag below it produced frames too small for their own
 * contents, which then appeared to "snap back" on the next drag.
 */
export const FRAME_MIN_WIDTH = 820;
export const FRAME_MIN_HEIGHT = 300;

function nodeSize(node: CanvasNode): { width: number; height: number } {
  const data = (node.data ?? {}) as Record<string, unknown>;
  const width = Number(data.width ?? node.width);
  const height = Number(data.height ?? node.height);
  return {
    width: Number.isFinite(width) && width > 0 ? width : 280,
    height: Number.isFinite(height) && height > 0 ? height : 200,
  };
}

/**
 * Single source of truth for "is this node a frame container".
 * Both `type` and `data.type` are checked because older graphs and some
 * creation paths only set one of them.
 */
export function isCanvasFrameNode(node: { type?: string; data?: unknown } | undefined): boolean {
  return node?.type === 'frameNode'
    || (node?.data as Record<string, unknown> | undefined)?.type === 'frameNode';
}

/**
 * Remove persisted frame containers while preserving the visible position of
 * their descendants. This is the compatibility path used while frames are
 * disabled, so old projects do not keep stale parent coordinates or edges.
 */
export function disableCanvasFrames(
  nodes: CanvasNode[],
  edges: Edge[],
): { nodes: CanvasNode[]; edges: Edge[] } {
  if (CANVAS_FRAMES_ENABLED) return { nodes, edges };

  const frameIds = new Set(
    nodes.filter((node) => isCanvasFrameNode(node)).map((node) => node.id),
  );
  if (frameIds.size === 0) return { nodes, edges };

  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const hasFrameAncestor = (node: CanvasNode): boolean => {
    let parentId = node.parentId;
    let safety = 0;
    while (parentId && safety < 20) {
      const parent = nodeById.get(parentId);
      if (!parent) return false;
      if (frameIds.has(parent.id)) return true;
      parentId = parent.parentId;
      safety += 1;
    }
    return false;
  };
  const getSurvivingParentId = (node: CanvasNode): string | undefined => {
    let parentId = node.parentId;
    let safety = 0;
    while (parentId && safety < 20) {
      const parent = nodeById.get(parentId);
      if (!parent) return undefined;
      if (!frameIds.has(parent.id)) return parent.id;
      parentId = parent.parentId;
      safety += 1;
    }
    return undefined;
  };

  const nextNodes = nodes
    .filter((node) => !frameIds.has(node.id))
    .map((node) => {
      if (!hasFrameAncestor(node)) return node;

      const survivingParentId = getSurvivingParentId(node);
      const absolutePosition = getAbsoluteCanvasNodePosition(node, nodeById);
      const parentPosition = survivingParentId
        ? getAbsoluteCanvasNodePosition(nodeById.get(survivingParentId)!, nodeById)
        : { x: 0, y: 0 };
      const {
        parentId: _parentId,
        extent: _extent,
        expandParent: _expandParent,
        ...withoutFrameBounds
      } = node;

      return {
        ...withoutFrameBounds,
        ...(survivingParentId ? { parentId: survivingParentId } : {}),
        position: {
          x: absolutePosition.x - parentPosition.x,
          y: absolutePosition.y - parentPosition.y,
        },
      };
    });

  return {
    nodes: nextNodes,
    edges: edges.filter((edge) => !frameIds.has(edge.source) && !frameIds.has(edge.target)),
  };
}

export function getAbsoluteCanvasNodePosition(
  node: CanvasNode,
  nodeById: Map<string, CanvasNode>,
): { x: number; y: number } {
  let x = Number(node.position?.x ?? 0);
  let y = Number(node.position?.y ?? 0);
  let current: CanvasNode | undefined = node;
  let safety = 0;

  while (current?.parentId && safety < 20) {
    const parent = nodeById.get(current.parentId);
    if (!parent) break;
    x += Number(parent.position?.x ?? 0);
    y += Number(parent.position?.y ?? 0);
    current = parent;
    safety += 1;
  }

  return { x, y };
}

export function getCanvasFrameAncestor(
  node: CanvasNode | undefined,
  nodeById: Map<string, CanvasNode>,
): CanvasNode | undefined {
  let parentId = node?.parentId;
  let safety = 0;
  while (parentId && safety < 20) {
    const parent = nodeById.get(parentId);
    if (!parent) return undefined;
    if (parent.type === 'frameNode' || parent.data?.type === 'frameNode') return parent;
    parentId = parent.parentId;
    safety += 1;
  }
  return undefined;
}

export function collectCanvasFrameDescendants(
  frameId: string,
  nodes: CanvasNode[],
): CanvasNode[] {
  const descendants = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parentId && (node.parentId === frameId || descendants.has(node.parentId)) && !descendants.has(node.id)) {
        descendants.add(node.id);
        changed = true;
      }
    }
  }
  return nodes.filter((node) => descendants.has(node.id));
}

/**
 * Expand frames from the controlled canvas graph instead of React Flow's
 * internal `expandParent` pass. Keeping one geometry owner prevents the
 * parent and child positions from being corrected twice during a drag.
 *
 * The frame only grows. Existing child absolute positions are preserved when
 * the frame moves left or up by recalculating direct-child coordinates.
 */
export function expandCanvasFramesForDraggedNodes(
  nodes: CanvasNode[],
  changedNodeIds: Iterable<string>,
): CanvasNode[] {
  const changedIds = new Set(changedNodeIds);
  if (changedIds.size === 0) return nodes;

  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const frameIds = new Set<string>();
  for (const nodeId of changedIds) {
    const frame = getCanvasFrameAncestor(nodeById.get(nodeId), nodeById);
    if (frame) frameIds.add(frame.id);
  }
  if (frameIds.size === 0) return nodes;

  const frameUpdates = new Map<string, {
    framePosition: { x: number; y: number };
    width: number;
    height: number;
    directChildPositions: Map<string, { x: number; y: number }>;
  }>();

  for (const frameId of frameIds) {
    const frame = nodeById.get(frameId);
    if (!frame || !isCanvasFrameNode(frame)) continue;

    const framePosition = getAbsoluteCanvasNodePosition(frame, nodeById);
    const frameDimensions = nodeSize(frame);
    const descendants = collectCanvasFrameDescendants(frame.id, nodes);
    let left = framePosition.x;
    let top = framePosition.y;
    let right = framePosition.x + frameDimensions.width;
    let bottom = framePosition.y + frameDimensions.height;

    for (const child of descendants) {
      const childPosition = getAbsoluteCanvasNodePosition(child, nodeById);
      const childSize = nodeSize(child);
      // Snap to whole pixels so the frame edge lands on a clean coordinate
      // even while React Flow reports fractional drag positions.
      const childLeft = Math.round(childPosition.x);
      const childTop = Math.round(childPosition.y);
      if (childLeft < left) {
        left = childLeft - FRAME_LEFT_PADDING;
      }
      if (childTop < top) {
        top = childTop - FRAME_TOP_PADDING;
      }
      if (childLeft + childSize.width > right) {
        right = childLeft + childSize.width + FRAME_RIGHT_PADDING;
      }
      if (childTop + childSize.height > bottom) {
        bottom = childTop + childSize.height + FRAME_BOTTOM_PADDING;
      }
    }

    const width = Math.max(FRAME_MIN_WIDTH, Math.round(right - left));
    const height = Math.max(FRAME_MIN_HEIGHT, Math.round(bottom - top));
    const positionChanged = Math.round(left) !== Math.round(framePosition.x)
      || Math.round(top) !== Math.round(framePosition.y);
    const sizeChanged = width !== Math.round(frameDimensions.width)
      || height !== Math.round(frameDimensions.height);
    if (!positionChanged && !sizeChanged) continue;

    const parent = frame.parentId ? nodeById.get(frame.parentId) : undefined;
    const parentPosition = parent
      ? getAbsoluteCanvasNodePosition(parent, nodeById)
      : { x: 0, y: 0 };
    const nextFrameAbsolutePosition = { x: Math.round(left), y: Math.round(top) };
    const directChildPositions = new Map<string, { x: number; y: number }>();
    for (const child of descendants) {
      if (child.parentId !== frame.id) continue;
      const childPosition = getAbsoluteCanvasNodePosition(child, nodeById);
      directChildPositions.set(child.id, {
        x: Math.round(childPosition.x) - nextFrameAbsolutePosition.x,
        y: Math.round(childPosition.y) - nextFrameAbsolutePosition.y,
      });
    }

    frameUpdates.set(frame.id, {
      framePosition: {
        x: nextFrameAbsolutePosition.x - parentPosition.x,
        y: nextFrameAbsolutePosition.y - parentPosition.y,
      },
      width,
      height,
      directChildPositions,
    });
  }

  if (frameUpdates.size === 0) return nodes;

  return nodes.map((node) => {
    const frameUpdate = frameUpdates.get(node.id);
    if (frameUpdate) {
      const data = (node.data ?? {}) as Record<string, unknown>;
      return {
        ...node,
        position: frameUpdate.framePosition,
        width: frameUpdate.width,
        height: frameUpdate.height,
        measured: {
          ...(node.measured ?? {}),
          width: frameUpdate.width,
          height: frameUpdate.height,
        },
        data: {
          ...data,
          width: frameUpdate.width,
          height: frameUpdate.height,
        } as CanvasNode['data'],
      };
    }

    for (const frameUpdate of frameUpdates.values()) {
      const nextPosition = frameUpdate.directChildPositions.get(node.id);
      if (nextPosition) {
        return { ...node, position: nextPosition };
      }
    }
    return node;
  });
}

/**
 * Re-fit a frame to exactly bound its current children.
 *
 * `expandCanvasFramesForDraggedNodes` deliberately only grows a frame so it
 * stays stable during a drag. Once the drag ends, a frame that has been left
 * oversized should snap back to a snug border, otherwise pulling a node out
 * and pushing it back leaves a permanently bloated container behind.
 *
 * Positions are rounded so repeated expand/tighten cycles cannot accumulate
 * floating point drift. Child absolute positions are preserved.
 *
 * Pass `nodeIds` to tighten only the frames that own those nodes.
 */
export function tightenCanvasFrames(
  nodes: CanvasNode[],
  nodeIds?: Iterable<string>,
): CanvasNode[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));

  let frameIds: Set<string>;
  if (nodeIds) {
    frameIds = new Set<string>();
    for (const nodeId of nodeIds) {
      const owner = getCanvasFrameOwnerId(nodeById.get(nodeId), nodeById);
      if (owner) frameIds.add(owner);
    }
  } else {
    frameIds = new Set(
      nodes.filter((node) => isCanvasFrameNode(node)).map((node) => node.id),
    );
  }
  if (frameIds.size === 0) return nodes;

  const frameUpdates = new Map<string, {
    framePosition: { x: number; y: number };
    width: number;
    height: number;
    directChildPositions: Map<string, { x: number; y: number }>;
  }>();

  for (const frameId of frameIds) {
    const frame = nodeById.get(frameId);
    if (!frame || !isCanvasFrameNode(frame)) continue;

    const descendants = collectCanvasFrameDescendants(frame.id, nodes);
    // An empty frame is left alone: there are no children to bound, and
    // collapsing it would erase the user's placement.
    if (descendants.length === 0) continue;

    const bounds = descendants.reduce(
      (result, node) => {
        const position = getAbsoluteCanvasNodePosition(node, nodeById);
        const size = nodeSize(node);
        return {
          left: Math.min(result.left, position.x),
          top: Math.min(result.top, position.y),
          right: Math.max(result.right, position.x + size.width),
          bottom: Math.max(result.bottom, position.y + size.height),
        };
      },
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );

    // Snap the child bounds to whole pixels first. React Flow hands back
    // fractional coords during a drag; rounding the frame against raw floats
    // would leave the snug size a pixel or two off every cycle.
    const left = Math.round(bounds.left) - FRAME_LEFT_PADDING;
    const top = Math.round(bounds.top) - FRAME_TOP_PADDING;
    const width = Math.max(FRAME_MIN_WIDTH, Math.round(bounds.right) + FRAME_RIGHT_PADDING - left);
    const height = Math.max(FRAME_MIN_HEIGHT, Math.round(bounds.bottom) + FRAME_BOTTOM_PADDING - top);

    const frameAbsolute = getAbsoluteCanvasNodePosition(frame, nodeById);
    const frameDimensions = nodeSize(frame);
    if (
      left === Math.round(frameAbsolute.x)
      && top === Math.round(frameAbsolute.y)
      && width === Math.round(frameDimensions.width)
      && height === Math.round(frameDimensions.height)
    ) {
      continue;
    }

    const parent = frame.parentId ? nodeById.get(frame.parentId) : undefined;
    const parentPosition = parent
      ? getAbsoluteCanvasNodePosition(parent, nodeById)
      : { x: 0, y: 0 };
    const directChildPositions = new Map<string, { x: number; y: number }>();
    for (const child of descendants) {
      if (child.parentId !== frame.id) continue;
      const childPosition = getAbsoluteCanvasNodePosition(child, nodeById);
      directChildPositions.set(child.id, {
        x: Math.round(childPosition.x) - left,
        y: Math.round(childPosition.y) - top,
      });
    }

    frameUpdates.set(frame.id, {
      framePosition: { x: left - parentPosition.x, y: top - parentPosition.y },
      width,
      height,
      directChildPositions,
    });
  }

  if (frameUpdates.size === 0) return nodes;

  return nodes.map((node) => {
    const frameUpdate = frameUpdates.get(node.id);
    if (frameUpdate) {
      const data = (node.data ?? {}) as Record<string, unknown>;
      return {
        ...node,
        position: frameUpdate.framePosition,
        width: frameUpdate.width,
        height: frameUpdate.height,
        measured: {
          ...(node.measured ?? {}),
          width: frameUpdate.width,
          height: frameUpdate.height,
        },
        data: {
          ...data,
          width: frameUpdate.width,
          height: frameUpdate.height,
        } as CanvasNode['data'],
      };
    }

    for (const frameUpdate of frameUpdates.values()) {
      const nextPosition = frameUpdate.directChildPositions.get(node.id);
      if (nextPosition) {
        return { ...node, position: nextPosition };
      }
    }
    return node;
  });
}

/**
 * Smallest frame size that still contains every descendant of the frame,
 * given the frame's current origin.
 *
 * Used while the user resizes: letting them drag below this would hide child
 * nodes outside the border, and the next expand pass would then silently grow
 * the frame again. Clamping to the content keeps the manual resize honest and
 * matches what the geometry helpers would compute anyway.
 */
export function getCanvasFrameContentMinSize(
  frameId: string,
  nodes: CanvasNode[],
): { width: number; height: number } {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const frame = nodeById.get(frameId);
  if (!frame || !isCanvasFrameNode(frame)) {
    return { width: FRAME_MIN_WIDTH, height: FRAME_MIN_HEIGHT };
  }

  const descendants = collectCanvasFrameDescendants(frameId, nodes);
  if (descendants.length === 0) {
    return { width: FRAME_MIN_WIDTH, height: FRAME_MIN_HEIGHT };
  }

  const framePosition = getAbsoluteCanvasNodePosition(frame, nodeById);
  let right = framePosition.x + FRAME_MIN_WIDTH;
  let bottom = framePosition.y + FRAME_MIN_HEIGHT;

  for (const child of descendants) {
    const position = getAbsoluteCanvasNodePosition(child, nodeById);
    const size = nodeSize(child);
    right = Math.max(right, Math.round(position.x) + size.width + FRAME_RIGHT_PADDING);
    bottom = Math.max(bottom, Math.round(position.y) + size.height + FRAME_BOTTOM_PADDING);
  }

  return {
    width: Math.max(FRAME_MIN_WIDTH, Math.round(right - framePosition.x)),
    height: Math.max(FRAME_MIN_HEIGHT, Math.round(bottom - framePosition.y)),
  };
}

export interface CanvasFrameOptions {
  id: string;
  title: string;
  frameKey: string;
  chapterId?: string;
  source?: string;
  existingFrame?: CanvasNode;
  enabled?: boolean;
}

export interface WrappedCanvasFrame {
  frame: CanvasNode;
  children: CanvasNode[];
}

export interface CanvasBatchFrameOptions {
  id: string;
  title: string;
  frameKey: string;
  chapterId?: string;
  source?: string;
  enabled?: boolean;
}

export function getCanvasFrameDescendantIds(
  frameId: string,
  nodes: CanvasNode[],
): string[] {
  return collectCanvasFrameDescendants(frameId, nodes).map((node) => node.id);
}

/**
 * Return the frame that owns a node for edge-layer decisions.
 * A frame node owns itself so edges from the frame to an outside node are
 * treated as boundary edges as well.
 */
export function getCanvasFrameOwnerId(
  node: CanvasNode | undefined,
  nodeById: Map<string, CanvasNode>,
): string | undefined {
  if (!node) return undefined;
  if (isCanvasFrameNode(node)) return node.id;
  return getCanvasFrameAncestor(node, nodeById)?.id;
}

/**
 * Frame borders are rendered in the node layer. Raise only edges that cross
 * into or out of a frame so the border cannot visually interrupt them.
 */
export function isCanvasFrameBoundaryEdge(
  edge: Pick<Edge, 'source' | 'target'>,
  nodes: CanvasNode[],
): boolean {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const sourceOwnerId = getCanvasFrameOwnerId(nodeById.get(edge.source), nodeById);
  const targetOwnerId = getCanvasFrameOwnerId(nodeById.get(edge.target), nodeById);

  return sourceOwnerId !== targetOwnerId
    && (sourceOwnerId !== undefined || targetOwnerId !== undefined);
}

/**
 * Wrap the output of a multi-node operation in one reusable frame.
 *
 * A single derived node stays on the canvas by itself unless its source is
 * already inside a frame. In that case it joins the existing frame so later
 * batch operations remain complete and idempotent.
 */
export function wrapCanvasBatchInFrame(
  allNodes: CanvasNode[],
  generatedNodeIds: string[],
  sourceNodeIds: string[],
  options: CanvasBatchFrameOptions,
): CanvasNode[] {
  if (options.enabled === false) return allNodes;

  const uniqueGeneratedIds = [...new Set(generatedNodeIds)];
  if (uniqueGeneratedIds.length === 0) return allNodes;

  const nodeById = new Map(allNodes.map((node) => [node.id, node] as const));
  const sourceNodes = [...new Set(sourceNodeIds)]
    .map((id) => nodeById.get(id))
    .filter((node): node is CanvasNode => Boolean(node));
  const sourceFrames = sourceNodes
    .map((node) => getCanvasFrameAncestor(node, nodeById))
    .filter((node): node is CanvasNode => Boolean(node));
  const sharedFrame = sourceFrames.length > 0
    && sourceFrames.every((frame) => frame.id === sourceFrames[0].id)
    ? sourceFrames[0]
    : undefined;

  // If there is already one frame for the source, even a single newly
  // materialized output must join it. Otherwise only a true multi-node
  // operation creates a new frame.
  if (!sharedFrame && uniqueGeneratedIds.length < 2) return allNodes;

  const existingDescendantIds = sharedFrame
    ? collectCanvasFrameDescendants(sharedFrame.id, allNodes).map((node) => node.id)
    : [];
  const rootSourceIds = sourceNodes
    .filter((node) => !node.parentId)
    .map((node) => node.id);
  const childIds = [
    ...(sharedFrame ? existingDescendantIds : rootSourceIds),
    ...uniqueGeneratedIds,
  ].filter((id, index, list) => list.indexOf(id) === index);
  const sharedFrameData = (sharedFrame?.data ?? {}) as Record<string, unknown>;
  const wrapped = wrapCanvasNodesInFrame(allNodes, childIds, {
    ...options,
    id: sharedFrame?.id ?? options.id,
    ...(sharedFrame
      ? {
          title: String(sharedFrameData.title ?? options.title),
          frameKey: String(sharedFrameData.frameKey ?? options.frameKey),
          chapterId: String(sharedFrameData.chapterId ?? options.chapterId ?? ''),
          source: String(sharedFrameData.source ?? options.source ?? ''),
        }
      : {}),
    existingFrame: sharedFrame,
  });
  if (!wrapped) return allNodes;

  const wrappedById = new Map(wrapped.children.map((node) => [node.id, node] as const));
  const nextNodes = allNodes.map((node) => {
    if (node.id === wrapped.frame.id) return wrapped.frame;
    return wrappedById.get(node.id) ?? node;
  });
  if (!sharedFrame) {
    const firstChildIndex = nextNodes.findIndex((node) => childIds.includes(node.id));
    nextNodes.splice(firstChildIndex < 0 ? 0 : firstChildIndex, 0, wrapped.frame);
  }

  // Reparenting output nodes can remove them from an older frame. Recompute
  // metadata from actual parentId relationships so persisted graphs stay
  // truthful instead of relying on stale childNodeIds arrays.
  return nextNodes.map((node) => {
    if (!isCanvasFrameNode(node)) return node;
    const descendants = collectCanvasFrameDescendants(node.id, nextNodes);
    const data = (node.data ?? {}) as Record<string, unknown>;
    const childNodeIds = descendants.map((child) => child.id);
    const imageNodeIds = descendants
      .filter((child) => child.type === 'imageNode' || child.data?.type === 'imageNode')
      .map((child) => child.id);
    const videoNodeIds = descendants
      .filter((child) => child.type === 'videoNode' || child.data?.type === 'videoNode')
      .map((child) => child.id);
    return {
      ...node,
      data: {
        ...data,
        childNodeIds,
        imageNodeIds,
        videoNodeIds,
      } as FrameNodeData,
    };
  });
}

/**
 * Wraps the supplied nodes without changing their absolute canvas position.
 * Existing frame geometry is retained and expanded only when new children
 * fall outside its current bounds.
 */
export function wrapCanvasNodesInFrame(
  allNodes: CanvasNode[],
  childIds: string[],
  options: CanvasFrameOptions,
): WrappedCanvasFrame | null {
  if (options.enabled === false) return null;

  const nodeById = new Map(allNodes.map((node) => [node.id, node] as const));
  const children = childIds
    .map((id) => nodeById.get(id))
    .filter((node): node is CanvasNode => Boolean(node));
  if (children.length === 0) return null;

  const bounds = children.reduce(
    (result, node) => {
      const position = getAbsoluteCanvasNodePosition(node, nodeById);
      const size = nodeSize(node);
      return {
        left: Math.min(result.left, position.x),
        top: Math.min(result.top, position.y),
        right: Math.max(result.right, position.x + size.width),
        bottom: Math.max(result.bottom, position.y + size.height),
      };
    },
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  );

  const existingFrame = options.existingFrame;
  const existingAbsolutePosition = existingFrame
    ? getAbsoluteCanvasNodePosition(existingFrame, nodeById)
    : undefined;
  const existingFrameParent = existingFrame?.parentId
    ? nodeById.get(existingFrame.parentId)
    : undefined;
  const existingFrameParentPosition = existingFrameParent
    ? getAbsoluteCanvasNodePosition(existingFrameParent, nodeById)
    : { x: 0, y: 0 };
  const existingPosition = existingAbsolutePosition ?? {
    x: bounds.left - FRAME_LEFT_PADDING,
    y: bounds.top - FRAME_TOP_PADDING,
  };
  const existingSize = existingFrame ? nodeSize(existingFrame) : { width: 0, height: 0 };
  const left = Math.min(existingFrame ? existingPosition.x : Infinity, bounds.left - FRAME_LEFT_PADDING);
  const top = Math.min(existingFrame ? existingPosition.y : Infinity, bounds.top - FRAME_TOP_PADDING);
  const right = Math.max(
    existingFrame ? existingPosition.x + existingSize.width : -Infinity,
    bounds.right + FRAME_RIGHT_PADDING,
  );
  const bottom = Math.max(
    existingFrame ? existingPosition.y + existingSize.height : -Infinity,
    bounds.bottom + FRAME_BOTTOM_PADDING,
  );
  const width = Math.max(FRAME_MIN_WIDTH, right - left);
  const height = Math.max(FRAME_MIN_HEIGHT, bottom - top);

  const frameData = (existingFrame?.data ?? {}) as Record<string, unknown>;
  const frame: CanvasNode = {
    ...(existingFrame ?? {}),
    id: options.id,
    type: 'frameNode',
    position: {
      x: left - existingFrameParentPosition.x,
      y: top - existingFrameParentPosition.y,
    },
    zIndex: undefined,
    data: {
      ...frameData,
      type: 'frameNode',
      title: options.title,
      frameKey: options.frameKey,
      ...(options.chapterId ? { chapterId: options.chapterId } : {}),
      ...(options.source ? { source: options.source } : {}),
      childNodeIds: children.map((node) => node.id),
      imageNodeIds: children
        .filter((node) => node.type === 'imageNode' || node.data?.type === 'imageNode')
        .map((node) => node.id),
      videoNodeIds: children
        .filter((node) => node.type === 'videoNode' || node.data?.type === 'videoNode')
        .map((node) => node.id),
      width,
      height,
    } as FrameNodeData,
    width,
    height,
  };

  const wrappedChildren = children.map((node) => {
    const absolutePosition = getAbsoluteCanvasNodePosition(node, nodeById);
    const { extent: _extent, expandParent: _expandParent, ...withoutFrameBounds } = node;
    return {
      ...withoutFrameBounds,
      parentId: frame.id,
      position: {
        x: absolutePosition.x - left,
        y: absolutePosition.y - top,
      },
    };
  });

  return { frame, children: wrappedChildren };
}
