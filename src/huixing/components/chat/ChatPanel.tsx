import { type CSSProperties, type KeyboardEvent, type WheelEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, cloneElement, isValidElement, memo } from 'react';
import { createPortal } from 'react-dom';
import { type Components } from 'react-markdown';
import { Upload, X, Plus, Trash2, Edit3, Check, ChevronDown, ChevronUp, BookOpen, Clapperboard, Layers3, MessageSquare } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSessionProjectId, useChatStore } from '../../store/chatStore';
import type { AgentType, ChatSendOptions } from '../../store/chatStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useCardStore, type CardState } from '../../store/useCardStore';
import api, { resolveMediaUrl } from '../../api/client';
import { normalizeChatTimeline } from '../../lib/chatTimeline';
import {
  buildActiveStyleInternalContext,
  buildProjectRequirementData,
  extractProjectUiState,
} from '../../lib/projectMeta';
import type { NovelPreviewSnapshot, PreviewDraft } from '../../lib/projectMeta';
import { displayProjectTitle, displaySessionTitle } from '../../lib/displayNames';
import { isLocalRuntime } from '../../lib/runtime';
import { getStylePreviewUrl } from '../../lib/stylePreview';
import {
  applyAppPreferencePatch,
  getCurrentPreferenceScope,
  type AppPreferences,
} from '../../lib/appPreferences';
import { belongsToProject, isOutlineFile, sortOutlineFiles } from '../../lib/novelArtifacts';
import { splitNovelChapters } from '../../lib/novelChapters';
import { useToast } from '../Toast';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';
import ProjectSelector from './ProjectSelector';
import { switchProject } from '../../lib/projectSwitch';
import { toDisplayText } from '../../lib/textContent';
import { sanitizeAssistantDisplayText, sanitizeChatDisplayText, sanitizeReasoningDisplayText } from '../../lib/chatDisplay';
import type { ChatTimelineItem, CanvasNode, ProviderConfigData } from '../../types';
import {
  projectChatConversationWindow,
  type ChatConversationViewNode,
} from '../../lib/chatConversationProjection';
import RichCardRenderer from './cards/RichCardRenderer';
import type { RichCardPayload } from './cards/RichCardRenderer';
import type { ScriptCardData } from './cards/ScriptCard';
import type { StoryboardRow, StoryboardTableCardData } from './cards/StoryboardTableCard';
import type { ImageGalleryCardData } from './cards/ImageGalleryCard';
import { DEFAULT_EXPORT_FORMATS } from './cards/ExportResultCard';
import { dispatchCardAction } from './cardActions/dispatch';
import type { CardActionContext } from './cardActions/dispatch';
import {
  storyboardPlanToRows as convertStoryboardPlanToRows,
} from './cardActions/storyboardActions';
import { persistProjectUiState } from './cardActions/projectMetaPersistence';
import ImageUpload from './ImageUpload';
import QuickToolbar, {
  type DashboardData,
  type NovelPreviewWindow,
} from './QuickToolbar';
import {
  editOutline,
  updateDetailedOutlineFile,
} from '../../api/detailedOutlineStream';
import ToolStreamRow from './ToolStreamRow';
import type { PreviewFile } from './panels/FilePreviewPanel';
import type {
  NovelPreviewChapterFileSavePayload,
  NovelPreviewDocument,
  NovelPreviewWindowSavePayload,
} from './panels/NovelPreviewPanel';
import { useKeyboardShortcuts } from './KeyboardShortcuts';
import type { AssetItem, Chapter, Project, Shot, StyleKnowledge } from '../../types';
import ReasoningRow from './ReasoningRow';
import MarkdownContent from './MarkdownContent';
import { hasRenderableRichCard } from '../../lib/richCardValidation';
import { isToolDiagnosticsEnabled } from '../../lib/developerMode';
import ConfirmDialog from '../ConfirmDialog';
import SlashCommandMenu, {
  getSlashTrigger,
  SLASH_COMMANDS,
  type SlashCommand,
  type SlashTrigger,
} from './SlashCommandMenu';
import MentionMenu, {
  buildMentionReferences,
  filterMentionReferences,
  getMentionCategories,
  getMentionTrigger,
  getMentionedReferences,
  resolveMentionText,
  type MentionCategoryKey,
  type MentionReference,
} from './MentionMenu';
import MentionEditor from '../../../components/MentionEditor/MentionEditor';

const BOT_ICON = (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] fill-current shrink-0">
    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
  </svg>
);

const AI_NAME = 'kami';
const CHAT_FOLLOW_THRESHOLD = 72;
const CHAT_TEXTAREA_MIN_HEIGHT = 20;
const CHAT_TEXTAREA_MAX_HEIGHT = 160;
// Rich cards can expand into hundreds of DOM nodes. Keep the initial chat
// surface small even when the server returns a long canonical history.
const CHAT_RENDER_PAGE_SIZE = 8;
type ChatModelId = string;
type ChatModelOption = {
  id: ChatModelId;
  label: string;
  detail: string;
  scope: string;
  icon: typeof Clapperboard;
};

const AUTO_CHAT_MODEL_OPTION: ChatModelOption = {
  id: '',
  label: '自动选择',
  detail: '使用当前配置的编排模型',
  scope: '配置',
  icon: Layers3,
};

export function resolveChatModelSelection(
  current: ChatModelId,
  options: ChatModelOption[],
): ChatModelId {
  const normalized = String(current || '').trim();
  return normalized && options.some((option) => option.id === normalized)
    ? normalized
    : '';
}

function chatModelIcon(model: string): typeof Clapperboard {
  const normalized = model.toLowerCase();
  return normalized.includes('image')
    || normalized.includes('vision')
    || normalized.includes('glm')
    ? BookOpen
    : Clapperboard;
}

function collectNovelArtifactRefreshTargets(
  timeline: ChatTimelineItem[],
  cards: Record<string, CardState>,
  projectId: string,
): {
  filePaths: string[];
  loadNovelDocument: boolean;
  signature: string;
} {
  const filePaths = new Set<string>();
  const signatures: string[] = [];
  let loadNovelDocument = false;

  const addPath = (value: unknown) => {
    const path = String(value || '')
      .trim()
      .replace(/^file:\/\//, '')
      .replace(/^\/+/, '');
    if (!path || !/^(?:novel|detailed-outline|settings|outline)\//.test(path)) return;
    filePaths.add(path);
    if (path.startsWith('novel/')) loadNovelDocument = true;
  };

  const inspectRecord = (record: unknown, signature: string) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return;
    const payload = record as Record<string, unknown>;
    const kind = String(
      payload.kind
        ?? payload.artifact_kind
        ?? payload.artifactKind
        ?? '',
    ).trim();
    const paths = payload.filePaths ?? payload.file_paths;
    if (Array.isArray(paths)) paths.forEach(addPath);
    const chapterFiles = payload.chapterFiles ?? payload.chapter_files;
    if (Array.isArray(chapterFiles)) chapterFiles.forEach(addPath);
    addPath(payload.filePath ?? payload.file_path);
    const resources = payload.resources;
    if (Array.isArray(resources)) {
      resources.forEach((resource, index) => {
        inspectRecord(resource, `${signature}:resource:${index}`);
      });
    }
    if (kind === 'novel') loadNovelDocument = true;
    if (
      kind === 'novel'
      || kind === 'detailed_outline'
      || kind === 'settings'
      || kind === 'foundation'
      || filePaths.size > 0
    ) {
      signatures.push(signature);
    }
  };

  Object.values(cards).forEach((card) => {
    if (card.projectId !== projectId) return;
    inspectRecord(card.data, `card:${card.id}:${card.updatedAt}`);
  });

  timeline.forEach((item) => {
    if (item.kind !== 'tool_result') return;
    if (item.detail) {
      inspectRecord(item.detail, `timeline:${item.id}:${item.seq ?? item.createdAt}`);
    }
    if (item.cardData) {
      inspectRecord(item.cardData, `timeline-card:${item.id}:${item.seq ?? item.createdAt}`);
    }
    if (item.resources) {
      item.resources.forEach((resource, index) => {
        inspectRecord(resource, `timeline-resource:${item.id}:${index}`);
      });
    }
  });

  return {
    filePaths: [...filePaths].sort(),
    loadNovelDocument,
    signature: signatures.sort().join('|'),
  };
}

function buildChatModelOptions(config: ProviderConfigData | null | undefined): ChatModelOption[] {
  if (!config) return [AUTO_CHAT_MODEL_OPTION];

  const task = config.tasks?.chat_orchestrator;
  const taskSource = task?.source_id
    ? config.sources.find((source) => source.id === task.source_id)
    : undefined;
  const taskCandidates = Array.isArray(task?.model_candidates)
    ? task.model_candidates
      .filter((candidate) => candidate?.model_name?.trim())
    : [];
  const configuredModels = taskCandidates.length > 0
    ? taskCandidates.map((candidate) => candidate.model_name)
    : Array.isArray(task?.selected_models) && task.selected_models.length > 0
      ? task.selected_models
      : task?.model_name
        ? [task.model_name]
        : taskSource?.model_options?.length
          ? taskSource.model_options
          : config.text.selected_models?.length
            ? config.text.selected_models
            : config.text.model_options;
  const models = configuredModels
    .filter((model, index, list) => (
      typeof model === 'string'
      && model.trim().length > 0
      && list.indexOf(model) === index
    ))
    .map((model) => {
      const candidate = taskCandidates.find((item) => item.model_name === model);
      const source = candidate?.source_id
        ? config.sources.find((item) => item.id === candidate.source_id)
        : taskSource
          ?? config.sources.find((item) => item.model_options.includes(model));
      return {
        id: model.trim(),
        label: model.trim(),
        detail: source?.name || '模型编排',
        scope: '已配置',
        icon: chatModelIcon(model),
      };
    });
  return models.length > 0 ? models : [AUTO_CHAT_MODEL_OPTION];
}

function buildMentionedContext(
  message: string,
  nodes: CanvasNode[],
  assets: AssetItem[],
  project: Project | null | undefined,
  agentType: AgentType,
): Record<string, unknown> | undefined {
  const references = buildMentionReferences({ canvasNodes: nodes, assets, project });
  const mentioned = getMentionedReferences(message, references).slice(0, 20);
  if (mentioned.length === 0) return undefined;

  const context: Record<string, unknown> = {
    mention_tokens: mentioned.map((reference) => reference.token),
    mention_aliases: mentioned.map((reference) => reference.alias),
    resource_references: mentioned.map((reference) => ({
      id: reference.id,
      kind: reference.kind,
      alias: reference.alias,
      label: reference.label,
      type: reference.badge,
      description: reference.description,
      url: reference.url,
      thumbnail_url: reference.thumbnailUrl,
      content: reference.content,
      metadata: reference.metadata,
    })),
  };
  if (agentType === 'comic') {
    const canvasReferences = mentioned.filter((reference) => reference.kind === 'canvas');
    if (canvasReferences.length > 0) {
      context.canvas_node_ids = canvasReferences.map((reference) => reference.id);
      context.canvas_nodes = canvasReferences.map((reference) => ({
        id: reference.id,
        type: reference.metadata?.nodeType,
        data: reference.metadata?.data,
      }));
    }
  }
  return context;
}

function isApiAuthenticated(): boolean {
  if (typeof api.isAuthenticated === 'function') return api.isAuthenticated();
  return typeof api.getToken === 'function' && Boolean(api.getToken());
}
function formatPreviewTime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(safeSeconds / 60);
  return `${minutes}:${String(safeSeconds % 60).padStart(2, '0')}`;
}

