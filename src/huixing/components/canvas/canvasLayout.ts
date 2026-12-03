import type { CanvasNode } from '../../types';
import type { Edge } from '@xyflow/react';
import type { RelationMeta, RelationType } from '../../types';
import { toDisplayText } from '../../lib/textContent';
import { isCanvasFrameNode } from '../../lib/canvasFrame';

export const LAYOUT_START_X = 420;
export const LAYOUT_START_Y = 120;
const LAYOUT_COLS = 2;
const LAYOUT_GAP_X = 420;
const LAYOUT_GAP_Y = 280;
const POSITION_BUCKET = 32;

type NodeRect = { x: number; y: number; width: number; height: number };

type NodeSizeResolver = (node: CanvasNode) => { width: number; height: number };

function getDefaultNodeSize(node: CanvasNode): { width: number; height: number } {
  switch (String(node.data?.type ?? node.type ?? '')) {
    case 'frameNode':
      return { width: 960, height: 420 };
    case 'shotContainer':
      return { width: 400, height: 300 };
    case 'imageNode':
    case 'videoNode':
      return { width: 480, height: 270 };
    case 'audioNode':
      return { width: 320, height: 220 };
    case 'storyboardTableNode':
      return { width: 480, height: 270 };
    case 'chapterNode':
      return { width: 380, height: 290 };
    case 'shotNode':
      return { width: 360, height: 220 };
    case 'textNode':
      return { width: 200, height: 120 };
    default:
      return { width: 280, height: 200 };
  }
}

function getNodeSize(node: CanvasNode): { width: number; height: number } {
  const data = node.data as Record<string, unknown> | undefined;
  const defaults = getDefaultNodeSize(node);
  const widthValue = Number(
    (data?.width ?? node.width ?? node.measured?.width ?? defaults.width) as number,
  );
  const heightValue = Number(
    (data?.height ?? node.height ?? node.measured?.height ?? defaults.height) as number,
  );
  return {
    width: Number.isFinite(widthValue) && widthValue > 0 ? widthValue : defaults.width,
    height: Number.isFinite(heightValue) && heightValue > 0 ? heightValue : defaults.height,
  };
}

/**
 * Agent payloads may omit node dimensions or put them only on the node
 * envelope. Persist one normalized geometry shape so React Flow and the
 * organizer reserve the same footprint.
 */
export function normalizeCanvasNodeGeometry(node: CanvasNode): CanvasNode {
  const size = getNodeSize(node);
  const data = (node.data && typeof node.data === 'object' ? node.data : {}) as Record<string, unknown>;
  const dataWidth = Number(data.width);
  const dataHeight = Number(data.height);
  const nextData = {
    ...data,
    width: Number.isFinite(dataWidth) && dataWidth > 0 ? dataWidth : size.width,
    height: Number.isFinite(dataHeight) && dataHeight > 0 ? dataHeight : size.height,
  };
  const sameData = data.width === nextData.width && data.height === nextData.height;
  const sameNodeSize = node.width === size.width && node.height === size.height;
  if (sameData && sameNodeSize) return node;
  return {
    ...node,
    data: nextData as CanvasNode['data'],
    width: size.width,
    height: size.height,
  };
}

/**
 * Lay out only nodes created by an Agent. Existing top-level nodes are
 * obstacles; child nodes keep their parent-relative coordinates.
 */
