export interface LinkCardData {
  title: string;
  description?: string;
  source?: string;
  meta?: string;
  href: string;
  panel?: string;
  external?: boolean;
  skillId?: string;
  filePaths?: string[];
}

const PREVIEW_PANEL_ALIASES: Record<string, string> = {
  gallery: 'generate-image',
  image: 'generate-image',
  images: 'generate-image',
  video: 'compose',
  audio: 'voiceover',
  script_output: 'script-output',
  'script-output': 'script-output',
};

export const PREVIEW_PANEL_KEYS = new Set([
  'script',
  'script-output',
  'storyboard',
  'generate-image',
  'voiceover',
  'novel',
  'skill',
  'files',
  'compose',
  'export',
]);

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function chapterLabel(data: Record<string, unknown>): string {
  const explicit = [
    data.volumeChapters,
    data.volume_chapters,
    data.chapterRange,
    data.chapter_range,
    data.chaptersLabel,
    data.chapters_label,
  ].map(text).find(Boolean);
  if (explicit) return explicit;

  if (Array.isArray(data.chapters) && data.chapters.length > 0) {
    return `共 ${data.chapters.length} 章`;
  }

  return '';
}

function wordCountLabel(data: Record<string, unknown>): string {
  const value = data.wordCount ?? data.word_count ?? data.words;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value.toLocaleString('zh-CN')} 字`;
  }

  const normalized = text(value);
  if (!normalized) return '';
  return /字$|万字$/.test(normalized) ? normalized : `${normalized} 字`;
}

function normalizePanel(value: unknown): string | null {
  const raw = text(value).replace(/^preview:\/\//, '').replace(/^preview:/, '');
  if (!raw) return null;
  const panel = PREVIEW_PANEL_ALIASES[raw] || raw;
  return PREVIEW_PANEL_KEYS.has(panel) ? panel : null;
}

export function previewPanelFromHref(href: string): string | null {
  const value = text(href);
  if (!value.toLowerCase().startsWith('preview://')) return null;
  const panel = value.slice('preview://'.length).split(/[/?#]/, 1)[0];
  try {
    return normalizePanel(decodeURIComponent(panel));
  } catch {
    return normalizePanel(panel);
  }
}

function safeHref(value: string): string {
  if (
    value.startsWith('preview://')
    || value.startsWith('/')
    || value.startsWith('#')
    || /^https?:\/\//i.test(value)
    || /^mailto:/i.test(value)
  ) {
    return value;
  }
  return '';
}

export function normalizeLinkCard(
  cardType: string,
  cardData: unknown,
): LinkCardData | null {
  if (cardType !== 'link') return null;
  if (!cardData || typeof cardData !== 'object' || Array.isArray(cardData)) {
    return null;
  }

  const data = cardData as Record<string, unknown>;
  const rawHref = text(data.href || data.url || data.target);
  const panel = previewPanelFromHref(rawHref)
    || normalizePanel(data.panel)
    || normalizePanel(data.previewPanel);
  const href = safeHref(rawHref) || (panel ? `preview://${panel}` : '');
  const title = text(data.title)
    || text(data.label)
    || text(data.name)
    || (panel ? `打开${panel}` : '查看结果');
  const description = text(data.description) || text(data.subtitle);
  const source = text(data.source) || chapterLabel(data);
  const meta = text(data.meta) || wordCountLabel(data);
  const skillId = text(data.skillId) || text(data.skill_id);
  const rawFilePaths = data.filePaths ?? data.file_paths;
  const filePaths = Array.isArray(rawFilePaths)
    ? rawFilePaths.map((path) => text(path)).filter(Boolean)
    : [];

  return {
    title,
    ...(description ? { description } : {}),
    ...(source ? { source } : {}),
    ...(meta ? { meta } : {}),
    href,
    ...(panel ? { panel } : {}),
    external: Boolean(href && !panel && /^(https?:|mailto:)/i.test(href)),
    ...(skillId ? { skillId } : {}),
    ...(filePaths.length > 0 ? { filePaths } : {}),
  };
}