function styleValueToText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(styleValueToText).filter(Boolean).join('、');
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${styleValueToText(item)}`)
      .filter(Boolean)
      .join('；');
  }
  return '';
}

function buildStylePrompt(style: Partial<StyleKnowledge>): string {
  const visual = style.visual || {};
  return [
    style.name,
    style.description,
    styleValueToText(visual.summary),
    styleValueToText(visual.line),
    styleValueToText(visual.shape),
    styleValueToText(visual.texture),
    styleValueToText(visual.palette),
    styleValueToText(visual.motifs),
    styleValueToText(style.cinematography),
    styleValueToText(style.animation),
    Array.isArray(style.tags) && style.tags.length > 0 ? `标签：${style.tags.join('、')}` : '',
    Array.isArray(style.negative_rules) && style.negative_rules.length > 0
      ? `负面约束：${style.negative_rules.join('、')}`
      : '',
  ].filter(Boolean).join('，');
}

type ImagePreviewReference = {
  id?: string;
  assetId?: string;
  resourceId?: string;
  name: string;
  url?: string;
  kind?: string;
  prompt?: string;
  status?: string;
};

function listImagePreviewReferences(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function buildImagePreviewReferences(shot: Shot, assets: AssetItem[]): ImagePreviewReference[] {
  const references: ImagePreviewReference[] = [];
  const seen = new Set<string>();
  const addReference = (value: unknown, fallbackIndex: number) => {
    if (!value || typeof value !== 'object') return;
    const reference = value as Record<string, unknown>;
    const assetId = String(reference.assetId ?? reference.asset_id ?? '').trim();
    const id = String(reference.id ?? assetId ?? '').trim();
    const rawUrl = String(reference.url ?? reference.imageUrl ?? reference.thumbnailUrl ?? '').trim();
    const url = resolveMediaUrl(rawUrl) || undefined;
    const name = String(reference.name ?? reference.label ?? '').trim() || `引用 ${fallbackIndex + 1}`;
    const identity = assetId || id || url || name;
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    references.push({
      id: id || undefined,
      assetId: assetId || undefined,
      resourceId: String(reference.resourceId ?? reference.resource_id ?? '').trim() || undefined,
      name,
      url,
      kind: String(reference.kind ?? '').trim() || undefined,
      prompt: String(reference.prompt ?? '').trim() || undefined,
      status: String(reference.status ?? '').trim() || undefined,
    });
  };

  listImagePreviewReferences(shot.storyboardReferenceImages).forEach(addReference);
  const snapshot = shot.storyboardReferenceSnapshot;
  if (snapshot && typeof snapshot === 'object') {
    const snapshotReferences = (snapshot as Record<string, unknown>).references;
    listImagePreviewReferences(snapshotReferences).forEach((value, index) => addReference(value, index));
  }

  const assetMap = new Map(assets.map((asset) => [String(asset.id), asset]));
  (shot.referenceImageIds ?? []).forEach((assetId, index) => {
    const normalizedId = String(assetId).trim();
    if (!normalizedId) return;
    const asset = assetMap.get(normalizedId);
    addReference(
      asset
        ? {
            id: asset.id,
            assetId: asset.id,
            name: asset.name,
            url: asset.thumbnailUrl || asset.url,
            kind: asset.category || asset.type,
          }
        : { assetId: normalizedId, name: `素材 ${index + 1}` },
      index,
    );
  });

  return references;
}

function projectArtifactTitle(projectTitle: unknown, artifactTitle: string): string {
  const title = displayProjectTitle(projectTitle, '');
  return title ? `${title} · ${artifactTitle}` : artifactTitle;
}

function projectOutlineText(project?: Project | null): string {
  const markdownFiles = sortOutlineFiles(
    (project?.markdownFiles || []).filter((file) => (
      belongsToProject(file, project?.id)
      && isOutlineFile(file)
      && Boolean((file.contentMarkdown || file.content_markdown)?.trim())
    )),
  );
  if (markdownFiles.length > 0) {
    return markdownFiles
      .map((file) => file.contentMarkdown || file.content_markdown || '')
      .join('\n\n');
  }

  const outlineDocuments = sortOutlineFiles(
    (project?.markdownDocuments || []).filter((document) => (
      belongsToProject(document, project?.id)
      &&
      isOutlineFile(document) && Boolean(document.contentMarkdown?.trim())
    )),
  );
  if (outlineDocuments.length > 0) {
    return outlineDocuments.map((document) => document.contentMarkdown).join('\n\n');
  }

  return '';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  });
}

const SEND_ICON = (
  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
);

const STOP_ICON = (
  <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
    <rect x="6" y="6" width="12" height="12" rx="1" />
  </svg>
);

function QueueIcon() {
  return (
    <svg
      viewBox="0 0 14 14"
      width="14"
      height="14"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7.00049 0.199829C3.24488 0.199829 0.199952 3.24408 0.199707 6.99963C0.199707 8.0414 0.434087 9.03061 0.854004 9.91467L1.11279 10.4576L2.19775 9.94202L1.94092 9.39905L1.81787 9.12268C1.5498 8.46885 1.40186 7.75171 1.40186 6.99963C1.4021 3.90808 3.90888 1.40198 7.00049 1.40198C10.0919 1.40219 12.5979 3.90821 12.5981 6.99963C12.5981 10.0913 10.0921 12.5981 7.00049 12.5983C6.36734 12.5983 5.90348 12.5535 5.49268 12.4401C5.08803 12.3283 4.7041 12.1414 4.24463 11.8209C3.57111 11.3511 2.60588 11.1855 1.81006 11.6881L1.79736 11.6959L1.78467 11.7047L1.25537 12.0778L1.65381 13.2672L2.46045 12.6989C2.75029 12.5214 3.18004 12.5442 3.55615 12.8063C4.10063 13.1861 4.60863 13.4423 5.17334 13.5983C5.73194 13.7525 6.31665 13.8004 7.00049 13.8004C10.7561 13.8002 13.8003 10.7553 13.8003 6.99963C13.8 3.24421 10.7559 0.200041 7.00049 0.199829ZM3.81201 7.47327V8.67542H7.11572V7.47327H3.81201ZM3.81201 6.34924H10.2173V5.14709H3.81201V6.34924Z"
        fill="currentColor"
      />
    </svg>
  );
}

interface ChatPanelProps {
  noHeader?: boolean;
  noFooter?: boolean;
  standalone?: boolean;
  /** 是否用大输入框居中空状态（首页模式） */
  homeMode?: boolean;
}

function toPlainText(value: unknown): string {
  return toDisplayText(value);
}

function toAiActionText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (Array.isArray(value)) {
    return value.map((item) => toAiActionText(item)).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidate = obj.result ?? obj.content ?? obj.text ?? obj.output ?? obj.data;
    if (candidate !== undefined && candidate !== value) {
      const nested = toAiActionText(candidate);
      if (nested) return nested;
    }
    try {
      return JSON.stringify(value);
    } catch {
      return toDisplayText(value);
    }
  }
  return toDisplayText(value);
}

function toDurationSeconds(value: unknown, fallback = 3): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== 'string') return fallback;
  const text = value.trim().toLowerCase();
  if (!text) return fallback;

  const clock = text.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (clock) {
    const minutes = Number(clock[1]);
    const seconds = Number(clock[2]);
    return Number.isFinite(minutes) && Number.isFinite(seconds)
      ? Math.max(0.1, minutes * 60 + seconds)
      : fallback;
  }

  const minuteSecond = text.match(/^(?:(\d+(?:\.\d+)?)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/);
  if (minuteSecond && (minuteSecond[1] || minuteSecond[2])) {
    const minutes = Number(minuteSecond[1] || 0);
    const seconds = Number(minuteSecond[2] || 0);
    return Number.isFinite(minutes) && Number.isFinite(seconds)
      ? Math.max(0.1, minutes * 60 + seconds)
      : fallback;
  }

  const numeric = Number(text.replace(/秒$/, '').trim());
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function selectLatestProjectCard(
  cards: Record<string, CardState>,
  projectId: string,
  type: CardState['type'],
  predicate?: (card: CardState) => boolean,
): CardState | undefined {
  const selectedProjectId = String(projectId || '').trim();
  if (!selectedProjectId) return undefined;

  return Object.values(cards)
    .filter((card) => (
      card.type === type
      && String(card.projectId || '').trim() === selectedProjectId
      && (!predicate || predicate(card))
    ))
    .reduce<CardState | undefined>((latest, card) => {
      if (!latest) return card;
      if (card.updatedAt !== latest.updatedAt) {
        return card.updatedAt > latest.updatedAt ? card : latest;
      }
      return card.id > latest.id ? card : latest;
    }, undefined);
}

export function buildQuickToolbarDashboardData({
  project,
  chapters = [],
  assets = [],
  cards = {},
  comments = [],
  novelWindow = null,
  novelWindowLoading = false,
  novelWindowSaving = false,
  onRequestNovelWindow,
  onSaveNovelWindow,
  novelChapterDocuments = [],
  novelChapterLoading = false,
  novelChapterSaving = false,
  onRequestNovelChapter,
  onSaveNovelChapter,
  onSplitNovel,
}: {
  project?: Project | null;
  chapters?: Chapter[];
  assets?: AssetItem[];
  cards?: Record<string, CardState>;
  comments?: ReturnType<typeof useProjectStore.getState>['comments'];
  novelWindow?: NovelPreviewWindow | null;
  novelWindowLoading?: boolean;
  novelWindowSaving?: boolean;
  onRequestNovelWindow?: (offset: number) => void | Promise<void>;
  onSaveNovelWindow?: (payload: NovelPreviewWindowSavePayload) => void | Promise<void>;
  novelChapterDocuments?: NovelPreviewDocument[];
  novelChapterLoading?: boolean;
  novelChapterSaving?: boolean;
  onRequestNovelChapter?: (filePath: string) => void | Promise<void>;
  onSaveNovelChapter?: (payload: NovelPreviewChapterFileSavePayload) => void | Promise<void>;
  onSplitNovel?: () => void | Promise<void>;
}): DashboardData {
  const projectChapters = chapters;
  const projectShots = projectChapters.flatMap((chapter) => chapter.shots ?? []);
  const galleryConfirmedShotIds = new Set(
    extractProjectUiState(project?.requirementData).galleryConfirmedShotIds?.map(String) ?? [],
  );
  const chapterData = projectChapters.map((chapter) => ({
    id: chapter.id ?? `ch_${chapter.index}`,
    title: chapter.title,
    content: chapter.description ?? '',
    confirmed: true,
  }));
  const scriptDocument = project?.scriptDocument;
  const scriptDocumentContent = typeof scriptDocument?.contentMarkdown === 'string'
    ? scriptDocument.contentMarkdown
    : typeof scriptDocument?.rawText === 'string'
      ? scriptDocument.rawText
      : scriptDocument?.contentJson
        ? scriptDocument.contentJson
        : '';
  const projectScriptChapters = scriptToDashboardChapters(
    scriptDocumentContent || project?.script,
  );
  const latestScriptCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'script',
  );
  const scriptCardData = latestScriptCard?.data as Record<string, any> | undefined;
  const scriptCardChapters = Array.isArray(scriptCardData?.chapters)
    ? scriptCardData.chapters
      .map((chapter: any, index: number) => ({
        id: String(chapter?.id || chapter?.chapter_id || `ch_${index + 1}`),
        title: String(chapter?.title || `第${index + 1}章`),
        content: String(chapter?.content || chapter?.description || ''),
        confirmed: Boolean(chapter?.confirmed),
      }))
      .filter((chapter: { content: string }) => chapter.content.trim())
    : [];
  const scriptChapters = scriptCardChapters.length > 0
    ? scriptCardChapters
    : chapterData.length > 0
      ? chapterData
      : projectScriptChapters;
  const latestStoryboardCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'storyboard_table',
  );
  const storyboardCardData = latestStoryboardCard?.data as Record<string, any> | undefined;
  const cardStoryboardRows = Array.isArray(storyboardCardData?.rows)
    ? storyboardCardData.rows.map((row: any, index: number) => ({
        id: String(row?.id || row?.shotId || `shot_${index + 1}`),
        shotNo: Number(row?.shotNo || row?.shotIndex || index + 1),
        description: String(row?.description || ''),
        prompt: String(row?.prompt || row?.storyboardPrompt || ''),
        narration: String(row?.narration || row?.notes || ''),
        duration: toDurationSeconds(row?.duration, 3),
        resolution: String(row?.resolution || '480p'),
        dialogue: String(row?.dialogue || ''),
        camera: String(row?.camera || row?.cameraAngle || ''),
        characters: String(row?.characters || ''),
        voiceType: String(row?.voiceType || ''),
        modelName: String(row?.modelName || ''),
        imageUrl: row?.imageUrl,
        referenceImageUrl: row?.referenceImageUrl || row?.imageUrl,
        notes: String(row?.notes || ''),
      }))
    : [];
  const storyboardRows = cardStoryboardRows.length > 0
    ? cardStoryboardRows
    : projectShots.map((shot) => ({
    id: shot.id,
    shotNo: shot.shotIndex + 1,
    description: shot.description,
    prompt: shot.prompt || '',
    narration: shot.notes || '',
    duration: shot.duration ?? 3,
    resolution: shot.width && shot.width >= 720 ? '720p' : '480p',
    dialogue: shot.dialogue ?? '',
    camera: shot.cameraAngle ?? '',
    characters: (shot.characterIds ?? []).join(', '),
    voiceType: shot.voiceType || '',
    modelName: shot.modelName || '',
    imageUrl: shot.imageUrl,
    referenceImageUrl: shot.imageUrl,
    notes: '',
  }));
  const latestImageCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'image_gallery',
  );
  const imageCardData = latestImageCard?.data as Record<string, any> | undefined;
  const cardGalleryImages = Array.isArray(imageCardData?.images)
    ? imageCardData.images
    : [];
  const galleryImages = cardGalleryImages.length > 0
    ? cardGalleryImages
    : projectShots.map((shot) => ({
    id: shot.id,
    shotNo: shot.shotIndex + 1,
    url: shot.imageUrl || '',
    description: shot.description,
    prompt: shot.prompt || shot.storyboardPrompt || shot.description,
    references: buildImagePreviewReferences(shot, assets),
    status: (
      galleryConfirmedShotIds.has(String(shot.id))
        ? 'confirmed'
        : shot.status === 'generating'
          ? 'generating'
          : 'ready'
    ) as 'ready' | 'generating' | 'confirmed',
    shotId: shot.id,
  }));

  const uiState = extractProjectUiState(project?.requirementData);
  const latestVoiceoverCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'voiceover',
  );
  const cardVoiceoverData = latestVoiceoverCard?.data as Record<string, any> | undefined;
  const cardVoiceoverItems = Array.isArray(cardVoiceoverData?.items)
    ? cardVoiceoverData.items
    : [];
  const fallbackVoiceover = chaptersToVoiceoverCardData({
    project: project ?? null,
    chapters: projectChapters,
  });
  const persistedVoiceover = uiState.voiceoverOverrides ?? {};
  const voiceoverMap = new Map<string, Record<string, unknown>>();

  for (const [itemId, item] of Object.entries(persistedVoiceover)) {
    if (!itemId) continue;
    voiceoverMap.set(itemId, { ...item });
  }
  for (const item of cardVoiceoverItems) {
    const itemId = String(item?.id ?? '').trim();
    if (!itemId) continue;
    const persisted = voiceoverMap.get(itemId);
    voiceoverMap.set(itemId, {
      ...persisted,
      ...item,
      voiceType: item.voiceType || persisted?.voiceType || '',
      audioUrl: item.audioUrl || persisted?.audioUrl,
      duration: item.duration ?? persisted?.duration,
      dialogue: item.dialogue || persisted?.dialogue,
    });
  }

  const baseVoiceover = cardVoiceoverItems.length > 0
    ? { ...(cardVoiceoverData ?? {}), items: cardVoiceoverItems }
    : fallbackVoiceover;
  const dashboardVoiceover = baseVoiceover
    ? {
        ...baseVoiceover,
        items: (baseVoiceover.items ?? []).map((item: any) => ({
          ...item,
          ...(voiceoverMap.get(String(item?.id ?? '').trim()) ?? {}),
        })),
      }
    : undefined;

  const storyboardRowsWithVoice = storyboardRows.map((row) => {
    const voiceover = voiceoverMap.get(row.id);
    return voiceover
      ? { ...row, voiceType: String(voiceover.voiceType || ''), audioUrl: voiceover.audioUrl as string | undefined }
      : row;
  });
  const timelineShots = projectShots
    .filter((shot) => shot.imageUrl || shot.description)
    .map((shot) => {
      const chapter = projectChapters.find((candidate) => candidate.shots?.some((item) => item.id === shot.id));
      const voiceover = voiceoverMap.get(shot.id);
      return {
        id: shot.id,
        shotNo: shot.shotIndex + 1,
        imageUrl: shot.imageUrl || '',
        description: shot.description,
        audioUrl: String(voiceover?.audioUrl || ''),
        duration: toDurationSeconds(voiceover?.duration ?? shot.duration, 3),
        voiceType: shot.voiceType || String(voiceover?.voiceType || ''),
        dialogue: shot.dialogue || String(voiceover?.dialogue || ''),
        chapterId: shot.chapterId || chapter?.id,
        chapterTitle: chapter?.title,
        sceneId: shot.sceneId,
        sceneTitle: shot.sceneId || '',
        characterIds: shot.characterIds || [],
        prompt: shot.prompt,
      };
    });
  const latestVideoCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'video_preview',
  );
  const videoCardData = latestVideoCard?.data as Record<string, any> | undefined;
  const latestExportCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'export_result',
  );
  const exportCardData = latestExportCard?.data as Record<string, any> | undefined;

  const allProjectMarkdownFiles = (project?.markdownFiles ?? [])
    .filter((file) => belongsToProject(file, project?.id))
    .map((file) => ({
      id: file.id,
      filePath: file.filePath || file.file_path,
      kind: file.kind,
      title: file.title,
      contentMarkdown: file.contentMarkdown || file.content_markdown || '',
      contentLength: file.contentLength ?? file.content_length,
      hasContent: file.hasContent ?? file.has_content,
      has_content: file.has_content ?? file.hasContent,
      version: file.version,
      status: file.status,
      updatedAt: file.updatedAt || file.updated_at,
    }));
  const projectNovelChapterDocuments = allProjectMarkdownFiles
    .filter((file) => (
      file.kind === 'novel'
      && String(file.filePath || '').startsWith('novel/')
    ))
    .sort((left, right) => (
      String(left.filePath || '').localeCompare(String(right.filePath || ''), 'zh-CN', {
      numeric: true,
      })
    ));
  const resolvedNovelChapterDocuments = novelChapterDocuments.length > 0
    ? novelChapterDocuments
    : projectNovelChapterDocuments;
  const projectMarkdownFiles = allProjectMarkdownFiles
    .filter((file) => file.contentMarkdown.trim());
  const novelDocument = (project?.markdownDocuments ?? []).find((document) => (
    document.kind === 'novel'
  ));
  const novelDocumentLength = Number(
    novelDocument?.contentLength
      ?? novelDocument?.content_length
      ?? (typeof novelDocument?.contentMarkdown === 'string'
        ? novelDocument.contentMarkdown.length
        : 0),
  );
  const settingsDocuments = projectMarkdownFiles.filter((file) => (
    file.kind === 'settings' || file.kind === 'foundation' || isOutlineFile(file)
  ));
  const detailedOutlineDocuments = projectMarkdownFiles.filter((file) => file.kind === 'detailed_outline');
  const latestNovelArtifactCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'artifact',
    (card) => String((card.data as Record<string, unknown>)?.kind || '').trim() === 'novel',
  );
  const latestNovelArtifactData = latestNovelArtifactCard?.data as Record<string, any> | undefined;
  const novelArtifactPaths = Array.isArray(latestNovelArtifactData?.filePaths)
    ? latestNovelArtifactData.filePaths.map((path: unknown) => String(path || '').trim()).filter(Boolean)
    : [String(latestNovelArtifactData?.filePath || '').trim()].filter(Boolean);
  if (novelArtifactPaths.length === 0) {
    const range = String(latestNovelArtifactData?.subtitle || '').match(/第\s*(\d+)\s*[-~至到]\s*(\d+)\s*章/u);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      for (let chapter = start; chapter <= end; chapter += 1) {
        novelArtifactPaths.push(`novel/${String(chapter).padStart(3, '0')}.md`);
      }
    }
  }
  const novelArtifactFiles = novelArtifactPaths
    .map((path: string) => projectMarkdownFiles.find((file) => file.filePath === path))
    .filter((file): file is (typeof projectMarkdownFiles)[number] => Boolean(file));
  const novelArtifactContent = novelArtifactFiles.length > 0
    ? novelArtifactFiles.map((file) => file.contentMarkdown).join('\n\n')
    : '';
  const latestDetailedOutlineArtifactCard = selectLatestProjectCard(
    cards,
    String(project?.id || '').trim(),
    'artifact',
    (card) => String((card.data as Record<string, unknown>)?.kind || '').trim() === 'detailed_outline',
  );
  const latestDetailedOutlineArtifactData = latestDetailedOutlineArtifactCard?.data as Record<string, any> | undefined;
  const detailedOutlineArtifactPath = String(latestDetailedOutlineArtifactData?.filePath || '').trim();
  const detailedOutlineArtifactFile = detailedOutlineArtifactPath
    ? projectMarkdownFiles.find((file) => file.filePath === detailedOutlineArtifactPath)
    : undefined;
  const sessionDetailedOutlineDocuments = detailedOutlineArtifactFile
    ? [detailedOutlineArtifactFile]
    : detailedOutlineDocuments;
  const projectOutline = projectOutlineText(project);
  const hasNovelPreviewContent = Boolean(
    String(novelArtifactContent || project?.novel || '').trim()
      || projectOutline.trim()
      || projectMarkdownFiles.length > 0,
  ) || Boolean(novelDocument?.hasContent || novelDocument?.has_content || novelDocumentLength > 0);

  const projectFiles: PreviewFile[] = [];
  if (String(project?.novel || '').trim()) {
    projectFiles.push({
      id: 'project-novel',
      name: `${displayProjectTitle(project?.title, '项目')}-小说正文.md`,
      type: 'text',
      content: String(project?.novel || ''),
      source: '项目文稿',
      category: '小说',
      mimeType: 'text/markdown',
      updatedAt: Number(project?.updatedAt || 0),
    });
  }
  if (String(project?.script || '').trim()) {
    projectFiles.push({
      id: 'project-script',
      name: `${displayProjectTitle(project?.title, '项目')}-剧本.txt`,
      type: 'text',
      content: String(project?.script || ''),
      source: '项目文稿',
      category: '剧本',
      mimeType: 'text/plain',
      updatedAt: Number(project?.updatedAt || 0),
    });
  }
  for (const file of projectMarkdownFiles) {
    projectFiles.push({
      id: `project-markdown-file-${file.id}`,
      name: file.filePath || file.title || '项目文档.md',
      type: 'text',
      content: file.contentMarkdown,
      source: '项目文稿',
      category: file.kind === 'detailed_outline'
        ? '细纲'
        : file.kind === 'settings' || file.kind === 'foundation' || file.kind === 'outline'
          ? '总纲'
          : '项目文档',
      mimeType: 'text/markdown',
      updatedAt: Number(file.updatedAt || project?.updatedAt || 0),
    });
  }
  if (projectShots.length > 0) {
    projectFiles.push({
      id: 'project-storyboard',
      name: `${displayProjectTitle(project?.title, '项目')}-分镜表.json`,
      type: 'text',
      content: JSON.stringify(projectShots, null, 2),
      source: '项目数据',
      category: '分镜',
      mimeType: 'application/json',
      updatedAt: Number(project?.updatedAt || 0),
    });
  }
  if (project?.videoUrl) {
    projectFiles.push({
      id: 'project-video',
      name: `${displayProjectTitle(project?.title, '项目')}-预览视频.mp4`,
      type: 'video',
      url: project.videoUrl,
      source: '生成物',
      category: '视频',
    });
  }
  for (const asset of assets) {
    const normalizedType = ['image', 'video', 'audio'].includes(String(asset.type))
      ? String(asset.type) as PreviewFile['type']
      : asset.type === 'document'
        ? 'document'
        : 'other';
    projectFiles.push({
      id: `asset-${asset.id}`,
      name: asset.name,
      type: normalizedType,
      url: asset.url || asset.thumbnailUrl,
      thumbnailUrl: asset.thumbnailUrl,
      size: asset.fileSize,
      updatedAt: asset.createdAt,
      source: '项目素材',
      category: asset.category,
    });
  }

  return {
    script: scriptChapters.length > 0 ? { chapters: scriptChapters } : undefined,
    novel: hasNovelPreviewContent
      ? {
          title: `${String(
            latestNovelArtifactData?.title
              || novelDocument?.title
              || displayProjectTitle(project?.title, '小说正文'),
          )} - 小说`,
          novel: novelDocument ? undefined : novelArtifactContent || project?.novel,
          novelDocumentId: novelDocument?.id,
          novelDocumentLength,
          novelWindow,
          novelWindowLoading,
          novelWindowSaving,
          onRequestNovelWindow,
          onSaveNovelWindow,
          novelChapterDocuments: resolvedNovelChapterDocuments,
          novelChapterLoading,
          novelChapterSaving,
          onRequestNovelChapter,
          onSaveNovelChapter,
          onSplitNovel,
          outline: projectOutline,
          settingsDocuments,
          detailedOutlineDocuments: sessionDetailedOutlineDocuments,
          snapshots: uiState.novelSnapshots,
        }
      : undefined,
    skill: project?.activeSkillId
      ? {
          skillId: project.activeSkillId,
          title: 'Skill 规则与参考',
        }
      : undefined,
    files: projectFiles.length > 0 ? { files: projectFiles } : undefined,
    storyboard: storyboardRowsWithVoice.length > 0
      ? { rows: storyboardRowsWithVoice, title: `${displayProjectTitle(project?.title, '分镜表')} - 分镜表` }
      : undefined,
    image: {
      images: galleryImages,
      totalShots: projectShots.length,
      activeStyle: uiState.activeStyleId && uiState.activeStyleName
        ? {
            id: uiState.activeStyleId,
            name: uiState.activeStyleName,
            previewImageUrl: uiState.activeStylePreviewImageUrl || undefined,
          }
        : undefined,
    },
    voiceover: dashboardVoiceover,
    composite: timelineShots.length > 0 || Boolean(videoCardData?.videoUrl)
      ? {
          videoUrl: String(videoCardData?.videoUrl || project?.videoUrl || ''),
          thumbnailUrl: String(videoCardData?.thumbnailUrl || project?.cover || ''),
          duration: Number(videoCardData?.duration || timelineShots.reduce((sum, shot) => sum + shot.duration, 0)),
          timelineShots: Array.isArray(videoCardData?.timelineShots)
            ? videoCardData.timelineShots
            : timelineShots,
          previewDraft: uiState.previewDraft,
          previewAspectRatio: uiState.previewAspectRatio,
          previewAudioMode: uiState.previewAudioMode,
          previewSubtitleVisible: uiState.previewSubtitleVisible,
          previewBackgroundMusic: uiState.previewBackgroundMusic,
          comments,
        }
      : undefined,
    export: {
      ...(exportCardData ?? {}),
      chapterCount: Number(exportCardData?.chapterCount ?? projectChapters.length),
      shotCount: Number(exportCardData?.shotCount ?? projectShots.length),
    },
  };
}

// These conversion helpers are retained for legacy card payload compatibility.
void toAiActionText;

// Parse @ref:objectId or @objectId patterns inside markdown text nodes and render them as clickable tags.
function renderWithNodeRefs(content: unknown): React.ReactNode {
  const renderNode = (node: React.ReactNode): React.ReactNode => {
    if (typeof node === 'string' || typeof node === 'number') {
      const parts = String(node).split(/(@[\w-]+)/g);
      return parts.map((part, index) => {
        if (part.startsWith('@') && part.length > 1) {
          const nodeId = part.slice(1);
          return (
            <span
              key={index}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs font-medium cursor-pointer bg-[var(--color-accent-muted)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition mx-0.5"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('canvas:focusNode', { detail: { nodeId } }));
              }}
              title="定位到画布内容"
            >
              @{nodeId.slice(0, 12)}
            </span>
          );
        }
        return part;
      });
    }

    if (Array.isArray(node)) {
      return node.flatMap((child) => {
        const rendered = renderNode(child);
        return Array.isArray(rendered) ? rendered : [rendered];
      });
    }

    if (isValidElement(node)) {
      const children = (node.props as { children?: React.ReactNode }).children;
      if (children === undefined) {
        return node;
      }
      return cloneElement(node, {
        children: renderNode(children),
      } as Record<string, unknown>);
    }

    return node;
  };

  return renderNode(content as React.ReactNode);
}

const CHAT_MARKDOWN_COMPONENTS: Components = {
  p: ({ children }) => <p className="mb-0">{renderWithNodeRefs(children)}</p>,
};

function isNearChatBottom(element: HTMLElement, threshold = CHAT_FOLLOW_THRESHOLD): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

/** Keep progress user-facing and free of runtime/provider terminology. */
function ChatTurnStatus({ status }: { status?: string }) {
  return (
    <div className="home-chat-turn-status" role="status" aria-live="polite">
      {status?.trim() || '正在处理你的请求...'}
    </div>
  );
}

interface NovelImportDialogProps {
  open: boolean;
  menuRef: React.RefObject<HTMLDivElement | null>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  loading: boolean;
  error: string;
  onClose: () => void;
  onFileChange: (
    event: React.ChangeEvent<HTMLInputElement>,
    importAsProject: boolean,
  ) => void;
}

function NovelImportDialog({
  open,
  menuRef,
  inputRef,
  loading,
  error,
  onClose,
  onFileChange,
}: NovelImportDialogProps) {
  const [importAsProject, setImportAsProject] = useState(false);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--color-media-overlay)] px-4" onClick={onClose}>
      <div
        ref={menuRef}
        className="w-full max-w-sm rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-bg-tertiary)] p-4 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-base font-medium text-[var(--color-workspace-secondary)]">上传小说</div>
            <div className="mt-1 text-xs text-[var(--color-workspace-muted)]">默认只导入 TXT 文件，不修改当前小说</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--color-workspace-muted)] hover:text-[var(--color-text-primary)] transition"
            aria-label="关闭上传小说菜单"
          >
            <X size={16} />
          </button>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept=".txt,text/plain"
          className="home-chat-import-input hidden"
          onChange={(event) => onFileChange(event, importAsProject)}
        />

        <button
          type="button"
          disabled={loading}
          onClick={() => inputRef.current?.click()}
          className="mt-5 w-full rounded-[var(--r-md)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] transition hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? '正在导入...' : '选择小说文件'}
        </button>

        {error && (
          <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--color-danger-muted)] bg-[var(--color-danger-muted)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <label className="mt-4 flex items-start gap-2 text-xs text-[var(--color-workspace-secondary)]">
          <input
            type="checkbox"
            checked={importAsProject}
            onChange={(event) => setImportAsProject(event.target.checked)}
            disabled={loading}
            className="mt-0.5 accent-[var(--color-accent)]"
          />
          <span>
            <strong className="font-medium text-[var(--color-workspace-text)]">导入为新小说项目</strong>
            <span className="block mt-1 text-[var(--color-workspace-muted)]">新建项目并拆分章节</span>
          </span>
        </label>
      </div>
    </div>
  );
}

type QueuedChatMessage = {
  id: string;
  text: string;
};

type ImportedNovelReference = {
  id: string;
  title: string;
  charCount: number;
};

function mergeChatPrompts(...prompts: string[]): string {
  return prompts
    .map((prompt) => prompt.trim())
    .filter(Boolean)
    .join('\n\n');
}

export function resolvePersistedCardData(
  payloadData: Record<string, unknown>,
  persistedData?: Record<string, unknown>,
): Record<string, unknown> {
  if (!persistedData) return payloadData;

  const resolved = {
    ...payloadData,
    ...persistedData,
  };

  // Conversion actions temporarily clear chapters, but outline cards still
  // need them to pass the renderability check while showing the novel/script.
  if (
    (!Array.isArray(resolved.chapters) || resolved.chapters.length === 0)
    && Array.isArray(payloadData.chapters)
    && payloadData.chapters.length > 0
  ) {
    resolved.chapters = payloadData.chapters;
  }

  return resolved;
}

function renderTimelineCardSegments(
  itemId: string,
  content: string,
  contentClassName: string,
  send: (projectId: string, text: string, options?: ChatSendOptions) => void,
  loadChapters: () => Promise<void>,
  project?: ReturnType<typeof useProjectStore.getState>['project'],
  projectId?: string,
  sessionId?: string,
  fallbackCard?: RichCardPayload,
  ensureProjectContext?: (projectId: string) => Promise<void>,
) {
  void loadChapters;
  const segments = extractRichContentSegments(content, fallbackCard);
  const cardStore = useCardStore.getState();

  const effectiveCards = segments.flatMap((segment, segmentIndex) => {
    if (segment.kind !== 'card') return [];
    const { card } = segment;
    const cardId = `${itemId}_card_${segmentIndex}`;
    const existing = cardStore.getCard(cardId);
    const existingData = existing?.data && Object.keys(existing.data).length > 0 ? existing.data : undefined;
    const persistedRequirement = card.type === 'requirement'
      ? extractProjectUiState(project?.requirementData).requirementAnswers?.[cardId]
      : undefined;
    const baseData = (existingData ?? {
      ...card.data,
      ...(persistedRequirement ? {
        answers: persistedRequirement.answers,
        status: 'submitted',
      } : {}),
    }) as Record<string, any>;
    const data = baseData;
    if (!hasRenderableRichCard(card.type, data)) {
      return [];
    }
    return [{
      segmentIndex,
      cardId,
      card: ({ ...card, data } as unknown as RichCardPayload),
      data,
    }];
  });

  const hasVisibleText = segments.some((segment) => segment.kind === 'text' && sanitizeAssistantDisplayText(segment.content).trim());
  if (!hasVisibleText && effectiveCards.length === 0) return null;

  return (
    <div
      className="home-chat-assistant-flow"
    >
      {segments.map((segment, segmentIndex) => {
        if (segment.kind === 'text') {
          const segmentText = sanitizeAssistantDisplayText(segment.content);
          if (!segmentText.trim()) return null;
          return (
            <div
              key={`text-${segmentIndex}`}
              style={{ order: segmentIndex }}
            >
              <MarkdownContent
                className={contentClassName}
                projectId={projectId}
                sessionId={sessionId}
                messageId={itemId}
                components={CHAT_MARKDOWN_COMPONENTS}
              >
                {segmentText}
              </MarkdownContent>
            </div>
          );
        }

        const cardEntry = effectiveCards.find((entry) => entry.segmentIndex === segmentIndex);
        if (!cardEntry) return null;
        const { card, cardId, data } = cardEntry;
        return (
          <div key={cardId} style={{ order: segmentIndex, minWidth: 0 }}>
            <PersistedRichCardRenderer
              cardId={cardId}
              messageId={itemId}
              projectId={projectId ?? ''}
              sessionId={sessionId}
              payload={{ ...card, data } as RichCardPayload}
              onAction={async (action, payload: any, meta: any) => {
                if (!projectId) return;
                if (ensureProjectContext) {
                  await ensureProjectContext(projectId);
                }
                const cardState = useCardStore.getState();
                const projectStore = useProjectStore.getState();
                const patchCard = (patch: Record<string, unknown>, status?: 'generating' | 'ready' | 'confirmed' | 'rejected' | 'error') => {
                  cardState.updateCardData(cardId, patch);
                  if (status) {
                    cardState.setCardStatus(cardId, status);
                  }
                };
                const ctx: CardActionContext = {
                  projectId,
                  sessionId,
                  cardId,
                  timelineItemId: itemId,
                  cardState: {
                    getCard: (id) => cardState.getCard(id),
                    setCardStatus: (id, s) => cardState.setCardStatus(id, s),
                    updateCardData: (id, d) => cardState.updateCardData(id, d),
                    removeCard: (id) => cardState.removeCard(id),
                  },
                  projectStore,
                  send: (text, options) => {
                    void send(projectId, text, options);
                  },
                  loadChapters: async () => {
                    await projectStore.loadChapters();
                  },
                  patchCard,
                };
                return dispatchCardAction(action, payload as RichCardPayload, meta, ctx);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

interface PersistedRichCardRendererProps {
  cardId: string;
  messageId: string;
  projectId: string;
  sessionId?: string;
  payload: RichCardPayload;
  onAction: (action: string, payload: any, meta?: Record<string, unknown>) => void;
}

/**
 * Card rendering must stay pure. Persist a newly observed card after commit,
 * otherwise Zustand subscribers can synchronously re-render this tree while
 * it is still rendering and trigger React's update-depth guard.
 */
function PersistedRichCardRenderer({
  cardId,
  messageId,
  projectId,
  sessionId,
  payload,
  onAction,
}: PersistedRichCardRendererProps) {
  // Subscribe to a primitive version instead of returning the mutable card
  // object from the external store. This keeps React's snapshot stable while
  // still re-rendering after card actions update data/status.
  const persistedUpdatedAt = useCardStore((state) => state.cards[cardId]?.updatedAt ?? 0);
  const persistedCard = useCardStore.getState().cards[cardId];
  const hydratedCardRef = useRef<string | null>(null);
  void persistedUpdatedAt;

  useEffect(() => {
    if (hydratedCardRef.current === cardId) return;
    hydratedCardRef.current = cardId;

    const store = useCardStore.getState();
    const existingCard = store.getCard(cardId);
    if (existingCard) {
      if (sessionId && !existingCard.sessionId) {
        store.setCard(cardId, { sessionId });
      }
      return;
    }

    // Defer hydration one microtask so a batch of cards observed during a
    // history replay cannot synchronously cascade updates into the render.
    queueMicrotask(() => {
      const currentStore = useCardStore.getState();
      const existingCard = currentStore.getCard(cardId);
      if (existingCard) {
        if (sessionId && !existingCard.sessionId) {
          currentStore.setCard(cardId, { sessionId });
        }
        return;
      }
      currentStore.setCard(cardId, {
        id: cardId,
        messageId,
        sessionId,
        projectId,
        type: payload.type as Exclude<RichCardPayload['type'], 'unknown'>,
        status: (payload.data as any)?.status === 'submitted' ? 'confirmed' : (payload.data as any)?.status || 'ready',
        data: payload.data,
      });
    });
    // Card identity is stable for a timeline item. Do not use payload.data
    // here: parsing the same marker creates a new object on every render.
    // The existing card store value is the source of truth after hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId, messageId, payload.type, projectId, sessionId]);

  return (
    <RichCardRenderer
      cardId={cardId}
      payload={{
        ...payload,
        data: resolvePersistedCardData(
          payload.data as Record<string, unknown>,
          persistedCard?.data as Record<string, unknown> | undefined,
        ),
      }}
      onAction={onAction}
    />
  );
}

type RichContentSegment =
  | { kind: 'text'; content: string }
  | { kind: 'card'; card: RichCardPayload };

function parseRichCardPayload(value: unknown): RichCardPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const type = String(record.type ?? record.card_type ?? '').trim();
  const data = record.data ?? record.card_data;
  if (!type || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!hasRenderableRichCard(type, data)) return null;
  return {
    type: type as RichCardPayload['type'],
    data,
  } as RichCardPayload;
}

function parseStandaloneRichCard(content: string): RichCardPayload | null {
  const normalized = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!normalized.startsWith('{') || !normalized.endsWith('}')) return null;
  try {
    return parseRichCardPayload(JSON.parse(normalized));
  } catch {
    return null;
  }
}

// Keep card markers in their original position instead of collecting every
// card after the assistant text. This is what preserves stream chronology.
function extractRichContentSegments(content: string, fallbackCard?: RichCardPayload): RichContentSegment[] {
  const segments: RichContentSegment[] = [];
  const markerPattern = /<!--CARD([\s\S]*?)-->/g;
  let lastIndex = 0;
  let foundMarker = false;

  for (const match of content.matchAll(markerPattern)) {
    foundMarker = true;
    const markerIndex = match.index ?? 0;
    const textBefore = content.slice(lastIndex, markerIndex);
    if (textBefore) {
      segments.push({ kind: 'text', content: textBefore });
    }

    const jsonStr = match[1];
    try {
      const parsed = parseRichCardPayload(JSON.parse(jsonStr));
      if (parsed) segments.push({ kind: 'card', card: parsed });
    } catch {
      // A malformed protocol marker is internal data; never expose it.
    }

    lastIndex = markerIndex + match[0].length;
  }

  const textAfter = content.slice(lastIndex);
  const standaloneCard = !foundMarker ? parseStandaloneRichCard(content) : null;
  if (standaloneCard) {
    segments.push({ kind: 'card', card: standaloneCard });
  } else if (textAfter) {
    segments.push({ kind: 'text', content: textAfter });
  }

  if (
    fallbackCard
    && hasRenderableRichCard(fallbackCard.type, fallbackCard.data)
    && !segments.some((segment) => segment.kind === 'card')
  ) {
    segments.push({ kind: 'card', card: fallbackCard });
  }

  return segments;
}

function chaptersToScriptCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): ScriptCardData | null {
  if (!projectState.project) {
    return null;
  }
  const chapters = projectState.chapters ?? [];

  return {
    title: displayProjectTitle(projectState.project.title, '剧本创作'),
    subtitle: `${chapters.length} 章`,
    status: 'ready',
    chapters: chapters.map((chapter, index) => ({
      id: chapter.id || `ch_${index + 1}`,
      title: chapter.title || `第${index + 1}章`,
      content: chapter.description || chapter.shots
        .map((shot) => toDisplayText(shot.prompt || shot.description || shot.notes))
        .filter(Boolean)
        .join('\n\n'),
      confirmed: chapter.shots.length > 0 ? chapter.shots.every((shot) => shot.status === 'completed') : false,
    })),
  };
}

void chaptersToScriptCardData;

function chaptersToStoryboardCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): StoryboardTableCardData | null {
  if (!projectState.project) {
    return null;
  }
  const chapters = projectState.chapters ?? [];
  const rows: StoryboardRow[] = [];
  let shotNo = 1;

  chapters.forEach((chapter) => {
    chapter.shots.forEach((shot) => {
      rows.push({
        id: shot.id || `shot_${shotNo}`,
        shotNo: shotNo++,
        description: toDisplayText(shot.description || shot.prompt),
        scene: chapter.title || `第${chapter.index + 1}章`,
        camera: toDisplayText(shot.cameraAngle),
        characters: Array.isArray(shot.characterIds) ? shot.characterIds.join(', ') : '',
        dialogue: toDisplayText(shot.dialogue),
        duration: '3s',
        notes: toDisplayText(shot.notes),
        prompt: toDisplayText(shot.prompt || shot.description),
      });
    });
  });

  return {
    title: projectArtifactTitle(projectState.project.title, '分镜列表'),
    subtitle: `${rows.length} 镜`,
    status: 'ready',
    rows,
  };
}

void chaptersToStoryboardCardData;

function chaptersToCharacterCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): Extract<RichCardPayload, { type: 'character_manager' }>['data'] | null {
  if (!projectState.project) {
    return null;
  }
  const characterLibrary = Array.isArray(projectState.characterLibrary)
    ? projectState.characterLibrary
    : [];
  if (characterLibrary.length > 0) {
    const characters = characterLibrary.map((character: Record<string, any>, index: number) => ({
      id: String(character.id ?? `char_${index + 1}`),
      name: toDisplayText(character.name) || `角色${index + 1}`,
      description: toDisplayText(character.description),
      avatar: toDisplayText(character.imageUrl || character.avatar),
      role: (toDisplayText(character.role) as any) || 'supporting',
      traits: toStringList(character.traits),
      confirmed: Boolean(character.confirmed),
    }));

    return {
      title: projectArtifactTitle(projectState.project.title, '角色参考'),
      subtitle: `${characters.length} 个角色`,
      status: characters.length > 0 && characters.every((character) => character.confirmed) ? 'confirmed' : 'ready',
      characters,
    };
  }

  const chapters = projectState.chapters ?? [];
  if (chapters.length === 0) {
    return null;
  }

  const sourceText = chapters
    .map((chapter) => `${chapter.title} ${chapter.description || ''} ${chapter.shots.map((shot) => `${shot.description} ${shot.prompt} ${shot.dialogue || ''}`).join(' ')}`)
    .join(' ');

  const characterSpecs = [
    { id: 'char_protagonist', name: '主角', role: 'protagonist' as const, keywords: ['主角', '他', '她'] },
    { id: 'char_mystery', name: '神秘人', role: 'supporting' as const, keywords: ['神秘人', '神秘的身影', '神秘'] },
    { id: 'char_robed', name: '黑袍人', role: 'antagonist' as const, keywords: ['黑袍人', '黑袍'] },
    { id: 'char_guard', name: '卫兵', role: 'supporting' as const, keywords: ['卫兵', '士兵'] },
    { id: 'char_vendor', name: '小贩', role: 'supporting' as const, keywords: ['小贩', '孩子', '路人'] },
  ];

  const characters = characterSpecs
    .filter((spec) => spec.keywords.some((keyword) => sourceText.includes(keyword)))
    .map((spec, index) => ({
      id: spec.id,
      name: spec.name,
      description: `${spec.name}在当前章节中出现，适合进入角色确认流程。`,
      avatar: '',
      role: spec.role,
      traits: [spec.name, `第${index + 1}个确认项`],
      confirmed: false,
    }));

  if (characters.length === 0) {
    return null;
  }

  return {
    title: projectArtifactTitle(projectState.project.title, '角色参考'),
    subtitle: `${characters.length} 个角色`,
    status: 'ready',
    characters,
  };
}

void chaptersToCharacterCardData;

function inferSceneTimeOfDay(text: string): string {
  if (/夕阳|黄昏|傍晚/.test(text)) return '黄昏';
  if (/夜|黑夜|夜晚/.test(text)) return '夜晚';
  if (/清晨|黎明|早晨/.test(text)) return '清晨';
  return '白天';
}

function inferSceneMood(text: string): string {
  if (/繁华|热闹|喧嚣/.test(text)) return '热闹';
  if (/阴冷|压抑|阴森/.test(text)) return '压抑';
  if (/神秘|诡异/.test(text)) return '神秘';
  if (/紧张|危险/.test(text)) return '紧张';
  if (/壮丽|史诗/.test(text)) return '壮丽';
  return '中性';
}

function chaptersToSceneCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): Extract<RichCardPayload, { type: 'scene_manager' }>['data'] | null {
  if (!projectState.project) {
    return null;
  }
  const sceneLibrary = Array.isArray(projectState.sceneLibrary)
    ? projectState.sceneLibrary
    : [];
  if (sceneLibrary.length > 0) {
    const scenes = sceneLibrary.map((scene: Record<string, any>, index: number) => ({
      id: String(scene.id ?? `scene_${index + 1}`),
      name: toDisplayText(scene.name) || `场景${index + 1}`,
      description: toDisplayText(scene.description),
      timeOfDay: toDisplayText(scene.timeOfDay),
      mood: toDisplayText(scene.mood),
      characters: toStringList(scene.characterIds),
      imageUrl: toDisplayText(scene.imageUrl),
      confirmed: Boolean(scene.confirmed),
    }));

    return {
      title: projectArtifactTitle(projectState.project.title, '场景参考'),
      subtitle: `${scenes.length} 个场景`,
      status: scenes.length > 0 && scenes.every((scene) => scene.confirmed) ? 'confirmed' : 'ready',
      scenes,
    };
  }

  const chapters = projectState.chapters ?? [];
  if (chapters.length === 0) {
    return null;
  }

  const scenes = chapters.map((chapter, index) => {
    const text = `${chapter.title || ''} ${chapter.description || ''}`;
    return {
      id: chapter.id || `scene_${index + 1}`,
      name: chapter.title || `第${index + 1}章`,
      description: chapter.description || '',
      timeOfDay: inferSceneTimeOfDay(text),
      mood: inferSceneMood(text),
      characters: text.includes('主角') ? ['主角'] : [],
      imageUrl: '',
      confirmed: false,
    };
  });

  return {
    title: projectArtifactTitle(projectState.project.title, '场景参考'),
    subtitle: `${scenes.length} 个场景`,
    status: 'ready',
    scenes,
  };
}

void chaptersToSceneCardData;

const IMAGE_GALLERY_PAGE_SIZE = 6;

function chaptersToImageGalleryCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
  page = 1,
): ImageGalleryCardData | null {
  if (!projectState.project) {
    return null;
  }

  const uiState = extractProjectUiState(projectState.project.requirementData);
  const confirmedShotIds = new Set(
    (uiState.galleryConfirmedShotIds ?? []).map((id) => String(id)),
  );
  const chapters = projectState.chapters ?? [];

  const images: ImageGalleryCardData['images'] = [];
  let shotNo = 1;

  // 从后端章节/shots构建图库，用 requirementData 中的 confirmedShotIds 恢复确认状态
  chapters.forEach((chapter, chapterIndex) => {
    chapter.shots.forEach((shot, shotIndex) => {
      const url = toDisplayText(shot.imageUrl);
      const description = toDisplayText(shot.description || shot.prompt || shot.notes || chapter.title || '');
      const shotId = String(shot.id || '').trim();
      images.push({
        id: shotId || `gallery_${chapterIndex + 1}_${shotIndex + 1}`,
        shotId: shotId || undefined,
        chapterId: chapter.id,
        source: 'shot',
        shotNo,
        url,
        description: description || `镜头 ${shotNo}`,
        duration: '3s',
        status: confirmedShotIds.has(shotId)
          ? 'confirmed'
          : shot.status === 'generating'
            ? 'generating'
            : 'ready',
      });
      shotNo += 1;
    });
  });

  if (images.length === 0) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(images.length / IMAGE_GALLERY_PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, page || 1), totalPages);
  const start = (currentPage - 1) * IMAGE_GALLERY_PAGE_SIZE;
  const currentImages = images.slice(start, start + IMAGE_GALLERY_PAGE_SIZE);
  const status: ImageGalleryCardData['status'] = currentImages.every((img) => img.status === 'confirmed')
    ? 'confirmed'
    : currentImages.some((img) => img.status === 'generating')
      ? 'generating'
      : 'ready';

  return {
    title: projectArtifactTitle(projectState.project.title, '分镜画廊'),
    subtitle: `${images.length} 张图`,
    images: currentImages,
    status,
    currentPage,
    totalPages,
  };
}

void chaptersToImageGalleryCardData;

type VoiceoverProjectState = Pick<
  ReturnType<typeof useProjectStore.getState>,
  'project' | 'chapters'
>;

function chaptersToVoiceoverCardData(
  projectState: VoiceoverProjectState,
): Extract<RichCardPayload, { type: 'voiceover' }>['data'] | null {
  if (!projectState.project) return null;
  const uiState = extractProjectUiState(projectState.project.requirementData);
  const voiceoverOverrides = uiState.voiceoverOverrides ?? {};
  const voiceoverConfirmed = uiState.voiceoverConfirmed === true;
  const chapters = projectState.chapters ?? [];
  const items = chapters.flatMap((chapter, chapterIndex) => (
    chapter.shots.map((shot, shotIndex) => {
      const dialogue = toDisplayText(shot.dialogue || shot.prompt || shot.description);
      if (!dialogue) return null;
      const sceneText = `${chapter.title || ''} ${shot.description || shot.prompt || ''}`;
      const override = voiceoverOverrides[shot.id] ?? {};
      return {
        id: shot.id || `voice_${chapterIndex + 1}_${shotIndex + 1}`,
        character: /主角|他|她/.test(sceneText) ? '主角' : /黑袍人|神秘人|卫兵/.test(sceneText) ? '配角' : '旁白',
        dialogue,
        voiceType: /黑袍|卫兵|男性/.test(sceneText) ? '男中音' : '女中音',
        emotion: /紧张|危险|压抑/.test(sceneText) ? '坚定' : /温暖|轻松/.test(sceneText) ? '温柔' : '平静',
        duration: '3s',
        ...override,
      };
    }).filter(Boolean)
  ));

  if (items.length === 0) return null;

  return {
    title: projectArtifactTitle(projectState.project.title, '配音方案'),
    subtitle: `${items.length} 条配音`,
    status: voiceoverConfirmed ? 'confirmed' : 'ready',
    items: items as any,
  };
}

void chaptersToVoiceoverCardData;

function chaptersToExportResultCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): Extract<RichCardPayload, { type: 'export_result' }>['data'] | null {
  if (!projectState.project) return null;
  const uiState = extractProjectUiState(projectState.project.requirementData);
  const chapters = projectState.chapters ?? [];
  if (chapters.length === 0) return null;
  const persistedDownloadUrl = String(uiState.exportDownloadUrl || '').trim();
  const durableDownloadUrl = persistedDownloadUrl
    && !persistedDownloadUrl.startsWith('blob:')
    && !persistedDownloadUrl.startsWith('data:')
    ? persistedDownloadUrl
    : '';

  return {
    title: projectArtifactTitle(projectState.project.title, '导出结果'),
    subtitle: `${chapters.length} 章 · 准备导出`,
    status: durableDownloadUrl ? 'confirmed' : 'ready',
    formats: DEFAULT_EXPORT_FORMATS,
    selectedFormat: uiState.selectedExportFormat || 'mp4',
    downloadUrl: durableDownloadUrl || undefined,
  };
}

void chaptersToExportResultCardData;

function chaptersToVideoPreviewCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): Extract<RichCardPayload, { type: 'video_preview' }>['data'] | null {
  const project = projectState.project;
  if (!project) return null;
  const uiState = extractProjectUiState(project.requirementData);
  const videoUrl = project.videoUrl || uiState.videoUrl || '';

  const chapters = projectState.chapters ?? [];
  const shotCount = chapters.reduce((sum, chapter) => sum + (chapter.shots?.length || 0), 0);
  const chapterCount = chapters.length || project.chapterCount || 0;
  if (!videoUrl) {
    return null;
  }

  let thumbnailUrl = project.cover || '';
  if (!thumbnailUrl) {
    for (const chapter of chapters) {
      for (const shot of chapter.shots) {
        const imageUrl = toDisplayText(shot.imageUrl);
        if (imageUrl) {
          thumbnailUrl = imageUrl;
          break;
        }
      }
      if (thumbnailUrl) break;
    }
  }

  const duration = Math.max(shotCount || project.shotCount || 1, 1) * 3;

  return {
    projectId: project.id,
    title: projectArtifactTitle(project.title, '动态预览'),
    subtitle: videoUrl
      ? `${chapterCount || 0} 章 · ${shotCount || project.shotCount || 0} 镜`
      : `${chapterCount || 0} 章 · 等待生成`,
    videoUrl,
    thumbnailUrl,
    duration,
    width: 1920,
    height: 1080,
    status: uiState.videoConfirmed ? 'confirmed' : 'ready',
  };
}

function chaptersToTemplateSelectorCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
): Extract<RichCardPayload, { type: 'template_selector' }>['data'] | null {
  if (!projectState.project) return null;
  const chapters = projectState.chapters ?? [];
  if (chapters.length === 0) return null;

  return {
    title: projectArtifactTitle(projectState.project.title, '模板选择'),
    templates: [
      { id: 'storyboard-default', name: '标准分镜模板', description: '适合章节转分镜的默认模板', icon: 'sparkles', category: '国风', popularity: 92 },
      { id: 'character-focus', name: '角色优先模板', description: '角色 · 场景，适合人物驱动故事', icon: 'heart', category: '言情', popularity: 78 },
      { id: 'cinematic-board', name: '电影感模板', description: '强化镜头语言和节奏感', icon: 'palette', category: '悬疑', popularity: 84 },
    ],
    selectedId: projectState.project.selectedTemplateId || 'storyboard-default',
  };
}

void chaptersToTemplateSelectorCardData;

function chaptersToProgressCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
  _text: string,
): Extract<RichCardPayload, { type: 'progress' }>['data'] | null {
  if (!projectState.project) return null;
  const chapters = projectState.chapters ?? [];
  if (chapters.length === 0) return null;

  const shotCount = chapters.reduce((sum, chapter) => sum + chapter.shots.length, 0);
  const hasImages = chapters.some((ch) => ch.shots.some((s) => !!s.imageUrl));
  const hasVoiceover = chapters.some((ch) => ch.shots.some((s) => !!s.audioUrl));
  const hasVideo = !!projectState.project.videoUrl;
  const uiState = extractProjectUiState(projectState.project.requirementData);
  const hasExport = !!uiState.exportDownloadUrl;

  // 基于真实数据推断当前阶段，不再依赖文本匹配
  let currentStage: 'script' | 'storyboard' | 'image' | 'voice' | 'compose' | 'export';
  if (hasExport) currentStage = 'export';
  else if (hasVideo) currentStage = 'compose';
  else if (hasVoiceover) currentStage = 'voice';
  else if (hasImages) currentStage = 'image';
  else currentStage = 'storyboard';

  const stageOrder = ['script', 'storyboard', 'image', 'voice', 'compose', 'export'] as const;
  const currentStageIndex = stageOrder.indexOf(currentStage);
  const getStageStatus = (stageId: (typeof stageOrder)[number]) => {
    const stageIndex = stageOrder.indexOf(stageId);
    if (stageIndex < 0) return 'pending' as const;
    if (stageIndex < currentStageIndex) return 'done' as const;
    if (stageIndex === currentStageIndex) return 'running' as const;
    return 'pending' as const;
  };

  return {
    title: projectArtifactTitle(projectState.project.title, '创作进度'),
    currentStage,
    stages: [
      { id: 'script', label: '剧本', icon: 'script', status: 'done', detail: `${chapters.length} 章` },
      { id: 'storyboard', label: '分镜', icon: 'storyboard', status: getStageStatus('storyboard'), detail: `${shotCount} 镜` },
      { id: 'image', label: '生图', icon: 'image', status: hasImages ? 'done' : getStageStatus('image') },
      { id: 'voice', label: '配音', icon: 'voice', status: hasVoiceover ? 'done' : getStageStatus('voice') },
      { id: 'compose', label: '合成', icon: 'compose', status: hasVideo ? 'done' : getStageStatus('compose') },
      { id: 'export', label: '导出', icon: 'export', status: hasExport ? 'done' : getStageStatus('export') },
    ],
  };
}

void chaptersToProgressCardData;

function chaptersToConfirmCardData(
  projectState: ReturnType<typeof useProjectStore.getState>,
  text: string,
): Extract<RichCardPayload, { type: 'confirm' }>['data'] | null {
  if (!projectState.project) return null;
  if (!/(确认|继续|选择|要不要|是否)/.test(text)) return null;
  const uiState = extractProjectUiState(projectState.project.requirementData);

  return {
    title: projectArtifactTitle(projectState.project.title, '继续执行'),
    description: /全部/.test(text)
      ? '是否继续处理全部内容？'
      : /部分/.test(text)
        ? '处理部分内容？'
        : '请选择下一步操作。',
    options: [
      { id: 'all', label: '全部生成', description: '继续完成所有步骤', variant: 'primary' },
      { id: 'partial', label: '部分生成', description: '重点章节', variant: 'secondary' },
      { id: 'skip', label: '跳过', description: '暂时跳过并继续', variant: 'danger' },
    ],
    selectedId: uiState.selectedDecisionId,
    status: 'ready',
  };
}

void chaptersToConfirmCardData;

function chaptersToErrorCardData(
  text: string,
): Extract<RichCardPayload, { type: 'error' }>['data'] | null {
  if (!/(错误|失败|异常|报错|不可用|无法)/.test(text)) return null;
  const trimmed = text.replace(/\s+/g, ' ').trim();
  const message = /^(404|401|403|5\d{2}|请求失败|网络错误|服务暂时不可用|项目不存在|无权访问|连接断开|AI服务暂时不可用|Agent处理失败)/.test(trimmed) && trimmed.length <= 80
    ? trimmed
    : '当前步骤暂时中断，请重新生成。';
  return {
    title: '当前步骤暂时中断',
    message,
    errorCode: /404/.test(text) ? '404' : /401/.test(text) ? '401' : 'GENERIC_ERROR',
    retryCount: 1,
    canRetry: true,
  };
}

void chaptersToErrorCardData;

function extractJsonObjectText(content: string): string | null {
  const trimmed = content.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }

  const objectMatch = trimmed.match(/\{[\s\S]*\}/);
  return objectMatch ? objectMatch[0].trim() : null;
}

function parseSplitScriptParagraphs(content: string): string[] {
  const text = content.trim();
  if (!text) return [];

  const scriptPart = text.replace(/\n?【?分段依据】?[\s\S]*$/u, '').trim();
  const paragraphs = scriptPart
    .split(/\n\s*\n+/)
    .map((item) => item.trim())
    .filter(Boolean);

  if (paragraphs.length > 0) {
    return paragraphs;
  }

  return scriptPart
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
}

void parseSplitScriptParagraphs;

function extractScriptSourceText(script: unknown): string {
  if (!script) return '';
  if (typeof script === 'string') {
    const trimmed = script.trim();
    if (!trimmed) return '';
    try {
      return extractScriptSourceText(JSON.parse(trimmed));
    } catch {
      return trimmed;
    }
  }
  if (Array.isArray(script)) {
    return script.map((item) => extractScriptSourceText(item)).filter(Boolean).join('\n\n');
  }
  if (typeof script === 'object') {
    const obj = script as Record<string, any>;
    if (Array.isArray(obj.chapters)) {
      return obj.chapters.map((chapter: Record<string, any>, index: number) => {
        const title = toDisplayText(chapter.title) || `第${index + 1}章`;
        const description = toDisplayText(chapter.description ?? chapter.content ?? chapter.text);
        const scenes = Array.isArray(chapter.scenes)
          ? chapter.scenes.map((scene: Record<string, any>) => toDisplayText(scene.description ?? scene.prompt ?? scene.content)).filter(Boolean).join('\n')
          : '';
        return [title, description, scenes].filter(Boolean).join('\n');
      }).filter(Boolean).join('\n\n');
    }

    const title = toDisplayText(obj.title ?? obj.name ?? obj.label);
    const description = toDisplayText(obj.description ?? obj.summary ?? obj.content ?? obj.text);
    if (title || description) {
      return [title, description].filter(Boolean).join('\n');
    }
  }
  return toDisplayText(script);
}

function buildScriptRegenerationSource(data: ScriptCardData): string {
  return (Array.isArray(data.chapters) ? data.chapters : [])
    .map((chapter, index) => {
      const title = toDisplayText(chapter.title) || `第${index + 1}章`;
      const content = toDisplayText(chapter.content).trim();
      return [title, content].filter(Boolean).join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

void buildScriptRegenerationSource;

function rebuildScriptCardData(
  currentData: ScriptCardData,
  paragraphs: string[],
  targetChapterId?: string,
): ScriptCardData | null {
  const chapters = Array.isArray(currentData.chapters) ? currentData.chapters : [];
  const nextParagraphs = paragraphs.map((item) => item.trim()).filter(Boolean);
  if (nextParagraphs.length === 0) return null;

  if (targetChapterId) {
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === targetChapterId);
    if (chapterIndex < 0) return null;
    const nextContent = nextParagraphs.join('\n\n').trim();
    if (!nextContent) return null;
    return {
      ...currentData,
      chapters: chapters.map((chapter) => (
        chapter.id === targetChapterId
          ? { ...chapter, content: nextContent, confirmed: false }
          : chapter
      )),
      status: 'ready',
    };
  }

  return {
    ...currentData,
    chapters: nextParagraphs.map((content, index) => {
      const existing = chapters[index];
      return {
        id: existing?.id || `ch_${Date.now()}_${index + 1}`,
        title: existing?.title || `第${index + 1}章`,
        content,
        confirmed: false,
      };
    }),
    status: 'ready',
  };
}

void rebuildScriptCardData;

function buildStoryboardRegenerationSource(
  projectState: ReturnType<typeof useProjectStore.getState>,
  currentData: StoryboardTableCardData,
): string {
  const projectScript = extractScriptSourceText(projectState.project?.script);
  if (projectScript.trim()) return projectScript;

  return (Array.isArray(currentData.rows) ? currentData.rows : [])
    .map((row, index) => {
      const shotNo = Number(row.shotNo) || index + 1;
      return [
        `镜头 ${shotNo}`,
        `画面：${toDisplayText(row.description)}`,
        `场景：${toDisplayText(row.scene)}`,
        `景别：${toDisplayText(row.camera)}`,
        `角色：${toDisplayText(row.characters)}`,
        `台词：${toDisplayText(row.dialogue)}`,
        `备注：${toDisplayText(row.notes)}`,
      ].filter((line) => !line.endsWith('：')).join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}

void buildStoryboardRegenerationSource;

function parseStoryboardGenerationRows(content: string): StoryboardRow[] {
  const jsonText = extractJsonObjectText(content);
  if (!jsonText) return [];

  try {
    const parsed = JSON.parse(jsonText);
    if (Array.isArray(parsed)) {
      return storyboardPlanToRows(parsed as Array<Record<string, unknown>>);
    }

    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, any>;
      if (Array.isArray(obj.storyboard)) {
        return storyboardPlanToRows(obj.storyboard);
      }
      if (Array.isArray(obj.shots)) {
        return storyboardPlanToRows(obj.shots);
      }

      const cameraKeys = Object.keys(obj)
        .filter((key) => /^camera_\d+$/i.test(key))
        .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]));
      if (cameraKeys.length > 0) {
        return cameraKeys.map((key, index) => {
          const shot = obj[key] || {};
          return {
            id: String(shot.id ?? shot.shot_id ?? `${key}_${index + 1}`),
            shotNo: Number(shot.shotNo ?? shot.shot_no ?? index + 1) || index + 1,
            description: toDisplayText(shot.content ?? shot.description ?? shot.prompt ?? ''),
            scene: toDisplayText(shot.scene ?? obj.global_config ?? ''),
            camera: toDisplayText(shot.camera ?? shot.cameraMotion ?? ''),
            characters: toDisplayText(shot.characters ?? shot.characterIds ?? shot.character_ids ?? ''),
            dialogue: toDisplayText(shot.dialogue ?? ''),
            duration: toDisplayText(shot.time ?? shot.duration ?? '3s') || '3s',
            notes: toDisplayText(shot.notes ?? ''),
            narration: toDisplayText(shot.narration ?? shot.subtitle ?? ''),
            prompt: toDisplayText(shot.prompt ?? shot.image_prompt ?? shot.visual_prompt ?? shot.content ?? shot.description),
            shotType: toDisplayText(shot.shot_type ?? shot.shotType),
            focalLength: toDisplayText(shot.focal_length ?? shot.focalLength),
            cameraMovement: toDisplayText(shot.motion ?? shot.camera_movement ?? shot.cameraMovement),
            composition: toDisplayText(shot.composition),
            action: toDisplayText(shot.action ?? shot.character_action ?? shot.characterAction),
            lighting: toDisplayText(shot.lighting),
            animationChain: toDisplayText(shot.animation_chain ?? shot.animationChain),
            physicsDetail: toDisplayText(shot.physics_detail ?? shot.physicsDetail),
            styleConsistency: toDisplayText(shot.style_consistency ?? shot.styleConsistency),
            energyLevel: toDisplayText(shot.energy_level ?? shot.energyLevel),
            sound: toDisplayText(shot.sound ?? shot.sound_design ?? shot.soundDesign),
            transition: toDisplayText(shot.transition ?? shot.transition_type ?? shot.transitionType),
          };
        });
      }
    }
  } catch {
    return [];
  }

  return [];
}

void parseStoryboardGenerationRows;

function mergeStoryboardRows(baseRows: StoryboardRow[], regeneratedRows: StoryboardRow[]): StoryboardRow[] {
  return regeneratedRows.map((row, index) => {
    const existing = baseRows[index];
    const description = toDisplayText(row.description || existing?.description);
    const scene = toDisplayText(row.scene || existing?.scene);
    const camera = toDisplayText(row.camera || existing?.camera);
    const characters = toDisplayText(row.characters || existing?.characters);
    const dialogue = toDisplayText(row.dialogue || existing?.dialogue);
    const duration = toDisplayText(row.duration || existing?.duration || '3s') || '3s';
    const notes = toDisplayText(row.notes || existing?.notes);

    return {
      ...existing,
      ...row,
      id: existing?.id || row.id || `shot_${index + 1}`,
      shotNo: index + 1,
      description,
      scene,
      camera,
      characters,
      dialogue,
      duration,
      notes,
      prompt: toDisplayText(row.prompt || existing?.prompt || description),
      imageUrl: existing?.imageUrl || row.imageUrl,
    };
  });
}

void mergeStoryboardRows;

function toStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => toDisplayText(item)).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[、,，/|]\s*/g)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeLookupKey(value: unknown): string {
  return toDisplayText(value)
    .toLowerCase()
    .replace(/[·•、,，:：/\\_\-\s]+/g, '');
}

function splitAiSections(content: string, headingPattern: RegExp): Array<{ title: string; body: string }> {
  const matches = [...content.matchAll(headingPattern)];
  if (matches.length === 0) {
    return [];
  }

  return matches.map((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? (matches[index + 1].index ?? content.length) : content.length;
    return {
      title: toDisplayText(match[1]).trim(),
      body: content.slice(start, end).trim(),
    };
  });
}

function collectLabelValues(body: string, labels: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  const lines = body
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim());

  let currentLabel: string | null = null;
  let currentValue: string[] = [];

  const flush = () => {
    if (!currentLabel) return;
    values[currentLabel] = currentValue.join('\n').trim();
    currentLabel = null;
    currentValue = [];
  };

  for (const line of lines) {
    if (!line) {
      if (currentLabel) {
        currentValue.push('');
      }
      continue;
    }

    const label = labels.find((candidate) => (
      line.startsWith(`${candidate}:`)
      || line.startsWith(`${candidate}：`)
      || line === candidate
    ));

    if (label) {
      flush();
      currentLabel = label;
      currentValue = [line.replace(new RegExp(`^${label}[:：]?\\s*`), '').trim()];
      continue;
    }

    if (currentLabel) {
      currentValue.push(line);
    }
  }

  flush();
  return values;
}

function buildNarrativeExtractionContext(projectStore: ReturnType<typeof useProjectStore.getState>) {
  return (projectStore.chapters ?? []).map((chapter, chapterIndex) => ({
    id: chapter.id || `chapter_${chapterIndex + 1}`,
    title: chapter.title || `第${chapterIndex + 1}章`,
    description: chapter.description || '',
    shots: chapter.shots.map((shot, shotIndex) => ({
      id: shot.id || `shot_${chapterIndex + 1}_${shotIndex + 1}`,
      title: shot.title || '',
      description: shot.description || '',
      prompt: shot.prompt || '',
      dialogue: shot.dialogue || '',
      notes: shot.notes || '',
      camera: shot.cameraAngle || '',
      chapterIndex,
      shotIndex,
    })),
  }));
}

void buildNarrativeExtractionContext;

function parseCharacterManagerResult(
  content: string,
  fallbackTitle: string,
  existingCharacters: Array<Record<string, any>> = [],
): Extract<RichCardPayload, { type: 'character_manager' }>['data'] | null {
  const sections = splitAiSections(content, /\*\*角色\d+[:：]([^*]+)\*\*/g);
  if (sections.length === 0) return null;

  const existingIdByName = new Map<string, string>(
    existingCharacters
      .map((character): [string, string] => [
        normalizeLookupKey(character?.name),
        String(character?.id ?? '').trim(),
      ])
      .filter(([, id]) => Boolean(id)),
  );

  const characters = sections.map((section, index) => {
    const fields = collectLabelValues(section.body, ['绘图提示词', '美术风格', '时代背景', '角色设定']);
    const displayName = section.title.replace(/^角色\d+[:：]\s*/, '').trim() || `角色${index + 1}`;
    const friendlyName = displayName.split(/[·•｜|]/).map((part) => part.trim()).filter(Boolean).pop() || displayName;
    const lookupKey = normalizeLookupKey(friendlyName);
    const description = fields['角色设定'] || fields['绘图提示词'] || section.body.split('\n').find((line) => line.trim()) || '';
    const roleSource = `${displayName} ${fields['角色设定']} ${fields['绘图提示词']}`;

    return {
      id: existingIdByName.get(lookupKey) || `char_${index + 1}`,
      name: friendlyName,
      description,
      avatar: '',
      role: /主角|女主|男主|主人公/.test(roleSource)
        ? 'protagonist'
        : /反派|黑袍|敌|对手|卫兵|守卫/.test(roleSource)
          ? 'antagonist'
          : 'supporting',
      traits: [fields['美术风格'], fields['时代背景']].filter(Boolean),
      imageUrl: '',
      confirmed: false,
    };
  });

  return {
    title: fallbackTitle || '角色列表',
    subtitle: `共 ${characters.length} 个角色`,
    status: 'ready',
    characters,
  } as Extract<RichCardPayload, { type: 'character_manager' }>['data'];
}

void parseCharacterManagerResult;

function parseSceneManagerResult(
  content: string,
  fallbackTitle: string,
  existingScenes: Array<Record<string, any>> = [],
): Extract<RichCardPayload, { type: 'scene_manager' }>['data'] | null {
  const sections = splitAiSections(content, /\*\*场景\d+[:：]([^*]+)\*\*/g);
  if (sections.length === 0) return null;

  const existingIdByName = new Map<string, string>(
    existingScenes
      .map((scene): [string, string] => [
        normalizeLookupKey(scene?.name),
        String(scene?.id ?? '').trim(),
      ])
      .filter(([, id]) => Boolean(id)),
  );

  const scenes = sections.map((section, index) => {
    const fields = collectLabelValues(section.body, ['美术风格', '场景描述', '时代背景', '其他要求']);
    const displayName = section.title.replace(/^场景\d+[:：]\s*/, '').trim() || `场景${index + 1}`;
    const lookupKey = normalizeLookupKey(displayName);
    const description = fields['场景描述'] || section.body.split('\n').find((line) => line.trim()) || '';
    const contextualText = `${displayName} ${description} ${fields['时代背景']} ${fields['其他要求']}`;

    return {
      id: existingIdByName.get(lookupKey) || `scene_${index + 1}`,
      name: displayName,
      description,
      timeOfDay: inferSceneTimeOfDay(contextualText),
      mood: fields['美术风格'] || inferSceneMood(contextualText),
      characters: [],
      imageUrl: '',
      confirmed: false,
    };
  });

  return {
    title: fallbackTitle || '场景列表',
    subtitle: `共 ${scenes.length} 个场景`,
    status: 'ready',
    scenes,
  } as Extract<RichCardPayload, { type: 'scene_manager' }>['data'];
}

void parseSceneManagerResult;

async function syncCharacterCardDataToBackend(
  projectId: string,
  cardData: Extract<RichCardPayload, { type: 'character_manager' }>['data'],
): Promise<Extract<RichCardPayload, { type: 'character_manager' }>['data']> {
  const syncedCharacters = [] as Array<Record<string, unknown>>;
  for (const character of cardData.characters) {
    try {
      const persisted = await persistCharacterRecord(projectId, character, Boolean(character.confirmed));
      syncedCharacters.push(persisted ? characterRecordToCardItem(persisted, character) : character);
    } catch (error) {
      console.error('character sync error:', error);
      syncedCharacters.push(character);
    }
  }

  const status = syncedCharacters.length > 0 && syncedCharacters.every((character) => Boolean(character.confirmed))
    ? 'confirmed'
    : 'ready';

  await useProjectStore.getState().loadCharacterLibrary();

  return {
    ...cardData,
    characters: syncedCharacters as any,
    status,
  } as Extract<RichCardPayload, { type: 'character_manager' }>['data'];
}

void syncCharacterCardDataToBackend;

async function syncSceneCardDataToBackend(
  projectId: string,
  cardData: Extract<RichCardPayload, { type: 'scene_manager' }>['data'],
): Promise<Extract<RichCardPayload, { type: 'scene_manager' }>['data']> {
  const syncedScenes = [] as Array<Record<string, unknown>>;
  for (const scene of cardData.scenes) {
    try {
      const persisted = await persistSceneRecord(projectId, scene, Boolean(scene.confirmed));
      syncedScenes.push(persisted ? sceneRecordToCardItem(persisted, scene) : scene);
    } catch (error) {
      console.error('scene sync error:', error);
      syncedScenes.push(scene);
    }
  }

  const status = syncedScenes.length > 0 && syncedScenes.every((scene) => Boolean(scene.confirmed))
    ? 'confirmed'
    : 'ready';

  await useProjectStore.getState().loadSceneLibrary();

  return {
    ...cardData,
    scenes: syncedScenes as any,
    status,
  } as Extract<RichCardPayload, { type: 'scene_manager' }>['data'];
}

void syncSceneCardDataToBackend;

function sceneRecordToCardItem(record: Record<string, any>, fallback: Partial<Record<string, any>> = {}): Record<string, unknown> {
  return {
    id: String(record.id ?? record.scene_id ?? record.sceneId ?? fallback.id ?? fallback.scene_id ?? fallback.sceneId ?? ''),
    name: toDisplayText(record.name ?? fallback.name),
    description: toDisplayText(record.description ?? fallback.description),
    timeOfDay: toDisplayText(record.timeOfDay ?? fallback.timeOfDay),
    mood: toDisplayText(record.mood ?? fallback.mood),
    characters: toStringList(record.characterIds ?? record.characters ?? fallback.characters),
    imageUrl: toDisplayText(record.imageUrl ?? fallback.imageUrl),
    confirmed: Boolean(record.confirmed ?? fallback.confirmed),
  };
}

function characterRecordToCardItem(record: Record<string, any>, fallback: Partial<Record<string, any>> = {}): Record<string, unknown> {
  return {
    id: String(record.id ?? fallback.id ?? ''),
    name: toDisplayText(record.name ?? fallback.name),
    description: toDisplayText(record.description ?? fallback.description),
    avatar: toDisplayText(record.avatar ?? record.imageUrl ?? fallback.avatar ?? ''),
    role: toDisplayText(record.role ?? fallback.role) || 'supporting',
    traits: toStringList(record.traits ?? fallback.traits),
    imageUrl: toDisplayText(record.imageUrl ?? fallback.imageUrl),
    confirmed: Boolean(record.confirmed ?? fallback.confirmed),
  };
}

const CHARACTER_NAME_CLEANUP_RE = /[\s·•\-_/，,。.!！?？:：()（）\[\]【】<>《》"'“”‘’]/g;

function normalizeCharacterName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(CHARACTER_NAME_CLEANUP_RE, '');
}

function mergeCharacterGroup(characters: Record<string, any>[]): Record<string, any> {
  const [primary, ...rest] = characters;
  const traits = Array.from(
    new Set(
      characters.flatMap((character) => toStringList(character.traits))
        .map((trait) => String(trait).trim())
        .filter(Boolean),
    ),
  );
  const descriptions = Array.from(
    new Set(
      characters.map((character) => toDisplayText(character.description)).filter(Boolean),
    ),
  );
  const rolePriority: Record<string, number> = { protagonist: 3, antagonist: 2, supporting: 1, extra: 0 };
  const selectedRole = characters.reduce((best, candidate) => (
    (rolePriority[String(candidate.role ?? '').trim()] ?? 0) > (rolePriority[String(best.role ?? '').trim()] ?? 0)
      ? candidate
      : best
  ), primary).role;

  return {
    ...primary,
    name: toDisplayText(characters.find((character) => toDisplayText(character.name))?.name ?? primary.name),
    description: descriptions.join(' / ') || toDisplayText(primary.description),
    role: toDisplayText(selectedRole) || toDisplayText(primary.role) || 'supporting',
    traits,
    avatar: toDisplayText(characters.find((character) => toDisplayText(character.avatar ?? character.imageUrl))?.avatar ?? characters.find((character) => toDisplayText(character.imageUrl))?.imageUrl ?? primary.avatar ?? ''),
    imageUrl: toDisplayText(characters.find((character) => toDisplayText(character.imageUrl))?.imageUrl ?? primary.imageUrl ?? ''),
    confirmed: characters.some((character) => Boolean(character.confirmed)),
    mergedFrom: rest.map((character) => String(character.id ?? character.name ?? '')).filter(Boolean),
  };
}

void mergeCharacterGroup;

function rewriteCharacterRefs(values: unknown, source: Record<string, any>, targetName: string): string[] {
  const refs = toStringList(values);
  const sourceId = normalizeCharacterName(source.id);
  const sourceName = normalizeCharacterName(source.name);
  const sourceAlias = normalizeCharacterName(`${source.name ?? ''}`);
  const sourceSet = new Set([sourceId, sourceName, sourceAlias].filter(Boolean));
  return refs.map((ref) => {
    const normalized = normalizeCharacterName(ref);
    if (sourceSet.has(normalized)) {
      return targetName;
    }
    return ref;
  });
}

void rewriteCharacterRefs;

function mergeSceneGroup(scenes: Record<string, any>[]): Record<string, any> {
  const [primary, ...rest] = scenes;
  const descriptions = Array.from(
    new Set(
      scenes.map((scene) => toDisplayText(scene.description)).filter(Boolean),
    ),
  );
  const characters = Array.from(
    new Set(
      scenes.flatMap((scene) => toStringList(scene.characterIds ?? scene.characters))
        .map((value) => String(value).trim())
        .filter(Boolean),
    ),
  );

  return {
    ...primary,
    name: toDisplayText(scenes.find((scene) => toDisplayText(scene.name))?.name ?? primary.name),
    description: descriptions.join(' / ') || toDisplayText(primary.description),
    timeOfDay: toDisplayText(scenes.find((scene) => toDisplayText(scene.timeOfDay))?.timeOfDay ?? primary.timeOfDay),
    mood: toDisplayText(scenes.find((scene) => toDisplayText(scene.mood))?.mood ?? primary.mood),
    characterIds: characters,
    characters,
    imageUrl: toDisplayText(scenes.find((scene) => toDisplayText(scene.imageUrl))?.imageUrl ?? primary.imageUrl ?? ''),
    confirmed: scenes.some((scene) => Boolean(scene.confirmed)),
    mergedFrom: rest.map((scene) => String(scene.id ?? scene.name ?? '')).filter(Boolean),
  };
}

void mergeSceneGroup;

async function persistSceneRecord(
  projectId: string,
  scene: Record<string, any>,
  confirmed: boolean,
) {
  const payload = {
    name: toDisplayText(scene.name),
    description: toDisplayText(scene.description),
    timeOfDay: toDisplayText(scene.timeOfDay),
    mood: toDisplayText(scene.mood),
    characterIds: toStringList(scene.characters),
    imageUrl: toDisplayText(scene.imageUrl),
    confirmed,
  };

  const sceneId = String(scene.id ?? '').trim();
  let existingSceneIds: Set<string> | null = null;
  if (sceneId) {
    const listRes = await api.listScenes(projectId);
    if (listRes.code === 0 && Array.isArray(listRes.data)) {
      existingSceneIds = new Set(listRes.data.map((item: any) => String(item?.id ?? '')));
    }
  }

  if (sceneId && existingSceneIds?.has(sceneId)) {
    const updateRes = await api.updateScene(projectId, sceneId, payload);
    if (updateRes.code === 0 && updateRes.data) {
      return updateRes.data as Record<string, any>;
    }
  }

  const createRes = await api.createScene(projectId, payload);
  if (createRes.code === 0 && createRes.data) {
    return createRes.data as Record<string, any>;
  }
  return null;
}

async function persistCharacterRecord(
  projectId: string,
  character: Record<string, any>,
  confirmed: boolean,
) {
  const payload = {
    name: toDisplayText(character.name),
    description: toDisplayText(character.description),
    role: toDisplayText(character.role) || 'supporting',
    traits: toStringList(character.traits),
    imageUrl: toDisplayText(character.imageUrl),
    confirmed,
  };

  const characterId = String(character.id ?? '').trim();
  let existingCharacterIds: Set<string> | null = null;
  if (characterId) {
    const listRes = await api.listCharacters(projectId);
    if (listRes.code === 0 && Array.isArray(listRes.data)) {
      existingCharacterIds = new Set(listRes.data.map((item: any) => String(item?.id ?? '')));
    }
  }

  if (characterId && existingCharacterIds?.has(characterId)) {
    const updateRes = await api.updateCharacter(projectId, characterId, payload);
    if (updateRes.code === 0 && updateRes.data) {
      return updateRes.data as Record<string, any>;
    }
  }

  const createRes = await api.createCharacter(projectId, payload as any);
  if (createRes.code === 0 && createRes.data) {
    return createRes.data as Record<string, any>;
  }
  return null;
}

function updateProjectVideoUrl(projectId: string, videoUrl: string) {
  const projectStore = useProjectStore.getState();
  const trimmedUrl = String(videoUrl || '').trim();
  if (!trimmedUrl) return;

  const currentProject = projectStore.project?.id === projectId
    ? projectStore.project
    : projectStore.projects.find((project) => project.id === projectId) ?? null;
  const nextRequirementData = buildProjectRequirementData(currentProject?.requirementData, {
    videoUrl: trimmedUrl,
  });

  if (projectStore.project?.id === projectId) {
    projectStore.setProject({
      ...projectStore.project,
      videoUrl: trimmedUrl,
      requirementData: nextRequirementData,
    });
  }

  projectStore.setProjects(projectStore.projects.map((project) => (
    project.id === projectId
      ? {
          ...project,
          videoUrl: trimmedUrl,
          requirementData: nextRequirementData,
        }
      : project
  )));

  void useProjectStore.getState().saveProject(projectId, {
    requirementData: nextRequirementData,
    updatedAt: Date.now(),
  }).catch((err) => {
    console.warn('[updateProjectVideoUrl] persist failed:', err);
  });
}

void updateProjectVideoUrl;

function mergeProjectMeta(projectId: string, updates: Record<string, unknown>, requirementData: string) {
  const projectStore = useProjectStore.getState();

  if (projectStore.project?.id === projectId) {
    projectStore.setProject({
      ...projectStore.project,
      ...updates,
      requirementData,
    } as any);
  }

  projectStore.setProjects(projectStore.projects.map((project) => (
    project.id === projectId
      ? {
          ...project,
          ...updates,
          requirementData,
        }
      : project
  )));
}

async function persistProjectMeta(projectId: string, updates: Record<string, unknown>) {
  const projectStore = useProjectStore.getState();
  const currentProject = projectStore.project?.id === projectId
    ? projectStore.project
    : projectStore.projects.find((project) => project.id === projectId) ?? null;
  const nextRequirementData = buildProjectRequirementData(currentProject?.requirementData, updates as any);
  mergeProjectMeta(projectId, updates, nextRequirementData);
  const savePayload: Record<string, unknown> = {
    requirementData: nextRequirementData,
    updatedAt: Date.now(),
  };
  if (typeof updates.status === 'string') {
    savePayload.status = updates.status;
  }
  if (typeof updates.requirementStatus === 'string') {
    savePayload.requirementStatus = updates.requirementStatus;
  }
  try {
    await useProjectStore.getState().saveProject(projectId, savePayload);
  } catch (err) {
    console.warn('[persistProjectMeta] failed:', err);
  }
}

void persistProjectMeta;

async function resolveAnimaticChapterIds(projectId: string): Promise<string[]> {
  const projectStore = useProjectStore.getState();
  const localChapters = projectStore.chapters ?? [];
  if (localChapters.length === 0) {
    return [];
  }

  try {
    const chaptersRes = await api.listChapters(projectId);
    const backendChapters = chaptersRes.code === 0 && Array.isArray(chaptersRes.data) ? chaptersRes.data : [];
    if (backendChapters.length === localChapters.length && backendChapters.length > 0) {
      const ids = backendChapters.map((chapter: Record<string, any>) => String(chapter.id || chapter.chapterId || '').trim()).filter(Boolean);
      if (ids.length === localChapters.length) {
        projectStore.setChapters(
          localChapters.map((chapter, index) => ({
            ...chapter,
            id: ids[index] || chapter.id,
          })),
        );
        return ids;
      }
    }
  } catch (err) {
    console.warn('[resolveAnimaticChapterIds] listChapters failed:', err);
  }

  await projectStore.syncChaptersToBackend(projectId);
  return (useProjectStore.getState().chapters ?? [])
    .map((chapter) => String(chapter.id || '').trim())
    .filter(Boolean);
}

void resolveAnimaticChapterIds;

async function waitForAnimaticCompletion(projectId: string, generationId: string, timeoutMs = 120000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const statusRes = await api.getAnimaticStatus(projectId, generationId);
    if (statusRes.code !== 0 || !statusRes.data) {
      throw new Error(statusRes.message || '获取视频生成状态失败');
    }

    const status = statusRes.data as Record<string, any>;
    const state = String(status.status || '').toLowerCase();
    const videoUrl = String(status.videoUrl || status.video_url || '').trim();

    if (state === 'error') {
      throw new Error(status.message || '视频生成失败');
    }

    if (state === 'completed') {
      if (videoUrl) {
        return { ...status, videoUrl };
      }

      const resultRes = await api.getAnimaticResult(projectId, generationId);
      if (resultRes.code === 0 && resultRes.data) {
        const result = resultRes.data as Record<string, any>;
        const resultVideoUrl = String(result.videoUrl || result.video_url || '').trim();
        if (resultVideoUrl) {
          return { ...status, ...result, videoUrl: resultVideoUrl };
        }
      }

      return status;
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  throw new Error('视频生成超时，请稍后重试');
}

void waitForAnimaticCompletion;

function AssistantHeader() {
  return (
    <div className="home-chat-assistant-header">
      {BOT_ICON}
      <span>{AI_NAME}</span>
    </div>
  );
}

function hasStandaloneCardPayload(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const record = parsed as Record<string, unknown>;
    const type = record.type ?? record.card_type;
    const data = record.data ?? record.card_data;
    return typeof type === 'string'
      && Boolean(type.trim())
      && Boolean(data && typeof data === 'object' && !Array.isArray(data));
  } catch {
    return false;
  }
}

function cardOnlyContent(
  item: { content: string; cardType?: string; cardData?: Record<string, unknown> },
): string {
  if (item.cardType && item.cardData) {
    return `<!--CARD${JSON.stringify({
      type: item.cardType,
      data: item.cardData,
    })}-->`;
  }
  return toPlainText(item.content).match(/<!--CARD[\s\S]*?-->/g)?.join('\n\n') ?? '';
}

function isCoveredByStreamingDraft(
  node: ChatConversationViewNode,
  draftContent: string,
  streamingMessageId?: string | null,
): boolean {
  if (node.kind !== 'message' || node.item.role !== 'assistant') return false;
  if (streamingMessageId && node.item.id === streamingMessageId) return true;
  const itemContent = node.item.content.trim();
  const draft = draftContent.trim();
  return Boolean(itemContent && draft && (draft === itemContent || draft.startsWith(itemContent)));
}

function sameTimelineNode(
  left: ChatConversationViewNode,
  right: ChatConversationViewNode,
): boolean {
  if (left.kind !== right.kind || left.key !== right.key) return false;
  if (left.kind === 'message' && right.kind === 'message') {
    return left.item.id === right.item.id
      && left.item.content === right.item.content
      && left.item.role === right.item.role
      && left.item.surfaceFinalized === right.item.surfaceFinalized
      && left.item.partial === right.item.partial;
  }
  if (left.kind === 'reasoning' && right.kind === 'reasoning') {
    return left.node.content === right.node.content
      && left.node.streaming === right.node.streaming
      && left.node.partial === right.node.partial;
  }
  if (left.kind === 'card' && right.kind === 'card') {
    return left.item.id === right.item.id
      && left.item.content === right.item.content
      && left.item.cardData === right.item.cardData;
  }
  if (left.kind === 'tool' && right.kind === 'tool') {
    const sameSubCalls = (left.root.subCalls?.length ?? 0) === (right.root.subCalls?.length ?? 0)
      && (left.root.subCalls ?? []).every((child, index) => {
        const other = right.root.subCalls?.[index];
        return other !== undefined
          && child.key === other.key
          && child.status === other.status
          && child.result === other.result
          && child.error === other.error;
      });
    return left.root.name === right.root.name
      && left.root.callId === right.root.callId
      && left.root.status === right.root.status
      && left.root.result === right.root.result
      && left.root.error === right.root.error
      && left.root.summary === right.root.summary
      && left.root.args === right.root.args
      && left.root.detail === right.root.detail
      && left.cardItem?.id === right.cardItem?.id
      && left.cardItem?.content === right.cardItem?.content
      && left.cardItem?.cardData === right.cardItem?.cardData
      && sameSubCalls;
  }
  return false;
}

function TimelineBlockContent({
  item,
  send,
  projectId,
  sessionId,
  loadChapters,
  project,
  ensureProjectContext,
}: {
  item: ChatConversationViewNode;
  send: (projectId: string, text: string, options?: ChatSendOptions) => void;
  projectId?: string;
  sessionId?: string;
  loadChapters: () => Promise<void>;
  project?: ReturnType<typeof useProjectStore.getState>['project'];
  ensureProjectContext?: (projectId: string) => Promise<void>;
}) {
  if (item.kind === 'reasoning') {
    const text = sanitizeReasoningDisplayText(item.node.content);
    if (!text) return null;
    return (
      <ReasoningRow
        text={text}
        running={item.node.streaming === true}
        partial={item.node.partial === true}
        testId={item.node.streaming
          ? 'canonical-reasoning-running'
          : `canonical-${item.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
      />
    );
  }

  if (item.kind === 'message') {
    const rawText = typeof item.item.content === 'string'
      ? item.item.content.trim()
      : toPlainText(item.item.content).trim();
    if (item.item.role === 'assistant' && !rawText) {
      return null;
    }
    if (item.item.role === 'user') {
      const text = sanitizeChatDisplayText(item.item.content);
      if (!text) return null;
      return (
        <div className="home-chat-message-user">
          {text}
        </div>
      );
    }

    if (item.item.role === 'assistant') {
      const safeText = sanitizeAssistantDisplayText(rawText);
      if (
        !safeText
        && !/<!--CARD[\s\S]*?-->/.test(rawText)
        && !hasStandaloneCardPayload(rawText)
      ) return null;
      const flow = renderTimelineCardSegments(
        item.item.id,
        safeText || rawText,
        'home-chat-assistant-content',
        send,
        loadChapters,
        project,
        projectId,
        sessionId,
        undefined,
        ensureProjectContext,
      );
      if (!flow) return null;
      return (
        <div className="home-chat-message-assistant">
          {item.showAssistantHeader && (
            <AssistantHeader />
          )}
          {flow}
        </div>
      );
    }
  }

  if (item.kind === 'card') {
    const text = toPlainText(item.item.content).trim();
    const fallbackCard = item.item.cardType && item.item.cardData
      ? {
          type: item.item.cardType as RichCardPayload['type'],
          data: item.item.cardData,
        } as RichCardPayload
      : undefined;
    const flow = renderTimelineCardSegments(
      item.item.id,
      text,
      'home-chat-tool-result-content',
      send,
      loadChapters,
      project,
      projectId,
      sessionId,
      fallbackCard,
        ensureProjectContext,
    );
    if (!flow) return null;
    return (
      <div className="home-chat-tool-card home-chat-tool-result-card">
        {item.showAssistantHeader && <AssistantHeader />}
        {flow}
      </div>
    );
  }

  if (item.kind === 'tool') {
    const root = item.root;
    const attachedCard = item.cardItem;
    // The tool row owns the lifecycle summary. Passing the full result text to
    // the attached card would render that same summary a second time above the
    // card, even though both values come from one tool/result event.
    const cardText = attachedCard ? cardOnlyContent(attachedCard) : '';
    const fallbackCard = attachedCard?.cardType && attachedCard.cardData
      ? {
          type: attachedCard.cardType as RichCardPayload['type'],
          data: attachedCard.cardData,
        } as RichCardPayload
      : undefined;
    const cardFlow = attachedCard
      ? renderTimelineCardSegments(
          attachedCard.id,
          cardText,
          'home-chat-tool-result-content',
          send,
          loadChapters,
          project,
          projectId,
          sessionId,
          fallbackCard,
          ensureProjectContext,
        )
      : null;
    return (
      <div className="home-chat-tool-card home-chat-tool-call-card">
        {item.showAssistantHeader && <AssistantHeader />}
        <ToolStreamRow
          tool={root.name}
          callId={root.callId}
          args={root.args}
          detail={root.detail}
          status={root.status === 'error' ? 'error' : root.status === 'completed' ? 'done' : 'running'}
          result={root.result}
          error={root.error}
          summary={root.summary || root.result || undefined}
          subCalls={root.subCalls}
          showDetails={isToolDiagnosticsEnabled()}
        />
        {cardFlow && (
          <div className="home-chat-tool-attached-card">
            {cardFlow}
          </div>
        )}
      </div>
    );
  }

  return null;
}

