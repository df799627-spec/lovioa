import type { RefObject } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BookMarked,
  BookOpen,
  Box,
  Clapperboard,
  ChevronLeft,
  FileText,
  FilePenLine,
  Image as ImageIcon,
  Layers3,
  ListTree,
  Music,
  Settings2,
  Video,
} from 'lucide-react';
import type { AssetItem, CanvasNode, Project } from '../../types';
import './MentionMenu.css';

export type MentionReferenceKind = 'canvas' | 'asset' | 'document';
export type MentionCategoryKey =
  | 'image'
  | 'video'
  | 'audio'
  | '3d'
  | 'novel'
  | 'script'
  | 'outline'
  | 'settings'
  | 'document'
  | 'chapter'
  | 'clip'
  | 'canvas';

export interface MentionCategory {
  key: MentionCategoryKey;
  label: string;
  description: string;
  icon: LucideIcon;
  count: number;
}

export interface MentionReference {
  id: string;
  kind: MentionReferenceKind;
  category: MentionCategoryKey;
  /** Human-readable identifier inserted into the composer after `@`. */
  alias: string;
  token: string;
  label: string;
  description: string;
  badge: string;
  icon: LucideIcon;
  thumbnailUrl?: string;
  url?: string;
  content?: string;
  metadata?: Record<string, unknown>;
  /** Namespaced/bare IDs from older clients. Never shown in the menu. */
  legacyTokens?: string[];
}

export interface MentionTrigger {
  start: number;
  end: number;
  query: string;
}

const ASSET_BADGES: Record<string, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  '3d': '3D',
  document: '文档',
};

const ASSET_ICONS: Record<string, LucideIcon> = {
  image: ImageIcon,
  video: Video,
  audio: Music,
  '3d': Box,
  document: FileText,
};

const CATEGORY_PRESENTATION: Record<
  MentionCategoryKey,
  { label: string; description: string; badge: string; icon: LucideIcon }
> = {
  image: { label: '图片', description: '选择参考图或生成图片', badge: '图片', icon: ImageIcon },
  video: { label: '视频', description: '选择视频素材或片段', badge: '视频', icon: Video },
  audio: { label: '音频', description: '选择音乐、配音或音频', badge: '音频', icon: Music },
  '3d': { label: '3D', description: '选择三视图或 3D 素材', badge: '3D', icon: Box },
  novel: { label: '小说', description: '引用小说正文或章节内容', badge: '小说', icon: BookOpen },
  script: { label: '剧本', description: '引用剧本和对白内容', badge: '剧本', icon: FilePenLine },
  outline: { label: '大纲', description: '引用故事大纲或细纲', badge: '大纲', icon: ListTree },
  settings: { label: '设定', description: '引用角色、世界观等设定', badge: '设定', icon: Settings2 },
  document: { label: '其他资料', description: '引用项目中的其他文档', badge: '资料', icon: FileText },
  chapter: { label: '章节', description: '引用画布中的章节节点', badge: '章节', icon: BookMarked },
  clip: { label: '分镜', description: '引用镜头或分镜表', badge: '分镜', icon: Clapperboard },
  canvas: { label: '其他画布', description: '引用其他画布节点', badge: '画布', icon: Layers3 },
};

function isWordCharacter(value: string): boolean {
  // Chinese text often attaches @ directly to the previous character, while
  // Latin words should still protect email-like input.
  return /[A-Za-z0-9_]/u.test(value);
}

function compactText(value: unknown, limit = 120): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

function documentContent(document: {
  contentMarkdown?: string;
  content_markdown?: string;
  rawText?: string | null;
}): string {
  return String(
    document.contentMarkdown
      ?? document.content_markdown
      ?? document.rawText
      ?? '',
  ).trim();
}

function isMentionAliasCharacter(value: string): boolean {
  return /[\p{L}\p{N}._-]/u.test(value);
}

function normalizeMentionAlias(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-+|-+$/gu, '');
}

function isOpaqueIdentifier(value: string): boolean {
  const stem = value.replace(/\.[a-z0-9]{1,8}$/iu, '');
  return /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|(?:text|node|asset|document|canvas|chapter|shot|storyboard)[_-][0-9a-f-]{8,})$/iu.test(stem);
}

function allocateMentionAlias(
  base: unknown,
  usedAliases: Set<string>,
  fallback: string,
): string {
  const normalizedBase = normalizeMentionAlias(base);
  const safeBase = normalizedBase && !isOpaqueIdentifier(normalizedBase)
    ? normalizedBase
    : normalizeMentionAlias(fallback);
  let alias = safeBase || 'reference';
  let suffix = 1;
  while (usedAliases.has(alias)) {
    suffix += 1;
    alias = `${safeBase || 'reference'}-${suffix}`;
  }
  usedAliases.add(alias);
  return alias;
}

