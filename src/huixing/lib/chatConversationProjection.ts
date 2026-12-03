import type {
  ChatMessageTimelineItem,
  ChatTimelineItem,
  ChatToolCallTimelineItem,
  ChatToolResultTimelineItem,
} from '../types';
import { normalizeChatTimeline } from './chatTimeline';
import {
  reasoningNodes,
  toolCallRoots,
  type AgentConversationNode,
  type AgentConversationSnapshot,
  type AgentReasoningNode,
  type AgentToolNode,
} from './agentConversationRuntime';

export type ChatConversationViewNode =
  | {
      kind: 'message';
      key: string;
      anchorSeq: number;
      item: ChatMessageTimelineItem;
      showAssistantHeader: boolean;
    }
  | {
      kind: 'reasoning';
      key: string;
      anchorSeq: number;
      node: AgentReasoningNode;
      showAssistantHeader: boolean;
    }
  | {
      kind: 'tool';
      key: string;
      anchorSeq: number;
      root: AgentToolNode;
      cardItem?: ChatToolResultTimelineItem;
      showAssistantHeader: boolean;
    }
  | {
      kind: 'card';
      key: string;
      anchorSeq: number;
      item: ChatToolResultTimelineItem;
      showAssistantHeader: boolean;
  };

export interface ChatConversationWindow {
  nodes: ChatConversationViewNode[];
  hasMore: boolean;
}

const HIDDEN_REQUIREMENT_TOOLS = new Set(['requirement_collection', 'collect_requirement']);

function sequenceOf(item: ChatTimelineItem, fallback: number): number {
  return typeof item.seq === 'number'
    ? item.seq
    : typeof item.createdAt === 'number'
      ? item.createdAt
      : fallback;
}

function isVisibleMessage(item: ChatTimelineItem): item is ChatMessageTimelineItem {
  return item.kind === 'message' && item.visibility !== 'internal' && item.content.trim().length > 0;
}

function hasToolAttachment(item: ChatTimelineItem): boolean {
  return item.kind === 'tool_result'
    && (Boolean(item.cardType && item.cardData) || Boolean(item.resources?.length));
}

function isRenderableLegacyTool(item: ChatTimelineItem): boolean {
  if (item.kind !== 'tool_call' && item.kind !== 'tool_result') return false;
  if (
    HIDDEN_REQUIREMENT_TOOLS.has(item.tool)
    && !hasToolAttachment(item)
  ) return false;
  if (item.source === 'canonical' && !hasToolAttachment(item)) {
    return false;
  }
  // Canonical internal results are runtime facts. Their root tool node below
  // is the only renderer input; legacy/local results remain compatible.
  if (item.kind === 'tool_result' && item.source === 'canonical' && item.visibility === 'internal') {
    return false;
  }
  return true;
}

function dedupeLegacyResults(
  results: readonly ChatToolResultTimelineItem[],
): ChatToolResultTimelineItem[] {
  const byCallId = new Map<string, ChatToolResultTimelineItem>();
  const withoutCallId: ChatToolResultTimelineItem[] = [];

  for (const result of results) {
    if (!result.toolCallId) {
      withoutCallId.push(result);
      continue;
    }

    const previous = byCallId.get(result.toolCallId);
    if (
      !previous
      || (!previous.cardType && result.cardType)
      || (!previous.resources?.length && result.resources?.length)
      || (
        Boolean(previous.cardType) === Boolean(result.cardType)
        && Boolean(previous.resources?.length) === Boolean(result.resources?.length)
        && sequenceOf(result, 0) >= sequenceOf(previous, 0)
      )
    ) {
      byCallId.set(result.toolCallId, result);
    }
  }

  return [...byCallId.values(), ...withoutCallId].sort(
    (left, right) => sequenceOf(left, 0) - sequenceOf(right, 0),
  );
}

type SnapshotAssistantNode = Extract<AgentConversationNode, { kind: 'user' | 'assistant' }>;

function snapshotAssistantId(node: SnapshotAssistantNode): string {
  return `canonical:${node.key}`;
}

function snapshotAssistantRunId(node: SnapshotAssistantNode): string | undefined {
  const suffix = `:assistant:${node.turn}:${node.step}`;
  const index = node.key.lastIndexOf(suffix);
  return index > 0 ? node.key.slice(0, index) : undefined;
}

