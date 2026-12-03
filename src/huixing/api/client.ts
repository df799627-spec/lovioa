import type {
  AssetType,
  CanvasMediaEntry,
  CompiledStyleKnowledge,
  GeneratedStyleBatch,
  StyleKnowledge,
} from '../types';
import { extractProjectUiState, stringifyProjectRequirementData } from '../lib/projectMeta';
import { runtime } from '../lib/runtime';

function normalizeApiBaseUrl(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '/') return '';
  if (trimmed === '/api') return '';
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

export const BASE_URL = normalizeApiBaseUrl(runtime.apiBaseUrl);
// Assigned after the ApiClient is instantiated below. resolveMediaUrl lives
// above the class definition but needs the instance for the media-token cache.
let defaultApi: ApiClient | null = null;
export const COMIC_V2 = '/api/comic/v2';
const readTimeoutEnv = (name: string, fallback: number): number => {
  const raw = Number(import.meta.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
};

const API_REQUEST_TIMEOUT_MS = readTimeoutEnv('VITE_API_REQUEST_TIMEOUT_MS', 15_000);
export const AI_REQUEST_TIMEOUT_MS = readTimeoutEnv(
  'VITE_AI_REQUEST_TIMEOUT_MS',
  300_000,
);
const DOCUMENT_IMPORT_TIMEOUT_MS = readTimeoutEnv(
  'VITE_DOCUMENT_IMPORT_TIMEOUT_MS',
  120_000,
);

export async function readExportBlob(response: Response, format: string): Promise<Blob> {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const normalized = format.toLowerCase();
  const isPdf = normalized === 'pdf'
    && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  const isPng = normalized === 'png'
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJson = normalized === 'json' && bytes[0] === 0x7b;
  const isText = normalized === 'csv' && bytes.length > 0;
  if (!(isPdf || isPng || isJson || isText)) {
    const text = new TextDecoder().decode(bytes).slice(0, 300);
    throw new Error(text || '导出文件内容无效');
  }
  return new Blob([bytes], {
    type: response.headers.get('content-type') || 'application/octet-stream',
  });
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = API_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException('请求超时', 'TimeoutError'));
  }, timeoutMs);
  const upstreamSignal = init.signal;
  const abortFromUpstream = () => controller.abort(
    upstreamSignal?.reason ?? new DOMException('请求已取消', 'AbortError'),
  );

  if (upstreamSignal) {
    if (upstreamSignal.aborted) {
      controller.abort(upstreamSignal.reason);
    } else {
      upstreamSignal.addEventListener('abort', abortFromUpstream, { once: true });
    }
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
    upstreamSignal?.removeEventListener('abort', abortFromUpstream);
  }
}

export function buildApiUrl(path: string, baseUrl: string = BASE_URL): string {
  const cleanBase = normalizeApiBaseUrl(baseUrl);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const normalizedPath = cleanPath.startsWith('/comic/v2')
    ? `/api${cleanPath}`
    : cleanPath;
  return cleanBase ? `${cleanBase}${normalizedPath}` : normalizedPath;
}

/** Resolve private media paths returned by the API for both web and Electron. */
/**
 * Tag a private media path with the given query token.
 */
function tagMediaUrl(url: string, token: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}media_token=${encodeURIComponent(token)}`;
}

const MEDIA_TOKEN_QUERY_PATTERN = /[?&](?:media_token|(?:media_)?access_token)=/;

/**
 * Synchronously resolve a private media path using whatever token is
 * available right now:
 * 1. a cached short-lived media token (issued by /auth/media-token),
 * 2. the legacy session token, for older flows.
 *
 * Media URLs rendered before the dedicated token arrives keep working;
 * once the media token is cached, subsequent renders use it instead of
 * exposing the long-lived session JWT in query strings.
 */
export function resolveMediaUrl(value: unknown, baseUrl: string = BASE_URL): string {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw || /^(?:https?:|data:|blob:|file:|\/\/)/i.test(raw)) return raw;
  if (raw.startsWith('/uploads/') || raw.startsWith('/output/')) {
    const url = buildApiUrl(raw, baseUrl);
    // Already-tagged URLs (for example persisted by an older client) must not
    // accumulate a second token or cache-busting parameter.
    if (MEDIA_TOKEN_QUERY_PATTERN.test(url)) return url;
    const cachedMediaToken = defaultApi?.getCachedMediaToken();
    if (cachedMediaToken) return tagMediaUrl(url, cachedMediaToken);
    let token: string | null = null;
    try {
      token = localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token');
    } catch {
      // Media URLs can still be used without a token on public routes.
    }
    if (defaultApi && token) {
      // Warm the dedicated media token; later renders pick it up.
      void defaultApi.warmMediaToken();
    }
    return token ? tagMediaUrl(url, token) : url;
  }
  return raw;
}

/**
 * Async variant: awaits the dedicated short-lived media token before
 * resolving. Prefer this in new code paths that already run async
 * (thumbnail galleries, preloaders); falls back to resolveMediaUrl().
 */
export async function resolveMediaUrlAsync(value: unknown, baseUrl: string = BASE_URL): Promise<string> {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw || !raw.startsWith('/uploads/') && !raw.startsWith('/output/')) {
    return resolveMediaUrl(value, baseUrl);
  }
  const url = buildApiUrl(raw, baseUrl);
  if (MEDIA_TOKEN_QUERY_PATTERN.test(url)) return url;
  const api = defaultApi;
  if (!api || !api.isAuthenticated()) return resolveMediaUrl(value, baseUrl);
  const mediaToken = await api.warmMediaToken();
  if (mediaToken) return tagMediaUrl(url, mediaToken);
  return resolveMediaUrl(value, baseUrl);
}

function normalizeMediaPayload(value: unknown): unknown {
  if (typeof value === 'string') {
    return resolveMediaUrl(value);
  }
  if (Array.isArray(value)) {
    return value.map(normalizeMediaPayload);
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, normalizeMediaPayload(item)]),
  );
}

const FRONTEND_ASSET_TYPES = new Set<AssetType>(['image', 'video', 'audio', '3d', 'document']);
const BACKEND_ASSET_TYPE_MAP: Record<string, AssetType> = {
  character: '3d',
  scene: 'image',
  reference: 'document',
  image: 'image',
  video: 'video',
  audio: 'audio',
};

function normalizeAssetType(value: unknown): AssetType {
  if (typeof value === 'string') {
    const lowered = value.toLowerCase();
    if (FRONTEND_ASSET_TYPES.has(lowered as AssetType)) return lowered as AssetType;
    if (BACKEND_ASSET_TYPE_MAP[lowered]) return BACKEND_ASSET_TYPE_MAP[lowered];
  }
  return 'image';
}

function normalizeAssetCategory(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw) return undefined;
  const lowered = raw.toLowerCase();
  const semanticCategoryMap: Record<string, string> = {
    character: 'character',
    scene: 'scene',
    prop: 'prop',
    reference: 'reference',
    人物: 'character',
    角色: 'character',
    场景: 'scene',
    道具: 'prop',
    物品: 'prop',
    参考: 'reference',
  };
  return semanticCategoryMap[lowered] || semanticCategoryMap[raw] || raw;
}

function normalizeAssetRecord<T extends Record<string, any>>(
  asset: T,
): T & { type: AssetType; category?: string } {
  const normalizedType = normalizeAssetType(asset.type);
  const normalizedCategory = normalizeAssetCategory(asset.category ?? asset.type);
  return {
    ...asset,
    type: normalizedType,
    ...(normalizedCategory ? { category: normalizedCategory } : {}),
  };
}

interface ApiResponse<T> {
  code: number;
  message: string;
  data: T | null;
  ok?: boolean;
}

export interface VoiceLibrarySample {
  id: string;
  display_name: string;
  category?: string;
  source?: string;
  source_catalog?: string;
  source_url?: string;
  provider_voice_name?: string;
  provider_voice_id?: string;
  provider_code?: string;
  language?: string;
  accent?: string;
  gender?: string;
  description?: string;
  duration_seconds?: number;
  sample_rate?: number;
  preview_url?: string;
}

function isEnvelopeResponse(value: unknown): value is ApiResponse<unknown> {
  return !!value && typeof value === 'object' && 'code' in value && 'message' in value && 'data' in value;
}

function wrapResponse<T>(value: unknown): ApiResponse<T> {
  if (isEnvelopeResponse(value)) {
    return {
      ...value,
      ok: value.code === 0,
      data: normalizeMediaPayload(value.data) as T,
    } as ApiResponse<T>;
  }
  return {
    code: 0,
    message: 'ok',
    data: normalizeMediaPayload(value) as T,
    ok: true,
  };
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json().catch(() => ({}));
  }
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function getReadableErrorMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || /<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]|<pre>\s*cannot\s+(get|post|put|delete|patch)/i.test(text)) {
    return '';
  }
  return text.slice(0, 240);
}

const AUTH_ENDPOINTS = new Set([
  `${COMIC_V2}/auth/login`,
  `${COMIC_V2}/auth/register`,
  `${COMIC_V2}/auth/refresh`,
]);

function isAuthEndpoint(path: string): boolean {
  const cleanPath = path.split('?')[0];
  return AUTH_ENDPOINTS.has(cleanPath);
}

function redirectToLogin(path = '/login'): void {
  if (typeof window === 'undefined') return;
  if (window.location.protocol === 'file:') {
    const hashPath = `#${path.startsWith('/') ? path : `/${path}`}`;
    if (window.location.hash === hashPath) return;
    window.location.hash = hashPath;
    return;
  }
  if (window.location.pathname === path) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function normalizePageItems<T>(value: unknown, itemKeys: string[] = ['items']): ApiResponse<PageData<T>> {
  if (isEnvelopeResponse(value)) {
    return value as ApiResponse<PageData<T>>;
  }

  if (value && typeof value === 'object') {
    const obj = value as Record<string, any>;
    const items = itemKeys.map((key) => obj[key]).find((v) => Array.isArray(v));
    if (Array.isArray(items)) {
      const total = typeof obj.total === 'number' ? obj.total : items.length;
      const page = typeof obj.page === 'number' ? obj.page : 1;
      const limit = typeof obj.limit === 'number' ? obj.limit : items.length || 20;
      const totalPages = typeof obj.total_pages === 'number'
        ? obj.total_pages
        : Math.max(1, Math.ceil(total / Math.max(1, limit)));
      return {
        code: 0,
        message: 'ok',
        data: {
          items: items as T[],
          total,
          page,
          limit,
          total_pages: totalPages,
        },
      };
    }
  }

  return {
    code: 0,
    message: 'ok',
    data: {
      items: [],
      total: 0,
      page: 1,
      limit: 20,
      total_pages: 0,
    } as PageData<T>,
  };
}

