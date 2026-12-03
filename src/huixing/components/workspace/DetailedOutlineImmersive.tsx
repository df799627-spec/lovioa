import Select from '../ui/Select.tsx';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BookOpen,
  ArrowLeft,
  Check,
  ChevronRight,
  FileText,
  LoaderCircle,
  ListChecks,
  ListTree,
  PenLine,
  ScanSearch,
  Sparkles,
  X,
} from 'lucide-react';
import { StudioAICoreIcon, WorkspaceCloseIcon, WorkspaceSearchIcon } from '../icons/WorkspaceIcons';
import ProjectSelector from '../chat/ProjectSelector';
import MarkdownContent from '../chat/MarkdownContent';
import type { Project, ProviderConfigData, Skill } from '../../types';
import {
  editOutline,
  analyzeNovelAiFlavor,
  streamDetailedOutlineChapter,
  streamDetailedOutlineRewriteSegments,
  streamDetailedOutlineToNovel,
  streamNovelRewriteSegments,
  type NovelAiFlavorAnalysis,
  updateDetailedOutlineFile,
  type DetailedOutlineRewriteSegment,
  type NovelRewriteSegment,
} from '../../api/detailedOutlineStream';
import api from '../../api/client';
import { useProjectStore } from '../../store/useProjectStore';
import { isLocalRuntime } from '../../lib/runtime';
import { getNovelChapterRanges } from '../../lib/novelChapters';
import {
  NovelManuscriptEditor,
  type NovelManuscriptEditorHandle,
} from './NovelManuscriptEditor';
import SkillPreviewPanel from '../chat/panels/SkillPreviewPanel';
import {
  aiFlavorHitRanges,
  countAiFlavorMatches,
  flavorWordRanges,
  parseAiFlavorWords,
} from '../../utils/aiFlavor';

type OutlinePanelView = 'detailed' | 'settings' | 'skill';
type WorkspaceView = 'novel' | 'outline' | 'settings' | 'skill';

interface DetailedOutlineImmersiveProps {
  project: Project;
  projects: Project[];
  onSelectProject: (projectId: string) => void | Promise<void>;
  onCreateProject: () => void | Promise<void>;
  onClose: () => void;
}

interface OutlineDocument {
  filePath: string;
  contentMarkdown: string;
  contentLoaded: boolean;
  hasContent: boolean;
  contentLength?: number;
  version?: number;
  status?: string;
  derivedJson?: Record<string, unknown> | unknown[] | string;
}

interface NovelWindow {
  documentId: string;
  title?: string;
  contentMarkdown: string;
  offset: number;
  limit: number;
  totalLength: number;
  hasPrevious: boolean;
  hasNext: boolean;
  nextOffset?: number | null;
}

interface ChapterBlock {
  number: number;
  content: string;
}

interface DisplayOutlineParagraph extends DetailedOutlineRewriteSegment {
  displayStart: number;
  displayEnd: number;
}

interface NovelConversionProgress {
  chapterNumber?: number;
  completed: number;
  total: number;
  skipped: number;
  generated: number;
  status: 'running' | 'completed' | 'stopped';
}

interface ActiveNovelAiFlavorAnalysis extends NovelAiFlavorAnalysis {
  chapterNumber: number;
  sourceText: string;
}

const DEFAULT_AI_FLAVOR_RULES = `减少模板化表达和空泛总结；
少用“众所周知、不得不说、毋庸置疑、综上所述、深入探讨、赋能”等来源词库中的模板化表达；
普通连接词有实际的因果、转折或顺序作用时保留，不要机械替换；
避免整齐排比、重复的情绪解释和每段都收束成结论；
保留剧情事实、人物动机、叙事视角和原有信息密度，让动作、对白和细节自然说话。`;

const DEFAULT_AI_FLAVOR_WORDS = `众所周知
不得不说
毋庸置疑
综上所述
总而言之
一言以蔽之
展望未来
让我们共同期待
开启新篇章
希望对您有所启发
赋能
深入探讨
至关重要
无缝
闭环
标志着
彰显了
持续深化
凝心聚力
深度赋能
从入门到精通
从想法到落地
从0到1
不难发现
这意味着
这说明`;

const LEGACY_DEFAULT_AI_FLAVOR_WORDS = `却
再
只
没有
像
仿佛
不禁
显然
他知道
她明白
这一刻`;

const OUTLINE_CONTEXT_CHARS = 900;
const SETTING_OUTLINE_PATH = 'outline/setting-outline.md';
const IMMERSIVE_FULL_NOVEL_LIMIT = 100_000;

/** Human titles for the foundation documents that ship with a project. */
const SETTING_FILE_TITLES: Record<string, string> = {
  'settings/power-system.md': '世界力量体系',
  'settings/worldbuilding.md': '世界观设定',
  'settings/golden-finger.md': '金手指设定',
  'settings/characters.md': '人物关系设定',
  'settings/plot-lines.md': '主线和支线设定',
  'settings/writing-style.md': '写法设定',
  [SETTING_OUTLINE_PATH]: '设定集大纲',
  'settings/global.md': '全局设定',
};

/** Order the setting docs the way a writer expects to read them. */
const SETTING_FILE_ORDER = [
  SETTING_OUTLINE_PATH,
  'settings/worldbuilding.md',
  'settings/power-system.md',
  'settings/golden-finger.md',
  'settings/characters.md',
  'settings/plot-lines.md',
  'settings/writing-style.md',
  'settings/global.md',
];

interface SettingFileEntry {
  filePath: string;
  title: string;
  contentMarkdown: string;
  contentLoaded: boolean;
  hasContent: boolean;
  version?: number;
}

function settingFileTitle(filePath: string): string {
  const known = SETTING_FILE_TITLES[filePath];
  if (known) return known;
  const volume = filePath.match(/^outline\/volume-(\d{3})-(\d{3})\.md$/);
  if (volume) return `总纲 ${volume[1]}-${volume[2]} 章`;
  const segment = filePath.match(/^settings\/(\d{3})-(\d{3})\.md$/);
  if (segment) return `设定 ${segment[1]}-${segment[2]} 章`;
  const base = filePath.split('/').pop() || filePath;
  return base.replace(/\.md$/i, '');
}

function settingFileRank(filePath: string): number {
  const index = SETTING_FILE_ORDER.indexOf(filePath);
  return index === -1 ? SETTING_FILE_ORDER.length : index;
}

function chapterBlocks(markdown: string): ChapterBlock[] {
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return detailedOutlineRanges(source)
    .filter((chapter) => chapter.explicit)
    .map((chapter) => ({
      number: chapter.number || 1,
      content: source.slice(chapter.start, chapter.end).trim(),
    }));
}

function inlineDetailedOutlineRanges(markdown: string) {
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const markerPattern = /(?:^|[^\p{L}\p{N}])((?:#{1,6}\s*)?(?:第\s*)?[0-9０-９零〇一二三四五六七八九十百千万两]+\s*章\s*[:：])/gu;
  const markers: Array<{ start: number; end: number; number: number }> = [];

  for (const match of source.matchAll(markerPattern)) {
    const marker = match[1];
    if (!marker) continue;
    const matchStart = match.index ?? 0;
    const start = matchStart + match[0].length - marker.length;
    const parsed = getNovelChapterRanges(`${marker}\n`).find((chapter) => chapter.explicit);
    if (!parsed?.number) continue;
    markers.push({
      start,
      end: start + marker.length,
      number: parsed.number,
    });
  }

  return markers.map((marker, index) => {
    const end = markers[index + 1]?.start ?? source.length;
    let contentStart = marker.end;
    while (contentStart < end && /\s/u.test(source[contentStart])) contentStart += 1;
    return {
      id: `detailed-outline-chapter-${index + 1}`,
      title: source.slice(marker.start, marker.end).trim(),
      content: source.slice(contentStart, end).trim(),
      number: marker.number,
      start: marker.start,
      headingEnd: marker.end,
      contentStart,
      end,
      explicit: true,
    };
  });
}

function detailedOutlineRanges(markdown: string) {
  const source = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const standard = getNovelChapterRanges(source);
  const inline = inlineDetailedOutlineRanges(source);
  const standardChapters = standard.filter((chapter) => chapter.explicit);
  const standardHasBody = standardChapters.some((chapter) => chapter.content.trim());
  // Generated detailed outlines may put the whole chapter on one line:
  // `第1章：本章内容`. The normal parser sees the marker but no body because
  // it expects the content to start on the next line.
  return inline.length > standardChapters.length || (
    inline.length > 0 && !standardHasBody
  )
    ? inline
    : standard;
}

function allOutlineNumbers(documents: OutlineDocument[]): Set<number> {
  return new Set(documents.flatMap((document) => documentChapterNumbers(document)));
}

function nextMissingChapter(documents: OutlineDocument[]): number {
  const numbers = allOutlineNumbers(documents);
  let number = 1;
  while (numbers.has(number)) number += 1;
  return number;
}

function firstNovelChapterNumber(novel: string): number | undefined {
  const normalized = novel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return undefined;
  const chapter = getNovelChapterRanges(normalized, { inlineChapterBody: true }).find(
    (item) => item.explicit || item.content.trim(),
  );
  return chapter?.number ?? 1;
}

function initialImmersiveChapter(novel: string, documents: OutlineDocument[]): number {
  const firstExistingOutlineChapter = [...allOutlineNumbers(documents)]
    .sort((left, right) => left - right)[0];
  return firstNovelChapterNumber(novel)
    ?? firstExistingOutlineChapter
    ?? nextMissingChapter(documents);
}

function batchStartFor(chapterNumber: number): number {
  return Math.floor((chapterNumber - 1) / 20) * 20 + 1;
}

function batchFilePath(start: number): string {
  return `detailed-outline/${String(start).padStart(3, '0')}-${String(start + 19).padStart(3, '0')}.md`;
}

function batchRange(filePath: string): { start: number; end: number } | null {
  const match = filePath.match(/^detailed-outline\/(\d{3})-(\d{3})\.md$/);
  if (!match) return null;
  return { start: Number(match[1]), end: Number(match[2]) };
}

function documentForChapter(
  documents: OutlineDocument[],
  chapterNumber: number,
): OutlineDocument | undefined {
  return documents.find((document) => {
    const range = batchRange(document.filePath);
    return range ? range.start <= chapterNumber && chapterNumber <= range.end : false;
  }) || documents.find((document) => document.filePath === batchFilePath(batchStartFor(chapterNumber)));
}

function documentChapterNumbers(document: OutlineDocument): number[] {
  const derived = document.derivedJson;
  if (derived && typeof derived === 'object' && !Array.isArray(derived)) {
    const rawNumbers = (derived as Record<string, unknown>).chapter_numbers
      ?? (derived as Record<string, unknown>).chapterNumbers;
    if (Array.isArray(rawNumbers)) {
      const numbers = rawNumbers
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value) && value > 0);
      if (numbers.length > 0) return numbers;
    }
  }
  const range = batchRange(document.filePath);
  if (!range || !document.hasContent) return [];
  return Array.from(
    { length: Math.max(0, range.end - range.start + 1) },
    (_, index) => range.start + index,
  );
}

function detailedOutlineParagraphs(documents: OutlineDocument[]): DetailedOutlineRewriteSegment[] {
  return documents.flatMap((document) => {
    if (!document.contentMarkdown.trim()) return [];
    const source = document.contentMarkdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return detailedOutlineRanges(source)
      .filter((chapter) => chapter.explicit)
      .flatMap((chapter) => {
      const rawBody = source.slice(chapter.contentStart, chapter.end);
      const body = rawBody.trim();
      if (!body) return [];
      const bodyStart = chapter.contentStart + (
        rawBody.length - rawBody.trimStart().length
      );
      return [...body.matchAll(/\S(?:[\s\S]*?\S)?(?=\n\s*\n|$)/g)].map((paragraph, paragraphIndex) => {
        const start = bodyStart + (paragraph.index || 0);
        return {
          id: `outline-${document.filePath}-${chapter.number}-${paragraphIndex + 1}-${start}`,
          filePath: document.filePath,
          chapterNumber: chapter.number || 1,
          start,
          end: start + paragraph[0].length,
          text: paragraph[0],
          beforeText: source.slice(Math.max(0, start - OUTLINE_CONTEXT_CHARS), start),
          afterText: source.slice(
            start + paragraph[0].length,
            Math.min(source.length, start + paragraph[0].length + OUTLINE_CONTEXT_CHARS),
          ),
        };
      });
    });
  });
}

function chapterBody(content: string): string {
  const range = detailedOutlineRanges(content).find((chapter) => chapter.explicit);
  return range ? content.slice(range.contentStart, range.end).trim() : content.trim();
}

function detailedOutlineHeadingTitle(content: string | undefined): string {
  if (!content) return '';
  const range = detailedOutlineRanges(content).find((chapter) => chapter.explicit);
  return range ? stripChapterTitleLabel(content.slice(range.start, range.headingEnd)) : '';
}

function detailedOutlineHeading(
  content: string,
  chapterNumber: number,
  title: string,
): string {
  const range = detailedOutlineRanges(content).find((chapter) => chapter.explicit);
  const sourceHeading = range ? content.slice(range.start, range.headingEnd) : '';
  const markdownPrefix = sourceHeading.match(/^#{1,6}\s*/)?.[0] || '';
  const normalizedTitle = title.trim();
  return `${markdownPrefix}第${String(chapterNumber).padStart(3, '0')}章${normalizedTitle ? `：${normalizedTitle}` : ''}`;
}

function splitDocumentHeading(content: string): { heading: string; body: string } {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const match = normalized.match(/^(#{1,6}\s+.+?)(?:\n{1,2}|$)/);
  if (!match) return { heading: '', body: normalized };
  return {
    heading: match[1].trim(),
    body: normalized.slice(match[0].length).trim(),
  };
}

function markdownToPlainEditorText(content: string): string {
  let inCodeFence = false;
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const plain = normalized.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      return '';
    }
    if (inCodeFence) return line;

    return line
      // Keep Markdown heading markers. The shared editor uses them to create
      // real heading blocks; stripping them here makes title recognition
      // impossible for settings and outline documents.
      .replace(/^\s{0,3}>\s?/, '')
      .replace(/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      .replace(/(\*{2}|__)(.+?)\1/g, '$2')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/~~([^~\n]+)~~/g, '$1');
  }).join('\n');

  return plain.replace(/\n{3,}/g, '\n\n').trim();
}

function composeDocumentContent(source: string, body: string): string {
  const heading = splitDocumentHeading(source).heading;
  const normalizedBody = body.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  return heading && normalizedBody
    ? `${heading}\n\n${normalizedBody}`
    : heading || normalizedBody;
}



function highlightText(
  text: string,
  ranges: Array<{ start: number; end: number; className: string }>,
): ReactNode[] {
  const boundaries = new Set<number>([0, text.length]);
  ranges.forEach((range) => {
    boundaries.add(Math.max(0, Math.min(text.length, range.start)));
    boundaries.add(Math.max(0, Math.min(text.length, range.end)));
  });
  const points = [...boundaries].sort((left, right) => left - right);
  const result: ReactNode[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (end <= start) continue;
    const value = text.slice(start, end);
    const classes = Array.from(
      new Set(
        ranges
          .filter((range) => range.start <= start && range.end >= end)
          .map((range) => range.className),
      ),
    ).join(' ');
    result.push(
      classes
        ? <mark key={`${start}-${end}`} className={classes}>{value}</mark>
        : <span key={`${start}-${end}`}>{value}</span>,
    );
  }
  return result;
}

function renderHighlightedText(
  text: string,
  paragraphStart: number,
  selections: DetailedOutlineRewriteSegment[],
  words: string[],
  autoHighlight: boolean,
): ReactNode[] {
  const ranges: Array<{ start: number; end: number; className: string }> = autoHighlight
    ? flavorWordRanges(text, words).map((range) => ({ ...range, className: range.className as string }))
    : [];
  selections.forEach((selection) => {
    const start = Math.max(0, selection.start - paragraphStart);
    const end = Math.min(text.length, selection.end - paragraphStart);
    if (end > start) {
      ranges.push({
        start,
        end,
        className: 'detailed-outline-selected-mark',
      });
    }
  });
  return highlightText(text, ranges);
}

function textOffsetWithinElement(root: HTMLElement, node: Node, offset: number): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current = walker.nextNode();
  while (current) {
    if (current === node) return total + offset;
    total += current.textContent?.length || 0;
    current = walker.nextNode();
  }
  return total;
}