function rootFromLegacy(
  call: ChatToolCallTimelineItem | undefined,
  result: ChatToolResultTimelineItem | undefined,
  fallbackSeq: number,
): AgentToolNode {
  const tool = call?.tool ?? result?.tool ?? 'tool';
  const callId = call?.toolCallId ?? result?.toolCallId ?? '';
  const status = result
    ? result.content.toLowerCase().includes('失败') || result.content.toLowerCase().includes('error')
      ? 'error'
      : 'completed'
    : call?.status === 'error'
      ? 'error'
      : call?.status === 'done'
        ? 'completed'
        : 'running';
  return {
    kind: 'tool',
    key: `legacy-tool:${call?.id ?? result?.id ?? fallbackSeq}`,
    seq: sequenceOf(call ?? result!, fallbackSeq),
    turn: 0,
    step: 0,
    callId,
    name: tool,
    args: call?.args,
    detail: result?.detail ?? call?.detail,
    summary: result?.summary ?? call?.summary,
    status,
    result: result?.content ?? call?.result,
    error: status === 'error' ? result?.content ?? call?.result : undefined,
  };
}

function compareNodes(
  left: Pick<ChatConversationViewNode, 'anchorSeq' | 'kind' | 'key'>,
  right: Pick<ChatConversationViewNode, 'anchorSeq' | 'kind' | 'key'>,
): number {
  if (left.anchorSeq !== right.anchorSeq) return left.anchorSeq - right.anchorSeq;
  const rank = (kind: ChatConversationViewNode['kind']): number => {
    if (kind === 'reasoning') return 0;
    if (kind === 'message') return 1;
    if (kind === 'tool') return 2;
    return 3;
  };
  return rank(left.kind) - rank(right.kind) || left.key.localeCompare(right.key);
}

function withAssistantHeaders(
  nodes: readonly ChatConversationViewNode[],
): ChatConversationViewNode[] {
  // The conversation stream is the assistant identity. Repeating an AI
  // header above every lifecycle row breaks the DSH-style reading rhythm.
  return nodes.map((node) => ({ ...node, showAssistantHeader: false }));
}

function isOptimisticUserNode(node: ChatConversationViewNode): boolean {
  return node.kind === 'message'
    && node.item.role === 'user'
    && String(node.item.id).startsWith('optimistic_user_');
}

function isOptimisticUserTimelineItem(item: ChatTimelineItem): item is ChatMessageTimelineItem {
  return item.kind === 'message'
    && item.role === 'user'
    && String(item.id).startsWith('optimistic_user_');
}

function userMessageSourcePriority(item: ChatMessageTimelineItem): number {
  if (item.source === 'canonical') return 3;
  if (String(item.id).startsWith('optimistic_user_')) return 2;
  if (item.source === 'local') return 1;
  return 0;
}

function isDuplicateUserMessage(
  left: ChatMessageTimelineItem,
  right: ChatMessageTimelineItem,
  snapshot: AgentConversationSnapshot | null | undefined,
): boolean {
  if (left.content.trim() !== right.content.trim()) return false;

  const leftCanonical = left.source === 'canonical';
  const rightCanonical = right.source === 'canonical';
  if (leftCanonical && rightCanonical) {
    return Boolean(
      left.runId
      && right.runId
      && left.runId === right.runId
      && left.turn !== undefined
      && right.turn !== undefined
      && left.step !== undefined
      && right.step !== undefined
      && left.turn === right.turn
      && left.step === right.step,
    );
  }

  // A local optimistic row and its durable canonical row can have different
  // ids and sequence values. Only collapse this cross-source case when the
  // local row is explicitly optimistic; two ordinary history rows with the
  // same text may be legitimate repeated prompts.
  if (leftCanonical !== rightCanonical) {
    const canonical = leftCanonical ? left : right;
    const fallback = leftCanonical ? right : left;
    if (isOptimisticUserTimelineItem(fallback)) {
      return canonical.runId === snapshot?.lastRunId
        || (
          canonical.seq !== undefined
          && fallback.seq !== undefined
          && canonical.seq >= fallback.seq
        );
    }

    // Legacy and canonical history normally share the session cursor. This
    // avoids collapsing two distinct prompts sent close together.
    return left.seq !== undefined
      && right.seq !== undefined
      && left.seq === right.seq;
  }

  return false;
}