function normalizeProjectEntity(value: unknown): Record<string, any> | null {
  if (!value || typeof value !== 'object') return null;
  const obj = value as Record<string, any>;
  const scriptDocument = obj.scriptDocument ?? obj.script_document ?? null;
  const markdownDocuments = Array.isArray(obj.markdownDocuments)
    ? obj.markdownDocuments
    : Array.isArray(obj.markdown_documents)
      ? obj.markdown_documents
      : [];
  const markdownFiles = Array.isArray(obj.markdownFiles)
    ? obj.markdownFiles
    : Array.isArray(obj.markdown_files)
      ? obj.markdown_files
      : [];
  const novelDocument = markdownDocuments.find((item: any) => item?.kind === 'novel');
  const legacyScript = typeof obj.script === 'string'
    ? obj.script
    : obj.script
      ? JSON.stringify(obj.script)
      : '';
  const documentScript = typeof scriptDocument?.contentMarkdown === 'string'
    ? scriptDocument.contentMarkdown
    : typeof scriptDocument?.rawText === 'string'
    ? scriptDocument.rawText
    : scriptDocument?.contentJson
      ? JSON.stringify(scriptDocument.contentJson)
      : '';
  const requirementData = stringifyProjectRequirementData(obj.requirementData ?? obj.requirement_data ?? '');
  const uiState = extractProjectUiState(requirementData);
  const hasCanvasLayout = Object.prototype.hasOwnProperty.call(obj, 'canvasLayout')
    || Object.prototype.hasOwnProperty.call(obj, 'canvas_layout');
  const hasCanvasMedia = Object.prototype.hasOwnProperty.call(obj, 'canvasMedia')
    || Object.prototype.hasOwnProperty.call(obj, 'canvas_media');
  const rawCanvasLayout = Object.prototype.hasOwnProperty.call(obj, 'canvasLayout')
    ? obj.canvasLayout
    : obj.canvas_layout;
  const rawCanvasMedia = Object.prototype.hasOwnProperty.call(obj, 'canvasMedia')
    ? obj.canvasMedia
    : obj.canvas_media;
  const normalizeCanvasLayout = (input: unknown) => {
    if (input == null) return null;
    if (typeof input === 'object') return input;
    if (typeof input === 'string') {
      const raw = input.trim();
      if (!raw || raw.toLowerCase() === 'null') return null;
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch {
        return null;
      }
    }
    return null;
  };
  const normalized: Record<string, any> = {
    ...obj,
    id: obj.id ?? obj.project_id ?? obj.projectId ?? '',
    title: obj.title ?? obj.name ?? obj.idea ?? '未命名项目',
    stateVersion: Number(obj.stateVersion ?? obj.state_version ?? 1) || 1,
    status: obj.status ?? 'draft',
    updatedAt: obj.updatedAt ?? obj.updated_at ?? Date.now(),
    chapterCount: obj.chapterCount ?? obj.chapter_count ?? 0,
    novelChapterCount: obj.novelChapterCount ?? obj.novel_chapter_count ?? 0,
    shotCount: obj.shotCount ?? obj.shot_count ?? 0,
    script: documentScript || legacyScript,
    scriptDocument,
    novel: obj.novel ?? novelDocument?.contentMarkdown ?? null,
    markdownDocuments,
    markdownFiles,
    videoUrl: obj.videoUrl ?? obj.video_url ?? uiState.videoUrl ?? '',
    projectType: obj.projectType ?? obj.project_type ?? 'manju',
    requirementData,
    selectedTemplateId: obj.selectedTemplateId ?? obj.selected_template_id ?? uiState.selectedTemplateId ?? '',
    selectedTemplateName: obj.selectedTemplateName ?? obj.selected_template_name ?? uiState.selectedTemplateName ?? '',
    selectedDecisionId: obj.selectedDecisionId ?? obj.selected_decision_id ?? uiState.selectedDecisionId ?? '',
    selectedDecisionLabel: obj.selectedDecisionLabel ?? obj.selected_decision_label ?? uiState.selectedDecisionLabel ?? '',
    currentWorkflowStage: obj.currentWorkflowStage ?? obj.current_workflow_stage ?? uiState.currentWorkflowStage ?? '',
    currentWorkflowStageLabel: obj.currentWorkflowStageLabel ?? obj.current_workflow_stage_label ?? uiState.currentWorkflowStageLabel ?? '',
    selectedExportFormat: obj.selectedExportFormat ?? obj.selected_export_format ?? uiState.selectedExportFormat ?? '',
    videoConfirmed: obj.videoConfirmed ?? obj.video_confirmed ?? uiState.videoConfirmed ?? false,
    videoConfirmedAt: obj.videoConfirmedAt ?? obj.video_confirmed_at ?? uiState.videoConfirmedAt ?? 0,
    voiceoverConfirmed: obj.voiceoverConfirmed ?? obj.voiceover_confirmed ?? uiState.voiceoverConfirmed ?? false,
    voiceoverConfirmedAt: obj.voiceoverConfirmedAt ?? obj.voiceover_confirmed_at ?? uiState.voiceoverConfirmedAt ?? 0,
    galleryConfirmedShotIds: obj.galleryConfirmedShotIds ?? obj.gallery_confirmed_shot_ids ?? uiState.galleryConfirmedShotIds ?? [],
    canvasLayout: normalizeCanvasLayout(rawCanvasLayout),
    canvasMedia: Array.isArray(rawCanvasMedia) ? rawCanvasMedia : [],
  };
  // Metadata responses intentionally omit the large canvas payload. Do not
  // synthesize `canvasLayout: null`, or the store will mistake metadata for a
  // fully cached canvas and skip the dedicated `/canvas` read.
  if (!hasCanvasLayout) {
    delete normalized.canvasLayout;
  }
  if (!hasCanvasMedia) {
    delete normalized.canvasMedia;
  }
  return normalized;
}

/**
 * Response type returned by the generic admin-friendly methods
 * (get, post, patch, del, put) added below.
 */
export interface PipelineEvent {
  type: 'status' | 'error' | 'done';
  stage?: string;
  label?: string;
  status?: 'running' | 'completed' | 'failed' | 'skipped';
  content?: string;
  stages_completed?: string[];
  stages_count?: number;
}

export interface PipelineStageInfo {
  name: string;
  label: string;
}

export interface AdminResponse<T> {
  ok: boolean;
  data: T;
  code?: number;
  message?: string;
  error?: string;
}

interface PageData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

const projectUpdateQueues = new Map<string, Promise<unknown>>();

function enqueueProjectUpdate<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const previous = projectUpdateQueues.get(projectId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  projectUpdateQueues.set(projectId, next);
  return next.finally(() => {
    if (projectUpdateQueues.get(projectId) === next) {
      projectUpdateQueues.delete(projectId);
    }
  });
}

/** Single item returned by the /discover feed endpoint. */
export interface DiscoverItem {
  id: string;
  title: string;
  authorName: string;
  authorId: string;
  views: string;
  duration: string;
  cover: string;
  gradient: string;
  createdAt: string;
}

export interface GachaCard {
  id: string;
  category: string;
  categoryLabel?: string;
  name: string;
  summary: string;
  content: Record<string, string>;
  tags: string[];
  imageUrl?: string;
  favorite: boolean;
  createdAt?: string | null;
}

class ApiClient {
  private baseUrl: string;
  private token: string | null = null;
  private runtimeTokenScope: 'user' | 'admin' = 'user';
  private refreshPromise: Promise<boolean> | null = null;
  // Short-lived media token cache. Private media URLs must not carry the full
  // session JWT: they leak into server logs and referrer headers. This token
  // expires server-side after 30 minutes and grants media reads only.
  private mediaToken: string | null = null;
  private mediaTokenPromise: Promise<string | null> | null = null;
  // Canvas dirty tracking removed - canvas persistence deprecated

  // TODO(API-003): Add request concurrency control — import p-limit and wrap request() calls:
  //   const limit = pLimit(5); // max 5 concurrent requests
  //   this.request = limit(this.request.bind(this));
  // Apply to upload, canvas batch save, and other heavy endpoints.

  constructor(baseUrl: string) {
    this.baseUrl = normalizeApiBaseUrl(baseUrl);
    this.token = this._safeGetToken();
  }

