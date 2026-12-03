/**
 * Small dsh-inspired conversation runtime for the existing Zustand store.
 *
 * The server event log remains authoritative. This module only projects
 * canonical events into immutable session snapshots for rendering.
 */

export type CanonicalEventType =
  | 'turn/start'
  | 'turn/end'
  | 'step/start'
  | 'step/end'
  | 'user/message'
  | 'assistant/chunk'
  | 'assistant/message'
  | 'assistant/reasoning'
  | 'tool/call'
  | 'tool/result'
  | 'request/header'
  | 'compaction/start'
  | 'compaction/summary'
  | 'compaction/end'
  | 'llm/retry';

export interface AgentStepUsage {
  phase?: string;
  step?: number;
  prompt_tokens?: number;
  uncached_input_tokens?: number;
  cache_read_tokens?: number;
  completion_tokens?: number;
  cache_hit_rate?: number;
  provider?: string;
  model?: string;
  request_prefix_hash?: string;
  [key: string]: unknown;
}

export interface AgentCacheSummary {
  sampleCount: number;
  promptTokens: number;
  uncachedInputTokens: number;
  cacheReadTokens: number;
  completionTokens: number;
  cacheHitRate: number;
  lastCacheHitRate: number;
  warmPromptTokens: number;
  warmCacheReadTokens: number;
  warmCacheHitRate: number;
  compactionCount: number;
  retryCount: number;
  provider?: string;
  model?: string;
  lastRequestPrefixHash?: string;
}

function emptyCacheSummary(): AgentCacheSummary {
  return {
    sampleCount: 0,
    promptTokens: 0,
    uncachedInputTokens: 0,
    cacheReadTokens: 0,
    completionTokens: 0,
    cacheHitRate: 0,
    lastCacheHitRate: 0,
    warmPromptTokens: 0,
    warmCacheReadTokens: 0,
    warmCacheHitRate: 0,
    compactionCount: 0,
    retryCount: 0,
  };
}

export interface AgentRuntimeEvent {
  type: CanonicalEventType;
  seq?: number;
  sessionSeq?: number;
  runId?: string;
  sessionId?: string;
  createdAt?: number;
  surfaceOp?: 'append' | { op: 'replace'; start: number; end: number };
  sourceEventSeqs?: number[];
  data: Record<string, unknown>;
}

export type AgentConversationNode =
  | {
      kind: 'turn';
      key: string;
      seq: number;
      turn: number;
      status: 'running' | 'completed' | 'stopped' | 'error';
      reason?: unknown;
      lastEventSeq?: number;
    }
  | {
      kind: 'step';
      key: string;
      seq: number;
      turn: number;
      step: number;
      status: 'running' | 'completed' | 'stopped' | 'error';
      error?: string;
      usage?: AgentStepUsage;
      requestPrefixHash?: string;
      contextCompaction?: AgentStepUsage;
      lastEventSeq?: number;
    }
  | {
      kind: 'user' | 'assistant';
      key: string;
      seq: number;
      turn: number;
      step: number;
      content: string;
      blockOrder?: number;
      streaming?: boolean;
      lastEventSeq?: number;
      surfaceFinalized?: boolean;
      partial?: boolean;
    }
  | {
      kind: 'reasoning';
      key: string;
      seq: number;
      turn: number;
      step: number;
      content: string;
      blockOrder?: number;
      streaming?: boolean;
      lastEventSeq?: number;
      partial?: boolean;
    }
  | {
      kind: 'tool';
      key: string;
      seq: number;
      turn: number;
      step: number;
      callId: string;
      name: string;
      parentCallId?: string;
      assistantBlockIndex?: number;
      args?: Record<string, unknown>;
      detail?: Record<string, unknown>;
      summary?: string;
      status: 'running' | 'completed' | 'error';
      result?: string;
      error?: string;
      lastEventSeq?: number;
      subCalls?: readonly AgentToolNode[];
    };

export interface AgentConversationSnapshot {
  sessionId: string;
  revision: number;
  lastSeq: number;
  lastRunId: string | null;
  lastRunCursor: number;
  activeTurn: number | null;
  activeStep: number | null;
  cacheSummary: AgentCacheSummary;
  nodes: readonly AgentConversationNode[];
  processedEventKeys: readonly string[];
}

export type AgentToolNode = Extract<AgentConversationNode, { kind: 'tool' }>;
export type AgentReasoningNode = Extract<AgentConversationNode, { kind: 'reasoning' }>;

export function toolNodes(
  snapshot: AgentConversationSnapshot | null | undefined,
): AgentToolNode[] {
  return snapshot
    ? snapshot.nodes.filter((node): node is AgentToolNode => node.kind === 'tool')
    : [];
}