function dedupeUserMessages(
  items: readonly ChatTimelineItem[],
  snapshot: AgentConversationSnapshot | null | undefined,
): ChatTimelineItem[] {
  const result: ChatTimelineItem[] = [];

  for (const item of items) {
    if (item.kind !== 'message' || item.role !== 'user') {
      result.push(item);
      continue;
    }

    const duplicateIndex = result.findIndex((candidate) => (
      candidate.kind === 'message'
      && candidate.role === 'user'
      && isDuplicateUserMessage(candidate, item, snapshot)
    ));
    if (duplicateIndex < 0) {
      result.push(item);
      continue;
    }

    const previous = result[duplicateIndex];
    if (
      previous.kind === 'message'
      && userMessageSourcePriority(item) > userMessageSourcePriority(previous)
    ) {
      // Keep the original array position so replacing an optimistic row does
      // not move the user's prompt across the active run boundary.
      result[duplicateIndex] = item;
    }
  }

  return result;
}

function mergeTimelineSources(
  pinned: readonly ChatTimelineItem[],
  tail: readonly ChatTimelineItem[],
): ChatTimelineItem[] {
  const seenIds = new Set<string>();
  const merged: ChatTimelineItem[] = [];

  for (const item of [...pinned, ...tail]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    merged.push(item);
  }

  return merged;
}

function belongsToCurrentRun(
  node: ChatConversationViewNode,
  snapshot: AgentConversationSnapshot | null | undefined,
): boolean {
  const runId = snapshot?.lastRunId?.trim();
  if (!runId) return false;
  const prefix = `${runId}:`;
  if (node.kind === 'tool') return node.root.key.startsWith(prefix);
  if (node.kind === 'reasoning') return node.key.startsWith(prefix);
  if (node.kind === 'message' || node.kind === 'card') {
    return node.item.source === 'canonical'
      && node.item.id.includes(`canonical:${runId}:`);
  }
  return false;
}

/**
 * A pending local user message has no durable session sequence yet. Keep it
 * at the boundary of the active run instead of comparing its wall-clock
 * timestamp with the run-local tool sequence.
 */
function placePendingUserBeforeCurrentRun(
  nodes: readonly ChatConversationViewNode[],
  snapshot: AgentConversationSnapshot | null | undefined,
): ChatConversationViewNode[] {
  const pending = nodes.filter(isOptimisticUserNode);
  if (pending.length === 0 || !snapshot?.lastRunId) return [...nodes];

  const currentRun = nodes.filter(node => belongsToCurrentRun(node, snapshot));
  if (currentRun.length === 0) return [...nodes];

  const history = nodes.filter(node => (
    !isOptimisticUserNode(node) && !belongsToCurrentRun(node, snapshot)
  ));
  return [
    ...history.sort(compareNodes),
    ...pending.sort(compareNodes),
    ...currentRun.sort(compareNodes),
  ];
}

/**
 * Project the durable surface plus runtime tool nodes into renderable chat
 * nodes. This mirrors dsh's boundary: messages/cards are surface nodes,
 * tool/call and tool/result are one root lifecycle, and nested calls stay
 * below that root instead of becoming sibling chat rows.
 */