export function placeNewCanvasNodes(
  nodes: CanvasNode[],
  newNodeIds: string[],
  edges: Edge[] = [],
): CanvasNode[] {
  if (nodes.length === 0 || newNodeIds.length === 0) return nodes;

  const uniqueNewNodeIds = [...new Set(newNodeIds)];
  const newIds = new Set(uniqueNewNodeIds);
  const occupiedNodes = nodes.filter((node) => !newIds.has(node.id) && !node.parentId);
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const incomingNewCount = new Map(
    uniqueNewNodeIds.map((id) => [
      id,
      edges.filter((edge) => edge.target === id && newIds.has(edge.source)).length,
    ] as const),
  );
  const ready = uniqueNewNodeIds
    .filter((id) => (incomingNewCount.get(id) ?? 0) === 0)
    .sort((a, b) => a.localeCompare(b));
  const orderedIds: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    orderedIds.push(id);
    for (const edge of edges) {
      if (edge.source !== id || !newIds.has(edge.target)) continue;
      const nextCount = (incomingNewCount.get(edge.target) ?? 1) - 1;
      incomingNewCount.set(edge.target, nextCount);
      if (nextCount === 0) ready.push(edge.target);
    }
    ready.sort((a, b) => a.localeCompare(b));
  }
  for (const id of uniqueNewNodeIds) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }
  const positioned = new Map<string, CanvasNode>();
  let changed = false;

  for (const nodeId of orderedIds) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    const normalized = normalizeCanvasNodeGeometry(node);
    if (normalized.parentId) {
      positioned.set(nodeId, normalized);
      changed ||= normalized !== node;
      continue;
    }

    const incoming = edges.find((edge) => edge.target === nodeId && nodeById.has(edge.source));
    const outgoing = edges.find((edge) => edge.source === nodeId && nodeById.has(edge.target));
    const source = incoming
      ? positioned.get(incoming.source) ?? nodeById.get(incoming.source)
      : undefined;
    const target = outgoing
      ? positioned.get(outgoing.target) ?? nodeById.get(outgoing.target)
      : undefined;
    const nodeSize = getNodeSize(normalized);
    const requestedPosition = source
      ? {
          x: Number(source.position?.x ?? 0) + getNodeSize(source).width + ORGANIZE_COLUMN_GAP,
          y: Number(source.position?.y ?? 0),
        }
      : target
        ? {
            x: Number(target.position?.x ?? 0) - nodeSize.width - ORGANIZE_COLUMN_GAP,
            y: Number(target.position?.y ?? 0),
          }
        : normalized.position;
    const candidate = {
      ...normalized,
      position: requestedPosition,
    };
    const position = findNextAvailableCanvasPosition([...occupiedNodes, ...positioned.values()], candidate);
    const nextNode = (
      normalized.position?.x === position.x
      && normalized.position?.y === position.y
    )
      ? normalized
      : { ...normalized, position };
    positioned.set(nodeId, nextNode);
    changed ||= nextNode !== node;
  }

  if (!changed) return nodes;
  return nodes.map((node) => positioned.get(node.id) ?? node);
}

function getNodeRect(
  node: CanvasNode,
  position = node.position,
  resolveSize: NodeSizeResolver = getNodeSize,
): NodeRect {
  const size = resolveSize(node);
  return {
    x: Number(position?.x ?? 0),
    y: Number(position?.y ?? 0),
    width: size.width,
    height: size.height,
  };
}

function intersects(a: NodeRect, b: NodeRect): boolean {
  return !(
    a.x + a.width + 8 <= b.x
    || b.x + b.width + 8 <= a.x
    || a.y + a.height + 8 <= b.y
    || b.y + b.height + 8 <= a.y
  );
}

function hasMeaningfulPosition(node: CanvasNode): boolean {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  return Number.isFinite(x) && Number.isFinite(y) && !(x === 0 && y === 0);
}

function getLayoutBucket(node: CanvasNode): string {
  const data = node.data as Record<string, unknown> | undefined;
  const chapterId = toDisplayText(data?.chapterId ?? data?.chapter_index ?? data?.chapterIndex);
  const sceneId = toDisplayText(data?.sceneId ?? data?.scene_id);
  const sortOrder = toDisplayText(data?.sortOrder ?? data?.order);
  return [chapterId, sceneId, sortOrder].filter(Boolean).join('|') || node.type || node.id;
}

function getChapterGroupKey(node: CanvasNode): string {
  const data = node.data as Record<string, unknown> | undefined;
  return toDisplayText(data?.chapterId ?? data?.chapter_index ?? data?.chapterIndex) || 'ungrouped';
}

function getLayoutOrder(node: CanvasNode): number {
  const data = node.data as Record<string, unknown> | undefined;
  const chapterIndex = Number(data?.chapterIndex ?? data?.chapter_index ?? 0);
  const sceneId = Number(data?.sceneId ?? data?.scene_id ?? 0);
  const sortOrder = Number(data?.sortOrder ?? data?.order ?? 0);
  return chapterIndex * 1000 + sceneId * 10 + sortOrder;
}

function getNodeSignature(node: CanvasNode): string {
  const data = node.data as Record<string, unknown> | undefined;
  const parts = [
    toDisplayText(node.type),
    toDisplayText(data?.chapterId ?? data?.chapter_id),
    toDisplayText(data?.sceneId ?? data?.scene_id),
    toDisplayText(data?.shotId ?? data?.shot_id),
    toDisplayText(data?.label ?? data?.title ?? node.id),
    toDisplayText(data?.text ?? data?.description ?? data?.prompt),
  ];
  return parts.join('|');
}

function dedupeCanvasNodes(nodes: CanvasNode[]): CanvasNode[] {
  const seen = new Map<string, CanvasNode>();
  for (const node of nodes) {
    const signature = getNodeSignature(node);
    if (!seen.has(signature)) {
      seen.set(signature, node);
    }
  }
  return [...seen.values()];
}

function countDenseCollisions(nodes: CanvasNode[]): number {
  const buckets = new Map<string, number>();
  let collisions = 0;
  for (const node of nodes) {
    const rect = getNodeRect(node);
    const bucket = [
      Math.round(rect.x / POSITION_BUCKET),
      Math.round(rect.y / POSITION_BUCKET),
    ].join(':');
    const seen = buckets.get(bucket) || 0;
    if (seen > 0) collisions += 1;
    buckets.set(bucket, seen + 1);
  }
  return collisions;
}