export function reasoningNodes(
  snapshot: AgentConversationSnapshot | null | undefined,
): AgentReasoningNode[] {
  return snapshot
    ? snapshot.nodes
      .filter((node): node is AgentReasoningNode => node.kind === 'reasoning')
      .filter(node => node.content.trim().length > 0)
    : [];
}

export function completeReasoningNodes(
  snapshot: AgentConversationSnapshot,
  partial = false,
): AgentConversationSnapshot {
  let changed = false;
  const nodes = snapshot.nodes.map((node) => {
    if (node.kind !== 'reasoning' || node.streaming !== true) return node;
    changed = true;
    return {
      ...node,
      streaming: false,
      ...(partial ? { partial: true } : {}),
    };
  });
  return changed
    ? { ...snapshot, revision: snapshot.revision + 1, nodes }
    : snapshot;
}

export function markPartialConversationNodes(
  snapshot: AgentConversationSnapshot,
): AgentConversationSnapshot {
  let changed = false;
  const nodes = snapshot.nodes.map((node) => {
    if (
      (node.kind !== 'reasoning' && node.kind !== 'assistant')
      || node.streaming !== true
    ) {
      return node;
    }
    changed = true;
    return { ...node, streaming: false, partial: true };
  });
  return changed
    ? { ...snapshot, revision: snapshot.revision + 1, nodes }
    : snapshot;
}

/**
 * Project the flat event log into dsh's root/sub-call view.
 * Unknown parents degrade to roots; malformed cycles are ignored.
 */
export function toolCallRoots(
  snapshot: AgentConversationSnapshot | null | undefined,
): AgentToolNode[] {
  const nodes = toolNodes(snapshot);
  if (nodes.length === 0) return [];

  const scopeOf = (node: AgentToolNode): string => {
    const marker = ':tool:';
    const index = node.key.indexOf(marker);
    return index >= 0 ? node.key.slice(0, index) : '';
  };
  const relationKey = (scope: string, callId: string): string => `${scope}:${callId}`;
  const byCallId = new Map<string, AgentToolNode>();
  for (const node of nodes) {
    if (node.callId) {
      const key = relationKey(scopeOf(node), node.callId);
      if (!byCallId.has(key)) byCallId.set(key, node);
    }
  }

  const childrenByParent = new Map<string, AgentToolNode[]>();
  for (const node of nodes) {
    const parentKey = node.parentCallId
      ? relationKey(scopeOf(node), node.parentCallId)
      : '';
    if (!parentKey || !byCallId.has(parentKey)) continue;
    const children = childrenByParent.get(parentKey) ?? [];
    children.push(node);
    childrenByParent.set(parentKey, children);
  }

  const project = (node: AgentToolNode, path: ReadonlySet<string>): AgentToolNode => {
    const identity = node.callId
      ? relationKey(scopeOf(node), node.callId)
      : '';
    if (!identity || path.has(identity)) return { ...node, subCalls: [] };
    const nextPath = new Set(path);
    nextPath.add(identity);
    const children = (childrenByParent.get(relationKey(scopeOf(node), node.callId)) ?? [])
      .filter(child => child !== node)
      .map(child => project(child, nextPath));
    return children.length > 0 ? { ...node, subCalls: children } : node;
  };

  const roots = nodes
    .filter(node => (
      !node.parentCallId
      || !byCallId.has(relationKey(scopeOf(node), node.parentCallId))
    ))
    .map(node => project(node, new Set()));

  const included = new Set<string>();
  const markIncluded = (node: AgentToolNode): void => {
    const identity = node.callId
      ? relationKey(scopeOf(node), node.callId)
      : '';
    if (!identity || included.has(identity)) return;
    included.add(identity);
    node.subCalls?.forEach(markIncluded);
  };
  roots.forEach(markIncluded);

  // A malformed cycle has no natural root. Keep its calls visible as roots,
  // matching dsh's "degrade, never drop" runtime policy.
  for (const node of nodes) {
    const identity = node.callId
      ? relationKey(scopeOf(node), node.callId)
      : '';
    if (identity && !included.has(identity)) {
      const fallbackRoot = project(node, new Set());
      roots.push(fallbackRoot);
      markIncluded(fallbackRoot);
    }
  }
  return roots;
}

export function runningToolNodes(
  snapshot: AgentConversationSnapshot | null | undefined,
): AgentToolNode[] {
  return toolNodes(snapshot).filter(node => node.status === 'running');
}

export interface ConversationNodeDefinition {
  readonly kind: AgentConversationNode['kind'];
  readonly matches: (event: AgentRuntimeEvent) => boolean;
}

export const conversationNodeDefinitions: readonly ConversationNodeDefinition[] = [
  { kind: 'turn', matches: event => event.type === 'turn/start' || event.type === 'turn/end' },
  { kind: 'step', matches: event => event.type === 'step/start' || event.type === 'step/end' },
  { kind: 'user', matches: event => event.type === 'user/message' },
  { kind: 'assistant', matches: event => event.type === 'assistant/chunk' || event.type === 'assistant/message' },
  { kind: 'reasoning', matches: event => event.type === 'assistant/reasoning' },
  { kind: 'tool', matches: event => event.type === 'tool/call' || event.type === 'tool/result' },
];