function fileNameFromPath(value: unknown): string {
  const path = String(value ?? '').trim();
  if (!path) return '';
  return path.split(/[\\/]/u).pop() || '';
}

function firstText(...values: unknown[]): string {
  return values
    .map((value) => String(value ?? '').trim())
    .find(Boolean) || '';
}

function canvasNodeType(node: CanvasNode): string {
  const data = (node.data || {}) as Record<string, unknown>;
  return firstText(data.type, node.type);
}

function canvasCategory(node: CanvasNode): MentionCategoryKey {
  const type = canvasNodeType(node);
  const data = (node.data || {}) as Record<string, unknown>;
  if (type === 'imageNode') return 'image';
  if (type === 'videoNode') return 'video';
  if (type === 'audioNode') return 'audio';
  if (
    ['shotContainer', 'shotNode', 'storyboardTableNode'].includes(type)
    || Boolean(firstText(data.shotId, data.shot_id))
  ) {
    return 'clip';
  }
  if (
    type === 'chapterNode'
    || Boolean(firstText(data.chapterTitle, data.chapter_title))
  ) {
    return 'chapter';
  }
  return 'canvas';
}

function canvasAliasBase(node: CanvasNode, index: number): string {
  const data = (node.data || {}) as Record<string, unknown>;
  const type = canvasNodeType(node);
  const isClip = ['shotContainer', 'shotNode', 'storyboardTableNode'].includes(type)
    || Boolean(firstText(data.shotId, data.shot_id));
  const isChapter = type === 'chapterNode'
    || Boolean(firstText(data.chapterTitle, data.chapter_title));
  const chapterTitle = firstText(data.chapterTitle, data.chapter_title);
  const shotNumberValue = data.shotNo ?? data.shot_no ?? data.shotIndex ?? data.shot_index;
  const shotNumber = Number(shotNumberValue);
  const explicitShotNumber = data.shotNo ?? data.shot_no;
  const normalizedShotNumber = Number.isFinite(shotNumber)
    ? (explicitShotNumber !== undefined && explicitShotNumber !== null ? shotNumber : shotNumber + 1)
    : index + 1;

  if (isClip) {
    const tableTitle = firstText(data.title);
    const tableChapter = type === 'storyboardTableNode'
      ? tableTitle.split(/\s*[·|｜]\s*/u)[0]
      : '';
    const chapter = chapterTitle || tableChapter;
    const suffix = type === 'storyboardTableNode' ? '分镜表' : `镜头${normalizedShotNumber}`;
    return chapter ? `clip-${chapter}-${suffix}` : `clip-${suffix}`;
  }
  if (isChapter) {
    return chapterTitle || firstText(data.title, data.label, data.text);
  }
  return firstText(data.label, data.title, data.alt, data.text, data.description)
    || `clip-${index + 1}`;
}

function canvasLabel(node: CanvasNode, index: number): string {
  const data = (node.data || {}) as Record<string, unknown>;
  const type = canvasNodeType(node);
  if (type === 'storyboardTableNode') {
    return firstText(data.title) || `分镜表 ${index + 1}`;
  }
  return firstText(
    data.label,
    data.title,
    data.alt,
    data.chapterTitle,
    data.chapter_title,
    data.text,
    data.description,
  ) || (type === 'chapterNode' ? `章节 ${index + 1}` : `画布素材 ${index + 1}`);
}

function mentionTokenMatches(message: string, token: string): boolean {
  let offset = message.indexOf(token);
  while (offset >= 0) {
    const next = message.charAt(offset + token.length);
    if (!next || !isMentionAliasCharacter(next)) return true;
    offset = message.indexOf(token, offset + token.length);
  }
  return false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Find an @ reference immediately before the caret.
 *
 * References are plain-text aliases so they remain readable in a textarea.
 * Older namespaced and bare-ID references are still accepted when sending.
 */
export function getMentionTrigger(value: string, caret: number): MentionTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, value.length));
  let start = safeCaret - 1;
  while (start >= 0 && !/\s/u.test(value.charAt(start))) start -= 1;
  start += 1;

  const token = value.slice(start, safeCaret);
  if (!/^@[^\s]*$/u.test(token)) return null;
  if (start > 0) {
    const previous = value.charAt(start - 1);
    if (isWordCharacter(previous)) return null;
  }

  return {
    start,
    end: safeCaret,
    query: token.slice(1).toLowerCase(),
  };
}

