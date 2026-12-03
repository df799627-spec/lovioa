import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { streamChatWithRetry } from '../api/chatStream';
import api from '../api/client';
import { toDisplayText } from '../lib/textContent';
import {
  sanitizeAssistantDisplayText,
  sanitizeChatDisplayText,
  toUserFacingChatError,
} from '../lib/chatDisplay';
import { displaySessionTitle } from '../lib/displayNames';
import { applyChatBusinessAction } from '../lib/chatBusinessActions';
import { hasRenderableRichCard } from '../lib/richCardValidation';
import { normalizeLinkCard } from '../components/chat/cards/linkCards';
import { useCardStore, type CardState } from './useCardStore';
import {
  applyAgentRuntimeEvent,
  assistantTextFromEventData,
  completeReasoningNodes,
  createConversationSnapshot,
  markPartialConversationNodes,
  type AgentConversationSnapshot,
  type AgentRuntimeEvent,
  type CanonicalEventType,
} from '../lib/agentConversationRuntime';
import type {
  ChatMessage,
  ChatMessageTimelineItem,
  ChatTimelineItem,
  ResourceDescriptor,
  ToolCallStep,
} from '../types';

export interface CanvasActionCallback {
  (action: string, payload: Record<string, unknown>): void;
}

type RequirementCollectionCallback = ((detail: Record<string, unknown>) => void) | null;

export type AgentType = 'comic' | 'novel';

interface AgentSessionSnapshot {
  id?: string;
  title?: string;
  status?: string;
  project_id?: string | null;
  projectId?: string | null;
  project_title?: string | null;
  projectTitle?: string | null;
  agent_type?: AgentType | string | null;
  agentType?: AgentType | string | null;
  current_run_id?: string | null;
  currentRunId?: string | null;
  updated_at?: number | string | null;
  updatedAt?: number | string | null;
  current_run?: {
    last_event_seq?: number;
    lastEventSeq?: number;
    status?: string;
    project_id?: string | null;
  } | null;
}

export interface ChatSendOptions {
  resumeRunId?: string;
  afterSeq?: number;
  sessionId?: string;
  agentType?: AgentType;
  model?: string;
  internalContext?: Record<string, unknown>;
}

const CHAT_RUNTIME_POLL_INTERVAL_MS = 2500;
// Runtime pages include tool lifecycle events, so keep enough source history
// to retain the latest user/assistant turn while the render layer stays small.
const CHAT_HISTORY_PAGE_SIZE = 16;
let runtimePollTimer: ReturnType<typeof setTimeout> | null = null;
let sendInFlightGeneration: number | null = null;
/** 递增序列号，loadChatHistory 只应用最新一次请求的结果，防止竞态 */
let loadChatHistorySeq = 0;
let loadRuntimeStateSeq = 0;
let loadSessionsSeq = 0;
let loadProjectSessionsSeq = 0;
let sharedAllSessionsRequest: Promise<any> | null = null;
const sharedProjectSessionsRequests = new Map<string, Promise<any>>();
let chatStreamGeneration = 0;

type RuntimeHistoryEvent = Record<string, unknown>;

interface ChatHistoryPageMeta {
  hasMore: boolean;
  nextCursor: number | null;
}

function releaseSendLock(generation: number) {
  if (sendInFlightGeneration === generation) {
    sendInFlightGeneration = null;
  }
}

function clearRuntimePollTimer() {
  if (runtimePollTimer) {
    clearTimeout(runtimePollTimer);
    runtimePollTimer = null;
  }
}

function isTerminalSessionStatus(value: unknown): boolean {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return status === 'done' || status === 'error' || status === 'stopped';
}

function isActiveRunStatus(value: unknown): boolean {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return status === 'queued' || status === 'running';
}

function isSessionRuntimeActive(session: AgentSessionSnapshot | null | undefined): boolean {
  const currentRunId = session?.currentRunId ?? session?.current_run_id;
  const currentRunStatus = session?.current_run?.status;
  if (currentRunId && isActiveRunStatus(currentRunStatus)) return true;
  if (currentRunId && isTerminalSessionStatus(currentRunStatus)) return false;

  const status = typeof session?.status === 'string'
    ? session.status.trim().toLowerCase()
    : '';
  if (isActiveRunStatus(status)) return true;
  if (currentRunId && status && status !== 'idle') {
    return !isTerminalSessionStatus(status);
  }
  return false;
}

function parseAgentSessions(payload: unknown): AgentSessionSnapshot[] {
  if (Array.isArray(payload)) {
    return payload as AgentSessionSnapshot[];
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.sessions)) {
      return obj.sessions as AgentSessionSnapshot[];
    }
    if (Array.isArray(obj.items)) {
      return obj.items as AgentSessionSnapshot[];
    }
  }
  return [];
}

function getSessionTimestamp(session: AgentSessionSnapshot): number {
  const raw = session.updatedAt ?? session.updated_at ?? 0;
  if (typeof raw === 'number') return raw;
  const parsed = Number(new Date(raw).getTime());
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortAgentSessions(sessions: AgentSessionSnapshot[]): AgentSessionSnapshot[] {
  return [...sessions].sort((a, b) => getSessionTimestamp(b) - getSessionTimestamp(a));
}

function getSessionAgentType(session: AgentSessionSnapshot | null | undefined): AgentType {
  return String(session?.agent_type ?? session?.agentType ?? 'comic').trim().toLowerCase() === 'novel'
    ? 'novel'
    : 'comic';
}

export function getSessionProjectId(session: AgentSessionSnapshot | null | undefined): string {
  const projectId = String(session?.projectId ?? session?.project_id ?? '').trim();
  if (projectId) return projectId;
  return String(session?.current_run?.project_id ?? '').trim();
}

function sortTimelineItems(items: ChatTimelineItem[]): ChatTimelineItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const leftOrder = typeof left.item.seq === 'number'
        ? left.item.seq
        : left.item.createdAt;
      const rightOrder = typeof right.item.seq === 'number'
        ? right.item.seq
        : right.item.createdAt;
      return leftOrder - rightOrder
        || left.item.createdAt - right.item.createdAt
        || left.index - right.index;
    })
    .map(({ item }) => item);
}

function getNextTimelineSeq(items: ChatTimelineItem[]): number {
  return items.reduce((max, item) => Math.max(max, Number(item.seq) || 0), 0) + 1;
}

function makeEmptyTimeline(): ChatTimelineItem[] {
  return [];
}

function isOptimisticUserMessage(item: { id?: string; role?: string }): boolean {
  return item.role === 'user' && String(item.id || '').startsWith('optimistic_user_');
}

function isUserAuthoredSource(value: unknown): boolean {
  if (value == null) return true;
  const source = typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? (value as Record<string, unknown>).kind
        ?? (value as Record<string, unknown>).source_kind
        ?? (value as Record<string, unknown>).sourceKind
      : undefined;
  return source == null || String(source).trim().toLowerCase() === 'user';
}

function hasCardProjection(cardType?: unknown, cardData?: unknown): boolean {
  if (String(cardType || '').trim() === 'requirement') {
    return Boolean(
      normalizeRequirementInteraction({
        type: 'requirement',
        data: cardData,
      }).cardData,
    );
  }
  return hasRenderableRichCard(cardType, cardData)
    && Boolean(normalizeLinkCard(String(cardType ?? ''), cardData));
}

function normalizeResourceList(value: unknown): ResourceDescriptor[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ResourceDescriptor => (
    Boolean(
      item
      && typeof item === 'object'
      && !Array.isArray(item)
      && typeof (item as Record<string, unknown>).title === 'string'
      && typeof (item as Record<string, unknown>).href === 'string',
    )
  ));
}

function normalizeRequirementInteraction(value: unknown): {
  interaction?: Record<string, unknown>;
  cardType?: string;
  cardData?: Record<string, unknown>;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const interaction = value as Record<string, unknown>;
  if (String(interaction.type || '').trim() !== 'requirement') {
    return {};
  }
  const data = interaction.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {};
  }
  return {
    interaction,
    cardType: 'requirement',
    cardData: data as Record<string, unknown>,
  };
}

function hasResourceProjection(resources?: ResourceDescriptor[]): boolean {
  return Boolean(
    resources?.some((resource) => Boolean(normalizeLinkCard('link', resource))),
  );
}

function hasToolSurface(
  cardType?: unknown,
  cardData?: unknown,
  resources?: ResourceDescriptor[],
): boolean {
  return hasCardProjection(cardType, cardData) || hasResourceProjection(resources);
}

const HISTORICAL_CARD_TYPES = new Set<CardState['type']>([
  'link',
  'script',
  'storyboard_table',
  'image_gallery',
  'tool_progress',
  'video_preview',
  'progress',
  'confirm',
  'voiceover',
  'character_manager',
  'scene_manager',
  'export_result',
  'template_selector',
  'requirement',
  'task',
  'error',
  'skill_design',
  'skill_editor',
  'skill_categories',
  'prompt_defaults',
  'skill_created',
  'skill_preview',
  'style_manager',
  'item_manager',
  'artifact',
  'setting_options',
]);

function hydrateHistoricalCards(
  sessionId: string | undefined,
  records: unknown,
): void {
  if (!sessionId || !Array.isArray(records)) return;
  const cardStore = useCardStore.getState();
  records.forEach((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return;
    const item = record as Record<string, unknown>;
    if (item.kind !== 'tool_result') return;
    const projectId = String(item.project_id ?? item.projectId ?? '').trim();
    if (!projectId) return;
    const rawType = String(item.card_type ?? item.cardType ?? '').trim();
    if (!HISTORICAL_CARD_TYPES.has(rawType as CardState['type'])) return;
    const cardData = item.card_data ?? item.cardData;
    if (!cardData || typeof cardData !== 'object' || Array.isArray(cardData)) return;
    const messageId = String(item.id ?? `legacy-tool-result-${index + 1}`);
    const cardId = `${messageId}_card_0`;
    const rawStatus = String((cardData as Record<string, unknown>).status || '').trim();
    const status: CardState['status'] = (
      rawStatus === 'generating'
      || rawStatus === 'ready'
      || rawStatus === 'confirmed'
      || rawStatus === 'rejected'
      || rawStatus === 'error'
    ) ? rawStatus : 'ready';
    cardStore.setCard(cardId, {
      id: cardId,
      messageId,
      sessionId,
      projectId,
      type: rawType as CardState['type'],
      status,
      data: cardData,
    });
  });
}
function sameRecentUserMessage(
  left: { role?: string; content?: string; createdAt?: number },
  right: { role?: string; content?: string; createdAt?: number },
): boolean {
  if (left.role !== 'user' || right.role !== 'user' || left.content !== right.content) {
    return false;
  }
  const leftTime = Number(left.createdAt);
  const rightTime = Number(right.createdAt);
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return false;
  return Math.abs(leftTime - rightTime) <= 60_000;
}

function sameHistoryUserMessage(
  persisted: { id?: string; role?: string; content?: string; createdAt?: number },
  candidate: { id?: string; role?: string; content?: string; createdAt?: number },
): boolean {
  if (persisted.id && candidate.id && persisted.id === candidate.id) return true;
  if (sameRecentUserMessage(persisted, candidate)) return true;
  // Canonical replay uses a session sequence for createdAt while optimistic
  // messages use wall-clock time. A pending local message is safe to match
  // by content because it only exists for the current send boundary.
  return isOptimisticUserMessage(candidate)
    && persisted.role === 'user'
    && candidate.role === 'user'
    && persisted.content === candidate.content;
}

const CANONICAL_RUNTIME_EVENT_TYPES = new Set<string>([
  'turn/start',
  'turn/end',
  'step/start',
  'step/end',
  'user/message',
  'assistant/chunk',
  'assistant/message',
  'assistant/reasoning',
  'tool/call',
  'tool/result',
  'request/header',
  'compaction/start',
  'compaction/summary',
  'compaction/end',
  'llm/retry',
]);

