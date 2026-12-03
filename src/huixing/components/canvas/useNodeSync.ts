import { useCallback, useEffect } from 'react';
import type { Edge } from '@xyflow/react';
import type { CanvasNode } from '../../types';
import { reconcileCanvasRelations } from '../../lib/canvasRelationSync';
import { useProjectStore } from '../../store/useProjectStore';

/**
 * Compatibility adapter for callers that still need to reconcile an external
 * graph snapshot. CanvasView no longer mounts this hook in its render path;
 * business mutations should call the store command directly.
 */
export interface UseNodeSyncOptions {
  nodes: CanvasNode[];
  edges: Edge[];
  pushState: () => void;
  enabled?: boolean;
}

export function useNodeSync({
  nodes,
  edges,
  pushState,
  enabled = true,
}: UseNodeSyncOptions) {
  const sync = useCallback(() => {
    if (!enabled) return;

    const result = reconcileCanvasRelations(nodes, edges);
    if (!result.changed) return;

    pushState();
    const store = useProjectStore.getState();
    store.setCanvasState(
      result.nodes,
      store.canvasEdges,
      store.canvasViewport,
      store.canvasProjectId,
    );
    for (const [tableNodeId, rows] of result.storyboardTableUpdates) {
      store.syncStoryboardTableToChapters(tableNodeId, rows, { syncCanvas: false });
    }
  }, [edges, enabled, nodes, pushState]);

  useEffect(() => {
    sync();
  }, [sync]);
}