export function shouldAutoLayoutCanvasNodes(nodes: CanvasNode[]): boolean {
  if (nodes.length < 2) return false;
  if (nodes.every((node) => !hasMeaningfulPosition(node))) return true;
  const collisionCount = countDenseCollisions(nodes);
  return collisionCount / nodes.length >= 0.25;
}

export function autoLayoutCanvasNodes(nodes: CanvasNode[]): CanvasNode[] {
  const deduped = dedupeCanvasNodes(nodes);
  if (!shouldAutoLayoutCanvasNodes(deduped)) {
    return deduped;
  }

  const content = deduped;

  const groupedContent = new Map<string, CanvasNode[]>();
  const orderedKeys: string[] = [];
  [...content].sort((a, b) => {
    const bucketDiff = getLayoutBucket(a).localeCompare(getLayoutBucket(b));
    if (bucketDiff !== 0) return bucketDiff;
    const orderDiff = getLayoutOrder(a) - getLayoutOrder(b);
    if (orderDiff !== 0) return orderDiff;
    return a.id.localeCompare(b.id);
  }).forEach((node) => {
    const key = getChapterGroupKey(node);
    if (!groupedContent.has(key)) {
      groupedContent.set(key, []);
      orderedKeys.push(key);
    }
    groupedContent.get(key)!.push(node);
  });

  const placed: CanvasNode[] = [];
  const occupied: NodeRect[] = [];

  orderedKeys.forEach((key, groupIndex) => {
    const group = groupedContent.get(key) || [];
    const maxWidth = Math.max(...group.map((node) => getNodeSize(node).width), 280);
    const maxHeight = Math.max(...group.map((node) => getNodeSize(node).height), 180);
    const groupBase = {
      x: LAYOUT_START_X + (groupIndex % LAYOUT_COLS) * (maxWidth + LAYOUT_GAP_X),
      y: LAYOUT_START_Y + Math.floor(groupIndex / LAYOUT_COLS) * (maxHeight + LAYOUT_GAP_Y),
    };

    group.forEach((node, index) => {
      const size = getNodeSize(node);
      let nextPosition = {
        x: groupBase.x + (index % 2) * Math.min(140, maxWidth * 0.35),
        y: groupBase.y + Math.floor(index / 2) * (maxHeight + 64),
      };

      const initialRect = getNodeRect(node, nextPosition);
      let safety = 0;
      while (occupied.some((rect) => intersects(rect, initialRect)) && safety < 20) {
        nextPosition = {
          x: nextPosition.x + 36,
          y: nextPosition.y + 28,
        };
        safety += 1;
        const shiftedRect = getNodeRect(node, nextPosition);
        if (!occupied.some((rect) => intersects(rect, shiftedRect))) {
          break;
        }
      }

      const placedNode: CanvasNode = {
        ...node,
        position: nextPosition,
        width: node.width ?? size.width,
        height: node.height ?? size.height,
      };
      occupied.push(getNodeRect(placedNode));
      placed.push(placedNode);
    });
  });

  return placed;
}

export function findNextAvailableCanvasPosition(nodes: CanvasNode[], node: CanvasNode): { x: number; y: number } {
  const occupied = nodes.map((item) => getNodeRect(item));
  const baseIndex = nodes.length;
  const defaultCandidate = {
    x: LAYOUT_START_X + (baseIndex % LAYOUT_COLS) * LAYOUT_GAP_X,
    y: LAYOUT_START_Y + Math.floor(baseIndex / LAYOUT_COLS) * LAYOUT_GAP_Y,
  };
  const requestedCandidate = hasMeaningfulPosition(node)
    ? { x: Number(node.position.x), y: Number(node.position.y) }
    : defaultCandidate;
  const size = getNodeSize(node);
  const columnGap = Math.max(48, Math.round(size.width * 0.18));
  const rowGap = Math.max(48, Math.round(size.height * 0.18));
  const rowStep = size.height + rowGap;
  const columnStep = size.width + columnGap;

  // Keep the requested anchor when possible. When it is occupied, scan
  // complete rows using the actual node dimensions instead of drifting
  // diagonally, which could still land on another large node.
  for (let row = 0; row < 64; row += 1) {
    for (let column = 0; column < 64; column += 1) {
      const candidate = {
        x: requestedCandidate.x + column * columnStep,
        y: requestedCandidate.y + row * rowStep,
      };
      const rect = getNodeRect(node, candidate);
      if (!occupied.some((item) => intersects(item, rect))) {
        return {
          x: Number.isFinite(candidate.x) ? candidate.x : LAYOUT_START_X,
          y: Number.isFinite(candidate.y) ? candidate.y : LAYOUT_START_Y,
        };
      }
    }
  }

  // The grid above is intentionally bounded. If a pathological graph fills
  // it, use a deterministic fallback below the current content.
  const fallback = {
    x: defaultCandidate.x,
    y: Math.max(
      defaultCandidate.y,
      ...occupied.map((rect) => rect.y + rect.height + rowGap),
    ),
  };
  return {
    x: Number.isFinite(fallback.x) ? fallback.x : LAYOUT_START_X,
    y: Number.isFinite(fallback.y) ? fallback.y : LAYOUT_START_Y,
  };
}

