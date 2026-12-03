const GENERATED_TITLE_PATTERNS = [
  /^(?:新小说|新漫剧|新作品|新项目|未命名项目|未命名作品|小说创作|漫剧制作|AI漫剧创作|AI 漫剧创作)$/i,
  /^(?:聊天\s*)?会话\s*[:：#-]?\s*\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s].*)?$/i,
  /^(?:聊天\s*)?会话\s*[:：#-]?\s*\d{4}年\d{1,2}月\d{1,2}日.*$/i,
  /^(?:新小说|新漫剧|新作品|新项目)\s+\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[\sT].*)?$/i,
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i,
];

export function isGeneratedPlaceholderTitle(value: unknown): boolean {
  const title = typeof value === 'string' ? value.trim() : '';
  return title.length > 0 && GENERATED_TITLE_PATTERNS.some((pattern) => pattern.test(title));
}

export function displayProjectTitle(value: unknown, fallback = '未命名作品'): string {
  const title = typeof value === 'string' ? value.trim() : '';
  return !title || isGeneratedPlaceholderTitle(title) ? fallback : title;
}

export function displaySessionTitle(value: unknown, fallback = '新会话'): string {
  const title = typeof value === 'string' ? value.trim() : '';
  return !title || isGeneratedPlaceholderTitle(title) ? fallback : title;
}
