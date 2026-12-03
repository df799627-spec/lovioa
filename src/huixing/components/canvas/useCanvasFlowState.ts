import { useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';

const EMPTY_CANVAS_NODES: CanvasNode[] = [];

export function sameFlowNodeSnapshot(left: CanvasNode, right: CanvasNode): boolean {
  return left === right
    || (
      left.id === right.id
      && left.selected === right.selected
      && left.dragging === right.dragging
      && left.hidden === right.hidden
      && left.zIndex === right.zIndex
      && left.position?.x === right.position?.x
      && left.position?.y === right.position?.y
      && left.width === right.width
      && left.height === right.height
      && left.measured?.width === right.measured?.width
      && left.measured?.height === right.measured?.height
    );
}

export function sameFlowNodeList(left: CanvasNode[], right: CanvasNode[]): boolean {
  return left.length === right.length
    && left.every((node, index) => sameFlowNodeSnapshot(node, right[index]));
}

export function useCanvasFlowState(nodes: CanvasNode[] | null | undefined) {
  const safeNodes = Array.isArray(nodes) ? nodes : EMPTY_CANVAS_NODES;
  const [flowNodes, setFlowNodes] = useState<CanvasNode[]>(safeNodes);
  const flowNodesRef = useRef<CanvasNode[]>(safeNodes);
  const isNodeDraggingRef = useRef(false);

  useEffect(() => {
    if (isNodeDraggingRef.current) return;
    if (flowNodesRef.current === safeNodes) return;
    flowNodesRef.current = safeNodes;
    setFlowNodes(safeNodes);
  }, [safeNodes]);

  return {
    flowNodes,
    setFlowNodes,
    flowNodesRef,
    isNodeDraggingRef,
  };
}