export function createConversationSnapshot(sessionId: string): AgentConversationSnapshot {
  return {
    sessionId,
    revision: 0,
    lastSeq: 0,
    lastRunId: null,
    lastRunCursor: 0,
    activeTurn: null,
    activeStep: null,
    cacheSummary: emptyCacheSummary(),
    nodes: [],
    processedEventKeys: [],
  };
}

function numberValue(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Run-local `seq` restarts for every run. Rendered conversation nodes need
 * the session cursor so a new run cannot sort ahead of older messages.
 */
function presentationSeqOf(event: AgentRuntimeEvent, fallback = 0): number {
  return numberValue(event.sessionSeq ?? event.seq ?? event.createdAt, fallback);
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function assistantChunkOf(data: Record<string, unknown>): Record<string, unknown> | null {
  const chunk = data.chunk;
  return chunk && typeof chunk === 'object' && !Array.isArray(chunk)
    ? chunk as Record<string, unknown>
    : null;
}

function assistantChunkTypeOf(data: Record<string, unknown>): string {
  return textValue(assistantChunkOf(data)?.type).trim().toLowerCase();
}

function assistantChunkTextOf(data: Record<string, unknown>): string {
  const chunk = assistantChunkOf(data);
  return textValue(
    chunk?.text
      ?? chunk?.content
      ?? data.delta
      ?? data.text
      ?? data.content,
  );
}

function assistantChunkStatusOf(data: Record<string, unknown>): string {
  const chunk = assistantChunkOf(data);
  return textValue(chunk?.status ?? data.status).toLowerCase();
}

function assistantChunkKindOf(data: Record<string, unknown>): 'reasoning' | 'text' | 'other' {
  const type = assistantChunkTypeOf(data);
  if (type === 'reasoning-delta' || type === 'reasoning') return 'reasoning';
  if (type === 'text-delta' || type === 'text' || !type) return 'text';
  if (type === 'block-start') {
    const block = assistantChunkOf(data)?.block;
    const blockType = block && typeof block === 'object' && !Array.isArray(block)
      ? textValue((block as Record<string, unknown>).type).toLowerCase()
      : '';
    if (blockType === 'reasoning') return 'reasoning';
    if (blockType === 'text') return 'text';
  }
  return 'other';
}

function contentBlocksOf(data: Record<string, unknown>): readonly unknown[] {
  const message = data.message;
  const content = data.content
    ?? (message && typeof message === 'object' && !Array.isArray(message)
      ? (message as Record<string, unknown>).content
      : undefined);
  return Array.isArray(content) ? content : [];
}

function blockText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const block = value as Record<string, unknown>;
  return textValue(block.text ?? block.content);
}

export function assistantTextFromEventData(data: Record<string, unknown>): string {
  const blocks = contentBlocksOf(data);
  if (blocks.length > 0) {
    return blocks
      .filter((block) => (
        !block
        || typeof block !== 'object'
        || String((block as Record<string, unknown>).type ?? 'text') === 'text'
      ))
      .map(blockText)
      .filter(Boolean)
      .join('');
  }
  return textValue(
    data.content
      ?? (data.message && typeof data.message === 'object'
        ? (data.message as Record<string, unknown>).content
        : undefined),
  );
}

function reasoningBlocksOf(data: Record<string, unknown>): Array<{ key: string; text: string }> {
  return contentBlocksOf(data)
    .flatMap((block, index) => {
      if (!block || typeof block !== 'object' || Array.isArray(block)) return [];
      const value = block as Record<string, unknown>;
      if (value.type !== 'reasoning') return [];
      const text = blockText(value);
      return text ? [{ key: String(value.index ?? index), text }] : [];
    });
}

function assistantBlockOrderOf(data: Record<string, unknown>): number {
  const blocks = contentBlocksOf(data);
  const textIndex = blocks.findIndex((block) => (
    !block
    || typeof block !== 'object'
    || String((block as Record<string, unknown>).type ?? 'text') === 'text'
  ));
  return textIndex >= 0 ? textIndex : blocks.length;
}

function parentCallIdOf(data: Record<string, unknown>): string | undefined {
  const value = data.parent_call_id ?? data.parentCallId ?? data.parent_call ?? data.parentId;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function toolNodeKeyOf(
  event: AgentRuntimeEvent,
  callId: string,
  fallbackSeq: number,
): string {
  if (callId) return `tool:${callId}`;
  const sourceSeq = event.sourceEventSeqs?.find((value) => Number.isFinite(value));
  return `tool:${sourceSeq ?? event.seq ?? event.sessionSeq ?? fallbackSeq}`;
}

function reasoningBlockKeyOf(data: Record<string, unknown>): string {
  const value = data.block_id
    ?? data.blockId
    ?? data.reasoning_id
    ?? data.reasoningId
    ?? assistantChunkOf(data)?.index
    ?? data.index;
  return value == null || String(value).trim() === '' ? '0' : String(value);
}

function mergeUsageSummary(
  summary: AgentCacheSummary,
  usage: AgentStepUsage,
): AgentCacheSummary {
  const promptTokens = numberValue(usage.prompt_tokens);
  if (promptTokens <= 0) return summary;
  const cacheReadTokens = Math.max(0, numberValue(usage.cache_read_tokens));
  const uncachedInputTokens = Math.max(
    0,
    numberValue(usage.uncached_input_tokens, Math.max(0, promptTokens - cacheReadTokens)),
  );
  const nextPromptTokens = summary.promptTokens + promptTokens;
  const nextCacheReadTokens = summary.cacheReadTokens + cacheReadTokens;
  const isWarmSample = cacheReadTokens > 0;
  const warmPromptTokens = summary.warmPromptTokens + (isWarmSample ? promptTokens : 0);
  const warmCacheReadTokens = summary.warmCacheReadTokens + (isWarmSample ? cacheReadTokens : 0);
  return {
    ...summary,
    sampleCount: summary.sampleCount + 1,
    promptTokens: nextPromptTokens,
    uncachedInputTokens: summary.uncachedInputTokens + uncachedInputTokens,
    cacheReadTokens: nextCacheReadTokens,
    completionTokens: summary.completionTokens + Math.max(0, numberValue(usage.completion_tokens)),
    cacheHitRate: nextPromptTokens > 0 ? nextCacheReadTokens / nextPromptTokens : 0,
    lastCacheHitRate: promptTokens > 0 ? cacheReadTokens / promptTokens : 0,
    warmPromptTokens,
    warmCacheReadTokens,
    warmCacheHitRate: warmPromptTokens > 0 ? warmCacheReadTokens / warmPromptTokens : 0,
    ...(usage.provider ? { provider: textValue(usage.provider) } : {}),
    ...(usage.model ? { model: textValue(usage.model) } : {}),
    ...(usage.request_prefix_hash
      ? { lastRequestPrefixHash: textValue(usage.request_prefix_hash) }
      : {}),
  };
}

function scopedKey(event: AgentRuntimeEvent, localKey: string): string {
  const runId = textValue(event.runId);
  return runId ? `${runId}:${localKey}` : localKey;
}

function eventCursorOf(event: AgentRuntimeEvent): number | null {
  const value = event.sessionSeq ?? event.seq;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function eventIdentityOf(event: AgentRuntimeEvent): string | null {
  const cursor = eventCursorOf(event);
  if (cursor === null) return null;
  return `${textValue(event.runId) || '_'}:${event.type}:${cursor}`;
}

function rememberEventKey(
  keys: readonly string[],
  key: string | null,
): readonly string[] {
  if (!key || keys.includes(key)) return keys;
  const next = [...keys, key];
  return next.length > 4096 ? next.slice(-4096) : next;
}

function replaceNode(
  nodes: readonly AgentConversationNode[],
  key: string,
  update: (node: AgentConversationNode | undefined) => AgentConversationNode,
): readonly AgentConversationNode[] {
  const index = nodes.findIndex(node => node.key === key);
  if (index < 0) return [...nodes, update(undefined)];
  const next = [...nodes];
  next[index] = update(next[index]);
  return next;
}

function completeReasoningForStep(
  nodes: readonly AgentConversationNode[],
  turn: number,
  step: number,
  boundarySeq?: number | null,
  partial = false,
): readonly AgentConversationNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    if (node.kind !== 'reasoning' || node.turn !== turn || node.step !== step || node.streaming !== true) {
      return node;
    }
    changed = true;
    return {
      ...node,
      streaming: false,
      ...(partial ? { partial: true } : {}),
      ...(boundarySeq !== null && boundarySeq !== undefined
        ? {
            lastEventSeq: Math.max(
              node.lastEventSeq ?? Number.NEGATIVE_INFINITY,
              boundarySeq,
            ),
          }
        : {}),
    };
  });
  return changed ? next : nodes;
}

