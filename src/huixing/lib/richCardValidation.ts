function hasText(value: unknown): boolean {
  return typeof value === 'string'
    ? value.trim().length > 0
    : value != null && String(value).trim().length > 0;
}

export function hasRenderableOutlineChapters(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const chapters = (data as Record<string, unknown>).chapters;
  if (!Array.isArray(chapters) || chapters.length === 0) return false;

  return chapters.some((chapter) => {
    if (!chapter || typeof chapter !== 'object' || Array.isArray(chapter)) return false;
    const record = chapter as Record<string, unknown>;
    return hasText(record.title)
      || hasText(record.content)
      || hasText(record.plot_summary)
      || hasText(record.summary)
      || hasText(record.purpose);
  });
}

export function hasRenderableRichCard(
  cardType: unknown,
  cardData: unknown,
): boolean {
  if (typeof cardType !== 'string' || !cardType.trim()) return false;
  if (!cardData || typeof cardData !== 'object' || Array.isArray(cardData)) return false;
  return true;
}
