/**
 * Canvas Action Handlers — shared module for node status updates and chapter refresh.
 *
 * CanvasView registers its node setter function here at mount time.
 * When the chat SSE stream receives a `canvas_action` event, the registered
 * handler is called to update node status (progress display) or refresh chapters.
 *
 * This avoids prop-drilling or context dependencies between the chat store
 * and the React Flow canvas component.
 */

import type { Node, Edge } from '@xyflow/react';

export type UpsertNodeFn = (node: Node) => void;
export type RemoveNodesFn = (nodeIds: string[]) => void;
export type BatchMoveNodesFn = (moves: { nodeId: string; x: number; y: number }[]) => void;
export type UpsertEdgeFn = (edge: Edge) => void;
export type RemoveEdgeFn = (edgeId: string) => void;
export type SetNodeStatusFn = (nodeId: string, status: string, message?: string) => void;

/**
 * CanvasActionHandlers — all handlers are registered by CanvasActionProvider.
 * See CanvasActionContext.tsx for the full registration.
 */
export interface CanvasActionHandlers {
  upsertNode: UpsertNodeFn;
  removeNodes: RemoveNodesFn;
  moveNodes: BatchMoveNodesFn;
  upsertEdge: UpsertEdgeFn;
  removeEdge: RemoveEdgeFn;
  setNodeStatus: SetNodeStatusFn;
}

let _handlers: CanvasActionHandlers | null = null;

export function registerCanvasActionHandlers(h: CanvasActionHandlers): void {
  _handlers = h;
}

export function unregisterCanvasActionHandlers(): void {
  _handlers = null;
}

/**
 * Dispatch a canvas_action to the registered handlers.
 * Called by the chat store when it receives a `canvas_action` SSE event.
 */
export function dispatchCanvasAction(
  action: string,
  payload: Record<string, unknown>,
): void {
  if (!_handlers) {
    console.warn('[canvasActions] No handlers registered — ignoring', action);
    return;
  }

  switch (action) {
    case 'set_node_status': {
      const { node_id, status, message } = payload;
      if (node_id && status) {
        _handlers.setNodeStatus(String(node_id), String(status), message ? String(message) : undefined);
      }
      break;
    }

    case 'refresh_chapters': {
      const { projectId } = payload;
      if (projectId) {
        // Trigger chapters reload from API so LeftPanel picks up new data
        import('../../store/useProjectStore').then(({ useProjectStore }) => {
          useProjectStore.getState().loadChapters();
        }).catch((err) => {
          console.warn('[canvasActions] Failed to load chapters:', err);
        });
      }
      break;
    }

    case 'create_node':
    case 'update_node': {
      const node = payload.node as any || payload.data as any;
      const nodeId = String(payload.node_id || payload.id || '');
      if (node && _handlers.upsertNode) {
        const nodeData = {
          ...(node.data || node),
          id: nodeId,
          label: payload.label || node.label || '',
          ...(payload.width !== undefined ? { width: Number(payload.width) } : {}),
          ...(payload.height !== undefined ? { height: Number(payload.height) } : {}),
          ...(payload.label !== undefined && (
            action === 'update_node' || String(payload.type || '') === 'textNode'
          )
            ? { text: String(payload.label) }
            : {}),
        };
        _handlers.upsertNode({
          id: nodeId,
          type: String(payload.type || 'customNode'),
          position: { x: Number(payload.x ?? 0), y: Number(payload.y ?? 0) },
          data: nodeData,
        } as any);
      }
      break;
    }

    case 'delete_nodes': {
      const nodeIds = (Array.isArray(payload.node_ids) ? payload.node_ids : [payload.node_id]).filter(Boolean).map(String);
      if (nodeIds.length > 0 && _handlers.removeNodes) {
        _handlers.removeNodes(nodeIds);
      }
      break;
    }

    case 'move_nodes': {
      const moves = (Array.isArray(payload.moves) ? payload.moves : [payload])
        .filter((m: any) => m.node_id)
        .map((m: any) => ({ nodeId: String(m.node_id), x: Number(m.x), y: Number(m.y) }));
      if (moves.length > 0 && _handlers.moveNodes) {
        _handlers.moveNodes(moves);
      }
      break;
    }

    default:
      console.debug('[canvasActions] Unknown action type:', action);
      break;
  }
}