function canvasReference(
  node: CanvasNode,
  alias: string,
  index: number,
  category: MentionCategoryKey,
): MentionReference {
  const data = (node.data || {}) as Record<string, unknown>;
  const presentation = CATEGORY_PRESENTATION[category];
  const label = compactText(canvasLabel(node, index), 80);
  const description = compactText(data.description || data.text || data.prompt, 120);
  const thumbnailUrl = compactText(
    data.imageUrl || data.thumbnailUrl || data.src || data.referenceImageUrl,
    500,
  );
  const contextData: Record<string, unknown> = {};
  for (const key of [
    'type',
    'src',
    'imageUrl',
    'imageUrls',
    'thumbnailUrl',
    'referenceImageUrl',
    'referenceUrl',
    'imageId',
    'referenceImageId',
    'referenceImageIds',
    'referenceAssetIds',
    'shotId',
    'shotIds',
    'description',
    'prompt',
    'text',
    'title',
    'label',
    'chapterTitle',
  ]) {
    if (data[key] !== undefined && data[key] !== '') contextData[key] = data[key];
  }

  return {
    id: node.id,
    kind: 'canvas',
    alias,
    category,
    token: `@${alias}`,
    label,
    description,
    badge: presentation.badge,
    icon: presentation.icon,
    thumbnailUrl: thumbnailUrl || undefined,
    metadata: {
      nodeType: node.type,
      data: contextData,
    },
    legacyTokens: [`@canvas:${node.id}`, `@${node.id}`],
  };
}

function assetReference(asset: AssetItem, alias: string, index: number): MentionReference {
  const badge = ASSET_BADGES[asset.type] || '素材';
  const Icon = ASSET_ICONS[asset.type] || FileText;
  const tags = Array.isArray(asset.tags) ? asset.tags.filter(Boolean).slice(0, 4) : [];
  const label = compactText(asset.name, 80) || `${badge} ${index + 1}`;
  return {
    id: asset.id,
    kind: 'asset',
    alias,
    category: asset.type === 'image'
      || asset.type === 'video'
      || asset.type === 'audio'
      || asset.type === '3d'
      ? asset.type
      : 'document',
    token: `@${alias}`,
    label,
    description: tags.length > 0 ? tags.join(' · ') : `${badge}素材`,
    badge,
    icon: Icon,
    thumbnailUrl: asset.thumbnailUrl || asset.url || undefined,
    url: asset.url || undefined,
    metadata: {
      type: asset.type,
      width: asset.width,
      height: asset.height,
      duration: asset.duration,
      tags,
    },
    legacyTokens: [`@asset:${asset.id}`],
  };
}

function buildDocumentReference(
  id: string,
  title: string,
  kind: string,
  content: string,
  alias: string,
  category: MentionCategoryKey,
  metadata?: Record<string, unknown>,
): MentionReference | null {
  const normalizedContent = content.trim();
  if (!normalizedContent) return null;
  const presentation = CATEGORY_PRESENTATION[category];
  return {
    id,
    kind: 'document',
    alias,
    category,
    token: `@${alias}`,
    label: compactText(title, 80) || '未命名文档',
    description: `${presentation.badge || kind || '项目文档'} · ${compactText(normalizedContent, 100)}`,
    badge: presentation.badge,
    icon: presentation.icon,
    content: normalizedContent.slice(0, 16000),
    metadata,
    legacyTokens: [`@document:${id}`],
  };
}

function documentCategory(kind: string, title: string): MentionCategoryKey {
  const normalized = `${kind} ${title}`.toLowerCase();
  if (/(novel|小说|正文)/iu.test(normalized)) return 'novel';
  if (/(script|剧本|对白)/iu.test(normalized)) return 'script';
  if (/(outline|detailed_outline|大纲|细纲)/iu.test(normalized)) return 'outline';
  if (/(settings|setting|设定|角色|世界观)/iu.test(normalized)) return 'settings';
  return 'document';
}

