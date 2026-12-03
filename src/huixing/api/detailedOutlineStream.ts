import api, { buildApiUrl, COMIC_V2 } from './client';

export interface DetailedOutlineStreamOptions {
  chapterNumber: number;
  direction?: string;
  instruction?: string;
  model?: string;
  signal?: AbortSignal;
}

export interface DetailedOutlineChapter {
  number: number;
  content: string;
  word_count: number;
}

export interface DetailedOutlineSuggestion {
  id: string;
  title: string;
  description: string;
}

export interface NovelRewriteSegment {
  id: string;
  chapterNumber: number;
  start: number;
  end: number;
  text: string;
}

export interface NovelRewriteStreamOptions {
  segments: NovelRewriteSegment[];
  rules: string;
  model?: string;
  signal?: AbortSignal;
}

export interface NovelAiFlavorHit {
  code: string;
  label: string;
  severity: 'high' | 'medium' | 'low' | string;
  start: number;
  end: number;
  text: string;
  reason: string;
  rewrite_hint: string;
}

export interface NovelAiFlavorAnalysis {
  chapter_number?: number;
  text_length: number;
  sentence_count: number;
  hit_count: number;
  hits: NovelAiFlavorHit[];
  feature_counts: Record<string, number>;
}

export interface DetailedOutlineRewriteSegment {
  id: string;
  filePath: string;
  chapterNumber: number;
  start: number;
  end: number;
  text: string;
  beforeText?: string;
  afterText?: string;
}

export interface DetailedOutlineRewriteStreamOptions {
  segments: DetailedOutlineRewriteSegment[];
  rules: string;
  instruction?: string;
  model?: string;
  signal?: AbortSignal;
}

export interface OutlineEditOptions {
  kind: 'outline' | 'detailed_outline' | 'foundation';
  instruction: string;
  filePath?: string;
  expectedVersion?: number;
}

export interface OutlineEditResult {
  content: string;
  path?: string;
  version?: number;
  status?: string;
  applied_count?: number;
}

export interface NovelRewriteResult {
  id: string;
  content: string;
}

export type NovelRewriteStreamEvent =
  | { type: 'meta'; segment_count: number }
  | { type: 'segment_start'; segment_id: string }
  | { type: 'chunk'; segment_id: string; content: string }
  | { type: 'segment_done'; segment_id: string; content: string }
  | { type: 'done'; novel: string; segments: NovelRewriteResult[] }
  | { type: 'error'; content: string };

export type DetailedOutlineRewriteStreamEvent =
  | { type: 'meta'; segment_count: number }
  | { type: 'segment_start'; segment_id: string }
  | { type: 'chunk'; segment_id: string; content: string }
  | { type: 'segment_done'; segment_id: string; content: string }
  | {
      type: 'done';
      files: Array<{
        path: string;
        version: number;
        status: string;
        content: string;
      }>;
      segments: NovelRewriteResult[];
    }
  | { type: 'error'; content: string };

export type DetailedOutlineStreamEvent =
  | {
      type: 'meta';
      chapter_number: number;
      batch_start: number;
      batch_end: number;
      file_path: string;
    }
  | { type: 'chunk'; content: string }
  | {
      type: 'done';
      chapter: DetailedOutlineChapter;
      file: { path: string; version: number; status: string };
      suggestions: DetailedOutlineSuggestion[];
    }
  | { type: 'error'; content: string };

export async function analyzeNovelAiFlavor(
  projectId: string,
  text: string,
  chapterNumber: number,
): Promise<{ code: number; message: string; data?: NovelAiFlavorAnalysis }> {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/ai-flavor/analyze`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        text,
        chapter_number: chapterNumber,
      }),
    },
  );

  let payload: { code?: number; message?: string; data?: NovelAiFlavorAnalysis } | null = null;
  try {
    payload = await response.json() as typeof payload;
  } catch {
    // Keep the HTTP status when the server did not return JSON.
  }
  if (!response.ok) {
    throw new Error(
      String(payload?.message || '').trim() || `AI 味扫描失败（${response.status}）`,
    );
  }
  return {
    code: Number(payload?.code ?? 0),
    message: String(payload?.message || ''),
    data: payload?.data,
  };
}

export type DetailedOutlineToNovelStreamEvent =
  | {
      type: 'meta';
      chapter_start: number;
      chapter_end: number;
      total: number;
      skipped: number;
    }
  | { type: 'chapter_start'; chapter_number: number }
  | {
      type: 'chapter_retry';
      chapter_number: number;
      minimum: number;
      actual: number;
    }
  | { type: 'chunk'; chapter_number: number; content: string }
  | {
      type: 'chapter_done';
      chapter_number: number;
      title?: string;
      content: string;
      novel: string;
      generated: number;
      total: number;
    }
  | { type: 'done'; novel: string; generated: number; skipped: number }
  | { type: 'error'; content: string };

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = api.getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const workspaceId = api.getWorkspaceId?.();
  if (workspaceId) headers['X-Workspace-ID'] = workspaceId;
  return headers;
}

function parseEvent(block: string): DetailedOutlineStreamEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as DetailedOutlineStreamEvent;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function parseNovelRewriteEvent(block: string): NovelRewriteStreamEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as NovelRewriteStreamEvent;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function parseDetailedOutlineRewriteEvent(
  block: string,
): DetailedOutlineRewriteStreamEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as DetailedOutlineRewriteStreamEvent;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function parseDetailedOutlineToNovelEvent(
  block: string,
): DetailedOutlineToNovelStreamEvent | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n');
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as DetailedOutlineToNovelStreamEvent;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function* streamDetailedOutlineChapter(
  projectId: string,
  options: DetailedOutlineStreamOptions,
): AsyncGenerator<DetailedOutlineStreamEvent> {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/detailed-outline/stream`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        chapter_number: options.chapterNumber,
        direction: options.direction || '',
        instruction: options.instruction || '',
        model: options.model || '',
      }),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let message = '';
    try {
      const payload = await response.json() as Record<string, unknown>;
      message = String(payload.message ?? payload.detail ?? '').trim();
    } catch {
      // Keep the status fallback for non-JSON errors.
    }
    throw new Error(message || `细纲请求失败（${response.status}）`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('细纲流式响应为空');

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = parseEvent(block);
        if (event) yield event;
      }
    }
    buffer += decoder.decode();
    const finalEvent = parseEvent(buffer);
    if (finalEvent) yield finalEvent;
  } finally {
    reader.releaseLock();
  }
}

