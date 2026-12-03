export interface AiFlavorWordRange {
  start: number;
  end: number;
  className: 'detailed-outline-ai-word-mark';
}

export interface AiFlavorHitLike {
  start: number;
  end: number;
  severity?: string;
}

export function parseAiFlavorWords(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\n,，、;；]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 120),
    ),
  );
}

export function flavorWordRanges(text: string, words: string[]): AiFlavorWordRange[] {
  if (!text || words.length === 0) return [];
  const pattern = [...words]
    .sort((left, right) => right.length - left.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  if (!pattern) return [];
  const matcher = new RegExp(pattern, 'giu');
  return [...text.matchAll(matcher)].map((match) => ({
    start: match.index || 0,
    end: (match.index || 0) + match[0].length,
    className: 'detailed-outline-ai-word-mark' as const,
  }));
}

export function countAiFlavorMatches(text: string, words: string[]): number {
  return flavorWordRanges(text, words).length;
}

export function aiFlavorHitRanges(
  text: string,
  hits: AiFlavorHitLike[],
  textStart: number,
  sourceStart: number,
): Array<{ start: number; end: number; className: string }> {
  if (!text || hits.length === 0) return [];
  const textEnd = textStart + text.length;
  return hits
    .filter((hit) => hit.end > textStart - sourceStart && hit.start < textEnd - sourceStart)
    .map((hit) => {
      const start = Math.max(textStart, sourceStart + hit.start) - textStart;
      const end = Math.min(textEnd, sourceStart + hit.end) - textStart;
      return {
        start,
        end,
        className: `detailed-outline-ai-hit-mark is-${hit.severity || 'medium'}`,
      };
    })
    .filter((range) => range.end > range.start);
}
