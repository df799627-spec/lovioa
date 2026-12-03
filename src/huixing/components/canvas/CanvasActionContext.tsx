import { createContext, useContext, useEffect, type PropsWithChildren } from 'react';
import type { Edge } from '@xyflow/react';
import {
  registerCanvasActionHandlers,
  unregisterCanvasActionHandlers,
} from './canvasActions';
import type { CanvasNode, CanvasNodeData } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';

interface CanvasActionContextValue {
  nodes: CanvasNode[];
  edges: Edge[];
}

const CanvasActionCtx = createContext<CanvasActionContextValue | null>(null);

export const useCanvasActionCtx = () => useContext(CanvasActionCtx);

/**
 * Provider that registers canvas action handlers for node status updates
 * (progress display).
 *
 * Handlers are registered on mount and unregistered on unmount.
 */
export function CanvasActionProvider({
  children,
  nodes,
  edges,
}: PropsWithChildren<{ nodes: CanvasNode[]; edges: Edge[] }>) {
  useEffect(() => {
    registerCanvasActionHandlers({
      setNodeStatus: (nodeId: string, status: string, message?: string) => {
        const s = useProjectStore.getState();
        const updatedNodes = s.canvasNodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  status,
                  statusMessage: message,
                } as CanvasNodeData,
              }
            : n,
        );
        s.setCanvasState(updatedNodes, s.canvasEdges, null, s.canvasProjectId);
      },
      upsertNode: (node) => {
        const s = useProjectStore.getState();
        const exists = s.canvasNodes.find((n) => n.id === node.id);
        const updatedNodes = exists
          ? s.canvasNodes.map((n) => (n.id === node.id ? node : n))
          : [...s.canvasNodes, node];
        s.setCanvasState(updatedNodes as CanvasNode[], s.canvasEdges, null, s.canvasProjectId);
        // 自动持久化
        s.persistCanvasState();
      },
      removeNodes: (nodeIds) => {
        const s = useProjectStore.getState();
        const updatedNodes = s.canvasNodes.filter((n) => !nodeIds.includes(n.id));
        s.setCanvasState(updatedNodes, s.canvasEdges, null, s.canvasProjectId);
        s.persistCanvasState();
      },
      moveNodes: (moves) => {
        const s = useProjectStore.getState();
        const updatedNodes = s.canvasNodes.map((n) => {
          const move = moves.find((m) => m.nodeId === n.id);
          if (!move) return n;
          return {
            ...n,
            position: { x: move.x, y: move.y },
          };
        });
        s.setCanvasState(updatedNodes, s.canvasEdges, null, s.canvasProjectId);
        s.persistCanvasState();
      },
      upsertEdge: (edge) => {
        const s = useProjectStore.getState();
        const exists = s.canvasEdges.find((e) => e.id === edge.id);
        const updatedEdges = exists
          ? s.canvasEdges.map((e) => (e.id === edge.id ? edge : e))
          : [...s.canvasEdges, edge];
        s.setCanvasState(s.canvasNodes, updatedEdges, null, s.canvasProjectId);
        s.persistCanvasState();
      },
      removeEdge: (edgeId) => {
        const s = useProjectStore.getState();
        const updatedEdges = s.canvasEdges.filter((e) => e.id !== edgeId);
        s.setCanvasState(s.canvasNodes, updatedEdges, null, s.canvasProjectId);
        s.persistCanvasState();
      },
    });
    return () => unregisterCanvasActionHandlers();
  }, []);

  return (
    <CanvasActionCtx.Provider value={{ nodes, edges }}>
      {children}
    </CanvasActionCtx.Provider>
  );
}