/**
 * Topological layout — arranges nodes based on their semantic relation edges.
 * Nodes connected by 'sequence' edges are laid out left-to-right as a chain.
 * Nodes with 'reference' or 'inspiration' edges are placed below their target.
 * Nodes without relations are placed in a grid below the main flow.
 */
export function autoLayoutByRelations(
  nodes: CanvasNode[],
  edges: Edge[],
  startX = 80,
  startY = 80,
): CanvasNode[] {
  // 1. Build adjacency: for each node, collect outgoing/incoming relation edges
  const adjacency = new Map<string, { out: { id: string; type: RelationType }[]; in: { id: string; type: RelationType }[] }>();
  for (const n of nodes) adjacency.set(n.id, { out: [], in: [] });
  for (const e of edges) {
    const meta = e.data?.relation as RelationMeta | undefined;
    if (!meta) continue;
    const aOut = adjacency.get(e.source);
    if (aOut) aOut.out.push({ id: e.target, type: meta.type });
    const aIn = adjacency.get(e.target);
    if (aIn) aIn.in.push({ id: e.source, type: meta.type });
  }

  // 2. Topological sort: nodes with incoming 'sequence' come later
  //    Simple Kahn's algorithm
  const inDegree = new Map<string, number>();
  for (const n of nodes) inDegree.set(n.id, 0);
  for (const [, adj] of adjacency) {
    for (const out of adj.out) {
      if (out.type === 'sequence') {
        inDegree.set(out.id, (inDegree.get(out.id) || 0) + 1);
      }
    }
  }
  const queue = nodes.filter(n => (inDegree.get(n.id) || 0) === 0).map(n => n.id);
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topoOrder.push(id);
    for (const out of (adjacency.get(id)?.out || [])) {
      if (out.type === 'sequence') {
        const newDeg = (inDegree.get(out.id) || 1) - 1;
        inDegree.set(out.id, newDeg);
        if (newDeg === 0) queue.push(out.id);
      }
    }
  }
  // Append any remaining nodes not in sequence
  for (const n of nodes) {
    if (!topoOrder.includes(n.id)) topoOrder.push(n.id);
  }

  // 3. Place nodes: sequence chain in main row, references below
  const GAP_X = 320;
  const GAP_Y = 240;
  const REF_GAP_Y = 200;
  const placed = new Map<string, { x: number; y: number }>();
  let seqX = startX;
  for (const id of topoOrder) {
    const node = nodes.find(n => n.id === id);
    if (!node) continue;
    const adj = adjacency.get(id);
    const size = { w: Number(node.data?.width ?? 280), h: Number(node.data?.height ?? 200) };

    // If this node has incoming 'sequence' — place after the source
    if (adj && adj.in.some(e => e.type === 'sequence')) {
      const seqSource = adj.in.find(e => e.type === 'sequence')!;
      const sourcePos = placed.get(seqSource.id);
      if (sourcePos) {
        seqX = sourcePos.x + GAP_X;
      }
    }

    // Place reference/inspiration nodes offset from their target
    if (adj && adj.out.some(e => e.type === 'reference' || e.type === 'inspiration')) {
      for (const out of adj.out) {
        if (out.type === 'reference' || out.type === 'inspiration') {
          const targetNode = nodes.find(n => n.id === out.id);
          if (targetNode && !placed.has(out.id)) {
            placed.set(out.id, {
              x: startX + 60 + topoOrder.indexOf(out.id) % 3 * GAP_X,
              y: startY + GAP_Y + Math.floor(topoOrder.indexOf(out.id) / 3) * REF_GAP_Y,
            });
          }
        }
      }
    }

    const isSequenceNode = Boolean(
      adj?.in.some((edge) => edge.type === 'sequence')
      || adj?.out.some((edge) => edge.type === 'sequence'),
    );
    placed.set(id, {
      x: seqX,
      y: isSequenceNode ? startY : startY + Math.floor(topoOrder.indexOf(id) / 4) * GAP_Y,
    });
    seqX += size.w + 80;
  }

  return nodes.map(n => ({
    ...n,
    position: placed.get(n.id) || n.position,
  }));
}

export type OrganizeLayoutStrategy = 'relation' | 'grid' | 'selection';

