import type {
  ChatTimelineItem,
} from '../types';

/**
 * Normalize the chat timeline into strict chronological order.
 *
 * We intentionally do not re-anchor tool results to their matching tool call.
 * The UI renders only visible items, so the safest behavior is to preserve the
 * exact order the backend observed.
 */
export function normalizeChatTimeline(items: ChatTimelineItem[]): ChatTimelineItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const left = a.item;
      const right = b.item;

      const aSeq = typeof left.seq === 'number' ? left.seq : null;
      const bSeq = typeof right.seq === 'number' ? right.seq : null;
      if (aSeq !== null && bSeq !== null && aSeq !== bSeq) {
        return aSeq - bSeq;
      }
      if (left.createdAt !== right.createdAt) {
        return left.createdAt - right.createdAt;
      }
      return a.index - b.index;
    })
    .map(({ item }) => item);
}
