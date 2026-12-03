import api, { COMIC_V2, buildApiUrl } from './client';
import type { ResourceDescriptor } from '../types';

// The API emits a ping every 15s. Three missed pings indicate that the HTTP
// subscription is unhealthy, while still allowing slow provider thinking.
export const SSE_READ_IDLE_TIMEOUT_MS = 45_000;

export interface ChatChunk {
  type: 'chunk' | 'token' | 'message' | 'error' | 'done' | 'stopped' | 'status' | 'ping' | 'tool_call' | 'tool_result' | 'canvas_action' | 'business_action' | 'project_title' | 'canonical';
  content?: string;
  delta?: string;
  /** Present on tool_call / tool_result events */
  toolCallId?: string;
  tool?: string;
  args?: Record<string, unknown>;
  detail?: Record<string, unknown>;
  summary?: string;
  interaction?: Record<string, unknown>;
  resource_refs?: string[];
  resources?: ResourceDescriptor[];
  resourceRefs?: string[];
  runId?: string;
  seq?: number;
  sessionSeq?: number;
  /** Present on canvas_action events */
  action?: string;
  payload?: Record<string, unknown>;
  canonicalType?: string;
  canonicalData?: Record<string, unknown>;
  surfaceOp?: 'append' | { op: 'replace'; start: number; end: number };
  sourceEventSeqs?: number[];
  projectId?: string;
  title?: string;
  /** Transport/API errors may be retried when they occur during resume. */
  recoverable?: boolean;
}

function getAuthHeaders(): Record<string, string> {
  const token = api.getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const workspaceId = typeof api.getWorkspaceId === 'function'
    ? api.getWorkspaceId()
    : null;
  if (workspaceId) {
    headers['X-Workspace-ID'] = workspaceId;
  }
  return headers;
}

export interface StreamChatOptions {
  projectId: string;
  message: string;
  sessionId?: string;
  agentType?: 'comic' | 'novel';
  model?: string;
  internalContext?: Record<string, unknown>;
  signal?: AbortSignal;
  onReconnecting?: (attempt: number, maxAttempts: number | null) => void;
}

const MAX_RESUME_RETRIES = 6;

function waitBeforeReconnect(
  attempt: number,
  signal?: AbortSignal,
): Promise<void> {
  const delay = Math.min(250 * (2 ** Math.max(0, attempt - 1)), 2000);
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delay);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function hasCanonicalAssistantContent(data: Record<string, unknown>): boolean {
  const nestedMessage = data.message;
  const content = data.content
    ?? data.delta
    ?? data.text
    ?? (
      nestedMessage
      && typeof nestedMessage === 'object'
      && !Array.isArray(nestedMessage)
        ? (nestedMessage as Record<string, unknown>).content
        : undefined
    );

  if (typeof content === 'string') return content.trim().length > 0;
  if (Array.isArray(content)) {
    return content.some((block) => {
      if (typeof block === 'string') return block.trim().length > 0;
      if (!block || typeof block !== 'object' || Array.isArray(block)) return false;
      const blockData = block as Record<string, unknown>;
      return String(blockData.text ?? blockData.content ?? '').trim().length > 0;
    });
  }

  const chunk = data.chunk;
  if (chunk && typeof chunk === 'object' && !Array.isArray(chunk)) {
    const chunkData = chunk as Record<string, unknown>;
    return String(chunkData.text ?? chunkData.content ?? '').trim().length > 0;
  }
  return false;
}

class SseReadIdleTimeoutError extends Error {
  constructor() {
    super('SSE 连接长时间没有收到数据');
    this.name = 'SseReadIdleTimeoutError';
  }
}

async function readWithIdleTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new SseReadIdleTimeoutError());
    }, SSE_READ_IDLE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([reader.read(), timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (signal?.aborted || timedOut) {
      // Do not leave the underlying read pending after a timeout. The retry
      // loop creates a new subscription, so the old reader must be released.
      try { await reader.cancel(); } catch { /* ignore */ }
    }
  }
}

/**
 * Stream chat response for one durable run.
 *
 * A durable run owns the work on the server. A broken browser connection only
 * ends this subscription; callers can resume it later with the run id and
 * sequence cursor. An explicit caller abort or a terminal server event also
 * ends the stream.
 */