export function buildMentionReferences({
  canvasNodes,
  assets,
  project,
}: {
  canvasNodes: CanvasNode[];
  assets: AssetItem[];
  project: Project | null | undefined;
}): MentionReference[] {
  const references: MentionReference[] = [];
  const seen = new Set<string>();
  const usedAliases = new Set<string>();

  for (const [index, node] of canvasNodes.entries()) {
    if (!node.id || seen.has(`canvas:${node.id}`)) continue;
    seen.add(`canvas:${node.id}`);
    const category = canvasCategory(node);
    references.push(canvasReference(
      node,
      allocateMentionAlias(canvasAliasBase(node, index), usedAliases, `clip-${index + 1}`),
      index,
      category,
    ));
  }

  for (const [index, asset] of assets.entries()) {
    if (!asset.id || seen.has(`asset:${asset.id}`)) continue;
    seen.add(`asset:${asset.id}`);
    const assetName = firstText(asset.name, fileNameFromPath(asset.url));
    references.push(assetReference(
      asset,
      allocateMentionAlias(
        assetName,
        usedAliases,
        `${ASSET_BADGES[asset.type] || 'asset'}-${index + 1}`,
      ),
      index,
    ));
  }

  if (!project) return references;
  const addDocument = (
    id: string,
    title: string,
    kind: string,
    content: string,
    metadata?: Record<string, unknown>,
    categoryOverride?: MentionCategoryKey,
  ) => {
    const key = `document:${id}`;
    if (seen.has(key)) return;
    if (!content.trim()) return;
    const fileName = fileNameFromPath(metadata?.filePath);
    const reference = buildDocumentReference(
      id,
      fileName || title,
      kind,
      content,
      allocateMentionAlias(
        fileName || title || `${kind || 'document'}-${references.length + 1}`,
        usedAliases,
        `document-${references.length + 1}`,
      ),
      categoryOverride || documentCategory(kind, title),
      metadata,
    );
    if (!reference) return;
    seen.add(key);
    references.push(reference);
  };

  if (project.scriptDocument) {
    addDocument(
      project.scriptDocument.id || 'script',
      project.scriptDocument.title || '剧本',
      '剧本',
      documentContent(project.scriptDocument),
      { source: project.scriptDocument.source, version: project.scriptDocument.version },
      'script',
    );
  } else {
    addDocument('script', '剧本', '剧本', project.script || '', undefined, 'script');
  }

  for (const document of project.markdownDocuments || []) {
    addDocument(
      document.id,
      document.title,
      document.kind || '项目文档',
      document.contentMarkdown || '',
      { kind: document.kind, source: document.source, version: document.version },
      documentCategory(document.kind, document.title),
    );
  }

  for (const file of project.markdownFiles || []) {
    addDocument(
      file.id,
      file.title,
      file.kind || '项目文档',
      documentContent(file),
      { kind: file.kind, filePath: file.filePath || file.file_path, source: file.source },
      documentCategory(file.kind, file.title),
    );
  }

  addDocument('novel', '小说正文', '小说', project.novel || '', undefined, 'novel');

  return references;
}

export function filterMentionReferences(
  references: MentionReference[],
  query: string,
  category?: MentionCategoryKey | null,
): MentionReference[] {
  const scopedReferences = category
    ? references.filter((reference) => reference.category === category)
    : references;
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    if (category) return scopedReferences.slice(0, 24);
    const grouped = (['canvas', 'asset', 'document'] as const).map((kind) => (
      scopedReferences.filter((reference) => reference.kind === kind).slice(0, 8)
    ));
    return grouped.flat().slice(0, 24);
  }
  return scopedReferences
    .filter((reference) => [
      reference.label,
      reference.alias,
      reference.description,
      reference.badge,
      reference.token,
    ].some((value) => value.toLowerCase().includes(normalized)))
    .slice(0, 20);
}

export function getMentionCategories(
  references: MentionReference[],
  query = '',
): MentionCategory[] {
  const definitions: Array<Omit<MentionCategory, 'count'>> = (
    Object.entries(CATEGORY_PRESENTATION) as Array<
      [MentionCategoryKey, (typeof CATEGORY_PRESENTATION)[MentionCategoryKey]]
    >
  ).map(([key, presentation]) => ({
    key,
    label: presentation.label,
    description: presentation.description,
    icon: presentation.icon,
  }));
  const normalized = query.trim().toLowerCase();

  return definitions
    .map((definition) => {
      const categoryReferences = references.filter((reference) => reference.category === definition.key);
      const matchesQuery = !normalized
        || definition.label.toLowerCase().includes(normalized)
        || definition.description.toLowerCase().includes(normalized)
        || categoryReferences.some((reference) => [
          reference.label,
          reference.alias,
          reference.description,
        ].some((value) => value.toLowerCase().includes(normalized)));
      return matchesQuery
        ? { ...definition, count: categoryReferences.length }
        : null;
    })
    .filter((category): category is MentionCategory => Boolean(category && category.count > 0));
}

export function resolveMentionText(
  message: string,
  references: MentionReference[],
): string {
  const tokenMap = new Map<string, MentionReference>();
  for (const reference of references) {
    tokenMap.set(reference.token, reference);
    for (const legacyToken of reference.legacyTokens || []) {
      tokenMap.set(legacyToken, reference);
    }
  }

  return [...tokenMap.entries()]
    .sort(([left], [right]) => right.length - left.length)
    .reduce((resolved, [token, reference]) => (
      resolved.replace(
        new RegExp(`${escapeRegExp(token)}(?![\\p{L}\\p{N}._-])`, 'gu'),
        `「${reference.label}」`,
      )
    ), message);
}

