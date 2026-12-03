import { useCallback, useRef } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import type { AlignmentGuide, CanvasNode } from '../../types';

const SNAP_THRESHOLD = 10;
const THROTTLE_MS = 50;
const BUCKET_SIZE = 100;

interface UseAlignmentReturn {
  onNodeDrag: (event: any, node: CanvasNode) => void;
  onNodeDragStop: () => void;
  alignmentGuides: AlignmentGuide[];
}

/**
 * Module-level ref that the canvas component populates with the current
 * array of all nodes. This lets the drag handler compare the dragged node
 * against every other node on the canvas without threading nodes through
 * the hook signature.
 */
export const canvasNodesRef: { current: CanvasNode[] } = { current: [] };

/**
 * Compute a bucket key for a node's center position.
 */
function bucketKey(x: number, y: number): string {
  return Math.round(x / BUCKET_SIZE) + ':' + Math.round(y / BUCKET_SIZE);
}

/**
 * Return the set of bucket keys that are within one bucket of the given key.
 * Keys are returned in the form "col:row".
 */
function adjacentBucketKeys(key: string): string[] {
  const [cx, cy] = key.split(':').map(Number);
  const keys: string[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      keys.push(cx + dx + ':' + (cy + dy));
    }
  }
  return keys;
}

export function useAlignment(): UseAlignmentReturn {
  const setAlignmentGuides = useProjectStore((s) => s.setAlignmentGuides);
  const clearAlignmentGuides = useProjectStore((s) => s.clearAlignmentGuides);
  const alignmentGuides = useProjectStore((s) => s.alignmentGuides);

  const draggedNodeRef = useRef<CanvasNode | null>(null);
  const lastComputeRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  const onNodeDrag = useCallback(
    (_event: any, node: CanvasNode) => {
      draggedNodeRef.current = node;

      // Throttle: skip if less than THROTTLE_MS since last run
      const now = Date.now();
      if (now - lastComputeRef.current < THROTTLE_MS) {
        return;
      }

      // Cancel any pending rAF and schedule a new one
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        lastComputeRef.current = Date.now();

        const allNodes = canvasNodesRef.current;
        const nodeIdx = allNodes.findIndex(n => n.id === node.id);
        if (nodeIdx < 0) return;

        // Clone the node to avoid mutating Zustand store directly
        const clonedNode = {
          ...node,
          position: { ...node.position },
        } as CanvasNode;

        const otherNodes = allNodes.filter((n) => n.id !== node.id);
        if (otherNodes.length === 0) return;

        // Build spatial index: bucket key -> node ids
        const bucketMap = new Map<string, string[]>();
        for (const other of otherNodes) {
          const otherW = (other.data as any)?.width ?? 0;
          const otherH = (other.data as any)?.height ?? 0;
          const bk = bucketKey(
            other.position.x + (otherW as number) / 2,
            other.position.y + (otherH as number) / 2,
          );
          const ids = bucketMap.get(bk);
          if (ids) {
            ids.push(other.id);
          } else {
            bucketMap.set(bk, [other.id]);
          }
        }

        // Determine which bucket the dragged node is in
        const nodeW = (clonedNode.data as any)?.width ?? 0;
        const nodeH = (clonedNode.data as any)?.height ?? 0;
        const draggedBk = bucketKey(
          clonedNode.position.x + (nodeW as number) / 2,
          clonedNode.position.y + (nodeH as number) / 2,
        );

        // Collect candidate node IDs from the dragged node's bucket
        // and its 8 adjacent buckets
        const candidateIds = new Set<string>();
        for (const bk of adjacentBucketKeys(draggedBk)) {
          const ids = bucketMap.get(bk);
          if (ids) {
            for (const id of ids) {
              candidateIds.add(id);
            }
          }
        }

        // Build a quick lookup
        const nodeById = new Map<string, CanvasNode>();
        for (const n of allNodes) {
          nodeById.set(n.id, n);
        }

        const guides: AlignmentGuide[] = [];

        const nodeW2 = (clonedNode.data as any)?.width ?? 0;
        const nodeH2 = (clonedNode.data as any)?.height ?? 0;
        const nodeCenterX = clonedNode.position.x + (nodeW2 as number) / 2;
        const nodeCenterY = clonedNode.position.y + (nodeH2 as number) / 2;
        const nodeLeft = clonedNode.position.x;
        const nodeRight = clonedNode.position.x + (nodeW2 as number);
        const nodeTop = clonedNode.position.y;
        const nodeBottom = clonedNode.position.y + (nodeH2 as number);

        for (const candidateId of candidateIds) {
          const other = nodeById.get(candidateId);
          if (!other) continue;

          const otherW = (other.data as any)?.width ?? 0;
          const otherH = (other.data as any)?.height ?? 0;
          const otherCenterX = other.position.x + (otherW as number) / 2;
          const otherCenterY = other.position.y + (otherH as number) / 2;
          const otherLeft = other.position.x;
          const otherRight = other.position.x + (otherW as number);
          const otherTop = other.position.y;
          const otherBottom = other.position.y + (otherH as number);

          // --- Vertical guides (snap X) ---

          // Center X alignment
          if (Math.abs(nodeCenterX - otherCenterX) < SNAP_THRESHOLD) {
            clonedNode.position.x = otherCenterX - (nodeW2 as number) / 2;
            guides.push({
              type: 'vertical',
              position: otherCenterX,
              start: Math.min(nodeTop, otherTop),
              end: Math.max(nodeBottom, otherBottom),
            });
          }

          // Left edge alignment
          if (Math.abs(nodeLeft - otherLeft) < SNAP_THRESHOLD) {
            clonedNode.position.x = otherLeft;
            guides.push({
              type: 'vertical',
              position: otherLeft,
              start: Math.min(nodeTop, otherTop),
              end: Math.max(nodeBottom, otherBottom),
            });
          }

          // Right edge alignment
          if (Math.abs(nodeRight - otherRight) < SNAP_THRESHOLD) {
            clonedNode.position.x = otherRight - (nodeW2 as number);
            guides.push({
              type: 'vertical',
              position: otherRight,
              start: Math.min(nodeTop, otherTop),
              end: Math.max(nodeBottom, otherBottom),
            });
          }

          // --- Horizontal guides (snap Y) ---

          // Center Y alignment
          if (Math.abs(nodeCenterY - otherCenterY) < SNAP_THRESHOLD) {
            clonedNode.position.y = otherCenterY - (nodeH2 as number) / 2;
            guides.push({
              type: 'horizontal',
              position: otherCenterY,
              start: Math.min(nodeLeft, otherLeft),
              end: Math.max(nodeRight, otherRight),
            });
          }

          // Top edge alignment
          if (Math.abs(nodeTop - otherTop) < SNAP_THRESHOLD) {
            clonedNode.position.y = otherTop;
            guides.push({
              type: 'horizontal',
              position: otherTop,
              start: Math.min(nodeLeft, otherLeft),
              end: Math.max(nodeRight, otherRight),
            });
          }

          // Bottom edge alignment
          if (Math.abs(nodeBottom - otherBottom) < SNAP_THRESHOLD) {
            clonedNode.position.y = otherBottom - (nodeH2 as number);
            guides.push({
              type: 'horizontal',
              position: otherBottom,
              start: Math.min(nodeLeft, otherLeft),
              end: Math.max(nodeRight, otherRight),
            });
          }
        }

        setAlignmentGuides(guides);
      });
    },
    [setAlignmentGuides],
  );

  const onNodeDragStop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    draggedNodeRef.current = null;
    clearAlignmentGuides();
  }, [clearAlignmentGuides]);

  return { onNodeDrag, onNodeDragStop, alignmentGuides };
}