function replaceChapterInDocument(
  document: OutlineDocument | undefined,
  chapterNumber: number,
  content: string,
): OutlineDocument {
  const existing = (document?.contentMarkdown || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const replacement = content.trim();
  const chapters = detailedOutlineRanges(existing).filter((chapter) => chapter.explicit);
  const target = chapters.find((chapter) => chapter.number === chapterNumber);
  let nextContent: string;

  if (target) {
    const prefix = existing.slice(0, target.start).trimEnd();
    const suffix = existing.slice(target.end).trim();
    nextContent = [prefix, replacement, suffix].filter(Boolean).join('\n\n');
  } else {
    // Never rebuild an unrecognized file from parsed chapters. Preserve the
    // original document and append the new chapter instead.
    nextContent = [existing.trimEnd(), replacement].filter(Boolean).join('\n\n');
  }

  return {
    filePath: document?.filePath || batchFilePath(batchStartFor(chapterNumber)),
    contentMarkdown: nextContent,
    contentLoaded: true,
    hasContent: true,
    contentLength: nextContent.length,
    derivedJson: document?.derivedJson,
    version: document?.version,
    status: document?.status,
  };
}

function markdownHasContent(
  content: string,
  hasContent: unknown,
  contentLength: unknown,
): boolean {
  if (typeof hasContent === 'boolean') return hasContent;
  return Boolean(content) || Number(contentLength ?? 0) > 0;
}

function markdownBodyLoaded(content: unknown, hasContent: boolean): boolean {
  return typeof content === 'string' && (content.length > 0 || !hasContent);
}

function documentList(project: Project): OutlineDocument[] {
  return (project.markdownFiles || [])
    .filter((file) => {
      const filePath = file.filePath || file.file_path || '';
      return file.kind === 'detailed_outline'
        || /^detailed-outline\/\d{3}-\d{3}\.md$/.test(filePath);
    })
    .map((file) => {
      const contentMarkdown = typeof file.contentMarkdown === 'string'
        ? file.contentMarkdown
        : typeof file.content_markdown === 'string'
          ? file.content_markdown
          : '';
      const hasContent = markdownHasContent(
        contentMarkdown,
        file.hasContent ?? file.has_content,
        file.contentLength ?? file.content_length,
      );
      return {
        filePath: file.filePath || file.file_path || '',
        contentMarkdown,
        // An empty cached string is not a loaded body when the index says the
        // file contains content. This forces a fresh single-file request.
        contentLoaded: markdownBodyLoaded(contentMarkdown, hasContent),
        hasContent,
        contentLength: file.contentLength ?? file.content_length,
        version: file.version,
        status: file.status,
        derivedJson: file.derivedJson ?? file.derived_json,
      };
    })
    .filter((file) => file.filePath);
}

function projectNovelText(project: Project): string {
  if (typeof project.novel === 'string' && project.novel.trim()) {
    return project.novel;
  }
  const novelDocument = project.markdownDocuments?.find((document) => (
    document.kind === 'novel'
    && typeof document.contentMarkdown === 'string'
  ));
  return novelDocument?.contentMarkdown || '';
}

function mergeProjectSnapshots(base: Project, live: Project): Project {
  const mergeDocuments = (
    baseItems: Array<Record<string, any>> | undefined,
    liveItems: Array<Record<string, any>> | undefined,
    getKey: (item: Record<string, any>) => string,
  ) => {
    if (!Array.isArray(liveItems)) return baseItems;
    const baseByKey = new Map(
      (baseItems || [])
        .map((item) => [getKey(item), item] as const)
        .filter(([key]) => Boolean(key)),
    );
    return liveItems.map((liveItem) => {
      const baseItem = baseByKey.get(getKey(liveItem));
      const liveHasBody = [liveItem.contentMarkdown, liveItem.content_markdown].some(
        (value) => typeof value === 'string' && value.length > 0,
      );
      const baseBody = baseItem
        ? baseItem.contentMarkdown ?? baseItem.content_markdown
        : undefined;
      if (!baseItem || liveHasBody || typeof baseBody !== 'string') return liveItem;
      return {
        ...liveItem,
        contentMarkdown: baseBody,
        contentLength: liveItem.contentLength
          ?? liveItem.content_length
          ?? baseItem.contentLength
          ?? baseItem.content_length
          ?? baseBody.length,
        contentLoaded: baseItem.contentLoaded ?? baseItem.content_loaded ?? true,
      };
    });
  };

  const mergedNovel = projectNovelText(live) || projectNovelText(base);
  return {
    ...base,
    ...live,
    novel: mergedNovel || live.novel || base.novel,
    markdownDocuments: mergeDocuments(
      base.markdownDocuments as Array<Record<string, any>> | undefined,
      live.markdownDocuments as Array<Record<string, any>> | undefined,
      (item) => String(item.kind || ''),
    ) as Project['markdownDocuments'],
    markdownFiles: mergeDocuments(
      base.markdownFiles as Array<Record<string, any>> | undefined,
      live.markdownFiles as Array<Record<string, any>> | undefined,
      (item) => String(item.filePath ?? item.file_path ?? item.id ?? ''),
    ) as Project['markdownFiles'],
  };
}

function omitDocumentBody<T extends Record<string, any>>(value: T): T {
  const copy = { ...value };
  delete copy.contentMarkdown;
  delete copy.content_markdown;
  delete copy.derivedJson;
  delete copy.derived_json;
  return copy;
}

function markdownFileContent(file: {
  contentMarkdown?: string;
  content_markdown?: string;
} | undefined): string {
  if (typeof file?.contentMarkdown === 'string') return file.contentMarkdown;
  if (typeof file?.content_markdown === 'string') return file.content_markdown;
  return '';
}

function immersiveNovelRanges(novel: string) {
  return getNovelChapterRanges(novel, {
    inlineChapterBody: true,
    inferInlineTitle: true,
    inferLeadingTitle: true,
  });
}

function chapterLabel(number: number): string {
  return `第${String(number).padStart(3, '0')}章`;
}

function stripChapterTitleLabel(title?: string): string {
  if (!title) return '';
  const trimmed = title.replace(/^#{1,6}\s*/, '').trim();
  return trimmed
    .replace(/^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节回卷部]\s*[:：、.．\-—|｜]?\s*/, '')
    .trim();
}

function readableError(value: unknown, fallback: string): string {
  if (value instanceof Error && value.message) return value.message;
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed !== value) return readableError(parsed, fallback);
      } catch {
        // Keep the original string when it is not JSON.
      }
    }
    return text;
  }
  if (value && typeof value === 'object') {
    if (Array.isArray(value)) {
      const issue = value.find((item) => (
        item
        && typeof item === 'object'
        && typeof (item as Record<string, unknown>).msg === 'string'
      )) as Record<string, unknown> | undefined;
      if (issue) {
        const location = Array.isArray(issue.loc)
          ? issue.loc.filter((item): item is string | number => typeof item === 'string' || typeof item === 'number')
          : [];
        const message = String(issue.msg);
        if (issue.type === 'string_too_short' && location.includes('novel')) {
          return '正文至少输入 1 个字后才能保存';
        }
        return location.length > 0 ? `${location.join('.')}：${message}` : message;
      }
    }
    const record = value as Record<string, unknown>;
    for (const key of ['message', 'detail', 'error']) {
      const nested = record[key];
      if (typeof nested === 'string' && nested.trim()) return nested;
    }
  }
  return fallback;
}

function novelChapterBlocks(novel: string): ChapterBlock[] {
  return immersiveNovelRanges(novel).map((chapter, index) => ({
    number: chapter.number ?? index + 1,
    content: [
      chapter.title,
      chapter.content,
    ].filter(Boolean).join('\n\n').trim(),
  }));
}

function novelChapterRanges(novel: string): Array<{
  number: number;
  contentStart: number;
  end: number;
}> {
  return immersiveNovelRanges(novel).map((chapter, index) => ({
    number: chapter.number ?? index + 1,
    contentStart: chapter.contentStart,
    end: chapter.end,
  }));
}

function novelParagraphBlocks(novel: string): NovelRewriteSegment[] {
  const normalized = novel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  return novelChapterRanges(normalized).flatMap((chapter) => {
    const content = normalized.slice(chapter.contentStart, chapter.end);
    const paragraphs = [...content.matchAll(/\S(?:[\s\S]*?\S)?(?=\n\s*\n|$)/g)];
    return paragraphs.map((paragraph, index) => {
      const start = chapter.contentStart + (paragraph.index ?? 0);
      return {
        id: `chapter-${chapter.number}-paragraph-${index + 1}-${start}`,
        chapterNumber: chapter.number,
        start,
        end: start + paragraph[0].length,
        text: paragraph[0].trim(),
      };
    });
  });
}

function novelChapterDraft(novel: string, chapterNumber: number): string {
  const normalized = novel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return '';
  const chapter = immersiveNovelRanges(normalized).find(
    (item, index) => (item.number ?? index + 1) === chapterNumber,
  );
  return chapter ? normalized.slice(chapter.contentStart, chapter.end).trim() : '';
}