export interface OrganizeCanvasResult {
  nodes: CanvasNode[];
  movedCount: number;
  strategy: OrganizeLayoutStrategy;
  /** Nodes that were excluded because a parent node owns their position. */
  skippedChildCount: number;
}

const ORGANIZE_COLUMN_GAP = 96;
const ORGANIZE_ROW_GAP = 72;
const ORGANIZE_MARGIN_X = 160;
const ORGANIZE_MARGIN_Y = 140;
const ORGANIZE_MAX_COLUMNS = 4;
/** Nodes below this count animate into place; larger graphs snap to avoid jank. */
export const ORGANIZE_ANIMATION_LIMIT = 40;

function getAdaptiveColumnCount(nodeCount: number, maxColumns = 5): number {
  if (nodeCount <= 1) return 1;
  if (nodeCount <= 4) return 2;
  return Math.min(maxColumns, Math.max(3, Math.round(Math.sqrt(nodeCount * 0.6))));
}

function getRelationType(edge: Edge): RelationType | null {
  const meta = edge.data?.relation as RelationMeta | undefined;
  return meta?.type ?? null;
}

const PRIMARY_LAYOUT_RELATIONS = new Set<RelationType>([
  'sequence',
  'text_to_shot',
  'derived_from',
  'generated_image',
  'generated_video',
  'input_output',
]);

function isPrimaryLayoutRelation(type: RelationType | null): type is RelationType {
  return type !== null && PRIMARY_LAYOUT_RELATIONS.has(type);
}

function hasPrimaryLayoutRelation(edges: Edge[]): boolean {
  return edges.some((edge) => isPrimaryLayoutRelation(getRelationType(edge)));
}

/**
 * Relation-aware layered layout. Sources occupy earlier columns than targets;
 * nodes inside a layer use a compact grid to avoid creating a very tall graph.
 */