export function getMentionedReferences(
  message: string,
  references: MentionReference[],
): MentionReference[] {
  return references.filter((reference) => (
    mentionTokenMatches(message, reference.token)
    || (reference.legacyTokens || []).some((token) => mentionTokenMatches(message, token))
  ));
}

interface MentionMenuProps {
  open?: boolean;
  references: readonly MentionReference[];
  categories: readonly MentionCategory[];
  selectedCategory?: MentionCategoryKey | null;
  activeIndex: number;
  onSelect: (reference: MentionReference) => void;
  onSelectCategory: (category: MentionCategoryKey) => void;
  onBack: () => void;
  onHover: (index: number) => void;
  loading?: boolean;
  menuRef?: RefObject<HTMLDivElement | null>;
}

export default function MentionMenu({
  open = true,
  references,
  categories,
  selectedCategory = null,
  activeIndex,
  onSelect,
  onSelectCategory,
  onBack,
  onHover,
  loading = false,
  menuRef,
}: MentionMenuProps) {
  if (!open) return null;

  let flatIndex = 0;
  const selectedCategoryDefinition = categories.find((category) => category.key === selectedCategory);

  return (
    <div
      ref={menuRef}
      className="mention-menu"
      role="listbox"
      aria-label="引用项目资料"
    >
      <div className="mention-menu-header">
        <div className="mention-menu-header-title">
          {selectedCategory && (
            <button
              type="button"
              className="mention-menu-back"
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={onBack}
              aria-label="返回引用类型"
              title="返回"
            >
              <ChevronLeft size={14} />
            </button>
          )}
          <span>{selectedCategoryDefinition?.label || '选择引用类型'}</span>
        </div>
        <span className="mention-menu-hint">
          {selectedCategory ? '↑↓ 选择 · Enter 引用 · Esc 返回' : '↑↓ 选择 · Enter 查看'}
        </span>
      </div>
      <div className="mention-menu-list">
        {loading && (
          <div className="mention-menu-loading">
            <span className="mention-menu-loading-dot" />
            正在加载项目素材...
          </div>
        )}
        {!loading && (selectedCategory ? references.length === 0 : categories.length === 0) && (
          <div className="mention-menu-empty">
            <span className="mention-menu-empty-icon"><FileText size={14} /> </span>
            {selectedCategory ? '这个类型暂时没有可引用的内容' : '暂无可引用的项目资料'}
          </div>
        )}
        {!selectedCategory && categories.map((category) => {
          const index = flatIndex++;
          const active = index === activeIndex;
          const Icon = category.icon;
          return (
            <button
              key={category.key}
              type="button"
              role="option"
              aria-selected={active}
              aria-label={`${category.label} ${category.count} 项`}
              className={`mention-category-option${active ? ' is-active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelectCategory(category.key)}
              onMouseEnter={() => onHover(index)}
            >
              <span className="mention-category-icon" aria-hidden="true">
                <Icon size={16} strokeWidth={1.8} />
              </span>
              <span className="mention-category-copy">
                <strong>{category.label}</strong>
                <span>{category.description}</span>
              </span>
              <span className="mention-category-count">{category.count}</span>
            </button>
          );
        })}
        {selectedCategory && references.map((reference) => {
          const index = flatIndex++;
          const Icon = reference.icon;
          const active = index === activeIndex;
          return (
            <button
              key={reference.token}
              type="button"
              role="option"
              aria-selected={active}
              aria-label={`${reference.label} ${reference.badge}`}
              className={`mention-option${active ? ' is-active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(reference)}
              onMouseEnter={() => onHover(index)}
            >
              {reference.thumbnailUrl && reference.kind !== 'document' ? (
                <img className="mention-option-thumb" src={reference.thumbnailUrl} alt="" />
              ) : (
                <span className="mention-option-icon" aria-hidden="true">
                  <Icon size={15} strokeWidth={1.8} />
                </span>
              )}
              <span className="mention-option-copy">
                <span className="mention-option-title">
                  <span>{reference.label}</span>
                  <span className="mention-option-badge">{reference.badge}</span>
                </span>
                <span className="mention-option-description">
                  <span className="mention-option-token">@{reference.alias}</span>
                  {reference.description && <span> · {reference.description}</span>}
                </span>
              </span>
              {active && <span className="mention-option-enter">↵</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