function parseCanonicalRuntimeEvents(payload: unknown): AgentRuntimeEvent[] {
  const rawEvents = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as any).events)
      ? (payload as any).events
      : [];
  const seen = new Set<string>();
  const events: AgentRuntimeEvent[] = [];

  for (const raw of rawEvents) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const type = String(item.type || '');
    if (!CANONICAL_RUNTIME_EVENT_TYPES.has(type)) continue;
    const runId = item.run_id == null ? '' : String(item.run_id);
    const seqValue = Number(item.seq);
    const seq = Number.isFinite(seqValue) ? seqValue : undefined;
    const identity = `${runId}:${seq ?? `event:${String(item.id ?? events.length)}`}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const data = item.data && typeof item.data === 'object'
      ? { ...(item.data as Record<string, unknown>) }
      : {};
    if (item.session_seq != null) {
      data.session_seq = Number(item.session_seq);
    }
    const createdAtValue = Number(item.created_at);
    const sessionSeqValue = Number(item.session_seq);
    events.push({
      type: type as CanonicalEventType,
      ...(seq !== undefined ? { seq } : {}),
      ...(Number.isFinite(sessionSeqValue) ? { sessionSeq: sessionSeqValue } : {}),
      ...(runId ? { runId } : {}),
      ...(item.session_id ? { sessionId: String(item.session_id) } : {}),
      ...(Number.isFinite(createdAtValue) ? { createdAt: createdAtValue } : {}),
      ...(item.surface_op !== undefined ? { surfaceOp: item.surface_op as AgentRuntimeEvent['surfaceOp'] } : {}),
      ...(Array.isArray(item.source_event_seqs)
        ? {
            sourceEventSeqs: item.source_event_seqs
              .filter((value): value is number => Number.isFinite(Number(value)))
              .map(Number),
          }
        : {}),
      data,
    });
  }

  return events
    .map((event, index) => ({ event, index }))
    .sort((left, right) => {
      const leftSeq = Number(
        left.event.sessionSeq
          ?? (left.event.createdAt !== undefined ? left.event.createdAt : left.event.seq)
          ?? left.index + 1,
      );
      const rightSeq = Number(
        right.event.sessionSeq
          ?? (right.event.createdAt !== undefined ? right.event.createdAt : right.event.seq)
          ?? right.index + 1,
      );
      return leftSeq - rightSeq || left.index - right.index;
    })
    .map(({ event }) => event);
}

function runtimeHistoryPage(payload: unknown): {
  events: RuntimeHistoryEvent[];
  hasMore: boolean;
  nextCursor: number | null;
} {
  const data = payload && typeof payload === 'object'
    ? payload as Record<string, unknown>
    : {};
  const events = Array.isArray(data.events)
    ? data.events.filter((item): item is RuntimeHistoryEvent => (
      Boolean(item) && typeof item === 'object'
    ))
    : [];
  const rawCursor = data.next_cursor ?? data.nextCursor;
  const cursor = Number(rawCursor);
  return {
    events,
    hasMore: Boolean(data.has_more ?? data.hasMore),
    nextCursor: Number.isFinite(cursor) && cursor > 0 ? cursor : null,
  };
}

function runtimeHistoryEventIdentity(event: RuntimeHistoryEvent, fallback: number): string {
  const runId = String(event.run_id ?? event.runId ?? '');
  const seq = Number(event.seq);
  if (runId && Number.isFinite(seq)) return `${runId}:${seq}`;
  const id = String(event.id ?? '');
  return id ? `id:${id}` : `index:${fallback}`;
}

function mergeRuntimeHistoryEvents(
  older: readonly RuntimeHistoryEvent[],
  newer: readonly RuntimeHistoryEvent[],
): RuntimeHistoryEvent[] {
  const merged = new Map<string, RuntimeHistoryEvent>();
  [...older, ...newer].forEach((event, index) => {
    merged.set(runtimeHistoryEventIdentity(event, index), event);
  });
  return [...merged.values()].sort((left, right) => {
    const leftSeq = Number(left.session_seq ?? left.sessionSeq ?? left.created_at ?? left.createdAt ?? left.seq);
    const rightSeq = Number(right.session_seq ?? right.sessionSeq ?? right.created_at ?? right.createdAt ?? right.seq);
    return (Number.isFinite(leftSeq) ? leftSeq : 0)
      - (Number.isFinite(rightSeq) ? rightSeq : 0);
  });
}

function replayCanonicalConversation(
  sessionId: string,
  payload: unknown,
): {
  snapshot: AgentConversationSnapshot;
  timeline: ChatTimelineItem[];
  messages: ChatMessage[];
  hasEvents: boolean;
} {
  const events = parseCanonicalRuntimeEvents(payload);
  let snapshot = createConversationSnapshot(sessionId);
  for (const event of events) {
    snapshot = applyAgentRuntimeEvent(snapshot, event);
  }

  const timeline: ChatTimelineItem[] = [];
  const timelineIndexes = new Map<string, number>();
  const toolResultIds = new Map<string, string>();

  const upsertTimelineItem = (item: ChatTimelineItem) => {
    const existingIndex = timelineIndexes.get(item.id);
    if (existingIndex === undefined) {
      timelineIndexes.set(item.id, timeline.length);
      timeline.push(item);
      return;
    }
    const existing = timeline[existingIndex];
    timeline[existingIndex] = {
      ...existing,
      ...item,
      // The final assistant event settles the existing step node. It does not
      // create a new row or move the row after later tool/turn events.
      seq: existing.seq ?? item.seq,
      createdAt: existing.createdAt ?? item.createdAt,
    } as ChatTimelineItem;
  };

  const eventSeq = (event: AgentRuntimeEvent, index: number): number => (
    event.sessionSeq
      ?? (event.createdAt !== undefined ? event.createdAt : event.seq)
      ?? index + 1
  );

  const runScope = (event: AgentRuntimeEvent): string => (
    event.runId ? `${event.runId}:` : ''
  );

  const toolCallIdFor = (event: AgentRuntimeEvent): string => (
    String(
      event.data.call_id
        ?? event.data.tool_call_id
        ?? event.data.toolCallId
        ?? '',
    ).trim()
  );

  events.forEach((event, index) => {
    const data = event.data;
    const turn = Number(data.turn) || 0;
    const step = Number(data.step) || 0;
    const sessionSeq = eventSeq(event, index);
    const scope = runScope(event);
    if (event.type === 'user/message') {
      if (!isUserAuthoredSource(data.source ?? data.source_kind ?? data.sourceKind)) return;
      const explicitId = String(data.message_id ?? data.messageId ?? data.id ?? '').trim();
      const key = `${scope}user:${explicitId || `${turn}:${step}:${sessionSeq}`}`;
      const content = sanitizeChatDisplayText(data.content);
      if (!content.trim()) return;
      upsertTimelineItem({
        kind: 'message',
        id: key,
        role: 'user',
        content,
        createdAt: sessionSeq,
        seq: sessionSeq,
        runId: event.runId,
        turn,
        step,
        source: 'canonical',
        visibility: 'visible',
      });
      return;
    }

    if (event.type === 'assistant/chunk' || event.type === 'assistant/message') {
      const id = canonicalMessageId(event, 'assistant');
      const existingIndex = timelineIndexes.get(id);
      const previous = existingIndex === undefined ? null : timeline[existingIndex];
      const previousContent = previous?.kind === 'message' ? previous.content : '';
      const chunkContent = isCanonicalTextChunk(data)
        ? canonicalAssistantChunkText(data)
        : '';
      const finalContent = assistantTextFromEventData(data);
      const nextContent = event.type === 'assistant/chunk'
        ? `${previousContent}${chunkContent}`
        : finalContent || previousContent;
      const content = sanitizeAssistantDisplayText(nextContent);
      if (!content.trim() && event.type === 'assistant/message') return;
      upsertTimelineItem({
        kind: 'message',
        id,
        role: 'assistant',
        content,
        createdAt: event.type === 'assistant/message'
          ? sessionSeq
          : previous?.createdAt ?? sessionSeq,
        seq: event.type === 'assistant/message'
          ? sessionSeq
          : previous?.seq ?? sessionSeq,
        lastEventSeq: sessionSeq,
        runId: event.runId,
        turn,
        step,
        ...(event.type === 'assistant/message' ? { surfaceFinalized: true } : {}),
        source: 'canonical',
        visibility: 'visible',
      });
      return;
    }

    if (event.type === 'tool/result') {
      const callId = toolCallIdFor(event);
      const tool = String(data.tool || data.name || data.tool_name || '').trim();
      const result = data.result && typeof data.result === 'object'
        ? data.result as Record<string, unknown>
        : {};
      const requirement = normalizeRequirementInteraction(
        data.interaction ?? result.interaction,
      );
      const resources = normalizeResourceList(data.resources ?? result.resources);
      const content = buildToolResultTimelineContent(
        tool,
        data.summary,
        data.content ?? data.output_preview ?? result.output_preview ?? result.content,
        requirement.cardType,
        requirement.cardData,
        resources,
      );
      const key = `${scope}tool-result:${callId || `${tool}:${sessionSeq}`}`;
      const id = toolResultIds.get(key) ?? `canonical:${key}`;
      toolResultIds.set(key, id);
      upsertTimelineItem({
        kind: 'tool_result',
        id,
        toolCallId: callId || undefined,
        tool,
        content,
        detail: data.detail && typeof data.detail === 'object' && !Array.isArray(data.detail)
          ? data.detail as Record<string, unknown>
          : Object.keys(result).length > 0 ? result : undefined,
        summary: typeof data.summary === 'string' ? data.summary : undefined,
        ...requirement,
        resources,
        createdAt: sessionSeq,
        seq: sessionSeq,
        lastEventSeq: sessionSeq,
        runId: event.runId,
        turn,
        step,
        source: 'canonical',
        visibility: hasToolSurface(requirement.cardType, requirement.cardData, resources) ? 'visible' : 'internal',
      });
    }
  });

  const canonicalTimeline = timeline
    .filter((item) => (
      item.kind === 'message' || item.kind === 'tool_result'
    ) && item.content.trim().length > 0)
    .sort((left, right) => (
      (left.seq ?? left.createdAt) - (right.seq ?? right.createdAt)
    ));
  const canonicalMessages = canonicalTimeline
    .filter((item): item is ChatMessageTimelineItem => item.kind === 'message')
    .sort((left, right) => (left.seq ?? left.createdAt) - (right.seq ?? right.createdAt));

  return {
    snapshot,
    timeline: canonicalTimeline,
    messages: canonicalMessages.map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content,
      createdAt: item.createdAt,
    })),
    hasEvents: events.length > 0,
  };
}

function hasVisibleContent(value: unknown): boolean {
  return typeof value === 'string' ? value.trim().length > 0 : !!value;
}

function hasAuthenticatedSession(): boolean {
  const authCheck = (api as typeof api & {
    isAuthenticated?: () => boolean;
  }).isAuthenticated;
  return typeof authCheck === 'function'
    ? authCheck.call(api)
    : Boolean(api.getToken());
}

interface ChatState {
  messages: ChatMessage[];
  timeline: ChatTimelineItem[];
  isStreaming: boolean;
  streamingContent: string;
  streamingMessageId: string | null;
  activeRunId: string | null;
  activeRunSeq: number;
  /** Project used by the active or most recently completed run, not by the conversation. */
  activeRunProjectId: string | null;
  /** Human-readable runtime phase, separate from assistant message content. */
  activityStatus: string;
  error: string | null;
  abortController: AbortController | null;
  /** Reconnection state — non-null when attempting to reconnect */
  reconnecting: { attempt: number; maxAttempts: number | null } | null;

  /** Multi-session management */
  sessions: AgentSessionSnapshot[];
  sessionsLoaded: boolean;
  projectSessions: AgentSessionSnapshot[];
  projectSessionsLoadedFor: string | null;
  projectSessionsLoading: boolean;
  activeSessionId: string | null;
  activeAgentType: AgentType;
  lastLoadedHistoryKey: string | null;
  conversationSnapshots: Record<string, AgentConversationSnapshot>;
  historyPageMeta: Record<string, ChatHistoryPageMeta>;
  runtimeHistoryEvents: Record<string, RuntimeHistoryEvent[]>;
  historyLoadingOlder: boolean;
  getConversationSnapshot: (sessionId?: string | null) => AgentConversationSnapshot;
  setActiveAgentType: (agentType: AgentType) => void;
  switchAgent: (agentType: AgentType, projectId?: string) => Promise<string | null>;

  /** Callback invoked when the backend emits a canvas_action event */
  onCanvasAction: CanvasActionCallback | null;
  setOnCanvasAction: (cb: CanvasActionCallback | null) => void;
  /** Callback invoked when the backend emits a business_action event */
  onBusinessAction: CanvasActionCallback | null;
  setOnBusinessAction: (cb: CanvasActionCallback | null) => void;
  onRequirementCollection: RequirementCollectionCallback;
  setOnRequirementCollection: (cb: RequirementCollectionCallback) => void;

  send: (projectId: string, content: string, options?: ChatSendOptions) => Promise<boolean>;
  resumeRun: (projectId: string, sessionId: string, runId: string) => Promise<boolean>;
  /** Disconnect the browser subscription without stopping the durable run. */
  detachStream: () => void;
  abort: () => void;
  clear: (projectId: string) => Promise<void>;
  resetToWelcome: () => void;
  loadChatHistory: (sessionId?: string) => Promise<void>;
  loadOlderChatHistory: (sessionId: string) => Promise<boolean>;
  loadRuntimeState: (sessionId?: string) => Promise<boolean>;
  addChatMessage: (msg: ChatMessage) => void;
  addTimelineItem: (item: ChatTimelineItem) => void;
  updateTimelineItem: (id: string, patch: Partial<Extract<ChatTimelineItem, { kind: 'tool_call' }>>) => void;
  appendToTimelineItem: (id: string, content: string) => void;

  /** Session management actions */
  loadSessions: () => Promise<void>;
  loadAllSessions: () => Promise<void>;
  loadProjectSessions: (
    projectId: string,
    options?: { preferredSessionId?: string | null },
  ) => Promise<void>;
  createSession: (
    title?: string,
    agentType?: AgentType,
    projectId?: string,
  ) => Promise<string | null>;
  setActiveSession: (sessionId: string | null) => void;
  deleteSession: (sessionId: string) => Promise<void>;
  renameSession: (sessionId: string, title: string) => Promise<void>;
}

function buildToolResultTimelineContent(
  tool: string,
  summary: unknown,
  content: unknown,
  cardType?: string,
  cardData?: Record<string, unknown>,
  resources?: ResourceDescriptor[],
): string {
  const summaryText = typeof summary === 'string' ? summary.trim() : '';
  const contentText = toDisplayText(content).trim();
  const body = summaryText || contentText || (tool ? `已完成${tool}` : '已完成工具');
  const linkData = cardType && cardData
    ? normalizeLinkCard(cardType, cardData)
    : null;
  const marker = linkData
    ? `<!--CARD${JSON.stringify({ type: 'link', data: linkData })}-->`
    : '';
  const resourceMarkers = (resources || [])
    .map((resource) => normalizeLinkCard('link', resource))
    .filter((resource): resource is NonNullable<ReturnType<typeof normalizeLinkCard>> => Boolean(resource))
    .map((resource) => `<!--CARD${JSON.stringify({ type: 'link', data: resource })}-->`);
  const markers = [marker, ...resourceMarkers].filter(Boolean);
  return markers.length > 0 ? `${body}\n\n${markers.join('\n\n')}` : body;
}

function canonicalEventSeq(event: AgentRuntimeEvent, fallback: number): number {
  return event.sessionSeq ?? event.seq ?? event.createdAt ?? fallback;
}

function canonicalEventScope(event: AgentRuntimeEvent): string {
  return event.runId ? `${event.runId}:` : '';
}

function canonicalAssistantChunkType(data: Record<string, unknown>): string {
  const chunk = data.chunk;
  return chunk && typeof chunk === 'object' && !Array.isArray(chunk)
    ? String((chunk as Record<string, unknown>).type || '').toLowerCase()
    : '';
}

function canonicalAssistantChunkText(data: Record<string, unknown>): string {
  const chunk = data.chunk;
  if (chunk && typeof chunk === 'object' && !Array.isArray(chunk)) {
    const value = (chunk as Record<string, unknown>).text
      ?? (chunk as Record<string, unknown>).content;
    if (typeof value === 'string') return value;
  }
  return String(data.delta ?? data.text ?? data.content ?? '');
}

function isCanonicalTextChunk(data: Record<string, unknown>): boolean {
  const type = canonicalAssistantChunkType(data);
  return !type || type === 'text-delta' || type === 'text';
}

function canonicalExplicitMessageId(event: AgentRuntimeEvent): string {
  const data = event.data;
  const nested = data.message;
  const nestedId = nested && typeof nested === 'object' && !Array.isArray(nested)
    ? (nested as Record<string, unknown>).id
    : undefined;
  const explicit = String(
    data.message_id
      ?? data.messageId
      ?? data.id
      ?? nestedId
      ?? '',
  ).trim();
  return explicit;
}

function canonicalMessageId(
  event: AgentRuntimeEvent,
  role: 'user' | 'assistant',
): string {
  const data = event.data;
  const explicit = canonicalExplicitMessageId(event);
  const turn = Number(data.turn) || 0;
  const step = Number(data.step) || 0;
  const scope = canonicalEventScope(event);
  // dsh keeps one assistant node for one run-local step. Chunks and the
  // committed assistant/message update that node instead of creating a new
  // node when a tool result happens to arrive in between them.
  if (role === 'assistant') {
    return `canonical:${scope}assistant:${turn}:${step}`;
  }
  return `canonical:${scope}${role}:${explicit || `${turn}:${step}`}`;
}

/**
 * Incrementally project the DSH-style surface events used by the live chat.
 * Chunks and tool calls remain runtime-only; only surface events cross into
 * the rendered timeline. Replaying the same event updates the same stable id.
 */
function projectCanonicalTimelineEvent(
  current: ChatTimelineItem[],
  event: AgentRuntimeEvent,
  fallbackSeq: number,
  legacyDraftId?: string | null,
): ChatTimelineItem[] {
  const seq = canonicalEventSeq(event, fallbackSeq);
  const data = event.data;

  if (event.type === 'user/message') {
    if (!isUserAuthoredSource(data.source ?? data.source_kind ?? data.sourceKind)) {
      return current;
    }
    const content = sanitizeChatDisplayText(data.content);
    if (!content.trim()) return current;
    const id = canonicalMessageId(event, 'user');
    const optimistic = current.find(
      (item) => item.kind === 'message'
        && item.role === 'user'
        && isOptimisticUserMessage(item)
        && item.content === content,
    );
    const next = current.map((item) => (
      optimistic && item.id === optimistic.id
        ? {
            ...item,
            id,
            content,
            createdAt: item.createdAt || seq,
            seq,
            runId: event.runId,
            turn: Number(data.turn) || 0,
            step: Number(data.step) || 0,
            source: 'canonical' as const,
          }
        : item
    ));
    if (next.some((item) => item.id === id)) return sortTimelineItems(next);
    return sortTimelineItems([
      ...next,
      {
        kind: 'message',
        id,
        role: 'user',
        content,
        createdAt: seq,
        seq,
        runId: event.runId,
        turn: Number(data.turn) || 0,
        step: Number(data.step) || 0,
        source: 'canonical',
        visibility: 'visible',
      },
    ]);
  }

  if (event.type === 'assistant/chunk' || event.type === 'assistant/message') {
    const id = canonicalMessageId(event, 'assistant');
    const canonicalIndex = current.findIndex(
      (item) => item.kind === 'message' && item.role === 'assistant' && item.id === id,
    );
    // A legacy alias can arrive before the canonical event. Reuse the live
    // draft instead of leaving both projections in the visible timeline.
    const legacyDraftIndex = canonicalIndex < 0 && legacyDraftId
      ? current.findIndex(
          (item) => item.kind === 'message'
            && item.role === 'assistant'
            && item.id === legacyDraftId
            && item.source !== 'canonical',
        )
      : -1;
    const existingIndex = canonicalIndex >= 0 ? canonicalIndex : legacyDraftIndex;
    const existing = existingIndex >= 0 ? current[existingIndex] : undefined;
    const previousContent = existing?.kind === 'message' ? existing.content : '';
    const delta = event.type === 'assistant/chunk' && isCanonicalTextChunk(data)
      ? canonicalAssistantChunkText(data)
      : '';
    const finalContent = assistantTextFromEventData(data);
    const eventSeq = canonicalEventSeq(event, fallbackSeq);
    const lastEventSeq = existing?.kind === 'message' ? existing.lastEventSeq : undefined;
    if (
      existing?.kind === 'message'
      && event.type === 'assistant/chunk'
      && (
        existing.surfaceFinalized === true
        || (lastEventSeq !== undefined && eventSeq <= lastEventSeq)
      )
    ) {
      return current;
    }
    if (
      existing?.kind === 'message'
      && event.type === 'assistant/message'
      && lastEventSeq !== undefined
      && eventSeq < lastEventSeq
    ) {
      return current;
    }
    const nextContent = event.type === 'assistant/chunk'
      ? `${previousContent}${delta}`
      : finalContent || previousContent;
    const content = sanitizeAssistantDisplayText(nextContent);
    if (!content.trim() && event.type === 'assistant/message') return current;

    const item: ChatMessageTimelineItem = {
      kind: 'message',
      id,
      role: 'assistant',
      content,
      // Chunks and assistant/message are one DSH-style step node. Settlement
      // updates its content in place and must preserve its first position.
      createdAt: existing?.createdAt ?? eventSeq,
      seq: existing?.seq ?? eventSeq,
      lastEventSeq: eventSeq,
      runId: event.runId,
      turn: Number(data.turn) || 0,
      step: Number(data.step) || 0,
      ...(event.type === 'assistant/message' ? { surfaceFinalized: true } : {}),
      ...(event.type === 'assistant/message'
        && String(data.status || '').toLowerCase() === 'aborted'
        ? { partial: true }
        : {}),
      source: 'canonical',
      visibility: 'visible',
    };
    if (existingIndex >= 0) {
      const next = [...current];
      next[existingIndex] = { ...existing, ...item };
      return sortTimelineItems(next);
    }
    return sortTimelineItems([...current, item]);
  }

  if (event.type === 'tool/result') {
    const result = data.result && typeof data.result === 'object' && !Array.isArray(data.result)
      ? data.result as Record<string, unknown>
      : {};
    const tool = String(data.tool || data.name || data.tool_name || '').trim();
    const callId = String(
      data.call_id
        ?? data.tool_call_id
        ?? data.toolCallId
        ?? '',
    ).trim();
    const requirement = normalizeRequirementInteraction(
      data.interaction ?? result.interaction,
    );
    const resources = normalizeResourceList(data.resources ?? result.resources);
    const content = buildToolResultTimelineContent(
      tool,
      data.summary,
      data.content ?? data.output_preview ?? result.output_preview ?? result.content,
      requirement.cardType,
      requirement.cardData,
      resources,
    );
    if (!content.trim()) return current;
    const id = `canonical:${event.runId ? `${event.runId}:` : ''}tool-result:${callId || `${tool}:${seq}`}`;
    const item: ChatTimelineItem = {
      kind: 'tool_result',
      id,
      toolCallId: callId || undefined,
      tool,
      content,
      detail: data.detail && typeof data.detail === 'object' && !Array.isArray(data.detail)
        ? data.detail as Record<string, unknown>
        : Object.keys(result).length > 0 ? result : undefined,
      summary: typeof data.summary === 'string' ? data.summary : undefined,
      ...requirement,
      resources,
      createdAt: seq,
      seq,
      lastEventSeq: seq,
      runId: event.runId,
      turn: Number(data.turn) || 0,
      step: Number(data.step) || 0,
      source: 'canonical',
      visibility: hasToolSurface(requirement.cardType, requirement.cardData, resources) ? 'visible' : 'internal',
    };
    const existingIndex = current.findIndex(
      (candidate) => candidate.kind === 'tool_result'
        && (
          candidate.id === id
          || (callId && candidate.toolCallId === callId)
        ),
    );
    if (existingIndex >= 0) {
      const existing = current[existingIndex];
      if (
        existing.lastEventSeq !== undefined
        && seq <= existing.lastEventSeq
      ) {
        return current;
      }
      const next = [...current];
      next[existingIndex] = {
        ...next[existingIndex],
        ...item,
        seq: next[existingIndex].seq ?? item.seq,
        createdAt: next[existingIndex].createdAt ?? item.createdAt,
      } as ChatTimelineItem;
      return sortTimelineItems(next);
    }
    return sortTimelineItems([...current, item]);
  }

  return current;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      messages: [],
      timeline: makeEmptyTimeline(),
  isStreaming: false,
  streamingContent: '',
  streamingMessageId: null,
  activeRunId: null,
  activeRunSeq: 0,
  activeRunProjectId: null,
  activityStatus: '',
  error: null,
  abortController: null,
      reconnecting: null,
      sessions: [],
      sessionsLoaded: false,
      projectSessions: [],
      projectSessionsLoadedFor: null,
      projectSessionsLoading: false,
      activeSessionId: null,
      activeAgentType: 'comic',
      lastLoadedHistoryKey: null,
      conversationSnapshots: {},
      historyPageMeta: {},
      runtimeHistoryEvents: {},
      historyLoadingOlder: false,
      getConversationSnapshot: (sessionId) => {
        const id = sessionId
          || get().activeSessionId
          || 'unselected';
    return get().conversationSnapshots[id] ?? createConversationSnapshot(id);
  },
  onCanvasAction: null,
  onBusinessAction: null,
  onRequirementCollection: null,

  setOnCanvasAction: (cb) => set({ onCanvasAction: cb }),
  setOnBusinessAction: (cb) => set({ onBusinessAction: cb }),
  setOnRequirementCollection: (cb) => set({ onRequirementCollection: cb }),

  loadRuntimeState: async (requestedSessionId?: string) => {
    const requestSeq = ++loadRuntimeStateSeq;
    const sessionId = requestedSessionId ?? get().activeSessionId ?? undefined;
    if (!hasAuthenticatedSession()) {
      clearRuntimePollTimer();
      set({
        messages: [],
        timeline: [],
        activeRunProjectId: null,
        activeSessionId: null,
        isStreaming: false,
        streamingContent: '',
        streamingMessageId: null,
        activeRunId: null,
        activeRunSeq: 0,
        activityStatus: '',
        reconnecting: null,
        abortController: null,
        lastLoadedHistoryKey: null,
        sessions: [],
        sessionsLoaded: false,
        projectSessions: [],
        projectSessionsLoadedFor: null,
        projectSessionsLoading: false,
        conversationSnapshots: {},
      });
      return false;
    }
    if (!sessionId) {
      clearRuntimePollTimer();
      set({
        activeRunProjectId: null,
        isStreaming: false,
        streamingContent: '',
        streamingMessageId: null,
        activeRunId: null,
        activeRunSeq: 0,
        activityStatus: '',
        reconnecting: null,
        abortController: null,
      });
      return false;
    }

    let res;
    try {
      res = await api.listAllAgentSessions();
    } catch {
      const currentState = get();
      const canPreserveRuntime = (
        sendInFlightGeneration === null
        && currentState.activeSessionId === sessionId
        && (currentState.isStreaming || Boolean(currentState.activeRunId))
      );
      if (!canPreserveRuntime) throw new Error('无法读取会话运行状态');

      set({
        isStreaming: true,
        activityStatus: currentState.activityStatus || 'AI 正在处理...',
        reconnecting: currentState.reconnecting,
      });
      clearRuntimePollTimer();
      runtimePollTimer = setTimeout(() => {
        void get().loadRuntimeState(sessionId);
      }, CHAT_RUNTIME_POLL_INTERVAL_MS);
      return true;
    }
    if (requestSeq !== loadRuntimeStateSeq) return false;
    if (res.code !== 0) {
      const currentState = get();
      const canPreserveRuntime = (
        sendInFlightGeneration === null
        && currentState.activeSessionId === sessionId
        && (currentState.isStreaming || Boolean(currentState.activeRunId))
      );
      if (canPreserveRuntime) {
        set({
          isStreaming: true,
          activityStatus: currentState.activityStatus || 'AI 正在处理...',
          reconnecting: currentState.reconnecting,
        });
        clearRuntimePollTimer();
        runtimePollTimer = setTimeout(() => {
          void get().loadRuntimeState(sessionId);
        }, CHAT_RUNTIME_POLL_INTERVAL_MS);
        return true;
      }
    }
    const sessions = res.code === 0 ? parseAgentSessions(res.data) : [];
    if (res.code === 0) {
      set({ sessions: sortAgentSessions(sessions), sessionsLoaded: true });
    }
    const currentState = get();
    const reportedSession = sessions.find((session) => (
      session.id === sessionId
      && (session.currentRunId ?? session.current_run_id) === currentState.activeRunId
    ));
    const reportedRunStatus = reportedSession?.current_run?.status;
    const canPreserveKnownRun = (
      sendInFlightGeneration === null
      && Boolean(currentState.activeRunId)
      && currentState.activeSessionId === sessionId
      && (
        // A matching run must be explicitly active. Missing or unknown
        // status means the backend has no durable run we can resume.
        isActiveRunStatus(reportedRunStatus)
        // Keep the existing short-lived recovery path for an entirely empty
        // session response, which can happen while the list is refreshing.
        || (!reportedSession && sessions.length === 0)
      )
    );
    const activeSession = sessions.find((session) => (
      session.id === sessionId && isSessionRuntimeActive(session)
    )) ?? null;

    if (activeSession) {
      const activeRunId = activeSession.currentRunId ?? activeSession.current_run_id ?? null;
      const runProjectId = String(activeSession.current_run?.project_id || '').trim();
      set({
        activeRunProjectId: runProjectId || (
          currentState.activeSessionId === sessionId
            ? currentState.activeRunProjectId
            : null
        ),
        activeSessionId: activeSession.id ?? get().activeSessionId,
        activeAgentType: getSessionAgentType(activeSession),
        isStreaming: true,
        streamingContent: '',
        streamingMessageId: null,
        activeRunId,
        activeRunSeq: Number(
          activeSession.current_run?.lastEventSeq
            ?? activeSession.current_run?.last_event_seq
            ?? 0,
        ) || 0,
        activityStatus: 'AI 正在处理...',
        error: null,
        reconnecting: null,
        abortController: null,
      });

      clearRuntimePollTimer();
      runtimePollTimer = setTimeout(() => {
        void get().loadRuntimeState(sessionId);
      }, CHAT_RUNTIME_POLL_INTERVAL_MS);
      return true;
    }

    if (canPreserveKnownRun) {
      set({
        isStreaming: true,
        activityStatus: currentState.activityStatus || 'AI 正在处理...',
        reconnecting: currentState.reconnecting,
      });
      clearRuntimePollTimer();
      runtimePollTimer = setTimeout(() => {
        void get().loadRuntimeState(sessionId);
      }, CHAT_RUNTIME_POLL_INTERVAL_MS);
      return true;
    }

    clearRuntimePollTimer();
    set({
      isStreaming: false,
      streamingContent: '',
      streamingMessageId: null,
      activeRunId: null,
      activeRunSeq: 0,
      activeRunProjectId: currentState.activeSessionId === sessionId
        ? currentState.activeRunProjectId
        : null,
      activityStatus: '',
      error: res.code === 4001 ? '登录已失效，请重新登录后继续' : get().error,
      reconnecting: null,
      abortController: null,
    });
    return false;
  },

  loadChatHistory: async (sessionId?: string) => {
    const seq = ++loadChatHistorySeq;
    if (!hasAuthenticatedSession()) {
      set({
        messages: [],
        timeline: [],
        isStreaming: false,
        streamingContent: '',
        streamingMessageId: null,
        activeRunId: null,
        activeRunSeq: 0,
        activeRunProjectId: null,
        activeSessionId: null,
        activityStatus: '',
        reconnecting: null,
        abortController: null,
        lastLoadedHistoryKey: null,
        conversationSnapshots: {},
        historyPageMeta: {},
        runtimeHistoryEvents: {},
        historyLoadingOlder: false,
      });
      return;
    }
    const historyKey = sessionId ?? 'unselected';
    const stateBeforeLoad = get();
    const preserveOptimisticState = stateBeforeLoad.activeSessionId === sessionId;
    const optimisticMessagesBeforeLoad = preserveOptimisticState
      ? stateBeforeLoad.messages.filter(isOptimisticUserMessage)
      : [];
    const optimisticTimelineBeforeLoad = preserveOptimisticState
      ? stateBeforeLoad.timeline.filter(isOptimisticUserMessage)
      : [];
    const runtimeRes = sessionId
      ? await api.getUserSessionRuntimeEvents(
        sessionId,
        true,
        { limit: CHAT_HISTORY_PAGE_SIZE, surface: 'visible' },
      )
        .catch(() => ({ code: 1, data: null }))
      : { code: 1, data: null };
    const runtimePage = runtimeHistoryPage(runtimeRes?.data);
    const canonicalEvents = runtimeRes?.code === 0 ? runtimePage.events : [];
    const replay = sessionId && runtimeRes?.code === 0
      ? replayCanonicalConversation(sessionId, runtimeRes.data)
      : null;
    const hasRenderableCanonicalHistory = Boolean(
      replay?.hasEvents && replay.timeline.length > 0,
    );
    // Canonical history is the primary visible transcript. The legacy history
    // still carries structured card payloads for older runs, so load it as a
    // projection source even when the canonical page is renderable.
    const res = sessionId
      ? await api.getUserSessionHistory(sessionId)
      : { code: 0, data: [] };
    // 如果在此期间有更新请求，丢弃本次结果
    if (seq !== loadChatHistorySeq) return;
    hydrateHistoricalCards(sessionId, res.code === 0 ? res.data : null);
    const legacyTimeline = res.code === 0 && res.data
      ? [...res.data]
        .map((item: any, index: number) => {
          const createdAtRaw = item.createdAt ?? item.created_at ?? item.timestamp;
          const createdAt = createdAtRaw ? new Date(createdAtRaw).getTime() : Date.now();
          const base = {
            id: item.id ?? `${item.kind ?? 'message'}_${index + 1}`,
            createdAt,
            seq: typeof item.seq === 'number' ? item.seq : index + 1,
            source: 'legacy' as const,
          };
          if (item.kind === 'tool_call') {
            return {
              kind: 'tool_call',
              ...base,
              tool: item.tool,
              args: item.args,
              summary: item.summary,
              visibility: 'internal' as const,
            } satisfies ChatTimelineItem;
          }
          if (item.kind === 'tool_result') {
            const requirement = normalizeRequirementInteraction(item.interaction);
            const resources = normalizeResourceList(item.resources);
            return {
              kind: 'tool_result',
              ...base,
              tool: item.tool,
              content: buildToolResultTimelineContent(
                item.tool,
                item.summary,
                item.content,
                requirement.cardType,
                requirement.cardData,
                resources,
              ),
              detail: item.detail,
              summary: item.summary,
              ...requirement,
              resources,
              visibility: hasToolSurface(requirement.cardType, requirement.cardData, resources) ? 'visible' : 'internal',
            } satisfies ChatTimelineItem;
          }
          if (item.role !== 'user' && item.role !== 'assistant') return null;
          if (item.role === 'user' && !isUserAuthoredSource(item.source ?? item.source_kind ?? item.sourceKind)) {
            return null;
          }
          const content = item.role === 'assistant'
            ? sanitizeAssistantDisplayText(item.content)
            : sanitizeChatDisplayText(item.content);
          if (!content) return null;
          return {
            kind: 'message',
            ...base,
            role: item.role,
            content,
            steps: item.steps,
            visibility: 'visible' as const,
          } satisfies ChatTimelineItem;
        })
        .filter(Boolean)
        .sort((a: any, b: any) => {
          const aSeq = typeof a.seq === 'number' ? a.seq : null;
          const bSeq = typeof b.seq === 'number' ? b.seq : null;
          if (aSeq !== null && bSeq !== null && aSeq !== bSeq) {
            return aSeq - bSeq;
          }
          if (a.createdAt !== b.createdAt) {
            return a.createdAt - b.createdAt;
          }
          return 0;
        }) as ChatTimelineItem[]
      : [];
    // A page can contain runtime-only or incomplete events without producing
    // anything renderable, such as tool-call token deltas. Keep the legacy
    // fallback available instead of replacing a real history response with an
    // empty timeline.
    const useCanonicalHistory = hasRenderableCanonicalHistory;
    const historyState = sessionId
      ? {
          historyPageMeta: {
            ...get().historyPageMeta,
            [historyKey]: {
              hasMore: useCanonicalHistory && runtimeRes?.code === 0
                ? runtimePage.hasMore
                : false,
              nextCursor: useCanonicalHistory && runtimeRes?.code === 0
                ? runtimePage.nextCursor
                : null,
            },
          },
          runtimeHistoryEvents: {
            ...get().runtimeHistoryEvents,
            [historyKey]: useCanonicalHistory ? canonicalEvents : [],
          },
        }
      : {};
    let timeline = useCanonicalHistory
      ? replay!.timeline
      : legacyTimeline;
    let messages: ChatMessage[] = useCanonicalHistory
      ? replay!.messages
      : timeline
        .filter((item): item is Extract<ChatTimelineItem, { kind: 'message' }> => item.kind === 'message')
        .map((item) => ({
          id: item.id,
          role: item.role,
          content: item.content,
          createdAt: item.createdAt,
        }));

    // History can resolve while a newly sent message is still being persisted.
    // Keep optimistic user messages in that window instead of replacing them
    // with an empty or stale server snapshot.
    const currentState = get();
    if (
      currentState.activeSessionId === sessionId
    ) {
      const optimisticMessages = [
        ...optimisticMessagesBeforeLoad,
        ...currentState.messages.filter(isOptimisticUserMessage),
      ];
      const optimisticTimeline = [
        ...optimisticTimelineBeforeLoad,
        ...currentState.timeline.filter(isOptimisticUserMessage),
      ];
      const missingMessages = optimisticMessages.filter((candidate) => (
        !messages.some((item) => (
          sameHistoryUserMessage(item, candidate)
        ))
      ));
      const missingTimeline = optimisticTimeline.filter((candidate) => (
        !timeline.some((item) => (
          item.kind === 'message' && sameHistoryUserMessage(item, candidate)
        ))
      ));
      if (missingMessages.length > 0) {
        messages = [...messages, ...missingMessages];
      }
      if (missingTimeline.length > 0) {
        timeline = sortTimelineItems([...timeline, ...missingTimeline]);
      }
    }

    if ((res.code !== 0 || !res.data) && !useCanonicalHistory) {
      if (seq !== loadChatHistorySeq) return;
      const currentState = get();
      if (
        currentState.activeSessionId === sessionId
        && (currentState.messages.length > 0 || currentState.timeline.length > 0)
      ) {
        return;
      }
      set({
        // A history request can fail while a newly sent user message is
        // already visible locally. Keep the merged optimistic state instead
        // of clearing the conversation in the error fallback.
        messages,
        timeline,
        ...(replay ? {
          conversationSnapshots: {
            ...get().conversationSnapshots,
            [sessionId as string]: replay.snapshot,
          },
        } : {}),
        ...historyState,
      });
      return;
    }

    if (timeline.length === 0) {
      if (seq !== loadChatHistorySeq) return;
      const currentState = get();
      if (
        currentState.activeSessionId === sessionId
        && (currentState.messages.length > 0 || currentState.timeline.length > 0)
      ) {
        return;
      }
      set({
        messages: [],
        timeline: [],
        ...(replay ? {
          conversationSnapshots: {
            ...get().conversationSnapshots,
            [sessionId as string]: replay.snapshot,
          },
        } : {}),
        ...historyState,
        lastLoadedHistoryKey: historyKey,
      });
      return;
    }

    if (seq !== loadChatHistorySeq) return;
    set({
      messages,
      timeline,
      ...(replay ? {
        conversationSnapshots: {
          ...get().conversationSnapshots,
          [sessionId as string]: replay.snapshot,
        },
      } : {}),
      ...historyState,
      lastLoadedHistoryKey: historyKey,
    });
  },

  loadOlderChatHistory: async (sessionId: string) => {
    if (
      !sessionId
      || !hasAuthenticatedSession()
      || get().isStreaming
      || get().historyLoadingOlder
    ) {
      return false;
    }
    const historyKey = sessionId;
    const meta = get().historyPageMeta[historyKey];
    if (!meta?.hasMore || meta.nextCursor == null) return false;

    set({ historyLoadingOlder: true });
    try {
      let response;
      try {
        response = await api.getUserSessionRuntimeEvents(
          sessionId,
          true,
          {
            limit: CHAT_HISTORY_PAGE_SIZE,
            before: meta.nextCursor,
            surface: 'visible',
          },
        );
      } catch {
        return false;
      }
      if (response.code !== 0) return false;
      const page = runtimeHistoryPage(response.data);
      if (page.events.length === 0) {
        set(state => ({
          historyPageMeta: {
            ...state.historyPageMeta,
            [historyKey]: { hasMore: false, nextCursor: null },
          },
        }));
        return false;
      }

      const mergedEvents = mergeRuntimeHistoryEvents(
        get().runtimeHistoryEvents[historyKey] ?? [],
        page.events,
      );
      const replay = replayCanonicalConversation(sessionId, { events: mergedEvents });
      let timeline = replay.timeline;
      let messages = replay.messages;
      const currentState = get();
      const optimisticMessages = currentState.messages.filter(isOptimisticUserMessage);
      const optimisticTimeline = currentState.timeline.filter(isOptimisticUserMessage);
      const missingMessages = optimisticMessages.filter((candidate) => (
        !messages.some((item) => sameHistoryUserMessage(item, candidate))
      ));
      const missingTimeline = optimisticTimeline.filter((candidate) => (
        !timeline.some((item) => (
          item.kind === 'message' && sameHistoryUserMessage(item, candidate)
        ))
      ));
      if (missingMessages.length > 0) messages = [...messages, ...missingMessages];
      if (missingTimeline.length > 0) {
        timeline = sortTimelineItems([...timeline, ...missingTimeline]);
      }

      set(state => ({
        messages,
        timeline,
        conversationSnapshots: {
          ...state.conversationSnapshots,
          [sessionId]: replay.snapshot,
        },
        historyPageMeta: {
          ...state.historyPageMeta,
          [historyKey]: {
            hasMore: page.hasMore,
            nextCursor: page.nextCursor,
          },
        },
        runtimeHistoryEvents: {
          ...state.runtimeHistoryEvents,
          [historyKey]: mergedEvents,
        },
      }));
      return true;
    } finally {
      set({ historyLoadingOlder: false });
    }
  },

  addChatMessage: (msg: ChatMessage) => {
    if (msg.role === 'assistant' && !hasVisibleContent(msg.content)) {
      return;
    }
      const timelineItem: ChatMessageTimelineItem = {
      kind: 'message',
      id: msg.id,
      role: msg.role,
      content: msg.content,
      createdAt: msg.createdAt ?? Date.now(),
      mentions: msg.mentions,
      steps: msg.steps,
      seq: getNextTimelineSeq(get().timeline),
      visibility: 'visible',
    };
    set(state => ({
      messages: [...state.messages, msg],
      timeline: sortTimelineItems([...state.timeline, timelineItem]),
    }));
  },

  addTimelineItem: (item) => {
    set(state => ({ timeline: sortTimelineItems([...state.timeline, item]) }));
  },

  updateTimelineItem: (id, patch) => {
    set(state => ({
      timeline: state.timeline.map((item) => {
        if (item.kind === 'tool_call' && item.id === id) {
          return { ...item, ...patch };
        }
        return item;
      }),
    }));
  },

  appendToTimelineItem: (id: string, content: string) => {
    if (!hasVisibleContent(content)) {
      return;
    }
    set(state => {
      const target = state.timeline.find(item => item.id === id);
      if (!target || !('content' in target)) return state;
      const nextContent = `${target.content}${content}`;
      const timeline = state.timeline.map(item => (
        item.id === id && 'content' in item
          ? { ...item, content: nextContent }
          : item
      ));
      const messages = state.messages.map(message => (
        message.id === id
          ? { ...message, content: nextContent }
          : message
      ));
      return { messages, timeline: sortTimelineItems(timeline) };
    });
  },

  send: async (projectId, content, options?: ChatSendOptions) => {
    if (!hasAuthenticatedSession()) {
      set({ error: '请登录' });
      return false;
    }
    const isResume = Boolean(options?.resumeRunId);
    if ((!isResume && get().isStreaming) || sendInFlightGeneration !== null) {
      set({ error: null });
      return false;
    }

    const streamGeneration = ++chatStreamGeneration;
    sendInFlightGeneration = streamGeneration;
    let optimisticUserMessageId: string | null = null;

    try {
      if (!projectId) {
        set({ error: '请选择项目' });
        releaseSendLock(streamGeneration);
        return false;
      }
      const requestedSessionId = options?.sessionId || get().activeSessionId;
      const currentState = get();
      const requestedSession = [
        ...currentState.projectSessions,
        ...currentState.sessions,
      ].find((session) => session.id === requestedSessionId);
      const requestedSessionBelongsToProject = Boolean(
        requestedSessionId
        && (
          isResume
          || (
            currentState.projectSessionsLoadedFor === projectId
            && currentState.projectSessions.some((session) => session.id === requestedSessionId)
          )
          || getSessionProjectId(requestedSession) === projectId
        ),
      );
      const sessionId = requestedSessionBelongsToProject
        ? requestedSessionId
        : await get().createSession(
            '新会话',
            options?.agentType ?? get().activeAgentType,
            projectId,
          );
      if (!sessionId) {
        set({ error: '会话创建失败，请重试' });
        releaseSendLock(streamGeneration);
        return false;
      }
      optimisticUserMessageId = !isResume
        ? `optimistic_user_${crypto.randomUUID()}`
        : null;

      if (!isResume) {
        const userMsg: ChatMessage = {
          id: optimisticUserMessageId as string,
          role: 'user',
          content,
          createdAt: Date.now(),
        };
        const userTimelineItem: ChatMessageTimelineItem = {
          kind: 'message',
          id: userMsg.id,
          role: userMsg.role,
          content: userMsg.content,
          createdAt: userMsg.createdAt ?? Date.now(),
          // Reserve the first local position of this run. Without a
          // sequence, later legacy tool events sort ahead by timestamp.
          seq: getNextTimelineSeq(get().timeline),
          source: 'local',
          visibility: 'visible',
        };
        set((state) => ({
          activeRunProjectId: projectId,
          activeSessionId: sessionId,
          isStreaming: true,
          streamingContent: '',
          streamingMessageId: null,
          activityStatus: '正在检查会话...',
          error: null,
          reconnecting: null,
          messages: [...state.messages, userMsg],
          timeline: sortTimelineItems([...state.timeline, userTimelineItem]),
        }));
      }

      const removeOptimisticUserMessage = () => {
        if (!optimisticUserMessageId) return;
        set((state) => {
          const messages = state.messages.filter((message) => message.id !== optimisticUserMessageId);
          const timeline = state.timeline.filter((item) => item.id !== optimisticUserMessageId);
          return messages.length === state.messages.length && timeline.length === state.timeline.length
            ? state
            : { messages, timeline };
        });
      };

      const active = isResume
        ? false
        : await get().loadRuntimeState(sessionId);
      if (streamGeneration !== chatStreamGeneration) {
        removeOptimisticUserMessage();
        releaseSendLock(streamGeneration);
        return false;
      }
      if (!isResume && (
        active
        || (get().isStreaming && get().activeRunId !== null)
      )) {
        removeOptimisticUserMessage();
        releaseSendLock(streamGeneration);
        set({ error: null });
        return false;
      }

      const streamAgentType = options?.agentType ?? get().activeAgentType;
      const isCurrentStream = () => (
        streamGeneration === chatStreamGeneration
        && get().activeRunProjectId === projectId
        && get().activeSessionId === sessionId
      );
      const updateActiveRunId = (runId?: string) => {
        if (!runId || get().activeRunId === runId) return;
        set({ activeRunId: runId });
      };
      const controller = new AbortController();

      if (isResume) {
        clearRuntimePollTimer();
      }

      set({
        activeRunProjectId: projectId,
        isStreaming: true,
        streamingContent: '',
        streamingMessageId: null,
        activeRunId: options?.resumeRunId ?? null,
        activeRunSeq: options?.resumeRunId
          ? Math.max(0, options.afterSeq ?? 0)
          : 0,
        activeSessionId: sessionId,
        activityStatus: '正在连接 AI...',
        error: null,
        abortController: controller,
        reconnecting: null,
      });

      void (async () => {
        let fullContent = '';
        let steps: ToolCallStep[] = [];
        let assistantDraftId: string | null = null;
        let completedNormally = false;
        let canonicalStreamSeen = false;
        let latestRunSeq = get().activeRunSeq;
        let finalizeAssistantDraft: (content: string) => void = () => {};
        let canonicalFlushTimer: ReturnType<typeof setTimeout> | null = null;
        let canonicalFlushFrame: number | null = null;
        // A resumed stream is already the one allowed automatic recovery
        // attempt for this user request. Do not create a reconnect loop.
        let transportRecoveryCount = options?.resumeRunId ? 1 : 0;
        let resumeAfterTransportFailure = false;
        let resumableRunId: string | null = null;
        let pendingCanonicalEvents: Array<{
          sessionId: string;
          event: AgentRuntimeEvent;
          fallbackSeq: number;
        }> = [];
        let pendingStreamingContent: string | null = null;
        let pendingActivityStatus: string | null = null;
        let pendingReconnectReset = false;
        let pendingActiveRunSeq: number | null = null;

        // Canonical streams can emit many events per frame. Apply them in one
        // store update so React does not synchronously re-render for every
        // token/tool event.
        const flushPendingRuntimeUpdates = () => {
          if (!isCurrentStream()) {
            pendingCanonicalEvents = [];
            pendingStreamingContent = null;
            pendingActivityStatus = null;
            pendingReconnectReset = false;
            pendingActiveRunSeq = null;
            return;
          }
          if (canonicalFlushTimer !== null) {
            clearTimeout(canonicalFlushTimer);
            canonicalFlushTimer = null;
          }
          if (canonicalFlushFrame !== null) {
            if (
              typeof window !== 'undefined'
              && typeof window.cancelAnimationFrame === 'function'
            ) {
              window.cancelAnimationFrame(canonicalFlushFrame);
            }
            canonicalFlushFrame = null;
          }

          const events = pendingCanonicalEvents;
          const nextStreamingContent = pendingStreamingContent;
          const nextActivityStatus = pendingActivityStatus;
          const shouldResetReconnect = pendingReconnectReset;
          const nextActiveRunSeq = pendingActiveRunSeq;
          pendingCanonicalEvents = [];
          pendingStreamingContent = null;
          pendingActivityStatus = null;
          pendingReconnectReset = false;
          pendingActiveRunSeq = null;

          if (
            events.length === 0
            && nextStreamingContent === null
            && nextActivityStatus === null
            && !shouldResetReconnect
            && nextActiveRunSeq === null
          ) {
            return;
          }

          set((state) => {
            let timeline = state.timeline;
            const conversationSnapshots = { ...state.conversationSnapshots };
            let fallbackSessionSeq = getNextTimelineSeq(timeline);

            for (const pending of events) {
              // Older API workers may omit the durable session cursor from a
              // live event. Never use that run-local seq against history:
              // synthesize a monotonic session position for this batch.
              const event = pending.event.sessionSeq === undefined
                ? {
                    ...pending.event,
                    sessionSeq: fallbackSessionSeq,
                  }
                : pending.event;
              fallbackSessionSeq = Math.max(
                fallbackSessionSeq,
                canonicalEventSeq(event, fallbackSessionSeq) + 1,
              );
              const previous = conversationSnapshots[pending.sessionId]
                ?? createConversationSnapshot(pending.sessionId);
              const next = applyAgentRuntimeEvent(previous, event);
              conversationSnapshots[pending.sessionId] = next;
              timeline = projectCanonicalTimelineEvent(
                timeline,
                event,
                fallbackSessionSeq,
                state.streamingMessageId,
              );
            }

            const messages = events.length > 0
              ? timeline
                .filter((item): item is ChatMessageTimelineItem => item.kind === 'message')
                .map((item) => ({
                  id: item.id,
                  role: item.role,
                  content: item.content,
                  createdAt: item.createdAt,
                }))
              : state.messages;

            const nextStreamingMessageId = events.reduce<string | null>(
              (currentId, pending) => (
                pending.event.type === 'assistant/chunk'
                || pending.event.type === 'assistant/message'
                  ? canonicalMessageId(pending.event, 'assistant')
                  : currentId
              ),
              state.streamingMessageId,
            );

            return {
              ...(events.length > 0
                ? { timeline, messages, conversationSnapshots }
                : {}),
              ...(events.some((pending) => (
                pending.event.type === 'assistant/chunk'
                || pending.event.type === 'assistant/message'
              ))
                ? { streamingMessageId: nextStreamingMessageId }
                : {}),
              ...(nextStreamingContent !== null
                ? { streamingContent: nextStreamingContent }
                : {}),
              ...(nextActivityStatus !== null
                ? { activityStatus: nextActivityStatus }
                : {}),
              ...(shouldResetReconnect ? { reconnecting: null } : {}),
              ...(nextActiveRunSeq !== null
                ? { activeRunSeq: Math.max(state.activeRunSeq, nextActiveRunSeq) }
                : {}),
            };
          });
        };

        const schedulePendingRuntimeUpdates = () => {
          if (canonicalFlushTimer !== null || canonicalFlushFrame !== null) return;
          if (
            typeof window !== 'undefined'
            && typeof window.requestAnimationFrame === 'function'
          ) {
            canonicalFlushFrame = window.requestAnimationFrame(() => {
              canonicalFlushFrame = null;
              flushPendingRuntimeUpdates();
            });
            return;
          }
          canonicalFlushTimer = setTimeout(() => {
            canonicalFlushTimer = null;
            flushPendingRuntimeUpdates();
          }, 16);
        };

        const settleInterruptedCanonicalStream = () => {
          if (!canonicalStreamSeen) return;
          flushPendingRuntimeUpdates();
          const runtimeSessionId = sessionId
            || get().activeSessionId
            || 'unselected';
          set((state) => {
            const previous = state.conversationSnapshots[runtimeSessionId];
            if (!previous) return state;
            const next = markPartialConversationNodes(previous);
            return next === previous
              ? state
              : {
                  conversationSnapshots: {
                    ...state.conversationSnapshots,
                    [runtimeSessionId]: next,
                  },
                };
          });
        };

        try {
          let toolIndex = 0;
          const toolTimelineIds = new Map<string, string>();
          const legacyToolCallQueues = new Map<string, string[]>();
          const pendingLegacyResultsByTool = new Map<string, string[]>();
          const pendingLegacyResultsByCallId = new Map<string, string[]>();
          let timelineSeq = getNextTimelineSeq(get().timeline);

          const insertTimelineItem = (item: ChatTimelineItem) => {
            set((state) => ({
              timeline: sortTimelineItems([...state.timeline, item]),
            }));
          };

          const enqueue = (queues: Map<string, string[]>, key: string, value: string) => {
            const queue = queues.get(key) ?? [];
            queue.push(value);
            queues.set(key, queue);
          };

          const dequeue = (queues: Map<string, string[]>, key: string): string | undefined => {
            const queue = queues.get(key);
            if (!queue || queue.length === 0) return undefined;
            const value = queue.shift();
            if (queue.length === 0) queues.delete(key);
            return value;
          };

          const updateToolCallFromResult = (
            callItemId: string | undefined,
            resultItemId: string,
          ) => {
            if (!callItemId) return;
            set((state) => {
              const result = state.timeline.find(
                (item): item is Extract<ChatTimelineItem, { kind: 'tool_result' }> => (
                  item.kind === 'tool_result' && item.id === resultItemId
                ),
              );
              if (!result) return state;
              const resultText = result.content
                .replace(/<!--CARD[\s\S]*?-->/g, '')
                .trim();
              return {
                timeline: state.timeline.map((item) => {
                  if (item.kind !== 'tool_call' || item.id !== callItemId) return item;
                  return {
                    ...item,
                    status: result.content.toLowerCase().includes('失败')
                      || result.content.toLowerCase().includes('error')
                      ? 'error' as const
                      : 'done' as const,
                    result: resultText,
                    detail: result.detail,
                    summary: result.summary || resultText || item.summary,
                  };
                }),
              };
            });
          };

          const upsertAssistantDraft = (draftContent: string) => {
            const nextId = assistantDraftId ?? crypto.randomUUID();
            assistantDraftId = nextId;
            const safeDraftContent = sanitizeAssistantDisplayText(draftContent);
            set((state) => {
              const timeline = [...state.timeline];
              const existingIndex = timeline.findIndex(
                item => item.kind === 'message' && item.id === nextId && item.role === 'assistant',
              );
              const existing = existingIndex >= 0 ? timeline[existingIndex] : null;
              const draftItem: ChatTimelineItem = {
                kind: 'message',
                id: nextId,
                role: 'assistant',
                content: safeDraftContent,
                createdAt: existing?.createdAt ?? Date.now(),
                steps: [...steps],
                seq: existing?.seq ?? timelineSeq++,
                source: 'local',
                visibility: 'visible',
              };
              if (existingIndex >= 0) {
                const existingItem = timeline[existingIndex];
                timeline[existingIndex] = {
                  ...existingItem,
                  ...draftItem,
                  seq: existingItem.seq ?? draftItem.seq,
                };
              } else {
                timeline.push(draftItem);
              }
              return {
                timeline: sortTimelineItems(timeline),
                streamingMessageId: nextId,
              };
            });
          };

          finalizeAssistantDraft = (draftContent: string) => {
            const nextId = assistantDraftId ?? crypto.randomUUID();
            assistantDraftId = nextId;
            const safeDraftContent = sanitizeAssistantDisplayText(draftContent);
            const assistantMessage: ChatMessage = {
              id: nextId,
              role: 'assistant',
              content: safeDraftContent,
              createdAt: Date.now(),
              steps,
            };
            set((state) => {
              const timeline = [...state.timeline];
              const existing = timeline.find(
                item => item.kind === 'message' && item.id === nextId && item.role === 'assistant',
              );
              const assistantItem: ChatTimelineItem = {
                kind: 'message',
                id: nextId,
                role: 'assistant',
                content: safeDraftContent,
                createdAt: existing?.createdAt ?? Date.now(),
                steps,
                seq: existing?.seq ?? timelineSeq++,
                visibility: 'visible',
              } as ChatTimelineItem;
              const existingIndex = timeline.findIndex(
                item => item.kind === 'message' && item.id === nextId && item.role === 'assistant',
              );
              if (existingIndex >= 0) {
                timeline[existingIndex] = {
                  ...timeline[existingIndex],
                  ...assistantItem,
                  seq: timeline[existingIndex].seq ?? assistantItem.seq,
                };
              } else {
                timeline.push(assistantItem);
              }
              return {
                timeline: sortTimelineItems(timeline),
                messages: [...state.messages, assistantMessage],
                streamingMessageId: null,
              };
            });
            assistantDraftId = null;
          };

          const gen = streamChatWithRetry(
            projectId,
            content,
            sessionId,
            controller.signal,
            (attempt, maxAttempts) => {
              if (!isCurrentStream()) return;
              const reconnectStatus = maxAttempts == null
                ? `连接中断，正在持续重连（第 ${attempt} 次）...`
                : `连接中断，正在重连 (${attempt}/${maxAttempts})...`;
              set({
                reconnecting: { attempt, maxAttempts },
                activityStatus: reconnectStatus,
              });
            },
            () => {
              if (!isCurrentStream()) return;
              set({
                activityStatus: '已连接 AI，正在处理...',
                reconnecting: null,
              });
            },
            options?.resumeRunId,
            options?.afterSeq ?? 0,
            streamAgentType,
            options?.internalContext,
            options?.model,
          );

          for await (const chunk of gen) {
            if (!isCurrentStream()) {
              controller.abort();
              return;
            }
            if (chunk.runId) {
              updateActiveRunId(chunk.runId);
            }
            if (typeof chunk.seq === 'number') {
              latestRunSeq = Math.max(latestRunSeq, chunk.seq);
              pendingActiveRunSeq = Math.max(
                pendingActiveRunSeq ?? 0,
                latestRunSeq,
              );
            }
            if (chunk.type === 'ping') {
              // Keepalive frames confirm that the durable run is still alive.
              // They must not let the UI look idle during slow provider/tool
              // work.
              set({
                isStreaming: true,
                activityStatus: get().activityStatus || 'AI 正在处理...',
                reconnecting: null,
              });
              continue;
            }
            const canonicalType = chunk.canonicalType;
            const canonicalData = chunk.canonicalData;
            if (chunk.type === 'canonical' && canonicalType && canonicalData) {
              canonicalStreamSeen = true;
              const runtimeSessionId = sessionId
                || get().activeSessionId
                || 'unselected';
              const canonicalEvent: AgentRuntimeEvent = {
                type: canonicalType as CanonicalEventType,
                seq: chunk.seq,
                sessionSeq: chunk.sessionSeq,
                runId: chunk.runId,
                sessionId: runtimeSessionId,
                surfaceOp: chunk.surfaceOp,
                sourceEventSeqs: chunk.sourceEventSeqs,
                data: canonicalData,
              };
              pendingCanonicalEvents.push({
                sessionId: runtimeSessionId,
                event: canonicalEvent,
                fallbackSeq: latestRunSeq,
              });
              pendingReconnectReset = true;
              if (canonicalType === 'assistant/chunk') {
                const delta = isCanonicalTextChunk(canonicalData)
                  ? canonicalAssistantChunkText(canonicalData)
                  : '';
                if (delta) {
                  fullContent += delta;
                  pendingStreamingContent = sanitizeAssistantDisplayText(fullContent);
                  pendingActivityStatus = 'AI 正在生成回复...';
                }
              } else if (canonicalType === 'assistant/message') {
                const finalContent = assistantTextFromEventData(canonicalData);
                if (finalContent) {
                  fullContent = finalContent;
                  pendingStreamingContent = sanitizeAssistantDisplayText(finalContent);
                  pendingActivityStatus = '正在整理最终回复...';
                }
              } else if (canonicalType === 'tool/call') {
                pendingActivityStatus = '正在执行创作操作...';
              } else if (canonicalType === 'tool/result') {
                pendingActivityStatus = 'AI 正在继续处理...';
              }
              schedulePendingRuntimeUpdates();
              updateActiveRunId(chunk.runId);
              continue;
            }
            // Canonical events and legacy aliases describe the same durable
            // fact. Once canonical delivery is active, ignore aliases so a
            // final message or tool result cannot render a second row.
            if (
              canonicalStreamSeen
              && (chunk.type === 'chunk'
                || chunk.type === 'token'
                || chunk.type === 'message'
                || chunk.type === 'tool_call'
                || chunk.type === 'tool_result')
            ) {
              continue;
            }
            if ((chunk.type === 'chunk' || chunk.type === 'token') && (chunk.content || chunk.delta)) {
              updateActiveRunId(chunk.runId);
              const deltaContent = chunk.content ?? chunk.delta ?? '';
              fullContent += deltaContent;
              const visibleContent = sanitizeAssistantDisplayText(fullContent);
              upsertAssistantDraft(visibleContent);
              set({
                streamingContent: visibleContent,
                activityStatus: visibleContent ? 'AI 正在生成回复...' : 'AI 正在准备回复...',
                reconnecting: null,
              });
            } else if (chunk.type === 'message' && chunk.content) {
              updateActiveRunId(chunk.runId);
              fullContent = chunk.content;
              const visibleContent = sanitizeAssistantDisplayText(fullContent);
              upsertAssistantDraft(visibleContent);
              set({
                streamingContent: visibleContent,
                activityStatus: '正在整理最终回复...',
                reconnecting: null,
              });
            } else if (chunk.type === 'tool_call') {
              updateActiveRunId(chunk.runId);
              const modelSummary = fullContent.trim();
              const toolSummary = String(chunk.summary || '').trim() || modelSummary;
              if (modelSummary || assistantDraftId) {
                finalizeAssistantDraft(sanitizeAssistantDisplayText(fullContent));
                fullContent = '';
                set({ streamingContent: '' });
              }
              steps.push({ type: 'tool_call', tool: chunk.tool!, args: chunk.args });
              set({
                activityStatus: '正在执行创作操作...',
                reconnecting: null,
              });
              const itemId = chunk.toolCallId || `tool_call_${Date.now()}_${toolIndex++}`;
              if (chunk.toolCallId) {
                toolTimelineIds.set(chunk.toolCallId, itemId);
              } else {
                enqueue(legacyToolCallQueues, chunk.tool!, itemId);
              }
              insertTimelineItem({
                kind: 'tool_call',
                id: itemId,
                toolCallId: chunk.toolCallId,
                tool: chunk.tool!,
                args: chunk.args,
                status: 'running',
                summary: toolSummary || undefined,
                createdAt: Date.now(),
                seq: timelineSeq++,
                visibility: 'internal',
              });
              const pendingResultId = chunk.toolCallId
                ? dequeue(pendingLegacyResultsByCallId, chunk.toolCallId)
                : dequeue(pendingLegacyResultsByTool, chunk.tool!);
              if (pendingResultId) {
                updateToolCallFromResult(itemId, pendingResultId);
              }
            } else if (chunk.type === 'tool_result') {
              updateActiveRunId(chunk.runId);
              steps.push({ type: 'tool_result', tool: chunk.tool!, content: chunk.content });
              set({
                activityStatus: 'AI 正在继续处理...',
                reconnecting: null,
              });
              const toolCallItemId = chunk.toolCallId
                ? toolTimelineIds.get(chunk.toolCallId)
                : dequeue(legacyToolCallQueues, chunk.tool!);
              const itemId = `tool_result_${Date.now()}_${toolIndex++}`;
              if (
                (chunk.tool === 'requirement_collection' || chunk.tool === 'collect_requirement')
                && (chunk.interaction || chunk.detail)
              ) {
                const cb = get().onRequirementCollection;
                const interaction = chunk.interaction ?? chunk.detail;
                if (interaction) cb?.(interaction);
              }
              const requirement = normalizeRequirementInteraction(chunk.interaction);
              const resources = normalizeResourceList(chunk.resources);
              const resultContent = buildToolResultTimelineContent(
                chunk.tool!,
                chunk.summary,
                chunk.content,
                requirement.cardType,
                requirement.cardData,
                resources,
              );
              insertTimelineItem({
                kind: 'tool_result',
                id: itemId,
                toolCallId: chunk.toolCallId || undefined,
                tool: chunk.tool!,
                content: resultContent,
                detail: chunk.detail,
                summary: chunk.summary || chunk.content || undefined,
                ...requirement,
                resources,
                createdAt: Date.now(),
                seq: timelineSeq++,
                visibility: hasToolSurface(requirement.cardType, requirement.cardData, resources) ? 'visible' : 'internal',
              });
              updateToolCallFromResult(toolCallItemId, itemId);
              if (toolCallItemId) {
                // The exact call or FIFO queue entry has been consumed above.
              } else if (chunk.toolCallId) {
                enqueue(pendingLegacyResultsByCallId, chunk.toolCallId, itemId);
              } else if (chunk.tool) {
                enqueue(pendingLegacyResultsByTool, chunk.tool, itemId);
              }
            } else if (chunk.type === 'status') {
              const status = sanitizeAssistantDisplayText(chunk.content);
              if (status) {
                set({ activityStatus: status, reconnecting: null });
              }
            } else if (chunk.type === 'project_title') {
              const projectTitle = String(chunk.title || '').trim();
              const titleProjectId = String(chunk.projectId || projectId).trim();
              if (projectTitle && titleProjectId) {
                void import('./useProjectStore').then(({ useProjectStore }) => {
                  useProjectStore.getState().updateProjectTitle(titleProjectId, projectTitle);
                });
              }
            } else if (chunk.type === 'error') {
              throw new Error(chunk.content || '流式响应错误');
            } else if (chunk.type === 'stopped') {
              flushPendingRuntimeUpdates();
              const runtimeSessionId = sessionId
                || get().activeSessionId
                || 'unselected';
              set((state) => {
                const previous = state.conversationSnapshots[runtimeSessionId];
                if (!previous) return state;
                const next = completeReasoningNodes(previous);
                return next === previous
                  ? state
                  : {
                      conversationSnapshots: {
                        ...state.conversationSnapshots,
                        [runtimeSessionId]: next,
                      },
                    };
              });
              if (!canonicalStreamSeen && fullContent.trim()) {
                const visibleContent = sanitizeAssistantDisplayText(fullContent);
                if (visibleContent) {
                  finalizeAssistantDraft(`${visibleContent}\n\n*[已停止]*`);
                }
              }
              set({
                streamingMessageId: null,
                isStreaming: false,
                streamingContent: '',
                activityStatus: '',
                abortController: null,
                activeRunId: null,
                activeRunSeq: 0,
                reconnecting: null,
              });
              completedNormally = true;
            } else if (chunk.type === 'done') {
              flushPendingRuntimeUpdates();
              const runtimeSessionId = sessionId
                || get().activeSessionId
                || 'unselected';
              set((state) => {
                const previous = state.conversationSnapshots[runtimeSessionId];
                if (!previous) return state;
                const next = completeReasoningNodes(previous);
                return next === previous
                  ? state
                  : {
                      conversationSnapshots: {
                        ...state.conversationSnapshots,
                        [runtimeSessionId]: next,
                      },
                    };
              });
              if (!canonicalStreamSeen && fullContent.trim()) {
                const visibleContent = sanitizeAssistantDisplayText(fullContent);
                if (visibleContent) {
                  finalizeAssistantDraft(visibleContent);
                }
              }
              set({
                streamingMessageId: null,
                isStreaming: false,
                streamingContent: '',
                activityStatus: '',
                abortController: null,
                activeRunId: null,
                activeRunSeq: 0,
                reconnecting: null,
              });
              completedNormally = true;
            } else if (chunk.type === 'canvas_action') {
              const cb = get().onCanvasAction;
              if (cb && chunk.action) {
                cb(chunk.action, chunk.payload || {});
              }
            } else if (chunk.type === 'business_action') {
              const { action, payload } = chunk;
              const actionPayload = payload || {};
              if (action === 'switch_agent') {
                const targetAgentType = String(
                  actionPayload.agent_type ?? actionPayload.agentType ?? '',
                ).trim().toLowerCase();
                if (targetAgentType !== 'comic' && targetAgentType !== 'novel') {
                  continue;
                }

                const targetProjectId = String(
                  actionPayload.project_id
                    ?? actionPayload.projectId
                    ?? projectId,
                ).trim();
                const targetSessionId = String(
                  actionPayload.session_id
                    ?? actionPayload.sessionId
                    ?? '',
                ).trim();

                // The handoff tool has already created the target session on
                // the server. Detach this browser subscription, refresh the
                // list, then select that exact session. The source run must
                // continue in the background.
                get().detachStream();
                set({
                  activeRunProjectId: targetProjectId || projectId,
                  activeAgentType: targetAgentType,
                });
                if (targetProjectId) {
                  await get().loadProjectSessions(targetProjectId, {
                    preferredSessionId: targetSessionId || undefined,
                  });
                }
                if (targetSessionId) {
                  set({ activeAgentType: targetAgentType });
                  get().setActiveSession(targetSessionId);
                } else if (targetProjectId) {
                  await get().switchAgent(targetAgentType, targetProjectId);
                }
                continue;
              }

              const callback = get().onBusinessAction;
              if (callback && action) {
                callback(action, actionPayload);
              } else if (action) {
                applyChatBusinessAction(action, actionPayload);
              }
            }
          }
        } catch (err: any) {
          if (!isCurrentStream()) return;
          if (err instanceof DOMException && err.name === 'AbortError') {
            settleInterruptedCanonicalStream();
            const visibleContent = sanitizeAssistantDisplayText(fullContent);
            if (visibleContent) {
              const partialMsg: ChatMessage = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: visibleContent + '\n\n*[已停止]*',
                createdAt: Date.now(),
                steps,
              };
              set((state) => ({
                messages: [...state.messages, partialMsg],
                timeline: [...state.timeline],
                streamingMessageId: null,
              }));
            }
          } else {
            // A stream can fail after the server has already created a
            // durable run. Keep the busy state visible while we verify and
            // reattach to that run instead of making the UI look idle.
            resumableRunId = get().activeRunId;
            resumeAfterTransportFailure = Boolean(resumableRunId) && transportRecoveryCount < 1;
            if (resumeAfterTransportFailure) {
              transportRecoveryCount += 1;
            }
            if (!resumeAfterTransportFailure) {
              settleInterruptedCanonicalStream();
            }
            const visibleContent = sanitizeAssistantDisplayText(fullContent);
            if (!resumeAfterTransportFailure && !canonicalStreamSeen && visibleContent) {
              const partialMsg: ChatMessage = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: visibleContent + '\n\n*[连接中断，内容不完整]*',
                createdAt: Date.now(),
                steps,
              };
              set((state) => ({
                messages: [...state.messages, partialMsg],
                timeline: [...state.timeline],
              }));
            }
            console.error('[chat] stream failed', err);
            set({
              error: toUserFacingChatError(err?.message),
              isStreaming: resumeAfterTransportFailure,
              streamingContent: '',
              activityStatus: resumeAfterTransportFailure
                ? '连接中断，正在恢复任务...'
                : '',
              abortController: null,
              reconnecting: null,
              streamingMessageId: null,
              activeRunId: resumeAfterTransportFailure ? resumableRunId : null,
              activeRunSeq: latestRunSeq,
            });
          }
        } finally {
          flushPendingRuntimeUpdates();
          releaseSendLock(streamGeneration);
          const shouldResumeRun = Boolean(
            resumeAfterTransportFailure
            && resumableRunId
            && streamGeneration === chatStreamGeneration
            && isCurrentStream(),
          );
          if (isCurrentStream() && !shouldResumeRun && !completedNormally && !canonicalStreamSeen) {
            const visibleContent = sanitizeAssistantDisplayText(fullContent);
            if (visibleContent) {
              finalizeAssistantDraft(visibleContent);
            }
          }
          if (shouldResumeRun) {
            set({
              isStreaming: true,
              activityStatus: '连接中断，正在恢复任务...',
              abortController: null,
              reconnecting: null,
              streamingMessageId: null,
              activeRunId: resumableRunId,
              activeRunSeq: latestRunSeq,
            });
            clearRuntimePollTimer();
            runtimePollTimer = setTimeout(() => {
              runtimePollTimer = null;
              if (
                streamGeneration !== chatStreamGeneration
                || !isCurrentStream()
                || !resumableRunId
              ) {
                return;
              }
              void (async () => {
                const active = await get().loadRuntimeState(sessionId);
                if (
                  !active
                  || streamGeneration !== chatStreamGeneration
                  || !isCurrentStream()
                ) {
                  return;
                }
                const runId = get().activeRunId;
                if (runId) {
                  await get().resumeRun(get().activeRunProjectId || projectId, sessionId, runId);
                }
              })();
            }, 250);
          } else if (isCurrentStream()) {
            const runId = get().activeRunId;
            if (runId && !completedNormally) {
              // A subscription can end without a terminal frame when a proxy
              // closes it or the request is handled by another worker. Verify
              // the durable run before making the UI look idle.
              set({
                isStreaming: true,
                activityStatus: '正在确认 AI 任务状态...',
                abortController: null,
                reconnecting: null,
                streamingMessageId: null,
                activeRunId: runId,
                activeRunSeq: latestRunSeq,
              });
              clearRuntimePollTimer();
              runtimePollTimer = setTimeout(() => {
                runtimePollTimer = null;
                if (
                  streamGeneration !== chatStreamGeneration
                  || !isCurrentStream()
                  || get().activeRunId !== runId
                ) {
                  return;
                }
                void (async () => {
                  const active = await get().loadRuntimeState(sessionId);
                  if (
                    !active
                    || streamGeneration !== chatStreamGeneration
                    || !isCurrentStream()
                  ) {
                    return;
                  }
                  const resumedRunId = get().activeRunId;
                  if (resumedRunId) {
                    await get().resumeRun(get().activeRunProjectId || projectId, sessionId, resumedRunId);
                  }
                })();
              }, 250);
            } else {
              set({
                isStreaming: false,
                activityStatus: '',
                abortController: null,
                reconnecting: null,
                streamingMessageId: null,
                activeRunId: null,
                activeRunSeq: 0,
              });
            }
          }
        }
      })();

      return true;
    } catch (err: any) {
      // Keep the attempted user message visible when the provider rejects the
      // stream before the first frame (for example, Google 429/quota errors).
      // The explicit "session already running" branch above still removes it
      // because that request was never submitted.
      releaseSendLock(streamGeneration);
      if (streamGeneration !== chatStreamGeneration) return false;
      console.error('[chat] stream startup failed', err);
      set({
        error: toUserFacingChatError(err?.message),
        isStreaming: false,
        streamingContent: '',
        activityStatus: '',
        abortController: null,
        reconnecting: null,
        streamingMessageId: null,
        activeRunId: null,
        activeRunSeq: 0,
      });
      return false;
    }
  },

  resumeRun: async (projectId, sessionId, runId) => {
    const afterSeq = get().activeRunSeq;
    const started = await get().send(projectId, '', {
      resumeRunId: runId,
      afterSeq,
      sessionId,
    });
    return started;
  },

  detachStream: () => {
    ++chatStreamGeneration;
    const { abortController } = get();
    abortController?.abort();
    clearRuntimePollTimer();
    sendInFlightGeneration = null;
    set({
      isStreaming: false,
      activityStatus: '',
      abortController: null,
      reconnecting: null,
      streamingMessageId: null,
      activeRunId: null,
      activeRunSeq: 0,
    });
  },

  abort: () => {
    ++chatStreamGeneration;
    const { abortController, activeRunId, activeRunProjectId } = get();
    abortController?.abort();
    if (activeRunId && activeRunProjectId) {
      void api.stopAgentRun(activeRunProjectId, activeRunId);
    }
    clearRuntimePollTimer();
    sendInFlightGeneration = null;
    set({
      isStreaming: false,
      activityStatus: '',
      abortController: null,
      reconnecting: null,
      streamingMessageId: null,
      activeRunId: null,
      activeRunSeq: 0,
    });
  },

  clear: async (projectId) => {
    ++chatStreamGeneration;
    ++loadChatHistorySeq;
    ++loadRuntimeStateSeq;
    ++loadSessionsSeq;
    ++loadProjectSessionsSeq;
    sharedAllSessionsRequest = null;
    sharedProjectSessionsRequests.clear();
    sendInFlightGeneration = null;
    try {
      await api.clearChat(projectId);
    } catch { /* ignore */ }
    clearRuntimePollTimer();
    set({
      messages: [],
      timeline: [],
      isStreaming: false,
      streamingContent: '',
      streamingMessageId: null,
      activeRunId: null,
      activeRunSeq: 0,
      activeRunProjectId: null,
      activeSessionId: null,
      activeAgentType: 'comic',
      sessions: [],
      sessionsLoaded: false,
      projectSessions: [],
      projectSessionsLoadedFor: null,
      projectSessionsLoading: false,
      conversationSnapshots: {},
      historyPageMeta: {},
      runtimeHistoryEvents: {},
      historyLoadingOlder: false,
      activityStatus: '',
      error: null,
      reconnecting: null,
      lastLoadedHistoryKey: null,
    });
  },

  resetToWelcome: () => {
    ++chatStreamGeneration;
    ++loadChatHistorySeq;
    ++loadRuntimeStateSeq;
    ++loadSessionsSeq;
    ++loadProjectSessionsSeq;
    sharedAllSessionsRequest = null;
    sharedProjectSessionsRequests.clear();
    sendInFlightGeneration = null;
    clearRuntimePollTimer();
    set({
      messages: [],
      timeline: [],
      isStreaming: false,
      streamingContent: '',
      streamingMessageId: null,
      activeRunId: null,
      activeRunProjectId: null,
      activeSessionId: null,
      activeAgentType: 'comic',
      sessions: [],
      sessionsLoaded: false,
      projectSessions: [],
      projectSessionsLoadedFor: null,
      projectSessionsLoading: false,
      conversationSnapshots: {},
      historyPageMeta: {},
      runtimeHistoryEvents: {},
      historyLoadingOlder: false,
      activityStatus: '',
      error: null,
      reconnecting: null,
      lastLoadedHistoryKey: null,
    });
    // persist middleware 会在 set 后写回 storage，所以需要显式清空持久化数据
    void useChatStore.persist?.clearStorage?.();
  },

  loadSessions: async () => get().loadAllSessions(),

  loadAllSessions: async () => {
    if (!hasAuthenticatedSession()) {
      set({ sessions: [], sessionsLoaded: false });
      return;
    }
    const requestSeq = ++loadSessionsSeq;
    try {
      if (sharedAllSessionsRequest === null) {
        sharedAllSessionsRequest = api.listAllAgentSessions().finally(() => {
          sharedAllSessionsRequest = null;
        });
      }
      const res = await sharedAllSessionsRequest;
      if (requestSeq !== loadSessionsSeq) return;
      const sessions = res.code === 0
        ? sortAgentSessions(parseAgentSessions(res.data))
        : [];
      set({ sessions, sessionsLoaded: res.code === 0 });
    } catch {
      // Keep the current view usable if the history sidebar cannot refresh.
    }
  },

  loadProjectSessions: async (projectId, options = {}) => {
    const normalizedProjectId = String(projectId || '').trim();
    const preferredSessionId = String(options.preferredSessionId || '').trim();
    const requestSeq = ++loadProjectSessionsSeq;

    if (!normalizedProjectId) {
      if (get().activeSessionId) get().setActiveSession(null);
      set({
        projectSessions: [],
        projectSessionsLoadedFor: null,
        projectSessionsLoading: false,
      });
      return;
    }

    const currentState = get();
    const projectChanged = currentState.projectSessionsLoadedFor !== normalizedProjectId;
    if (projectChanged && currentState.activeSessionId && !preferredSessionId) {
      get().setActiveSession(null);
    }
    set({
      projectSessions: [],
      projectSessionsLoadedFor: null,
      projectSessionsLoading: true,
    });

    try {
      let request = sharedProjectSessionsRequests.get(normalizedProjectId);
      if (!request) {
        request = api.listAgentSessions(normalizedProjectId).finally(() => {
          if (sharedProjectSessionsRequests.get(normalizedProjectId) === request) {
            sharedProjectSessionsRequests.delete(normalizedProjectId);
          }
        });
        sharedProjectSessionsRequests.set(normalizedProjectId, request);
      }
      const res = await request;
      if (requestSeq !== loadProjectSessionsSeq) return;

      const projectSessions = res.code === 0
        ? sortAgentSessions(parseAgentSessions(res.data))
        : [];
      set({
        projectSessions,
        projectSessionsLoadedFor: normalizedProjectId,
        projectSessionsLoading: false,
      });

      const activeSessionId = get().activeSessionId;
      const activeAgentType = get().activeAgentType;
      const compatibleSessions = preferredSessionId
        ? projectSessions
        : projectSessions.filter((session) => getSessionAgentType(session) === activeAgentType);
      const preferredId = preferredSessionId
        && compatibleSessions.some((session) => session.id === preferredSessionId)
        ? preferredSessionId
        : null;
      const activeId = activeSessionId
        && compatibleSessions.some((session) => session.id === activeSessionId)
        ? activeSessionId
        : null;
      const nextSessionId = preferredId || activeId || compatibleSessions[0]?.id || null;
      if (nextSessionId !== activeSessionId) {
        get().setActiveSession(nextSessionId);
      }
    } catch {
      if (requestSeq !== loadProjectSessionsSeq) return;
      set({
        projectSessions: [],
        projectSessionsLoadedFor: normalizedProjectId,
        projectSessionsLoading: false,
      });
      if (!preferredSessionId && get().activeSessionId) {
        get().setActiveSession(null);
      }
    }
  },

  createSession: async (
    title?: string,
    agentType: AgentType = get().activeAgentType,
    projectId?: string,
  ) => {
    if (!hasAuthenticatedSession()) return null;
    const normalizedProjectId = String(projectId || '').trim();
    try {
      const res = await api.createAgentSession({
        title: title?.trim() || '新会话',
        agent_type: agentType,
        ...(normalizedProjectId ? { project_id: normalizedProjectId } : {}),
      });
      if (res.code === 0 && res.data) {
        const session = res.data as AgentSessionSnapshot;
        session.title = displaySessionTitle(session.title);
        const sessionId = session.id || '';
        if (!sessionId) return null;
        // A session-list request may have started before this session was
        // created. Invalidate that stale response before selecting the new
        // session, otherwise it can immediately switch back to the old one.
        ++loadSessionsSeq;
        ++loadChatHistorySeq;
        if (normalizedProjectId) {
          ++loadProjectSessionsSeq;
        }
        set(state => ({
          sessions: [
            ...state.sessions.filter((item) => item.id !== sessionId),
            session,
          ],
          projectSessions: normalizedProjectId
            && state.projectSessionsLoadedFor === normalizedProjectId
            ? [
                ...state.projectSessions.filter((item) => item.id !== sessionId),
                session,
              ]
            : state.projectSessions,
          activeAgentType: getSessionAgentType(session),
        }));
        get().setActiveSession(sessionId);
        return sessionId;
      }
      // If the API doesn't return the session, reload the list instead
      if (normalizedProjectId) {
        await get().loadProjectSessions(normalizedProjectId);
      } else {
        await get().loadAllSessions();
      }
      return get().activeSessionId;
    } catch {
      return null;
    }
  },

  setActiveAgentType: (agentType) => {
    if (get().isStreaming) return;
    set({ activeAgentType: agentType });
  },

  switchAgent: async (agentType: AgentType, requestedProjectId?: string) => {
    if (!hasAuthenticatedSession()) return null;
    set({ activeAgentType: agentType });
    const projectId = String(
      requestedProjectId || get().projectSessionsLoadedFor || '',
    ).trim();
    const availableSessions = projectId
      && get().projectSessionsLoadedFor === projectId
      ? get().projectSessions
      : projectId
        ? []
        : get().sessions;
    const existing = availableSessions.find(
      (session) => getSessionAgentType(session) === agentType,
    );
    if (existing?.id) {
      get().setActiveSession(existing.id);
      return existing.id;
    }
    return get().createSession(
      agentType === 'novel' ? '小说创作' : '漫剧制作',
      agentType,
      projectId || undefined,
    );
  },

  setActiveSession: (sessionId: string | null) => {
    if (get().activeSessionId === sessionId) return;
    const selectedSession = [
      ...get().projectSessions,
      ...get().sessions,
    ].find((session) => session.id === sessionId);
    if (get().isStreaming) {
      get().detachStream();
    }
    ++loadChatHistorySeq;
    clearRuntimePollTimer();
    set({
      activeSessionId: sessionId,
      activeRunProjectId: null,
      activeAgentType: selectedSession
        ? getSessionAgentType(selectedSession)
        : get().activeAgentType,
      messages: [],
      timeline: [],
      lastLoadedHistoryKey: null,
      activeRunId: null,
      activeRunSeq: 0,
      isStreaming: false,
      streamingContent: '',
      streamingMessageId: null,
      activityStatus: '',
      reconnecting: null,
    });
  },

  deleteSession: async (sessionId: string) => {
    if (!sessionId || !hasAuthenticatedSession()) return;
    try {
      await api.deleteAgentSession(sessionId);
      set(state => {
        const sessions = state.sessions.filter(s => s.id !== sessionId);
        const projectSessions = state.projectSessions.filter(s => s.id !== sessionId);
        const activeSessionId = state.activeSessionId === sessionId
          ? (
              projectSessions.find((session) => getSessionAgentType(session) === state.activeAgentType)?.id
              || projectSessions[0]?.id
              || sessions.find((session) => getSessionAgentType(session) === state.activeAgentType)?.id
              || sessions[0]?.id
              || null
            )
          : state.activeSessionId;
        const activeSession = [
          ...projectSessions,
          ...sessions,
        ].find((session) => session.id === activeSessionId);
        return {
          sessions,
          projectSessions,
          activeSessionId,
          activeAgentType: activeSession
            ? getSessionAgentType(activeSession)
            : state.activeAgentType,
          ...(state.activeSessionId === sessionId
            ? {
                messages: [],
                timeline: [],
                lastLoadedHistoryKey: null,
              }
            : {}),
        };
      });
    } catch {
      // silently fail
    }
  },

  renameSession: async (sessionId: string, title: string) => {
    const normalizedTitle = title.trim();
    if (!sessionId || !normalizedTitle || !hasAuthenticatedSession()) return;
    try {
      const res = await api.renameAgentSession(sessionId, normalizedTitle);
      if (res.code !== 0) return;
      set(state => ({
        sessions: state.sessions.map(s =>
          s.id === sessionId ? { ...s, title: normalizedTitle } : s,
        ),
        projectSessions: state.projectSessions.map(s =>
          s.id === sessionId ? { ...s, title: normalizedTitle } : s,
        ),
      }));
    } catch {
      // silently fail
    }
  },
}),
    {
      name: 'chat-store',
      // Chat history is server-owned; only the last selected primary agent is
      // kept locally so a refresh returns to the same creative workspace.
      partialize: (state) => ({ activeAgentType: state.activeAgentType }),
    },
  ),
);