function organizeByRelations(
  nodes: CanvasNode[],
  edges: Edge[],
  resolveSize: NodeSizeResolver,
): Map<string, { x: number; y: number }> {
  const adjacency = new Map<string, { out: { id: string; type: RelationType }[]; in: { id: string; type: RelationType }[] }>();
  for (const node of nodes) adjacency.set(node.id, { out: [], in: [] });
  for (const edge of edges) {
    const type = getRelationType(edge);
    if (!isPrimaryLayoutRelation(type)) continue;
    adjacency.get(edge.source)?.out.push({ id: edge.target, type });
    adjacency.get(edge.target)?.in.push({ id: edge.source, type });
  }

  const relatedIds = new Set<string>();
  for (const [id, adj] of adjacency) {
    if (adj.in.length > 0 || adj.out.length > 0) relatedIds.add(id);
  }
  const relatedNodes = nodes.filter((node) => relatedIds.has(node.id));
  const freeNodes = nodes.filter((node) => !relatedIds.has(node.id));
  const positions = new Map<string, { x: number; y: number }>();

  // Assign a layer from left to right. A node's layer is always after its
  // incoming sources, so every normal edge gets a clear horizontal direction.
  const indegree = new Map<string, number>(
    relatedNodes.map((node) => [node.id, adjacency.get(node.id)?.in.length ?? 0]),
  );
  const queue = relatedNodes
    .filter((node) => (indegree.get(node.id) ?? 0) === 0)
    .sort((a, b) => getLayoutOrder(a) - getLayoutOrder(b) || a.id.localeCompare(b.id))
    .map((node) => node.id);
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topoOrder.push(id);
    for (const next of adjacency.get(id)?.out ?? []) {
      const nextDegree = (indegree.get(next.id) ?? 0) - 1;
      indegree.set(next.id, nextDegree);
      if (nextDegree === 0) queue.push(next.id);
    }
  }
  // Cyclic or malformed relation graphs still get a deterministic layout.
  for (const node of relatedNodes) {
    if (!topoOrder.includes(node.id)) topoOrder.push(node.id);
  }

  const layerById = new Map<string, number>();
  topoOrder.forEach((id) => {
    const incomingLayers = (adjacency.get(id)?.in ?? [])
      .map((entry) => layerById.get(entry.id))
      .filter((layer): layer is number => layer !== undefined);
    layerById.set(id, incomingLayers.length > 0 ? Math.max(...incomingLayers) + 1 : 0);
  });

  const layers = new Map<number, CanvasNode[]>();
  for (const node of relatedNodes) {
    const layer = layerById.get(node.id) ?? 0;
    layers.set(layer, [...(layers.get(layer) ?? []), node]);
  }

  // A long single-lane chain is technically layered but visually poor.
  // Wrap it into a compact reading grid so a 15-node flow resembles 3 x 5.
  const isLongSingleLane = relatedNodes.length > 8
    && [...layers.values()].every((layerNodes) => layerNodes.length <= 1);
  if (isLongSingleLane) {
    const ordered = topoOrder
      .map((id) => nodes.find((node) => node.id === id))
      .filter((node): node is CanvasNode => Boolean(node));
    const columns = getAdaptiveColumnCount(ordered.length);
    const cellWidth = Math.max(...ordered.map((node) => resolveSize(node).width), 280);
    const cellHeight = Math.max(...ordered.map((node) => resolveSize(node).height), 180);
    return new Map(
      ordered.map((node, index) => {
        const row = Math.floor(index / columns);
        const rowStart = row * columns;
        const rowCount = Math.min(columns, ordered.length - rowStart);
        const columnInRow = index - rowStart;
        const displayColumn = row % 2 === 1
          ? rowCount - 1 - columnInRow
          : columnInRow;
        return [
          node.id,
          {
            x: ORGANIZE_MARGIN_X + displayColumn * (cellWidth + ORGANIZE_COLUMN_GAP),
            y: ORGANIZE_MARGIN_Y + row * (cellHeight + ORGANIZE_ROW_GAP),
          },
        ] as const;
      }),
    );
  }

  let cursorX = ORGANIZE_MARGIN_X;
  let relationBottom = ORGANIZE_MARGIN_Y;
  const maxLayer = Math.max(-1, ...layers.keys());
  for (let layer = 0; layer <= maxLayer; layer += 1) {
    const layerNodes = layers.get(layer) ?? [];
    if (layerNodes.length === 0) continue;

    const orderedLayer = [...layerNodes].sort((a, b) => {
      const aParents = (adjacency.get(a.id)?.in ?? [])
        .map((entry) => positions.get(entry.id)?.y)
        .filter((value): value is number => value !== undefined);
      const bParents = (adjacency.get(b.id)?.in ?? [])
        .map((entry) => positions.get(entry.id)?.y)
        .filter((value): value is number => value !== undefined);
      const aAnchor = aParents.length > 0
        ? aParents.reduce((sum, value) => sum + value, 0) / aParents.length
        : getLayoutOrder(a);
      const bAnchor = bParents.length > 0
        ? bParents.reduce((sum, value) => sum + value, 0) / bParents.length
        : getLayoutOrder(b);
      return aAnchor - bAnchor || getLayoutOrder(a) - getLayoutOrder(b) || a.id.localeCompare(b.id);
    });

    const layerColumns = getAdaptiveColumnCount(orderedLayer.length, 4);
    const layerCellWidth = Math.max(
      ...orderedLayer.map((node) => resolveSize(node).width),
      280,
    );
    const layerCellHeight = Math.max(
      ...orderedLayer.map((node) => resolveSize(node).height),
      180,
    );
    const layerRows = Math.ceil(orderedLayer.length / layerColumns);
    const layerWidth = layerColumns * layerCellWidth
      + Math.max(0, layerColumns - 1) * ORGANIZE_COLUMN_GAP;

    orderedLayer.forEach((node, index) => {
      const row = Math.floor(index / layerColumns);
      const rowStart = row * layerColumns;
      const rowCount = Math.min(layerColumns, orderedLayer.length - rowStart);
      const columnInRow = index - rowStart;
      const displayColumn = row % 2 === 1
        ? rowCount - 1 - columnInRow
        : columnInRow;
      const size = resolveSize(node);
      positions.set(node.id, {
        x: cursorX + displayColumn * (layerCellWidth + ORGANIZE_COLUMN_GAP),
        y: ORGANIZE_MARGIN_Y + row * (layerCellHeight + ORGANIZE_ROW_GAP),
      });
      relationBottom = Math.max(
        relationBottom,
        ORGANIZE_MARGIN_Y + row * (layerCellHeight + ORGANIZE_ROW_GAP) + size.height,
      );
    });
    relationBottom = Math.max(
      relationBottom,
      ORGANIZE_MARGIN_Y + layerRows * layerCellHeight
        + Math.max(0, layerRows - 1) * ORGANIZE_ROW_GAP,
    );
    cursorX += layerWidth + ORGANIZE_COLUMN_GAP;
  }

  // Free-standing nodes form a separate grid below the relation graph.
  const columns = getAdaptiveColumnCount(freeNodes.length, ORGANIZE_MAX_COLUMNS);
  let column = 0;
  let rowY = relationBottom + ORGANIZE_ROW_GAP;
  let rowHeight = 0;
  for (const node of [...freeNodes].sort(
    (a, b) => getLayoutOrder(a) - getLayoutOrder(b) || a.id.localeCompare(b.id),
  )) {
    const size = resolveSize(node);
    if (column >= columns) {
      column = 0;
      rowY += rowHeight + ORGANIZE_ROW_GAP;
      rowHeight = 0;
    }
    positions.set(node.id, {
      x: ORGANIZE_MARGIN_X + column * (size.width + ORGANIZE_COLUMN_GAP),
      y: rowY,
    });
    rowHeight = Math.max(rowHeight, size.height);
    column += 1;
  }

  return positions;
}