  async initLocalSession(): Promise<ApiResponse<any>> {
    if (runtime.mode !== 'local') {
      return { code: 403, message: '当前不是本地运行模式', data: null };
    }
    const res = await fetch(buildApiUrl(`${COMIC_V2}/auth/local-session`, this.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const payload = await parseResponseBody(res);
    const normalized = wrapResponse<any>(payload);
    if (res.ok && normalized.data?.token) {
      this.setToken(normalized.data.token, true);
    }
    return normalized;
  }

  getWorkspaceId(): string | null {
    try {
      return localStorage.getItem('workspace_id') || sessionStorage.getItem('workspace_id');
    } catch {
      return null;
    }
  }

  setWorkspaceId(workspaceId: string | null, remember = true): void {
    if (workspaceId) {
      if (remember) {
        localStorage.setItem('workspace_id', workspaceId);
        sessionStorage.removeItem('workspace_id');
      } else {
        sessionStorage.setItem('workspace_id', workspaceId);
        localStorage.removeItem('workspace_id');
      }
    } else {
      localStorage.removeItem('workspace_id');
      sessionStorage.removeItem('workspace_id');
    }
  }

  async listWorkspaces() {
    return this.request<any[]>(`${COMIC_V2}/workspaces`);
  }

  async createWorkspace(name: string) {
    return this.request<any>(`${COMIC_V2}/workspaces`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  private _safeGetToken(): string | null {
    try {
      const currentToken = localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token');
      if (currentToken) return currentToken;
      const legacyToken = localStorage.getItem('pf_token');
      if (!legacyToken) return null;
      try {
        return JSON.parse(legacyToken) || legacyToken;
      } catch {
        return legacyToken;
      }
    } catch {
      return null;
    }
  }

  /**
   * Fetch (once, deduplicated) a short-lived media-scoped token. Returns
   * null when unavailable; callers then fall back to the session token.
   */
  async warmMediaToken(): Promise<string | null> {
    if (!this.isAuthenticated()) return null;
    if (this.mediaToken) return this.mediaToken;
    if (!this.mediaTokenPromise) {
      this.mediaTokenPromise = (async () => {
        try {
          const res = await this.request<any>(`${COMIC_V2}/auth/media-token`, {
            method: 'POST',
          });
          if (res.code === 0 && res.data?.mediaToken) {
            this.mediaToken = String(res.data.mediaToken);
            return this.mediaToken;
          }
        } catch {
          // Media rendering degrades to the legacy session-token URL.
        } finally {
          this.mediaTokenPromise = null;
        }
        return null;
      })();
    }
    return this.mediaTokenPromise;
  }

  /** Cached short-lived media token, if one has already been fetched. */
  getCachedMediaToken(): string | null {
    return this.mediaToken;
  }

  /** Drop the cached media token (logout, session rotation, 401 on media). */
  invalidateMediaToken() {
    this.mediaToken = null;
    this.mediaTokenPromise = null;
  }

  setToken(token: string | null, remember = true) {
    this.token = token;
    this.runtimeTokenScope = 'user';
    this.invalidateMediaToken();
    if (typeof window !== 'undefined') {
      (window as any).__AUTH_TOKEN__ = token;
    }
    if (token) {
      if (remember) {
        localStorage.setItem('auth_token', token);
        sessionStorage.removeItem('auth_token');
      } else {
        sessionStorage.setItem('auth_token', token);
        localStorage.removeItem('auth_token');
      }
    } else {
      if (typeof window !== 'undefined') {
        (window as any).__AUTH_TOKEN__ = null;
      }
      localStorage.removeItem('auth_token');
      sessionStorage.removeItem('auth_token');
      // Workspace scope belongs to the authenticated user. Do not carry it
      // into the next login or into the local-session bootstrap.
      this.setWorkspaceId(null);
    }
  }

  /**
   * Set the token used by the current runtime without changing the
   * end-user auth storage. The admin console shares this client instance
   * with the main app, so admin sessions must stay isolated.
   */
  setRuntimeToken(token: string | null, scope: 'user' | 'admin' = 'user') {
    this.token = token;
    this.runtimeTokenScope = scope;
    this.invalidateMediaToken();
    if (typeof window !== 'undefined') {
      (window as any).__AUTH_TOKEN__ = token;
    }
  }

  private getStoredAuthPreference(): boolean {
    return Boolean(localStorage.getItem('auth_token'));
  }

  private getRefreshTokenFromPayload(payload: any): string {
    return String(payload?.refreshToken || payload?.refresh_token || '').trim();
  }

  private storeRefreshToken(payload: any): void {
    const refreshToken = this.getRefreshTokenFromPayload(payload);
    if (refreshToken) {
      localStorage.setItem('refresh_token', refreshToken);
    }
  }

  private async refreshAccessToken(): Promise<boolean> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const isAdminSession = this.runtimeTokenScope === 'admin';
      const refreshKey = isAdminSession ? 'admin_refresh_token' : 'refresh_token';
      const refreshToken = localStorage.getItem(refreshKey);
      if (!refreshToken) {
        return false;
      }

      const refreshRes = await fetch(buildApiUrl(`${COMIC_V2}/auth/refresh`, this.baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!refreshRes.ok) {
        return false;
      }

      const data = await refreshRes.json().catch(() => ({}));
      const refreshPayload = data.data || data;
      const nextToken = refreshPayload?.token || refreshPayload?.access_token;
      const nextRefreshToken = this.getRefreshTokenFromPayload(refreshPayload);

      if (!nextToken) {
        return false;
      }

      if (isAdminSession) {
        this.setRuntimeToken(nextToken, 'admin');
        localStorage.setItem('adminToken', nextToken);
      } else {
        this.setToken(nextToken, this.getStoredAuthPreference());
      }
      if (nextRefreshToken) {
        localStorage.setItem(refreshKey, nextRefreshToken);
      }
      return true;
    })().finally(() => {
      this.refreshPromise = null;
    });

    return this.refreshPromise;
  }

  private clearAuthAndRedirect(): void {
    if (this.runtimeTokenScope === 'admin') {
      this.setRuntimeToken(null, 'admin');
      localStorage.removeItem('adminToken');
      localStorage.removeItem('adminUser');
      localStorage.removeItem('admin_refresh_token');
      redirectToLogin('/admin/login');
      return;
    }
    this.setToken(null);
    localStorage.removeItem('refresh_token');
    redirectToLogin();
  }

  private async fetchWithAuth(path: string, options: RequestInit = {}): Promise<Response> {
    const url = buildApiUrl(path, this.baseUrl);
    const requestToken = this.token;
    const buildHeaders = (): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (!(options.body instanceof FormData) && !(options.body instanceof ReadableStream)) {
        headers['Content-Type'] = 'application/json';
      }
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      const workspaceId = this.getWorkspaceId();
      if (workspaceId) headers['X-Workspace-ID'] = workspaceId;
      return headers;
    };

    let response = await fetch(url, { ...options, headers: buildHeaders() });
    if (response.status !== 401 || isAuthEndpoint(path)) return response;

    const hasRefreshToken = this.runtimeTokenScope === 'admin'
      ? Boolean(localStorage.getItem('admin_refresh_token'))
      : Boolean(localStorage.getItem('refresh_token'));
    if (!requestToken && !hasRefreshToken) {
      return response;
    }

    if (requestToken && this.token && this.token !== requestToken) {
      response = await fetch(url, { ...options, headers: buildHeaders() });
      if (response.status !== 401) return response;
    }

    if (await this.refreshAccessToken()) {
      response = await fetch(url, { ...options, headers: buildHeaders() });
      if (response.status !== 401) return response;
    }

    this.clearAuthAndRedirect();
    return response;
  }

  getToken(): string | null {
    return this.token;
  }

  isAuthenticated(): boolean {
    return !!this.token;
  }

  async request<T>(
    path: string,
    options: RequestInit = {},
    timeoutMs = API_REQUEST_TIMEOUT_MS,
  ): Promise<ApiResponse<T>> {
    const url = buildApiUrl(path, this.baseUrl);
    const headers: Record<string, string> = {};
    const requestToken = this.token;

    // Don't double-serialize the body — the request() method already handles it
    if (!(options.body instanceof FormData) && !(options.body instanceof ReadableStream)) {
      headers['Content-Type'] = 'application/json';
    }

    if (requestToken) {
      headers['Authorization'] = `Bearer ${requestToken}`;
    }
    const workspaceId = this.getWorkspaceId();
    if (workspaceId) headers['X-Workspace-ID'] = workspaceId;

    try {
      const res = await fetchWithTimeout(url, { ...options, headers }, timeoutMs);

      // Handle streaming responses (SSE) - return raw response
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream')) {
        return { code: 0, message: 'streaming', data: res as unknown as T };
      }

      // 401 intercept: auto-refresh token
      if (res.status === 401) {
        if (isAuthEndpoint(path)) {
          const json = await parseResponseBody(res);
          const errorMsg = typeof json === 'object' && json
            ? (json as Record<string, any>).message || (json as Record<string, any>).detail || ''
            : '';
          return {
            code: 401,
            message: errorMsg || '登录失败',
            data: null,
          } as any;
        }

        const hasRefreshToken = this.runtimeTokenScope === 'admin'
          ? Boolean(localStorage.getItem('admin_refresh_token'))
          : Boolean(localStorage.getItem('refresh_token'));
        if (!requestToken && !hasRefreshToken) {
          return { code: 401, message: '请先登录', data: null } as any;
        }

        if (requestToken && this.token && this.token !== requestToken) {
          headers['Authorization'] = 'Bearer ' + this.token;
          const retryRes = await fetch(url, { ...options, headers });
          if (retryRes.status !== 401) {
            const retryJson = await parseResponseBody(retryRes);
            return wrapResponse<T>(retryJson);
          }
        }

        const refreshed = await this.refreshAccessToken();
        if (refreshed) {
          // Retry original request with the shared, freshly rotated access token.
          headers['Authorization'] = 'Bearer ' + this.token;
          const retryRes = await fetch(url, { ...options, headers });
          if (retryRes.status === 401) {
            this.clearAuthAndRedirect();
            return { code: 401, message: '登录已过期，请重新登录', data: null } as any;
          }
          const retryJson = await parseResponseBody(retryRes);
          return wrapResponse<T>(retryJson);
        }

        // Refresh failed, redirect to login.
        this.clearAuthAndRedirect();
        return { code: 401, message: '登录已过期，请重新登录', data: null } as any;
      }

      const json = await parseResponseBody(res);
      if (!res.ok) {
        // Handle non-2xx responses with distinguished error messages
        const rawErrorMsg = typeof json === 'object' && json
          ? (json as Record<string, any>).message || (json as Record<string, any>).detail || ''
          : getReadableErrorMessage(json);
        const errorMsg = getReadableErrorMessage(rawErrorMsg);
        switch (res.status) {
          case 400:
            return { code: 400, message: errorMsg || '请求参数错误', data: null } as any;
          case 403:
            return { code: 403, message: errorMsg || '没有权限执行此操作', data: null } as any;
          case 404:
            return { code: 404, message: errorMsg || '请求的资源不存在', data: null } as any;
          case 409:
            return { code: 409, message: errorMsg || '资源冲突，请刷新后重试', data: null } as any;
          case 422:
            return { code: 422, message: errorMsg || '请求数据校验失败', data: null } as any;
          case 429:
            return { code: 429, message: errorMsg || '请求过于频繁，请稍后重试', data: null } as any;
          case 500:
            return { code: 500, message: errorMsg || '服务器内部错误，请稍后重试', data: null } as any;
          case 502:
          case 503:
            return { code: res.status, message: errorMsg || '服务暂时不可用，请稍后重试', data: null } as any;
          default:
            if (res.status >= 400) {
              return { code: res.status, message: errorMsg || `请求失败 (${res.status})`, data: null } as any;
          }
        }
      }
      return wrapResponse<T>(json);
    } catch (err) {
      const message = err instanceof DOMException && err.name === 'TimeoutError'
        ? '请求超时'
        : err instanceof DOMException && err.name === 'AbortError'
          ? '请求已取消'
          : err instanceof Error
            ? err.message
            : '网络错误';
      return {
        code: 3001,
        message,
        data: null,
      };
    }
  }

  // ── Auth ──
  async register(email: string, password: string, nickname?: string, code?: string) {
    const res = await this.request<{ token: string; refreshToken?: string; refresh_token?: string; user: any }>(`${COMIC_V2}/auth/register`, {
      method: 'POST',
      body: JSON.stringify({ email, password, nickname, code }),
    });
    if (res.code === 0 && res.data) {
      this.storeRefreshToken(res.data);
    }
    return res;
  }

  async login(email: string, password: string, _rememberMe = true) {
    const res = await this.request<{ token: string; refreshToken?: string; refresh_token?: string; user: any }>(`${COMIC_V2}/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.code === 0 && res.data && this.runtimeTokenScope !== 'admin') {
      this.storeRefreshToken(res.data);
    }
    return res;
  }

  async getMe() {
    return this.request<any>(`${COMIC_V2}/auth/me`);
  }

  async updateMe(data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/auth/me`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async getUsageStats() {
    return this.request<any>(`${COMIC_V2}/auth/usage`);
  }

  // ── Projects ──
  async listProjects(search?: string, page = 1, limit = 50) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search) params.set('search', search);
    const res = await this.request<any>(`${COMIC_V2}/projects?${params}`);
    if (res.code !== 0 || !res.data) return res as ApiResponse<PageData<any>>;
    if (Array.isArray(res.data.items)) return res as ApiResponse<PageData<any>>;
    const raw = res.data as Record<string, any>;
    const items = Array.isArray(raw.projects) ? raw.projects : Array.isArray(raw.items) ? raw.items : [];
    return normalizePageItems<any>({ ...raw, items }, ['items', 'projects']);
  }

  async getProject(id: string, view: 'metadata' | 'full' = 'metadata') {
    const query = view === 'metadata' ? '?view=metadata' : '';
    const res = await this.request<any>(`${COMIC_V2}/projects/${id}${query}`);
    if (res.code !== 0 || !res.data) return res;
    const normalized = normalizeProjectEntity(res.data);
    return {
      ...res,
      data: normalized,
    } as ApiResponse<any>;
  }

  async getProjectCanvas(id: string) {
    const res = await this.request<any>(`${COMIC_V2}/projects/${id}/canvas`);
    if (res.code !== 0 || !res.data) return res;
    return {
      ...res,
      data: {
        ...res.data,
        canvasLayout: normalizeMediaPayload(res.data.canvasLayout),
        canvasMedia: normalizeMediaPayload(res.data.canvasMedia),
      },
    };
  }

  async getProjectScript(id: string) {
    return this.request<any>(`${COMIC_V2}/projects/${id}/script`);
  }

  async getProjectDocuments(
    id: string,
    includeContent = false,
    options?: {
      includeNovelContent?: boolean;
      includeNovelFiles?: boolean;
    },
  ) {
    const params = new URLSearchParams();
    if (includeContent) params.set('include_content', 'true');
    if (options?.includeNovelContent === true) {
      params.set('include_novel_content', 'true');
    }
    if (options?.includeNovelFiles === true) {
      params.set('include_novel_files', 'true');
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`${COMIC_V2}/projects/${id}/documents${query}`);
  }

  async getProjectDocument(id: string, kind: 'novel' | 'script') {
    return this.request<any>(`${COMIC_V2}/projects/${id}/documents/${kind}`);
  }

