import type { CanvasNode } from '../types';

const CHAPTER_LAYOUT_NODE_TYPES = new Set([
  'frameNode',
  'textNode',
  'chapterNode',
  'shotContainer',
  'shotNode',
  'storyboardTableNode',
]);

function nodeData(node: CanvasNode): Record<string, unknown> {
  return (node.data ?? {}) as Record<string, unknown>;
}

export function getCanvasNodeType(node: CanvasNode): string {
  const dataType = nodeData(node).type;
  return typeof dataType === 'string' && dataType
    ? dataType
    : String(node.type ?? '');
}

function hasDerivedProvenance(data: Record<string, unknown>): boolean {
  return [
    'sourceNodeId',
    'sourceNodeIds',
    'inputNodeIds',
    'inputClips',
    'lastActionId',
    'conversionType',
  ].some((key) => {
    const value = data[key];
    return Array.isArray(value) ? value.length > 0 : value != null && String(value).trim() !== '';
  });
}

/**
 * Chapter layout nodes are regenerated from business data. Everything with
 * an explicit non-layout source, or with derived-node provenance, is a
 * user-created graph node and must survive chapter reconciliation.
 */
export function isChapterLayoutNode(node: CanvasNode): boolean {
  const type = getCanvasNodeType(node);
  if (!CHAPTER_LAYOUT_NODE_TYPES.has(type)) return true;

  const data = nodeData(node);
  const source = typeof data.source === 'string' ? data.source.trim() : '';
  if (source === 'chapter_layout') return true;
  if (source) return false;
  if (hasDerivedProvenance(data)) return false;

  const nodeId = String(node.id ?? '');
  const chapterId = String(data.chapterId ?? data.chapter_id ?? '').trim();
  const shotId = String(data.shotId ?? data.shot_id ?? node.id ?? '').trim();

  // Compatibility for graphs written before source markers were added.
  if (type === 'frameNode') {
    return String(data.frameKey ?? '').startsWith('chapter:')
      || (nodeId.startsWith('frame_chapter_') && Boolean(chapterId));
  }
  if (type === 'textNode' || type === 'chapterNode') {
    return Boolean(chapterId) && (
      nodeId === `text_${chapterId}`
      || nodeId === `chapter_${chapterId}`
    );
  }
  if (type === 'storyboardTableNode') {
    return Boolean(chapterId) && nodeId === `storyboard_${chapterId}`;
  }
  if (type === 'shotContainer' || type === 'shotNode') {
    return Boolean(shotId) && nodeId === shotId;
  }
  return false;
}

export function isStructuralCanvasNode(node: CanvasNode): boolean {
  return CHAPTER_LAYOUT_NODE_TYPES.has(getCanvasNodeType(node))
    && isChapterLayoutNode(node);
}