/**
 * Normalize nodes into a grid that respects chapter grouping while removing
 * overlaps. Used for fresh/messy canvases that have no usable relations.
 */
function organizeByGrid(
  nodes: CanvasNode[],
  resolveSize: NodeSizeResolver,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const occupied: NodeRect[] = [];
  const ordered = [...nodes].sort(
    (a, b) => getLayoutOrder(a) - getLayoutOrder(b) || a.id.localeCompare(b.id),
  );

  let column = 0;
  let rowY = ORGANIZE_MARGIN_Y;
  let rowHeight = 0;

  for (const node of ordered) {
    const size = resolveSize(node);
    if (column >= ORGANIZE_MAX_COLUMNS) {
      column = 0;
      rowY += rowHeight + ORGANIZE_ROW_GAP;
      rowHeight = 0;
    }

    let next = { x: ORGANIZE_MARGIN_X + column * (size.width + ORGANIZE_COLUMN_GAP), y: rowY };
    let rect = getNodeRect(node, next, resolveSize);
    let safety = 0;
    while (occupied.some((item) => intersects(item, rect)) && safety < 60) {
      next = { x: next.x + 48, y: next.y + 40 };
      rect = getNodeRect(node, next, resolveSize);
      safety += 1;
    }

    occupied.push(rect);
    positions.set(node.id, next);
    rowHeight = Math.max(rowHeight, rect.height);
    column += 1;
  }

  return positions;
}

/**
 * Pack an arbitrary set of nodes (e.g. a selection) into a tidy grid anchored
 * at the selection's current top-left, leaving unrelated nodes untouched.
 */
function organizeSelection(
  nodes: CanvasNode[],
  resolveSize: NodeSizeResolver,
  absolutePositions: Map<string, { x: number; y: number }>,
  obstacles: CanvasNode[],
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;
  const occupied = obstacles.map((node) => {
    const position = absolutePositions.get(node.id) ?? {
      x: Number(node.position?.x ?? 0),
      y: Number(node.position?.y ?? 0),
    };
    return getNodeRect(node, position, resolveSize);
  });

  const anchorFor = (node: CanvasNode) => absolutePositions.get(node.id) ?? {
    x: Number(node.position?.x ?? 0),
    y: Number(node.position?.y ?? 0),
  };
  const anchorX = Math.min(...nodes.map((node) => anchorFor(node).x));
  const anchorY = Math.min(...nodes.map((node) => anchorFor(node).y));
  const columns = getAdaptiveColumnCount(nodes.length, ORGANIZE_MAX_COLUMNS);
  const ordered = [...nodes].sort(
    (a, b) => anchorFor(a).y - anchorFor(b).y
      || anchorFor(a).x - anchorFor(b).x
      || a.id.localeCompare(b.id),
  );

  let column = 0;
  let rowY = anchorY;
  let rowHeight = 0;

  for (const node of ordered) {
    const size = resolveSize(node);
    if (column >= columns) {
      column = 0;
      rowY += rowHeight + ORGANIZE_ROW_GAP;
      rowHeight = 0;
    }
    let next = {
      x: anchorX + column * (size.width + ORGANIZE_COLUMN_GAP),
      y: rowY,
    };
    let rect = getNodeRect(node, next, resolveSize);
    let safety = 0;
    while (occupied.some((item) => intersects(item, rect)) && safety < 60) {
      next = { x: next.x + 48, y: next.y + 40 };
      rect = getNodeRect(node, next, resolveSize);
      safety += 1;
    }
    positions.set(node.id, next);
    occupied.push(rect);
    rowHeight = Math.max(rowHeight, rect.height);
    column += 1;
  }

  return positions;
}

function countMovedNodes(
  nodes: CanvasNode[],
  positions: Map<string, { x: number; y: number }>,
): number {
  let moved = 0;
  for (const node of nodes) {
    const next = positions.get(node.id);
    if (!next) continue;
    const currentX = Number(node.position?.x ?? 0);
    const currentY = Number(node.position?.y ?? 0);
    if (Math.abs(next.x - currentX) > 1 || Math.abs(next.y - currentY) > 1) moved += 1;
  }
  return moved;
}

/**
 * Nodes with a `parentId` store coordinates relative to their parent, so the
 * organizer must leave them alone. Frames are laid out as single blocks sized
 * to contain their children.
 */
function getOrganizableNodes(nodes: CanvasNode[]): CanvasNode[] {
  return nodes.filter((node) => !node.parentId);
}

/**
 * A frame's own data size does not always reflect its children. Derive the
 * footprint from the descendant bounds so the organizer reserves enough room.
 */