function nodeForEvent(event: AgentRuntimeEvent, fallbackSeq = 0): AgentConversationNode | null {
  const data = event.data;
  const turn = numberValue(data.turn);
  const step = numberValue(data.step);
  const seq = presentationSeqOf(event, fallbackSeq);

  if (event.type === 'turn/start') {
    const eventCursor = eventCursorOf(event);
    return {
      kind: 'turn',
      key: scopedKey(event, `turn:${turn}`),
      seq,
      turn,
      status: 'running',
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    };
  }
  if (event.type === 'step/start') {
    const eventCursor = eventCursorOf(event);
    return {
      kind: 'step',
      key: scopedKey(event, `step:${turn}:${step}`),
      seq,
      turn,
      step,
      status: 'running',
      ...(data.request_prefix_hash
        ? { requestPrefixHash: textValue(data.request_prefix_hash) }
        : {}),
      ...(data.context_compaction && typeof data.context_compaction === 'object'
        ? { contextCompaction: data.context_compaction as AgentStepUsage }
        : {}),
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    };
  }
  if (event.type === 'user/message') {
    return {
      kind: 'user',
      key: scopedKey(event, `user:${seq}`),
      seq,
      turn,
      step,
      content: textValue(data.content),
    };
  }
  if (event.type === 'assistant/chunk' || event.type === 'assistant/message') {
    if (event.type === 'assistant/chunk' && assistantChunkKindOf(data) !== 'text') {
      if (assistantChunkKindOf(data) !== 'reasoning') return null;
      const eventCursor = eventCursorOf(event);
      return {
        kind: 'reasoning',
        key: scopedKey(event, `reasoning:${turn}:${step}:${reasoningBlockKeyOf(data)}`),
        seq,
        turn,
        step,
        content: assistantChunkTextOf(data),
        streaming: assistantChunkTypeOf(data) !== 'block-end',
        ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
      };
    }
    return {
      kind: 'assistant',
      key: scopedKey(event, `assistant:${turn}:${step}`),
      seq,
      turn,
      step,
      content: event.type === 'assistant/chunk'
        ? assistantChunkTextOf(data)
        : assistantTextFromEventData(data),
      ...(event.type === 'assistant/message' && contentBlocksOf(data).length > 0
        ? { blockOrder: assistantBlockOrderOf(data) }
        : {}),
      streaming: event.type === 'assistant/chunk',
    };
  }
  if (event.type === 'assistant/reasoning') {
    const eventCursor = eventCursorOf(event);
    return {
      kind: 'reasoning',
      key: scopedKey(event, `reasoning:${turn}:${step}:${reasoningBlockKeyOf(data)}`),
      seq,
      turn,
      step,
      content: textValue(data.delta ?? data.text ?? data.content ?? data.reasoning_content),
      streaming: data.done !== true && data.streaming !== false,
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    };
  }
  if (event.type === 'tool/call') {
    const callId = textValue(data.call_id ?? data.tool_call_id);
    const eventCursor = eventCursorOf(event);
    return {
      kind: 'tool',
      key: scopedKey(event, toolNodeKeyOf(event, callId, seq)),
      seq,
      turn,
      step,
      callId,
      name: textValue(data.name ?? data.tool),
      parentCallId: parentCallIdOf(data),
      args: (data.arguments ?? data.input) as Record<string, unknown> | undefined,
      ...(Number.isFinite(Number(data.assistant_block_index))
        ? { assistantBlockIndex: Number(data.assistant_block_index) }
        : {}),
      detail: data.detail as Record<string, unknown> | undefined,
      summary: textValue(data.summary),
      status: 'running',
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    };
  }
  return null;
}