  async getProjectDocumentWindow(
    id: string,
    kind: 'novel' | 'script',
    offset = 0,
    limit = 5000,
  ) {
    const query = new URLSearchParams({
      offset: String(Math.max(0, offset)),
      limit: String(Math.min(5000, Math.max(1, limit))),
    });
    return this.request<any>(
      `${COMIC_V2}/projects/${id}/documents/${kind}/window?${query.toString()}`,
    );
  }

  async updateProjectDocumentWindow(
    id: string,
    kind: 'novel' | 'script',
    payload: {
      offset: number;
      originalContent: string;
      content: string;
      expectedVersion?: number;
    },
  ) {
    return this.request<any>(`${COMIC_V2}/projects/${id}/documents/${kind}/window`, {
      method: 'PATCH',
      body: JSON.stringify({
        offset: Math.max(0, payload.offset),
        original_content: payload.originalContent,
        content: payload.content,
        ...(payload.expectedVersion === undefined
          ? {}
          : { expected_version: payload.expectedVersion }),
      }),
    });
  }

  async getProjectMarkdownFile(id: string, filePath: string) {
    const encodedPath = filePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return this.request<any>(
      `${COMIC_V2}/projects/${id}/markdown-files/${encodedPath}`,
    );
  }

  async updateProjectMarkdownFile(
    id: string,
    filePath: string,
    payload: {
      content: string;
      expectedVersion?: number;
    },
  ) {
    return this.request<any>(`${COMIC_V2}/projects/${id}/novel/detailed-outline/file`, {
      method: 'PUT',
      body: JSON.stringify({
        file_path: filePath,
        content_markdown: payload.content,
        ...(payload.expectedVersion === undefined
          ? {}
          : { expected_version: payload.expectedVersion }),
      }),
    });
  }

  async createProject(
    title: string,
    script?: string,
    selectedTemplateId?: string,
    projectType?: string,
  ) {
    const payload: Record<string, unknown> = { title };
    if (script !== undefined) {
      payload.script = script;
    }
    if (selectedTemplateId !== undefined) {
      payload.selected_template_id = selectedTemplateId;
    }
    if (projectType !== undefined) {
      payload.projectType = projectType;
    }
    const res = await this.request<any>(`${COMIC_V2}/projects`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.code !== 0 || !res.data) return res;
    const normalized = normalizeProjectEntity(res.data);
    return {
      ...res,
      data: normalized,
    } as ApiResponse<any>;
  }

  async getProjectTemplates() {
    return this.request<any>(`${COMIC_V2}/project-templates`);
  }

  async getProjectTemplate(tid: string) {
    return this.request<any>(`${COMIC_V2}/project-templates/${tid}`);
  }