export async function* streamChatWithRetry(
  projectId: string,
  message: string,
  sessionId?: string,
  signal?: AbortSignal,
  onReconnecting?: (attempt: number, maxAttempts: number | null) => void,
  onConnected?: () => void,
  initialRunId?: string,
  initialAfterSeq = 0,
  agentType: 'comic' | 'novel' = 'comic',
  internalContext?: Record<string, unknown>,
  model?: string,
): AsyncGenerator<ChatChunk> {
  if (signal?.aborted) return;

  let runId: string | undefined = initialRunId;
  let lastSeq = Math.max(0, initialAfterSeq);
  let reconnectAttempt = 0;
  let sawMeaningfulEvent = false;

  while (!signal?.aborted) {
    try {
      const gen = streamChat(
        projectId,
        message,
        sessionId,
        signal,
        onConnected,
        runId,
        lastSeq,
        agentType,
        internalContext,
        model,
      );
      for await (const chunk of gen) {
        if (chunk.runId) runId = chunk.runId;
        if (typeof chunk.seq === 'number') {
          lastSeq = Math.max(lastSeq, chunk.seq);
        }
        if (chunk.type !== 'ping' && !(chunk.type === 'error' && chunk.recoverable)) {
          sawMeaningfulEvent = true;
          // Only consecutive subscription failures consume the retry budget.
          reconnectAttempt = 0;
        }

        // An explicit server error is a terminal runtime fact. Only transport
        // errors from a resume request may be retried silently.
        if (chunk.type === 'error' && chunk.recoverable) {
          break;
        }

        yield chunk;
        if (chunk.type === 'done' || chunk.type === 'error' || chunk.type === 'stopped') {
          return;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) return;
    }

    if (signal?.aborted) return;
    if (!runId) {
      // The POST may already have created a paid AgentRun even if the browser
      // missed its first SSE event. Never POST again without a durable run id.
      if (sawMeaningfulEvent) {
        yield {
          type: 'error',
          content: '流式响应提前结束',
        };
        return;
      }
      yield {
        type: 'error',
        content: 'AI 服务连接失败，未能确认任务。请检查任务列表后再手动重试。',
      };
      return;
    }

    reconnectAttempt += 1;
    const maxAttempts = MAX_RESUME_RETRIES;
    if (reconnectAttempt > maxAttempts) {
      yield {
        type: 'error',
        content: runId
          ? '连接已中断，后台任务仍可恢复。请刷新页面或重试当前请求。'
          : 'AI 服务连接失败，未能创建任务。请稍后重试。',
        runId,
      };
      return;
    }
    onReconnecting?.(reconnectAttempt, maxAttempts);
    await waitBeforeReconnect(reconnectAttempt, signal);
  }
}

/**
 * Low-level stream chat — reads SSE from the POST endpoint.
 * Does NOT do reconnection; use streamChatWithRetry for that.
 */
export async function* streamChat(
  projectId: string,
  message: string,
  sessionId?: string,
  signal?: AbortSignal,
  onConnected?: () => void,
  resumeRunId?: string,
  afterSeq = 0,
  agentType: 'comic' | 'novel' = 'comic',
  internalContext?: Record<string, unknown>,
  model?: string,
): AsyncGenerator<ChatChunk> {
  const isResume = Boolean(resumeRunId);
  const query = new URLSearchParams();
  if (isResume) {
    query.set('after_seq', String(Math.max(0, afterSeq)));
    if (sessionId) query.set('session_id', sessionId);
  }
  const url = buildApiUrl(
    isResume
      ? `${COMIC_V2}/chat/${projectId}/runs/${encodeURIComponent(resumeRunId!)}/stream?${query.toString()}`
      : `${COMIC_V2}/chat/${projectId}`,
  );
  const res = await fetch(url, {
    method: isResume ? 'GET' : 'POST',
    headers: getAuthHeaders(),
    ...(isResume
      ? {}
      : {
          body: JSON.stringify({
            project_id: projectId,
            message,
            ...(sessionId ? { session_id: sessionId } : {}),
            ...(agentType ? { agent_type: agentType } : {}),
            ...(model ? { model } : {}),
            ...(internalContext ? { internal_context: internalContext } : {}),
          }),
        }),
    signal,
  });

  if (!res.ok) {
    let message = '';
    try {
      const raw = await res.text();
      if (raw) {
        const payload = JSON.parse(raw) as Record<string, unknown>;
        message = String(payload.message ?? payload.detail ?? '').trim();
      }
    } catch {
      // Keep the client-facing fallback below for non-JSON error responses.
    }
    if (!message && res.status === 403) {
      message = '当前项目不属于此账号，请重新选择项目后再试';
    }
    const recoverable = Boolean(resumeRunId)
      && (res.status === 408 || res.status === 429 || res.status >= 500);
    yield {
      type: 'error',
      content: message || `请求失败（${res.status}）`,
      recoverable,
    };
    return;
  }

  onConnected?.();

  const reader = res.body?.getReader();
  if (!reader) {
    yield {
      type: 'error',
      content: 'No response body',
      recoverable: true,
      ...(isResume && resumeRunId ? { runId: resumeRunId } : {}),
    };
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';
  let sawAssistantContent = false;
  let flushedFinalBuffer = false;
  const streamState = {
    sawTerminalEvent: false,
    streamRunId: resumeRunId || '',
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        return;
      }

      const { done, value } = await readWithIdleTimeout(reader, signal);
      if (done) {
        // Some proxies close immediately after the final data line without
        // sending the usual blank separator. Give that line one last pass.
        const tail = decoder.decode();
        if (flushedFinalBuffer || (!buffer && !tail)) break;
        buffer += tail;
        flushedFinalBuffer = true;
        if (buffer && !buffer.endsWith('\n')) buffer += '\n';
      } else {
        buffer += decoder.decode(value, { stream: true });
      }

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        // Skip comment lines (keepalive)
        if (line.startsWith(':')) continue;
        if (!line.trim()) {
          currentEvent = 'message';
          continue;
        }

        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim() || 'message';
          continue;
        }

        if (line.startsWith('data:')) {
          try {
            const rawData = line.slice(5).trimStart();
            if (rawData === '[DONE]') {
              streamState.sawTerminalEvent = true;
              yield { type: 'done' };
              return;
            }
            if (!rawData) continue;
            const data = JSON.parse(rawData);
            const eventType = String(data.type || currentEvent || 'message');
            const runtimeMeta = {
              ...(data.run_id ? { runId: String(data.run_id) } : {}),
              ...(Number.isFinite(Number(data.seq)) ? { seq: Number(data.seq) } : {}),
              ...(Number.isFinite(Number(data.session_seq)) ? { sessionSeq: Number(data.session_seq) } : {}),
            };
            if (runtimeMeta.runId) streamState.streamRunId = runtimeMeta.runId;
            const surfaceMeta = {
              ...(data.surface_op !== undefined ? { surfaceOp: data.surface_op } : {}),
              ...(Array.isArray(data.source_event_seqs)
                ? { sourceEventSeqs: data.source_event_seqs.filter((value: unknown): value is number => Number.isFinite(Number(value))).map(Number) }
                : {}),
            };
            const reasoningEvent = eventType === 'reasoning'
              || eventType === 'reasoning_delta'
              || eventType === 'assistant/reasoning'
              || eventType === 'assistant/reasoning_delta';
            if (eventType === 'turn/start'
              || eventType === 'turn/end'
              || eventType === 'step/start'
              || eventType === 'step/end'
              || eventType === 'user/message'
              || eventType === 'assistant/chunk'
              || eventType === 'assistant/message'
              || eventType === 'tool/call'
              || eventType === 'tool/result'
              || eventType === 'request/header'
              || eventType === 'compaction/start'
              || eventType === 'compaction/summary'
              || eventType === 'compaction/end'
              || eventType === 'llm/retry'
              || reasoningEvent) {
              const canonicalType = reasoningEvent ? 'assistant/reasoning' : eventType;
              const canonicalData = reasoningEvent
                ? {
                    ...data,
                    delta: data.delta ?? data.text ?? data.content ?? data.reasoning_content ?? '',
                  }
                : data;
              if (
                (eventType === 'assistant/chunk' || eventType === 'assistant/message')
                && hasCanonicalAssistantContent(canonicalData)
              ) {
                sawAssistantContent = true;
              }
              yield {
                type: 'canonical',
                canonicalType,
                canonicalData,
                ...surfaceMeta,
                ...runtimeMeta,
              };
            } else if (eventType === 'chunk') {
              const content = typeof data.content === 'string' ? data.content : '';
              if (String(data.role || '').toLowerCase() === 'thinking') {
                sawAssistantContent = true;
                yield {
                  type: 'canonical',
                  canonicalType: 'assistant/reasoning',
                  canonicalData: {
                    ...data,
                    delta: content,
                  },
                  ...runtimeMeta,
                };
              } else {
                sawAssistantContent = true;
                yield { type: 'chunk', content, ...runtimeMeta };
              }
            } else if (eventType === 'token') {
              const delta = typeof data.delta === 'string'
                ? data.delta
                : typeof data.content === 'string'
                  ? data.content
                  : '';
              if (delta) {
                sawAssistantContent = true;
              }
              if (String(data.role || '').toLowerCase() === 'thinking') {
                yield {
                  type: 'canonical',
                  canonicalType: 'assistant/reasoning',
                  canonicalData: { ...data, delta },
                  ...runtimeMeta,
                };
              } else {
                yield { type: 'token', delta, content: data.content ?? delta, ...runtimeMeta };
              }
            } else if (eventType === 'ping') {
              // Keepalive frames are meaningful to the caller even though
              // they do not belong in the visible chat timeline.
              yield { type: 'ping', ...runtimeMeta };
            } else if (eventType === 'error') {
              streamState.sawTerminalEvent = true;
              yield {
                type: 'error',
                content: data.content || data.message || 'AI 处理失败',
                recoverable: false,
                ...runtimeMeta,
              };
            } else if (eventType === 'message') {
              const role = String(data.role || 'assistant');
              const content = typeof data.content === 'string' ? data.content : '';
              if (role === 'assistant' && content) {
                sawAssistantContent = true;
                // A message event is the complete assistant response emitted
                // after token deltas. Preserve that distinction so the store
                // replaces the draft instead of appending the response twice.
                yield { type: 'message', content, ...runtimeMeta };
              }
            } else if (eventType === 'step') {
              // The local agent endpoint uses one `step` event for both tool
              // lifecycle updates and internal model progress. Convert the
              // former into the same live tool events used by other runtimes.
              const status = String(data.status || '').trim().toLowerCase();
              const tool = data.tool || data.name || data.tool_name;
              const toolCallId = data.callId || data.call_id || data.tool_call_id || data.toolCallId;
              const summary = data.summary || data.message;
              const isToolStep = Boolean(tool && String(tool).trim() && tool !== 'agent');

              if (isToolStep && status === 'running') {
                yield {
                  type: 'tool_call',
                  toolCallId,
                  tool,
                  args: data.args || data.input || data.arguments,
                  summary,
                  ...runtimeMeta,
                };
              } else if (isToolStep && (status === 'completed' || status === 'failed' || status === 'error')) {
                yield {
                  type: 'tool_result',
                  toolCallId,
                  tool,
                  content: data.message || data.content || data.error || '',
                  detail: data.detail,
                  summary,
                  ...runtimeMeta,
                };
              } else if (summary) {
                yield {
                  type: 'status',
                  content: String(summary),
                  ...runtimeMeta,
                };
              }
            } else if (eventType === 'done') {
              streamState.sawTerminalEvent = true;
              if (!sawAssistantContent) {
                const finalContent = typeof data.final_response === 'string'
                  ? data.final_response
                  : typeof data.message === 'string'
                    ? data.message
                    : typeof data.content === 'string'
                      ? data.content
                      : '';
                if (finalContent) {
                  sawAssistantContent = true;
                  yield { type: 'chunk', content: finalContent, ...runtimeMeta };
                }
              }
              yield { type: 'done', ...runtimeMeta };
            } else if (eventType === 'tool_call' || eventType === 'tool_start') {
              yield {
                type: 'tool_call',
                toolCallId: data.tool_call_id || data.toolCallId,
                tool: data.tool || data.name || data.tool_name,
                args: data.args || data.input || data.arguments,
                summary: data.summary,
                ...runtimeMeta,
              };
            } else if (
              eventType === 'tool_result'
              || eventType === 'tool_finish'
              || eventType === 'tool_error'
            ) {
              const toolError = eventType === 'tool_error';
              const rawDetail = data.detail && typeof data.detail === 'object'
                ? data.detail
                : {};
              // The runtime may attach error metadata either inside `detail`
              // or alongside the result. Normalize both so the UI can show a
              // recovery hint regardless of which emitter produced the event.
              const errorCode = rawDetail.error_code ?? data.error_code;
              const errorHint = rawDetail.error_hint ?? data.error_hint;
              const retryable = rawDetail.retryable ?? data.retryable;
              const mergedDetail = (eventType === 'tool_result'
                || eventType === 'tool_finish'
                || eventType === 'tool_error'
                || errorCode
                || errorHint)
                ? {
                    ...rawDetail,
                    ...(toolError ? { success: false, error: data.error || '工具调用失败' } : {}),
                    ...(errorCode ? { error_code: errorCode } : {}),
                    ...(errorHint ? { error_hint: errorHint } : {}),
                    ...(retryable ? { retryable: true } : {}),
                  }
                : undefined;
              yield {
                type: 'tool_result',
                toolCallId: data.tool_call_id || data.toolCallId,
                tool: data.tool || data.name || data.tool_name,
                content: data.content || data.output_preview || data.result?.output_preview || data.error || '',
                detail: mergedDetail,
                summary: data.summary || data.error,
                interaction: data.interaction,
                resource_refs: data.resource_refs,
                resources: data.resources,
                resourceRefs: data.resourceRefs,
                ...runtimeMeta,
              };
            } else if (eventType === 'stopped') {
              streamState.sawTerminalEvent = true;
              yield {
                type: 'stopped',
                content: data.content || data.message || '任务已停止',
                ...runtimeMeta,
              };
            } else if (eventType === 'run_created' || eventType === 'run_started') {
              yield {
                type: 'status',
                content: eventType === 'run_created' ? 'AI 任务已启动...' : 'AI 正在处理...',
                ...runtimeMeta,
              };
            } else if (eventType === 'business_action') {
              yield { type: 'business_action', action: data.action, payload: data.payload, ...runtimeMeta };
            } else if (eventType === 'project_title') {
              yield {
                type: 'project_title',
                projectId: String(data.project_id || data.projectId || ''),
                title: String(data.title || ''),
                ...runtimeMeta,
              };
            } else if (eventType === 'canvas_action') {
              yield {
                type: 'canvas_action',
                action: data.action,
                payload: data.payload,
                ...runtimeMeta,
              };
            } else if (eventType === 'status') {
              yield {
                type: 'status',
                content: data.message ? String(data.message) : data.content ? String(data.content) : '',
                ...runtimeMeta,
              };
            }
          } catch {
            // skip unparseable chunks
          }
        }
      }
    }
    if (!streamState.sawTerminalEvent) {
      yield {
        type: 'error',
        content: sawAssistantContent
          ? '流式响应提前结束'
          : 'AI 未返回任何响应，请稍后重试',
        recoverable: true,
        ...(streamState.streamRunId ? { recoverable: true } : {}),
        ...(streamState.streamRunId ? { runId: streamState.streamRunId } : {}),
      };
    }
  } catch (error) {
    if (error instanceof SseReadIdleTimeoutError) {
      try { await reader.cancel(); } catch { /* ignore */ }
      yield {
        type: 'error',
        content: 'SSE 连接超时，正在恢复任务',
        ...(streamState.streamRunId ? { recoverable: true } : {}),
        ...(streamState.streamRunId ? { runId: streamState.streamRunId } : {}),
      };
      return;
    }
    throw error;
  } finally {
    try { await reader.cancel(); } catch { /* ignore */ }
  }
}