function projectChatConversationUnbounded(
  timeline: readonly ChatTimelineItem[],
  snapshot: AgentConversationSnapshot | null | undefined,
): ChatConversationViewNode[] {
  const ordered = dedupeUserMessages(normalizeChatTimeline([...timeline]), snapshot);
  const nodes: ChatConversationViewNode[] = [];
  const legacyCalls = ordered.filter(
    (item): item is ChatToolCallTimelineItem => (
      item.kind === 'tool_call'
      && item.source !== 'canonical'
    ),
  );
  const legacyResults = dedupeLegacyResults(
    ordered.filter(
      (item): item is ChatToolResultTimelineItem => (
        item.kind === 'tool_result'
        && item.source !== 'canonical'
        && isRenderableLegacyTool(item)
      ),
    ),
  );
  const consumedToolIds = new Set<string>();
  const consumedToolItems = new Set<string>();
  const attachedCardIds = new Set<string>();
  const legacyResultForCall = new Map<string, ChatToolResultTimelineItem>();
  const legacyCallForResult = new Map<string, ChatToolCallTimelineItem>();

  // Old tool rows may not have a callId. Pair those rows by occurrence within
  // the same tool instead of repeatedly selecting the first matching result.
  // A missing identity is a compatibility problem, not permission to reuse a
  // previous event.
  const resultsWithoutIdByTool = new Map<string, ChatToolResultTimelineItem[]>();
  for (const result of legacyResults) {
    if (result.toolCallId) continue;
    const queue = resultsWithoutIdByTool.get(result.tool) ?? [];
    queue.push(result);
    resultsWithoutIdByTool.set(result.tool, queue);
  }
  for (const call of legacyCalls) {
    let result: ChatToolResultTimelineItem | undefined;
    if (call.toolCallId) {
      result = legacyResults.find(candidate => candidate.toolCallId === call.toolCallId);
    } else {
      result = resultsWithoutIdByTool.get(call.tool)?.shift();
    }
    if (!result) continue;
    legacyResultForCall.set(call.id, result);
    legacyCallForResult.set(result.id, call);
  }

  // Pairing needs every legacy call, but rendering still hides internal
  // requirement calls unless their paired result carries a business card.
  const renderableLegacyCalls = legacyCalls.filter((call) => {
    const result = legacyResultForCall.get(call.id);
    return isRenderableLegacyTool(call)
      || Boolean(result && isRenderableLegacyTool(result));
  });

  ordered.forEach((item, index) => {
    const anchorSeq = sequenceOf(item, index + 1);
    if (isVisibleMessage(item)) {
      nodes.push({
        kind: 'message',
        key: item.id,
        anchorSeq,
        item,
        showAssistantHeader: false,
      });
      return;
    }
    if (item.kind !== 'tool_result' || !isRenderableLegacyTool(item)) return;
    if (item.cardType || item.resources?.length) {
      // Business cards are attached to their tool lifecycle below. They do
      // not become a competing top-level event in the conversation stream.
      return;
    }
    if (item.toolCallId && consumedToolIds.has(item.toolCallId)) return;
    const call = item.toolCallId
      ? renderableLegacyCalls.find((candidate) => candidate.toolCallId === item.toolCallId)
      : legacyCallForResult.get(item.id);
    const root = rootFromLegacy(call, item, anchorSeq);
    nodes.push({
      kind: 'tool',
      key: root.key,
      anchorSeq: sequenceOf(call ?? item, anchorSeq),
      root,
      showAssistantHeader: false,
    });
    if (item.toolCallId) consumedToolIds.add(item.toolCallId);
    if (call) consumedToolItems.add(call.id);
  });

  renderableLegacyCalls.forEach((call, index) => {
    if (
      (call.toolCallId && consumedToolIds.has(call.toolCallId))
      || consumedToolItems.has(call.id)
    ) return;
    const result = legacyResultForCall.get(call.id);
    if (result && hasToolAttachment(result)) {
      const root = rootFromLegacy(call, result, sequenceOf(call ?? result, index + 1));
      if (call) {
        nodes.push({
          kind: 'tool',
          key: root.key,
          anchorSeq: sequenceOf(call, index + 1),
          root,
          cardItem: result,
          showAssistantHeader: false,
        });
        attachedCardIds.add(result.id);
        if (call.toolCallId) consumedToolIds.add(call.toolCallId);
        consumedToolItems.add(call.id);
      } else {
        nodes.push({
          kind: 'card',
          key: `card:${result.id}`,
          anchorSeq: sequenceOf(result, sequenceOf(call, index + 1)),
          item: result,
          showAssistantHeader: false,
        });
        attachedCardIds.add(result.id);
      }
      return;
    }
    const root = rootFromLegacy(call, result, sequenceOf(call, index + 1));
    nodes.push({
      kind: 'tool',
      key: root.key,
      anchorSeq: sequenceOf(call, index + 1),
      root,
      showAssistantHeader: false,
    });
    if (call.toolCallId) consumedToolIds.add(call.toolCallId);
  });

  // Runtime snapshots can outlive a compacted/partially loaded surface
  // timeline. Keep a finalized assistant visible in that case instead of
  // rendering only the tool rows that survived replay.
  const projectedAssistants = ordered.filter((item): item is ChatMessageTimelineItem => (
    item.kind === 'message'
      && item.role === 'assistant'
      && item.content.trim().length > 0
  ));
  const projectedAssistantIds = new Set(projectedAssistants.map((item) => item.id));
  const snapshotNodes = snapshot?.nodes ?? [];
  for (const node of snapshotNodes) {
    if (node.kind !== 'assistant' || !node.content.trim()) continue;
    // The runtime snapshot and the surface timeline are two projections of
    // the same dsh assistant-step node. Match by identity, not by content:
    // chunks and the final message are allowed to have different text while
    // the step is settling, and must never produce a second visible row.
    const snapshotItemId = snapshotAssistantId(node);
    const snapshotRunId = snapshotAssistantRunId(node);
    const alreadyProjected = projectedAssistants.some((item) => {
      if (item.id === snapshotItemId) return true;
      if (item.source === 'canonical' && item.runId && snapshotRunId) {
        return item.runId === snapshotRunId
          && item.turn === node.turn
          && item.step === node.step;
      }
      // Older persisted timeline items do not carry canonical identity.
      // Content matching is only a compatibility fallback for those items;
      // canonical items must match by their run/step identity above.
      return item.source !== 'canonical'
        && item.content === node.content
        && (item.turn === undefined || item.turn === node.turn)
        && (item.step === undefined || item.step === node.step);
    });
    if (alreadyProjected || projectedAssistantIds.has(snapshotItemId)) continue;
    const item: ChatMessageTimelineItem = {
      kind: 'message',
      id: snapshotItemId,
      role: 'assistant',
      content: node.content,
      createdAt: node.seq,
      seq: node.seq,
      ...(node.lastEventSeq !== undefined ? { lastEventSeq: node.lastEventSeq } : {}),
      ...(snapshot?.lastRunId ? { runId: snapshot.lastRunId } : {}),
      turn: node.turn,
      step: node.step,
      ...(node.surfaceFinalized ? { surfaceFinalized: true } : {}),
      source: 'canonical',
      visibility: 'visible',
    };
    nodes.push({
      kind: 'message',
      key: item.id,
      anchorSeq: node.seq,
      item,
      showAssistantHeader: false,
    });
    projectedAssistants.push(item);
    projectedAssistantIds.add(snapshotItemId);
  }

  const timelineToolIds = new Set(
    [...legacyCalls, ...legacyResults]
      .map((item) => item.toolCallId)
      .filter((value): value is string => Boolean(value)),
  );
  for (const root of toolCallRoots(snapshot)) {
    const cardItem = ordered.find((item): item is ChatToolResultTimelineItem => (
      item.kind === 'tool_result'
      && hasToolAttachment(item)
      && item.toolCallId === root.callId
      && !attachedCardIds.has(item.id)
    ));
    // Requirement collection is internal unless it produced a business card.
    // Keep the lifecycle root when a card exists so repeated cards stay at
    // their own call position instead of becoming detached top-level nodes.
    if (HIDDEN_REQUIREMENT_TOOLS.has(root.name) && !cardItem) continue;
    if (root.callId && timelineToolIds.has(root.callId)) continue;
    nodes.push({
      kind: 'tool',
      key: `canonical-tool:${root.callId || root.key}`,
      anchorSeq: root.seq,
      root,
      cardItem,
      showAssistantHeader: false,
    });
    const attached = nodes.at(-1);
    if (attached?.kind === 'tool' && attached.cardItem) {
      attachedCardIds.add(attached.cardItem.id);
    }
  }

  for (const item of legacyResults) {
    if (
      item.kind !== 'tool_result'
      || !hasToolAttachment(item)
      || !isRenderableLegacyTool(item)
      || attachedCardIds.has(item.id)
    ) continue;
    nodes.push({
      kind: 'card',
      key: `card:${item.id}`,
      anchorSeq: sequenceOf(item, nodes.length + 1),
      item,
      showAssistantHeader: false,
    });
  }

  for (const node of reasoningNodes(snapshot)) {
    nodes.push({
      kind: 'reasoning',
      key: node.key,
      anchorSeq: node.seq,
      node,
      showAssistantHeader: false,
    });
  }

  return withAssistantHeaders(
    placePendingUserBeforeCurrentRun(nodes.sort(compareNodes), snapshot),
  );
}