const TimelineBlock = memo(TimelineBlockContent, (previous, next) => (
  previous.project === next.project
  && previous.projectId === next.projectId
  && previous.sessionId === next.sessionId
  && previous.send === next.send
  && previous.loadChapters === next.loadChapters
  && previous.ensureProjectContext === next.ensureProjectContext
  && sameTimelineNode(previous.item, next.item)
));

function parseProjectScriptPayload(value: unknown): Record<string, any> {
  if (value && typeof value === 'object') {
    return value as Record<string, any>;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, any>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function scriptToDashboardChapters(value: unknown): ScriptCardData['chapters'] {
  const parsed = parseProjectScriptPayload(value);
  const structuredChapters = Array.isArray(parsed.chapters) ? parsed.chapters : [];
  if (structuredChapters.length > 0) {
    return structuredChapters.map((chapter: Record<string, any>, index: number) => {
      const sceneText = Array.isArray(chapter.scenes)
        ? chapter.scenes
          .map((scene: Record<string, any>) => toDisplayText(scene.description ?? scene.content ?? scene.text))
          .filter(Boolean)
          .join('\n')
        : '';
      return {
        id: toDisplayText(chapter.chapter_id ?? chapter.chapterId ?? chapter.id) || `script_${index + 1}`,
        title: toDisplayText(chapter.title) || `第${index + 1}章`,
        content: toDisplayText(chapter.description ?? chapter.content ?? chapter.text) || sceneText,
        confirmed: Boolean(chapter.confirmed),
      };
    });
  }

  const source = extractScriptSourceText(value).trim();
  if (!source) return [];
  // Project scripts are commonly stored as Markdown. Reuse the same parser
  // as the novel preview so document titles and ### scene headings do not
  // become fake chapters or swallow the real chapter boundaries.
  return splitNovelChapters(source).map((chapter, index) => {
    return {
      id: `script_${index + 1}`,
      title: chapter.title || `第${index + 1}章`,
      content: chapter.content,
      confirmed: false,
    };
  });
}


function storyboardPlanToRows(shots: Array<Record<string, unknown>>): StoryboardRow[] {
  return convertStoryboardPlanToRows(shots);
}

// ── Session Selector ──────────────────────────────────────────────────────────

interface AgentSwitcherProps {
  compact?: boolean;
  inline?: boolean;
  projectId?: string;
}

function AgentSwitcher({
  compact = false,
  inline = false,
  projectId = '',
}: AgentSwitcherProps) {
  const activeAgentType = useChatStore((state) => state.activeAgentType);
  const setActiveAgentType = useChatStore((state) => state.setActiveAgentType);
  const switchAgent = useChatStore((state) => state.switchAgent);
  const isStreaming = useChatStore((state) => state.isStreaming);

  const options: Array<{
    type: AgentType;
    label: string;
    detail: string;
    icon: typeof BookOpen;
  }> = [
    {
      type: 'novel',
      label: '小说创作',
      detail: '世界观、细纲、正文',
      icon: BookOpen,
    },
    {
      type: 'comic',
      label: '漫剧制作',
      detail: '剧本、分镜、视觉资产',
      icon: Clapperboard,
    },
  ];

  return (
    <div
      className={`home-agent-switcher${compact ? ' home-agent-switcher--compact' : ''}${inline ? ' home-agent-switcher--inline' : ''}`}
      role="tablist"
      aria-label="主 Agent 模式"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        minWidth: 0,
        width: inline ? '100%' : undefined,
        maxWidth: '100%',
        boxSizing: 'border-box',
        gap: 'var(--spacing-1)',
        padding: 'var(--spacing-1)',
        borderRadius: inline || compact ? 'var(--r-sm)' : 'var(--r-md)',
        background: inline
          ? 'color-mix(in srgb, var(--color-bg-hover) 54%, transparent)'
          : 'color-mix(in srgb, var(--color-bg-hover) 76%, transparent)',
        border: inline
          ? '1px solid color-mix(in srgb, var(--color-border-default) 70%, transparent)'
          : '1px solid var(--color-border-default)',
        boxShadow: inline || compact ? 'none' : 'var(--shadow-md)',
      }}
    >
      {options.map(({ type, label, detail, icon: Icon }) => {
        const active = activeAgentType === type;
        return (
          <button
            key={type}
            className="home-agent-switcher-option"
            type="button"
            role="tab"
            aria-selected={active}
            disabled={isStreaming}
            title={compact || inline ? detail : undefined}
            onClick={() => {
              if (active || isStreaming) return;
              if (isApiAuthenticated()) void switchAgent(type, projectId || undefined);
              else setActiveAgentType(type);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: inline ? 'var(--spacing-1)' : compact ? 'var(--spacing-1)' : 'var(--spacing-2)',
              minHeight: inline ? 29 : compact ? 27 : 34,
              padding: inline ? '0 var(--spacing-2)' : compact ? '0 var(--spacing-2)' : '0 var(--spacing-3)',
              border: 'none',
              borderRadius: 'var(--r-sm)',
              background: active
                ? 'var(--color-bg-hover)'
                : 'transparent',
              color: active
                ? 'var(--color-text-primary)'
                : 'var(--color-text-muted)',
              cursor: isStreaming ? 'not-allowed' : active ? 'default' : 'pointer',
              opacity: isStreaming && !active ? 0.5 : 1,
              transition: 'all 160ms ease',
              fontSize: 'var(--text-xs)',
              fontWeight: active ? 700 : 600,
              whiteSpace: 'nowrap',
            }}
          >
            <Icon size={compact ? 13 : 15} strokeWidth={active ? 2.2 : 1.8} />
            <span>{label}</span>
            {(!compact || inline) && (
              <span style={{ fontSize: 'var(--text-xs)', opacity: 0.62, fontWeight: 500 }}>{detail}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function AgentModeSelector({ projectId = '' }: { projectId?: string }) {
  const activeAgentType = useChatStore((state) => state.activeAgentType);
  const setActiveAgentType = useChatStore((state) => state.setActiveAgentType);
  const switchAgent = useChatStore((state) => state.switchAgent);
  const isStreaming = useChatStore((state) => state.isStreaming);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const options: Array<{
    type: AgentType;
    label: string;
    detail: string;
    icon: typeof BookOpen;
  }> = [
    { type: 'novel', label: '小说创作', detail: '世界观、细纲、正文', icon: BookOpen },
    { type: 'comic', label: '漫剧制作', detail: '剧本、分镜、视觉资产', icon: Clapperboard },
  ];
  const activeOption = options.find((option) => option.type === activeAgentType) || options[1];

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="home-chat-mode-selector">
      <button
        type="button"
        className="home-chat-mode-trigger"
        aria-label={`创作模式：${activeOption.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={isStreaming}
        onClick={() => setOpen((value) => !value)}
        title={activeOption.detail}
      >
        <activeOption.icon size={13} />
        <span>{activeOption.label}</span>
        <ChevronDown size={12} className={open ? 'rotate-180' : ''} />
      </button>

      {open && (
        <div className="home-chat-mode-menu" role="menu" aria-label="选择创作模式">
          {options.map(({ type, label, detail, icon: Icon }) => {
            const active = activeAgentType === type;
            return (
              <button
                key={type}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`home-chat-mode-option${active ? ' is-active' : ''}`}
                onClick={() => {
                  if (!active && !isStreaming) {
                    if (isApiAuthenticated()) void switchAgent(type, projectId || undefined);
                    else setActiveAgentType(type);
                  }
                  setOpen(false);
                }}
              >
                <Icon size={14} />
                <span className="home-chat-mode-option-copy">
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
                {active && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ChatModelSelector({
  value,
  onChange,
  options,
  disabled = false,
}: {
  value: ChatModelId;
  onChange: (model: ChatModelId) => void;
  options: ChatModelOption[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeOption = options.find((option) => option.id === value)
    ?? options[0]
    ?? AUTO_CHAT_MODEL_OPTION;

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="home-chat-model-selector">
      <button
        type="button"
        className="home-chat-model-trigger"
        aria-label={`当前模型：${activeOption.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        title={`${activeOption.label} · ${activeOption.detail}`}
      >
        <activeOption.icon size={13} aria-hidden="true" />
        <span>{activeOption.label}</span>
        <ChevronDown size={12} className={open ? 'rotate-180' : ''} aria-hidden="true" />
      </button>

      {open && (
        <div className="home-chat-model-menu" role="menu" aria-label="选择聊天模型">
          {options.map(({ id, label, detail, scope, icon: Icon }) => {
            const active = id === value;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`home-chat-model-option${active ? ' is-active' : ''}`}
                onClick={() => {
                  onChange(id);
                  setOpen(false);
                }}
              >
                <Icon size={14} aria-hidden="true" />
                <span className="home-chat-model-option-copy">
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
                <span className="home-chat-model-option-agent">
                  {scope}
                </span>
                {active && <Check size={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const noopLoadSessions = async () => {};
const noopCreateSession = async (
  _title?: string,
  _agentType?: AgentType,
  _projectId?: string,
): Promise<string | null> => null;
const noopSetActiveSession = (_sessionId: string | null) => {};
const noopDeleteSession = async (_sessionId: string) => {};
const noopRenameSession = async (_sessionId: string, _title: string) => {};
const noopLoadChatHistory = async (_sessionId?: string) => {};

function SessionSelector({
  projectId = '',
  placement = 'bottom',
}: {
  projectId?: string;
  placement?: 'top' | 'bottom';
}) {
  const {
    projectSessions = [],
    projectSessionsLoading = false,
    activeSessionId,
    activeAgentType = 'comic',
    createSession = noopCreateSession,
    setActiveSession = noopSetActiveSession,
    deleteSession = noopDeleteSession,
    renameSession = noopRenameSession,
  } = useChatStore();
  const [open, setOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);
  const newInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const scopedSessions = projectId ? projectSessions : [];
  const sessionList = scopedSessions.filter((session) => (
    String(session.agent_type ?? session.agentType ?? 'comic').trim().toLowerCase() === activeAgentType
  ));
  const activeSession = sessionList.find((session) => session.id === activeSessionId);
  const activeTitle = activeSession?.title || (
    projectId
      ? `选择${activeAgentType === 'novel' ? '小说' : '漫剧'}会话`
      : '选择项目'
  );

  useEffect(() => {
    if (!open) {
      setNewTitle('');
      setRenamingId(null);
      setPopoverPosition(null);
    }
  }, [open]);

  useEffect(() => {
    if (!projectId) setOpen(false);
  }, [projectId]);

  useEffect(() => {
    if (open && newInputRef.current) {
      newInputRef.current.focus();
    }
  }, [open, creating]);

  useEffect(() => {
    if (renamingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;

    const updatePopoverPosition = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;

      const triggerRect = trigger.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const gap = 8;
      const viewportPadding = 8;
      const maxLeft = Math.max(
        viewportPadding,
        window.innerWidth - popoverRect.width - viewportPadding,
      );
      const maxTop = Math.max(
        viewportPadding,
        window.innerHeight - popoverRect.height - viewportPadding,
      );
      const left = Math.min(Math.max(triggerRect.left, viewportPadding), maxLeft);
      const preferredTop = placement === 'top'
        ? triggerRect.top - popoverRect.height - gap
        : triggerRect.bottom + gap;
      const fallbackTop = placement === 'top'
        ? triggerRect.bottom + gap
        : triggerRect.top - popoverRect.height - gap;

      setPopoverPosition({
        top: Math.min(
          Math.max(
            preferredTop >= viewportPadding && preferredTop <= maxTop
              ? preferredTop
              : fallbackTop,
            viewportPadding,
          ),
          maxTop,
        ),
        left,
      });
    };

    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [open, placement]);

  const handleCreate = async () => {
    if (creating || projectSessionsLoading || !projectId) return;
    setCreating(true);
    try {
      await createSession(newTitle.trim() || undefined, activeAgentType, projectId);
      setNewTitle('');
      setOpen(false);
    } finally {
      setCreating(false);
    }
  };

  const handleSelect = async (sessionId: string) => {
    if (sessionId === activeSessionId) {
      setOpen(false);
      return;
    }
    setActiveSession(sessionId);
    setOpen(false);
  };

  const handleDelete = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    setDeleteTarget(sessionId);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteSession(deleteTarget);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleRename = async (sessionId: string) => {
    if (!renameValue.trim()) {
      setRenamingId(null);
      return;
    }
    await renameSession(sessionId, renameValue.trim());
    setRenamingId(null);
    setRenameValue('');
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent, sessionId: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleRename(sessionId);
    }
    if (e.key === 'Escape') {
      setRenamingId(null);
    }
  };

  return (
    <div
      className="home-chat-session-selector"
      style={{
        flex: '0 0 auto',
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        onClick={() => setOpen(current => !current)}
        disabled={!projectId}
        data-testid="chat-session-selector"
        aria-label={projectId ? `当前会话：${activeTitle}` : '选择项目'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
          padding: 'var(--spacing-1) var(--spacing-3)',
          borderRadius: 'var(--r-sm)',
          border: '1px solid var(--color-border-default)',
          background: 'var(--color-accent-muted)',
          color: 'var(--color-text-primary)',
          fontSize: 'var(--text-xs)',
          cursor: projectId ? 'pointer' : 'not-allowed',
          whiteSpace: 'nowrap',
          maxWidth: 210,
          opacity: projectId ? 1 : 0.58,
        }}
        title={projectId ? '切换当前项目的会话' : '选择项目'}
      >
        <MessageSquare size={13} style={{ flexShrink: 0, opacity: 0.72 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {activeTitle}
        </span>
        <ChevronDown size={12} style={{ opacity: 0.5, flexShrink: 0 }} />
        <span style={{
          fontSize: 'var(--text-xs)',
          opacity: 0.4,
          marginLeft: 2,
          flexShrink: 0,
        }}>
          {sessionList.length}
        </span>
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className="home-chat-popover"
          style={{
            position: 'fixed',
            top: popoverPosition?.top ?? 0,
            left: popoverPosition?.left ?? 0,
            visibility: popoverPosition ? 'visible' : 'hidden',
            width: 300,
            maxWidth: 'calc(100vw - 16px)',
            maxHeight: 360,
            overflowY: 'auto',
            boxSizing: 'border-box',
            background: 'var(--color-popup-surface)',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--r-lg)',
            boxShadow: 'var(--shadow-lg)',
            zIndex: 1201,
            padding: 'var(--spacing-2)',
          }}
        >
          {/* New session input */}
          <div style={{ padding: 'var(--spacing-1) var(--spacing-2) var(--spacing-2)', borderBottom: '1px solid var(--color-border-subtle)' }}>
            <div style={{ display: 'flex', gap: 'var(--spacing-1)' }}>
              <input
                ref={newInputRef}
                type="text"
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleCreate();
                  if (e.key === 'Escape') setOpen(false);
                }}
                placeholder="新会话标题（可选）"
                style={{
                  flex: 1,
                  background: 'var(--color-accent-muted)',
                  border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--r-sm)',
                  padding: 'var(--spacing-2) var(--spacing-2)',
                  color: 'var(--color-accent)',
                  fontSize: 'var(--text-xs)',
                  outline: 'none',
                  minWidth: 0,
                }}
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={creating || projectSessionsLoading || !projectId}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-1)',
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--r-sm)',
                  background: 'var(--color-accent-muted)',
                  border: '1px solid var(--color-border-default)',
                  color: 'var(--color-accent)',
                  fontSize: 'var(--text-xs)',
                  cursor: creating || projectSessionsLoading || !projectId ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                  opacity: creating || projectSessionsLoading || !projectId ? 0.5 : 1,
                }}
              >
                <Plus size={12} />
                新建
              </button>
            </div>
          </div>

          {/* Session list */}
          {projectSessionsLoading ? (
            <div style={{ padding: 'var(--spacing-4) var(--spacing-2)', textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
              正在加载当前项目的会话...
            </div>
          ) : sessionList.length === 0 ? (
            <div style={{ padding: 'var(--spacing-4) var(--spacing-2)', textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
              暂无{activeAgentType === 'novel' ? '小说' : '漫剧'}会话，发送消息后会自动创建
            </div>
          ) : (
            sessionList.map(session => {
              const isActive = session.id === activeSessionId;
              const isRenaming = renamingId === session.id;
              const sessionTitle = displaySessionTitle(session.title);
              return (
                <div
                  key={session.id}
                  onClick={() => !isRenaming && handleSelect(session.id || '')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-1)',
                    padding: 'var(--spacing-2) var(--spacing-2)',
                    borderRadius: 'var(--r-sm)',
                    cursor: isRenaming ? 'default' : 'pointer',
                    background: isActive ? 'var(--color-accent-muted)' : 'transparent',
                    color: isActive ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                    fontSize: 'var(--text-xs)',
                    transition: 'background 0.15s',
                    marginBottom: 2,
                  }}
                  onMouseEnter={e => {
                    if (!isActive) e.currentTarget.style.background = 'var(--color-accent-muted)';
                  }}
                  onMouseLeave={e => {
                    if (!isActive) e.currentTarget.style.background = 'transparent';
                  }}
                >
                  {isRenaming ? (
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={renameValue}
                      onChange={e => setRenameValue(e.target.value)}
                      onKeyDown={e => handleRenameKeyDown(e, session.id || '')}
                      onBlur={() => handleRename(session.id || '')}
                      onClick={e => e.stopPropagation()}
                      style={{
                        flex: 1,
                        background: 'var(--color-accent-muted)',
                        border: '1px solid var(--color-accent-border)',
                        borderRadius: 'var(--r-sm)',
                        padding: '3px var(--spacing-2)',
                        color: 'var(--color-accent)',
                        fontSize: 'var(--text-xs)',
                        outline: 'none',
                        minWidth: 0,
                      }}
                    />
                  ) : (
                    <span style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {sessionTitle}
                    </span>
                  )}

                  <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        if (isRenaming) {
                          handleRename(session.id || '');
                        } else {
                          setRenamingId(session.id || '');
                          setRenameValue(session.title || '');
                        }
                      }}
                      title="重命名"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 22,
                        height: 22,
                        borderRadius: 'var(--r-sm)',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-text-muted)',
                        cursor: 'pointer',
                        fontSize: 'var(--text-xs)',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'var(--color-accent-muted)'; e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-muted)'; }}
                    >
                      {isRenaming ? <Check size={12} /> : <Edit3 size={12} />}
                    </button>
                    <button
                      type="button"
                      onClick={e => handleDelete(e, session.id || '')}
                      title="删除"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 22,
                        height: 22,
                        borderRadius: 'var(--r-sm)',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-text-muted)',
                        cursor: 'pointer',
                        fontSize: 'var(--text-xs)',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'var(--color-danger-muted)'; e.currentTarget.style.color = 'var(--color-danger)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-muted)'; }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        , document.body,
      )}
      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除会话"
        message="确定删除此会话吗？会话中的消息将一并清除，且无法恢复。"
        confirmLabel="删除会话"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default function ChatPanel({
  noHeader,
  noFooter,
  standalone,
  homeMode,
}: ChatPanelProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    timeline,
    isStreaming,
    streamingContent,
    streamingMessageId,
    reconnecting,
    activityStatus,
    error: chatError,
    send,
    abort,
    resumeRun,
    loadOlderChatHistory,
    sessions = [],
    activeSessionId,
    activeRunId,
    conversationSnapshots = {},
    historyPageMeta = {},
    historyLoadingOlder,
    lastLoadedHistoryKey,
    loadProjectSessions = noopLoadSessions,
    projectSessions = [],
    projectSessionsLoadedFor,
  } = useChatStore();
  const conversationSnapshot = conversationSnapshots[activeSessionId ?? ''] ?? null;
  const project = useProjectStore(s => s.project);
  const projects = useProjectStore(s => s.projects);
  const loadProjects = useProjectStore(s => s.loadProjects);
  const loadProjectContext = useProjectStore(s => s.loadProjectContext);
  const loadProjectDocumentsContent = useProjectStore(s => s.loadProjectDocumentsContent);
  const loadProjectDocumentContent = useProjectStore(s => s.loadProjectDocumentContent);
  const projectId = project?.id || '';
  const activeSessionProjectId = getSessionProjectId(
    sessions.find((session) => session.id === activeSessionId),
  );
  const previewProjectId = activeSessionProjectId || projectId;
  const projectOptions = projects.some((item) => item.id === projectId) || !project
    ? projects
    : [project, ...projects];
  const handleProjectSelect = useCallback(async (nextProjectId: string) => {
    if (!nextProjectId || nextProjectId === projectId) return;
    useChatStore.getState().setActiveSession(null);
    await switchProject(nextProjectId);
    if (location.pathname.startsWith('/workspace/')) {
      navigate(`/workspace/${encodeURIComponent(nextProjectId)}`);
      return;
    }
    await loadProjectContext(nextProjectId, {
      loadChapters: false,
      loadCanvas: false,
      loadDocuments: false,
      includeNovelFiles: true,
    });
    await loadProjectSessions(nextProjectId);
  }, [loadProjectContext, loadProjectSessions, location.pathname, navigate, projectId]);
  const ensurePreviewProject = useCallback(async (targetProjectId: string) => {
    if (!targetProjectId || targetProjectId === projectId) return;
    await switchProject(targetProjectId);
    await loadProjectContext(targetProjectId, {
      loadChapters: true,
      loadCanvas: false,
      loadDocuments: false,
      includeNovelFiles: true,
    });
    await loadProjectSessions(targetProjectId, {
      preferredSessionId: activeSessionId || undefined,
    });
    if (activeSessionId) {
      useChatStore.getState().setActiveSession(activeSessionId);
    }
  }, [
    activeSessionId,
    loadProjectContext,
    loadProjectSessions,
    projectId,
  ]);
  const activeAgentType = useChatStore(s => s.activeAgentType);
  const isAuthenticated = isApiAuthenticated();
  const loadChatHistory = useChatStore(s => s.loadChatHistory) ?? noopLoadChatHistory;
  const canvasNodes = useProjectStore(s => s.canvasNodes);
  const chapters = useProjectStore(s => s.chapters);
  const cards = useCardStore(s => s.cards);
  const loadChapters = useProjectStore(s => s.loadChapters);
  const assets = useProjectStore(s => s.assets);
  const loadAssets = useProjectStore(s => s.loadAssets);
  const comments = useProjectStore(s => s.comments);
  const loadComments = useProjectStore(s => s.loadComments);
  const createComment = useProjectStore(s => s.createComment);
  const [input, setInput] = useState('');
  const [chatModelOptions, setChatModelOptions] = useState<ChatModelOption[]>([
    AUTO_CHAT_MODEL_OPTION,
  ]);
  const [selectedModel, setSelectedModel] = useState<ChatModelId>('');
  const [isPreparing, setIsPreparing] = useState(false);
  const [sendError, setSendError] = useState('');
  const uploadedImagesRef = useRef<File[]>([]);
  const [showScriptImportMenu, setShowScriptImportMenu] = useState(false);
  const [scriptImportLoading, setScriptImportLoading] = useState(false);
  const [scriptImportError, setScriptImportError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<any>(null);
  const followScrollRef = useRef(true);
  const scrollSessionRef = useRef<string | null>(null);
  const [mentionSearch, setMentionSearch] = useState<string | null>(null);
  const [mentionCategory, setMentionCategory] = useState<MentionCategoryKey | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionAssetsLoading, setMentionAssetsLoading] = useState(false);
  const [slashTrigger, setSlashTrigger] = useState<SlashTrigger | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [hasPendingChatContent, setHasPendingChatContent] = useState(false);
  const [composerHeight, setComposerHeight] = useState(0);
  const [chatRenderLimit, setChatRenderLimit] = useState(CHAT_RENDER_PAGE_SIZE);
  const [activeQuickPanel, setActiveQuickPanel] = useState<string | null>(null);
  const [novelReference, setNovelReference] = useState<ImportedNovelReference | null>(null);
  const [novelWindow, setNovelWindow] = useState<NovelPreviewWindow | null>(null);
  const [novelWindowLoading, setNovelWindowLoading] = useState(false);
  const [novelWindowSaving, setNovelWindowSaving] = useState(false);
  const [novelChapterLoading, setNovelChapterLoading] = useState(false);
  const [novelChapterSaving, setNovelChapterSaving] = useState(false);
  const [novelPreviewOpenRequested, setNovelPreviewOpenRequested] = useState(false);
  const previewDockRef = useRef<HTMLDivElement>(null);
  const [queuedMessages, setQueuedMessages] = useState<QueuedChatMessage[]>([]);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [quickPanelBusy, setQuickPanelBusy] = useState(false);
  const queueSendingRef = useRef(false);
  const queueDrainBlockedRef = useRef(false);
  const blockedQueueItemIdRef = useRef<string | null>(null);
  const pendingFailedPromptRef = useRef('');
  const lastSubmittedPromptRef = useRef<string | null>(null);
  const submittedStreamActiveRef = useRef(false);
  const mentionDropdownRef = useRef<HTMLDivElement>(null);
  const slashCommandMenuRef = useRef<HTMLDivElement>(null);
  const scriptImportInputRef = useRef<HTMLInputElement>(null);
  const scriptImportMenuRef = useRef<HTMLDivElement>(null);
  const isBusy = isPreparing || isStreaming || Boolean(activeRunId);
  const visibleSendError = sendError || chatError;
  const toast = useToast();
  // 去重：聊天记录按会话加载，项目切换不应触发历史重载。
  const lastLoadedRef = useRef<string>('');
  const resumeAttemptRef = useRef<string>('');
  const refreshedArtifactSignaturesRef = useRef(new Set<string>());
  const refreshingArtifactSignaturesRef = useRef(new Set<string>());
  const appliedPreferenceMutationKeysRef = useRef(new Set<string>());

  const handleQuickPanelChange = useCallback(async (panel: string | null) => {
    setActiveQuickPanel(panel);
    if (!panel || !projectId) return;

    const requests: Promise<unknown>[] = [];
    if (panel === 'novel' || panel === 'files') {
      requests.push(loadProjectDocumentsContent(projectId));
    }
    if (panel === 'script' || panel === 'script-output') {
      requests.push(loadProjectDocumentContent(projectId, { kind: 'script' }));
    }
    if (
      panel === 'storyboard'
      || panel === 'generate-image'
      || panel === 'voiceover'
      || panel === 'compose'
      || panel === 'export'
    ) {
      requests.push(loadChapters({ syncCanvas: false }));
    }
    if (panel === 'novel' && !novelReference) {
      const document = (project?.markdownDocuments || []).find((item) => item.kind === 'novel');
      if (document?.id) {
        setNovelReference({
          id: document.id,
          title: document.title || '小说文件',
          charCount: Number(document.contentLength ?? document.content_length ?? 0),
        });
        setNovelWindow(null);
      }
    }
    try {
      await Promise.all(requests);
    } catch (error) {
      console.warn('[ChatPanel] preview content load failed:', error);
    }
  }, [
    loadProjectDocumentsContent,
    loadProjectDocumentContent,
    loadChapters,
    novelReference,
    project?.markdownDocuments,
    projectId,
  ]);

  const refreshNovelArtifactContent = useCallback(async (options?: {
    forceNovelDocument?: boolean;
    filePaths?: string[];
  }) => {
    if (!projectId) return;
    const targets = collectNovelArtifactRefreshTargets(timeline, cards, projectId);
    const forceNovelDocument = options?.forceNovelDocument === true;
    const requests: Promise<void>[] = [];
    const currentProject = useProjectStore.getState().project;
    const novelDocument = currentProject?.markdownDocuments?.find((item) => item.kind === 'novel');
    const hasNovelBody = [novelDocument?.contentMarkdown, novelDocument?.content_markdown]
      .some((value) => typeof value === 'string' && value.trim().length > 0);
    if ((forceNovelDocument || targets.loadNovelDocument) && !hasNovelBody) {
      requests.push(loadProjectDocumentContent(projectId, { kind: 'novel' }));
    }
    const filePaths = new Set(options?.filePaths ?? targets.filePaths);
    if (forceNovelDocument) {
      (currentProject?.markdownFiles || []).forEach((file) => {
        const filePath = String(file.filePath || file.file_path || '').trim();
        const kind = String(file.kind || '').trim();
        if (
          filePath
          && (
            kind === 'settings'
            || kind === 'foundation'
            || kind === 'detailed_outline'
            || kind === 'outline'
            || /^(?:settings|detailed-outline|outline)\//.test(filePath)
          )
        ) {
          filePaths.add(filePath);
        }
      });
    }
    filePaths.forEach((filePath) => {
      const currentFile = currentProject?.markdownFiles?.find((file) => (
        (file.filePath || file.file_path) === filePath
      ));
      const hasBody = [currentFile?.contentMarkdown, currentFile?.content_markdown]
        .some((value) => typeof value === 'string' && value.trim().length > 0);
      if (!hasBody) {
        requests.push(loadProjectDocumentContent(projectId, { filePath }));
      }
    });
    await Promise.all(requests);
  }, [cards, loadProjectDocumentContent, projectId, timeline]);

  useEffect(() => {
    if (!projectId || activeAgentType !== 'novel') return;
    const targets = collectNovelArtifactRefreshTargets(timeline, cards, projectId);
    if (!targets.signature || (
      targets.filePaths.length === 0
      && !targets.loadNovelDocument
    )) {
      return;
    }

    const refreshKey = `${projectId}:${targets.signature}`;
    if (
      refreshedArtifactSignaturesRef.current.has(refreshKey)
      || refreshingArtifactSignaturesRef.current.has(refreshKey)
    ) return;
    refreshingArtifactSignaturesRef.current.add(refreshKey);
    void refreshNovelArtifactContent()
      .then(() => {
        refreshedArtifactSignaturesRef.current.add(refreshKey);
      })
      .catch((error) => {
        console.error('[ChatPanel] generated novel artifact load failed:', error);
      })
      .finally(() => {
        refreshingArtifactSignaturesRef.current.delete(refreshKey);
      });
  }, [
    activeAgentType,
    cards,
    projectId,
    refreshNovelArtifactContent,
    timeline,
  ]);

  useEffect(() => {
    const scope = getCurrentPreferenceScope();
    timeline.forEach((item) => {
      if (item.kind !== 'tool_result' || item.tool !== 'update_app_preferences') return;
      const detail = item.detail;
      if (!detail || detail.success === false) return;
      const patch = detail.app_preference_patch;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      const mutationKey = `${item.toolCallId || item.id}:${JSON.stringify(patch)}`;
      if (appliedPreferenceMutationKeysRef.current.has(mutationKey)) return;
      appliedPreferenceMutationKeysRef.current.add(mutationKey);
      applyAppPreferencePatch(patch as Partial<AppPreferences>, scope);
    });
  }, [timeline]);

  useEffect(() => {
    const handleNovelPreviewOpen = (event: Event) => {
      const detail = (event as CustomEvent<{
        panel?: string;
        projectId?: string;
        filePaths?: string[];
      }>).detail;
      if (
        detail?.panel !== 'novel'
        || !projectId
        || detail.projectId !== projectId
      ) return;
      void refreshNovelArtifactContent({
        forceNovelDocument: true,
        filePaths: detail.filePaths,
      }).catch((error) => {
        console.error('[ChatPanel] novel preview content load failed:', error);
      });
    };
    window.addEventListener('comic:open-preview', handleNovelPreviewOpen);
    return () => window.removeEventListener('comic:open-preview', handleNovelPreviewOpen);
  }, [projectId, refreshNovelArtifactContent]);

  useEffect(() => {
    if (!isAuthenticated) {
      setChatModelOptions([AUTO_CHAT_MODEL_OPTION]);
      setSelectedModel('');
      return;
    }

    let active = true;
    const loadChatModels = async () => {
      try {
        const response = projectId
          ? await api.getProviderConfig(projectId, activeAgentType)
          : await api.getGlobalProviderConfig(activeAgentType);
        if (!active || !response.data) return;
        const options = buildChatModelOptions(response.data as ProviderConfigData);
        setChatModelOptions(options);
        // Showing the first configured model is only a display default.
        // Keep the request on the server-side ordered fallback queue until
        // the user explicitly selects a model.
        setSelectedModel((current) => resolveChatModelSelection(current, options));
      } catch {
        if (active) {
          setChatModelOptions([AUTO_CHAT_MODEL_OPTION]);
          setSelectedModel('');
        }
      }
    };
    void loadChatModels();
    return () => {
      active = false;
    };
  }, [activeAgentType, isAuthenticated, projectId]);

  useEffect(() => {
    if (isAuthenticated && projectId) void loadComments();
  }, [isAuthenticated, loadComments, projectId]);

  useEffect(() => {
    if (!isAuthenticated || !projectId) return;
    let active = true;
    setMentionAssetsLoading(true);
    void loadAssets().finally(() => {
      if (active) setMentionAssetsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, loadAssets, projectId]);

  const handleQuickToolbarAction = useCallback(async (
    action: string,
    subAction: string,
    payload?: unknown,
  ) => {
    if (action === 'image' && subAction === 'useStyle') {
      const payloadRecord = typeof payload === 'object' && payload !== null
        ? payload as Record<string, unknown>
        : {};
      const style = payloadRecord.style && typeof payloadRecord.style === 'object'
        ? payloadRecord.style as Partial<StyleKnowledge>
        : {};
      const styleName = typeof style.name === 'string' ? style.name.trim() : '';
      if (!styleName) return;

      let prompt = buildStylePrompt(style);
      const styleId = typeof style.id === 'string' ? style.id.trim() : '';
      let compiledStyleCard: {
        style_lock?: string;
        style_lock_hash?: string;
      } | null = null;
      if (styleId) {
        try {
          const response = await api.compileStyleKnowledge(styleId, { stage: 'image' });
          const card = response.code === 0 ? response.data?.style_card : null;
          if (card) {
            compiledStyleCard = card;
            prompt = [
              card.name,
              card.visual_style,
              card.color_palette?.join('、'),
              card.motifs?.join('、'),
              card.negative_prompt ? `负面约束：${card.negative_prompt}` : '',
            ].filter(Boolean).join('，') || prompt;
          }
        } catch (error) {
          console.warn('[QuickToolbar] style compilation skipped:', error);
        }
      }

      if (projectId && styleId) {
        try {
          const card = compiledStyleCard;
          await persistProjectUiState(projectId, {
            activeStyleId: styleId,
            activeStyleName: styleName,
            activeStylePrompt: prompt,
            activeStylePreviewImageUrl: getStylePreviewUrl(style),
            // The lock and hash are what the backend treats as canonical.
            // Omitting them silently downgrades the write to a prompt hint.
            activeStyleLock: card?.style_lock || prompt,
            activeStyleLockHash: card?.style_lock_hash || '',
          });
        } catch (error) {
          console.warn('[QuickToolbar] default style persistence skipped:', error);
          toast.warning('画风未锁定，默认画风保存失败，请重试');
          return;
        }
      }

      window.setTimeout(() => textareaRef.current?.focus(), 0);
      toast.success(`已锁定「${styleName}」，当前对话的图片生成会自动继承`);
      return;
    }

    if (action === 'image' && subAction === 'clearStyle') {
      if (!projectId) return;
      try {
        await persistProjectUiState(projectId, {
          activeStyleId: '',
          activeStyleName: '',
          activeStylePrompt: '',
          activeStylePreviewImageUrl: '',
          // Clearing the binding must also clear the canonical lock, or the
          // stale lock keeps driving generation after the user opted out.
          activeStyleLock: '',
          activeStyleLockHash: '',
        });
        toast.success('已清除默认画风');
      } catch (error) {
        console.error('[QuickToolbar] default style clearing failed:', error);
        toast.error(error instanceof Error ? error.message : '清除默认画风失败');
      }
      return;
    }

    if (!projectId) return;

    if (action === 'image') {

      const state = useProjectStore.getState();
      const shots = (state.chapters ?? []).flatMap((chapter) => chapter.shots ?? []);
      const imageId = typeof payload === 'object' && payload !== null
        ? String((payload as Record<string, unknown>).id ?? '').trim()
        : '';
      const confirmedShotIds = new Set(
        extractProjectUiState(state.project?.requirementData).galleryConfirmedShotIds?.map(String) ?? [],
      );

      if (subAction === 'replaceImage') {
        const payloadRecord = typeof payload === 'object' && payload !== null
          ? payload as Record<string, unknown>
          : {};
        const targetShot = shots.find((shot) => shot.id === imageId);
        const file = payloadRecord.file instanceof File ? payloadRecord.file : null;
        if (!targetShot || !file) {
          toast.info('请选择要替换的镜头图片');
          return;
        }

        setQuickPanelBusy(true);
        try {
          const formData = new FormData();
          formData.append('file', file);
          formData.append('project_id', projectId);
          formData.append('name', file.name || `shot-${imageId}`);
          formData.append('type', 'image');
          const uploadResponse = await withTimeout(
            api.uploadAsset(formData),
            20_000,
            '图片上传超时，请检查网络后重试',
          );
          const imageUrl = String(
            uploadResponse.data?.thumbnailUrl
              || uploadResponse.data?.url
              || '',
          ).trim();
          if (uploadResponse.code !== 0 || !imageUrl) {
            throw new Error(uploadResponse.message || '图片上传失败');
          }
          const updateResponse = await api.updateShot(imageId, {
            imageUrl,
            status: 'completed',
          });
          if (updateResponse.code !== 0) {
            throw new Error(updateResponse.message || '镜头图片回写失败');
          }
          state.updateShot(imageId, { imageUrl, status: 'completed' });
          await loadChapters();
          await persistProjectUiState(projectId, { videoUrl: '' });
          const currentProject = useProjectStore.getState().project;
          if (currentProject?.id === projectId) {
            state.setProject({ ...currentProject, videoUrl: '' });
          }
          toast.success(`第 ${targetShot.shotIndex + 1} 镜图片已替换，请重新合成视频`);
        } catch (error) {
          console.error('[QuickToolbar] image replacement failed:', error);
          toast.error(error instanceof Error ? error.message : '镜头图片替换失败，请重试');
        } finally {
          setQuickPanelBusy(false);
        }
        return;
      }

      if (subAction === 'confirmImage' || subAction === 'confirmAll') {
        const requestedId = imageId;
        const targets = subAction === 'confirmImage'
          ? shots.filter((shot) => shot.id === requestedId && Boolean(shot.imageUrl))
          : shots.filter((shot) => Boolean(shot.imageUrl));
        if (targets.length === 0) {
          toast.info('当前没有可确认的图片');
          return;
        }

        setQuickPanelBusy(true);
        try {
          const results = await Promise.allSettled(targets.map(async (shot) => {
            const response = await api.updateShot(shot.id, { status: 'completed' });
            if (response.code !== 0) throw new Error(response.message || '图片确认失败');
            return shot.id;
          }));
          const successfulIds = results.flatMap((result) => (
            result.status === 'fulfilled' ? [result.value] : []
          ));
          if (successfulIds.length > 0) {
            await persistProjectUiState(projectId, {
              galleryConfirmedShotIds: Array.from(new Set([
                ...confirmedShotIds,
                ...successfulIds,
              ])),
            });
          }
          const failedCount = results.length - successfulIds.length;
          if (failedCount > 0) {
            toast.warning(`图片确认完成 ${successfulIds.length}/${targets.length}`);
          } else {
            toast.success(`图片已确认 (${successfulIds.length}/${targets.length})`);
          }
        } catch (error) {
          console.error('[QuickToolbar] image confirmation failed:', error);
          toast.error(error instanceof Error ? error.message : '图片确认失败，请重试');
        } finally {
          setQuickPanelBusy(false);
        }
        return;
      }

      const targetShots = subAction === 'regenerateImage'
        ? shots.filter((shot) => shot.id === imageId)
        : subAction === 'regenerateAll'
          ? shots
          : shots.filter((shot) => !shot.imageUrl && !confirmedShotIds.has(String(shot.id)));

      if (targetShots.length === 0) {
        toast.info(subAction === 'regenerateImage' ? '未找到要生成的分镜' : '没有待生成的分镜');
        return;
      }

      setQuickPanelBusy(true);
      const safeUpdateShot = (shotId: string, updates: Partial<Shot>) => {
        try {
          state.updateShot(shotId, updates);
        } catch (error) {
          // Canvas data is persisted by project API; a full localStorage
          // snapshot must not break the image-generation interaction.
          console.warn('[QuickToolbar] local shot persistence skipped:', error);
        }
      };
      targetShots.forEach((shot) => safeUpdateShot(shot.id, { status: 'generating' }));
      const refreshChapters = () => Promise.race([
        loadChapters(),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 8000);
        }),
      ]);
      try {
        const results = await Promise.allSettled(targetShots.map(async (shot) => {
          try {
            const response = await api.generateShot(shot.id);
            if (response.code !== 0 || !response.data?.imageUrl) {
              const message = response.code === 402
                ? '图片额度不足 · 充值或换模型'
                : response.message || '图片生成失败';
              throw new Error(message);
            }
            safeUpdateShot(shot.id, {
              imageUrl: response.data.imageUrl,
              status: 'completed',
            });
            return response.data.imageUrl;
          } catch (error) {
            safeUpdateShot(shot.id, { status: 'failed' });
            throw error;
          }
        }));
        const successCount = results.filter((result) => result.status === 'fulfilled').length;
        const failedCount = results.length - successCount;
        await refreshChapters();
        if (failedCount > 0) {
          const firstFailure = results.find(
            (result): result is PromiseRejectedResult => result.status === 'rejected',
          )?.reason;
          const failureMessage = firstFailure instanceof Error ? `：${firstFailure.message}` : '';
          toast.warning(`图片生成完成 ${successCount}/${targetShots.length}，${failedCount} 个失败${failureMessage}`);
        } else {
          toast.success(`图片已生成 (${successCount}/${targetShots.length})`);
        }
      } catch (error) {
        console.error('[QuickToolbar] image generation failed:', error);
        toast.error(error instanceof Error ? error.message : '图片生成失败，请重试');
        await refreshChapters().catch(() => undefined);
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'voiceover') {
      if (subAction === 'play') return;

      const state = useProjectStore.getState();
      const shots = (state.chapters ?? []).flatMap((chapter) => chapter.shots ?? []);
      if (shots.length === 0) {
        toast.info('暂无分镜，无法配音');
        return;
      }
      const voiceoverData = chaptersToVoiceoverCardData(state);
      const items = voiceoverData?.items ?? [];
      if (items.length === 0) {
        toast.info('当前没有可生成的配音条目');
        return;
      }

      if (subAction === 'confirmAll') {
        const incompleteCount = items.filter((item: any) => !String(item.audioUrl || '').trim()).length;
        try {
          await persistProjectUiState(projectId, {
            voiceoverConfirmed: true,
            voiceoverConfirmedAt: Date.now(),
          });
          toast.success(
            incompleteCount > 0
              ? `配音已确认，仍有 ${incompleteCount} 条未生成`
              : '配音已确认',
          );
        } catch (error) {
          toast.error(error instanceof Error ? error.message : '配音确认失败，请重试');
        }
        return;
      }

      const targets = subAction === 'regenerate'
        ? items
        : items.filter((item: any) => !String(item.audioUrl || '').trim());
      if (targets.length === 0) {
        toast.info('配音已全部生成');
        return;
      }

      setQuickPanelBusy(true);
      try {
        const results = await Promise.allSettled(targets.map(async (item: any) => {
          const response = await api.synthesizeTTS(projectId, item.dialogue, {
            voiceType: item.voiceType,
            emotion: item.emotion,
            character: item.character,
            shotId: item.id,
          });
          if (response.code !== 0 || !response.data?.audio_url) {
            const message = response.code === 402
              ? '配音额度不足 · 充值或换模型'
              : response.message || '语音生成失败';
            throw new Error(message);
          }
          return {
            ...item,
            audioUrl: response.data.audio_url,
            duration: response.data.duration ?? item.duration,
          };
        }));
        const generatedItems = items.map((item: any) => {
          const generated = results.find(
            (result): result is PromiseFulfilledResult<any> => (
              result.status === 'fulfilled' && result.value.id === item.id
            ),
          );
          return generated?.value ?? item;
        });
        const successCount = results.filter((result) => result.status === 'fulfilled').length;
        const voiceoverOverrides = Object.fromEntries(
          generatedItems
            .filter((item: any) => item.audioUrl)
            .map((item: any) => [String(item.id), {
              voiceType: item.voiceType,
              emotion: item.emotion,
              audioUrl: item.audioUrl,
              duration: item.duration,
              character: item.character,
              dialogue: item.dialogue,
            }]),
        );
        if (successCount > 0) {
          await persistProjectUiState(projectId, {
            voiceoverOverrides,
            voiceoverConfirmed: false,
          });
        }
        if (successCount < targets.length) {
          const firstFailure = results.find(
            (result): result is PromiseRejectedResult => result.status === 'rejected',
          )?.reason;
          const failureMessage = firstFailure instanceof Error ? `：${firstFailure.message}` : '';
          toast.warning(`配音已生成 ${successCount}/${targets.length}${failureMessage}`);
        } else {
          toast.success(`配音已生成 (${successCount}/${targets.length})`);
        }
      } catch (error) {
        console.error('[QuickToolbar] voiceover generation failed:', error);
        toast.error(error instanceof Error ? error.message : '配音生成失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
      }

    if (action === 'skill' && (subAction === 'save' || subAction === 'saveFile')) {
      const request = (payload ?? {}) as {
        skillId?: string;
        updates?: Record<string, unknown>;
        filename?: string;
        content?: string;
      };
      const skillId = String(request.skillId || '').trim();
      if (!skillId) {
        toast.info('当前没有可保存的 Skill');
        return;
      }
      setQuickPanelBusy(true);
      let savedData: unknown = null;
      try {
        const response = subAction === 'save'
          ? await api.updateSkill(skillId, request.updates || {})
          : await api.createSkillFile(skillId, String(request.filename || ''), String(request.content || ''));
        if (response.code !== 0) throw new Error(response.message || 'Skill 保存失败');
        savedData = response.data;
        toast.success(subAction === 'saveFile' ? 'Skill 文件已保存' : 'Skill 已保存');
      } catch (error) {
        console.error('[QuickToolbar] skill save failed:', error);
        throw error instanceof Error ? error : new Error('Skill 保存失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return savedData;
    }

    if (action === 'novel' && subAction === 'save') {
      const novel = typeof payload === 'object' && payload !== null
        ? String((payload as Record<string, unknown>).novel ?? '')
        : '';
      if (!novel.trim()) {
        toast.info('正文不能为空');
        return;
      }
      setQuickPanelBusy(true);
      try {
        const response = await api.updateNovel(projectId, novel, { splitChapters: true });
        if (response.code !== 0) throw new Error(response.message || '小说正文保存失败');
        const state = useProjectStore.getState();
        if (state.project?.id === projectId) {
          state.setProject({ ...state.project, novel });
        }
        state.setProjects(state.projects.map((item) => item.id === projectId ? { ...item, novel } : item));
        toast.success('小说正文已保存');
      } catch (error) {
        console.error('[QuickToolbar] novel save failed:', error);
        toast.error(error instanceof Error ? error.message : '小说正文保存失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'novel' && subAction === 'aiEdit') {
      const request = payload as Parameters<typeof editOutline>[1];
      setQuickPanelBusy(true);
      try {
        const result = await editOutline(projectId, request);
        const state = useProjectStore.getState();
        if (result.path) {
          const savedPath = result.path;
          const replaceSavedFile = (files: any[] | undefined) => [
            ...(files || []).filter((file) => (file.filePath || file.file_path) !== savedPath),
            {
              id: savedPath,
              projectId,
              filePath: savedPath,
              kind: savedPath.startsWith('settings/')
                ? 'settings'
                : savedPath.startsWith('outline/')
                  ? 'outline'
                : savedPath.startsWith('detailed-outline/')
                    ? 'detailed_outline'
                    : 'generic',
              title: savedPath,
              contentMarkdown: result.content,
              version: result.version,
              status: result.status,
            },
          ];
          if (state.project?.id === projectId) {
            state.setProject({
              ...state.project,
              markdownFiles: replaceSavedFile(state.project.markdownFiles),
              updatedAt: Date.now(),
            });
          }
          state.setProjects(state.projects.map((item) => (
            item.id === projectId
              ? { ...item, markdownFiles: replaceSavedFile(item.markdownFiles), updatedAt: Date.now() }
              : item
          )));
        }
        toast.success('AI 已按要求完成局部编辑');
        return result;
      } catch (error) {
        console.error('[QuickToolbar] outline edit failed:', error);
        throw error instanceof Error ? error : new Error('AI 编辑失败');
      } finally {
        setQuickPanelBusy(false);
      }
    }

    if (action === 'novel' && subAction === 'saveDetailedOutline') {
      const request = payload as {
        filePath?: string;
        content?: string;
        expectedVersion?: number;
      };
      if (!request.filePath || !request.content?.trim()) {
        throw new Error('文档内容不能为空');
      }
      setQuickPanelBusy(true);
      try {
        const response = await updateDetailedOutlineFile(projectId, {
          filePath: request.filePath,
          content: request.content,
          expectedVersion: request.expectedVersion,
        });
        if (response.code !== 0 || !response.data) {
          throw new Error(response.message || '文档保存失败');
        }
        const saved = response.data;
        const savedKind = saved.path.startsWith('settings/')
          ? 'settings'
          : saved.path.startsWith('outline/')
            ? 'outline'
            : saved.path.startsWith('detailed-outline/')
              ? 'detailed_outline'
              : 'generic';
        const replaceSavedFile = (files: any[] | undefined) => [
          ...(files || []).filter((file) => (file.filePath || file.file_path) !== saved.path),
          {
            id: saved.path,
            projectId,
            filePath: saved.path,
            kind: savedKind,
            title: saved.path,
            contentMarkdown: saved.content,
            version: saved.version,
            status: saved.status,
          },
        ];
        const state = useProjectStore.getState();
        if (state.project?.id === projectId) {
          state.setProject({
            ...state.project,
            markdownFiles: replaceSavedFile(state.project.markdownFiles),
            updatedAt: Date.now(),
          });
        }
        state.setProjects(state.projects.map((item) => (
          item.id === projectId
            ? { ...item, markdownFiles: replaceSavedFile(item.markdownFiles), updatedAt: Date.now() }
            : item
        )));
        toast.success(savedKind === 'settings' ? '总纲文档已保存' : '细纲已保存');
      } catch (error) {
        console.error('[QuickToolbar] detailed outline save failed:', error);
        throw error instanceof Error ? error : new Error('文档保存失败');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'novel' && subAction === 'requestAI') {
      const request = (payload ?? {}) as {
        type?: 'rewrite' | 'continue' | 'polish' | 'compare' | 'summary' | 'characters' | 'events' | 'draft';
        chapter?: { title?: string; content?: string };
        outline?: string;
        excerpt?: string;
      };
      const chapterTitle = String(request.chapter?.title || '当前章节');
      const chapterContent = String(request.chapter?.content || '').slice(0, 8000);
      const excerpt = String(request.excerpt || '').slice(0, 1200);
      const excerptContext = excerpt
        ? `\n\n用户选中的原文片段如下，请只针对这段处理：\n${excerpt}`
        : '';
      const instruction = request.type === 'rewrite'
        ? `请${excerpt ? '改写用户选中的小说片段' : `重写小说${chapterTitle}`}，保留核心剧情但提升叙事张力、人物行动和场景细节。${excerpt ? `本章上下文如下：\n${chapterContent}${excerptContext}` : `原文如下：\n${chapterContent}`}`
        : request.type === 'polish'
          ? `请${excerpt ? '润色用户选中的小说片段' : `润色小说${chapterTitle}`}，重点处理语言节奏、对白自然度和画面感，不改变剧情事实。${excerpt ? `本章上下文如下：\n${chapterContent}${excerptContext}` : `原文如下：\n${chapterContent}`}`
          : request.type === 'compare'
            ? `请对照小说${chapterTitle}的细纲与正文，指出已经兑现、遗漏或偏离的关键情节，并给出可直接修改的建议。细纲如下：\n${String(request.outline || '').slice(0, 4000)}\n正文如下：\n${chapterContent}`
            : request.type === 'draft'
              ? `请根据下面的细纲直接写出小说${chapterTitle}的完整章节正文。要求：只输出正文，不要解释写作过程；完成细纲中的关键事件；有具体场景、人物行动和冲突推进；结尾留下自然的阅读钩子。细纲如下：\n${String(request.outline || '').slice(0, 5000)}`
            : request.type === 'summary'
              ? `请为小说${chapterTitle}生成一份可直接放进作品资料库的章节摘要，包含：本章发生了什么、冲突推进、结尾悬念。控制在 150 字以内，不要评价文笔。正文如下：\n${chapterContent}`
              : request.type === 'characters'
                ? `请提取小说${chapterTitle}中实际出场或被明确提及的人物，按“人物｜本章行动/信息｜与主角关系”的格式列出；没有依据的内容不要猜。正文如下：\n${chapterContent}`
                : request.type === 'events'
                  ? `请提取小说${chapterTitle}的关键事件，按发生顺序列出“事件｜触发原因｜造成的后果”，只保留会影响后续剧情的事件。正文如下：\n${chapterContent}`
            : `请续写小说${chapterTitle}的下一段，承接现有结尾，不要重复前文，保持人物和叙事风格。原文如下：\n${chapterContent}`;
      void send(projectId, instruction);
      return;
    }

    if (action === 'novel' && subAction === 'saveSnapshot') {
      const snapshot = payload as NovelPreviewSnapshot;
      if (!snapshot?.novel?.trim()) return;
      const currentSnapshots = extractProjectUiState(useProjectStore.getState().project?.requirementData).novelSnapshots ?? [];
      const nextSnapshots = [
        snapshot,
        ...currentSnapshots.filter((item) => item.id !== snapshot.id),
      ].slice(0, 8);
      try {
        await persistProjectUiState(projectId, { novelSnapshots: nextSnapshots });
        toast.success('正文版本已保存');
      } catch (error) {
        console.error('[QuickToolbar] novel snapshot save failed:', error);
        toast.error(error instanceof Error ? error.message : '正文版本保存失败');
      }
      return;
    }

    if (action === 'novel' && subAction === 'restoreSnapshot') {
      const snapshot = payload as NovelPreviewSnapshot;
      if (!snapshot?.novel?.trim()) return;
      setQuickPanelBusy(true);
      try {
        const response = await api.updateNovel(projectId, snapshot.novel, { splitChapters: true });
        if (response.code !== 0) throw new Error(response.message || '正文恢复失败');
        const state = useProjectStore.getState();
        if (state.project?.id === projectId) state.setProject({ ...state.project, novel: snapshot.novel });
        state.setProjects(state.projects.map((item) => item.id === projectId ? { ...item, novel: snapshot.novel } : item));
        toast.success(`已恢复${snapshot.label}`);
      } catch (error) {
        console.error('[QuickToolbar] novel snapshot restore failed:', error);
        toast.error(error instanceof Error ? error.message : '正文恢复失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'novel' && subAction === 'generateScript') {
      const chapter = (payload ?? {}) as { title?: string; content?: string };
      const chapterTitle = String(chapter.title || '当前章节');
      const chapterContent = String(chapter.content || '').slice(0, 10000);
      if (!chapterContent.trim()) {
        toast.info('当前章节没有可转换的正文');
        return;
      }

      setQuickPanelBusy(true);
      try {
        const response = await withTimeout(
          api.generateScriptFromNovel(projectId, `## ${chapterTitle}\n\n${chapterContent}`),
          120_000,
          '剧本生成超时，请稍后重试',
        );
        if (response.code !== 0 || !response.data?.script) {
          throw new Error(response.message || '剧本生成失败');
        }

        await Promise.all([
          loadChapters(),
          useProjectStore.getState().fetchProject(projectId),
        ]);
        toast.success('短剧剧本已生成');
      } catch (error) {
        console.error('[QuickToolbar] novel to script failed:', error);
        toast.error(error instanceof Error ? error.message : '剧本生成失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'files' && subAction === 'upload') {
      if (!(payload instanceof File)) return;
      setQuickPanelBusy(true);
      try {
        const formData = new FormData();
        formData.append('file', payload);
        formData.append('project_id', projectId);
        formData.append('name', payload.name || 'untitled');
        formData.append('type', payload.type.startsWith('image/') ? 'image' : payload.type.startsWith('video/') ? 'video' : payload.type.startsWith('audio/') ? 'audio' : 'document');
        const response = await withTimeout(api.uploadAsset(formData), 20_000, '文件上传超时，请检查网络后重试');
        if (response.code !== 0) throw new Error(response.message || '文件上传失败');
        await withTimeout(loadAssets(), 10_000, '文件列表刷新超时，请稍后重试');
        toast.success(`已上传 ${payload.name}`);
      } catch (error) {
        console.error('[QuickToolbar] file upload failed:', error);
        toast.error(error instanceof Error ? error.message : '文件上传失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'files' && subAction === 'delete') {
      const file = payload as PreviewFile;
      if (!file?.id) return;
      setQuickPanelBusy(true);
      try {
        const response = await withTimeout(api.deleteAsset(file.id), 15_000, '文件删除超时，请稍后重试');
        if (response.code !== 0) throw new Error(response.message || '文件删除失败');
        await withTimeout(loadAssets(), 10_000, '文件列表刷新超时，请稍后重试');
        toast.success('文件已删除');
      } catch (error) {
        console.error('[QuickToolbar] file delete failed:', error);
        toast.error(error instanceof Error ? error.message : '文件删除失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'files' && subAction === 'rename') {
      const request = (payload ?? {}) as { file?: PreviewFile; name?: string };
      const file = request.file;
      const name = String(request.name || '').trim();
      if (
        !file?.id
        || !name
        || (file.source !== '项目素材' && file.source !== '项目文稿')
        || name === file.name
      ) return;
      setQuickPanelBusy(true);
      try {
        const response = await withTimeout(api.updateAsset(file.id, { name }), 15_000, '文件重命名超时，请稍后重试');
        if (response.code !== 0) throw new Error(response.message || '文件重命名失败');
        await withTimeout(loadAssets(), 10_000, '文件列表刷新超时，请稍后重试');
        toast.success('文件名已更新');
      } catch (error) {
        console.error('[QuickToolbar] file rename failed:', error);
        toast.error(error instanceof Error ? error.message : '文件重命名失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'files' && subAction === 'importNovel') {
      const file = payload as PreviewFile;
      const novel = String(file?.content || '');
      if (!novel.trim()) {
        toast.info('当前文件没有可导入的正文');
        return;
      }
      setQuickPanelBusy(true);
      try {
        const title = (file.name || '未命名小说')
          .replace(/\.[^.]+$/, '')
          .trim() || '未命名小说';
        const created = await api.createProject(title, undefined, undefined, 'novel');
        if (created.code !== 0 || !created.data?.id) {
          throw new Error(created.message || '新小说项目创建失败');
        }
        const newProjectId = String(created.data.id);
        try {
          const sourceFile = new File(
            [novel],
            file.name || '小说原文.txt',
            { type: file.mimeType || 'text/plain' },
          );
          const imported = await api.importNovelFile(newProjectId, sourceFile);
          if (imported.code !== 0) {
            throw new Error(imported.message || '原文导入失败');
          }
        } catch (cause) {
          await api.deleteProject(newProjectId).catch(() => undefined);
          throw cause;
        }
        await loadProjects();
        await switchProject(newProjectId);
        navigate(`/workspace/${encodeURIComponent(newProjectId)}`);
        toast.success(`《${file.name || '小说文件'}》已导入 · 可直接阅读`);
      } catch (error) {
        console.error('[QuickToolbar] novel import failed:', error);
        toast.error(error instanceof Error ? error.message : '导入新小说项目失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'novel' && subAction === 'split') {
      if (typeof window !== 'undefined' && !window.confirm(
        '拆分章节会为整本原文生成独立章节文件，文件很多时会比较慢。确定继续吗？',
      )) {
        return;
      }
      setQuickPanelBusy(true);
      try {
        const response = await api.splitNovel(projectId);
        if (response.code !== 0) throw new Error(response.message || '章节拆分失败');
        await loadProjectContext(projectId, {
          loadChapters: false,
          loadCanvas: false,
          loadDocuments: true,
          loadDocumentContent: false,
          includeNovelFiles: true,
        });
        setNovelWindow(null);
        toast.success(response.message || '章节已拆分');
      } catch (error) {
        console.error('[QuickToolbar] novel split failed:', error);
        toast.error(error instanceof Error ? error.message : '章节拆分失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'files' && subAction === 'requestAI') {
      const request = (payload ?? {}) as { file?: PreviewFile; intent?: string };
      const file = request.file ?? payload as PreviewFile;
      if (!file?.content && !file?.url) return;
      const intentPrompt: Record<string, string> = {
        character: '提取角色卡，包含人物目标、关系、外貌、性格、冲突和可用于画面的识别特征',
        scene: '提取场景与道具清单，包含时间、空间、氛围、关键物件和可视化细节',
        storyboard: '把内容拆成可执行的分镜建议，包含镜头景别、动作、对白、时长和画面重点',
        analyze: '提取其中对当前创作最有价值的设定、情节或可执行修改建议',
      };
      const intent = intentPrompt[request.intent || 'analyze'] || intentPrompt.analyze;
      const source = file.content
        ? file.content.slice(0, 10000)
        : `媒体地址：${file.url}`;
      void send(projectId, `请${intent}。项目文件《${file.name}》内容如下：\n${source}`);
      return;
    }

    if (action === 'files' && subAction === 'useInChat') {
      const file = payload as PreviewFile;
      if (!file?.name) return;
      const reference = file.content
        ? `\n\n【引用文件：${file.name}】\n${file.content.slice(0, 12000)}`
        : file.url
          ? `\n\n【引用素材：${file.name}】\n![${file.name}](${file.url})`
          : `\n\n【引用文件：${file.name}】`;
      setInput((current) => `${current}${reference}`.trimStart());
      window.setTimeout(() => textareaRef.current?.focus(), 0);
      return;
    }

    if (action === 'compose' && subAction === 'draftChange') {
      const draft = payload as PreviewDraft;
      if (!draft || !Array.isArray(draft.shots)) return;
      try {
        await persistProjectUiState(projectId, { previewDraft: draft });
      } catch (error) {
        console.warn('[QuickToolbar] preview draft persistence skipped:', error);
      }
      return;
    }

    if (action === 'compose' && subAction === 'displayChange') {
      const options = (payload ?? {}) as {
        aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
        audioMode?: 'all' | 'dialogue' | 'silent';
        subtitleVisible?: boolean;
        backgroundMusic?: string;
      };
      try {
        await persistProjectUiState(projectId, {
          ...(options.aspectRatio ? { previewAspectRatio: options.aspectRatio } : {}),
          ...(options.audioMode ? { previewAudioMode: options.audioMode } : {}),
          ...(options.subtitleVisible !== undefined ? { previewSubtitleVisible: options.subtitleVisible } : {}),
          ...(options.backgroundMusic !== undefined ? { previewBackgroundMusic: options.backgroundMusic } : {}),
        });
      } catch (error) {
        console.warn('[QuickToolbar] preview display persistence skipped:', error);
      }
      return;
    }

    if (action === 'compose' && subAction === 'addComment') {
      const comment = (payload ?? {}) as {
        shotId?: string;
        timeSeconds?: number;
        content?: string;
      };
      const content = String(comment.content || '').trim();
      if (!content) return;
      const created = await createComment({
        shotId: comment.shotId,
        timeSeconds: Number.isFinite(Number(comment.timeSeconds))
          ? Number(comment.timeSeconds)
          : undefined,
        content,
      });
      if (created) toast.success(`已添加 ${formatPreviewTime(Number(comment.timeSeconds) || 0)} 时间点评论`);
      else toast.error('时间点评论添加失败，请重试');
      return;
    }

    if (action === 'compose' && subAction === 'applyDraft') {
      const draft = payload as PreviewDraft;
      if (!draft || !Array.isArray(draft.shots)) return;
      const state = useProjectStore.getState();
      const projectShots = (state.chapters ?? []).flatMap((chapter) => chapter.shots ?? []);
      const shotMap = new Map(projectShots.map((shot) => [String(shot.id), shot]));
      const draftShots = draft.shots.filter((shot) => shotMap.has(String(shot.id)));
      if (draftShots.length === 0) {
        toast.info('没有可应用的预览修改');
        return;
      }

      setQuickPanelBusy(true);
      try {
        const durationUpdates = draftShots.filter((shot) => Number(shot.duration) > 0);
        const results = await Promise.allSettled(durationUpdates.map(async (draftShot) => {
          const duration = Number(draftShot.duration);
          const current = shotMap.get(String(draftShot.id));
          if (!current || current.duration === duration) return;
          const response = await api.updateShot(String(draftShot.id), { duration });
          if (response.code !== 0) throw new Error(response.message || `镜头 ${draftShot.id} 更新失败`);
          state.updateShot(String(draftShot.id), { duration });
        }));
        const orderedIds = [
          ...draftShots.map((shot) => String(shot.id)),
          ...projectShots
            .map((shot) => String(shot.id))
            .filter((id) => !draftShots.some((shot) => String(shot.id) === id)),
        ];
        const reorderResponse = await api.reorderProjectShots(projectId, orderedIds);
        if (reorderResponse.code !== 0) {
          throw new Error(reorderResponse.message || '镜头顺序保存失败');
        }
        await persistProjectUiState(projectId, { previewDraft: draft });
        await loadChapters();
        const failedCount = results.filter((result) => result.status === 'rejected').length;
        if (failedCount > 0) {
          toast.warning(`预览顺序已应用，但有 ${failedCount} 个镜头时长保存失败`);
        } else {
          toast.success('预览草稿已应用到项目');
        }
      } catch (error) {
        console.error('[QuickToolbar] preview draft apply failed:', error);
        toast.error(error instanceof Error ? error.message : '预览草稿应用失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    if (action === 'compose' && subAction === 'requestEdit') {
      const detail = (payload ?? {}) as Record<string, unknown>;
      const shotNo = String(detail.shotNo ?? '');
      const description = String(detail.description ?? '');
      const dialogue = String(detail.dialogue ?? '');
      void send(
        projectId,
        `请直接修改第${shotNo}镜。当前画面：${description}${dialogue ? `；对白：${dialogue}` : ''}。先给出修改后的镜头内容，再更新对应分镜。`,
      );
      return;
    }

    if (action === 'compose' && subAction === 'generateVariant') {
      const variant = (payload ?? {}) as Record<string, unknown>;
      const label = String(variant.label || '传播版本');
      const targetDuration = Number(variant.targetDuration);
      const instruction = variant.type === 'character-highlight'
        ? '请从当前作品中剪出主角高光版本，优先保留角色出场、关键动作和情绪转折。'
        : variant.type === 'quote-card'
          ? '请从当前作品中挑选最有传播力的名台词，生成台词卡视频和对应海报文案。'
          : `请从当前作品生成${label}，优先选择前三秒有冲突或悬念的镜头${targetDuration ? `，总时长控制在${targetDuration}秒左右` : ''}。`;
      void send(projectId, instruction);
      return;
    }

    if (action === 'compose' && (subAction === 'generate' || subAction === 'regenerate')) {
      const state = useProjectStore.getState();
      const shots = (state.chapters ?? []).flatMap((chapter) => chapter.shots ?? []);
      const requestedOptions = typeof payload === 'object' && payload !== null
        ? payload as Record<string, unknown>
        : {};
      const previewDraft = requestedOptions.previewDraft;
      const draftById = new Map(
        previewDraft && typeof previewDraft === 'object' && Array.isArray((previewDraft as Record<string, unknown>).shots)
          ? ((previewDraft as Record<string, unknown>).shots as Array<Record<string, unknown>>)
            .filter((shot) => typeof shot?.id === 'string')
            .map((shot) => [String(shot.id), shot] as const)
          : [],
      );
      const renderableShots = shots.filter((shot) => {
        const draftShot = draftById.get(String(shot.id));
        return !draftShot?.hidden && draftShot?.status !== 'discard';
      });
      if (shots.length === 0) {
        toast.info('暂无分镜，无法合成');
        return;
      }
      const missingImageCount = renderableShots.filter((shot) => !String(shot.imageUrl || '').trim()).length;
      if (renderableShots.length === 0) {
        toast.info('预览草稿中没有可合成的镜头');
        return;
      }
      if (missingImageCount === renderableShots.length) {
        toast.info('至少生成一个画面后才能开始合成');
        return;
      }
      if (missingImageCount > 0) {
        toast.info(`已有画面优先 · 跳过 ${missingImageCount} 个未出图镜头`);
      }
      const aspectRatio = ['16:9', '9:16', '1:1', '4:5'].includes(String(requestedOptions.aspectRatio))
        ? String(requestedOptions.aspectRatio)
        : '16:9';
      const audioMode = ['all', 'dialogue', 'silent'].includes(String(requestedOptions.audioMode))
        ? String(requestedOptions.audioMode)
        : 'all';
      const renderOptions = {
        durationPerShot: Number(requestedOptions.durationPerShot) || 3,
        transitionType: String(requestedOptions.transitionType || 'fade'),
        ttsEnabled: requestedOptions.ttsEnabled === true,
        subtitleEnabled: requestedOptions.subtitleEnabled !== false,
        subtitleStyle: String(requestedOptions.subtitleStyle || 'bottom'),
        fps: Number(requestedOptions.fps) || 30,
        aspectRatio,
        audioMode,
        backgroundMusic: String(requestedOptions.backgroundMusic || '').trim() || undefined,
      };

      setQuickPanelBusy(true);
      try {
        const start = await api.generateAnimatic(projectId, {
          options: renderOptions,
          previewDraft: previewDraft && typeof previewDraft === 'object'
            ? previewDraft as Record<string, unknown>
            : undefined,
        });
        if (start.code !== 0 || !start.data) {
          const message = start.code === 402
            ? '视频额度不足 · 充值或换模型'
            : start.message || '视频合成启动失败';
          throw new Error(message);
        }

        const generationId = String(
          start.data.id ?? start.data.generationId ?? start.data.generation_id ?? '',
        ).trim();
        if (!generationId) throw new Error('视频合成任务未返回任务编号');

        for (let attempt = 0; attempt < 30; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          const status = await api.getAnimaticStatus(projectId, generationId);
          if (status.code !== 0 || !status.data) {
            throw new Error(status.message || '视频合成状态获取失败');
          }
          const state = String(status.data.status || '').toLowerCase();
          if (state === 'error' || state === 'failed') {
            throw new Error(status.data.message || '视频合成失败');
          }
          if (state !== 'completed' && state !== 'done') continue;

          const result = await api.getAnimaticResult(projectId, generationId);
          const videoUrl = String(result.data?.videoUrl ?? result.data?.video_url ?? '').trim();
          if (!videoUrl) throw new Error('视频合成完成但未返回视频地址');
          const projectStore = useProjectStore.getState();
          const currentProject = projectStore.project;
          const response = await api.updateProject(projectId, {
            videoUrl,
            ...(currentProject?.id === projectId && currentProject.stateVersion
              ? { stateVersion: currentProject.stateVersion }
              : {}),
          });
          if (response.code !== 0) {
            throw new Error(response.message || '视频结果保存失败');
          }
          const nextVersion = Number(response.data?.stateVersion ?? response.data?.state_version);
          if (currentProject?.id === projectId) {
            projectStore.setProject({
              ...currentProject,
              videoUrl,
              ...(nextVersion > 0 ? { stateVersion: nextVersion } : {}),
            });
          }
          toast.success('视频已合成');
          return;
        }
        throw new Error('视频合成时间较长，请稍后在预览面板刷新');
      } catch (error) {
        console.error('[QuickToolbar] animatic generation failed:', error);
        toast.error(error instanceof Error ? error.message : '视频合成失败，请重试');
      } finally {
        setQuickPanelBusy(false);
      }
      return;
    }

    const panelActionMap: Record<string, string> = {
      script: '请帮我完善剧本内容',
      storyboard: '请帮我生成分镜表',
      'generate-image': '请帮我生成画面',
      voiceover: '请帮我生成配音',
      compose: '请帮我合成视频',
      export: '请帮我导出项目',
    };
    const subActionMap: Record<string, string> = {
      addChapter: '请在剧本中新增一个章节',
      regenerate: '请重新生成当前内容',
      editChapter: '请修改章节内容',
      confirmChapter: '已确认该章节',
      confirmAll: '已确认全部内容',
      add: '请新增一个分镜',
      exportCSV: '导出 CSV 分镜表',
      generateImages: '请生成分镜对应的图片',
      reorder: '已调整分镜顺序',
      play: '播放配音',
      start: '开始配音',
      generate: '开始生成',
      download: '下载文件',
      share: '生成分享链接',
    };
    const message = subActionMap[subAction] || panelActionMap[action] || `请处理${action}相关操作`;
    void send(projectId, message);
  }, [loadChapters, loadProjects, navigate, projectId, send, toast]);

  // Keep the project conversation scope in sync even when the visual header is
  // hidden. The home page changes project context outside ChatPanel, so this
  // effect is also the single fallback for direct route changes.
  useEffect(() => {
    if (!isAuthenticated || !projectId) return;
    const preferredSessionId = ((location.state as { sessionId?: string } | null)?.sessionId || '').trim();
    void loadProjectSessions(projectId, {
      preferredSessionId: preferredSessionId || undefined,
    });
  }, [isAuthenticated, loadProjectSessions, location.state, projectId]);

  useEffect(() => {
    if (
      !isAuthenticated
      || !projectId
      || projectSessionsLoadedFor !== projectId
      || !activeSessionId
      || getSessionProjectId(sessions.find((session) => session.id === activeSessionId)) === projectId
      || projectSessions.some((session) => session.id === activeSessionId)
    ) {
      return;
    }
    useChatStore.getState().setActiveSession(projectSessions[0]?.id || null);
  }, [
    activeSessionId,
    isAuthenticated,
    projectId,
    projectSessions,
    projectSessionsLoadedFor,
    sessions,
  ]);

  // refresh/load时自动加载聊天历史 - loadProjectContext already handles this
  useEffect(() => {
    if (!isAuthenticated || !activeSessionId) {
      lastLoadedRef.current = '';
      return;
    }
    if (!isStreaming) {
      const key = activeSessionId;
      if (lastLoadedRef.current === key || lastLoadedHistoryKey === key) return;
      lastLoadedRef.current = key;
      loadChatHistory(activeSessionId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, isAuthenticated, isStreaming, lastLoadedHistoryKey]);

  // A refreshed page has no browser-side stream. Reattach to the persisted
  // runtime once the selected session history is available.
  useEffect(() => {
    if (!isAuthenticated || !activeSessionId || isStreaming) return;
    const historyKey = activeSessionId;
    if (lastLoadedHistoryKey !== historyKey) return;
    const attemptKey = `${historyKey}:${activeRunId ?? ''}`;
    if (resumeAttemptRef.current === attemptKey) return;
    resumeAttemptRef.current = attemptKey;

    void (async () => {
      const active = await useChatStore.getState().loadRuntimeState(activeSessionId);
      if (!active) {
        resumeAttemptRef.current = '';
        return;
      }
      const runId = useChatStore.getState().activeRunId;
      if (runId) {
        const runProjectId = useChatStore.getState().activeRunProjectId || projectId;
        if (runProjectId) await resumeRun(runProjectId, activeSessionId, runId);
      }
    })();
  }, [
    projectId,
    activeSessionId,
    activeRunId,
    isAuthenticated,
    isStreaming,
    lastLoadedHistoryKey,
    resumeRun,
  ]);

  useKeyboardShortcuts({
    'new-chat': () => { /* clear chat */ },
    'fullscreen': () => { /* toggle fullscreen */ },
  });

  useEffect(() => {
    if (!project?.id) return;

    const projectState = useProjectStore.getState();
    const currentProject = projectState.project;
    if (!currentProject?.videoUrl) return;

    const latestVideoData = chaptersToVideoPreviewCardData(projectState);
    if (!latestVideoData?.videoUrl) return;

    const cardStore = useCardStore.getState();
    const videoCards = cardStore.getCardsByType('video_preview');
    videoCards.forEach((card) => {
      const currentData = (card.data || {}) as Record<string, any>;
      const nextData = {
        ...currentData,
        ...latestVideoData,
      };
      const needsUpdate = currentData.videoUrl !== latestVideoData.videoUrl
        || currentData.thumbnailUrl !== latestVideoData.thumbnailUrl
        || currentData.title !== latestVideoData.title
        || currentData.subtitle !== latestVideoData.subtitle
        || currentData.duration !== latestVideoData.duration;
      if (!needsUpdate) return;

      const nextStatus = card.status === 'confirmed' ? 'confirmed' : 'ready';
      cardStore.setCard(card.id, {
        ...card,
        status: nextStatus,
        data: nextData,
      });
    });
  }, [project?.id, project?.videoUrl, project?.title, project?.chapterCount, project?.shotCount]);

  const mentionReferences = useMemo(
    () => buildMentionReferences({ canvasNodes, assets, project }),
    [assets, canvasNodes, project],
  );
  const mentionCandidates = useMemo(
    () => mentionSearch === null || mentionCategory === null
      ? []
      : filterMentionReferences(mentionReferences, mentionSearch, mentionCategory),
    [mentionCategory, mentionReferences, mentionSearch],
  );
  const mentionCategories = useMemo(
    () => mentionSearch === null
      ? []
      : getMentionCategories(mentionReferences, mentionSearch),
    [mentionReferences, mentionSearch],
  );
  const selectedMentionReferences = useMemo(
    () => getMentionedReferences(input, mentionReferences),
    [input, mentionReferences],
  );
  const resolveChatMention = useCallback((mentionName: string) => {
    const reference = mentionReferences.find((candidate) => (
      [candidate.token, ...(candidate.legacyTokens || []), `@${candidate.alias}`]
        .filter(Boolean)
        .some((token) => token === mentionName)
    ));
    if (!reference) return {};
    return {
      asset: {
        id: reference.id,
        key: String(reference.token || '').replace(/^@asset\[/i, '').replace(/\]$/, ''),
        name: reference.label,
        title: reference.alias,
        src: reference.thumbnailUrl,
      },
    };
  }, [mentionReferences]);

  const slashCandidates = useMemo(() => {
    const query = slashTrigger?.query ?? '';
    if (slashTrigger === null) return [];
    if (!query) return [...SLASH_COMMANDS];
    return SLASH_COMMANDS.filter((command) => (
      command.name.includes(query)
      || command.label.includes(query)
      || command.description.includes(query)
      || command.keywords.some((keyword) => keyword.toLowerCase().includes(query))
    ));
  }, [slashTrigger]);

  const insertMention = useCallback((reference: MentionReference) => {
    const textarea = textareaRef.current;
    const cursorPos = textarea?.getSelectionOffset?.() ?? input.length;
    const trigger = getMentionTrigger(input, cursorPos);
    if (!trigger) return;
    const token = `${reference.token} `;
    const newInput = input.slice(0, trigger.start) + token + input.slice(trigger.end);
    const nextCaret = trigger.start + token.length;
    setInput(newInput);
    setMentionSearch(null);
    setMentionCategory(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionOffset?.(nextCaret);
    });
  }, [input]);

  const selectMentionCategory = useCallback((category: MentionCategoryKey) => {
    setMentionCategory(category);
    setMentionSearch('');
    setMentionIndex(0);
  }, []);

  const backToMentionCategories = useCallback(() => {
    setMentionCategory(null);
    setMentionIndex(0);
  }, []);

  const removeMention = useCallback((reference: MentionReference) => {
    const tokens = [reference.token, ...(reference.legacyTokens || [])]
      .sort((left, right) => right.length - left.length);
    const token = tokens.find((candidate) => input.includes(candidate));
    if (!token) return;

    const tokenStart = input.indexOf(token);
    const before = input.slice(0, tokenStart);
    const after = input.slice(tokenStart + token.length).replace(/^ /u, '');
    const nextInput = before + after;
    setInput(nextInput);
    setMentionSearch(null);
    setMentionCategory(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      const nextCaret = Math.min(tokenStart, nextInput.length);
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionOffset?.(nextCaret);
    });
  }, [input]);

  const insertSlashCommand = useCallback((command: SlashCommand) => {
    const textarea = textareaRef.current;
    const cursorPos = textarea?.getSelectionOffset?.() ?? input.length;
    const trigger = getSlashTrigger(input, cursorPos);
    if (!trigger) return;
    const token = `/${command.name} `;
    const nextInput = input.slice(0, trigger.start) + token + input.slice(trigger.end);
    const nextCaret = trigger.start + token.length;
    setInput(nextInput);
    setSlashTrigger(null);
    setSlashIndex(0);
    setMentionSearch(null);
    setMentionCategory(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionOffset?.(nextCaret);
    });
  }, [input]);

  const resizeComposer = useCallback(() => {
    const textarea = textareaRef.current?.getElement?.();
    if (!textarea) return;
    textarea.style.height = 'auto';
    const nextHeight = Math.min(
      Math.max(textarea.scrollHeight, CHAT_TEXTAREA_MIN_HEIGHT),
      CHAT_TEXTAREA_MAX_HEIGHT,
    );
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > CHAT_TEXTAREA_MAX_HEIGHT ? 'auto' : 'hidden';
  }, []);

  useLayoutEffect(() => {
    resizeComposer();
  }, [input, resizeComposer]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const element = scrollRef.current;
    if (!element) return;
    followScrollRef.current = true;
    setShowScrollToBottom(false);
    setHasPendingChatContent(false);
    if (typeof element.scrollTo === 'function') {
      element.scrollTo({ top: element.scrollHeight, behavior });
      // jsdom and a few embedded webviews expose scrollTo without applying it.
      if (element.scrollTop !== element.scrollHeight) {
        element.scrollTop = element.scrollHeight;
      }
    } else {
      element.scrollTop = element.scrollHeight;
    }
  }, []);

  const handleChatScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const atBottom = isNearChatBottom(element);
    followScrollRef.current = atBottom;
    setShowScrollToBottom(!atBottom);
    if (atBottom) setHasPendingChatContent(false);
  }, []);

  const handleComposerWheel = useCallback((event: WheelEvent<HTMLTextAreaElement>) => {
    const textarea = event.currentTarget;
    const scrollHost = scrollRef.current;
    if (!scrollHost) return;

    const hasInternalOverflow = textarea.scrollHeight > textarea.clientHeight;
    const atTop = textarea.scrollTop <= 0;
    const atBottom = textarea.scrollTop + textarea.clientHeight >= textarea.scrollHeight - 1;
    const shouldChainToConversation = !hasInternalOverflow
      || (event.deltaY < 0 && atTop)
      || (event.deltaY > 0 && atBottom);

    if (shouldChainToConversation && event.deltaY !== 0) {
      event.preventDefault();
      scrollHost.scrollTop += event.deltaY;
    }
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (mentionDropdownRef.current && !mentionDropdownRef.current.contains(e.target as Node)) {
        setMentionSearch(null);
        setMentionCategory(null);
      }
      if (scriptImportMenuRef.current && !scriptImportMenuRef.current.contains(e.target as Node)) {
        setShowScriptImportMenu(false);
      }
      if (slashCommandMenuRef.current && !slashCommandMenuRef.current.contains(e.target as Node)) {
        setSlashTrigger(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const sessionKey = activeSessionId ?? 'none';
    const sessionChanged = scrollSessionRef.current !== sessionKey;
    scrollSessionRef.current = sessionKey;

    if (sessionChanged || followScrollRef.current) {
      scrollToBottom();
      return;
    }

    // Keep the user's reading position stable while runtime events or tokens arrive.
    setShowScrollToBottom(true);
    setHasPendingChatContent(true);
  }, [
    activeSessionId,
    conversationSnapshot?.revision,
    isPreparing,
    isStreaming,
    projectId,
    reconnecting,
    scrollToBottom,
    streamingContent,
    timeline,
    visibleSendError,
  ]);

  const handleSlashCommand = useCallback(async (command: SlashCommand) => {
    if (command.name === 'clear') {
      setInput('');
      setMentionSearch(null);
      setSlashTrigger(null);
      setSendError('');
      return;
    }

    if (command.name === 'help') {
      toast.info('可用操作：/compact 压缩上下文，/clear 清空输入，/help 查看帮助');
      setInput('');
      setSlashTrigger(null);
      return;
    }

    if (command.name !== 'compact') return;
    if (isBusy) {
        toast.info('会话处理中，暂不可压缩');
      return;
    }
    if (!isApiAuthenticated()) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    if (!projectId || !activeSessionId) {
      toast.info('当前还没有可压缩的会话历史');
      return;
    }

    setSendError('');
    setIsPreparing(true);
    try {
      const response = await api.compactAgentSession(activeSessionId, projectId || undefined);
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '上下文压缩失败');
      }
      setInput('');
      setSlashTrigger(null);
      setSlashIndex(0);
      await loadChatHistory(activeSessionId);
      toast.success(response.data.message || '上下文压缩完成');
    } catch (error) {
      setSendError(error instanceof Error ? error.message : '上下文压缩失败，请稍后重试');
    } finally {
      setIsPreparing(false);
    }
  }, [
    activeSessionId,
    isBusy,
    loadChatHistory,
    location.pathname,
    navigate,
    projectId,
    toast,
  ]);

  const handleSend = useCallback(async () => {
    const text = (textareaRef.current?.getText?.() ?? input).trim();
    const images = uploadedImagesRef.current;
    if (!text && images.length === 0) return;

    const slashCommand = text.startsWith('/')
      ? SLASH_COMMANDS.find((command) => text === `/${command.name}`)
      : undefined;
    if (slashCommand) {
      if (images.length > 0) {
        toast.info('快捷操作不支持图片附件');
        return;
      }
      await handleSlashCommand(slashCommand);
      return;
    }

    if (isBusy) {
      if (text) {
        setQueuedMessages((current) => [
          ...current,
          { id: `queued_${Date.now()}_${current.length}`, text },
        ]);
        setInput('');
      }
      uploadedImagesRef.current = [];
      return;
    }

    const queuedPrompt = mergeChatPrompts(
      ...queuedMessages
        .filter((message) => message.id !== blockedQueueItemIdRef.current)
        .map((message) => message.text),
    );
    const promptBeforeImages = mergeChatPrompts(
      pendingFailedPromptRef.current,
      queuedPrompt,
      text,
    );
    setSendError('');
    scrollToBottom('auto');
    try {
      if (!isApiAuthenticated()) {
        navigate('/login', { state: { from: location.pathname } });
        return;
      }
      const selectedProject = useProjectStore.getState().project;
      const runProjectId = String(selectedProject?.id || '').trim();
      if (!runProjectId) {
        setInput(text);
        setSendError('请选择项目');
        return;
      }
      const sessionIdAtSend = useChatStore.getState().activeSessionId;
      setIsPreparing(true);
      // Upload images first (并行上传), then send text with image URLs
      let imageUrls: string[] = [];
      try {
        const uploadResults = await Promise.allSettled(
          images.map(async (file) => {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('type', 'image');
            formData.append('project_id', runProjectId);
            const res = await api.uploadAsset(formData);
            if (res.code === 0 && res.data) {
              return res.data.url || res.data.src || '';
            }
            return '';
          }),
        );
        const successCount = uploadResults.filter((r) => r.status === 'fulfilled' && r.value).length;
        const failCount = uploadResults.length - successCount;
        if (failCount > 0) {
          toast.error(`${failCount} 张图片上传失败`);
        }
        imageUrls = uploadResults
          .filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled')
          .map((r) => r.value)
          .filter(Boolean);
      } catch (e) {
        console.error('图片上传失败:', e);
        toast.error('图片上传失败，请重试');
      }
      uploadedImagesRef.current = [];
      const messageWithImages = imageUrls.length > 0
        ? promptBeforeImages + '\n\n' + imageUrls.map(u => `![image](${u})`).join('\n')
        : promptBeforeImages;
      const resolvedMessage = resolveMentionText(messageWithImages, mentionReferences);
      const mentionContext = buildMentionedContext(
        promptBeforeImages,
        canvasNodes,
        assets,
        selectedProject,
        activeAgentType,
      );
      const styleContext = buildActiveStyleInternalContext(
        selectedProject?.requirementData,
      );
      const internalContext = {
        ...(mentionContext ?? {}),
        ...(styleContext ?? {}),
      };

      // A new explicit send consumes the failed/queued batch. If this
      // request fails again, it will be rebuilt as one merged prompt.
      pendingFailedPromptRef.current = '';
      queueDrainBlockedRef.current = false;
      blockedQueueItemIdRef.current = null;
      setQueuedMessages([]);
      lastSubmittedPromptRef.current = resolvedMessage;
      const started = await send(runProjectId, resolvedMessage, {
        agentType: activeAgentType,
        model: isLocalRuntime ? selectedModel : undefined,
        internalContext: Object.keys(internalContext).length > 0 ? internalContext : undefined,
        sessionId: sessionIdAtSend || undefined,
      });
      if (started) {
        setInput('');
        uploadedImagesRef.current = [];
      } else {
        lastSubmittedPromptRef.current = null;
        pendingFailedPromptRef.current = resolvedMessage;
        setSendError('消息发送失败，请稍后重试');
      }
    } finally {
      setIsPreparing(false);
    }
  }, [
    activeAgentType,
    assets,
    canvasNodes,
    homeMode,
    input,
    isBusy,
    location.pathname,
    navigate,
    project,
    scrollToBottom,
    selectedModel,
    send,
    handleSlashCommand,
    mentionReferences,
    toast,
    queuedMessages,
  ]);

  useEffect(() => {
    // send() resolves when the stream starts, not when the AI finishes. The
    // store reports a later transport/runtime failure through chatError.
    if (isStreaming) {
      submittedStreamActiveRef.current = true;
      return;
    }
    if (!lastSubmittedPromptRef.current) {
      return;
    }
    if (!chatError && submittedStreamActiveRef.current) {
      lastSubmittedPromptRef.current = null;
      submittedStreamActiveRef.current = false;
      return;
    }
    if (!chatError) return;
    pendingFailedPromptRef.current = mergeChatPrompts(
      pendingFailedPromptRef.current,
      lastSubmittedPromptRef.current,
    );
    lastSubmittedPromptRef.current = null;
    submittedStreamActiveRef.current = false;
  }, [chatError, isStreaming]);

  useEffect(() => {
    if (
      isBusy
      || queueDrainBlockedRef.current
      || queuedMessages.length === 0
      || !projectId
    ) return;
    if (queueSendingRef.current) return;

    const batch = queuedMessages;
    const batchIds = new Set(batch.map((message) => message.id));
    const mergedPrompt = mergeChatPrompts(
      pendingFailedPromptRef.current,
      ...batch.map((message) => message.text),
    );
    if (!mergedPrompt) {
      setQueuedMessages((current) => current.filter((message) => !batchIds.has(message.id)));
      return;
    }

    queueSendingRef.current = true;
    pendingFailedPromptRef.current = '';
    lastSubmittedPromptRef.current = mergedPrompt;
    void Promise.resolve(send(projectId, mergedPrompt))
      .then((started) => {
        if (started !== false) {
          setQueuedMessages((current) => current.filter((message) => !batchIds.has(message.id)));
          blockedQueueItemIdRef.current = null;
        } else {
          // Keep one merged item visible, but block the effect from retrying
          // it immediately. A later explicit send can extend this batch.
          lastSubmittedPromptRef.current = null;
          pendingFailedPromptRef.current = mergedPrompt;
          queueDrainBlockedRef.current = true;
          const failedItemId = `queued_failed_${Date.now()}`;
          blockedQueueItemIdRef.current = failedItemId;
          setQueuedMessages((current) => [
            { id: failedItemId, text: mergedPrompt },
            ...current.filter((message) => !batchIds.has(message.id)),
          ]);
        }
      })
      .finally(() => {
        queueSendingRef.current = false;
      });
  }, [isBusy, projectId, queuedMessages, send]);

  useEffect(() => {
    if (queuedMessages.length <= 1 && queueExpanded) {
      setQueueExpanded(false);
    }
  }, [queueExpanded, queuedMessages.length]);

  useEffect(() => {
    setNovelReference(null);
    setNovelWindow(null);
    setNovelWindowLoading(false);
    setNovelChapterLoading(false);
    setNovelChapterSaving(false);
    setNovelPreviewOpenRequested(false);
  }, [projectId]);

  const openNovelPreview = useCallback(() => {
    if (!projectId) return;
    setActiveQuickPanel('novel');
    setNovelPreviewOpenRequested(true);
  }, [projectId]);

  useEffect(() => {
    if (
      !novelPreviewOpenRequested
      || !projectId
      || activeQuickPanel !== 'novel'
    ) return;
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('comic:open-preview', {
        detail: { panel: 'novel', projectId },
      }));
      setNovelPreviewOpenRequested(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeQuickPanel, novelPreviewOpenRequested, projectId]);

  const loadNovelWindow = useCallback(async (offset = 0) => {
    if (!projectId || !novelReference?.id) return;
    setNovelWindowLoading(true);
    try {
      const response = await api.getProjectDocumentWindow(
        projectId,
        'novel',
        offset,
        5000,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '正文读取失败');
      }
      const data = response.data as Record<string, unknown>;
      const contentMarkdown = String(data.contentMarkdown ?? data.content_markdown ?? '');
      const nextOffset = Number(data.nextOffset ?? data.next_offset);
      setNovelWindow({
        documentId: String(data.id || novelReference.id),
        title: String(data.title || novelReference.title),
        contentMarkdown,
        offset: Number(data.offset ?? 0),
        limit: Number(data.limit ?? 5000),
        version: Number.isFinite(Number(data.version)) ? Number(data.version) : undefined,
        totalLength: Number(data.totalLength ?? data.total_length ?? novelReference.charCount),
        hasPrevious: Boolean(data.hasPrevious ?? data.has_previous),
        hasNext: Boolean(data.hasNext ?? data.has_next),
        nextOffset: Number.isFinite(nextOffset) ? nextOffset : null,
      });
    } catch (error) {
      console.error('[ChatPanel] novel window load failed:', error);
      toast.error(error instanceof Error ? error.message : '正文读取失败，请重试');
    } finally {
      setNovelWindowLoading(false);
    }
  }, [novelReference, projectId, toast]);

  const saveNovelWindow = useCallback(async (payload: NovelPreviewWindowSavePayload) => {
    if (!projectId) return;
    setNovelWindowSaving(true);
    try {
      const response = await api.updateProjectDocumentWindow(
        projectId,
        'novel',
        payload,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '正文窗口保存失败');
      }
      const data = response.data as Record<string, unknown>;
      const nextOffset = Number(data.nextOffset ?? data.next_offset);
      const nextWindow: NovelPreviewWindow = {
        documentId: String(data.id || novelReference?.id || ''),
        title: String(data.title || novelReference?.title || '小说文件'),
        contentMarkdown: String(data.contentMarkdown ?? data.content_markdown ?? payload.content),
        offset: Number(data.offset ?? payload.offset),
        limit: Number(data.limit ?? 5000),
        version: Number.isFinite(Number(data.version)) ? Number(data.version) : undefined,
        totalLength: Number(
          data.totalLength
            ?? data.total_length
            ?? novelReference?.charCount
            ?? 0,
        ),
        hasPrevious: Boolean(data.hasPrevious ?? data.has_previous),
        hasNext: Boolean(data.hasNext ?? data.has_next),
        nextOffset: Number.isFinite(nextOffset) ? nextOffset : null,
      };
      setNovelWindow(nextWindow);
      setNovelReference((current) => current
        ? { ...current, charCount: nextWindow.totalLength }
        : current);
      toast.success('当前正文段已保存');
    } catch (error) {
      console.error('[ChatPanel] novel window save failed:', error);
      toast.error(error instanceof Error ? error.message : '正文窗口保存失败，请重试');
      throw error;
    } finally {
      setNovelWindowSaving(false);
    }
  }, [novelReference, projectId, toast]);

  const requestNovelChapter = useCallback(async (filePath: string) => {
    if (!projectId || !filePath) return;
    setNovelChapterLoading(true);
    try {
      await loadProjectDocumentContent(projectId, { filePath });
    } catch (error) {
      console.error('[ChatPanel] novel chapter load failed:', error);
      toast.error(error instanceof Error ? error.message : '章节读取失败，请重试');
    } finally {
      setNovelChapterLoading(false);
    }
  }, [loadProjectDocumentContent, projectId, toast]);

  const saveNovelChapter = useCallback(async (
    payload: NovelPreviewChapterFileSavePayload,
  ) => {
    if (!projectId || !payload.filePath) return;
    setNovelChapterSaving(true);
    try {
      const response = await api.updateProjectMarkdownFile(projectId, payload.filePath, {
        content: payload.content,
        expectedVersion: payload.expectedVersion,
      });
      if (response.code !== 0) {
        throw new Error(response.message || '章节 Markdown 保存失败');
      }
      await loadProjectDocumentContent(projectId, { filePath: payload.filePath });
      toast.success('当前章节已保存');
    } catch (error) {
      console.error('[ChatPanel] novel chapter save failed:', error);
      toast.error(error instanceof Error ? error.message : '章节保存失败，请重试');
      throw error;
    } finally {
      setNovelChapterSaving(false);
    }
  }, [loadProjectDocumentContent, projectId, toast]);

  useEffect(() => {
    if (
      activeQuickPanel !== 'novel'
      || !novelReference?.id
      || novelWindow?.documentId === novelReference.id
    ) return;
    void loadNovelWindow(0);
  }, [activeQuickPanel, loadNovelWindow, novelReference?.id, novelWindow?.documentId]);

  const handleNovelImport = useCallback(async (file: File, importAsProject = false) => {
    if (!project?.id || scriptImportLoading) return;
    setScriptImportLoading(true);
    setScriptImportError('');
    try {
      if (!importAsProject) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('project_id', project.id);
        formData.append('name', file.name || '小说原文.txt');
        formData.append('type', 'document');
        const res = await api.uploadAsset(formData);
        if (res.code !== 0 || !res.data) {
          throw new Error(res.message || '文件导入失败');
        }
        await loadAssets();
        setShowScriptImportMenu(false);
        toast.success(`已将《${file.name || '文件'}》导入为普通文件`);
        return;
      }

      const title = (file.name || '未命名小说')
        .replace(/\.[^.]+$/, '')
        .trim() || '未命名小说';
      const created = await api.createProject(title, undefined, undefined, 'novel');
      if (created.code !== 0 || !created.data?.id) {
        throw new Error(created.message || '新小说项目创建失败');
      }
      const newProjectId = String(created.data.id);
      try {
        const imported = await api.importNovelFile(newProjectId, file);
        if (imported.code !== 0) {
          throw new Error(imported.message || '原文导入失败');
        }
      } catch (cause) {
        await api.deleteProject(newProjectId).catch(() => undefined);
        throw cause;
      }
      await loadProjects();
      await switchProject(newProjectId);
      navigate(`/workspace/${encodeURIComponent(newProjectId)}`);
      setShowScriptImportMenu(false);
      toast.success(`《${file.name || '小说文件'}》已导入 · 可直接阅读`);
    } catch (err) {
      setScriptImportError(err instanceof Error ? err.message : '网络错误');
    } finally {
      setScriptImportLoading(false);
    }
  }, [loadAssets, loadProjects, navigate, project?.id, scriptImportLoading, toast]);

  const handleNovelFileChange = useCallback(async (
    e: React.ChangeEvent<HTMLInputElement>,
    importAsProject: boolean,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleNovelImport(file, importAsProject);
  }, [handleNovelImport]);

  const handleOpenNovelImport = useCallback(() => {
    if (isBusy || scriptImportLoading) return;
    setScriptImportError('');
    setShowScriptImportMenu(true);
  }, [isBusy, scriptImportLoading]);

  const handleChange = useCallback((value: string) => {
    setInput(value);

    const cursorPos = textareaRef.current?.getSelectionOffset?.() ?? value.length;
    const nextSlashTrigger = getSlashTrigger(value, cursorPos);
    if (nextSlashTrigger) {
      setSlashTrigger(nextSlashTrigger);
      setSlashIndex(0);
      setMentionSearch(null);
      setMentionCategory(null);
      return;
    }
    setSlashTrigger(null);

    const nextMentionTrigger = getMentionTrigger(value, cursorPos);
    if (nextMentionTrigger) {
      setMentionSearch(nextMentionTrigger.query);
      setMentionIndex(0);
    } else {
      setMentionSearch(null);
      setMentionCategory(null);
    }
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (slashTrigger !== null && slashCandidates.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashIndex((prev) => Math.min(prev + 1, slashCandidates.length - 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashIndex((prev) => Math.max(prev - 1, 0));
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          if (slashCandidates[slashIndex]) insertSlashCommand(slashCandidates[slashIndex]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashTrigger(null);
          return;
        }
      }

      if (mentionSearch !== null) {
        const mentionItemCount = mentionCategory === null
          ? mentionCategories.length
          : mentionCandidates.length;
        if (e.key === 'ArrowDown') {
          if (mentionItemCount === 0) return;
          e.preventDefault();
          setMentionIndex(prev => Math.min(prev + 1, mentionItemCount - 1));
          return;
        }
        if (e.key === 'ArrowUp') {
          if (mentionItemCount === 0) return;
          e.preventDefault();
          setMentionIndex(prev => Math.max(prev - 1, 0));
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          if (mentionCategory === null && mentionCategories.length > 0) {
            e.preventDefault();
            const category = mentionCategories[mentionIndex];
            if (category) selectMentionCategory(category.key);
            return;
          }
          if (mentionCandidates.length > 0) {
            e.preventDefault();
            if (mentionCandidates[mentionIndex]) {
              insertMention(mentionCandidates[mentionIndex]);
            }
            return;
          }
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          if (mentionCategory !== null) {
            backToMentionCategories();
          } else {
            setMentionSearch(null);
          }
          return;
        }
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [
      handleSend,
      insertMention,
      mentionCategories,
      mentionCategory,
      insertSlashCommand,
      mentionCandidates,
      mentionIndex,
      mentionSearch,
      selectMentionCategory,
      backToMentionCategories,
      slashCandidates,
      slashIndex,
      slashTrigger,
    ],
  );

  const items = useMemo<ChatTimelineItem[]>(
    () => normalizeChatTimeline(isAuthenticated ? timeline : []),
    [isAuthenticated, timeline],
  );
  const renderWindow = useMemo(
    () => projectChatConversationWindow(items, conversationSnapshot, chatRenderLimit),
    [chatRenderLimit, conversationSnapshot, items],
  );
  const renderItems = renderWindow.nodes;
  const historyKey = activeSessionId ?? '';
  const hasOlderHistoryPage = Boolean(historyPageMeta[historyKey]?.hasMore);
  const hasOlderMessages = renderWindow.hasMore || hasOlderHistoryPage;
  const loadOlderMessages = async () => {
    if (hasOlderHistoryPage && activeSessionId) {
      const loaded = await loadOlderChatHistory(activeSessionId);
      if (loaded) {
        setChatRenderLimit((current) => current + CHAT_RENDER_PAGE_SIZE);
        return;
      }
    }
    if (renderWindow.hasMore) {
      setChatRenderLimit((current) => current + CHAT_RENDER_PAGE_SIZE);
    }
  };
  const lastAssistantNodeKey = useMemo(
    () => [...renderItems]
      .reverse()
      .find((item) => item.kind === 'message' && item.item.role === 'assistant')
      ?.key,
    [renderItems],
  );
  const visibleRenderItems = useMemo(
    () => renderItems.filter((item) => {
      if (!isStreaming || !streamingContent.trim()) return true;
      if (streamingMessageId) {
        return !isCoveredByStreamingDraft(item, streamingContent, streamingMessageId);
      }
      return item.key !== lastAssistantNodeKey
        || !isCoveredByStreamingDraft(item, streamingContent);
    }),
    [isStreaming, lastAssistantNodeKey, renderItems, streamingContent, streamingMessageId],
  );
  const liveStreamingItem: ChatConversationViewNode | null = isStreaming && streamingContent.trim()
    ? {
        kind: 'message',
        key: 'live-streaming-assistant',
        anchorSeq: Number.MAX_SAFE_INTEGER,
        showAssistantHeader: false,
        item: {
          kind: 'message',
          id: 'live-streaming-assistant',
          role: 'assistant',
          content: streamingContent,
          createdAt: Date.now(),
          source: 'local',
          visibility: 'visible',
        },
      }
    : null;
  const hasHistoricalRichCards = useMemo(
    () => renderItems.some((item) => (
      (item.kind === 'card')
      || (item.kind === 'message' && item.item.role === 'assistant' && /<!--CARD[\s\S]*?-->/.test(toPlainText(item.item.content)))
    )),
    [renderItems],
  );
  const hasMessages = renderItems.length > 0
    || renderWindow.hasMore
    || isStreaming
    || isPreparing
    || Boolean(visibleSendError);
  useEffect(() => {
    setChatRenderLimit(CHAT_RENDER_PAGE_SIZE);
  }, [activeSessionId, projectId]);
  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) {
      setComposerHeight(0);
      return;
    }

    const updateHeight = () => {
      setComposerHeight(Math.ceil(footer.getBoundingClientRect().height));
    };
    updateHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(footer);
    return () => observer.disconnect();
  }, [hasMessages, noFooter]);

  const currentNovelReference = useMemo<ImportedNovelReference | null>(() => {
    if (!novelReference?.id) return null;
    const document = (project?.markdownDocuments || []).find(
      (item) => item.id === novelReference.id,
    );
    return {
      id: novelReference.id,
      title: String(document?.title || novelReference.title || '小说文件'),
      charCount: Number(
        document?.contentLength
          ?? document?.content_length
          ?? novelReference.charCount
          ?? 0,
      ),
    };
  }, [novelReference, project?.markdownDocuments]);

  const dashboardData = useMemo(
      () => buildQuickToolbarDashboardData({
        project,
        chapters,
        assets,
        cards,
        comments,
          novelWindow,
          novelWindowLoading,
          novelWindowSaving,
          onRequestNovelWindow: loadNovelWindow,
          onSaveNovelWindow: saveNovelWindow,
          novelChapterLoading,
          novelChapterSaving,
          onRequestNovelChapter: requestNovelChapter,
          onSaveNovelChapter: saveNovelChapter,
          onSplitNovel: async () => {
            await handleQuickToolbarAction('novel', 'split');
          },
        }),
    [
      assets,
      cards,
      chapters,
      comments,
      handleQuickToolbarAction,
      loadNovelWindow,
      novelChapterLoading,
      novelChapterSaving,
      novelWindow,
      novelWindowLoading,
      novelWindowSaving,
      requestNovelChapter,
      project,
      saveNovelChapter,
      saveNovelWindow,
    ],
  );

  const isEmptyHome = homeMode && !hasMessages;

  return (
    <div
      className={`${isEmptyHome ? 'home-chat-container' : 'home-chat-messages-container'} ${standalone ? 'rounded-[var(--r-md)]' : ''}${homeMode ? ' home-chat-preview-layout' : ''}${homeMode && activeQuickPanel ? ' is-preview-open' : ''}`}
      style={{ '--home-chat-composer-height': `${composerHeight}px` } as CSSProperties}
    >
      <div className={`home-chat-conversation-column${isEmptyHome ? ' home-chat-empty-state' : ''}`}>
      {isEmptyHome ? (
        <>
          <div className="home-chat-hero">
            <h1 className="home-chat-hero-title">绘星</h1>
            <h2 className="home-chat-hero-subtitle">你的 AI 漫剧创作助理</h2>
          </div>

          <div className="home-chat-input-wrapper" style={{ marginTop: 'var(--spacing-7)' }}>
            <div className="home-chat-slim-card">
              <div className="relative">
                {currentNovelReference && (
                  <div className="home-chat-mention-clips" aria-label="已引用文件">
                    <NovelReferenceClip
                      reference={currentNovelReference}
                      onOpen={openNovelPreview}
                      onRemove={() => {
                        setNovelReference(null);
                        setNovelWindow(null);
                      }}
                    />
                  </div>
                )}
                {selectedMentionReferences.length > 0 && (
                  <div className="home-chat-mention-clips" aria-label="已引用资料">
                    {selectedMentionReferences.map((reference) => (
                      <MentionClip
                        key={reference.token}
                        reference={reference}
                        onRemove={() => removeMention(reference)}
                      />
                    ))}
                  </div>
                )}
                <MentionEditor
                  ref={textareaRef}
                  value={input}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  placeholder="输入创意思路、小说片段或剧本内容，AI 将自动拆解为漫剧分镜..."
                  className="home-chat-slim-input"
                  disabled={homeMode ? false : isBusy}
                  style={{ width: '100%', background: 'transparent', border: 'none', outline: 'none', color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', fontFamily: 'inherit', resize: 'none' }}
                  referenceAssets={mentionReferences}
                  resolveMention={resolveChatMention}
                />
                <SlashCommandMenu
                  menuRef={slashCommandMenuRef}
                  commands={slashCandidates}
                  activeIndex={slashIndex}
                  onSelect={insertSlashCommand}
                  onHover={setSlashIndex}
                />
                <MentionMenu
                  menuRef={mentionDropdownRef}
                  open={mentionSearch !== null}
                  references={mentionCandidates}
                  categories={mentionCategories}
                  selectedCategory={mentionCategory}
                  activeIndex={mentionIndex}
                  loading={mentionSearch !== null && mentionAssetsLoading}
                  onSelect={insertMention}
                  onSelectCategory={selectMentionCategory}
                  onBack={backToMentionCategories}
                  onHover={setMentionIndex}
                />
              </div>
              <div className="home-chat-slim-input-actions">
                <div className="home-chat-slim-input-agent">
                  <SessionSelector projectId={projectId} placement="top" />
                  {isLocalRuntime && (
                    <ChatModelSelector
                      value={selectedModel}
                      options={chatModelOptions}
                      onChange={setSelectedModel}
                      disabled={isBusy}
                    />
                  )}
                  <AgentSwitcher compact projectId={projectId} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)' }}>
                  <button
                    type="button"
                    onClick={handleOpenNovelImport}
                    className="home-chat-tool-btn w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center shrink-0 transition-colors hover:bg-[var(--color-workspace-hover)]"
                    title="上传文件"
                    aria-label="上传文件"
                  >
                    <Upload size={14} />
                  </button>
                  <button
                    onClick={handleSend}
                    disabled={isBusy}
                    aria-label="发送"
                    className="home-chat-slim-send"
                    style={{
                      width: 28, height: 28, borderRadius: '50%', border: 'none',
                      background: 'var(--color-bg-hover)', color: 'var(--color-text-secondary)', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 'var(--text-base)', opacity: input.trim() && !isBusy ? 1 : 0.4,
                    }}
                  >
                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current">
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <NovelImportDialog
            open={showScriptImportMenu}
            menuRef={scriptImportMenuRef}
            inputRef={scriptImportInputRef}
            loading={scriptImportLoading}
            error={scriptImportError}
            onClose={() => setShowScriptImportMenu(false)}
            onFileChange={handleNovelFileChange}
          />

          <div className="home-chat-slim-settings">
            <div className="home-chat-slim-setting-group home-chat-slim-mode-setting">
              <span className="home-chat-slim-setting-label">
                <StudioAICoreIcon size={12} />
                创作模式
              </span>
              <AgentModeSelector projectId={projectId} />
            </div>
          </div>
        </>
      ) : (
        <>
      {(!noHeader || (!homeMode && !standalone)) && (
        <div className="px-5 py-4 flex justify-between items-center shrink-0">
          {!noHeader && (
            <div className="flex items-center gap-2 font-bold text-base tracking-wide">
              {BOT_ICON}
              {AI_NAME}
            </div>
          )}
          <div className="flex items-center gap-2">
            <ProjectSelector
              projects={projectOptions.map((item) => ({
                id: item.id,
                title: displayProjectTitle(item.title),
                updatedAt: item.updatedAt,
                shotCount: item.shotCount,
                status: item.status,
              }))}
              activeId={projectId || undefined}
              onSelect={(nextProjectId) => void handleProjectSelect(nextProjectId)}
              onCreateNew={() => navigate('/projects')}
              compact
              createLabel="管理项目"
            />
            <AgentSwitcher compact projectId={projectId} />
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        className="home-chat-messages-scroll"
        data-conversation-scroll
        onScroll={handleChatScroll}
      >
        <>
          {hasHistoricalRichCards && (
            <div
              role="note"
              className="mb-3 rounded-[var(--r-sm)] border border-[var(--color-border-subtle)] bg-[var(--color-accent-muted)] px-3 py-2 text-xs leading-5 text-[var(--color-text-tertiary)]"
            >
              聊天中的脚本、分镜卡片保留的是历史执行结果；当前项目状态以画布、左侧剧本和右侧面板为准。
            </div>
          )}
          {hasOlderMessages && (
            <div className="mb-3 flex justify-center">
              <button
                type="button"
                className="rounded-[var(--r-full)] border border-[var(--color-border-subtle)] px-3 py-1.5 text-xs text-[var(--color-text-tertiary)] transition hover:border-[var(--color-border-strong)] hover:text-[var(--color-text-primary)]"
                data-testid="chat-load-older"
                disabled={historyLoadingOlder}
                onClick={() => { void loadOlderMessages(); }}
              >
                {historyLoadingOlder ? '正在加载更早消息...' : '加载更早消息'}
              </button>
            </div>
          )}
          {visibleRenderItems.map((item) => {
            return (
              <TimelineBlock
                key={item.key}
                item={item}
                send={send}
              projectId={previewProjectId}
                sessionId={activeSessionId ?? undefined}
                loadChapters={loadChapters}
                project={project}
              ensureProjectContext={ensurePreviewProject}
              />
            );
          })}
          {liveStreamingItem && (
            <TimelineBlock
              item={liveStreamingItem}
              send={send}
            projectId={previewProjectId}
              sessionId={activeSessionId ?? undefined}
              loadChapters={loadChapters}
              project={project}
            ensureProjectContext={ensurePreviewProject}
            />
          )}

          {reconnecting && (
            <div className="home-chat-reconnect-status" role="status" aria-live="polite">
              连接中断，正在重连...（第 {reconnecting.attempt} 次）
            </div>
          )}

          {(isPreparing || isStreaming || activeRunId) && (
            <ChatTurnStatus status={activityStatus} />
          )}

          {visibleSendError && (
            <div
              className="mt-1 rounded-[var(--r-sm)] border border-[var(--color-danger-muted)] bg-[var(--color-danger-muted)] px-3 py-2 text-xs text-[var(--color-danger)]"
              role="alert"
              aria-live="polite"
              data-testid="chat-error-notice"
            >
              {visibleSendError}
            </div>
          )}

          <div
            className="home-chat-scroll-end-spacer"
            aria-hidden="true"
            style={{ height: `${Math.max(24, Math.min(composerHeight, 160))}px` }}
          />
          {showScrollToBottom && (
            <div className="home-chat-scroll-bottom-slot">
              <button
                type="button"
                className="home-chat-scroll-bottom-btn"
                onClick={() => scrollToBottom('smooth')}
                aria-label={hasPendingChatContent ? '有新内容，回到底部' : '回到底部'}
                data-testid="chat-scroll-to-bottom"
              >
                <ChevronDown size={14} aria-hidden="true" />
                {hasPendingChatContent && <span className="sr-only">有新内容</span>}
              </button>
            </div>
          )}
        </>
      </div>

      </>
      )}

      {!noFooter && (
        <div ref={footerRef} className={`home-chat-footer${isEmptyHome ? ' home-chat-empty-footer' : ''}`}>
          {!isEmptyHome && (
            <>
              <div className="home-chat-skills-bar">
              <span className="home-chat-skill-item" onClick={() => navigate('/?view=skills')}>
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 stroke-current fill-none"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                创作模式
              </span>
              <span className="home-chat-skill-item" onClick={() => navigate('/?view=skills')}>
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 stroke-current fill-none"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
                社区精选
              </span>
              <button
                type="button"
                onClick={handleOpenNovelImport}
                className="ml-auto inline-flex items-center gap-1.5 cursor-pointer rounded-[var(--r-full)] border border-[var(--color-workspace-border)] px-3 py-1.5 text-xs text-[var(--color-workspace-secondary)] hover:text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)] transition"
              >
                <Upload size={12} />
                上传小说
              </button>
              </div>

              <NovelImportDialog
                open={showScriptImportMenu}
                menuRef={scriptImportMenuRef}
                inputRef={scriptImportInputRef}
                loading={scriptImportLoading}
                error={scriptImportError}
                onClose={() => setShowScriptImportMenu(false)}
                onFileChange={handleNovelFileChange}
              />
            </>
          )}

          <QuickToolbar
            onAction={(_action) => {
              if (!project?.id) return;
              // QuickToolbar actions are handled by QuickToolbar internally
            }}
            panelContainerRef={homeMode ? previewDockRef : undefined}
            contextKey={projectId}
            onPanelChange={handleQuickPanelChange}
            projectId={previewProjectId}
            // Home 预览是只读入口，AI 运行时仍允许打开；面板内部操作
            // 继续由 panelDisabled 单独控制。
            disabled={homeMode ? false : isBusy}
            dashboardData={dashboardData}
            onPanelAction={handleQuickToolbarAction}
            panelDisabled={isStreaming || quickPanelBusy}
          />

          {!isEmptyHome && (
            <div className="home-chat-composer-stack">
            {queuedMessages.length > 0 && (
              <div
                className="home-chat-queue-dock"
                data-testid="chat-queue-dock"
                data-expanded={queueExpanded || undefined}
              >
                <div className="home-chat-queue-panel">
                  {queuedMessages.length > 1 && (
                    <button
                      type="button"
                      className="home-chat-queue-header"
                      aria-expanded={queueExpanded}
                      onClick={() => setQueueExpanded((value) => !value)}
                    >
                      <span className="home-chat-queue-header-title">
                        <span className="home-chat-queue-icon"><QueueIcon /></span>
                        待处理 {queuedMessages.length}
                      </span>
                      {queueExpanded
                        ? <ChevronDown size={14} aria-hidden="true" />
                        : <ChevronUp size={14} aria-hidden="true" />}
                    </button>
                  )}
                  {(queuedMessages.length === 1 || queueExpanded) && (
                    <div className="home-chat-queue-list" role="list">
                      {queuedMessages.map((queued, index) => (
                        <div className="home-chat-queue-row" key={queued.id} role="listitem">
                          {queuedMessages.length === 1 && (
                            <span className="home-chat-queue-icon"><QueueIcon /></span>
                          )}
                          <span className="home-chat-queue-preview">{queued.text}</span>
                          <button
                            type="button"
                            className="home-chat-queue-remove"
                            aria-label={`移除第 ${index + 1} 条待处理消息`}
                            onClick={() => {
                              if (queued.id === blockedQueueItemIdRef.current) {
                                pendingFailedPromptRef.current = '';
                                queueDrainBlockedRef.current = false;
                                blockedQueueItemIdRef.current = null;
                              }
                              setQueuedMessages((current) => current.filter((item) => item.id !== queued.id));
                            }}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <ImageUpload onUpload={(files) => {
              uploadedImagesRef.current = [...uploadedImagesRef.current, ...files];
            }} disabled={isBusy}>
              <div className="home-chat-input-area">
              {project?.activeSkillId && (
                <div className="home-chat-input-skill-slot">
                  <ActiveSkillBadge
                    skillId={project.activeSkillId}
                    onRemove={() => {
                      const projectId = project?.id;
                      if (!projectId) return;
                      api.setProjectSkill(projectId, null).then(() => {
                        const store = useProjectStore.getState();
                        if (store.project?.id === projectId) {
                          const nextProject = { ...store.project, activeSkillId: undefined };
                          store.setProject(nextProject);
                          store.setProjects(
                            store.projects.map((p) => (
                              p.id === projectId ? { ...p, activeSkillId: undefined } : p
                            )),
                          );
                        }
                      });
                    }}
                  />
                </div>
              )}
              {selectedMentionReferences.length > 0 && (
                <div className="home-chat-mention-clips" aria-label="已引用资料">
                  {selectedMentionReferences.map((reference) => (
                    <MentionClip
                      key={reference.token}
                      reference={reference}
                      onRemove={() => removeMention(reference)}
                    />
                  ))}
                </div>
              )}
              {currentNovelReference && (
                <div className="home-chat-mention-clips" aria-label="已引用文件">
                  <NovelReferenceClip
                    reference={currentNovelReference}
                    onOpen={openNovelPreview}
                    onRemove={() => {
                      setNovelReference(null);
                      setNovelWindow(null);
                    }}
                  />
                </div>
              )}
              {homeMode && (
                <div className="home-chat-input-agent-row">
                  <AgentSwitcher compact projectId={projectId} />
                </div>
              )}
              <div className="relative">
                <MentionEditor
                  ref={textareaRef}
                  value={input}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  onWheel={handleComposerWheel}
                  placeholder="输入你的创意或请求,可拖拽/粘贴图片..."
                  className="home-chat-input-textarea"
                  referenceAssets={mentionReferences}
                  resolveMention={resolveChatMention}
                />

                <SlashCommandMenu
                  menuRef={slashCommandMenuRef}
                  commands={slashCandidates}
                  activeIndex={slashIndex}
                  onSelect={insertSlashCommand}
                  onHover={setSlashIndex}
                />

              <MentionMenu
                menuRef={mentionDropdownRef}
                open={mentionSearch !== null}
                references={mentionCandidates}
                categories={mentionCategories}
                selectedCategory={mentionCategory}
                activeIndex={mentionIndex}
                loading={mentionSearch !== null && mentionAssetsLoading}
                onSelect={insertMention}
                onSelectCategory={selectMentionCategory}
                onBack={backToMentionCategories}
                onHover={setMentionIndex}
              />
              </div>
              <div className="home-chat-input-bottom">
                <SessionSelector projectId={projectId} placement="top" />
                <div className="home-chat-input-tools">
                  {isLocalRuntime && (
                    <ChatModelSelector
                      value={selectedModel}
                      options={chatModelOptions}
                      onChange={setSelectedModel}
                      disabled={isBusy}
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleOpenNovelImport}
                    className="home-chat-tool-btn w-7 h-7 rounded-[var(--r-sm)] flex items-center justify-center shrink-0 transition-colors hover:bg-[var(--color-workspace-hover)]"
                    title="上传小说"
                  >
                    <Upload size={14} />
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs text-[var(--color-workspace-secondary)]">
                  {isStreaming || activeRunId ? (
                    <button
                      type="button"
                      onClick={abort}
                      aria-label="停止"
                      className="w-7 h-7 bg-[var(--color-danger)] rounded-[var(--r-sm)] flex items-center justify-center shrink-0 hover:bg-[var(--color-action-hover)] transition"
                    >
                      {STOP_ICON}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSend}
                      disabled={!input.trim() && uploadedImagesRef.current.length === 0}
                      aria-label="发送消息" data-testid="chat-send-button"
                      className="home-chat-send-btn-small disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {SEND_ICON}
                    </button>
                  )}
                </div>
              </div>
              </div>
            </ImageUpload>
          </div>
          )}
        </div>
      )}
      </div>

      {homeMode && !noFooter && (
        <aside
          ref={previewDockRef}
          className={`home-chat-preview-dock${activeQuickPanel ? ' is-open' : ''}`}
          data-testid="home-chat-preview-dock"
          data-open={activeQuickPanel ? 'true' : 'false'}
          aria-hidden={!activeQuickPanel}
          aria-label="右侧预览区域"
        />
      )}
    </div>
  );
}

function ActiveSkillBadge({ skillId, onRemove }: { skillId: string; onRemove: () => void }) {
  const [skillName, setSkillName] = useState<string | null>(null);

  useEffect(() => {
    api.getSkill(skillId).then((res) => {
      if (res.data) {
        setSkillName((res.data as any).name || null);
      }
    }).catch(() => setSkillName(null));
  }, [skillId]);

  return (
    <span
      className="home-chat-skill-item home-chat-active-skill"
      style={{
        background: 'var(--color-accent-muted)',
        border: '1px solid var(--color-border-default)',
        color: 'var(--color-accent)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--spacing-1)',
      }}
      title="创作模式 · 已启用"
    >
      <StudioAICoreIcon size={12} />
      {skillName || '加载中'}
      <span style={{ fontSize: 'var(--text-xs)', opacity: 0.65, marginLeft: 2 }}>已启用</span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
        aria-label="移除模式"
        title="移除模式"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginLeft: 2,
          padding: 0,
          border: 'none',
          background: 'transparent',
          color: 'inherit',
          opacity: 0.65,
          cursor: 'pointer',
        }}
      >
        <X size={12} />
      </button>
    </span>
  );
}

function formatNovelCharCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '正文已保存';
  if (value >= 10000) return `${(value / 10000).toFixed(1).replace(/\.0$/, '')} 万字`;
  return `${value.toLocaleString()} 字`;
}

function NovelReferenceClip({
  reference,
  onOpen,
  onRemove,
}: {
  reference: ImportedNovelReference;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <span
      className="home-chat-novel-reference-clip"
      role="button"
      tabIndex={0}
      title="打开正文阅读器"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      <span className="home-chat-novel-reference-clip-icon" aria-hidden="true">
        <BookOpen size={14} strokeWidth={1.8} />
      </span>
      <span className="home-chat-mention-clip-copy">
        <strong>{reference.title}</strong>
        <span>{formatNovelCharCount(reference.charCount)} · 阅读</span>
      </span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
        aria-label={`移除引用 ${reference.title}`}
        title="移除本次引用，不删除文件"
      >
        <X size={12} />
      </button>
    </span>
  );
}

function MentionClip({
  reference,
  onRemove,
}: {
  reference: MentionReference;
  onRemove: () => void;
}) {
  const Icon = reference.icon;
  return (
    <span
      className="home-chat-mention-clip"
      title={`引用 ${reference.label}`}
    >
      <span className="home-chat-mention-clip-preview" aria-hidden="true">
        {reference.thumbnailUrl ? (
          <img src={reference.thumbnailUrl} alt="" />
        ) : (
          <Icon size={13} strokeWidth={1.8} />
        )}
      </span>
      <span className="home-chat-mention-clip-copy">
        <strong>{reference.label}</strong>
        <span>@{reference.alias}</span>
      </span>
      <span className="home-chat-mention-clip-kind">{reference.badge}</span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
        aria-label={`移除引用 ${reference.label}`}
        title="移除引用"
      >
        <X size={12} />
      </button>
    </span>
  );
}