export async function* streamNovelRewriteSegments(
  projectId: string,
  options: NovelRewriteStreamOptions,
): AsyncGenerator<NovelRewriteStreamEvent> {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/rewrite-segments/stream`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        segments: options.segments,
        rules: options.rules,
        model: options.model || '',
      }),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let message = '';
    try {
      const payload = await response.json() as Record<string, unknown>;
      message = String(payload.message ?? payload.detail ?? '').trim();
    } catch {
      // Keep the status fallback for non-JSON errors.
    }
    throw new Error(message || `正文重写请求失败（${response.status}）`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('正文重写流式响应为空');

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = parseNovelRewriteEvent(block);
        if (event) yield event;
      }
    }
    buffer += decoder.decode();
    const finalEvent = parseNovelRewriteEvent(buffer);
    if (finalEvent) yield finalEvent;
  } finally {
    reader.releaseLock();
  }
}

export async function* streamDetailedOutlineRewriteSegments(
  projectId: string,
  options: DetailedOutlineRewriteStreamOptions,
): AsyncGenerator<DetailedOutlineRewriteStreamEvent> {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/detailed-outline/rewrite-segments/stream`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        segments: options.segments.map((segment) => ({
          id: segment.id,
          file_path: segment.filePath,
          chapter_number: segment.chapterNumber,
          start: segment.start,
          end: segment.end,
          text: segment.text,
          before_text: segment.beforeText || '',
          after_text: segment.afterText || '',
        })),
        rules: options.rules,
        instruction: options.instruction || '',
        model: options.model || '',
      }),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let message = '';
    try {
      const payload = await response.json() as Record<string, unknown>;
      message = String(payload.message ?? payload.detail ?? '').trim();
    } catch {
      // Keep the status fallback for non-JSON errors.
    }
    throw new Error(message || `细纲重写请求失败（${response.status}）`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('细纲重写流式响应为空');

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = parseDetailedOutlineRewriteEvent(block);
        if (event) yield event;
      }
    }
    buffer += decoder.decode();
    const finalEvent = parseDetailedOutlineRewriteEvent(buffer);
    if (finalEvent) yield finalEvent;
  } finally {
    reader.releaseLock();
  }
}

export async function updateDetailedOutlineFile(
  projectId: string,
  payload: {
    filePath: string;
    content: string;
    expectedVersion?: number;
  },
) {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/detailed-outline/file`),
    {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({
        file_path: payload.filePath,
        content_markdown: payload.content,
        expected_version: payload.expectedVersion,
      }),
    },
  );
  const result = await response.json().catch(() => ({})) as {
    code?: number;
    ok?: boolean;
    data?: {
      path: string;
      content: string;
      version: number;
      status: string;
    };
    message?: string;
    detail?: string;
  };
  if (!response.ok) {
    throw new Error(String(result.message || result.detail || `细纲保存失败（${response.status}）`));
  }
  return result;
}

export async function editOutline(
  projectId: string,
  options: OutlineEditOptions,
) {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/outline/edit`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        kind: options.kind,
        instruction: options.instruction,
        file_path: options.filePath,
        expected_version: options.expectedVersion,
      }),
    },
  );
  const result = await response.json().catch(() => ({})) as {
    code?: number;
    data?: OutlineEditResult;
    message?: string;
    detail?: string;
  };
  if (!response.ok || result.code !== 0 || !result.data?.content) {
    throw new Error(String(result.message || result.detail || 'AI 编辑失败'));
  }
  return result.data;
}

export async function* streamDetailedOutlineToNovel(
  projectId: string,
  options: {
    chapterStart?: number;
    chapterEnd?: number;
    chapterCount?: number;
    wordTarget?: number;
    model?: string;
    signal?: AbortSignal;
  } = {},
): AsyncGenerator<DetailedOutlineToNovelStreamEvent> {
  const response = await fetch(
    buildApiUrl(`${COMIC_V2}/projects/${projectId}/novel/detailed-outline/to-novel/stream`),
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        chapter_start: options.chapterStart,
        chapter_end: options.chapterEnd,
        chapter_count: options.chapterCount,
        word_target: options.wordTarget || 2000,
        model: options.model || '',
      }),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    let message = '';
    try {
      const payload = await response.json() as Record<string, unknown>;
      message = String(payload.message ?? payload.detail ?? '').trim();
    } catch {
      // Keep the status fallback for non-JSON errors.
    }
    throw new Error(message || `正文转换请求失败（${response.status}）`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('正文转换流式响应为空');

  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const event = parseDetailedOutlineToNovelEvent(block);
        if (event) yield event;
      }
    }
    buffer += decoder.decode();
    const finalEvent = parseDetailedOutlineToNovelEvent(buffer);
    if (finalEvent) yield finalEvent;
  } finally {
    reader.releaseLock();
  }
}
