import type { Edge } from '@xyflow/react';
import type { CanvasNode, CanvasNodeData, StoryboardTableRow } from '../types';

export type CanvasRelationSyncResult = {
  nodes: CanvasNode[];
  storyboardTableUpdates: Map<string, StoryboardTableRow[]>;
  changed: boolean;
};

function nodeType(node: CanvasNode | undefined): string {
  return String(node?.data?.type ?? node?.type ?? '');
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' ? value as Record<string, any> : {};
}

function isUsableMediaUrl(value: unknown): value is string {
  const url = String(value ?? '').trim();
  return Boolean(url) && !url.includes('placeholder') && !url.includes('loading');
}

/**
 * Reconcile one pass of graph relations.
 *
 * This function is intentionally pure and idempotent. It never writes to
 * Zustand or rebuilds the chapter-derived graph, so callers can decide when
 * the resulting business command should be committed.
 */
export function reconcileCanvasRelations(
  nodes: CanvasNode[],
  edges: Edge[],
): CanvasRelationSyncResult {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const storyboardTableUpdates = new Map<string, StoryboardTableRow[]>();
  let changed = false;

  const updateNodeData = (nodeId: string, updates: Record<string, unknown>) => {
    const node = nodeById.get(nodeId);
    if (!node) return false;

    const currentData = asRecord(node.data);
    const hasChanges = Object.entries(updates).some(([key, value]) => (
      !Object.is(currentData[key], value)
    ));
    if (!hasChanges) return false;

    const nextNode = {
      ...node,
      data: { ...currentData, ...updates } as CanvasNodeData,
    };
    nodeById.set(nodeId, nextNode);
    changed = true;
    return true;
  };

  for (const edge of edges) {
    const relationType = String(asRecord(edge.data).relation?.type ?? '');
    if (relationType !== 'text_to_shot') continue;

    const textNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!textNode || !targetNode || nodeType(textNode) !== 'textNode') continue;

    const targetType = nodeType(targetNode);
    if (targetType !== 'shotContainer' && targetType !== 'storyboardTableNode') continue;

    const text = String(asRecord(textNode.data).text ?? '');
    const targetData = asRecord(targetNode.data);
    const currentText = targetType === 'storyboardTableNode'
      ? String(targetData.prompt ?? '')
      : String(targetData.description ?? '');

    if (text === currentText) continue;
    updateNodeData(
      targetNode.id,
      targetType === 'storyboardTableNode'
        ? { prompt: text, sourceText: text }
        : { description: text },
    );
  }

  for (const edge of edges) {
    const relationType = String(asRecord(edge.data).relation?.type ?? '');
    if (relationType !== 'derived_from') continue;

    const tableNode = nodeById.get(edge.source);
    const imageNode = nodeById.get(edge.target);
    if (!tableNode || !imageNode) continue;
    if (nodeType(tableNode) !== 'storyboardTableNode' || nodeType(imageNode) !== 'imageNode') {
      continue;
    }

    const imageData = asRecord(imageNode.data);
    const imageUrl = String(imageData.src ?? imageData.imageUrl ?? '').trim();
    if (!isUsableMediaUrl(imageUrl)) continue;

    const tableData = asRecord(tableNode.data);
    const rows = Array.isArray(tableData.rows) ? tableData.rows : [];
    const rowId = String(imageData.rowId ?? imageData.shotId ?? '').trim();
    const rowIndex = rows.findIndex((row: any, index: number) => (
      (rowId && String(row?.id ?? '') === rowId)
      || (!rowId && String(row?.shotId ?? '') === String(imageData.shotId ?? ''))
      || (!rowId && String(row?.shotNo ?? '') === String(imageData.shotNo ?? index + 1))
    ));
    if (rowIndex < 0) continue;

    const currentRow = rows[rowIndex] ?? {};
    if (
      String(currentRow.imageUrl ?? '') === imageUrl
      && String(currentRow.status ?? '') === 'completed'
    ) {
      continue;
    }

    const nextRows = rows.map((row: any, index: number) => (
      index === rowIndex
        ? { ...row, imageUrl, status: 'completed' }
        : row
    )) as StoryboardTableRow[];
    updateNodeData(tableNode.id, { rows: nextRows });
    storyboardTableUpdates.set(tableNode.id, nextRows);
  }

  for (const edge of edges) {
    const relationType = String(asRecord(edge.data).relation?.type ?? '');
    if (!['generated_image', 'reference', 'input_output'].includes(relationType)) continue;

    const shotNode = nodeById.get(edge.source);
    const imageNode = nodeById.get(edge.target);
    if (!shotNode || !imageNode) continue;
    if (nodeType(shotNode) !== 'shotContainer' || nodeType(imageNode) !== 'imageNode') {
      continue;
    }

    const imageUrl = String(asRecord(imageNode.data).src ?? '').trim();
    if (!isUsableMediaUrl(imageUrl)) continue;
    if (String(asRecord(shotNode.data).imageUrl ?? '') === imageUrl) continue;
    updateNodeData(shotNode.id, { imageUrl });
  }

  return {
    nodes: changed ? nodes.map((node) => nodeById.get(node.id) ?? node) : nodes,
    storyboardTableUpdates,
    changed,
  };
}