function selectConversationWindow(
  nodes: readonly ChatConversationViewNode[],
  snapshot: AgentConversationSnapshot | null | undefined,
  maxNodes: number,
): ChatConversationWindow {
  if (!Number.isFinite(maxNodes) || maxNodes >= nodes.length) {
    return { nodes: [...nodes], hasMore: false };
  }

  const limit = Math.max(1, Math.floor(maxNodes));
  const activeRunNodes = nodes.filter((node) => belongsToCurrentRun(node, snapshot));
  const pendingNodes = nodes.filter(isOptimisticUserNode);
  const reservedKeys = new Set<string>();
  const selected: ChatConversationViewNode[] = [];

  // A dense run can contain many tool rows between the user's prompt and the
  // assistant's reply. Reserve the latest visible turn before filling the
  // remaining budget with runtime/history tail nodes.
  const latestUserIndex = [...nodes].findLastIndex((node) => (
    node.kind === 'message' && node.item.role === 'user'
  ));
  const latestTurnNodes: ChatConversationViewNode[] = [];
  if (latestUserIndex >= 0) {
    const latestUser = nodes[latestUserIndex];
    latestTurnNodes.push(latestUser);
    const latestAssistant = nodes
      .slice(latestUserIndex + 1)
      .findLast((node) => node.kind === 'message' && node.item.role === 'assistant');
    if (latestAssistant) latestTurnNodes.push(latestAssistant);
  }

  // Keep the live boundary intact, but cap a pathological run to the same
  // small surface budget. DSH keeps one stable root per lifecycle; the UI
  // should show the current run's tail, not every historical tool disclosure.
  const activeBudget = Math.max(0, limit - pendingNodes.length - latestTurnNodes.length);
  for (const node of activeRunNodes.slice(-activeBudget)) {
    reservedKeys.add(node.key);
    selected.push(node);
  }

  for (const node of latestTurnNodes) {
    if (reservedKeys.has(node.key)) continue;
    reservedKeys.add(node.key);
    selected.push(node);
  }

  for (const node of pendingNodes) {
    if (reservedKeys.has(node.key)) continue;
    reservedKeys.add(node.key);
    selected.push(node);
  }

  const historyBudget = Math.max(0, limit - selected.length);
  const historyNodes = nodes.filter((node) => !reservedKeys.has(node.key));
  for (const node of historyNodes.slice(-historyBudget)) {
    reservedKeys.add(node.key);
    selected.push(node);
  }

  const windowed = selected.sort(compareNodes);
  return {
    nodes: windowed,
    hasMore: reservedKeys.size < nodes.length,
  };
}