export function applyAgentRuntimeEvent(
  previous: AgentConversationSnapshot,
  event: AgentRuntimeEvent,
): AgentConversationSnapshot {
  const eventRunId = textValue(event.runId);
  const eventKey = eventIdentityOf(event);
  const processedEventKeys = previous.processedEventKeys ?? [];
  if (eventKey && processedEventKeys.includes(eventKey)) return previous;

  const data = event.data;
  const turn = numberValue(data.turn);
  const step = numberValue(data.step);
  const fallbackPresentationSeq = Math.max(previous.lastSeq + 1, 1);
  const turnKey = scopedKey(event, `turn:${turn}`);
  const stepKey = scopedKey(event, `step:${turn}:${step}`);
  const assistantKey = scopedKey(event, `assistant:${turn}:${step}`);
  let nodes = previous.nodes;
  let activeTurn = previous.activeTurn;
  let activeStep = previous.activeStep;
  let cacheSummary = previous.cacheSummary ?? emptyCacheSummary();
  const candidate = nodeForEvent(event, fallbackPresentationSeq);
  const eventCursor = eventCursorOf(event);
  const eventRunCursor = numberValue(
    event.sessionSeq ?? event.seq ?? event.createdAt,
    fallbackPresentationSeq,
  );
  const previousRunCursor = Number.isFinite(previous.lastRunCursor)
    ? previous.lastRunCursor
    : previous.nodes.reduce(
        (max, node) => Math.max(max, Number(node.seq) || 0),
        0,
      );
  const isRunBoundary = event.type === 'turn/start' || event.type === 'user/message';
  const runAdvances = Boolean(
    eventRunId
      && (
        !previous.lastRunId
        || eventRunId === previous.lastRunId
        || (
          eventRunId !== previous.lastRunId
          && (
            event.sessionSeq !== undefined
              ? eventRunCursor >= previousRunCursor
              : isRunBoundary
          )
        )
      ),
  );
  const eventBelongsToLatestRun = !eventRunId
    || !previous.lastRunId
    || eventRunId === previous.lastRunId
    || runAdvances;
  const updatesLatestRunActivity = eventBelongsToLatestRun
    && (
      !eventRunId
      || eventRunId !== previous.lastRunId
      || eventRunCursor >= previousRunCursor
    );

  if (event.type === 'request/header') {
    cacheSummary = {
      ...cacheSummary,
      ...(data.provider ? { provider: textValue(data.provider) } : {}),
      ...(data.model ? { model: textValue(data.model) } : {}),
      ...(data.request_prefix_hash
        ? { lastRequestPrefixHash: textValue(data.request_prefix_hash) }
        : {}),
    };
  } else if (event.type === 'llm/retry') {
    cacheSummary = {
      ...cacheSummary,
      retryCount: cacheSummary.retryCount + 1,
    };
  } else if (event.type === 'compaction/end' && data.status === 'completed') {
    cacheSummary = {
      ...cacheSummary,
      compactionCount: cacheSummary.compactionCount + 1,
    };
  } else if (event.type === 'step/start') {
    if (data.context_compaction && typeof data.context_compaction === 'object') {
      cacheSummary = mergeUsageSummary(
        cacheSummary,
        data.context_compaction as AgentStepUsage,
      );
    }
    if (data.provider || data.model || data.request_prefix_hash) {
      cacheSummary = {
        ...cacheSummary,
        ...(data.provider ? { provider: textValue(data.provider) } : {}),
        ...(data.model ? { model: textValue(data.model) } : {}),
        ...(data.request_prefix_hash
          ? { lastRequestPrefixHash: textValue(data.request_prefix_hash) }
          : {}),
      };
    }
  }

  if (event.type === 'turn/end') {
    const stopped = data.status === 'stopped' || data.status === 'aborted';
    nodes = completeReasoningForStep(nodes, turn, step, eventCursor, stopped);
    nodes = replaceNode(nodes, turnKey, node => ({
      ...(node?.kind === 'turn'
        ? node
        : { kind: 'turn', key: turnKey, seq: presentationSeqOf(event, fallbackPresentationSeq), turn, status: 'running' as const }),
      kind: 'turn',
      status: data.status === 'stopped' ? 'stopped' : data.status === 'error' ? 'error' : 'completed',
      reason: data.reason,
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
    if (updatesLatestRunActivity) {
      activeTurn = null;
      activeStep = null;
    }
  } else if (event.type === 'step/end') {
    const stopped = data.status === 'stopped' || data.status === 'aborted';
    nodes = completeReasoningForStep(nodes, turn, step, eventCursor, stopped);
    nodes = replaceNode(nodes, stepKey, node => ({
      ...(node?.kind === 'step'
        ? node
        : { kind: 'step', key: stepKey, seq: presentationSeqOf(event, fallbackPresentationSeq), turn, step, status: 'running' as const }),
      kind: 'step',
      status: data.status === 'stopped'
        ? 'stopped'
        : data.status === 'error'
          ? 'error'
          : 'completed',
      ...(data.error ? { error: textValue(data.error) } : {}),
      ...(data.usage && typeof data.usage === 'object'
        ? { usage: data.usage as AgentStepUsage }
        : {}),
      ...(data.request_prefix_hash
        ? { requestPrefixHash: textValue(data.request_prefix_hash) }
        : {}),
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
    if (updatesLatestRunActivity) activeStep = null;
    if (data.usage && typeof data.usage === 'object') {
      cacheSummary = mergeUsageSummary(
        cacheSummary,
        data.usage as AgentStepUsage,
      );
    }
  } else if (event.type === 'assistant/chunk') {
    const chunkType = assistantChunkTypeOf(data);
    const chunkKind = assistantChunkKindOf(data);
    const reasoningKey = scopedKey(
      event,
      `reasoning:${turn}:${step}:${reasoningBlockKeyOf(data)}`,
    );
    const existingReasoning = nodes.find(
      (node): node is AgentReasoningNode => node.kind === 'reasoning' && node.key === reasoningKey,
    );
    if (chunkKind === 'reasoning' || (chunkType === 'block-end' && existingReasoning)) {
      const existing = existingReasoning;
      if (
        existing
        && eventCursor !== null
        && existing.lastEventSeq !== undefined
        && eventCursor <= existing.lastEventSeq
      ) {
        return previous;
      }
      if (chunkType === 'block-start') {
        return {
          ...previous,
          revision: previous.revision + 1,
          lastSeq: Math.max(previous.lastSeq, numberValue(event.seq)),
          processedEventKeys: rememberEventKey(processedEventKeys, eventKey),
        };
      }
      if (chunkType === 'block-end') {
        const partial = assistantChunkStatusOf(data) === 'aborted'
          || assistantChunkStatusOf(data) === 'partial';
        nodes = replaceNode(nodes, reasoningKey, node => (
          node?.kind === 'reasoning'
            ? {
                ...node,
                streaming: false,
                ...(partial ? { partial: true } : {}),
                ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
              }
            : node ?? {
                kind: 'reasoning',
                key: reasoningKey,
                seq: presentationSeqOf(event, fallbackPresentationSeq),
                turn,
                step,
                content: '',
                streaming: false,
                ...(partial ? { partial: true } : {}),
              }
        ) as AgentConversationNode);
      } else {
        const delta = assistantChunkTextOf(data);
        nodes = replaceNode(nodes, reasoningKey, node => ({
          ...(node?.kind === 'reasoning'
            ? node
            : {
                kind: 'reasoning',
                key: reasoningKey,
                seq: presentationSeqOf(event, fallbackPresentationSeq),
                turn,
                step,
                content: '',
              }),
          kind: 'reasoning',
          content: `${node?.kind === 'reasoning' ? node.content : ''}${delta}`,
          streaming: true,
          ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
        }) as AgentConversationNode);
      }
    } else if (chunkKind === 'other') {
      // Tool-call and lifecycle chunks are runtime facts, not chat text.
    } else {
      nodes = completeReasoningForStep(nodes, turn, step, eventCursor);
    const existing = nodes.find(
      (node): node is Extract<AgentConversationNode, { kind: 'user' | 'assistant' }> => (
        node.kind === 'assistant' && node.key === assistantKey
      ),
    );
    if (
      existing
      && (
        existing.surfaceFinalized === true
        || (
          eventCursor !== null
          && existing.lastEventSeq !== undefined
          && eventCursor <= existing.lastEventSeq
        )
      )
    ) {
      return previous;
    }
    nodes = replaceNode(nodes, assistantKey, node => ({
      ...(node?.kind === 'assistant'
        ? node
        : {
            kind: 'assistant',
            key: assistantKey,
            seq: presentationSeqOf(event, fallbackPresentationSeq),
            turn,
            step,
            content: '',
          }),
      kind: 'assistant',
      content: `${node?.kind === 'assistant' ? node.content : ''}${assistantChunkTextOf(data)}`,
      streaming: true,
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
    }
  } else if (event.type === 'assistant/message') {
    const aborted = String(data.status || '').toLowerCase() === 'aborted'
      || String(data.status || '').toLowerCase() === 'partial';
    nodes = completeReasoningForStep(nodes, turn, step, eventCursor, aborted);
    const existing = nodes.find(
      (node): node is Extract<AgentConversationNode, { kind: 'user' | 'assistant' }> => (
        node.kind === 'assistant' && node.key === assistantKey
      ),
    );
    if (
      existing
      && eventCursor !== null
      && existing.lastEventSeq !== undefined
      && eventCursor < existing.lastEventSeq
    ) {
      return previous;
    }
    nodes = replaceNode(nodes, assistantKey, node => ({
      ...(node?.kind === 'assistant'
        ? node
        : {
            kind: 'assistant',
            key: assistantKey,
            seq: presentationSeqOf(event, fallbackPresentationSeq),
            turn,
            step,
            content: '',
      }),
      kind: 'assistant',
      seq: presentationSeqOf(event, fallbackPresentationSeq),
      content: assistantTextFromEventData(data),
      ...(contentBlocksOf(data).length > 0
        ? { blockOrder: assistantBlockOrderOf(data) }
        : {}),
      streaming: false,
      surfaceFinalized: true,
      ...(String(data.status || '').toLowerCase() === 'aborted'
        ? { partial: true }
        : {}),
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
    for (const reasoning of reasoningBlocksOf(data)) {
      const reasoningKey = scopedKey(
        event,
        `reasoning:${turn}:${step}:${reasoning.key}`,
      );
      nodes = replaceNode(nodes, reasoningKey, node => ({
        ...(node?.kind === 'reasoning'
          ? node
          : {
              kind: 'reasoning',
              key: reasoningKey,
              seq: presentationSeqOf(event, fallbackPresentationSeq),
              turn,
              step,
              content: '',
            }),
        kind: 'reasoning',
        content: reasoning.text,
        blockOrder: Number(reasoning.key) || 0,
        streaming: false,
        ...(String(data.status || '').toLowerCase() === 'aborted'
          ? { partial: true }
          : {}),
        ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
      }) as AgentConversationNode);
    }
  } else if (event.type === 'assistant/reasoning') {
    const reasoningKey = scopedKey(
      event,
      `reasoning:${turn}:${step}:${reasoningBlockKeyOf(data)}`,
    );
    const existing = nodes.find(
      (node): node is AgentReasoningNode => node.kind === 'reasoning' && node.key === reasoningKey,
    );
    if (
      existing
      && eventCursor !== null
      && existing.lastEventSeq !== undefined
      && eventCursor <= existing.lastEventSeq
    ) {
      return previous;
    }
    const delta = textValue(data.delta ?? data.text ?? data.content ?? data.reasoning_content);
    nodes = replaceNode(nodes, reasoningKey, node => ({
      ...(node?.kind === 'reasoning'
        ? node
        : {
            kind: 'reasoning',
            key: reasoningKey,
            seq: presentationSeqOf(event, fallbackPresentationSeq),
            turn,
            step,
            content: '',
          }),
      kind: 'reasoning',
      content: `${node?.kind === 'reasoning' ? node.content : ''}${delta}`,
      streaming: data.done !== true && data.streaming !== false,
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
  } else if (event.type === 'tool/result') {
    nodes = completeReasoningForStep(nodes, turn, step, eventCursor);
    const callId = textValue(data.call_id ?? data.tool_call_id);
    const toolKey = scopedKey(event, toolNodeKeyOf(event, callId, fallbackPresentationSeq));
    const existing = nodes.find(
      (node): node is AgentToolNode => node.kind === 'tool' && node.key === toolKey,
    );
    if (
      existing
      && eventCursor !== null
      && existing.lastEventSeq !== undefined
      && eventCursor <= existing.lastEventSeq
    ) {
      return previous;
    }
    nodes = replaceNode(nodes, toolKey, node => ({
      ...(node?.kind === 'tool'
        ? node
        : {
            kind: 'tool',
            key: toolKey,
            seq: presentationSeqOf(event, fallbackPresentationSeq),
            turn,
            step,
            callId,
            name: textValue(data.name ?? data.tool),
      parentCallId: parentCallIdOf(data),
      ...(Number.isFinite(Number(data.assistant_block_index))
        ? { assistantBlockIndex: Number(data.assistant_block_index) }
        : {}),
            status: 'running' as const,
          }),
      kind: 'tool',
      status: data.success === false ? 'error' : 'completed',
      result: textValue(data.output_preview ?? data.content ?? (data.result as Record<string, unknown> | undefined)?.content),
      detail: data.detail as Record<string, unknown> | undefined,
      ...(data.summary ? { summary: textValue(data.summary) } : {}),
      ...(parentCallIdOf(data) ? { parentCallId: parentCallIdOf(data) } : {}),
      ...(data.error ? { error: textValue(data.error) } : {}),
      ...(eventCursor !== null ? { lastEventSeq: eventCursor } : {}),
    }) as AgentConversationNode);
  } else if (candidate !== null) {
    if (candidate.kind === 'tool') {
      nodes = completeReasoningForStep(nodes, turn, step, eventCursor);
    }
    nodes = replaceNode(nodes, candidate.key, node => {
      if (
        (candidate.kind === 'turn' || candidate.kind === 'step')
        && node?.kind === candidate.kind
        && eventCursor !== null
        && node.lastEventSeq !== undefined
        && eventCursor <= node.lastEventSeq
      ) {
        return node;
      }
      if (candidate.kind === 'assistant' && node?.kind === 'assistant') {
        return { ...node, content: `${node.content}${candidate.content}`, streaming: candidate.streaming };
      }
      if (candidate.kind === 'tool' && node?.kind === 'tool') {
        if (
          candidate.lastEventSeq !== undefined
          && node.lastEventSeq !== undefined
          && candidate.lastEventSeq < node.lastEventSeq
        ) {
          return node;
        }
        return {
          ...candidate,
          status: node.status === 'error' || node.status === 'completed'
            ? node.status
            : candidate.status,
          ...(node.result !== undefined ? { result: node.result } : {}),
          ...(node.error !== undefined ? { error: node.error } : {}),
          ...(node.detail !== undefined ? { detail: node.detail } : {}),
        };
      }
      return candidate;
    });
    if (updatesLatestRunActivity && event.type === 'turn/start') activeTurn = turn;
    if (updatesLatestRunActivity && event.type === 'step/start') activeStep = step;
  }

  return {
    sessionId: previous.sessionId,
    revision: previous.revision + 1,
    lastSeq: Math.max(previous.lastSeq, numberValue(event.seq)),
    lastRunId: runAdvances ? eventRunId || previous.lastRunId : previous.lastRunId,
    lastRunCursor: runAdvances && eventRunId !== previous.lastRunId
      ? eventRunCursor
      : Math.max(previousRunCursor, eventRunCursor),
    activeTurn,
    activeStep,
    cacheSummary,
    nodes,
    processedEventKeys: rememberEventKey(processedEventKeys, eventKey),
  };
}