function getOrganizeSize(node: CanvasNode, nodes: CanvasNode[]): { width: number; height: number } {
  const size = getNodeSize(node);
  if (!isCanvasFrameNode(node)) return size;

  const descendants = collectDescendants(node.id, nodes);
  if (descendants.length === 0) return size;

  const nodeById = new Map(nodes.map((item) => [item.id, item] as const));
  let right = Number(node.position?.x ?? 0) + size.width;
  let bottom = Number(node.position?.y ?? 0) + size.height;
  for (const child of descendants) {
    const position = getAbsolutePosition(child, nodeById);
    const childSize = getNodeSize(child);
    right = Math.max(right, position.x + childSize.width);
    bottom = Math.max(bottom, position.y + childSize.height);
  }
  return { width: Math.max(size.width, right - Number(node.position?.x ?? 0)), height: Math.max(size.height, bottom - Number(node.position?.y ?? 0)) };
}

function collectDescendants(frameId: string, nodes: CanvasNode[]): CanvasNode[] {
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

function getAbsolutePosition(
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

export function hasCollapsedCanvasLayout(nodes: CanvasNode[]): boolean {
  const layoutNodes = nodes.filter((node) => {
    const type = String(node.data?.type ?? node.type ?? '');
    return type === 'imageNode' || type === 'shotContainer';
  });
  const rootNodes = layoutNodes.filter((node) => !node.parentId);
  if (rootNodes.length < 6) return false;

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const positions = rootNodes.map((node) => getAbsolutePosition(node, nodeById));
  const xBuckets = new Set(positions.map(({ x }) => Math.round(x / 64)));
  const left = Math.min(...positions.map(({ x }) => x));
  const right = Math.max(...positions.map(({ x }) => x));
  const top = Math.min(...positions.map(({ y }) => y));
  const bottom = Math.max(...positions.map(({ y }) => y));
  const graphWidth = Math.max(right - left, 1);
  const graphHeight = Math.max(bottom - top, 1);

  return xBuckets.size <= 2
    && graphHeight >= 3200
    && graphHeight > graphWidth * 4;
}

/**
 * One-click canvas organizer.
 *
 * Strategy resolution:
 * - 2+ selected nodes → tidy just those nodes in place (`selection`).
 * - otherwise, sequence/reference edges present → relation-aware layout (`relation`).
 * - otherwise → chapter/order grid layout (`grid`).
 *
 * Returns the full node list with positions applied, plus metadata the UI uses
 * for toasts and animation decisions.
 */
export function organizeCanvasNodes(
  nodes: CanvasNode[],
  edges: Edge[],
): OrganizeCanvasResult {
  if (nodes.length === 0) {
    return { nodes, movedCount: 0, strategy: 'grid', skippedChildCount: 0 };
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const resolveSize: NodeSizeResolver = (node) => getOrganizeSize(node, nodes);
  const absolutePositions = new Map(
    nodes.map((node) => [node.id, getAbsolutePosition(node, nodeById)] as const),
  );

  // Child nodes are positioned relative to their parent, so they are owned by
  // the frame's own layout pass rather than the canvas-level organizer.
  const organizable = getOrganizableNodes(nodes);
  const skippedChildCount = nodes.length - organizable.length;

  if (organizable.length === 0) {
    return { nodes, movedCount: 0, strategy: 'grid', skippedChildCount };
  }

  const selected = organizable.filter((node) => node.selected);
  const relevantEdges = edges.filter(
    (edge) => nodeById.has(edge.source) && nodeById.has(edge.target),
  );
  let strategy: OrganizeLayoutStrategy;
  let positions: Map<string, { x: number; y: number }>;

  if (selected.length >= 2) {
    strategy = 'selection';
    const selectedIds = new Set(selected.map((node) => node.id));
    positions = organizeSelection(
      selected,
      resolveSize,
      absolutePositions,
      organizable.filter((node) => !selectedIds.has(node.id)),
    );
  } else if (
    hasPrimaryLayoutRelation(relevantEdges)
  ) {
    strategy = 'relation';
    positions = organizeByRelations(organizable, relevantEdges, resolveSize);
  } else {
    strategy = 'grid';
    positions = organizeByGrid(organizable, resolveSize);
  }

  // Absolute-positioned output; map back to local coordinates for children of
  // frames is unnecessary because frames are never repositioned here.
  const movedCount = countMovedNodes(nodes, positions);
  const nextNodes = nodes.map((node) => {
    const next = positions.get(node.id);
    if (!next) return node;
    if (
      Math.abs(next.x - Number(node.position?.x ?? 0)) <= 1
      && Math.abs(next.y - Number(node.position?.y ?? 0)) <= 1
    ) {
      return node;
    }
    return { ...node, position: next };
  });

  return { nodes: nextNodes, movedCount, strategy, skippedChildCount };
}