function chapterHeadingPrefix(normalized: string, start: number, headingEnd: number, hasTitle: boolean): string {
  const headingLine = normalized.slice(start, headingEnd).split('\n')[0] || '';
  const markdownPrefix = headingLine.match(/^#{1,6}\s*/)?.[0];
  // Plain `第001章：标题` is parsed as inline prose in immersive mode.
  // Keep Markdown headings intact so title text never enters the manuscript.
  return markdownPrefix || (hasTitle ? '## ' : '');
}

function writeNovelChapter(
  novel: string,
  chapterNumber: number,
  title: string,
  draft: string,
): string {
  const normalized = novel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const body = draft.trim();

  const ranges = immersiveNovelRanges(normalized);
  const chapter = ranges.find(
    (item, index) => (item.number ?? index + 1) === chapterNumber,
  );
  const headingPrefix = chapter
    ? chapterHeadingPrefix(normalized, chapter.start, chapter.headingEnd, Boolean(title))
    : (title ? '## ' : '');
  const heading = `${headingPrefix}第${String(chapterNumber).padStart(3, '0')}章${title ? `：${title}` : ''}`;

  if (!chapter) {
    if (!body && !title) return normalized;
    return normalized ? `${normalized}\n\n${heading}\n\n${body}` : `${heading}\n\n${body}`;
  }

  // A heading-free document is promoted to a normal chapter on first save.
  if (!chapter.explicit) {
    return body || title ? `${heading}\n\n${body}` : '';
  }

  const prefix = normalized.slice(0, chapter.start).trimEnd();
  const suffix = normalized.slice(chapter.end).trim();
  const nextChapter = body ? `${heading}\n\n${body}` : heading;
  return [prefix, nextChapter, suffix].filter(Boolean).join('\n\n');
}

export default function DetailedOutlineImmersive({
  project,
  projects,
  onSelectProject,
  onCreateProject,
  onClose,
}: DetailedOutlineImmersiveProps) {
  const liveProject = useProjectStore((state) => (
    state.project?.id === project.id ? state.project : null
  ));
  const loadProjectDocumentContent = useProjectStore(
    (state) => state.loadProjectDocumentContent,
  );
  const sourceProject = useMemo<Project>(() => {
    // Chat/session refreshes can update the project store with metadata-only
    // document rows. Merge those rows into the snapshot used by this editor
    // so a session refresh cannot erase an already loaded project manuscript.
    const current = liveProject
      ? mergeProjectSnapshots(project, liveProject)
      : project;
    const files = current.markdownFiles || [];
    const novelDocument = current.markdownDocuments?.find((document) => (
      document.kind === 'novel'
    ));
    const inlineNovel = projectNovelText(current);
    const novelLength = Number(
      novelDocument?.contentLength
        ?? novelDocument?.content_length
        ?? inlineNovel.length,
    );
    const shouldDropLargeNovelBody = novelLength > IMMERSIVE_FULL_NOVEL_LIMIT
      || inlineNovel.length > IMMERSIVE_FULL_NOVEL_LIMIT;
    const projectWithoutLargeNovel = shouldDropLargeNovelBody
      ? {
          ...current,
          novel: undefined,
          markdownDocuments: (current.markdownDocuments || []).map((document) => (
            document.kind === 'novel' ? omitDocumentBody(document) : document
          )),
        }
      : current;
    if (!files.some((file) => file.kind === 'novel')) return projectWithoutLargeNovel;
    // Split novel chapters are read on demand. Keeping their 1,000-row index
    // out of this editor avoids rebuilding the whole workbench state.
    return {
      ...projectWithoutLargeNovel,
      markdownFiles: files.filter((file) => file.kind !== 'novel'),
    };
  }, [liveProject, project]);
  const projectOptions = projects.some((item) => item.id === project.id)
    ? projects
    : [project, ...projects];
  const initialDocuments = useMemo(() => documentList(sourceProject), [sourceProject]);
  const sourceNovelBody = projectNovelText(sourceProject);
  const sourceNovelDocument = sourceProject.markdownDocuments?.find(
    (document) => document.kind === 'novel',
  );
  const sourceNovelDocumentId = String(sourceNovelDocument?.id || '');
  const sourceNovelDocumentTitle = String(sourceNovelDocument?.title || '小说正文');
  const sourceNovelLength = Number(
    sourceNovelDocument?.contentLength
      ?? sourceNovelDocument?.content_length
      ?? sourceNovelBody.length,
  );
  // A persisted browser cache may still contain the old full novel body.
  // Size, not cache presence, decides whether the editor can parse it.
  const largeNovelMode = sourceNovelLength > IMMERSIVE_FULL_NOVEL_LIMIT;
  const sourceNovel = largeNovelMode ? '' : sourceNovelBody;
  const initialChapter = initialImmersiveChapter(sourceNovel, initialDocuments);
  const [documents, setDocuments] = useState(initialDocuments);
  const [novelLoading, setNovelLoading] = useState(false);
  const [novelWindow, setNovelWindow] = useState<NovelWindow | null>(null);
  const [novelWindowLoading, setNovelWindowLoading] = useState(false);
  const [documentLoadingPaths, setDocumentLoadingPaths] = useState<Record<string, boolean>>({});
  const [documentLoadError, setDocumentLoadError] = useState('');
  const [nextChapter, setNextChapter] = useState(() => nextMissingChapter(initialDocuments));
  const [selectedChapter, setSelectedChapter] = useState(() => initialChapter);
  const [streamedContent, setStreamedContent] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [chapterQuery, setChapterQuery] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const rewriteAbortRef = useRef<AbortController | null>(null);
  const outlineRewriteAbortRef = useRef<AbortController | null>(null);
  const outlineTextRef = useRef<HTMLDivElement | null>(null);
  const outlineBodyRef = useRef<HTMLDivElement | null>(null);
  const outlineSectionRefs = useRef<Record<number, HTMLElement | null>>({});
  const documentLoadRequestsRef = useRef(new Map<string, Promise<boolean>>());
  const novelLoadAttemptedRef = useRef<string | null>(null);
  const manuscriptEditorRef = useRef<NovelManuscriptEditorHandle | null>(null);
  const outlineEditorRef = useRef<NovelManuscriptEditorHandle | null>(null);
  const settingEditorRef = useRef<NovelManuscriptEditorHandle | null>(null);
  const novelSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const novelSavePromiseRef = useRef<Promise<boolean> | null>(null);
  const novelSaveQueuedRef = useRef<string | null>(null);
  const novelPersistedRef = useRef(
    sourceNovel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim(),
  );
  const novelDraftDirtyRef = useRef(false);
  const outlineDraftDirtyRef = useRef(false);
  const outlineTitleDirtyRef = useRef(false);
  const settingDraftDirtyRef = useRef(false);
  const settingDraftPathRef = useRef('');
  const initialSelectionResolvedRef = useRef(false);
  const manualSaveInFlightRef = useRef(false);
  const requestCloseRef = useRef<() => void>(() => {});
  const [novelText, setNovelText] = useState(
    () => sourceNovel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim(),
  );
  const [outlineSelectionMode, setOutlineSelectionMode] = useState<'none' | 'drag' | 'list'>('none');
  // The right rail is a directory. The selected document opens in the main
  // workspace so the writing surface never competes with a narrow drawer.
  const [outlinePanelOpen, setOutlinePanelOpen] = useState(false);
  const [outlinePanelView, setOutlinePanelView] = useState<OutlinePanelView>('detailed');
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('novel');
  const [selectedSettingPath, setSelectedSettingPath] = useState('');
  const [paragraphSelectionEnabled, setParagraphSelectionEnabled] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [editingOutline, setEditingOutline] = useState(false);
  const [outlineDraft, setOutlineDraft] = useState('');
  const [savingOutline, setSavingOutline] = useState(false);
  const [settingDraft, setSettingDraft] = useState('');
  const [savingSetting, setSavingSetting] = useState(false);
  const [settingSaveError, setSettingSaveError] = useState('');
  const [savingNovel, setSavingNovel] = useState(false);
  const [manualSaveError, setManualSaveError] = useState('');
  const [autoHighlightAiFlavor, setAutoHighlightAiFlavor] = useState(true);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const [aiFlavorWords, setAiFlavorWords] = useState(() => {
    try {
      const stored = localStorage.getItem(`fangxinjuhui:ai-flavor-words:${project.id}`);
      return !stored || stored === LEGACY_DEFAULT_AI_FLAVOR_WORDS
        ? DEFAULT_AI_FLAVOR_WORDS
        : stored;
    } catch {
      return DEFAULT_AI_FLAVOR_WORDS;
    }
  });
  const [selectedOutlineSegments, setSelectedOutlineSegments] = useState<DetailedOutlineRewriteSegment[]>([]);
  const [outlineRewriteStreamedContent, setOutlineRewriteStreamedContent] = useState<Record<string, string>>({});
  const [rewritingOutline, setRewritingOutline] = useState(false);
  const [outlineRewriteError, setOutlineRewriteError] = useState('');
  const [directOutlineInstruction, setDirectOutlineInstruction] = useState('');
  const [directOutlineEditBusy, setDirectOutlineEditBusy] = useState(false);
  const [directOutlineEditError, setDirectOutlineEditError] = useState('');
  const [directOutlineEditSuccess, setDirectOutlineEditSuccess] = useState('');
  const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
  const composerComposingRef = useRef(false);
  const [selectedParagraphIds, setSelectedParagraphIds] = useState<string[]>([]);
  const [aiFlavorRules, setAiFlavorRules] = useState(() => {
    try {
      return localStorage.getItem(`fangxinjuhui:ai-flavor-rules:${project.id}`) || DEFAULT_AI_FLAVOR_RULES;
    } catch {
      return DEFAULT_AI_FLAVOR_RULES;
    }
  });
  const [rewriteStreamedContent, setRewriteStreamedContent] = useState<Record<string, string>>({});
  const [rewriting, setRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState('');
  const [detailedOutlineModels, setDetailedOutlineModels] = useState<string[]>([]);
  const [detailedOutlineModel, setDetailedOutlineModel] = useState('');
  const [convertingNovel, setConvertingNovel] = useState(false);
  const [novelConversionProgress, setNovelConversionProgress] = useState<NovelConversionProgress | null>(null);
  const [novelConversionError, setNovelConversionError] = useState('');
  const [aiFlavorAnalysis, setAiFlavorAnalysis] = useState<ActiveNovelAiFlavorAnalysis | null>(null);
  const [aiFlavorAnalyzing, setAiFlavorAnalyzing] = useState(false);
  const [aiFlavorError, setAiFlavorError] = useState('');
  const novelConversionAbortRef = useRef<AbortController | null>(null);
  const aiFlavorWordList = useMemo(() => parseAiFlavorWords(aiFlavorWords), [aiFlavorWords]);

  const loadNovelWindow = useCallback(async (offset = 0) => {
    if (!largeNovelMode || !sourceNovelDocumentId) return;
    setNovelWindowLoading(true);
    try {
      const response = await api.getProjectDocumentWindow(
        project.id,
        'novel',
        offset,
        5000,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '正文读取失败');
      }
      const data = response.data as Record<string, unknown>;
      const nextOffset = Number(data.nextOffset ?? data.next_offset);
      setNovelWindow({
        documentId: String(data.id || sourceNovelDocumentId),
        title: String(data.title || sourceNovelDocumentTitle),
        contentMarkdown: String(data.contentMarkdown ?? data.content_markdown ?? ''),
        offset: Number(data.offset ?? 0),
        limit: Number(data.limit ?? 5000),
        totalLength: Number(
          data.totalLength
            ?? data.total_length
            ?? sourceNovelLength,
        ),
        hasPrevious: Boolean(data.hasPrevious ?? data.has_previous),
        hasNext: Boolean(data.hasNext ?? data.has_next),
        nextOffset: Number.isFinite(nextOffset) ? nextOffset : null,
      });
    } catch (cause) {
      setDocumentLoadError(readableError(cause, '正文加载失败，请稍后重试'));
    } finally {
      setNovelWindowLoading(false);
    }
  }, [
    largeNovelMode,
    project.id,
    sourceNovelDocumentId,
    sourceNovelDocumentTitle,
    sourceNovelLength,
  ]);

  const ensureMarkdownFile = useCallback(async (filePath: string): Promise<boolean> => {
    const requestKey = `${project.id}:${filePath}`;
    const currentProject = useProjectStore.getState().project;
    const currentFile = currentProject?.id === project.id
      ? currentProject.markdownFiles?.find((file) => (
        (file.filePath || file.file_path) === filePath
      ))
      : undefined;
    const currentFileContent = markdownFileContent(currentFile);
    const currentFileHasContent = markdownHasContent(
      currentFileContent,
      currentFile?.hasContent ?? currentFile?.has_content,
      currentFile?.contentLength ?? currentFile?.content_length,
    );
    const currentFileLoaded = markdownBodyLoaded(
      typeof currentFile?.contentMarkdown === 'string'
        || typeof currentFile?.content_markdown === 'string'
        ? currentFileContent
        : undefined,
      currentFileHasContent,
    );
    const currentSettingDocument = currentProject?.id === project.id
      ? currentProject.markdownDocuments?.find((document) => (
        filePath === SETTING_OUTLINE_PATH
        && document.kind === 'outline'
      ))
      : undefined;
    const currentSettingContent = markdownFileContent(currentSettingDocument);
    const currentSettingHasContent = markdownHasContent(
      currentSettingContent,
      currentSettingDocument?.hasContent ?? currentSettingDocument?.has_content,
      currentSettingDocument?.contentLength ?? currentSettingDocument?.content_length,
    );
    const currentSettingLoaded = markdownBodyLoaded(
      typeof currentSettingDocument?.contentMarkdown === 'string'
        || typeof currentSettingDocument?.content_markdown === 'string'
        ? currentSettingContent
        : undefined,
      currentSettingHasContent,
    );
    if (currentFileLoaded || currentSettingLoaded) return true;

    const inFlight = documentLoadRequestsRef.current.get(requestKey);
    if (inFlight) return inFlight;

    const request = (async () => {
      setDocumentLoadError('');
      setDocumentLoadingPaths((current) => ({ ...current, [filePath]: true }));
      try {
        await loadProjectDocumentContent(project.id, { filePath });
        return true;
      } catch (cause) {
        setDocumentLoadError(readableError(cause, '文档加载失败，请稍后重试'));
        return false;
      } finally {
        setDocumentLoadingPaths((current) => {
          const next = { ...current };
          delete next[filePath];
          return next;
        });
        documentLoadRequestsRef.current.delete(requestKey);
      }
    })();
    documentLoadRequestsRef.current.set(requestKey, request);
    return request;
  }, [loadProjectDocumentContent, project.id]);

  const ensureAllDetailedFiles = async (): Promise<void> => {
    const paths = documents
      .filter((document) => document.hasContent && !document.contentLoaded)
      .map((document) => document.filePath);
    if (paths.length === 0) return;
    await Promise.all(paths.map((filePath) => ensureMarkdownFile(filePath)));
  };

  const novelChapters = useMemo(() => novelChapterBlocks(novelText), [novelText]);
  const novelParagraphs = useMemo(() => novelParagraphBlocks(novelText), [novelText]);
  const activeChapterDraft = useMemo(
    () => novelChapterDraft(novelText, selectedChapter),
    [novelText, selectedChapter],
  );
  const activeNovelChapterRange = useMemo(
    () => immersiveNovelRanges(novelText).find(
      (chapter, index) => (chapter.number ?? index + 1) === selectedChapter,
    ),
    [novelText, selectedChapter],
  );
  const activeChapterBodyStart = useMemo(() => {
    if (!activeNovelChapterRange) return 0;
    const rawBody = novelText.slice(
      activeNovelChapterRange.contentStart,
      activeNovelChapterRange.end,
    );
    return activeNovelChapterRange.contentStart + (rawBody.length - rawBody.trimStart().length);
  }, [activeNovelChapterRange, novelText]);
  const activeNovelParagraphs = novelParagraphs.filter(
    (paragraph) => paragraph.chapterNumber === selectedChapter,
  );
  const selectedParagraphs = novelParagraphs.filter((paragraph) => selectedParagraphIds.includes(paragraph.id));
  const composerNovelAvailable = selectedParagraphs.length > 0;
  const composerTarget = composerNovelAvailable ? 'novel' : 'outline';

  const activeDocument = documentForChapter(documents, selectedChapter);
  const allDetailedChapters = useMemo(() => {
    const chaptersByNumber = new Map<number, ChapterBlock>();
    documents.forEach((document) => {
      chapterBlocks(document.contentMarkdown).forEach((chapter) => {
        chaptersByNumber.set(chapter.number, chapter);
      });
    });
    return [...chaptersByNumber.values()].sort((left, right) => left.number - right.number);
  }, [documents]);
  const allDetailedNumbers = useMemo(
    () => new Set(documents.flatMap((document) => documentChapterNumbers(document))),
    [documents],
  );
  const allDetailedParagraphs = useMemo(
    () => detailedOutlineParagraphs(documents),
    [documents],
  );
  const activeDetailedParagraphs = allDetailedParagraphs.filter(
    (paragraph) => paragraph.chapterNumber === selectedChapter,
  );
  const activeDisplayParagraphs = useMemo<DisplayOutlineParagraph[]>(() => {
    let cursor = 0;
    return activeDetailedParagraphs.map((paragraph) => {
      const displayStart = cursor;
      cursor += paragraph.text.length;
      const displayEnd = cursor;
      cursor += 2;
      return { ...paragraph, displayStart, displayEnd };
    });
  }, [activeDetailedParagraphs]);
  const selectedContent = selectedChapter === nextChapter && streamedContent
    ? streamedContent
    : allDetailedChapters.find((chapter) => chapter.number === selectedChapter)?.content || '';
  const settingOutlineDocument = sourceProject.markdownDocuments?.find(
    (document) => document.kind === 'outline',
  );

  // Every project-level setting document, not just the setting outline. The
  // writer needs to switch between 世界观 / 力量体系 / 人物 / 写法 without
  // leaving the immersive view.
  const settingFiles = useMemo<SettingFileEntry[]>(() => {
    const entries = new Map<string, SettingFileEntry>();
    const add = (
      filePath: string,
      contentMarkdown: string,
      contentLoaded: boolean,
      hasContent: boolean,
      version?: number,
    ) => {
      if (!filePath || entries.has(filePath)) return;
      entries.set(filePath, {
        filePath,
        title: settingFileTitle(filePath),
        contentMarkdown,
        contentLoaded,
        hasContent,
        version,
      });
    };

    (sourceProject.markdownFiles || []).forEach((file) => {
      const filePath = file.filePath || file.file_path || '';
      const isSetting = file.kind === 'foundation'
        || file.kind === 'settings'
        || file.kind === 'outline'
        || filePath === SETTING_OUTLINE_PATH
        || /^outline\/volume-\d{3}-\d{3}\.md$/.test(filePath)
        || /^settings\/\d{3}-\d{3}\.md$/.test(filePath);
      if (!isSetting || filePath === 'settings/_foundation-finalization.md') return;
      const content = markdownFileContent(file);
      const hasContent = markdownHasContent(
        content,
        file.hasContent ?? file.has_content,
        file.contentLength ?? file.content_length,
      );
      add(
        filePath,
        content,
        markdownBodyLoaded(
          typeof file.contentMarkdown === 'string'
            || typeof file.content_markdown === 'string'
            ? content
            : undefined,
          hasContent,
        ),
        hasContent,
        file.version,
      );
    });

    // Legacy projects keep the setting outline as a markdown document only.
    if (settingOutlineDocument) {
      const content = settingOutlineDocument.contentMarkdown || '';
      const hasContent = markdownHasContent(
        content,
        settingOutlineDocument.hasContent ?? settingOutlineDocument.has_content,
        settingOutlineDocument.contentLength ?? settingOutlineDocument.content_length,
      );
      add(
        SETTING_OUTLINE_PATH,
        content,
        markdownBodyLoaded(
          typeof settingOutlineDocument.contentMarkdown === 'string'
            || typeof settingOutlineDocument.content_markdown === 'string'
            ? content
            : undefined,
          hasContent,
        ),
        hasContent,
        settingOutlineDocument.version,
      );
    }

    return [...entries.values()].sort((left, right) => {
      const rank = settingFileRank(left.filePath) - settingFileRank(right.filePath);
      return rank !== 0 ? rank : left.filePath.localeCompare(right.filePath);
    });
  }, [settingOutlineDocument, sourceProject.markdownFiles]);

  const activeSettingFile = settingFiles.find((file) => file.filePath === selectedSettingPath)
    || settingFiles[0];
  const settingOutlineContent = activeSettingFile?.contentMarkdown || '';
  const hasSettingOutline = settingFiles.length > 0;
  // Project skill: the writer's own, shown as the default in the Skill tab.
  // The library tab still lets them browse everything else.
  const projectSkillId = String(project.activeSkillId || '').trim();
  const hasSkillTab = Boolean(projectSkillId || activeSkill);
  const activeOutlineLoading = Boolean(
    activeDocument?.filePath
      && (!activeDocument.contentLoaded || documentLoadingPaths[activeDocument.filePath]),
  );
  const activeAiFlavorAnalysis = aiFlavorAnalysis
    && aiFlavorAnalysis.chapterNumber === selectedChapter
    && aiFlavorAnalysis.sourceText === activeChapterDraft
    ? aiFlavorAnalysis
    : null;
  const activeAiFlavorHits = activeAiFlavorAnalysis?.hits || [];
  const activeAiFlavorLabels = useMemo(
    () => Array.from(new Set(activeAiFlavorHits.map((hit) => hit.label)))
      .slice(0, 3)
      .join('、'),
    [activeAiFlavorHits],
  );
  const aiFlavorNovelParagraphs = useMemo(
    () => activeNovelParagraphs.filter((paragraph) => activeAiFlavorAnalysis
      ? aiFlavorHitRanges(
        paragraph.text,
        activeAiFlavorHits,
        paragraph.start,
        activeChapterBodyStart,
      ).length > 0
      : countAiFlavorMatches(paragraph.text, aiFlavorWordList) > 0),
    [
      activeAiFlavorAnalysis,
      activeAiFlavorHits,
      activeChapterBodyStart,
      activeNovelParagraphs,
      aiFlavorWordList,
    ],
  );
  const sourceDocumentSignature = initialDocuments
    .map((document) => (
      `${document.filePath}:${document.version ?? ''}:${document.contentLoaded ? document.contentMarkdown.length : 'pending'}`
    ))
    .join('|');

  useEffect(() => {
    if (generating || rewritingOutline || savingOutline || editingOutline) return;
    setDocuments(initialDocuments);
  }, [editingOutline, generating, initialDocuments, rewritingOutline, savingOutline, sourceDocumentSignature]);

  useEffect(() => {
    const currentProject = useProjectStore.getState().project;
    const novelDocument = currentProject?.id === project.id
      ? currentProject.markdownDocuments?.find((document) => document.kind === 'novel')
      : undefined;
    if (!sourceNovelDocumentId) {
      setNovelLoading(false);
      return;
    }
    if (largeNovelMode) {
      setNovelLoading(false);
      const windowLoadKey = `${project.id}:window`;
      if (novelLoadAttemptedRef.current === windowLoadKey) return;
      novelLoadAttemptedRef.current = windowLoadKey;
      void loadNovelWindow(0);
      return;
    }
    const novelBodyLoaded = typeof sourceProject.novel === 'string'
      || typeof novelDocument?.contentMarkdown === 'string'
      || Boolean(sourceNovel.trim());
    if (novelBodyLoaded) {
      setNovelLoading(false);
      return;
    }
    if (novelLoadAttemptedRef.current === project.id) return;
    novelLoadAttemptedRef.current = project.id;
    let active = true;
    setNovelLoading(true);
    void loadProjectDocumentContent(project.id, { kind: 'novel' })
      .catch((cause) => {
        if (active) {
          setDocumentLoadError(readableError(cause, '正文加载失败，请稍后重试'));
        }
      })
      .finally(() => {
        if (active) setNovelLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    largeNovelMode,
    loadNovelWindow,
    loadProjectDocumentContent,
    project.id,
    sourceNovel,
    sourceNovelDocumentId,
    sourceProject.novel,
  ]);

  useEffect(() => {
    if (!outlinePanelOpen || outlinePanelView !== 'detailed') return;
    const targetDocument = activeDocument?.hasContent ? activeDocument : undefined;
    const path = targetDocument?.filePath;
    if (!path || targetDocument.contentLoaded) return;
    void ensureMarkdownFile(path);
  }, [
    activeDocument,
    documents,
    ensureMarkdownFile,
    outlinePanelOpen,
    outlinePanelView,
    selectedChapter,
  ]);

  useEffect(() => {
    if (!outlinePanelOpen || outlinePanelView !== 'settings') return;
    if (settingFiles.length === 0) return;
    const target = settingFiles.find((file) => file.filePath === selectedSettingPath)
      || settingFiles[0];
    if (!target || target.contentLoaded) return;
    void ensureMarkdownFile(target.filePath);
  }, [ensureMarkdownFile, outlinePanelOpen, outlinePanelView, selectedSettingPath, settingFiles]);

  // Load the project's active skill metadata so the Skill tab can greet the
  // writer with the right default before they pick anything.
  useEffect(() => {
    if (!projectSkillId) {
      setActiveSkill(null);
      return;
    }
    let cancelled = false;
    api.getSkill(projectSkillId).then((response) => {
      if (cancelled) return;
      const data = response && response.code === 0 ? response.data : null;
      const skill = data && typeof data === 'object' && typeof (data as Record<string, unknown>).name === 'string'
        ? data as Skill
        : null;
      setActiveSkill(skill);
    }).catch(() => {
      if (!cancelled) setActiveSkill(null);
    });
    return () => {
      cancelled = true;
    };
  }, [projectSkillId]);

  useEffect(() => {
    if (novelDraftDirtyRef.current || savingNovel) return;
    const nextNovel = sourceNovel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    novelPersistedRef.current = nextNovel;
    setNovelText((current) => current === nextNovel ? current : nextNovel);
  }, [savingNovel, sourceNovel, sourceProject.id]);

  useEffect(() => {
    if (!outlineDraftDirtyRef.current) {
      setOutlineDraft(markdownToPlainEditorText(chapterBody(selectedContent)));
    }
  }, [selectedContent]);

  useEffect(() => {
    const filePath = activeSettingFile?.filePath || '';
    if (settingDraftDirtyRef.current && settingDraftPathRef.current === filePath) return;
    settingDraftPathRef.current = filePath;
    settingDraftDirtyRef.current = false;
    setSettingDraft(filePath
      ? markdownToPlainEditorText(splitDocumentHeading(activeSettingFile?.contentMarkdown || '').body)
      : '');
    setSettingSaveError('');
  }, [activeSettingFile?.contentMarkdown, activeSettingFile?.filePath]);

  useEffect(() => {
    let active = true;
    void api.get<ProviderConfigData>(
      `/comic/v2/projects/${project.id}/provider-config?agent_type=novel`,
    ).then((res) => {
      if (!active || (res.code !== 0 && res.ok !== true) || !res.data) return;
      const text = res.data.text;
      const outlineTask = res.data.tasks?.detailed_outline_generation;
      const novelTask = res.data.tasks?.novel_generation;
      const models = [...new Set([
        ...(text?.model_options || []),
        ...(text?.selected_models || []),
        ...(outlineTask?.model_options || []),
        ...(outlineTask?.selected_models || []),
        ...(outlineTask?.model_name ? [outlineTask.model_name] : []),
        ...(novelTask?.model_options || []),
        ...(novelTask?.selected_models || []),
        ...(novelTask?.model_name ? [novelTask.model_name] : []),
      ])];
      setDetailedOutlineModels(models);
      // Keep the ordered server-side fallback queue active until the user
      // deliberately chooses a model in the picker.
      setDetailedOutlineModel('');
    }).catch(() => {
      // The server-side task default remains usable if config loading fails.
    });
    return () => {
      active = false;
    };
  }, [project.id]);

  const syncProjectDocument = (nextDocuments: OutlineDocument[]) => {
    const current = useProjectStore.getState().project;
    if (!current || current.id !== project.id) return;
    useProjectStore.getState().setProject({
      ...current,
      markdownFiles: [
        ...(current.markdownFiles || []).filter((file) => file.kind !== 'detailed_outline'),
        ...nextDocuments.map((document) => ({
          id: document.filePath,
          projectId: project.id,
          filePath: document.filePath,
          kind: 'detailed_outline',
          title: document.filePath,
          contentMarkdown: document.contentMarkdown,
          hasContent: document.hasContent,
          contentLength: document.contentLength,
          derivedJson: document.derivedJson,
          version: document.version,
          status: document.status,
        })),
      ],
    });
  };

  const generateChapter = async (chapterNumber: number, instructionOverride?: string): Promise<boolean> => {
    if (generating) return false;
    if (novelDraftDirtyRef.current || novelSavePromiseRef.current) {
      const saved = await flushNovelSave();
      if (!saved) return false;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const instruction = instructionOverride?.trim() || '';
    setNextChapter(chapterNumber);
    setSelectedChapter(chapterNumber);
    setTitleDraft('');
    setOutlineTitleDraft('');
    outlineTitleDirtyRef.current = false;
    setStreamedContent('');
    setError('');
    setDirectOutlineEditError('');
    setDirectOutlineEditSuccess('');
    setGenerating(true);

    let succeeded = false;
    try {
      for await (const event of streamDetailedOutlineChapter(project.id, {
        chapterNumber,
        instruction,
        model: isLocalRuntime ? detailedOutlineModel || undefined : undefined,
        signal: controller.signal,
      })) {
        if (event.type === 'chunk') {
          setStreamedContent((current) => current + event.content);
        } else if (event.type === 'done') {
          // The backend merges the generated chapter with the complete file.
          // Reload that file before updating local state so a metadata-only
          // document row cannot replace the full file with one chapter.
          await ensureMarkdownFile(event.file.path);
          const refreshedProject = useProjectStore.getState().project;
          const refreshedDocument = refreshedProject?.id === project.id
            ? documentList(refreshedProject).find(
              (document) => document.filePath === event.file.path,
            )
            : undefined;
          if (!refreshedDocument?.contentLoaded) {
            throw new Error('细纲已保存，但保存后的文件内容加载失败');
          }
          setDocuments((current) => {
            const next = [
              ...current.filter((document) => document.filePath !== refreshedDocument.filePath),
              {
                ...refreshedDocument,
                version: event.file.version,
                status: event.file.status,
              },
            ].sort((left, right) => left.filePath.localeCompare(right.filePath));
            syncProjectDocument(next);
            return next;
          });
          setNextChapter(chapterNumber + 1);
          succeeded = true;
        } else if (event.type === 'error') {
          throw new Error(event.content || '细纲生成失败');
        }
      }
    } catch (cause) {
      if ((cause as Error)?.name !== 'AbortError') {
        setError(readableError(cause, '细纲生成失败'));
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
    return succeeded;
  };

  const [titleDraft, setTitleDraft] = useState('');
  const [outlineTitleDraft, setOutlineTitleDraft] = useState('');

  /** Save the current chapter heading without rebuilding neighbouring chapters. */
  const commitTitleEdit = async (): Promise<void> => {
    const nextTitle = titleDraft.trim();
    const normalized = novelText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    const range = immersiveNovelRanges(normalized).find(
      (item, index) => (item.number ?? index + 1) === selectedChapter,
    );
    if (!range) {
      const nextNovel = writeNovelChapter(
        novelText,
        selectedChapter,
        nextTitle,
        activeChapterDraft,
      );
      if (nextNovel !== normalized) {
        setNovelText(nextNovel);
        scheduleNovelSave(nextNovel);
      }
      return;
    }

    const nextNovel = writeNovelChapter(
      novelText,
      selectedChapter,
      nextTitle,
      activeChapterDraft,
    );
    if (nextNovel === normalized) return;

    setNovelText(nextNovel);
    scheduleNovelSave(nextNovel);
  };

  const requestClose = () => {
    if (
      novelDraftDirtyRef.current
      || novelSavePromiseRef.current
      || outlineDraftDirtyRef.current
      || outlineTitleDirtyRef.current
      || settingDraftDirtyRef.current
      || savingSetting
    ) {
      void flushNovelSave()
        .then((saved) => (saved ? saveOutlineDraft() : false))
        .then((saved) => (saved ? saveSettingDraft() : false))
        .then((saved) => {
          if (saved) onClose();
        });
      return;
    }
    onClose();
  };
  requestCloseRef.current = requestClose;

  useEffect(() => {
    if (
      !novelDraftDirtyRef.current
      && !outlineDraftDirtyRef.current
      && !outlineTitleDirtyRef.current
      && !settingDraftDirtyRef.current
    ) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [novelText]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Close the innermost layer first so a popover never dismisses the
      // whole workbench by accident.
      if (assistantOpen) {
        setAssistantOpen(false);
        return;
      }
      if (rulesDrawerOpen) {
        setRulesDrawerOpen(false);
        return;
      }
      if (outlinePanelOpen) {
        setOutlinePanelOpen(false);
        return;
      }
      requestCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      abortRef.current?.abort();
      rewriteAbortRef.current?.abort();
      outlineRewriteAbortRef.current?.abort();
      novelConversionAbortRef.current?.abort();
    };
  }, [assistantOpen, onClose, outlinePanelOpen, rulesDrawerOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(`fangxinjuhui:ai-flavor-rules:${project.id}`, aiFlavorRules);
    } catch {
      // Rule persistence is optional in private browsing contexts.
    }
  }, [aiFlavorRules, project.id]);

  useEffect(() => {
    try {
      localStorage.setItem(`fangxinjuhui:ai-flavor-words:${project.id}`, aiFlavorWords);
    } catch {
      // Word-list persistence is optional in private browsing contexts.
    }
  }, [aiFlavorWords, project.id]);

  const syncNovel = (nextNovel: string) => {
    const current = useProjectStore.getState().project;
    if (current?.id === project.id) {
      useProjectStore.getState().setProject({
        ...current,
        novel: nextNovel,
        markdownDocuments: (current.markdownDocuments || []).map((document) => (
          document.kind === 'novel'
            ? { ...document, contentMarkdown: nextNovel, contentLength: nextNovel.length }
            : document
        )),
      });
    }
    useProjectStore.getState().setProjects(
      useProjectStore.getState().projects.map((item) => (
        item.id === project.id
          ? {
              ...item,
              novel: nextNovel,
              markdownDocuments: (item.markdownDocuments || []).map((document) => (
                document.kind === 'novel'
                  ? { ...document, contentMarkdown: nextNovel, contentLength: nextNovel.length }
                  : document
              )),
            }
          : item
      )),
    );
  };

  const flushNovelSave = async (): Promise<boolean> => {
    if (novelSavePromiseRef.current) return novelSavePromiseRef.current;

    const savePromise = (async () => {
      if (novelSaveTimerRef.current) {
        clearTimeout(novelSaveTimerRef.current);
        novelSaveTimerRef.current = null;
      }
      if (novelSaveQueuedRef.current === null) {
        novelDraftDirtyRef.current = false;
        return true;
      }

      manualSaveInFlightRef.current = true;
      setSavingNovel(true);
      setManualSaveError('');
      try {
        while (novelSaveQueuedRef.current !== null) {
          const nextNovel = novelSaveQueuedRef.current;
          const response = await api.updateNovel(project.id, nextNovel, { splitChapters: true });
          if (response.code !== 0) {
            throw new Error(readableError(response.message, '正文保存失败'));
          }
          novelSaveQueuedRef.current = null;
          novelPersistedRef.current = nextNovel;
          syncNovel(nextNovel);
        }
        novelDraftDirtyRef.current = false;
        return true;
      } catch (cause) {
        setManualSaveError(readableError(cause, '正文保存失败'));
        return false;
      } finally {
        manualSaveInFlightRef.current = false;
        setSavingNovel(false);
      }
    })();

    novelSavePromiseRef.current = savePromise;
    try {
      return await savePromise;
    } finally {
      if (novelSavePromiseRef.current === savePromise) {
        novelSavePromiseRef.current = null;
      }
    }
  };

  const scheduleNovelSave = (nextNovel: string) => {
    const normalized = nextNovel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    if (novelSaveTimerRef.current) clearTimeout(novelSaveTimerRef.current);

    // Tiptap can emit one empty update while mounting an empty document. Do
    // not turn that no-op into a request the API must reject.
    if (normalized === novelPersistedRef.current) {
      novelSaveQueuedRef.current = null;
      novelDraftDirtyRef.current = false;
      setManualSaveError('');
      return;
    }

    novelSaveQueuedRef.current = normalized;
    novelDraftDirtyRef.current = true;
    setManualSaveError('');
    novelSaveTimerRef.current = setTimeout(() => {
      novelSaveTimerRef.current = null;
      void flushNovelSave();
    }, 800);
  };

  const handleManuscriptChange = (nextDraft: string) => {
    const nextNovel = writeNovelChapter(
      novelText,
      selectedChapter,
      titleDraft,
      nextDraft,
    );
    setNovelText(nextNovel);
    scheduleNovelSave(nextNovel);
  };

  const stopNovelConversion = () => {
    novelConversionAbortRef.current?.abort();
  };

  const startNovelConversion = async () => {
    if (convertingNovel) return;
    if (novelDraftDirtyRef.current || novelSavePromiseRef.current) {
      const saved = await flushNovelSave();
      if (!saved) return;
    }
    if (allDetailedChapters.length === 0) {
      setNovelConversionError('暂无可转换细纲');
      return;
    }

    novelConversionAbortRef.current?.abort();
    const controller = new AbortController();
    novelConversionAbortRef.current = controller;
    setNovelConversionError('');
    setNovelConversionProgress({
      completed: 0,
      total: 0,
      skipped: 0,
      generated: 0,
      status: 'running',
    });
    setConvertingNovel(true);

    try {
      const chapterStart = allDetailedChapters[0]?.number;
      const chapterEnd = allDetailedChapters[allDetailedChapters.length - 1]?.number;
      if (!chapterStart || !chapterEnd) {
        throw new Error('当前没有可转换的细纲章节');
      }
      const chapterCount = chapterEnd - chapterStart + 1;
      if (
        chapterCount !== allDetailedChapters.length
        || allDetailedChapters.some(
          (chapter, index) => chapter.number !== chapterStart + index,
        )
      ) {
        throw new Error('章节不连续，无法批量转正文');
      }
      for await (const event of streamDetailedOutlineToNovel(project.id, {
        chapterStart,
        chapterEnd,
        chapterCount,
        model: isLocalRuntime ? detailedOutlineModel || undefined : undefined,
        signal: controller.signal,
      })) {
        if (event.type === 'meta') {
          setNovelConversionProgress({
            completed: 0,
            total: event.total,
            skipped: event.skipped,
            generated: 0,
            status: 'running',
          });
        } else if (event.type === 'chapter_start') {
          setNovelConversionProgress((current) => ({
            chapterNumber: event.chapter_number,
            completed: current?.completed || 0,
            total: current?.total || 0,
            skipped: current?.skipped || 0,
            generated: current?.generated || 0,
            status: 'running',
          }));
        } else if (event.type === 'chapter_done') {
          setNovelText(event.novel);
          syncNovel(event.novel);
          novelPersistedRef.current = event.novel;
          novelSaveQueuedRef.current = null;
          novelDraftDirtyRef.current = false;
          setNovelConversionProgress((current) => ({
            chapterNumber: event.chapter_number,
            completed: event.generated,
            total: event.total,
            skipped: current?.skipped || 0,
            generated: event.generated,
            status: 'running',
          }));
        } else if (event.type === 'done') {
          setNovelText(event.novel);
          syncNovel(event.novel);
          novelPersistedRef.current = event.novel;
          novelSaveQueuedRef.current = null;
          novelDraftDirtyRef.current = false;
          setNovelConversionProgress((current) => ({
            completed: event.generated,
            total: current?.total || event.generated,
            skipped: event.skipped,
            generated: event.generated,
            status: 'completed',
          }));
        } else if (event.type === 'error') {
          throw new Error(event.content || '正文转换失败');
        }
      }
    } catch (cause) {
      if ((cause as Error)?.name !== 'AbortError') {
        setNovelConversionError(readableError(cause, '正文转换失败'));
      } else {
        setNovelConversionProgress((current) => (
          current ? { ...current, chapterNumber: undefined, status: 'stopped' } : current
        ));
      }
    } finally {
      setConvertingNovel(false);
      novelConversionAbortRef.current = null;
    }
  };

  const saveOutlineDraft = async (): Promise<boolean> => {
    if (savingOutline || generating) return false;
    const outlineDirty = outlineDraftDirtyRef.current || outlineTitleDirtyRef.current;
    if (!outlineDirty) return true;
    if (!outlineDraft.trim() && !outlineTitleDraft.trim()) return false;
    setSavingOutline(true);
    setManualSaveError('');
    const heading = detailedOutlineHeading(selectedContent, selectedChapter, outlineTitleDraft);
    const content = `${heading}\n\n${outlineDraft.trim()}`;
    const nextDocument = replaceChapterInDocument(activeDocument, selectedChapter, content);

    try {
      const response = await updateDetailedOutlineFile(project.id, {
        filePath: nextDocument.filePath,
        content: nextDocument.contentMarkdown,
        expectedVersion: activeDocument.version,
      });
      if (response.code !== 0 || !response.data) {
        throw new Error(readableError(response.message, '细纲保存失败'));
      }
      const saved = response.data;
      const nextDocuments = documents
        .filter((document) => document.filePath !== saved.path)
        .concat({
          ...nextDocument,
          contentMarkdown: saved.content,
          version: saved.version,
          status: saved.status,
        })
        .sort((left, right) => left.filePath.localeCompare(right.filePath));
      setDocuments(nextDocuments);
      syncProjectDocument(nextDocuments);
      outlineDraftDirtyRef.current = false;
      outlineTitleDirtyRef.current = false;
      setEditingOutline(false);
      return true;
    } catch (cause) {
      setManualSaveError(readableError(cause, '细纲保存失败'));
      return false;
    } finally {
      setSavingOutline(false);
    }
  };

  const saveSettingDraft = async (): Promise<boolean> => {
    const filePath = settingDraftPathRef.current || activeSettingFile?.filePath || '';
    if (!filePath || savingSetting || !settingDraftDirtyRef.current) return true;

    setSavingSetting(true);
    setSettingSaveError('');
    try {
      const file = settingFiles.find((item) => item.filePath === filePath);
      const response = await api.updateProjectMarkdownFile(project.id, filePath, {
        content: composeDocumentContent(file?.contentMarkdown || '', settingDraft),
        expectedVersion: file?.version,
      });
      if (response.code !== 0) {
        throw new Error(readableError(response.message, '设定集保存失败'));
      }
      await loadProjectDocumentContent(project.id, { filePath });
      settingDraftDirtyRef.current = false;
      return true;
    } catch (cause) {
      setSettingSaveError(readableError(cause, '设定集保存失败'));
      return false;
    } finally {
      setSavingSetting(false);
    }
  };

  const selectSettingFile = (filePath: string) => {
    if (filePath === activeSettingFile?.filePath) return;
    if (settingDraftDirtyRef.current) {
      void saveSettingDraft().then((saved) => {
        if (saved) setSelectedSettingPath(filePath);
      });
      return;
    }
    setSelectedSettingPath(filePath);
  };

  const editOutlineByInstruction = async (instructionOverride?: string): Promise<boolean> => {
    const instruction = (instructionOverride ?? directOutlineInstruction).trim();
    if (
      directOutlineEditBusy
      || generating
      || convertingNovel
      || !activeDocument
      || !instruction
    ) {
      if (!instruction) {
        setDirectOutlineEditError('请输入修改要求');
      }
      return false;
    }

    setDirectOutlineEditBusy(true);
    setDirectOutlineEditError('');
    setDirectOutlineEditSuccess('');
    try {
      const result = await editOutline(project.id, {
        kind: 'detailed_outline',
        filePath: activeDocument.filePath,
        expectedVersion: activeDocument.version,
        instruction,
      });
      const savedPath = result.path || activeDocument.filePath;
      setDocuments((current) => {
        const next = current
          .map((document) => (
            document.filePath === savedPath
              ? {
                  ...document,
                  contentMarkdown: result.content,
                  version: result.version,
                  status: result.status,
                }
              : document
          ))
          .sort((left, right) => left.filePath.localeCompare(right.filePath));
        syncProjectDocument(next);
        return next;
      });
      setDirectOutlineInstruction('');
      setDirectOutlineEditSuccess(
        result.applied_count
          ? `AI 已完成 ${result.applied_count} 处局部修改，其他内容保持不变`
          : 'AI 没有找到安全的修改位置，原文未变',
      );
      return true;
    } catch (cause) {
      setDirectOutlineEditError(readableError(cause, 'AI 局部编辑失败'));
      return false;
    } finally {
      setDirectOutlineEditBusy(false);
    }
  };


  const toggleParagraph = (paragraphId: string) => {
    setSelectedParagraphIds((current) => (
      current.includes(paragraphId)
        ? current.filter((id) => id !== paragraphId)
        : [...current, paragraphId]
    ));
    setRewriteError('');
  };

  const toggleSelectCurrentChapter = () => {
    const activeIds = activeNovelParagraphs.map((paragraph) => paragraph.id);
    const allSelected = activeIds.length > 0 && activeIds.every((id) => selectedParagraphIds.includes(id));
    setSelectedParagraphIds((current) => (
      allSelected
        ? current.filter((id) => !activeIds.includes(id))
        : Array.from(new Set([...current, ...activeIds]))
    ));
    setRewriteError('');
  };

  const toggleOutlineSegment = (segment: DetailedOutlineRewriteSegment) => {
    setSelectedOutlineSegments((current) => (
      current.some((item) => item.id === segment.id)
        ? current.filter((item) => item.id !== segment.id)
        : [...current, segment]
    ));
    setOutlineRewriteError('');
  };

  const clearOutlineSelection = () => {
    setSelectedOutlineSegments([]);
    setOutlineRewriteStreamedContent({});
    setOutlineRewriteError('');
    window.getSelection()?.removeAllRanges();
  };

  const scanCurrentChapterAiFlavor = async () => {
    if (
      aiFlavorAnalyzing
      || rewriting
      || convertingNovel
      || largeNovelMode
      || !activeChapterDraft.trim()
    ) {
      return;
    }

    setAiFlavorAnalyzing(true);
    setAiFlavorError('');
    try {
      const response = await analyzeNovelAiFlavor(
        project.id,
        activeChapterDraft,
        selectedChapter,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || 'AI 味扫描失败');
      }
      setAiFlavorAnalysis({
        ...response.data,
        chapterNumber: selectedChapter,
        sourceText: activeChapterDraft,
      });
      setAutoHighlightAiFlavor(true);
      setParagraphSelectionEnabled(true);
      setSelectedParagraphIds([]);
      setRewriteError('');
    } catch (cause) {
      setAiFlavorError(readableError(cause, 'AI 味扫描失败'));
    } finally {
      setAiFlavorAnalyzing(false);
    }
  };

  const toggleAutoHighlightAiFlavor = () => {
    setAutoHighlightAiFlavor((current) => !current);
    setRewriteError('');
    setOutlineRewriteError('');
  };

  const selectAiFlavorNovelParagraphs = () => {
    if (aiFlavorNovelParagraphs.length === 0) return;
    const matchedIds = aiFlavorNovelParagraphs.map((paragraph) => paragraph.id);
    const allMatchedSelected = matchedIds.every((id) => selectedParagraphIds.includes(id));
    setSelectedParagraphIds((current) => (
      allMatchedSelected
        ? current.filter((id) => !matchedIds.includes(id))
        : Array.from(new Set([...current, ...matchedIds]))
    ));
    setRewriteError('');
  };

  const toggleAllOutlineSegments = () => {
    const allSelected = allDetailedParagraphs.length > 0
      && allDetailedParagraphs.every((segment) => selectedOutlineSegments.some((item) => item.id === segment.id));
    setSelectedOutlineSegments(allSelected ? [] : allDetailedParagraphs);
    setOutlineRewriteError('');
  };

  const toggleOutlineSelectionMode = (mode: 'drag' | 'list') => {
    if (outlineDraftDirtyRef.current || outlineTitleDirtyRef.current) void saveOutlineDraft();
    setEditingOutline(false);
    setOutlineSelectionMode((current) => (current === mode ? 'none' : mode));
    window.getSelection()?.removeAllRanges();
    if (mode === 'list' && outlineSelectionMode !== 'list') {
      void ensureAllDetailedFiles();
    }
  };

  const handleOutlineTextMouseUp = () => {
    if (
      outlineSelectionMode !== 'drag'
      || generating
      || rewritingOutline
      || activeDisplayParagraphs.length === 0
    ) {
      return;
    }
    const root = outlineTextRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) return;
    if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;

    const range = selection.getRangeAt(0);
    const displayStart = textOffsetWithinElement(root, range.startContainer, range.startOffset);
    const displayEnd = textOffsetWithinElement(root, range.endContainer, range.endOffset);
    const startParagraph = activeDisplayParagraphs.find(
      (paragraph) => displayStart >= paragraph.displayStart && displayStart <= paragraph.displayEnd,
    );
    const endParagraph = activeDisplayParagraphs.find(
      (paragraph) => displayEnd >= paragraph.displayStart && displayEnd <= paragraph.displayEnd,
    );
    if (!startParagraph || !endParagraph || startParagraph.filePath !== endParagraph.filePath) return;

    const sourceDocument = documents.find((document) => document.filePath === startParagraph.filePath);
    if (!sourceDocument) return;
    let start = startParagraph.start + Math.max(0, displayStart - startParagraph.displayStart);
    let end = endParagraph.start + Math.max(0, displayEnd - endParagraph.displayStart);
    while (start < end && /\s/.test(sourceDocument.contentMarkdown[start])) start += 1;
    while (end > start && /\s/.test(sourceDocument.contentMarkdown[end - 1])) end -= 1;
    if (end <= start) return;

    const text = sourceDocument.contentMarkdown.slice(start, end);
    const id = `outline-selection-${startParagraph.filePath}-${start}-${end}`;
    setSelectedOutlineSegments((current) => (
      current.some((item) => item.id === id)
        ? current
        : [...current, {
          id,
          filePath: startParagraph.filePath,
          chapterNumber: startParagraph.chapterNumber,
          start,
          end,
          text,
          beforeText: sourceDocument.contentMarkdown.slice(
            Math.max(0, start - OUTLINE_CONTEXT_CHARS),
            start,
          ),
          afterText: sourceDocument.contentMarkdown.slice(
            end,
            Math.min(sourceDocument.contentMarkdown.length, end + OUTLINE_CONTEXT_CHARS),
          ),
        }]
    ));
    setOutlineRewriteError('');
  };

  const rewriteSelectedOutlineSegments = async (instructionOverride?: string) => {
    if (rewritingOutline || selectedOutlineSegments.length === 0) return;
    if (!aiFlavorRules.trim()) {
      setOutlineRewriteError('请设置去 AI 味规则');
      return;
    }

    outlineRewriteAbortRef.current?.abort();
    const controller = new AbortController();
    outlineRewriteAbortRef.current = controller;
    setOutlineRewriteStreamedContent({});
    setOutlineRewriteError('');
    setRewritingOutline(true);

    try {
      for await (const event of streamDetailedOutlineRewriteSegments(project.id, {
        segments: selectedOutlineSegments,
        rules: aiFlavorRules,
        instruction: instructionOverride ?? directOutlineInstruction,
        model: isLocalRuntime ? detailedOutlineModel || undefined : undefined,
        signal: controller.signal,
      })) {
        if (event.type === 'chunk') {
          setOutlineRewriteStreamedContent((current) => ({
            ...current,
            [event.segment_id]: `${current[event.segment_id] || ''}${event.content}`,
          }));
        } else if (event.type === 'done') {
          setDocuments((current) => {
            const next = current.map((document) => {
              const updated = event.files.find((file) => file.path === document.filePath);
              return updated
                ? { ...document, contentMarkdown: updated.content, version: updated.version, status: updated.status }
                : document;
            });
            syncProjectDocument(next);
            return next;
          });
          setSelectedOutlineSegments([]);
          setOutlineRewriteStreamedContent({});
        } else if (event.type === 'error') {
          throw new Error(event.content || '细纲重写失败');
        }
      }
    } catch (cause) {
      if ((cause as Error)?.name !== 'AbortError') {
        setOutlineRewriteError(readableError(cause, '细纲重写失败'));
      }
    } finally {
      setRewritingOutline(false);
    }
  };

  const rewriteSelectedParagraphs = async (instructionOverride?: string): Promise<boolean> => {
    if (rewriting || selectedParagraphs.length === 0) return false;
    if (novelDraftDirtyRef.current || novelSavePromiseRef.current) {
      const saved = await flushNovelSave();
      if (!saved) return false;
    }
    const instruction = (instructionOverride ?? directOutlineInstruction).trim();
    const rules = [
      aiFlavorRules.trim(),
      instruction ? `本次补充要求：${instruction}` : '',
    ].filter(Boolean).join('\n\n');
    if (!rules) {
      setRewriteError('请设置去 AI 味规则');
      return false;
    }

    rewriteAbortRef.current?.abort();
    const controller = new AbortController();
    rewriteAbortRef.current = controller;
    setRewriteStreamedContent({});
    setRewriteError('');
    setRewriting(true);

    try {
      for await (const event of streamNovelRewriteSegments(project.id, {
        segments: selectedParagraphs,
        rules,
        model: isLocalRuntime ? detailedOutlineModel || undefined : undefined,
        signal: controller.signal,
      })) {
        if (event.type === 'chunk') {
          setRewriteStreamedContent((current) => ({
            ...current,
            [event.segment_id]: `${current[event.segment_id] || ''}${event.content}`,
          }));
        } else if (event.type === 'done') {
          setNovelText(event.novel);
          setSelectedParagraphIds([]);
          setRewriteStreamedContent({});
          novelPersistedRef.current = event.novel;
          novelSaveQueuedRef.current = null;
          novelDraftDirtyRef.current = false;
          syncNovel(event.novel);
          return true;
        } else if (event.type === 'error') {
          throw new Error(event.content || '正文重写失败');
        }
      }
    } catch (cause) {
      if ((cause as Error)?.name !== 'AbortError') {
        setRewriteError(readableError(cause, '正文重写失败'));
      }
      return false;
    } finally {
      setRewriting(false);
    }
    return false;
  };

  const handleComposerSubmit = async () => {
    const instruction = directOutlineInstruction.trim();
    if (!instruction || composerBusy) return;
    const succeeded = composerTarget === 'novel'
      ? await rewriteSelectedParagraphs(instruction)
      : activeDocument
        ? await editOutlineByInstruction(instruction)
        : await generateChapter(selectedChapter, instruction);
    if (succeeded) {
      setDirectOutlineInstruction('');
    }
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !composerComposingRef.current) {
      event.preventDefault();
      void handleComposerSubmit();
    }
  };

  const chapters = useMemo(() => {
    const chapterNumbers = new Set([
      ...allDetailedNumbers,
      ...novelChapters.map((chapter) => chapter.number),
      nextChapter,
    ]);
    return [...chapterNumbers].sort((left, right) => left - right);
  }, [allDetailedNumbers, nextChapter, novelChapters]);

  // Sidebar index: enough per chapter to read the shape of the book at a
  // glance — title, length, whether prose/outline exist.
  const chapterIndex = useMemo(() => {
    const novelByNumber = new Map<number, { title: string; chars: number }>();
    immersiveNovelRanges(novelText).forEach((chapter, index) => {
      const number = chapter.number ?? index + 1;
      novelByNumber.set(number, {
        title: chapter.explicit ? stripChapterTitleLabel(chapter.title) : '',
        chars: chapter.content.replace(/\s/g, '').length,
      });
    });
    return chapters.map((number) => {
      const novel = novelByNumber.get(number);
      return {
        number,
        title: novel?.title || '',
        summary: novel?.title || '',
        chars: novel?.chars ?? 0,
        hasNovel: Boolean(novel),
        hasOutline: allDetailedNumbers.has(number),
      };
    });
  }, [allDetailedNumbers, chapters, novelText]);
  const visibleChapterIndex = useMemo(() => {
    const query = chapterQuery.trim().toLocaleLowerCase();
    const novelChapterIndex = chapterIndex.filter((entry) => entry.hasNovel);
    if (!query) return novelChapterIndex;
    return novelChapterIndex.filter((entry) => (
      [
        entry.number,
        String(entry.number).padStart(3, '0'),
        `第${String(entry.number).padStart(3, '0')}章`,
        entry.title,
        entry.summary,
      ].join(' ').toLocaleLowerCase().includes(query)
    ));
  }, [chapterIndex, chapterQuery]);
  const activeChapterMeta = chapterIndex.find((entry) => entry.number === selectedChapter);
  const outlineSections = useMemo(() => {
    const chaptersByNumber = new Map(
      allDetailedChapters.map((chapter) => [chapter.number, chapter]),
    );
    const paragraphsByNumber = new Map<number, DetailedOutlineRewriteSegment[]>();
    allDetailedParagraphs.forEach((paragraph) => {
      const current = paragraphsByNumber.get(paragraph.chapterNumber) || [];
      current.push(paragraph);
      paragraphsByNumber.set(paragraph.chapterNumber, current);
    });

    return chapters.map((number) => {
      const meta = chapterIndex.find((entry) => entry.number === number);
      const chapter = chaptersByNumber.get(number);
      return {
        number,
        title: detailedOutlineHeadingTitle(chapter?.content) || meta?.title || '未命名章节',
        content: chapter?.content || '',
        paragraphs: paragraphsByNumber.get(number) || [],
        hasOutline: allDetailedNumbers.has(number),
      };
    });
  }, [allDetailedChapters, allDetailedNumbers, allDetailedParagraphs, chapterIndex, chapters]);
  const activeOutlineTitle = outlineSections.find(
    (section) => section.number === selectedChapter,
  )?.title || '';
  const totalNovelChars = useMemo(
    () => chapterIndex.reduce((total, entry) => total + entry.chars, 0),
    [chapterIndex],
  );
  const composerBusy = directOutlineEditBusy
    || rewritingOutline
    || rewriting
    || aiFlavorAnalyzing
    || generating
    || convertingNovel
    || savingOutline
    || savingNovel;

  useEffect(() => {
    if (initialSelectionResolvedRef.current || novelDraftDirtyRef.current || !novelText.trim()) return;
    const firstChapter = firstNovelChapterNumber(novelText);
    if (firstChapter === undefined) return;
    const selectedRange = immersiveNovelRanges(novelText).find(
      (item, index) => (item.number ?? index + 1) === selectedChapter,
    );
    if (!selectedRange || (!selectedRange.explicit && !selectedRange.content.trim())) {
      setSelectedChapter(firstChapter);
      setTitleDraft('');
    }
    initialSelectionResolvedRef.current = true;
  }, [novelText, selectedChapter]);

  useEffect(() => {
    if (novelDraftDirtyRef.current) return;
    const nextTitle = activeChapterMeta?.title || '';
    setTitleDraft((current) => current === nextTitle ? current : nextTitle);
  }, [activeChapterMeta?.title, selectedChapter]);

  useEffect(() => {
    if (paragraphSelectionEnabled || activeChapterDraft.trim() || generating || convertingNovel) return;
    const frame = window.requestAnimationFrame(() => {
      manuscriptEditorRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeChapterDraft, convertingNovel, generating, paragraphSelectionEnabled]);

  useEffect(() => {
    if (outlineTitleDirtyRef.current) return;
    setOutlineTitleDraft((current) => (
      current === activeOutlineTitle ? current : activeOutlineTitle
    ));
  }, [activeOutlineTitle, selectedChapter]);

  useEffect(() => {
    if (!outlinePanelOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const body = outlineBodyRef.current;
      const section = outlineSectionRefs.current[selectedChapter];
      if (!body || !section) return;
      const offset = section.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
      body.scrollBy({ top: offset, behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [outlinePanelOpen, selectedChapter]);

  const applyChapterSelection = (chapter: number) => {
    setEditingOutline(false);
    outlineTitleDirtyRef.current = false;
    setSelectedChapter(chapter);
    setTitleDraft('');
    setOutlineTitleDraft('');
    setSelectedParagraphIds([]);
    setRewriteStreamedContent({});
    setAiFlavorError('');
    setError('');
  };

  const selectChapter = (chapter: number) => {
    if (chapter === selectedChapter) return;
    const continueSelection = () => {
      if (!outlineDraftDirtyRef.current && !outlineTitleDirtyRef.current) {
        applyChapterSelection(chapter);
        return;
      }
      void saveOutlineDraft().then((saved) => {
        if (saved) applyChapterSelection(chapter);
      });
    };
    if (novelDraftDirtyRef.current || novelSavePromiseRef.current) {
      void flushNovelSave().then((saved) => {
        if (saved) continueSelection();
      });
      return;
    }
    continueSelection();
  };

  const openWorkspace = (view: WorkspaceView) => {
    setWorkspaceView(view);
    if (view === 'settings' || view === 'skill') {
      setAssistantOpen(false);
    }
    if (view === 'outline') {
      setOutlinePanelView('detailed');
    } else if (view === 'settings') {
      setOutlinePanelView('settings');
    } else if (view === 'skill') {
      setOutlinePanelView('skill');
    }
    if (view !== 'novel') setOutlinePanelOpen(true);
  };

  return (
    <div className="detailed-outline-overlay" role="dialog" aria-modal="true" aria-label="沉浸创作工作台">
      <div className="detailed-outline-backdrop" />
      <section className="detailed-outline-shell">
        {/* Top toolbar: every capability stays visible with its label, so the
            writer never has to guess what an icon does. */}
        <header className="imm-toolbar" role="toolbar" aria-label="创作工具">
          <div className="imm-toolbar-group">
            <button type="button" className="imm-tool" onClick={requestClose} title="退出沉浸模式">
              <ArrowLeft size={16} />
              <span>退出</span>
            </button>
          </div>

          <div className="imm-toolbar-group imm-toolbar-project" aria-label="项目">
            <ProjectSelector
              projects={projectOptions.map((item) => ({
                id: item.id,
                title: item.title,
                updatedAt: item.updatedAt,
                shotCount: item.shotCount,
                status: item.status,
              }))}
              activeId={project.id}
              onSelect={(nextProjectId) => {
                void onSelectProject(nextProjectId);
              }}
              onCreateNew={() => {
                void onCreateProject();
              }}
              compact
              menuPosition="fixed"
              createLabel="新建项目"
            />
          </div>

          <div className="imm-toolbar-title" aria-label="当前作品">
            <strong>{project.title || '未命名作品'}</strong>
            <span>{chapterLabel(selectedChapter)}</span>
          </div>

          <div className="imm-toolbar-group">
            <button
              type="button"
              className={`imm-tool${workspaceView === 'novel' ? ' is-active' : ''}`}
              onClick={() => {
                openWorkspace('novel');
                setParagraphSelectionEnabled(false);
                window.requestAnimationFrame(() => manuscriptEditorRef.current?.focus());
              }}
              disabled={largeNovelMode || generating || rewritingOutline || convertingNovel}
              title="开始手写正文"
            >
              <PenLine size={16} />
              <span>写正文</span>
            </button>
            <button
              type="button"
              className={`imm-tool${workspaceView === 'outline' ? ' is-active' : ''}`}
              onClick={() => openWorkspace('outline')}
              disabled={generating || rewritingOutline || convertingNovel}
              aria-pressed={workspaceView === 'outline'}
              title="查看／编辑细纲"
            >
              <FileText size={16} />
              <span>细纲</span>
            </button>
          </div>

          {/* Writer quick actions live at the first level. They used to be
              buried inside the assistant popover, which meant opening a
              dialog just to select paragraphs or toggle highlighting. */}
          <div className="imm-toolbar-group imm-toolbar-modes">
            {workspaceView === 'novel' && (
              <>
                <button
                  type="button"
                  className={`imm-tool${activeAiFlavorAnalysis ? ' is-active' : ''}`}
                  onClick={() => void scanCurrentChapterAiFlavor()}
                  disabled={
                    aiFlavorAnalyzing
                    || largeNovelMode
                    || !activeChapterDraft.trim()
                    || rewriting
                    || convertingNovel
                  }
                  aria-busy={aiFlavorAnalyzing}
                  title="扫描本章 AI 味表达，返回可解释的命中位置"
                >
                  {aiFlavorAnalyzing
                    ? <LoaderCircle size={16} className="imm-spinner" />
                    : <ScanSearch size={16} />}
                  <span>{aiFlavorAnalyzing ? '扫描中' : '扫描 AI 味'}</span>
                </button>
                {activeAiFlavorAnalysis && (
                  <span className="imm-ai-scan-result" role="status">
                    {activeAiFlavorAnalysis.hit_count > 0
                      ? `命中 ${activeAiFlavorAnalysis.hit_count} 处${activeAiFlavorLabels ? ` · ${activeAiFlavorLabels}` : ''}`
                      : '未发现明显命中'}
                  </span>
                )}
                {aiFlavorError && (
                  <span className="imm-ai-scan-result is-error" role="alert">
                    {aiFlavorError}
                  </span>
                )}
                <button
                  type="button"
                  className={`imm-tool${paragraphSelectionEnabled ? ' is-active' : ''}`}
                  aria-pressed={paragraphSelectionEnabled}
                  onClick={() => {
                    setParagraphSelectionEnabled((current) => {
                      if (current) setSelectedParagraphIds([]);
                      return !current;
                    });
                  }}
                  disabled={activeNovelParagraphs.length === 0 || rewriting || convertingNovel}
                  title={paragraphSelectionEnabled ? '退出选取段落' : '选取段落，批量润色'}
                >
                  <ListChecks size={16} />
                  <span>{paragraphSelectionEnabled ? '退出选取' : '选取段落'}</span>
                </button>
                <button
                  type="button"
                  className={`imm-tool${autoHighlightAiFlavor ? ' is-active' : ''}`}
                  aria-pressed={autoHighlightAiFlavor}
                  onClick={toggleAutoHighlightAiFlavor}
                  disabled={rewritingOutline || convertingNovel}
                  title="标记 AI 味词汇"
                >
                  <Sparkles size={16} />
                  <span>标记词汇</span>
                </button>
                {paragraphSelectionEnabled && activeNovelParagraphs.length > 0 && (
                  <button
                    type="button"
                    className="imm-tool"
                    onClick={toggleSelectCurrentChapter}
                    disabled={composerBusy}
                    title="全选 / 取消全选本章"
                  >
                    <ListTree size={16} />
                    <span>
                      {activeNovelParagraphs.every((paragraph) => selectedParagraphIds.includes(paragraph.id))
                        ? '取消全选'
                        : '全选本章'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className={`imm-tool${rulesDrawerOpen ? ' is-active' : ''}`}
                  onClick={() => setRulesDrawerOpen(true)}
                  title="AI 味规则与词库"
                >
                  <span>规则</span>
                </button>
                {isLocalRuntime && (
                  <label className="imm-toolbar-model" title="创作模型">
                    <Select
                      value={detailedOutlineModel}
                      onChange={(event) => setDetailedOutlineModel(event.target.value)}
                      disabled={generating || rewritingOutline || rewriting}
                      aria-label="创作模型"
                    >
                      <option value="">任务默认</option>
                      {detailedOutlineModels.map((model) => (
                        <option key={model} value={model}>{model}</option>
                      ))}
                    </Select>
                  </label>
                )}
              </>
            )}
          </div>

          <div className="imm-toolbar-group imm-toolbar-end">
            <button
              type="button"
              className="imm-tool"
              onClick={requestClose}
              title="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="imm-layout">
          {/* Keep the chapter rail task-first: search and navigation only. */}
          <aside className="imm-sidebar" aria-label="章节">
            <div className="imm-sidebar-top">
              <div className="imm-sidebar-heading-group">
                <span className="imm-sidebar-heading">章节</span>
                <span className="imm-sidebar-count">
                  {chapterIndex.filter((entry) => entry.hasNovel).length}
                </span>
              </div>
            </div>
            <label className="imm-sidebar-search">
              <WorkspaceSearchIcon size={14} aria-hidden="true" />
              <input
                type="search"
                value={chapterQuery}
                onChange={(event) => setChapterQuery(event.target.value)}
                placeholder="查找章节"
                aria-label="查找章节"
              />
              {chapterQuery && (
                <button
                  type="button"
                  onClick={() => setChapterQuery('')}
                  aria-label="清除章节搜索"
                  title="清除搜索"
                >
                  <WorkspaceCloseIcon size={13} />
                </button>
              )}
            </label>

            <nav className="imm-chapter-list" aria-label="章节列表">
              {visibleChapterIndex.map((entry) => {
                const chapter = entry.number;
                const completed = entry.hasOutline;
                const hasNovel = entry.hasNovel;
                const active = selectedChapter === chapter;
                return (
                  <button
                    type="button"
                    key={chapter}
                    className={`imm-chapter${active ? ' is-active' : ''}`}
                    disabled={generating || convertingNovel || savingOutline}
                    onClick={() => selectChapter(chapter)}
                    title={`${chapterLabel(chapter)}${entry.summary ? ` ${entry.summary}` : ''}${hasNovel ? ` · ${entry.chars}字` : completed ? ' · 已有细纲' : ' · 待生成'}`}
                    aria-current={active ? 'true' : undefined}
                  >
                    <span className="imm-chapter-no">{String(chapter).padStart(3, '0')}</span>
                    <span className="imm-chapter-copy">
                      {entry.summary && (
                        <span className="imm-chapter-title">
                          {entry.summary}
                        </span>
                      )}
                    </span>
                    <span className="imm-chapter-count">
                      {hasNovel ? entry.chars.toLocaleString() : ''}
                    </span>
                    {active && generating && <span className="imm-chapter-live" aria-label="AI 正在写入" />}
                  </button>
                );
              })}
              {visibleChapterIndex.length === 0 && (
                <div className="imm-sidebar-empty">没有匹配章节</div>
              )}
            </nav>
          </aside>

          {/* Main content: the selected document opens here; the right rail is navigation only. */}
          <main
            className={`imm-main imm-main-${workspaceView}`}
            aria-label={
              workspaceView === 'novel'
                ? '正文'
                : workspaceView === 'outline'
                  ? '细纲编辑'
                  : workspaceView === 'settings'
                    ? '设定集'
                    : 'Skill'
            }
          >
            <div className={`imm-main-scroll${workspaceView !== 'novel' ? ' is-workspace-view' : ''}`}>
              {workspaceView === 'novel' ? (
              <div className="imm-page">
                <div className="imm-page-head">
                  <div className="imm-page-heading">
                    <span className="imm-page-title">{chapterLabel(selectedChapter)}</span>
                    <input
                      className="imm-chapter-title-editor"
                      value={titleDraft}
                      placeholder="未命名章节"
                      aria-label="章节标题"
                      disabled={largeNovelMode || rewriting || convertingNovel}
                      onChange={(event) => setTitleDraft(event.target.value)}
                      onBlur={() => void commitTitleEdit()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          setTitleDraft(activeChapterMeta?.title || '');
                        }
                      }}
                    />
                    {activeChapterMeta && activeChapterMeta.chars > 0 && (
                      <span className="imm-page-meta">
                        {activeChapterMeta.chars.toLocaleString()} 字 · 约 {Math.max(1, Math.round(activeChapterMeta.chars / 350))} 分钟读完
                      </span>
                    )}
                  </div>
                </div>

                {largeNovelMode ? (
                  <div className="imm-long-novel-reader">
                    {novelWindowLoading && (
                      <div className="imm-outline-loading" role="status" aria-label="正在读取正文">
                        <LoaderCircle size={16} className="imm-outline-loading-icon" aria-hidden="true" />
                      </div>
                    )}
                    <div
                      className="imm-prose"
                      aria-label="长篇正文窗口"
                      style={{ whiteSpace: 'pre-wrap' }}
                    >
                      {novelWindow?.contentMarkdown || (
                        novelWindowLoading ? '正在加载正文…' : '暂无可显示的正文。'
                      )}
                    </div>
                    <div className="imm-toolbar-group" style={{ justifyContent: 'center', marginTop: 20 }}>
                      <button
                        type="button"
                        className="imm-tool"
                        disabled={novelWindowLoading || !novelWindow?.hasPrevious}
                        onClick={() => {
                          if (!novelWindow) return;
                          void loadNovelWindow(Math.max(0, novelWindow.offset - novelWindow.limit));
                        }}
                      >
                        上一段
                      </button>
                      <button
                        type="button"
                        className="imm-tool"
                        disabled={novelWindowLoading || !novelWindow?.hasNext}
                        onClick={() => {
                          if (!novelWindow) return;
                          void loadNovelWindow(
                            novelWindow.nextOffset ?? novelWindow.offset + novelWindow.limit,
                          );
                        }}
                      >
                        下一段
                      </button>
                    </div>
                  </div>
                ) : novelLoading && !activeChapterDraft ? (
                  <div className="imm-outline-loading" role="status">
                    <LoaderCircle size={16} className="imm-outline-loading-icon" />
                    <span>正在加载正文…</span>
                  </div>
                ) : paragraphSelectionEnabled ? (
                  <div className="imm-prose is-selecting">
                    {activeNovelParagraphs.map((paragraph) => {
                      const selected = selectedParagraphIds.includes(paragraph.id);
                      const streamed = rewriteStreamedContent[paragraph.id];
                      const detectedRanges = activeAiFlavorAnalysis
                        ? aiFlavorHitRanges(
                          paragraph.text,
                          activeAiFlavorHits,
                          paragraph.start,
                          activeChapterBodyStart,
                        )
                        : [];
                      const body = streamed
                        ? highlightText(
                          streamed,
                          autoHighlightAiFlavor ? flavorWordRanges(streamed, aiFlavorWordList) : [],
                        )
                        : autoHighlightAiFlavor || detectedRanges.length > 0
                          ? highlightText(
                            paragraph.text,
                            [
                              ...(autoHighlightAiFlavor
                                ? flavorWordRanges(paragraph.text, aiFlavorWordList)
                                : []),
                              ...detectedRanges,
                            ],
                          )
                          : paragraph.text;

                      return (
                        <button
                          type="button"
                          key={paragraph.id}
                          className={`imm-paragraph is-pickable${selected ? ' is-selected' : ''}${streamed ? ' is-rewriting' : ''}`}
                          onClick={() => toggleParagraph(paragraph.id)}
                          disabled={rewriting || convertingNovel}
                        >
                          <span className="imm-paragraph-check">
                            {selected && <Check size={12} />}
                          </span>
                          <span className="imm-paragraph-body">
                            {body}
                          </span>
                          {streamed && <LoaderCircle size={12} className="imm-spinner" />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <NovelManuscriptEditor
                    value={activeChapterDraft}
                    onChange={handleManuscriptChange}
                    editorHandleRef={manuscriptEditorRef}
                    placeholder="从这里开始写……"
                    ariaLabel={`${chapterLabel(selectedChapter)}正文`}
                    disabled={generating || convertingNovel}
                    onBlur={() => void flushNovelSave()}
                    onRequestSave={() => void flushNovelSave()}
                    onCompositionStart={() => { composerComposingRef.current = true; }}
                    onCompositionEnd={() => { composerComposingRef.current = false; }}
                  />
                )}
                {manualSaveError && (
                  <div className="imm-error">{manualSaveError}</div>
                )}
              </div>
              ) : (
                <div className={`imm-page imm-workspace-page is-${workspaceView}`}>
                  {workspaceView === 'outline' ? (
                    <>
                      <div className="imm-workspace-head">
                        <div className="imm-workspace-heading">
                          <h1>{chapterLabel(selectedChapter)}</h1>
                          <input
                            className="imm-chapter-title-editor"
                            value={outlineTitleDraft}
                            placeholder="未命名章节"
                            aria-label="细纲标题"
                            disabled={savingOutline || rewritingOutline || convertingNovel}
                            onChange={(event) => {
                              setOutlineTitleDraft(event.target.value);
                              outlineTitleDirtyRef.current = true;
                              setEditingOutline(true);
                              setManualSaveError('');
                            }}
                            onBlur={() => void saveOutlineDraft()}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                event.currentTarget.blur();
                              }
                              if (event.key === 'Escape') {
                                event.preventDefault();
                                outlineTitleDirtyRef.current = false;
                                setOutlineTitleDraft(activeOutlineTitle);
                              }
                            }}
                          />
                          <p>
                            {activeDocument?.hasContent
                              ? `${activeDetailedParagraphs.length} 段细纲`
                              : '还没有内容，直接开始写'}
                          </p>
                        </div>
                        <div className="imm-workspace-actions">
                          <span className={`imm-save-state${savingOutline ? ' is-saving' : ''}${manualSaveError ? ' is-error' : ''}`}>
                            {savingOutline ? '保存中…' : manualSaveError ? '保存失败' : editingOutline ? '编辑中' : '已保存'}
                          </span>
                          {!activeDocument?.hasContent && !generating && (
                            <button
                              type="button"
                              className="imm-tool is-primary"
                              onClick={() => void generateChapter(selectedChapter)}
                              disabled={composerBusy}
                            >
                              <Sparkles size={14} />
                              <span>生成细纲</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {activeOutlineLoading ? (
                        <div className="imm-outline-loading" role="status">
                          <LoaderCircle size={16} className="imm-outline-loading-icon" />
                          <span>正在加载本章细纲…</span>
                        </div>
                      ) : generating ? (
                        <div className="imm-outline-loading" role="status">
                          <LoaderCircle size={16} className="imm-outline-loading-icon" />
                          <span>正在生成本章细纲…</span>
                        </div>
                      ) : (
                        <NovelManuscriptEditor
                          value={outlineDraft}
                          onChange={(nextDraft) => {
                            setOutlineDraft(nextDraft);
                            outlineDraftDirtyRef.current = true;
                            setEditingOutline(true);
                            setManualSaveError('');
                          }}
                          editorHandleRef={outlineEditorRef}
                          placeholder="在这里直接修改当前章节的细纲…"
                          ariaLabel={`${chapterLabel(selectedChapter)}细纲`}
                          disabled={savingOutline || rewritingOutline || convertingNovel}
                          onBlur={() => void saveOutlineDraft()}
                          onRequestSave={() => void saveOutlineDraft()}
                          onCompositionStart={() => { composerComposingRef.current = true; }}
                          onCompositionEnd={() => { composerComposingRef.current = false; }}
                        />
                      )}
                      {manualSaveError && <div className="imm-error">{manualSaveError}</div>}
                      {documentLoadError && <div className="imm-error">{documentLoadError}</div>}
                    </>
                  ) : workspaceView === 'settings' ? (
                    <>
                      <div className="imm-workspace-head">
                        <div className="imm-workspace-heading">
                          <h1>{activeSettingFile?.title || '设定集'}</h1>
                          <p>这是一份普通文本，直接写、直接改，保存会自动同步。</p>
                        </div>
                        <div className="imm-workspace-actions">
                          <span className={`imm-save-state${savingSetting ? ' is-saving' : ''}${settingSaveError ? ' is-error' : ''}`}>
                            {savingSetting
                              ? '保存中…'
                              : settingSaveError
                                ? '保存失败'
                                : settingDraftDirtyRef.current
                                  ? '编辑中'
                                  : '已保存'}
                          </span>
                        </div>
                      </div>
                      {!hasSettingOutline ? (
                        <div className="imm-empty imm-workspace-empty">
                          <BookOpen size={24} aria-hidden="true" />
                          <p>当前项目还没有设定集</p>
                          <span>生成设定集后会出现在右侧目录。</span>
                        </div>
                      ) : activeSettingFile
                        && (
                          !activeSettingFile.contentLoaded
                          || documentLoadingPaths[activeSettingFile.filePath]
                        ) ? (
                        <div className="imm-outline-loading" role="status">
                          <LoaderCircle size={16} className="imm-outline-loading-icon" />
                          <span>正在加载{activeSettingFile.title}…</span>
                        </div>
                      ) : activeSettingFile ? (
                        <NovelManuscriptEditor
                          value={settingDraft}
                          onChange={(nextDraft) => {
                            setSettingDraft(nextDraft);
                            settingDraftPathRef.current = activeSettingFile.filePath;
                            settingDraftDirtyRef.current = true;
                            setSettingSaveError('');
                          }}
                          editorHandleRef={settingEditorRef}
                          placeholder={`从这里开始写${activeSettingFile.title}…`}
                          ariaLabel={activeSettingFile.title}
                          disabled={savingSetting}
                          onBlur={() => void saveSettingDraft()}
                          onRequestSave={() => void saveSettingDraft()}
                          onCompositionStart={() => { composerComposingRef.current = true; }}
                          onCompositionEnd={() => { composerComposingRef.current = false; }}
                        />
                      ) : (
                        <div className="imm-outline-loading" role="status">
                          <LoaderCircle size={16} className="imm-outline-loading-icon" />
                          <span>正在加载设定集…</span>
                        </div>
                      )}
                      {documentLoadError && <span className="imm-error">{documentLoadError}</span>}
                      {settingSaveError && <span className="imm-error">{settingSaveError}</span>}
                    </>
                  ) : (
                    <div className="imm-skill-workspace">
                      <div className="imm-workspace-head">
                        <div className="imm-workspace-heading">
                          <h1>{activeSkill?.name || 'Skill'}</h1>
                          <p>Skill 也是普通文本，规则和示例都直接写在文档里。</p>
                        </div>
                      </div>
                      <SkillPreviewPanel
                        skillId={activeSkill?.id || undefined}
                        activeSkillId={projectSkillId || undefined}
                        immersive
                        onSaveSkill={async (skillId, updates) => {
                          const response = await api.updateSkill(skillId, updates);
                          if (response.code !== 0) throw new Error(response.message || '保存失败');
                          return response.data;
                        }}
                        onSaveFile={async (skillId, filename, content) => {
                          const response = await api.createSkillFile(skillId, filename, content);
                          if (response.code !== 0) throw new Error(response.message || '保存失败');
                          return response.data;
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* The local assistant only acts on writing surfaces. */}
            {(workspaceView === 'novel' || workspaceView === 'outline') && (
            <div className="imm-assistant">
              <button
                type="button"
                className={`imm-assistant-fab${assistantOpen ? ' is-open' : ''}`}
                onClick={() => setAssistantOpen((current) => !current)}
                aria-label={assistantOpen ? '收起 AI 助手' : '打开 AI 助手'}
                aria-pressed={assistantOpen}
                title={assistantOpen ? '收起 AI 助手' : '打开 AI 助手'}
              >
                <StudioAICoreIcon size={18} />
              </button>
              {assistantOpen && (
                <div className="imm-assistant-panel" role="dialog" aria-label="AI 助手">
                  <div className="imm-assistant-head">
                    <span className="imm-assistant-context">
                      {composerNovelAvailable
                        ? `正文 · ${selectedParagraphs.length}段`
                        : composerTarget === 'outline'
                          ? `细纲 · ${chapterLabel(selectedChapter)}`
                          : `正文 · ${chapterLabel(selectedChapter)}`}
                    </span>
                    <button
                      type="button"
                      className="imm-icon-button"
                      onClick={() => setAssistantOpen(false)}
                      aria-label="收起助手"
                      title="收起"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <div className="imm-assistant-input">
                    <textarea
                      value={directOutlineInstruction}
                      onChange={(event) => {
                        setDirectOutlineInstruction(event.target.value);
                        setDirectOutlineEditError('');
                        setDirectOutlineEditSuccess('');
                        setOutlineRewriteError('');
                        setRewriteError('');
                      }}
                      onCompositionStart={() => { composerComposingRef.current = true; }}
                      onCompositionEnd={() => { composerComposingRef.current = false; }}
                      onKeyDown={handleComposerKeyDown}
                      className="imm-assistant-textarea"
                      placeholder={!activeDocument
                        ? '描述本章要怎么展开…'
                        : composerTarget === 'novel'
                          ? '描述要如何润色所选正文…'
                          : '描述你想修改什么…'}
                      disabled={composerBusy || (composerTarget === 'novel' && !composerNovelAvailable)}
                      aria-label={composerTarget === 'novel' ? '正文修改指令' : '细纲修改指令'}
                      rows={3}
                    />
                    <button
                      type="button"
                      className="imm-assistant-submit"
                      onClick={() => void handleComposerSubmit()}
                      disabled={
                        composerBusy
                        || !directOutlineInstruction.trim()
                        || (composerTarget === 'novel' && !composerNovelAvailable)
                      }
                    >
                      {composerBusy ? '处理中' : composerTarget === 'novel' ? '润色' : '执行'}
                    </button>
                  </div>
                  {(selectedOutlineSegments.length > 0
                    || aiFlavorNovelParagraphs.length > 0
                    || directOutlineEditSuccess
                    || directOutlineEditError
                    || outlineRewriteError
                    || rewriteError
                    || aiFlavorError
                    || novelConversionProgress
                    || novelConversionError
                    || error
                    || generating
                    || allDetailedChapters.length > 0
                    || convertingNovel) && (
                    <div className="imm-assistant-meta">
                      {selectedOutlineSegments.length > 0 && (
                        <button
                          type="button"
                          className="imm-assistant-link"
                          onClick={() => void rewriteSelectedOutlineSegments(directOutlineInstruction)}
                          disabled={composerBusy || !aiFlavorRules.trim()}
                          title="使用输入框中的补充要求改写已选细纲片段"
                        >
                          润色所选 {selectedOutlineSegments.length} 段
                        </button>
                      )}
                      {aiFlavorNovelParagraphs.length > 0 && (
                        <button
                          type="button"
                          className="imm-assistant-link"
                          onClick={selectAiFlavorNovelParagraphs}
                          disabled={composerBusy}
                        >
                          {aiFlavorNovelParagraphs.every((paragraph) => selectedParagraphIds.includes(paragraph.id))
                            ? '取消命中选择'
                            : activeAiFlavorAnalysis
                              ? '选中扫描命中段落'
                              : '选中词库命中段落'}
                        </button>
                      )}
                      {paragraphSelectionEnabled && activeNovelParagraphs.length > 0 && (
                        <span className="imm-assistant-message">
                          已选 {selectedParagraphIds.length}/{activeNovelParagraphs.length} 段
                        </span>
                      )}
                      {(allDetailedChapters.length > 0 || convertingNovel) && (
                        <button
                          type="button"
                          className={`imm-assistant-link${convertingNovel ? ' is-danger' : ''}`}
                          onClick={() => void (convertingNovel ? stopNovelConversion() : startNovelConversion())}
                          disabled={!convertingNovel && (
                            composerBusy
                            || editingOutline
                            || allDetailedChapters.length === 0
                          )}
                        >
                          {convertingNovel ? '停止转正文' : '将细纲转为正文'}
                        </button>
                      )}
                      {(directOutlineEditSuccess || directOutlineEditError || outlineRewriteError || rewriteError || aiFlavorError) && (
                        <span
                          className={`imm-assistant-message${directOutlineEditError || outlineRewriteError || rewriteError || aiFlavorError ? ' is-error' : ''}`}
                          role={directOutlineEditError || outlineRewriteError || rewriteError || aiFlavorError ? 'alert' : 'status'}
                        >
                          {directOutlineEditSuccess || directOutlineEditError || outlineRewriteError || rewriteError || aiFlavorError}
                        </span>
                      )}
                      {novelConversionProgress && (
                        <span className="imm-assistant-message" role="status">
                          {novelConversionProgress.status === 'running'
                            ? novelConversionProgress.chapterNumber
                              ? `转换第${String(novelConversionProgress.chapterNumber).padStart(3, '0')}章`
                              : '准备转换正文'
                            : novelConversionProgress.status === 'completed'
                              ? `转换完成 ${novelConversionProgress.completed}/${novelConversionProgress.total}`
                              : `转换已停止 ${novelConversionProgress.completed}/${novelConversionProgress.total}`}
                          {novelConversionProgress.skipped > 0 && ` · 跳过 ${novelConversionProgress.skipped}`}
                        </span>
                      )}
                      {novelConversionError && (
                        <span className="imm-assistant-message is-error" role="alert">
                          {novelConversionError}
                          <button type="button" onClick={() => void startNovelConversion()}>重试</button>
                        </span>
                      )}
                      {error && (
                        <span className="imm-assistant-message is-error" role="alert">
                          {error}
                          <button type="button" onClick={() => void generateChapter(selectedChapter || nextChapter)}>重试</button>
                        </span>
                      )}
                      {generating && (
                        <span className="imm-assistant-message" role="status">生成中</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            )}
          </main>

          {/* Status bar: what the writer keeps checking — how much this
              chapter is, and where the book stands overall. */}
          <footer className="imm-statusbar" aria-label="状态栏">
            <div className="imm-status-group">
              <button
                type="button"
                className={`imm-status-action${workspaceView === 'outline' ? ' is-active' : ''}`}
                onClick={() => openWorkspace('outline')}
                disabled={generating || rewritingOutline || convertingNovel}
                title="查看／编辑本章细纲"
              >
                <FileText size={14} />
                <span>本章细纲</span>
              </button>
              <button
                type="button"
                className={`imm-status-action${workspaceView === 'settings' ? ' is-active' : ''}`}
                onClick={() => openWorkspace('settings')}
                disabled={!hasSettingOutline}
                title="查看设定集"
              >
                <BookOpen size={14} />
                <span>设定集</span>
              </button>
              <span className="imm-status-note">
                {allDetailedNumbers.has(selectedChapter) ? '有细纲可参考' : '直接写作'}
              </span>
            </div>

            <div className="imm-status-group imm-status-metrics">
              <span className="imm-status-item">
                本章 <strong>{(activeChapterMeta?.chars ?? 0).toLocaleString()}</strong> 字
              </span>
              <span className="imm-status-item">
                全书 <strong>{totalNovelChars.toLocaleString()}</strong> 字
              </span>
              <span className="imm-status-item">
                已完成 <strong>{chapterIndex.filter((entry) => entry.hasNovel).length}</strong>/{chapters.length} 章
              </span>
            </div>
          </footer>

          {/* Outline panel: collapsed by default, slides in from the right. */}
          <aside
            className={`imm-outline-panel${outlinePanelOpen ? ' is-open' : ''}`}
            aria-label="工作区目录"
            aria-hidden={!outlinePanelOpen}
          >
            <div className="imm-outline-head">
              <div className="imm-outline-title">
                <div className="imm-outline-title-row">
                  <strong>{outlinePanelView === 'settings' ? '设定集' : outlinePanelView === 'skill' ? 'Skill' : '全书细纲'}</strong>
                  <span>
                    {outlinePanelView === 'settings'
                      ? activeSettingFile?.title || '按文件查看'
                      : outlinePanelView === 'skill'
                        ? activeSkill?.name || '预览与编辑'
                        : `当前 ${chapterLabel(selectedChapter)}`}
                  </span>
                </div>
                <div className="imm-outline-view-tabs" role="tablist" aria-label="大纲类型">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={outlinePanelView === 'detailed'}
                    className={outlinePanelView === 'detailed' ? 'is-active' : ''}
                    onClick={() => openWorkspace('outline')}
                    disabled={generating || rewritingOutline || convertingNovel}
                  >
                    <FileText size={13} />
                    <span>本章细纲</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={outlinePanelView === 'settings'}
                    className={outlinePanelView === 'settings' ? 'is-active' : ''}
                    onClick={() => openWorkspace('settings')}
                    disabled={generating || rewritingOutline || convertingNovel}
                  >
                    <BookOpen size={13} />
                    <span>设定集</span>
                  </button>
                </div>
              </div>
              <div className="imm-outline-actions">
                <button
                  type="button"
                  className="imm-icon-button"
                  onClick={() => setOutlinePanelOpen(false)}
                  aria-label="收起目录"
                  title="收起目录"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div ref={outlineBodyRef} className="imm-outline-body">
              {outlinePanelView === 'skill' ? (
                hasSkillTab ? (
                  <nav className="imm-directory-list" aria-label="Skill目录">
                    <button
                      type="button"
                      className={`imm-directory-item${workspaceView === 'skill' ? ' is-active' : ''}`}
                      onClick={() => openWorkspace('skill')}
                    >
                      <span className="imm-directory-icon"><Sparkles size={15} /></span>
                      <span className="imm-directory-copy">
                        <strong>{activeSkill?.name || '项目 Skill'}</strong>
                        <span>{activeSkill?.description || '打开 Skill 工作区查看和编辑'}</span>
                      </span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </nav>
                ) : (
                  <div className="imm-empty imm-directory-empty">
                    <Sparkles size={22} aria-hidden="true" />
                    <p>当前项目还没有 Skill</p>
                  </div>
                )
              ) : outlinePanelView === 'settings' ? (
                hasSettingOutline ? (
                  <nav className="imm-directory-list" aria-label="设定集目录">
                    {settingFiles.map((file) => (
                      <button
                        key={file.filePath}
                        type="button"
                        className={`imm-directory-item${workspaceView === 'settings' && activeSettingFile?.filePath === file.filePath ? ' is-active' : ''}${file.hasContent ? '' : ' is-empty'}`}
                        onClick={() => {
                          selectSettingFile(file.filePath);
                          openWorkspace('settings');
                        }}
                        title={file.filePath}
                      >
                        <span className="imm-directory-index">
                          {String(settingFileRank(file.filePath) + 1).padStart(2, '0')}
                        </span>
                        <span className="imm-directory-copy">
                          <strong>{file.title}</strong>
                          <span>{file.hasContent ? '查看设定内容' : '暂无内容'}</span>
                        </span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    ))}
                  </nav>
                ) : (
                  <div className="imm-empty imm-directory-empty">
                    <BookOpen size={22} aria-hidden="true" />
                    <p>当前项目还没有设定集</p>
                  </div>
                )
              ) : (
                <nav className="imm-directory-list" aria-label="细纲目录">
                  {outlineSections.map((section) => {
                    const active = workspaceView === 'outline' && section.number === selectedChapter;
                    const sectionTitle = active && outlineTitleDirtyRef.current && outlineTitleDraft.trim()
                      ? outlineTitleDraft.trim()
                      : section.title;
                    return (
                      <button
                        type="button"
                        key={section.number}
                        ref={(node) => {
                          outlineSectionRefs.current[section.number] = node;
                        }}
                        className={`imm-directory-item${active ? ' is-active' : ''}`}
                        onClick={() => {
                          selectChapter(section.number);
                          openWorkspace('outline');
                        }}
                        disabled={generating || rewritingOutline || convertingNovel}
                        aria-current={active ? 'true' : undefined}
                      >
                        <span className="imm-directory-index">
                          {String(section.number).padStart(3, '0')}
                        </span>
                        <span className="imm-directory-copy">
                          <strong>{sectionTitle}</strong>
                          <span>
                            {allDetailedNumbers.has(section.number) ? '已生成细纲' : '尚未生成细纲'}
                          </span>
                        </span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    );
                  })}
                  {outlineSections.length === 0 && (
                    <div className="imm-empty imm-directory-empty">
                      <FileText size={22} aria-hidden="true" />
                      <p>还没有可查看的章节</p>
                    </div>
                  )}
                </nav>
              )}
              {false && (
              outlinePanelView === 'skill' ? (
                <div className="imm-skill-view">
                  <SkillPreviewPanel
                    skillId={activeSkill?.id || undefined}
                    activeSkillId={projectSkillId || undefined}
                    onSaveSkill={async (skillId, updates) => {
                      const response = await api.updateSkill(skillId, updates);
                      if (response.code !== 0) throw new Error(response.message || '保存失败');
                      return response.data;
                    }}
                    onSaveFile={async (skillId, filename, content) => {
                      const response = await api.createSkillFile(skillId, filename, content);
                      if (response.code !== 0) throw new Error(response.message || '保存失败');
                      return response.data;
                    }}
                  />
                </div>
              ) : outlinePanelView === 'settings' ? (
                hasSettingOutline ? (
                  <div className="imm-settings">
                    <div className="imm-settings-switcher" role="tablist" aria-label="设定集文件">
                      {settingFiles.map((file) => (
                        <button
                          key={file.filePath}
                          type="button"
                          role="tab"
                          aria-selected={activeSettingFile?.filePath === file.filePath}
                          className={`imm-settings-chip${activeSettingFile?.filePath === file.filePath ? ' is-active' : ''}${file.hasContent ? '' : ' is-empty'}`}
                          onClick={() => setSelectedSettingPath(file.filePath)}
                          title={file.filePath}
                        >
                          <span>{file.title}</span>
                          {!file.hasContent && <em>空</em>}
                        </button>
                      ))}
                    </div>

                    {activeSettingFile && !activeSettingFile.hasContent ? (
                      <div className="imm-empty">
                        <p>{activeSettingFile.title}还没有内容</p>
                        <span>生成后会自动出现在这里。</span>
                      </div>
                    ) : activeSettingFile && documentLoadingPaths[activeSettingFile.filePath] ? (
                      <div className="imm-outline-loading" role="status">
                        <LoaderCircle size={16} className="imm-outline-loading-icon" />
                        <span>正在加载{activeSettingFile.title}…</span>
                      </div>
                    ) : settingOutlineContent ? (
                      <article className="imm-settings-preview" aria-label="设定集预览">
                        <MarkdownContent className="imm-settings-markdown">
                          {settingOutlineContent}
                        </MarkdownContent>
                      </article>
                    ) : (
                      <div className="imm-outline-loading" role="status">
                        <LoaderCircle size={16} className="imm-outline-loading-icon" />
                        <span>正在加载设定集…</span>
                      </div>
                    )}
                    {documentLoadError && <span className="imm-error">{documentLoadError}</span>}
                  </div>
                ) : (
                  <div className="imm-empty">
                    <p>当前项目还没有设定集</p>
                    <span>生成设定集后按文件查看</span>
                  </div>
                )
              ) : outlineSelectionMode === 'list' && !generating ? (
                allDetailedParagraphs.length > 0 ? (
                  <div className="imm-pick-list">
                    {allDetailedParagraphs.map((segment) => {
                      const selected = selectedOutlineSegments.some((item) => item.id === segment.id);
                      const streamed = outlineRewriteStreamedContent[segment.id];
                      return (
                        <button
                          type="button"
                          key={segment.id}
                          className={`imm-pick-item${selected ? ' is-selected' : ''}${streamed ? ' is-rewriting' : ''}`}
                          onClick={() => toggleOutlineSegment(segment)}
                          disabled={rewritingOutline || convertingNovel}
                        >
                          <span className="imm-pick-check">
                            {selected && <Check size={12} />}
                          </span>
                          <span className="imm-pick-copy">
                            {streamed
                              ? highlightText(streamed, autoHighlightAiFlavor ? flavorWordRanges(streamed, aiFlavorWordList) : [])
                              : renderHighlightedText(
                                segment.text,
                                segment.start,
                                selectedOutlineSegments,
                                aiFlavorWordList,
                                autoHighlightAiFlavor,
                              )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : documents.some((document) => document.hasContent && !document.contentLoaded) ? (
                  <div className="imm-outline-loading" role="status">
                    <LoaderCircle size={16} className="imm-outline-loading-icon" />
                    <span>正在加载全部细纲片段…</span>
                  </div>
                ) : (
                  <div className="imm-empty">
                    <p>还没有可批选的细纲</p>
                  </div>
                )
              ) : (
                <div className="imm-outline-stream" aria-label="全书细纲章节">
                  {outlineSections.map((section) => {
                    const active = section.number === selectedChapter;
                    const content = active ? selectedContent : section.content;
                    const paragraphs = active ? activeDisplayParagraphs : section.paragraphs;

                    return (
                      <section
                        key={section.number}
                        ref={(node) => {
                          outlineSectionRefs.current[section.number] = node;
                        }}
                        className={`imm-outline-section${active ? ' is-current is-expanded' : ''}`}
                        aria-current={active ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          className="imm-outline-section-toggle"
                          onClick={() => selectChapter(section.number)}
                          aria-expanded={active}
                          disabled={generating || rewritingOutline || convertingNovel}
                        >
                          <span className="imm-outline-section-number">
                            {String(section.number).padStart(3, '0')}
                          </span>
                          <span className="imm-outline-section-heading">
                            <strong>{section.title}</strong>
                            <span>
                              {allDetailedNumbers.has(section.number) ? '已生成细纲' : '尚未生成细纲'}
                            </span>
                          </span>
                          <ChevronRight
                            size={15}
                            className={`imm-outline-section-chevron${active ? ' is-open' : ''}`}
                            aria-hidden="true"
                          />
                        </button>

                        {active && (
                          <div className="imm-outline-section-content">
                            {editingOutline ? (
                              <textarea
                                value={outlineDraft}
                                onChange={(event) => {
                                  setOutlineDraft(event.target.value);
                                  setManualSaveError('');
                                }}
                                className="imm-draft-editor"
                                aria-label="编辑当前章细纲"
                                placeholder="在这里直接修改当前章细纲…"
                                disabled={savingOutline}
                              />
                            ) : activeOutlineLoading ? (
                              <div className="imm-outline-loading" role="status">
                                <LoaderCircle size={16} className="imm-outline-loading-icon" />
                                <span>正在加载本章细纲…</span>
                              </div>
                            ) : content ? (
                              <div
                                ref={outlineTextRef}
                                className={`imm-outline-text${outlineSelectionMode === 'drag' ? ' is-selectable' : ''}`}
                                onMouseUp={handleOutlineTextMouseUp}
                                aria-label={`${chapterLabel(section.number)}细纲内容`}
                              >
                                {!generating && paragraphs.length > 0 ? (
                                  paragraphs.map((paragraph, index) => {
                                    const streamed = outlineRewriteStreamedContent[paragraph.id];
                                    const contentNode = streamed
                                      ? highlightText(
                                        streamed,
                                        autoHighlightAiFlavor ? flavorWordRanges(streamed, aiFlavorWordList) : [],
                                      )
                                      : renderHighlightedText(
                                        paragraph.text,
                                        paragraph.start,
                                        selectedOutlineSegments,
                                        aiFlavorWordList,
                                        autoHighlightAiFlavor,
                                      );
                                    return (
                                      <span key={paragraph.id}>
                                        {contentNode}
                                        {index < paragraphs.length - 1 && '\n\n'}
                                      </span>
                                    );
                                  })
                                ) : (
                                  chapterBody(content)
                                )}
                              </div>
                            ) : (
                              <div className="imm-empty">
                                <p>本章细纲尚未生成</p>
                                {!generating && !allDetailedNumbers.has(section.number) && (
                                  <button
                                    type="button"
                                    className="imm-link-button is-primary"
                                    onClick={() => void generateChapter(section.number)}
                                    disabled={composerBusy}
                                  >
                                    生成细纲
                                  </button>
                                )}
                                {documentLoadError && <span className="imm-error">{documentLoadError}</span>}
                              </div>
                            )}
                            {active && generating && <span className="imm-caret" aria-hidden="true" />}
                            {active && editingOutline && manualSaveError && (
                              <div className="imm-error">{manualSaveError}</div>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              ))}
            </div>
          </aside>
        </div>
      </section>
      {rulesDrawerOpen && (
        <div
          className="detailed-outline-rules-drawer-backdrop"
          role="presentation"
          onClick={() => setRulesDrawerOpen(false)}
        >
          <aside
            className="detailed-outline-rules-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="AI味规则设置"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="detailed-outline-rules-drawer-header">
              <div>
                <h2>AI味规则</h2>
                <p>词库用于自动高亮，也会作为批量改写的优先参考。</p>
              </div>
              <button
                type="button"
                className="detailed-outline-icon-button"
                onClick={() => setRulesDrawerOpen(false)}
                aria-label="关闭 AI味规则"
                title="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <label className="detailed-outline-rules-field">
              <span>
                <strong>AI味词库</strong>
                <small>每行一个词或短语 · 自动高亮</small>
              </span>
              <textarea
                value={aiFlavorWords}
                onChange={(event) => setAiFlavorWords(event.target.value)}
                placeholder={'值得注意的是\n深入探讨\n赋能'}
                aria-label="AI味词库"
              />
            </label>
            <label className="detailed-outline-rules-field">
              <span>
                <strong>去 AI 味改写规则</strong>
                <small>选择正文或细纲批改时自动使用。</small>
              </span>
              <textarea
                value={aiFlavorRules}
                onChange={(event) => setAiFlavorRules(event.target.value)}
                placeholder="输入改写时需要遵守的规则…"
                aria-label="去 AI 味改写规则"
              />
            </label>
            <div className="detailed-outline-rules-drawer-footer">
              <span>规则会自动保存到当前项目</span>
              <button
                type="button"
                className="detailed-outline-rewrite-button"
                onClick={() => setRulesDrawerOpen(false)}
              >
                保存并关闭
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