  async updateProject(id: string, data: Record<string, any>) {
    return enqueueProjectUpdate(id, async () => {
      const path = `${COMIC_V2}/projects/${id}?response=summary`;
      const response = await this.request<any>(path, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      if (response.code !== 409 || !data.stateVersion) {
        return response;
      }

      // Project metadata, canvas snapshots, and async tool callbacks can race
      // on the same optimistic-lock version. Rebase once on the latest project
      // so a transient conflict does not silently discard a completed result.
      const latest = await this.getProject(id, 'metadata');
      const latestVersion = Number(
        latest.data?.stateVersion ?? latest.data?.state_version,
      );
      if (latest.code !== 0 || !Number.isFinite(latestVersion) || latestVersion < 1) {
        return response;
      }

      return this.request<any>(path, {
        method: 'PATCH',
        body: JSON.stringify({
          ...data,
          stateVersion: latestVersion,
        }),
      });
    });
  }

  async updateCanvasState(
    id: string,
    data: {
      canvasLayout: unknown;
      canvasMedia?: CanvasMediaEntry[];
      stateVersion?: number;
    },
  ) {
    return enqueueProjectUpdate(id, async () => {
      const response = await this.request<any>(
        `${COMIC_V2}/projects/${id}/canvas?response=summary`,
        {
          method: 'PUT',
          body: JSON.stringify(data),
        },
      );
      if (response.code !== 409 || !data.stateVersion) {
        return response;
      }

      const latest = await this.getProject(id, 'metadata');
      const latestVersion = Number(
        latest.data?.stateVersion ?? latest.data?.state_version,
      );
      if (latest.code !== 0 || !Number.isFinite(latestVersion) || latestVersion < 1) {
        return response;
      }
      return this.request<any>(
        `${COMIC_V2}/projects/${id}/canvas?response=summary`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...data,
            stateVersion: latestVersion,
          }),
        },
      );
    });
  }

  async updateScript(projectId: string, script: string | Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script`, {
      method: 'PUT',
      body: JSON.stringify({ script }),
    });
  }

  async importScript(projectId: string, body: {
    content: string;
    max_chapters?: number;
    title?: string;
    flow_mode?: string;
  }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script/import`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async prepareStoryboardReferences(projectId: string, body: {
    include_style?: boolean;
    force?: boolean;
  } = {}, signal?: AbortSignal) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/storyboard/references/prepare`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    });
  }

  // ── Novel endpoints ───────────────────────────────────────────────

  async getNovelFoundation(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/foundation`);
  }

  async initializeNovelFoundation(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/foundation/initialize`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async confirmNovelFoundation(projectId: string, key: string, expectedVersion?: number) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/foundation/${key}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ expected_version: expectedVersion }),
    });
  }

  async finalizeNovelFoundation(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/foundation/finalize`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async closeNovelFoundationGate(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/foundation/close-gate`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async updateNovel(
    projectId: string,
    novel: string,
    options?: { splitChapters?: boolean },
  ) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel`, {
      method: 'PUT',
      body: JSON.stringify({
        novel,
        ...(options?.splitChapters === undefined
          ? {}
          : { split_chapters: options.splitChapters }),
      }),
    });
  }

  async splitNovel(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/split`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async generateScriptFromNovel(projectId: string, novelText: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script/from-novel`, {
      method: 'POST',
      body: JSON.stringify({ novel_text: novelText }),
    });
  }

  async deleteProject(id: string) {
    return this.request<any>(`${COMIC_V2}/projects/${id}`, { method: 'DELETE' });
  }

  async getProjectStats(id: string) {
    return this.request<any>(`${COMIC_V2}/projects/${id}/stats`);
  }

  // ── Chapters ──
  async listChapters(projectId: string) {
    return this.request<any[]>(`${COMIC_V2}/projects/${projectId}/chapters`);
  }

  async getChapter(projectId: string, chapterId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters/${chapterId}`);
  }

  async createChapter(projectId: string, title: string, content?: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters`, {
      method: 'POST',
      body: JSON.stringify({ title, content }),
    });
  }

  async updateChapter(projectId: string, chapterId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters/${chapterId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteChapter(projectId: string, chapterId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters/${chapterId}`, { method: 'DELETE' });
  }

  async syncChapters(projectId: string, chapters: Array<Record<string, any>>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters/sync`, {
      method: 'PUT',
      body: JSON.stringify({ chapters }),
    });
  }

  // ── Shots ──
  async listShots(chapterId: string) {
    return this.request<any[]>(`${COMIC_V2}/chapters/${chapterId}/shots`);
  }

  async listProjectShots(projectId: string) {
    return this.request<any[]>(`${COMIC_V2}/projects/${projectId}/shots`);
  }

  async listProjectShotsPage(projectId: string, offset = 0, limit = 200) {
    const params = new URLSearchParams({
      offset: String(offset),
      limit: String(limit),
    });
    return this.request<any>(
      `${COMIC_V2}/projects/${projectId}/shots/page?${params}`,
    );
  }

  async getShot(shotId: string) {
    return this.request<any>(`${COMIC_V2}/shots/${shotId}`);
  }

  async createShot(projectId: string, chapterId: string, description?: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/chapters/${chapterId}/shots`, {
      method: 'POST',
      body: JSON.stringify({ description: description || '' }),
    });
  }

  async updateShot(shotId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/shots/${shotId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteShot(shotId: string) {
    return this.request<any>(`${COMIC_V2}/shots/${shotId}`, { method: 'DELETE' });
  }

  async reorderShots(_projectId: string, chapterId: string, shotIds: string[]) {
    return this.request<any>(`${COMIC_V2}/chapters/${chapterId}/shots/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ shotIds }),
    });
  }

  async batchCreateShots(projectId: string, chapterId: string, count: number) {
    return this.request<any[]>(`${COMIC_V2}/projects/${projectId}/chapters/${chapterId}/shots/batch`, {
      method: 'POST',
      body: JSON.stringify({ count }),
    });
  }

  async generateShot(shotId: string) {
    return this.request<any>(`${COMIC_V2}/shots/${shotId}/generate`, { method: 'POST' });
  }

  async generateShotStoryboard(
    shotId: string,
    data?: {
      prompt?: string;
      frameCount?: number | null;
      reuseReferences?: boolean;
    },
    signal?: AbortSignal,
  ) {
    return this.request<any>(`${COMIC_V2}/shots/${shotId}/storyboard/generate`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
      signal,
    });
  }

  async reorderProjectShots(projectId: string, shotIds: string[]) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/shots/reorder`, {
      method: 'PATCH',
      body: JSON.stringify({ shotIds }),
    });
  }

  // ── Assets ──
  async listAssets(params?: { projectId?: string; type?: string; search?: string; skip?: number; limit?: number }) {
    const q = new URLSearchParams();
    if (params?.projectId) q.set('project_id', params.projectId);
    if (params?.type) q.set('type', params.type);
    if (params?.search) q.set('search', params.search);
    if (params?.skip !== undefined) q.set('skip', String(params.skip));
    if (params?.limit) q.set('limit', String(params.limit));
    const res = await this.request<any[]>(`${COMIC_V2}/assets?${q}`);
    if (res.code === 0 && Array.isArray(res.data)) {
      return {
        ...res,
        data: res.data.map((asset) => normalizeAssetRecord(asset)),
      };
    }
    return res;
  }

  async uploadAsset(formData: FormData) {
    const res = await this.request<any>(`${COMIC_V2}/assets`, {
      method: 'POST',
      body: formData,
    });
    if (res.code === 0 && res.data) {
      return {
        ...res,
        data: normalizeAssetRecord(res.data),
      };
    }
    return res;
  }

  async uploadCanvasAsset(file: File) {
    const formData = new FormData();
    formData.append('image', file);
    const response = await this.fetchWithAuth('/api/upload', {
      method: 'POST',
      body: formData,
    });
    const payload = await parseResponseBody(response);
    const payloadRecord = payload && typeof payload === 'object'
      ? payload as Record<string, unknown>
      : null;
    if (!response.ok || !payloadRecord?.url) {
      const message = payloadRecord
        ? String(
          payloadRecord.error
            || payloadRecord.message
            || `HTTP ${response.status}`,
        )
        : `HTTP ${response.status}`;
      const error = new Error(message);
      Object.assign(error, { status: response.status, details: payload });
      throw error;
    }
    return { url: String(payloadRecord.url) };
  }

  async refinePrompt(data: { prompt: string; mode?: string }) {
    const res = await this.request<any>('/api/prompt/refine', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res.code !== 0 || !res.data) {
      throw new Error(res.message || '提示词增强失败');
    }
    return res.data;
  }

  async createAsset(data: {
    projectId?: string;
    type: AssetType;
    name: string;
    description?: string;
    tags?: string[];
  }) {
    const formData = new FormData();
    formData.append('type', data.type);
    formData.append('name', data.name);
    if (data.projectId) formData.append('project_id', data.projectId);
    if (data.description) formData.append('description', data.description);
    if (data.tags?.length) formData.append('tags', JSON.stringify(data.tags));
    return this.uploadAsset(formData);
  }

  async deleteAsset(id: string) {
    return this.request<any>(`${COMIC_V2}/assets/${id}`, { method: 'DELETE' });
  }

  async updateAsset(id: string, updates: { name?: string; category?: string; description?: string }) {
    const res = await this.request<any>(`${COMIC_V2}/assets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (res.code === 0 && res.data) {
      return {
        ...res,
        data: normalizeAssetRecord(res.data),
      };
    }
    return res;
  }

  // ── Chat ──
  async getChatMessages(projectId: string, sessionId?: string) {
    const q = new URLSearchParams();
    if (sessionId) q.set('session_id', sessionId);
    const suffix = q.toString() ? `?${q.toString()}` : '';
    return this.request<any[]>(`${COMIC_V2}/chat/${projectId}${suffix}`);
  }

  async getAgentRuntimeEvents(
    projectId: string,
    sessionId: string,
    compact = false,
    options?: {
      limit?: number;
      before?: number | null;
      surface?: 'all' | 'visible';
    },
  ) {
    const params = new URLSearchParams();
    if (compact) params.set('compact', '1');
    if (options?.surface) params.set('surface', options.surface);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.before !== undefined && options.before !== null) {
      params.set('before', String(options.before));
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(
      `${COMIC_V2}/chat/${projectId}/sessions/${encodeURIComponent(sessionId)}/runtime-events${query}`,
    );
  }

  async getUserSessionHistory(sessionId: string, limit = 100) {
    const query = new URLSearchParams({ limit: String(limit) });
    return this.request<any[]>(
      `${COMIC_V2}/chat/sessions/${encodeURIComponent(sessionId)}/history?${query}`,
    );
  }

  async getUserSessionRuntimeEvents(
    sessionId: string,
    compact = false,
    options?: {
      limit?: number;
      before?: number | null;
      surface?: 'all' | 'visible';
    },
  ) {
    const params = new URLSearchParams();
    if (compact) params.set('compact', '1');
    if (options?.surface) params.set('surface', options.surface);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.before !== undefined && options.before !== null) {
      params.set('before', String(options.before));
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(
      `${COMIC_V2}/chat/sessions/${encodeURIComponent(sessionId)}/runtime-events${query}`,
    );
  }

  async compactAgentSession(sessionId: string, projectId?: string) {
    return this.request<{
      compacted: boolean;
      before_count: number;
      after_count: number;
      saved_count: number;
      message: string;
    }>(
      `${COMIC_V2}/chat/sessions/${encodeURIComponent(sessionId)}/compact`,
      {
        method: 'POST',
        body: JSON.stringify(projectId ? { project_id: projectId } : {}),
      },
    );
  }

  async listAgentSessions(projectId: string, page = 1, limit = 100) {
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return this.request<any>(
      `${COMIC_V2}/chat/${encodeURIComponent(projectId)}/sessions?${q}`,
    );
  }

  async listAllAgentSessions(page = 1, limit = 100) {
    const q = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return this.request<any>(`${COMIC_V2}/chat/sessions?${q}`);
  }

  async createAgentSession(body: {
    title?: string;
    agent_type?: 'comic' | 'novel';
    project_id?: string;
  }) {
    const projectId = String(body.project_id || '').trim();
    const endpoint = projectId
      ? `${COMIC_V2}/chat/${encodeURIComponent(projectId)}/sessions`
      : `${COMIC_V2}/chat/sessions`;
    return this.request<any>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async deleteAgentSession(sessionId: string) {
    return this.request<any>(`${COMIC_V2}/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  }

  async renameAgentSession(sessionId: string, title: string) {
    return this.request<any>(`${COMIC_V2}/chat/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  }

  getChatStream(projectId: string, message: string): EventSource {
    void projectId;
    void message;
    // Uses native fetch for SSE since EventSource doesn't support POST
    // Returns the response reader - caller handles streaming
    throw new Error('Use sendChatMessageStream instead');
  }

  async sendChatMessage(
    projectId: string,
    message: string,
    signal?: AbortSignal,
    sessionId?: string,
    agentType?: 'comic' | 'novel',
  ) {
    const payload: Record<string, unknown> = {
      project_id: projectId,
      message,
    };
    if (sessionId) {
      payload.session_id = sessionId;
    }
    if (agentType) {
      payload.agent_type = agentType;
    }
      const res = await fetch(buildApiUrl(`${COMIC_V2}/chat/${projectId}`, this.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(payload),
      signal,
    });
    return res;
  }

  async stopAgentRun(projectId: string, runId: string) {
    return this.request<any>(`${COMIC_V2}/chat/${projectId}/runs/${runId}`, {
      method: 'DELETE',
    });
  }

  async clearChat(projectId: string) {
    return this.request<any>(`${COMIC_V2}/chat/${projectId}`, { method: 'DELETE' });
  }

  // ── Groups ──
  async listGroups(projectId: string) {
    return this.request<any[]>(`${COMIC_V2}/projects/${projectId}/groups`);
  }

  async createGroup(projectId: string, name: string, nodeIds?: string[]) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/groups`, {
      method: 'POST',
      body: JSON.stringify({ name, nodeIds }),
    });
  }

  async deleteGroup(projectId: string, groupId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/groups/${groupId}`, { method: 'DELETE' });
  }

  async addNodesToGroup(projectId: string, groupId: string, nodeIds: string[]) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/groups/${groupId}/nodes`, {
      method: 'POST',
      body: JSON.stringify({ nodeIds }),
    });
  }

  async removeNodesFromGroup(projectId: string, groupId: string, nodeIds: string[]) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/groups/${groupId}/nodes`, {
      method: 'DELETE',
      body: JSON.stringify({ nodeIds }),
    });
  }

  // ── Requirement Chat ──
  async discover() {
    return this.request<{ items: DiscoverItem[]; total: number }>(`${COMIC_V2}/discover`);
  }

  async streamRequirementChat(projectId: string, message: string): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return fetch(buildApiUrl(`${COMIC_V2}/requirements/${projectId}/chat`, this.baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify({ message }),
    });
  }

  async submitRequirementChoice(projectId: string, field: string, value: string) {
    return this.request<any>(`${COMIC_V2}/requirements/${projectId}/choice`, {
      method: 'POST',
      body: JSON.stringify({ field, value }),
    });
  }

  // ── Social (Favorites, Activity, Feed) ──

  async addFavorite(projectId: string) {
    return this.request<any>(`${COMIC_V2}/social/favorites/${projectId}`, { method: 'POST' });
  }

  async removeFavorite(projectId: string) {
    return this.request<any>(`${COMIC_V2}/social/favorites/${projectId}`, { method: 'DELETE' });
  }

  async listFavorites(page = 1, limit = 20) {
    const q = new URLSearchParams({ page: String(page), limit: String(limit) });
    return this.request<PageData<any>>(`${COMIC_V2}/social/favorites?${q}`);
  }

  async getActivityFeed(limit = 20) {
    const q = new URLSearchParams({ limit: String(limit) });
    return this.request<{ items: any[]; total: number }>(`${COMIC_V2}/social/activity?${q}`);
  }

  async getFeed(params?: { page?: number; pageSize?: number; category?: string }) {
    const q = new URLSearchParams();
    if (params?.page !== undefined) q.set('page', String(params.page));
    if (params?.pageSize !== undefined) q.set('limit', String(params.pageSize));
    if (params?.category) q.set('category', params.category);
    return this.request<PageData<any>>(`${COMIC_V2}/social/feed?${q}`);
  }

  // ── Actions ──
  async listActions() {
    return this.request<any[]>(`${COMIC_V2}/actions/list`);
  }

  async getActionJob(jobId: string) {
    return this.request<{
      jobId: string;
      projectId?: string;
      actionId: string;
      nodeIds: string[];
      status: 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';
      message: string;
      result: Record<string, unknown>;
      error?: string | null;
    }>(`${COMIC_V2}/actions/jobs/${encodeURIComponent(jobId)}`);
  }

  async cancelActionJob(jobId: string) {
    return this.request<{ ok: boolean; status?: string; jobId?: string }>(
      `${COMIC_V2}/actions/jobs/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST' },
    );
  }

  async getCanvasGenerationJob(jobId: string) {
    const response = await this.request<any>(
      `/api/gen/jobs/${encodeURIComponent(jobId)}`,
    );
    const job = response.data;
    if (!job) return response;

    const status = job.status === 'succeeded'
      ? 'completed'
      : job.status === 'running' || job.status === 'fast_running'
        ? 'processing'
        : job.status;
    return {
      ...response,
      data: {
        jobId: job.id,
        status,
        message: status === 'failed' ? job.lastError || '生成失败' : '生成中...',
        error: job.lastError || null,
        result: job.resultImageUrl
          ? { imageUrl: job.resultImageUrl }
          : {},
      },
    };
  }

  async cancelCanvasGenerationJob(jobId: string) {
    return this.request<any>(
      `/api/gen/jobs/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST' },
    );
  }

  async getCanvasVideoTask(jobId: string) {
    const response = await this.request<any>(
      `/api/agent/video-tasks/${encodeURIComponent(jobId)}`,
    );
    const task = response.data;
    if (!task) return response;
    return {
      ...response,
      data: {
        jobId,
        status: task.status,
        message: task.status === 'failed' ? task.error || '视频生成失败' : '视频生成中...',
        error: task.error || null,
        result: task.video?.url ? { videoUrl: task.video.url } : {},
      },
    };
  }

  async createAgentVideo(data: {
    prompt: string;
    model?: string;
    aspectRatio?: string;
    duration?: number;
    resolution?: string;
    referenceImageUrls?: string[];
    referenceImageBindings?: Array<{
      id?: string;
      mention: string;
      role?: string;
      mode?: 'strict_first_frame' | 'first_reference';
      sourceShotId?: string;
      sourceShotScene?: string;
      sourceVideoId?: string;
      sourceVideoUrl?: string;
      url: string;
    }>;
    referenceVideoUrls?: string[];
    referenceAudioUrl?: string;
  }) {
    return this.request<any>('/api/agent/video', {
      method: 'POST',
      body: JSON.stringify(data),
    }, 600_000);
  }

  async executeAction(actionId: string, nodeData?: Record<string, any>[], projectId?: string, signal?: AbortSignal, options?: { model?: string; resolution?: string }) {
    const body: Record<string, unknown> = { actionId, nodeData, projectId };
    if (options?.model) {
      body.model = options.model;
    }
    if (options?.resolution) {
      body.resolution = options.resolution;
    }
    const res = await fetch(buildApiUrl(`${COMIC_V2}/actions/generate`, this.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    return res;
  }

  async runAgentStream(
    data: unknown,
    handlers: {
      onRunId?: (runId: string) => void;
      onText?: (event: Record<string, unknown>) => void;
      onStep?: (event: Record<string, unknown>) => void;
    } = {},
    options: {
      endpoint?: string;
      runId?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const endpoint = options.endpoint || '/api/agent/run';
    const response = await this.fetchWithAuth(endpoint, {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
      signal: options.signal,
    });

    if (!response.ok || !response.body) {
      const payload = await parseResponseBody(response);
      const errorMessage = payload && typeof payload === 'object'
        ? String(
          (payload as Record<string, unknown>).error
            || (payload as Record<string, unknown>).message
            || `HTTP ${response.status}`,
        )
        : `HTTP ${response.status}`;
      const error = new Error(errorMessage);
      Object.assign(error, { status: response.status, details: payload });
      throw error;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: unknown = null;
    let receivedDone = false;
    let streamError: Error | null = null;
    let currentRunId = String(options.runId || '').trim();

    const recoverCompletedRun = async (): Promise<unknown | null> => {
      if (!currentRunId) return null;
      const stateResponse = await this.request<any>(
        `/api/agent/runs/${encodeURIComponent(currentRunId)}`,
      );
      const payload = stateResponse.data;
      if (payload?.run?.status !== 'completed') return null;
      if (!payload.result) {
        throw new Error('Agent run completed without a saved result');
      }
      return payload.result;
    };

    const consumeEvent = (rawEvent: string) => {
      const dataLines = rawEvent
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim());
      if (dataLines.length === 0) return;

      const payload = dataLines.join('\n');
      if (!payload || payload === '[DONE]') return;

      let event: Record<string, any>;
      try {
        event = JSON.parse(payload);
      } catch (cause) {
        const error = new Error('Agent stream returned invalid event data');
        Object.assign(error, { status: 502, cause });
        streamError ||= error;
        return;
      }

      if (event.type === 'done') {
        finalResult = event.result || null;
        receivedDone = true;
        return;
      }
      if (event.type === 'error') {
        const error = new Error(String(event.error || 'Agent run failed'));
        Object.assign(error, { status: event.status });
        streamError = error;
        return;
      }
      if (event.type === 'run') {
        currentRunId = String(event.runId || '').trim() || currentRunId;
        if (event.runId) handlers.onRunId?.(String(event.runId));
        return;
      }
      if (event.visibility !== 'user' || event.visible === false) return;
      if (event.type === 'text') {
        handlers.onText?.(event);
      } else if (event.type === 'step') {
        handlers.onStep?.(event);
      }
    };

    const consumeChunk = (chunk: string, flush = false) => {
      buffer += chunk;
      let separatorIndex = buffer.indexOf('\n\n');
      while (separatorIndex >= 0) {
        consumeEvent(buffer.slice(0, separatorIndex));
        buffer = buffer.slice(separatorIndex + 2);
        separatorIndex = buffer.indexOf('\n\n');
      }
      if (flush && buffer.trim()) {
        consumeEvent(buffer);
        buffer = '';
      }
    };

    try {
      while (true) {
        if (options.signal?.aborted) {
          await reader.cancel();
          throw options.signal.reason || new DOMException('请求已取消', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        consumeChunk(decoder.decode(value, { stream: true }));
      }
      consumeChunk(decoder.decode(), true);

      if (streamError) {
        const recovered = await recoverCompletedRun().catch(() => null);
        if (recovered) return recovered;
        throw streamError;
      }
      if (!receivedDone) {
        const recovered = await recoverCompletedRun().catch(() => null);
        if (recovered) return recovered;
        throw new Error('Agent 流式响应中断，请重试');
      }
      return finalResult;
    } finally {
      try {
        await reader.cancel();
      } catch {
        // The reader may already be closed after a normal stream completion.
      }
    }
  }

  async sse<T>(
    path: string,
    body: unknown,
    onChunk: (chunk: T) => void,
    signal?: AbortSignal,
    _onReconnecting?: (attempt: number, maxAttempts: number | null) => void,
  ): Promise<void> {
    const res = await fetch(buildApiUrl(path, this.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('No response body');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    const dispatchFrame = (frame: string) => {
      for (const line of frame.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trimStart();
        if (!payload) continue;
        try {
          onChunk(JSON.parse(payload) as T);
        } catch {
          // Skip malformed chunks.
        }
      }
    };

    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel();
          return;
        }

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? '';

        for (const part of parts) {
          dispatchFrame(part);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        dispatchFrame(buffer);
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
    }
  }

  // ── Pipeline ──
  /**
   * Run the full AI creation pipeline for a project, returning an SSE stream.
   *
   * POST /comic/v2/pipeline/run/{project_id}
   * Yields PipelineEvent objects via onEvent callback.
   */
  async runPipeline(
    projectId: string,
    body: { idea: string; tone?: string; stages?: string[] },
    onEvent: (event: PipelineEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.sse<PipelineEvent>(
      `${COMIC_V2}/pipeline/run/${projectId}`,
      body,
      onEvent,
      signal,
    );
  }

  /**
   * List available pipeline stages.
   * GET /comic/v2/pipeline/list-stages
   */
  async listPipelineStages() {
    return this.request<PipelineStageInfo[]>(`${COMIC_V2}/pipeline/list-stages`);
  }
  async adminListUsers(search?: string, page = 1, limit = 20) {
    const q = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search) q.set('search', search);
    return this.request<PageData<any>>(`${COMIC_V2}/admin/users?${q}`);
  }

  async adminUpdateUser(uid: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/admin/users/${uid}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async adminStats() {
    return this.request<any>(`${COMIC_V2}/admin/stats`);
  }

  // ── Generic HTTP verbs (admin-friendly {ok, data, error} format) ── //

  private async _adminRequest<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<AdminResponse<T>> {
    const res = await this.request<T>(path, {
      method,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: {},
    });
    if (res.code === 0) {
      return { ok: true, data: res.data as T, error: undefined };
    }
    return { ok: false, data: null as T, error: res.message || '请求失败' };
  }

  async get<T>(path: string): Promise<AdminResponse<T>> {
    return this._adminRequest<T>('GET', path);
  }

  async post<T>(path: string, body?: unknown): Promise<AdminResponse<T>> {
    return this._adminRequest<T>('POST', path, body);
  }

  async patch<T>(path: string, body?: unknown): Promise<AdminResponse<T>> {
    return this._adminRequest<T>('PATCH', path, body);
  }

  async put<T>(path: string, body?: unknown): Promise<AdminResponse<T>> {
    return this._adminRequest<T>('PUT', path, body);
  }

  async del<T>(path: string): Promise<AdminResponse<T>> {
    return this._adminRequest<T>('DELETE', path);
  }

  // ── Provider Config ──
  async getProviderConfig(projectId: string, agentType: 'comic' | 'novel' = 'comic') {
    return this.get(
      `${COMIC_V2}/projects/${projectId}/provider-config?agent_type=${encodeURIComponent(agentType)}`,
    );
  }

  async updateProviderConfig(
    projectId: string,
    data: any,
    agentType: 'comic' | 'novel' = 'comic',
  ) {
    return this.put(
      `${COMIC_V2}/projects/${projectId}/provider-config?agent_type=${encodeURIComponent(agentType)}`,
      data,
    );
  }

  async getGlobalProviderConfig(agentType: 'comic' | 'novel' = 'comic') {
    return this.request<any>(
      `${COMIC_V2}/provider-config/global?agent_type=${encodeURIComponent(agentType)}`,
    );
  }

  async updateGlobalProviderConfig(data: any, agentType: 'comic' | 'novel' = 'comic') {
    return this.request<any>(
      `${COMIC_V2}/provider-config/global?agent_type=${encodeURIComponent(agentType)}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
    );
  }

  async resetGlobalProviderConfig(agentType: 'comic' | 'novel' = 'comic') {
    return this.request<any>(
      `${COMIC_V2}/provider-config/global?agent_type=${encodeURIComponent(agentType)}`,
      { method: 'DELETE' },
    );
  }

  async listProviderPresets() {
    return this.request<any[]>(`${COMIC_V2}/provider-config/presets`);
  }

  async discoverProviderModels(projectId: string, data: {
    base_url: string;
    api_key?: string | null;
    provider_id?: string | null;
    source_id?: string | null;
    api_path?: string | null;
    request_type?: string | null;
    reply_type?: string | null;
    capability?: string;
    protocol?: string;
    workflow_json?: Record<string, unknown> | null;
    local_mode?: boolean;
    manual_model?: boolean;
    response_format?: string | null;
    reference_image_field?: string | null;
    supports_n?: boolean | null;
  }, agentType: 'comic' | 'novel' = 'comic') {
    return this.request<{
      models: string[];
      provider_id?: string | null;
      source_id?: string | null;
      base_url: string;
      catalog_fingerprint?: string;
    }>(
      `${COMIC_V2}/projects/${projectId}/provider-config/discover-models?agent_type=${encodeURIComponent(agentType)}`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async discoverGlobalProviderModels(data: {
    base_url: string;
    api_key?: string | null;
    provider_id?: string | null;
    source_id?: string | null;
    api_path?: string | null;
    request_type?: string | null;
    reply_type?: string | null;
    capability?: string;
    protocol?: string;
    workflow_json?: Record<string, unknown> | null;
    local_mode?: boolean;
    manual_model?: boolean;
    response_format?: string | null;
    reference_image_field?: string | null;
    supports_n?: boolean | null;
  }, agentType: 'comic' | 'novel' = 'comic') {
    return this.request<{
      models: string[];
      provider_id?: string | null;
      source_id?: string | null;
      base_url: string;
      catalog_fingerprint?: string;
    }>(
      `${COMIC_V2}/provider-config/global/discover-models?agent_type=${encodeURIComponent(agentType)}`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async testProviderModel(projectId: string, data: {
    base_url: string;
    model_name: string;
    api_key?: string | null;
    provider_id?: string | null;
    source_id?: string | null;
    api_path?: string | null;
    request_type?: string | null;
    reply_type?: string | null;
    capability?: string;
    protocol?: string;
    workflow_json?: Record<string, unknown> | null;
    local_mode?: boolean;
    manual_model?: boolean;
    response_format?: string | null;
    reference_image_field?: string | null;
    supports_n?: boolean | null;
  }, agentType: 'comic' | 'novel' = 'comic') {
    return this.request<{ valid: boolean; model_name: string; message: string }>(
      `${COMIC_V2}/projects/${projectId}/provider-config/test-model?agent_type=${encodeURIComponent(agentType)}`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async testGlobalProviderModel(data: {
    base_url: string;
    model_name: string;
    api_key?: string | null;
    provider_id?: string | null;
    source_id?: string | null;
    api_path?: string | null;
    request_type?: string | null;
    reply_type?: string | null;
    capability?: string;
    protocol?: string;
    workflow_json?: Record<string, unknown> | null;
    local_mode?: boolean;
    manual_model?: boolean;
    response_format?: string | null;
    reference_image_field?: string | null;
    supports_n?: boolean | null;
  }, agentType: 'comic' | 'novel' = 'comic') {
    return this.request<{ valid: boolean; model_name: string; message: string }>(
      `${COMIC_V2}/provider-config/global/test-model?agent_type=${encodeURIComponent(agentType)}`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async exportProject(projectId: string, format: string, options?: { chapterIds?: string[]; resolution?: string }) {
    const body: Record<string, unknown> = { format };
    if (options && options.chapterIds) body.chapter_ids = options.chapterIds;
    if (options && options.resolution) body.resolution = options.resolution;

    // Export returns binary (StreamingResponse), so use fetch directly
    const res = await this.fetchWithAuth(`${COMIC_V2}/projects/${projectId}/export`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errorJson = await res.json().catch(() => ({}));
      return { code: res.status, message: errorJson?.message || errorJson?.detail || '导出失败', data: null };
    }
    const blob = await readExportBlob(res, format);
    const contentDisposition = res.headers.get('content-disposition') || '';
    const filenameMatch = contentDisposition.match(/filename="?([^"]+)"?/i);
    const normalizedFormat = format.toLowerCase();
    const ext = normalizedFormat === 'csv' || normalizedFormat === 'json' ? normalizedFormat : 'pdf';
    const filename = filenameMatch?.[1] || `storyboard_${projectId.slice(0, 8)}.${ext}`;
    const downloadUrl = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
    return { code: 0, message: 'ok', data: { downloadUrl, filename, fileSize: blob.size } };
  }

  async downloadExportProject(projectId: string, format: string, options?: { chapterIds?: string[]; resolution?: string }) {
    const body: Record<string, unknown> = { format };
    if (options && options.chapterIds) body.chapter_ids = options.chapterIds;
    if (options && options.resolution) body.resolution = options.resolution;

    const res = await this.fetchWithAuth(`${COMIC_V2}/projects/${projectId}/export`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errorJson = await res.json().catch(() => ({}));
      const message = errorJson?.message || errorJson?.detail || `导出失败 (${res.status})`;
      return {
        code: res.status,
        message,
        data: null,
      } as ApiResponse<{ downloadUrl: string; filename: string }>;
    }

    const blob = await readExportBlob(res, format);
    const contentDisposition = res.headers.get('content-disposition') || '';
    const filenameMatch = contentDisposition.match(/filename="?([^"]+)"?/i);
    const normalizedFormat = format.toLowerCase();
    const ext = normalizedFormat === 'csv' || normalizedFormat === 'json' ? normalizedFormat : 'pdf';
    const filename = filenameMatch?.[1] || `storyboard_${projectId.slice(0, 8)}.${ext}`;
    const downloadUrl = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
    return {
      code: 0,
      message: 'ok',
      data: { downloadUrl, filename },
    } as ApiResponse<{ downloadUrl: string; filename: string }>;
  }

  // ── Characters & Scenes ──
  async listCharacters(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library`);
  }

  async createCharacter(projectId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateCharacter(projectId: string, characterId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library/${characterId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteCharacter(projectId: string, characterId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library/${characterId}`, {
      method: 'DELETE',
    });
  }

  async uploadCharacterReference(projectId: string, characterId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library/${characterId}/upload-reference`, {
      method: 'POST',
      body: formData,
    });
  }

  async removeCharacterReference(projectId: string, characterId: string, assetId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/character-library/${characterId}/reference/${assetId}`, {
      method: 'DELETE',
    });
  }

  async listCharacterStages(projectId: string, characterId: string) {
    return this.request<any>(
      `${COMIC_V2}/projects/${projectId}/character-library/${characterId}/stages`,
    );
  }

  async createCharacterStage(projectId: string, characterId: string, data: Record<string, any>) {
    return this.request<any>(
      `${COMIC_V2}/projects/${projectId}/character-library/${characterId}/stages`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  }

  async updateCharacterStage(
    projectId: string,
    characterId: string,
    stageId: string,
    data: Record<string, any>,
  ) {
    return this.request<any>(
      `${COMIC_V2}/projects/${projectId}/character-library/${characterId}/stages/${stageId}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
    );
  }

  async deleteCharacterStage(projectId: string, characterId: string, stageId: string) {
    return this.request<any>(
      `${COMIC_V2}/projects/${projectId}/character-library/${characterId}/stages/${stageId}`,
      {
        method: 'DELETE',
      },
    );
  }

  async listScenes(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/scenes`);
  }

  async createScene(projectId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/scenes`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateScene(projectId: string, sceneId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/scenes/${sceneId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteScene(projectId: string, sceneId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/scenes/${sceneId}`, {
      method: 'DELETE',
    });
  }

  // ── TTS (Text-to-Speech) ──
  /**
   * Synthesize text to speech.
   * POST ${COMIC_V2}/tts
   * Body: { text, voice_type?, emotion?, character?, project_id }
   * Returns: { code: 0, data: { audio_url, duration } }
   */
  async synthesizeTTS(
    projectId: string,
    text: string,
    options?: {
      voiceType?: string;
      voiceSampleId?: string;
      emotion?: string;
      character?: string;
      shotId?: string;
      rate?: string;
      volume?: string;
      pitch?: string;
    },
  ) {
    const body: Record<string, unknown> = {
      text,
      project_id: projectId,
    };
    if (options?.voiceType) body.voice_type = options.voiceType;
    if (options?.voiceSampleId) body.voice_sample_id = options.voiceSampleId;
    if (options?.emotion) body.emotion = options.emotion;
    if (options?.character) body.character = options.character;
    if (options?.shotId) body.shot_id = options.shotId;
    if (options?.rate) body.rate = options.rate;
    if (options?.volume) body.volume = options.volume;
    if (options?.pitch) body.pitch = options.pitch;
    return this.request<{ audio_url: string; duration: number }>(`${COMIC_V2}/tts`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async listVoiceLibrary() {
    return this.request<VoiceLibrarySample[]>(`${COMIC_V2}/tts/voice-library`);
  }

  async synthesizeStandaloneTTS(
    text: string,
    options?: {
      voice?: string;
      voiceSampleId?: string;
      rate?: string;
      volume?: string;
      pitch?: string;
    },
  ) {
    return this.request<{
      audio_url: string;
      file_size: number;
      format: string;
      voice_sample_id?: string | null;
      charged_credits?: number;
    }>(
      `${COMIC_V2}/tts/synthesize`,
      {
        method: 'POST',
        body: JSON.stringify({
          text,
          voice: options?.voice || 'zh-CN-YunxiNeural',
          voice_sample_id: options?.voiceSampleId,
          rate: options?.rate || '+0%',
          volume: options?.volume || '+0%',
          pitch: options?.pitch || '+0Hz',
        }),
      },
      300_000,
    );
  }

  async getVoiceSampleBlob(sampleId: string, format: 'wav' | 'mp3' = 'wav') {
    const query = new URLSearchParams({ format });
    const response = await this.fetchWithAuth(
      `${COMIC_V2}/tts/voice-library/${encodeURIComponent(sampleId)}/sample?${query.toString()}`,
    );
    if (!response.ok) {
      const payload = await parseResponseBody(response);
      const message = typeof payload === 'object' && payload
        ? (payload as Record<string, any>).message || (payload as Record<string, any>).detail
        : typeof payload === 'string' ? payload : '';
      throw new Error(message || `样音加载失败 (${response.status})`);
    }
    const blob = await response.blob();
    if (!blob.size) {
      throw new Error('样音文件为空');
    }
    return blob;
  }

  /**
   * List available TTS voices.
   * GET ${COMIC_V2}/tts/voices
   */
  async listVoices(locale?: string) {
    const params = locale ? `?locale=${locale}` : '';
    return this.request<Array<{
      shortName: string;
      locale: string;
      gender?: string;
      friendlyName?: string;
    }>>(`${COMIC_V2}/tts/voices${params}`);
  }

  // ── Script Versions ──
  async listScriptVersions(projectId: string, limit = 50, offset = 0) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return this.request<PageData<any>>(`${COMIC_V2}/projects/${projectId}/script-versions?${params}`);
  }

  async getScriptVersion(projectId: string, versionId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script-versions/${versionId}`);
  }

  async saveScriptVersion(projectId: string, data: { content: string; note?: string; diffSummary?: string }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script-versions`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async restoreScriptVersion(projectId: string, versionId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/script-versions/${versionId}/restore`, {
      method: 'POST',
    });
  }

  // ── Canvas State (DEPRECATED - canvas is now derived from chapters + shots) ──
  // getCanvasState removed - canvas persistence API deleted
  // saveCanvasState removed - canvas persistence API deleted

  // ── Prompt Templates ──
  async listPromptTemplates(category?: string) {
    const params = category ? `?category=${category}` : '';
    return this.request<any>(`${COMIC_V2}/prompt-templates${params}`);
  }

  async getPromptTemplate(templateId: string) {
    return this.request<any>(`${COMIC_V2}/prompt-templates/${templateId}`);
  }

  async createPromptTemplate(data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/prompt-templates`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePromptTemplate(templateId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/prompt-templates/${templateId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deletePromptTemplate(templateId: string) {
    return this.request<any>(`${COMIC_V2}/prompt-templates/${templateId}`, {
      method: 'DELETE',
    });
  }

  async applyPromptTemplate(templateId: string, variables: Record<string, string>) {
    return this.request<any>(`${COMIC_V2}/prompt-templates/${templateId}/apply`, {
      method: 'POST',
      body: JSON.stringify({ variables }),
    });
  }

  // ── Structured Style Knowledge ──
  // 生产画风库为 manual（人工手写）。legacy/generated 已下线，仅保留类型
  // 联集以兼容历史调用，不应再作为默认使用。
  async listStyleKnowledge(options?: {
    category?: string;
    status?: string;
    businessType?: string;
    tag?: string;
    query?: string;
    libraryNamespace?: 'manual' | 'legacy' | 'distilled' | 'generated';
    limit?: number;
  }) {
    const params = new URLSearchParams();
    if (options?.category) params.set('category', options.category);
    if (options?.status) params.set('status', options.status);
    if (options?.businessType) params.set('business_type', options.businessType);
    if (options?.tag) params.set('tag', options.tag);
    if (options?.query) params.set('q', options.query);
    if (options?.libraryNamespace) {
      params.set('library_namespace', options.libraryNamespace);
    }
    if (options?.limit) params.set('limit', String(options.limit));
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return this.request<StyleKnowledge[]>(`${COMIC_V2}/style-knowledge/${suffix}`);
  }

  async generateStyleBatch(options: {
    brief: string;
    count?: number;
    category?: string;
    businessType?: string;
    projectId?: string;
    isPublic?: boolean;
    subject?: string;
    aspectRatio?: string;
    modelName?: string;
    quality?: string;
    size?: string;
    referenceImages?: string[];
    outputNamespace?: string;
    countPerStyle?: number;
  }) {
    return this.request<GeneratedStyleBatch>(
      `${COMIC_V2}/style-knowledge/generate-batch`,
      {
        method: 'POST',
        body: JSON.stringify({
          brief: options.brief,
          count: options.count,
          category: options.category,
          business_type: options.businessType,
          project_id: options.projectId,
          is_public: options.isPublic,
          subject: options.subject,
          aspect_ratio: options.aspectRatio,
          model_name: options.modelName,
          quality: options.quality,
          size: options.size,
          reference_images: options.referenceImages,
          output_namespace: options.outputNamespace,
          count_per_style: options.countPerStyle,
        }),
      },
      30 * 60 * 1000,
    );
  }

  async compileStyleKnowledge(styleId: string, options?: {
    stage?: string;
    modelName?: string;
  }) {
    const body: Record<string, string> = { style_id: styleId };
    if (options?.stage) body.stage = options.stage;
    if (options?.modelName) body.model_name = options.modelName;
    return this.request<CompiledStyleKnowledge>(`${COMIC_V2}/style-knowledge/compile`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  // ── Skills ──
  async listSkills(category?: string) {
    const params = category ? `?category=${category}` : '';
    return this.request<any>(`${COMIC_V2}/skills/${params}`);
  }

  async getSkill(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}`);
  }

  async getSkillPreview(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/preview`);
  }

  async createSkill(data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/skills/`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSkill(skillId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteSkill(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}`, {
      method: 'DELETE',
    });
  }

  // 项目-技能关联
  async getProjectSkill(projectId: string) {
    return this.request<any>(`${COMIC_V2}/skills/project/${projectId}`);
  }

  async getProjectSkills(projectId: string) {
    return this.request<any[]>(`${COMIC_V2}/skills/project/${projectId}/skills`);
  }

  async setProjectSkill(projectId: string, skillId: string | null) {
    return this.request<any>(`${COMIC_V2}/skills/project/${projectId}/skill`, {
      method: 'PUT',
      body: JSON.stringify({ skill_id: skillId }),
    });
  }

  async setProjectSkills(projectId: string, skillIds: string[]) {
    return this.request<any[]>(`${COMIC_V2}/skills/project/${projectId}/skills`, {
      method: 'PUT',
      body: JSON.stringify({ skill_ids: skillIds }),
    });
  }

  async removeProjectSkill(projectId: string) {
    return this.request<any>(`${COMIC_V2}/skills/project/${projectId}/skill`, {
      method: 'DELETE',
    });
  }

  // 社区
  async listPublicSkills(params?: {
    search?: string;
    category?: string;
    domain?: 'novel' | 'comic' | 'shared';
    page?: number;
    limit?: number;
    sort?: 'featured' | 'latest';
  }) {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.category) sp.set('category', params.category);
    if (params?.domain) sp.set('domain', params.domain);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.limit) sp.set('limit', String(params.limit));
    if (params?.sort) sp.set('sort', params.sort);
    const qs = sp.toString();
    return this.request<any>(`${COMIC_V2}/skills/public/list${qs ? `?${qs}` : ''}`);
  }

  async publishSkill(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/publish`, { method: 'POST' });
  }

  async unpublishSkill(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/unpublish`, { method: 'POST' });
  }

  async forkSkill(skillId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/fork`, { method: 'POST' });
  }

  // ── Skill 文件管理 ──
  async listSkillFiles(skillId: string) {
    return this.request<any[]>(`${COMIC_V2}/skills/${skillId}/files`);
  }

  async getSkillFile(skillId: string, fileId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/files/${fileId}`);
  }

  async createSkillFile(skillId: string, filename: string, content: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/files`, {
      method: 'POST',
      body: JSON.stringify({ filename, content }),
    });
  }

  async deleteSkillFile(skillId: string, fileId: string) {
    return this.request<any>(`${COMIC_V2}/skills/${skillId}/files/${fileId}`, {
      method: 'DELETE',
    });
  }

  // ── Skill 导入导出（MD 格式）──
  async exportSkillMd(skillId: string) {
    return this.request<string>(`${COMIC_V2}/skills/${skillId}/export`);
  }

  async importSkillMd(mdContent: string) {
    return this.request<any>(`${COMIC_V2}/skills/import`, {
      method: 'POST',
      body: JSON.stringify({ md_content: mdContent }),
    });
  }

  // ── Experts ──
  async listExperts(specialty?: string) {
    const params = specialty ? `?specialty=${encodeURIComponent(specialty)}` : '';
    return this.request<any>(`${COMIC_V2}/experts/${params}`);
  }

  async getExpert(expertId: string) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}`);
  }

  async createExpert(data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/experts/`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateExpert(expertId: string, data: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteExpert(expertId: string) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}`, {
      method: 'DELETE',
    });
  }

  async listExpertSkills(expertId: string) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}/skills`);
  }

  async addExpertSkill(expertId: string, skillId: string, sortOrder = 0) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}/skills`, {
      method: 'POST',
      body: JSON.stringify({ skill_id: skillId, sort_order: sortOrder }),
    });
  }

  async replaceExpertSkills(expertId: string, skillIds: string[]) {
    return this.request<any[]>(`${COMIC_V2}/experts/${expertId}/skills`, {
      method: 'PUT',
      body: JSON.stringify({ skill_ids: skillIds }),
    });
  }

  async removeExpertSkill(expertId: string, skillId: string) {
    return this.request<any>(`${COMIC_V2}/experts/${expertId}/skills/${skillId}`, {
      method: 'DELETE',
    });
  }

  async listExpertSpecialties() {
    return this.request<string[]>(`${COMIC_V2}/experts/specialties`);
  }

  async setProjectExpert(projectId: string, expertId: string | null) {
    return this.request<any>(`${COMIC_V2}/experts/project/${projectId}/expert`, {
      method: 'PUT',
      body: JSON.stringify({ expert_id: expertId }),
    });
  }

  // ── AI Actions ──
  async executeAiAction(projectId: string, actionId: string, payload: Record<string, any>) {
    return this.request<any>(`${COMIC_V2}/actions/ai/${actionId}`, {
      method: 'POST',
      body: JSON.stringify({ projectId, ...payload }),
    });
  }

  // ── Script Import ──
  async importScriptFile(projectId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('kind', 'script');
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/import`, {
      method: 'POST',
      body: formData,
    });
  }

  async importNovelFile(projectId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('kind', 'novel');
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/import`, {
      method: 'POST',
      body: formData,
    }, DOCUMENT_IMPORT_TIMEOUT_MS);
  }

  async importScriptFromUrl(projectId: string, url: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/import/url`, {
      method: 'POST',
      body: JSON.stringify({ url, kind: 'script' }),
    });
  }

  async importNovelFromUrl(projectId: string, url: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/import/url`, {
      method: 'POST',
      body: JSON.stringify({ url, kind: 'novel' }),
    });
  }

  async getNovelEssence(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/essence`);
  }

  async analyzeNovelEssence(projectId: string, force = false) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/novel/essence`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    });
  }

  // ── Mood Board ──
  async listMoodBoard(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/moodboard`);
  }

  async addMoodBoardItem(projectId: string, data: { assetId?: string; imageUrl?: string; label?: string; tags?: string[] }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/moodboard`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateMoodBoardItem(projectId: string, itemId: string, data: { label?: string; tags?: string[]; position?: number }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/moodboard/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteMoodBoardItem(projectId: string, itemId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/moodboard/${itemId}`, {
      method: 'DELETE',
    });
  }

  async reorderMoodBoardItems(projectId: string, itemIds: string[]) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/moodboard/reorder`, {
      method: 'PATCH',
      body: JSON.stringify(itemIds),
    });
  }

  // ── Collaboration: Share Links ──
  async createShareLink(projectId: string, data: { isEditable?: boolean; expiresIn?: number | null }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/share`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async checkRechargeOrder(orderId: string) {
    return this.request<any>(`${COMIC_V2}/admin/recharge/check-status`, {
      method: 'POST',
      body: JSON.stringify({ orderId }),
    });
  }

  async getProjectByShareToken(
    token: string,
    options?: {
      chapterOffset?: number;
      chapterLimit?: number;
      shotOffset?: number;
      shotLimit?: number;
      includeScript?: boolean;
    },
  ) {
    const params = new URLSearchParams();
    if (options?.chapterOffset !== undefined) params.set('chapter_offset', String(options.chapterOffset));
    if (options?.chapterLimit !== undefined) params.set('chapter_limit', String(options.chapterLimit));
    if (options?.shotOffset !== undefined) params.set('shot_offset', String(options.shotOffset));
    if (options?.shotLimit !== undefined) params.set('shot_limit', String(options.shotLimit));
    if (options?.includeScript) params.set('include_script', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<any>(`${COMIC_V2}/share/${token}${query}`);
  }

  async getSharedProjectScript(token: string) {
    return this.request<any>(`${COMIC_V2}/share/${token}/script`);
  }

  async updateProjectByShareToken(token: string, data: Record<string, unknown>) {
    return this.request<any>(`${COMIC_V2}/share/${token}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteShareLink(projectId: string, linkId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/share/${linkId}`, {
      method: 'DELETE',
    });
  }

  async listShareLinks(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/shares`);
  }

  // ── Three-View (asset detail views) ──────────────────────────
  async uploadThreeView(aid: string, formData: FormData) {
    const res = await this.request<any>(`${COMIC_V2}/assets/${aid}/three-view`, {
      method: 'POST',
      body: formData,
    });
    return res;
  }

  async linkShotToAsset(aid: string, sid: string) {
    return this.post(`${COMIC_V2}/assets/${aid}/link-shot/${sid}`, {});
  }

  // ── Collaboration: Project Members ──
  async inviteProjectMember(projectId: string, data: { email: string; role: string }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/members`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async removeProjectMember(projectId: string, userId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/members/${userId}`, {
      method: 'DELETE',
    });
  }

  async listProjectMembers(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/members`);
  }

  async updateProjectMemberRole(projectId: string, userId: string, role: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
  }

  // ── Collaboration: Comments ──
  async createComment(projectId: string, data: { shotId?: string; nodeId?: string; content: string; parentId?: string; timeSeconds?: number }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/comments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listComments(projectId: string, params?: { shotId?: string; nodeId?: string }) {
    const q = new URLSearchParams();
    if (params?.shotId) q.set('shotId', params.shotId);
    if (params?.nodeId) q.set('nodeId', params.nodeId);
    const query = q.toString() ? `?${q.toString()}` : '';
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/comments${query}`);
  }

  async deleteComment(projectId: string, commentId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/comments/${commentId}`, {
      method: 'DELETE',
    });
  }

  // ── Animatic ──
  async generateAnimatic(projectId: string, data: {
    chapterIds?: string[];
    options?: Record<string, any>;
    previewDraft?: Record<string, unknown>;
  }) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/animatic/generate`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getAnimaticStatus(projectId: string, generationId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/animatic/status/${generationId}`);
  }

  async getAnimaticResult(projectId: string, generationId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/animatic/result/${generationId}`);
  }

  async listAnimatics(projectId: string) {
    return this.request<any>(`${COMIC_V2}/projects/${projectId}/animatic/list`);
  }

  // ── Setting Gacha（设定抽卡，常驻功能，不绑定项目）──
  async gachaCategories() {
    return this.request<{ categories: Array<{ key: string; label: string; hint: string }> }>(
      `${COMIC_V2}/gacha/categories`,
    );
  }

  async gachaDraw(category: string) {
    return this.request<GachaCard>(`${COMIC_V2}/gacha/${encodeURIComponent(category)}/draw`, {
      method: 'POST',
      body: JSON.stringify({}),
    }, 120_000);
  }

  async gachaCardImage(cardId: string) {
    return this.request<GachaCard>(`${COMIC_V2}/gacha/cards/${encodeURIComponent(cardId)}/image`, {
      method: 'POST',
      body: JSON.stringify({}),
    }, 300_000);
  }

  async gachaListCards(options?: { category?: string; favoriteOnly?: boolean; limit?: number }) {
    const params = new URLSearchParams();
    if (options?.category) params.set('category', options.category);
    if (options?.favoriteOnly) params.set('favorite_only', 'true');
    if (options?.limit) params.set('limit', String(options.limit));
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<GachaCard[]>(`${COMIC_V2}/gacha/cards${query}`);
  }

  async gachaFavorite(cardId: string, favorite: boolean) {
    return this.request<GachaCard>(`${COMIC_V2}/gacha/cards/${encodeURIComponent(cardId)}/favorite`, {
      method: 'POST',
      body: JSON.stringify({ favorite }),
    });
  }

  async gachaDeleteCard(cardId: string) {
    return this.request<{ deleted: boolean }>(`${COMIC_V2}/gacha/cards/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
    });
  }

  // ── Canvas dirty tracking (DEPRECATED - canvas persistence removed) ──
  // These methods are no longer needed since canvas state is derived from chapters + shots
  // private _dirtyNodeIds, _lastDirtyProjectId, markNodeDirty, _serializeNode, _serializeEdge, _nodeMap
  // are kept for now but not used.
}

export const api = new ApiClient(BASE_URL);
defaultApi = api;
export type { ApiResponse, PageData };
export default api;