export function projectChatConversationWindow(
  timeline: readonly ChatTimelineItem[],
  snapshot: AgentConversationSnapshot | null | undefined,
  maxNodes: number,
): ChatConversationWindow {
  if (!Number.isFinite(maxNodes)) {
    return {
      nodes: projectChatConversationUnbounded(timeline, snapshot),
      hasMore: false,
    };
  }
  const limit = Math.max(1, Math.floor(maxNodes));
  const sourceLimit = Math.max(32, limit * 6);
  const sourceTimeline = timeline.length > sourceLimit
    ? mergeTimelineSources(
        timeline.filter(isOptimisticUserTimelineItem).slice(-4),
        timeline.slice(-sourceLimit),
      )
    : timeline;
  const sourceSnapshot = snapshot && snapshot.nodes.length > Math.max(64, limit * 8)
    ? {
        ...snapshot,
        nodes: snapshot.nodes.slice(-Math.max(64, limit * 8)),
      }
    : snapshot;
  const projected = projectChatConversationUnbounded(sourceTimeline, sourceSnapshot);
  const windowed = selectConversationWindow(
    projected,
    snapshot,
    maxNodes,
  );
  return {
    ...windowed,
    // The omitted prefix is a real older range even when it contains only
    // internal/runtime events, so the caller must keep its "load older"
    // affordance visible.
    hasMore: windowed.hasMore || sourceTimeline.length < timeline.length,
  };
}

export function projectChatConversation(
  timeline: readonly ChatTimelineItem[],
  snapshot: AgentConversationSnapshot | null | undefined,
): ChatConversationViewNode[] {
  return projectChatConversationUnbounded(timeline, snapshot);
}

export function conversationNodeText(
  node: ChatConversationViewNode,
): string {
  if (node.kind === 'message') return node.item.content;
  if (node.kind === 'reasoning') return node.node.content;
  if (node.kind === 'card') return node.item.content;
  return node.root.result ?? node.root.error ?? '';
}

export type { AgentConversationNode };
