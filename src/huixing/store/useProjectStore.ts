import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api, { COMIC_V2 } from '../api/client';
import { useChatStore } from './chatStore';
import { toDisplayText } from '../lib/textContent';
import { extractProjectUiState, getActiveStyleContext, stringifyProjectRequirementData } from '../lib/projectMeta';
import { buildChapterCanvasLayout } from '../lib/chapterCanvasLayout';
import { sanitizeCanvasGraph, sanitizeCanvasViewport } from '../lib/canvasGraph';
import {
  hasCollapsedCanvasLayout,
  organizeCanvasNodes,
  placeNewCanvasNodes,
} from '../components/canvas/canvasLayout';
import {
  getCanvasNodeType,
  isStructuralCanvasNode,
} from '../lib/canvasNodeClassification';
import {
  canvasMediaSignature,
  compactCanvasState,
  hydrateCanvasState,
  type CanvasMediaEntry,
} from '../lib/canvasPersistence';
import { inheritNodeInputs } from '../components/canvas/nodeInputInheritance';
import { useCardStore } from './useCardStore';
import { yieldToCanvasPaint } from '../lib/yieldToCanvasPaint';
import { requestCanvasImageGeneration } from '../lib/canvasGenerationGuard';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../lib/lovioaCanvasAgent';
import { resolveStoryboardReferenceBinding } from '../utils/storyboardTableAssetMatch';
import { reconcileCanvasRelations } from '../lib/canvasRelationSync';
import { CANVAS_FRAMES_ENABLED } from '../lib/canvasFeatures';
import {
  collectCanvasFrameDescendants,
  getAbsoluteCanvasNodePosition,
  getCanvasFrameAncestor,
  wrapCanvasBatchInFrame,
  wrapCanvasNodesInFrame,
} from '../lib/canvasFrame';
import type { Project, Chapter, Shot, AssetItem, CanvasTemplate, AlignmentGuide, UndoSnapshot, CanvasNodeData, CharacterLibraryItem, SceneLibraryItem, MoodBoardItem, ShareLink, ProjectMember, Comment, RelationMeta, StoryboardTableRow, ProviderConfigData } from '../types';
import type { Edge, EdgeChange, NodeChange, Viewport } from '@xyflow/react';
import type { CanvasNode } from '../types';

export function genId(): string {
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * React Flow may return a new node/edge object even when a change is already
 * reflected in the controlled value. Treat those snapshots as equal so an
 * event cannot feed an equivalent value back into the external store.
 */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }

  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  const bKeys = Object.keys(bRecord);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => (
    Object.prototype.hasOwnProperty.call(bRecord, key)
    && sameValue(aRecord[key], bRecord[key])
  ));
}

function sameCanvasObject(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return sameValue(a, b);
}

function sameCanvasArray<T extends Record<string, unknown>>(current: T[], next: T[]): boolean {
  return current.length === next.length
    && current.every((item, index) => sameCanvasObject(item, next[index]));
}

function repairCollapsedCanvasGraph(nodes: CanvasNode[]) {
  if (!hasCollapsedCanvasLayout(nodes)) {
    return { nodes, movedCount: 0 };
  }
  // The corrupted graph is already semantically linked, but relation layout
  // intentionally stacks derived image nodes under one source. Use the
  // neutral grid repair so the first render is usable and the edges remain
  // available for inspection.
  return organizeCanvasNodes(nodes, []);
}

type CanvasChange = {
  type: string;
  id?: string;
  index?: number;
  item?: Record<string, unknown>;
  selected?: boolean;
  position?: { x: number; y: number };
  dragging?: boolean;
  dimensions?: { width: number; height: number };
  setAttributes?: boolean | 'width' | 'height';
  resizing?: boolean;
};

function applyCanvasChanges<T extends { id: string }>(
  changes: readonly CanvasChange[],
  elements: T[],
): T[] {
  const updatedElements: T[] = [];
  const changesMap = new Map<string, CanvasChange[]>();
  const addItemChanges: CanvasChange[] = [];

  for (const change of changes) {
    if (change.type === 'add') {
      addItemChanges.push(change);
      continue;
    }
    if (!change.id) continue;
    if (change.type === 'remove' || change.type === 'replace') {
      changesMap.set(change.id, [change]);
      continue;
    }
    const elementChanges = changesMap.get(change.id);
    if (elementChanges) {
      elementChanges.push(change);
    } else {
      changesMap.set(change.id, [change]);
    }
  }

  for (const element of elements) {
    const elementChanges = changesMap.get(element.id);
    if (!elementChanges) {
      updatedElements.push(element);
      continue;
    }
    if (elementChanges[0].type === 'remove') continue;
    if (elementChanges[0].type === 'replace') {
      updatedElements.push({ ...(elementChanges[0].item as T) });
      continue;
    }

    const updatedElement = { ...element };
    const mutableElement = updatedElement as Record<string, unknown>;
    for (const change of elementChanges) {
      switch (change.type) {
        case 'select':
          mutableElement.selected = change.selected;
          break;
        case 'position':
          if (change.position) mutableElement.position = change.position;
          if (typeof change.dragging !== 'undefined') mutableElement.dragging = change.dragging;
          break;
        case 'dimensions':
          if (change.dimensions) {
            mutableElement.measured = { ...change.dimensions };
            if (
              change.setAttributes === true
              || change.setAttributes === 'width'
            ) {
              mutableElement.width = change.dimensions.width;
            }
            if (
              change.setAttributes === true
              || change.setAttributes === 'height'
            ) {
              mutableElement.height = change.dimensions.height;
            }
          }
          if (typeof change.resizing === 'boolean') {
            mutableElement.resizing = change.resizing;
          }
          break;
        default:
          break;
      }
    }
    updatedElements.push(updatedElement);
  }

  for (const change of addItemChanges) {
    if (!change.item) continue;
    const item = { ...change.item } as T;
    if (change.index !== undefined) {
      updatedElements.splice(change.index, 0, item);
    } else {
      updatedElements.push(item);
    }
  }
  return updatedElements;
}

export function applyNodeChangesLocal(changes: NodeChange[], nodes: CanvasNode[]): CanvasNode[] {
  return applyCanvasChanges(changes as CanvasChange[], nodes);
}

function applyEdgeChangesLocal(changes: EdgeChange[], edges: Edge[]): Edge[] {
  return applyCanvasChanges(changes as CanvasChange[], edges);
}

/** Deep-clone a graph payload, preferring structuredClone with JSON.parse fallback. */
export function cloneGraph<T>(obj: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(obj);
  }
  return JSON.parse(JSON.stringify(obj));
}

let canvasLoadRequestId = 0;
let canvasPersistGeneration = 0;
const canvasPersistVersions = new Map<string, number>();
let canvasMutationGeneration = 0;
let projectLoadRequestId = 0;
let chapterLoadRequestId = 0;
let projectContextRequestId = 0;
const CANVAS_PERSIST_DEBOUNCE_MS = 80;
type CanvasPersistWaiter = () => void;
type CanvasPersistPending = {
  task: () => Promise<void>;
  waiters: CanvasPersistWaiter[];
  timer: ReturnType<typeof setTimeout> | null;
};
type CanvasPersistQueue = {
  active: boolean;
  pending: CanvasPersistPending | null;
};
const canvasPersistQueues = new Map<string, CanvasPersistQueue>();
const canvasMediaSignatures = new Map<string, string>();
const chapterSyncInFlight = new Map<string, Promise<Record<string, string> | null>>();
const chapterSyncQueued = new Set<string>();

function enqueueCanvasPersist(projectId: string, task: () => Promise<void>): Promise<void> {
  const queue = canvasPersistQueues.get(projectId) ?? { active: false, pending: null };
  const existingPending = queue.pending;
  return new Promise((resolve) => {
    if (existingPending) {
      if (existingPending.timer !== null) {
        clearTimeout(existingPending.timer);
      }
      existingPending.task = task;
      existingPending.waiters.push(resolve);
      existingPending.timer = null;
    } else {
      queue.pending = { task, waiters: [resolve], timer: null };
    }
    canvasPersistQueues.set(projectId, queue);
    scheduleCanvasPersist(projectId, queue);
  });
}

function scheduleCanvasPersist(projectId: string, queue: CanvasPersistQueue): void {
  const pending = queue.pending;
  if (!pending || pending.timer !== null) return;

  pending.timer = setTimeout(() => {
    pending.timer = null;
    if (canvasPersistQueues.get(projectId) !== queue || queue.active || queue.pending !== pending) {
      return;
    }

    queue.pending = null;
    queue.active = true;
    const finish = () => {
      if (canvasPersistQueues.get(projectId) !== queue) {
        resolveCanvasPersistWaiters(pending.waiters);
        return;
      }
      queue.active = false;
      resolveCanvasPersistWaiters(pending.waiters);
      if (queue.pending) {
        scheduleCanvasPersist(projectId, queue);
      } else {
        canvasPersistQueues.delete(projectId);
      }
    };
    void pending.task().then(finish, finish);
  }, CANVAS_PERSIST_DEBOUNCE_MS);
}

function resolveCanvasPersistWaiters(waiters: CanvasPersistWaiter[]): void {
  for (const resolve of waiters) resolve();
}

function invalidateCanvasPersistQueues(): void {
  canvasPersistGeneration += 1;
  canvasPersistVersions.clear();
  for (const queue of canvasPersistQueues.values()) {
    if (queue.pending && queue.pending.timer !== null) {
      clearTimeout(queue.pending.timer);
    }
    if (queue.pending) {
      resolveCanvasPersistWaiters(queue.pending.waiters);
    }
  }
  canvasPersistQueues.clear();
}

function parseScriptData(value: unknown): Record<string, any> {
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

function storyboardRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {};
}

function storyboardText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value
      .map((item) => storyboardText(item))
      .filter(Boolean)
      .join('、');
  }
  return toDisplayText(value);
}

function storyboardPick(
  source: Record<string, any>,
  spec: Record<string, any>,
  ...keys: string[]
): unknown {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') {
      return source[key];
    }
    if (spec[key] !== undefined && spec[key] !== null && spec[key] !== '') {
      return spec[key];
    }
  }
  return '';
}

function storyboardStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          return storyboardText(record.id ?? record.characterId ?? record.name ?? record.label ?? record.text);
        }
        return storyboardText(item);
      })
      .filter(Boolean);
  }
  const text = storyboardText(value);
  return text ? text.split(/[,，、]\s*/).map((item) => item.trim()).filter(Boolean) : [];
}

function storyboardDialogueText(value: unknown): string {
  if (!Array.isArray(value)) return storyboardText(value);
  return value
    .map((line) => {
      if (line && typeof line === 'object') {
        const record = line as Record<string, unknown>;
        const text = storyboardText(record.text ?? record.line ?? record.content);
        if (!text) return '';
        const speaker = storyboardText(record.speaker ?? record.character ?? record.name);
        return speaker ? `${speaker}：${text}` : text;
      }
      return storyboardText(line);
    })
    .filter(Boolean)
    .join('\n');
}

function storyboardDuration(value: unknown, fallback?: number): number | undefined {
  const raw = storyboardText(value);
  const parsed = Number(raw.match(/[\d.]+/)?.[0] ?? raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeStoryboardShot(
  value: unknown,
  chapterIndex: number,
  shotIndex: number,
  fallback: Partial<Shot> = {},
): Shot {
  const raw = storyboardRecord(value);
  const spec = storyboardRecord(raw.storyboardSpec ?? raw.storyboard_spec);
  const rawShotId = storyboardText(
    raw.id
      ?? raw.shot_id
      ?? raw.shotId
      ?? fallback.id
      ?? genId(),
  );
  const rawCharacters = storyboardPick(
    raw,
    spec,
    'characters',
    'characterNames',
    'character_names',
  );
  const characterIds = storyboardStringList(
    storyboardPick(raw, spec, 'characterIds', 'character_ids'),
  );
  const characterNames = storyboardStringList(rawCharacters);
  const resolvedCharacterIds = characterIds.length > 0
    ? characterIds
    : Array.isArray(rawCharacters)
      ? rawCharacters
        .map((item) => item && typeof item === 'object'
          ? storyboardText((item as Record<string, unknown>).id ?? (item as Record<string, unknown>).characterId)
          : '')
        .filter(Boolean)
      : [];
  const description = storyboardText(
    storyboardPick(
      raw,
      spec,
      'description',
      'content',
      'visual',
      'shot_description',
      'subtitle',
      'title',
    ),
  );
  const scene = storyboardText(storyboardPick(raw, spec, 'scene', 'scene_name', 'location', 'setting'));
  const sceneId = storyboardText(
    storyboardPick(raw, spec, 'sceneId', 'scene_id'),
  );
  const action = storyboardText(
    storyboardPick(raw, spec, 'action', 'characterAction', 'character_action'),
  );
  const shotType = storyboardText(storyboardPick(raw, spec, 'shotType', 'shot_type', 'type'));
  const cameraAngle = storyboardText(
    storyboardPick(raw, spec, 'cameraAngle', 'camera', 'camera_angle', 'angle'),
  );
  const motion = storyboardText(
    storyboardPick(raw, spec, 'motion', 'cameraMovement', 'camera_movement', 'movement'),
  );
  const prompt = storyboardText(
    storyboardPick(raw, spec, 'prompt', 'image_prompt', 'visual_prompt'),
  ) || description;
  const narration = storyboardText(storyboardPick(raw, spec, 'narration', 'voiceover'));
  const sound = storyboardText(storyboardPick(raw, spec, 'sound', 'soundDesign', 'sound_design', 'audio'));
  const dialogue = storyboardDialogueText(storyboardPick(raw, spec, 'dialogue', 'lines'));
  const completeSpec: Record<string, unknown> = {
    ...spec,
    scene,
    sceneId,
    characters: (characterNames.length > 0 ? characterNames : resolvedCharacterIds).join('、'),
    characterIds: resolvedCharacterIds,
    props: storyboardText(storyboardPick(raw, spec, 'props', 'properties', 'assets')),
    description,
    action,
    shotType,
    camera: cameraAngle,
    focalLength: storyboardText(storyboardPick(raw, spec, 'focalLength', 'focal_length')),
    motion,
    composition: storyboardText(storyboardPick(raw, spec, 'composition', 'framing')),
    lighting: storyboardText(storyboardPick(raw, spec, 'lighting', 'light')),
    dialogue,
    narration,
    sound,
    duration: storyboardDuration(
      storyboardPick(raw, spec, 'duration', 'durationSec', 'time'),
      fallback.duration,
    ),
    prompt,
    animationChain: storyboardText(storyboardPick(raw, spec, 'animationChain', 'animation_chain')),
    physicsDetail: storyboardText(storyboardPick(raw, spec, 'physicsDetail', 'physics_detail')),
    styleConsistency: storyboardText(storyboardPick(raw, spec, 'styleConsistency', 'style_consistency')),
    energyLevel: storyboardText(storyboardPick(raw, spec, 'energyLevel', 'energy_level')),
    transition: storyboardText(storyboardPick(raw, spec, 'transition', 'transitionType', 'transition_type')),
  };
  const imageUrl = storyboardText(raw.imageUrl ?? raw.image_url ?? fallback.imageUrl);
  const storyboardUrl = storyboardText(raw.storyboardUrl ?? raw.storyboard_url ?? fallback.storyboardUrl);
  const characterStageIds = storyboardStringList(
    storyboardPick(raw, spec, 'characterStageIds', 'character_stage_ids'),
  );

  return {
    ...fallback,
    id: rawShotId,
    chapterId: storyboardText(raw.chapterId ?? raw.chapter_id ?? fallback.chapterId),
    sceneId,
    chapterIndex,
    shotIndex,
    title: storyboardText(raw.title ?? fallback.title),
    description,
    prompt,
    imageUrl,
    storyboardUrl,
    status: imageUrl ? 'completed' : (storyboardText(raw.status ?? fallback.status) as Shot['status'] || 'pending'),
    characterIds: resolvedCharacterIds,
    characterStageIds,
    dialogue,
    shotType,
    cameraAngle,
    notes: storyboardText(raw.notes ?? fallback.notes) || [narration, sound].filter(Boolean).join('；'),
    scene,
    props: storyboardText(storyboardPick(raw, spec, 'props', 'properties', 'assets')),
    narration,
    sound,
    motion,
    cameraMovement: motion,
    focalLength: storyboardText(storyboardPick(raw, spec, 'focalLength', 'focal_length')),
    composition: storyboardText(storyboardPick(raw, spec, 'composition', 'framing')),
    action,
    lighting: storyboardText(storyboardPick(raw, spec, 'lighting', 'light')),
    animationChain: storyboardText(storyboardPick(raw, spec, 'animationChain', 'animation_chain')),
    physicsDetail: storyboardText(storyboardPick(raw, spec, 'physicsDetail', 'physics_detail')),
    styleConsistency: storyboardText(storyboardPick(raw, spec, 'styleConsistency', 'style_consistency')),
    energyLevel: storyboardText(storyboardPick(raw, spec, 'energyLevel', 'energy_level')),
    transition: storyboardText(storyboardPick(raw, spec, 'transition', 'transitionType', 'transition_type')),
    duration: storyboardDuration(
      storyboardPick(raw, spec, 'duration', 'durationSec', 'time'),
      fallback.duration,
    ),
    storyboardSpec: completeSpec,
    storyboardFrames: Array.isArray(raw.storyboardFrames ?? raw.storyboard_frames)
      ? (raw.storyboardFrames ?? raw.storyboard_frames).map(String)
      : fallback.storyboardFrames,
    storyboardModel: storyboardText(raw.storyboardModel ?? raw.storyboard_model ?? fallback.storyboardModel),
    storyboardResolution: storyboardText(raw.storyboardResolution ?? raw.storyboard_resolution ?? fallback.storyboardResolution),
    storyboardReferenceImages: Array.isArray(raw.storyboardReferenceImages ?? raw.storyboard_reference_images)
      ? (raw.storyboardReferenceImages ?? raw.storyboard_reference_images)
      : fallback.storyboardReferenceImages,
    storyboardReferenceHash: storyboardText(raw.storyboardReferenceHash ?? raw.storyboard_reference_hash ?? fallback.storyboardReferenceHash),
    storyboardReferenceSnapshot: storyboardRecord(raw.storyboardReferenceSnapshot ?? raw.storyboard_reference_snapshot ?? fallback.storyboardReferenceSnapshot),
    storyboardGenerationKey: storyboardText(raw.storyboardGenerationKey ?? raw.storyboard_generation_key ?? fallback.storyboardGenerationKey),
  };
}

function getCanvasChapterId(node: CanvasNode): string {
  const data = (node.data as Record<string, unknown> | undefined) ?? {};
  const value = data.chapterId ?? data.chapter_id;
  if (value != null && String(value).trim()) return String(value);
  const nodeId = String(node.id ?? '');
  return nodeId.startsWith('text_') ? nodeId.slice(5) : '';
}

function getCanvasShotId(node: CanvasNode): string {
  const data = (node.data as Record<string, unknown> | undefined) ?? {};
  const value = data.shotId ?? data.shot_id;
  return value != null && String(value).trim() ? String(value) : String(node.id ?? '');
}

/**
 * A persisted canvas is only valid when its structural nodes describe the
 * currently loaded chapters and shots. Custom nodes may survive a data
 * refresh, but stale chapter/shot nodes must never mask the database state.
 */
function canvasLayoutMatchesChapters(nodes: unknown, chapters: Chapter[]): boolean {
  const persistedNodes = Array.isArray(nodes)
    ? nodes.filter((node): node is CanvasNode => Boolean(node) && typeof node === 'object')
    : [];
  const structuralNodes = persistedNodes.filter(isStructuralCanvasNode);
  const expectedChapterIds = new Set(
    chapters.map((chapter) => String(chapter.id ?? '').trim()).filter(Boolean),
  );
  const expectedShotIds = new Set(
    chapters.flatMap((chapter) => chapter.shots.map((shot) => String(shot.id ?? '').trim()))
      .filter(Boolean),
  );
  const actualChapterIds = new Set(
    structuralNodes
      .filter((node) => ['textNode', 'chapterNode'].includes(getCanvasNodeType(node)))
      .map(getCanvasChapterId)
      .filter(Boolean),
  );
  for (const node of structuralNodes) {
    if (getCanvasNodeType(node) !== 'storyboardTableNode') continue;
    const chapterId = getCanvasChapterId(node);
    if (chapterId) actualChapterIds.add(chapterId);
  }
  const actualShotIds = new Set(
    structuralNodes
      .filter((node) => ['shotContainer', 'shotNode'].includes(getCanvasNodeType(node)))
      .map(getCanvasShotId)
      .filter(Boolean),
  );
  for (const node of structuralNodes) {
    if (getCanvasNodeType(node) !== 'storyboardTableNode') continue;
    const rows = (node.data as Record<string, unknown> | undefined)?.rows;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const rowData = row as Record<string, unknown>;
      const shotId = rowData.id ?? rowData.shotId ?? rowData.shot_id;
      if (shotId != null && String(shotId).trim()) {
        actualShotIds.add(String(shotId));
      }
    }
  }

  if (actualChapterIds.size !== expectedChapterIds.size) return false;
  for (const chapterId of expectedChapterIds) {
    if (!actualChapterIds.has(chapterId)) return false;
  }
  if (actualShotIds.size !== expectedShotIds.size) return false;
  for (const shotId of expectedShotIds) {
    if (!actualShotIds.has(shotId)) return false;
  }
  return true;
}

function mergeCurrentCustomNodes(
  persistedGraph: { nodes: CanvasNode[]; edges: Edge[]; viewport: Viewport | null },
  currentNodes: CanvasNode[] | null | undefined,
  currentEdges: Edge[] | null | undefined,
): { nodes: CanvasNode[]; edges: Edge[]; viewport: Viewport | null } {
  const persistedIds = new Set(persistedGraph.nodes.map((node) => node.id));
  const customNodes = (Array.isArray(currentNodes) ? currentNodes : [])
    .filter((node) => !isStructuralCanvasNode(node));
  if (customNodes.length === 0) return persistedGraph;

  const nodes = [
    ...persistedGraph.nodes,
    ...customNodes.filter((node) => !persistedIds.has(node.id)),
  ];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = [
    ...persistedGraph.edges,
    ...(Array.isArray(currentEdges) ? currentEdges : []).filter((edge) =>
      !persistedGraph.edges.some((candidate) => candidate.id === edge.id)
      && nodeIds.has(edge.source)
      && nodeIds.has(edge.target)
      && (
        customNodes.some((node) => node.id === edge.source)
        || customNodes.some((node) => node.id === edge.target)
      ),
    ),
  ];
  return { ...persistedGraph, nodes, edges };
}

function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => toDisplayText(item)).filter(Boolean);
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => toDisplayText(item)).filter(Boolean);
      }
    } catch {
      return value
        .split(/[、,，/|]\s*/g)
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function normalizeProjectData(d: any): Project {
  const requirementData = stringifyProjectRequirementData(d.requirementData ?? d.requirement_data ?? '');
  const uiState = extractProjectUiState(requirementData);
  const markdownFiles = Array.isArray(d.markdownFiles)
    ? d.markdownFiles
    : Array.isArray(d.markdown_files)
      ? d.markdown_files
      : [];
  const markdownDocuments = Array.isArray(d.markdownDocuments)
    ? d.markdownDocuments
    : Array.isArray(d.markdown_documents)
      ? d.markdown_documents
      : [];
  const novelDocument = markdownDocuments.find((document: any) => document?.kind === 'novel');
  const project: Project = {
    id: d.id ?? d.project_id ?? d.projectId ?? genId(),
    title: d.title ?? d.name ?? d.idea ?? '未命名项目',
    status: d.status || 'draft',
    updatedAt: d.updatedAt ?? d.updated_at ?? Date.now(),
    chapterCount: d.chapterCount ?? d.chapter_count ?? 0,
    shotCount: d.shotCount ?? d.shot_count ?? 0,
    script: toDisplayText(d.script),
    novel: d.novel ?? novelDocument?.contentMarkdown ?? undefined,
    markdownDocuments,
    markdownFiles,
    cover: d.coverUrl || d.cover || '',
    videoUrl: d.videoUrl || d.video_url || uiState.videoUrl || '',
    projectType: d.projectType || d.project_type || 'manju',
    selectedTemplateId: d.selectedTemplateId ?? d.selected_template_id ?? uiState.selectedTemplateId ?? '',
    selectedTemplateName: d.selectedTemplateName ?? d.selected_template_name ?? uiState.selectedTemplateName ?? '',
    selectedDecisionId: d.selectedDecisionId ?? d.selected_decision_id ?? uiState.selectedDecisionId ?? '',
    selectedDecisionLabel: d.selectedDecisionLabel ?? d.selected_decision_label ?? uiState.selectedDecisionLabel ?? '',
    currentWorkflowStage: d.currentWorkflowStage ?? d.current_workflow_stage ?? uiState.currentWorkflowStage ?? '',
    currentWorkflowStageLabel: d.currentWorkflowStageLabel ?? d.current_workflow_stage_label ?? uiState.currentWorkflowStageLabel ?? '',
    selectedExportFormat: d.selectedExportFormat ?? d.selected_export_format ?? uiState.selectedExportFormat ?? '',
    videoConfirmed: d.videoConfirmed ?? d.video_confirmed ?? uiState.videoConfirmed ?? false,
    videoConfirmedAt: d.videoConfirmedAt ?? d.video_confirmed_at ?? uiState.videoConfirmedAt ?? 0,
    voiceoverConfirmed: d.voiceoverConfirmed ?? d.voiceover_confirmed ?? uiState.voiceoverConfirmed ?? false,
    voiceoverConfirmedAt: d.voiceoverConfirmedAt ?? d.voiceover_confirmed_at ?? uiState.voiceoverConfirmedAt ?? 0,
    galleryConfirmedShotIds: d.galleryConfirmedShotIds ?? d.gallery_confirmed_shot_ids ?? uiState.galleryConfirmedShotIds ?? [],
    activeSkillId: d.activeSkillId ?? d.active_skill_id ?? uiState.activeSkillId ?? undefined,
    activeSkillIds: d.activeSkillIds ?? d.active_skill_ids ?? (
      d.activeSkillId || d.active_skill_id || uiState.activeSkillId
        ? [d.activeSkillId ?? d.active_skill_id ?? uiState.activeSkillId]
        : []
    ),
    activeExpertId: d.activeExpertId ?? d.active_expert_id ?? undefined,
    requirementData,
  };
  // Keep the detail response available for canvas restoration. Project list
  // responses intentionally omit this field.
  if (Object.prototype.hasOwnProperty.call(d, 'canvasLayout')) {
    project.canvasLayout = d.canvasLayout ?? null;
  }
  return project;
}

function mergeProjectDocuments(
  project: Project,
  documentsData: Record<string, any>,
): Project {
  const nextProject = { ...project, ...documentsData };
  const incomingScriptDocument = documentsData.scriptDocument ?? documentsData.script_document;
  const documentBodyText = (document: Record<string, any> | null | undefined): string => {
    if (typeof document?.contentMarkdown === 'string') return document.contentMarkdown;
    if (typeof document?.content_markdown === 'string') return document.content_markdown;
    if (typeof document?.rawText === 'string') return document.rawText;
    if (typeof document?.raw_text === 'string') return document.raw_text;
    if (document?.contentJson !== undefined) return JSON.stringify(document.contentJson);
    if (document?.content_json !== undefined) return JSON.stringify(document.content_json);
    return '';
  };
  const incomingScript = documentBodyText(incomingScriptDocument);
  const hasMarkdownDocuments = Array.isArray(documentsData.markdownDocuments)
    || Array.isArray(documentsData.markdown_documents);
  const markdownDocuments = Array.isArray(documentsData.markdownDocuments)
    ? documentsData.markdownDocuments
    : Array.isArray(documentsData.markdown_documents)
      ? documentsData.markdown_documents
      : undefined;
  const novelDocument = (markdownDocuments || []).find(
    (document: any) => document?.kind === 'novel',
  );
  const novelContent = typeof novelDocument?.contentMarkdown === 'string'
    ? novelDocument.contentMarkdown
    : typeof novelDocument?.content_markdown === 'string'
      ? novelDocument.content_markdown
      : '';
  const incomingNovel = typeof documentsData.novel === 'string'
    ? documentsData.novel
    : '';

  const mergeDocumentBodies = <T extends Record<string, any>>(
    current: T[] | undefined,
    incoming: T[] | undefined,
    getKey: (item: T) => string,
  ): T[] | undefined => {
    if (!Array.isArray(incoming)) return current;
    const currentByKey = new Map(
      (current || [])
        .map((item) => [getKey(item), item] as const)
        .filter(([key]) => Boolean(key)),
    );
    return incoming.map((item) => {
      const previous = currentByKey.get(getKey(item));
      const hasBody = [item.contentMarkdown, item.content_markdown].some(
        (value) => typeof value === 'string' && value.trim().length > 0,
      );
      return previous && !hasBody
        ? { ...previous, ...item }
        : item;
    });
  };

  // Metadata refreshes happen while the AI run is still visible. Keep bodies
  // already loaded by the preview instead of replacing them with index rows.
  nextProject.markdownDocuments = mergeDocumentBodies(
    project.markdownDocuments,
    hasMarkdownDocuments ? markdownDocuments : undefined,
    (item) => String(item.kind || ''),
  );
  const hasMarkdownFiles = Array.isArray(documentsData.markdownFiles)
    || Array.isArray(documentsData.markdown_files);
  nextProject.markdownFiles = mergeDocumentBodies(
    project.markdownFiles,
    hasMarkdownFiles
      ? Array.isArray(documentsData.markdownFiles)
        ? documentsData.markdownFiles
        : documentsData.markdown_files
      : undefined,
    (item) => String(item.filePath ?? item.file_path ?? item.id ?? ''),
  );

  if (incomingScriptDocument) {
    nextProject.scriptDocument = incomingScriptDocument;
  }
  if (incomingScript || !project.script) {
    nextProject.script = incomingScript || (
      typeof documentsData.script === 'string'
        ? documentsData.script
        : project.script
    );
  }

  // Document index responses omit bodies. Never clear a previously loaded
  // novel when a metadata-only refresh arrives.
  if (novelContent || incomingNovel || !project.novel) {
    nextProject.novel = novelContent || incomingNovel || project.novel;
  }
  return nextProject;
}

function omitCanvasLayout<T extends object>(value: T | null): Omit<T, 'canvasLayout'> | null {
  if (!value) return null;
  const copy = { ...value } as T & {
    canvasLayout?: unknown;
    canvasMedia?: unknown;
  };
  delete copy.canvasLayout;
  delete copy.canvasMedia;
  return copy as Omit<T, 'canvasLayout'>;
}

type DocumentBodyFields = {
  contentMarkdown?: unknown;
  content_markdown?: unknown;
  contentJson?: unknown;
  content_json?: unknown;
  derivedJson?: unknown;
  derived_json?: unknown;
  rawText?: unknown;
  raw_text?: unknown;
};

function omitDocumentBody<T extends object>(value: T): T {
  const copy = { ...value } as T & DocumentBodyFields;
  delete copy.contentMarkdown;
  delete copy.content_markdown;
  delete copy.contentJson;
  delete copy.content_json;
  delete copy.rawText;
  delete copy.raw_text;
  return copy as T;
}

function omitProjectDocumentBodies(value: Project | null): Project | null {
  const copy = omitCanvasLayout(value) as Project | null;
  if (!copy) return null;

  delete copy.novel;
  delete copy.script;
  if (copy.scriptDocument) {
    copy.scriptDocument = omitDocumentBody(copy.scriptDocument);
  }
  if (copy.markdownDocuments) {
    copy.markdownDocuments = copy.markdownDocuments.map(omitDocumentBody);
  }
  if (copy.markdownFiles) {
    copy.markdownFiles = copy.markdownFiles.map(omitDocumentBody);
  }
  return copy;
}


function splitScriptTextToChapters(script: string): Chapter[] {
  const normalized = script.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const headingPattern = /^(第[一二三四五六七八九十百千0-9]+章|第[0-9]+章|序章|楔子|引子|尾声)\s*[:：]?\s*(.*)$/;
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  type RawChapter = { title: string; lines: string[] };
  const rawChapters: RawChapter[] = [];
  let currentTitle = '第一章';
  let currentLines: string[] = [];

  const flush = () => {
    if (currentLines.length === 0) return;
    rawChapters.push({ title: currentTitle, lines: currentLines.slice() });
    currentLines = [];
  };

  for (const line of lines) {
    const match = line.match(headingPattern);
    if (match) {
      flush();
      currentTitle = match[1] || currentTitle;
      const tail = (match[2] || '').trim();
      currentLines = tail ? [tail] : [];
      continue;
    }
    currentLines.push(line);
  }

  flush();

  if (rawChapters.length === 0) {
    const chunkSize = 5;
    for (let i = 0; i < lines.length; i += chunkSize) {
      rawChapters.push({
        title: `第${i / chunkSize + 1}章`,
        lines: lines.slice(i, i + chunkSize),
      });
    }
  }

  return rawChapters.map((chapter, index) => {
    const shots: Shot[] = chapter.lines.map((line, shotIndex) => ({
      id: genId(),
      chapterIndex: index,
      shotIndex,
      description: line.slice(0, 80),
      prompt: line,
      status: 'pending' as const,
      characterIds: [],
    }));

    return {
      id: genId(),
      index,
      title: chapter.title || `第${index + 1}章`,
      shots,
      description: chapter.lines.join('\n'),
    };
  });
}

interface ProjectStore {
  project: Project | null;
  providerConfig: ProviderConfigData | null;
  providerConfigStatus: 'idle' | 'loading' | 'ready' | 'error';
  providerConfigError: string | null;
  setProviderConfig: (config: ProviderConfigData | null) => void;
  setProviderConfigStatus: (
    status: ProjectStore['providerConfigStatus'],
    error?: string | null,
  ) => void;
  chapters: Chapter[];
  setProject: (p: Project | null) => void;
  setChapters: (ch: Chapter[], options?: { source?: 'derived' | 'none' }) => void;

  projects: Project[];
  setProjects: (list: Project[]) => void;
  addProject: (p: Project) => void;
  updateProjectTitle: (projectId: string, title: string) => void;
  deleteProject: (id: string) => Promise<void>;
  createProject: (
    title: string,
    script?: string,
    selectedTemplateId?: string,
    projectType?: string,
  ) => Promise<Project | null>;
  loadProjects: (params?: { search?: string; page?: number; limit?: number }) => Promise<void>;
  fetchProject: (id: string, options?: { loadChapters?: boolean }) => Promise<void>;
  saveProject: (id: string, data: Partial<Project>) => Promise<void>;
  syncChaptersToBackend: (projectId: string) => Promise<Record<string, string> | null>;

  updateShot: (shotId: string, updates: Partial<Shot>) => void;
  setShotImage: (shotId: string, url: string) => void;
  generateAllPending: () => void;
  addEmptyShot: (chapterIndex: number) => void;
  addChild: (shotId: string) => void;
  syncCanvasContainersToChapters: () => void;
  syncCanvasFromChapters: (options?: {
    persist?: boolean;
    chapters?: Chapter[];
    source?: 'derived' | 'none';
  }) => void;
  reorderShots: (chapterIndex: number, shotIds: string[]) => void;
  parseScriptToChapters: (script: string) => void;

  canvasMode: 'overview' | 'container';
  activeContainerId: string | null;
  enterContainer: (containerId: string) => void;
  exitContainer: () => void;
  selectedShotId: string;
  setSelectedShotId: (id: string) => void;
  selectedScriptNodeId: string;
  setSelectedScriptNodeId: (id: string) => void;
  activeCanvasNodeId: string;
  setActiveCanvasNodeId: (id: string) => void;
  rightPanel: 'chat' | 'novel' | 'shotDetail' | 'modelConfig' | 'relation' | 'gallery' | 'moodboard';
  setRightPanel: (p: ProjectStore['rightPanel']) => void;
  rightPanelCollapsed: boolean;
  setRightPanelCollapsed: (collapsed: boolean) => void;
  leftPanelCollapsed: boolean;
  setLeftPanelCollapsed: (collapsed: boolean) => void;
  leftPanelTab: '剧本' | '分镜列表' | '节点' | '项目素材' | '资源库';
  setLeftPanelTab: (tab: ProjectStore['leftPanelTab']) => void;

  assets: AssetItem[];
  setAssets: (list: AssetItem[]) => void;
  addAsset: (item: AssetItem) => void;
  deleteAsset: (id: string) => void;
  updateAsset: (id: string, updates: Partial<AssetItem>) => void;
  getAssetsByType: (type: string) => AssetItem[];

  canvasNodes: CanvasNode[];
  canvasEdges: Edge[];
  canvasViewport: Viewport | null;
  canvasProjectId: string | null;
  canvasSource: 'none' | 'derived' | 'api';
  setCanvasState: (
    nodes: CanvasNode[],
    edges: Edge[],
    viewport: Viewport | null,
    projectId?: string | null,
    source?: 'derived' | 'api' | 'none',
  ) => void;
  setCanvasViewport: (viewport: Viewport | null) => void;
  persistCanvasState: () => Promise<void>;
  syncCanvasRelations: (options?: { persist?: boolean; pushHistory?: boolean }) => void;
  updateCanvasNodeData: (
    nodeId: string,
    updates: Record<string, unknown>,
    options?: { persist?: boolean },
  ) => void;
  dissolveFrame: (frameId: string) => void;
  deleteFrameWithChildren: (frameId: string) => void;
  createCanvasRelation: (sourceId: string, targetId: string, relation?: RelationMeta) => string | null;
  removeCanvasRelation: (edgeId: string) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;

  undoStack: UndoSnapshot[];
  redoStack: UndoSnapshot[];
  pushState: () => void;
  undo: () => void;
  redo: () => void;
  loadCanvasStateFromApi: (projectId: string, options?: { skipLoadChapters?: boolean }) => Promise<void>;
  syncStoryboardTableToChapters: (
    tableNodeId: string,
    rows: StoryboardTableRow[],
    options?: { syncCanvas?: boolean; persist?: boolean },
  ) => void;

  loadProjectContext: (
    projectId: string,
    options?: {
      loadChapters?: boolean;
      loadCanvas?: boolean;
      loadDocuments?: boolean;
      loadDocumentContent?: boolean;
      includeNovelFiles?: boolean;
    },
  ) => Promise<void>;
  loadProjectDocumentsContent: (projectId: string) => Promise<void>;
  loadProjectDocumentContent: (
    projectId: string,
    selector: { kind?: 'novel' | 'script'; filePath?: string },
  ) => Promise<void>;

  templates: CanvasTemplate[];
  saveTemplate: (name: string) => Promise<void>;
  loadTemplate: (templateId: string) => Promise<void>;
  listTemplates: () => Promise<void>;
  deleteTemplate: (templateId: string) => Promise<void>;
  handleChainAction: (actionId: string, selectedNodes: { id: string; data: CanvasNodeData }[]) => void;
  generateFromTableRows: (tableNodeId: string, selectedRowIds?: string[]) => void;

  nodeStatusMap: Record<string, string>;
  nodeLogMap: Record<string, string[]>;
  nodeRunTokens: Record<string, string>;
  setNodeStatus: (nodeId: string, status: string, message?: string) => void;
  appendLog: (nodeId: string, line: string) => void;
  beginRunToken: (nodeId: string) => string;
  endRunToken: (nodeId: string) => void;
  isCanceled: (nodeId: string, runToken?: string | null) => boolean;
  clipboard: { nodes: CanvasNode[]; edges: Edge[] } | null;
  copySelected: () => void;
  duplicateSelected: () => string[];
  pasteFromClipboard: (viewport?: { x: number; y: number; zoom: number } | null) => void;

  alignmentGuides: AlignmentGuide[];
  setAlignmentGuides: (guides: AlignmentGuide[]) => void;
  clearAlignmentGuides: () => void;
  loading: boolean;
  error: string | null;
  loadChapters: (options?: { syncCanvas?: boolean }) => Promise<void>;
  loadAssets: () => Promise<void>;

  characterLibrary: CharacterLibraryItem[];
  loadCharacterLibrary: () => Promise<void>;
  createCharacterInLibrary: (data: Partial<CharacterLibraryItem>) => Promise<CharacterLibraryItem | null>;
  updateCharacterInLibrary: (characterId: string, data: Partial<CharacterLibraryItem>) => Promise<CharacterLibraryItem | null>;
  deleteCharacterFromLibrary: (characterId: string) => Promise<boolean>;
  sceneLibrary: SceneLibraryItem[];
  loadSceneLibrary: () => Promise<void>;
  moodboardItems: MoodBoardItem[];
  loadMoodBoard: () => Promise<void>;
  addMoodBoardItem: (data: { assetId?: string; imageUrl?: string; label?: string; tags?: string[] }) => Promise<MoodBoardItem | null>;
  updateMoodBoardItem: (itemId: string, data: { label?: string; tags?: string[]; position?: number }) => Promise<MoodBoardItem | null>;
  deleteMoodBoardItem: (itemId: string) => Promise<boolean>;
  reorderMoodBoardItems: (itemIds: string[]) => Promise<boolean>;

  shareLinks: ShareLink[];
  loadShareLinks: () => Promise<void>;
  createShareLink: (data: { isEditable?: boolean; expiresIn?: number | null }) => Promise<ShareLink | null>;
  deleteShareLink: (linkId: string) => Promise<boolean>;
  projectMembers: ProjectMember[];
  loadProjectMembers: () => Promise<void>;
  inviteProjectMember: (data: { email: string; role: string }) => Promise<ProjectMember | null>;
  removeProjectMember: (userId: string) => Promise<boolean>;
  updateProjectMemberRole: (userId: string, role: ProjectMember['role']) => Promise<boolean>;
  comments: Comment[];
  loadComments: (params?: { shotId?: string; nodeId?: string }) => Promise<void>;
  createComment: (data: {
    shotId?: string;
    nodeId?: string;
    content: string;
    parentId?: string;
    timeSeconds?: number;
  }) => Promise<Comment | null>;
  deleteComment: (commentId: string) => Promise<boolean>;
  addShots: (shots: Shot[]) => void;
  addCharacters: (characters: CharacterLibraryItem[]) => void;
  addScenes: (scenes: SceneLibraryItem[]) => void;
  clearBusinessData: () => void;
  reset: () => void;
}

const INITIAL: Pick<
  ProjectStore,
  | 'project' | 'providerConfig' | 'providerConfigStatus' | 'providerConfigError'
  | 'chapters' | 'projects' | 'selectedShotId' | 'rightPanel'
  | 'selectedScriptNodeId' | 'activeCanvasNodeId' | 'canvasMode' | 'activeContainerId'
  | 'assets' | 'templates' | 'alignmentGuides' | 'loading' | 'error'
  | 'canvasNodes' | 'canvasEdges' | 'canvasViewport' | 'canvasProjectId' | 'canvasSource'
  | 'undoStack' | 'redoStack' | 'rightPanelCollapsed' | 'leftPanelCollapsed' | 'leftPanelTab'
  | 'nodeStatusMap' | 'nodeLogMap' | 'nodeRunTokens' | 'clipboard'
  | 'characterLibrary' | 'sceneLibrary' | 'moodboardItems'
  | 'shareLinks' | 'projectMembers' | 'comments'
> = {
  project: null,
  providerConfig: null,
  providerConfigStatus: 'idle',
  providerConfigError: null,
  chapters: [],
  projects: [],
  selectedShotId: '',
  selectedScriptNodeId: '',
  activeCanvasNodeId: '',
  rightPanel: 'chat',
  rightPanelCollapsed: false,
  leftPanelCollapsed: true,
  leftPanelTab: '剧本',
  canvasMode: 'overview',
  activeContainerId: null,
  assets: [],
  templates: [],
  alignmentGuides: [],
  loading: false,
  error: null,
  canvasNodes: [],
  canvasEdges: [],
  canvasViewport: null,
  canvasProjectId: null,
  canvasSource: 'none',
  undoStack: [],
  redoStack: [],
  nodeStatusMap: {},
  nodeLogMap: {},
  nodeRunTokens: {},
  clipboard: null,
  characterLibrary: [],
  sceneLibrary: [],
  moodboardItems: [],
  shareLinks: [],
  projectMembers: [],
  comments: [],
};


export const useProjectStore = create<ProjectStore>()(
  persist(
    (set, get) => ({
      ...INITIAL,

      setProject: (p) => {
        const currentProjectId = get().project?.id;
        if (currentProjectId && currentProjectId !== p?.id) {
          canvasLoadRequestId += 1;
          projectLoadRequestId += 1;
          chapterLoadRequestId += 1;
          projectContextRequestId += 1;
          invalidateCanvasPersistQueues();
          set((state) => ({
            ...INITIAL,
            projects: state.projects,
            project: p,
          }));
          useCardStore.getState().setActiveProject(p?.id ?? null);
          return;
        }
        if (p?.id) {
          canvasPersistQueues.delete(p.id);
        }
        set({ project: p });
        useCardStore.getState().setActiveProject(p?.id ?? null);
      },
      setProviderConfig: (config) => set({
        providerConfig: config,
        providerConfigStatus: config ? 'ready' : 'idle',
        providerConfigError: null,
      }),
      setProviderConfigStatus: (status, error = null) => set({
        providerConfigStatus: status,
        providerConfigError: error,
      }),
    setChapters: (ch, options) => {
      set((state) => sameValue(state.chapters, ch) ? state : { chapters: ch });
      if (get().project) {
        get().syncCanvasFromChapters({
          chapters: ch,
          persist: false,
          source: options?.source ?? 'none',
        });
      }
    },

      setProjects: (list) => set({ projects: list }),
      addProject: (p) => set((s) => ({ projects: [...s.projects, p] })),
      updateProjectTitle: (projectId, title) => {
        const normalizedTitle = title.trim();
        if (!projectId || !normalizedTitle) return;
        set((state) => ({
          project: state.project?.id === projectId
            ? { ...state.project, title: normalizedTitle }
            : state.project,
          projects: state.projects.map((project) => (
            project.id === projectId
              ? { ...project, title: normalizedTitle }
              : project
          )),
        }));
      },
  deleteProject: async (id) => {
    await api.deleteProject(id);
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
  },

  createProject: async (title, script, selectedTemplateId, projectType) => {
    try {
      const res = await api.createProject(title, script, selectedTemplateId, projectType);
      if (res.code !== 0 || !res.data) {
        throw new Error(res.message || '创建项目失败');
      }
      const p = normalizeProjectData(res.data);
      // Set selectedTemplateId/Name from the payload if the API doesn't return it
      if (selectedTemplateId && !p.selectedTemplateId) {
        p.selectedTemplateId = selectedTemplateId;
      }
      const store = get();
      store.addProject(p);
      store.setProject(p);
      if (script) {
        store.parseScriptToChapters(script);
      }
      return p;
    } catch (err) {
      console.error('[createProject] failed:', err);
      return null;
    }
  },

  loadProjects: async (params) => {
    // Project state is tenant-scoped. Never render a previous account's
    // persisted titles while the current account's list is being refreshed.
    // This also makes a failed list request fail closed instead of showing
    // stale project metadata from another login.
    get().reset();
    set({ loading: true, error: null });
    try {
      const res = await api.listProjects(params?.search, params?.page, params?.limit);
      if (res.code !== 0 || !res.data) {
        set({ error: res.message || '加载项目列表失败' });
        return;
      }
      const projects: Project[] = res.data.items.map((d: any) => ({
        ...normalizeProjectData(d),
      }));
      set({ projects });

      // A persisted project can belong to a previous account. Validate it
      // before Home renders the chat input, otherwise the first message gets
      // a misleading 403 from the project ownership guard.
      const persistedProjectId = get().project?.id;
      if (persistedProjectId && !projects.some((project) => project.id === persistedProjectId)) {
        const access = await api.getProject(persistedProjectId, 'metadata');
        if (access.code === 403 || access.code === 404) {
          if (get().project?.id === persistedProjectId) {
            get().setProject(null);
          }
          localStorage.removeItem('fangxinjuhui:lastProjectId');
        }
      }
    } catch (err) {
      // Keep the UI empty on failure; cached project names are not safe to
      // display when the current account has not been authorized for them.
      set({ projects: [], project: null, error: err instanceof Error && err.message ? err.message : '加载项目列表失败' });
    } finally {
      set({ loading: false });
    }
  },

  fetchProject: async (id, options) => {
    const requestId = ++projectLoadRequestId;
    try {
      if (get().project?.id !== id) {
        set((state) => ({
          ...INITIAL,
          projects: state.projects,
          loading: true,
          error: null,
        }));
      }
      set({ loading: true, error: null });
      const res = await api.getProject(id, 'metadata');
      if (requestId !== projectLoadRequestId) return;
      if (res.code !== 0 || !res.data) {
        if (import.meta.env.DEV) {
          set({
            project: {
              id,
              title: '未命名项目',
              status: 'draft',
              updatedAt: Date.now(),
              chapterCount: 0,
              shotCount: 0,
              script: '',
            },
            chapters: [],
            loading: false,
            error: null,
          });
          return;
        }
        set({ loading: false, error: res.message });
        return;
      }
      const project = normalizeProjectData(res.data);
      const projectData = { ...project } as Record<string, any>;
      if (
        !Array.isArray(res.data.markdownDocuments)
        && !Array.isArray(res.data.markdown_documents)
      ) {
        delete projectData.markdownDocuments;
      }
      if (
        !Array.isArray(res.data.markdownFiles)
        && !Array.isArray(res.data.markdown_files)
      ) {
        delete projectData.markdownFiles;
      }
      const currentProject = get().project;
      set({
        project: currentProject?.id === id
          ? mergeProjectDocuments(currentProject, projectData)
          : project,
        loading: false,
      });
      if (options?.loadChapters === false) {
        return;
      }
      // Also load chapters for this project
      const store = get();
      // Restore the persisted graph after chapters are loaded. Rebuilding and
      // persisting a derived graph here would discard custom media nodes.
      await store.loadChapters({ syncCanvas: false });
      if (requestId !== projectLoadRequestId || get().project?.id !== id) return;
      await Promise.allSettled([
        store.loadCharacterLibrary(),
        store.loadSceneLibrary(),
      ]);

      try {
        const animaticRes = await api.listAnimatics(id);
        const latestAnimatic = animaticRes.code === 0 && Array.isArray(animaticRes.data) ? animaticRes.data[0] : null;
        const latestVideoUrl = String(latestAnimatic?.videoUrl || latestAnimatic?.video_url || '').trim();
        if (latestVideoUrl) {
          set((state) => ({
            project: state.project?.id === id
              ? { ...state.project, videoUrl: latestVideoUrl }
              : state.project,
            projects: state.projects.map((item) => (
              item.id === id
                ? { ...item, videoUrl: latestVideoUrl }
                : item
            )),
          }));
        }
      } catch (e) {
        if (requestId !== projectLoadRequestId || get().project?.id !== id) return;
        set({ loading: false, error: e instanceof Error ? e.message : '加载项目失败' });
      }
    } catch (e) {
      console.error('[fetchProject] failed:', e);
      if (requestId !== projectLoadRequestId || get().project?.id !== id) return;
      set({ loading: false, error: e instanceof Error ? e.message : '加载项目失败' });
    }
  },

  saveProject: async (id, data) => {
    try {
      const current = get().project?.id === id
        ? get().project
        : get().projects.find((project) => project.id === id);
      const payload = current?.stateVersion && data.stateVersion === undefined
        ? { ...data, stateVersion: current.stateVersion }
        : data;
      const response = await api.updateProject(id, payload);
      if (response.code !== 0) {
        throw new Error(response.message || '保存项目失败');
      }
      const nextVersion = Number(response.data?.stateVersion ?? response.data?.state_version);
      set((s) => ({
        project: s.project?.id === id
          ? { ...s.project, ...data, ...(nextVersion > 0 ? { stateVersion: nextVersion } : {}) }
          : s.project,
        projects: s.projects.map((p) => (
          p.id === id
            ? { ...p, ...data, ...(nextVersion > 0 ? { stateVersion: nextVersion } : {}) }
            : p
        )),
      }));
    } catch (e) {
      console.error('[saveProject] failed:', e);
      set({ error: e instanceof Error ? e.message : '保存项目失败' });
    }
  },

  syncChaptersToBackend: (projectId) => {
    const previous = chapterSyncInFlight.get(projectId);
    if (previous) {
      chapterSyncQueued.add(projectId);
      return previous.then(async (result) => {
        if (!chapterSyncQueued.delete(projectId)) return result;
        return get().syncChaptersToBackend(projectId);
      });
    }

    const task = (async () => {
      try {
        const { chapters } = get();
        const payload = chapters.map((chapter, chapterIndex) => ({
          id: chapter.id || undefined,
          index: Number.isFinite(Number(chapter.index)) ? Number(chapter.index) : chapterIndex,
          title: chapter.title || `第${chapterIndex + 1}章`,
          content: chapter.description || '',
          shots: (Array.isArray(chapter.shots) ? chapter.shots : []).map((shot) => ({
            id: shot.id || undefined,
            title: shot.title || '',
            description: shot.description || '',
            sceneId: shot.sceneId || '',
            prompt: shot.prompt || '',
            dialogue: shot.dialogue || '',
            cameraAngle: shot.cameraAngle || '',
            notes: shot.notes || '',
            characterIds: shot.characterIds || [],
            characterStageIds: shot.characterStageIds || [],
            shotType: (shot as any).shotType || '',
            width: shot.width,
            height: shot.height,
            duration: shot.duration,
            voiceType: shot.voiceType,
            imageUrl: shot.imageUrl,
            storyboardUrl: shot.storyboardUrl,
            storyboardPrompt: shot.storyboardPrompt,
            storyboardFrames: shot.storyboardFrames,
            storyboardModel: shot.storyboardModel,
            storyboardResolution: shot.storyboardResolution,
            storyboardReferenceImages: shot.storyboardReferenceImages,
            storyboardReferenceHash: shot.storyboardReferenceHash,
            storyboardReferenceSnapshot: shot.storyboardReferenceSnapshot,
            storyboardGenerationKey: shot.storyboardGenerationKey,
            storyboardSpec: shot.storyboardSpec,
            referenceImageIds: shot.referenceImageIds || [],
            status: shot.status,
          })),
        }));

        // The database is the source of truth. The endpoint reconciles the
        // complete snapshot atomically, so a failed request cannot duplicate
        // partially-created chapters or shots.
        const syncRes = await api.syncChapters(projectId, payload);
        if (syncRes.code !== 0 || !syncRes.data) {
          throw new Error(syncRes.message || '同步章节到服务端失败');
        }
        const chapterIdMap = syncRes.data.chapterIdMap || {};
        const shotIdMap: Record<string, string> = syncRes.data.shotIdMap || {};

        // Apply only ID rebinding to the current state. This avoids replacing
        // edits made while the network request was in flight.
        set((state) => ({
          chapters: state.chapters.map((chapter) => {
            const nextChapterId = chapterIdMap[String(chapter.id)] || chapter.id;
            return {
              ...chapter,
              id: nextChapterId,
              shots: chapter.shots.map((shot) => {
                const nextShotId = shotIdMap[String(shot.id)] || shot.id;
                return nextShotId !== shot.id || nextChapterId !== chapter.id
                  ? { ...shot, id: nextShotId, chapterId: nextChapterId }
                  : shot;
              }),
            };
          }),
        }));
        return shotIdMap;
      } catch (e) {
        console.error('[syncChaptersToBackend] failed:', e);
        set({ error: e instanceof Error ? e.message : '同步章节到服务端失败' });
        return null;
      }
    })();

    const completion = task.finally(() => {
      if (chapterSyncInFlight.get(projectId) === completion) {
        chapterSyncInFlight.delete(projectId);
      }
    });
    chapterSyncInFlight.set(projectId, completion);
    return completion;
  },

  loadChapters: async (options) => {
    const { project } = get();
    if (!project) return;
    const shouldSyncCanvas = options?.syncCanvas !== false;
    const requestId = ++chapterLoadRequestId;
    const projectId = project.id;
    const cachedChapters = get().chapters;
    set({ loading: true, error: null });

    // 优先从 DB 表加载章节和分镜（单一真源），回退到 project.script JSON
    const chRes = await api.listChapters(projectId);
    if (requestId !== chapterLoadRequestId || get().project?.id !== projectId) return;
    if (chRes.code === 0 && Array.isArray(chRes.data) && chRes.data.length > 0) {
      // 从 DB 表构建 chapters + shots
      const chapters: Chapter[] = [];
      let shotLoadFailed = false;
      const cachedChaptersById = new Map(
        cachedChapters
          .map((chapter) => [String(chapter.id ?? '').trim(), chapter] as const)
          .filter(([chapterId]) => Boolean(chapterId)),
      );
      const shotRes = typeof api.listProjectShotsPage === 'function'
        ? await api.listProjectShotsPage(projectId, 0, 200)
        : typeof api.listProjectShots === 'function'
          ? await api.listProjectShots(projectId)
        : await Promise.all(
            chRes.data.map((chapter: any) => api.listShots(String(chapter.id))),
          ).then((responses) => ({
            code: responses.every((response) => response.code === 0) ? 0 : 1,
            data: responses.flatMap((response) => (
              response.code === 0 && Array.isArray(response.data) ? response.data : []
            )),
            message: 'ok',
          }));
      shotLoadFailed = shotRes.code !== 0;
      const shotsByChapter = new Map<string, any[]>();
      const shotItems = shotRes.code === 0
        ? Array.isArray(shotRes.data)
          ? shotRes.data
          : Array.isArray(shotRes.data?.items)
            ? shotRes.data.items
            : []
        : [];
      if (shotRes.code === 0 && shotItems.length > 0) {
        for (const shot of shotItems) {
          const chapterId = String(shot.chapterId ?? shot.chapter_id ?? '');
          if (!chapterId) continue;
          const current = shotsByChapter.get(chapterId) ?? [];
          current.push(shot);
          shotsByChapter.set(chapterId, current);
        }
      }
      for (let chapterIndex = 0; chapterIndex < chRes.data.length; chapterIndex += 1) {
        if (requestId !== chapterLoadRequestId || get().project?.id !== projectId) return;
        const chData = chRes.data[chapterIndex];
        const chapterId = String(chData.id);
        const cachedChapter = cachedChaptersById.get(chapterId);
        const persistedShots = shotsByChapter.get(chapterId) ?? [];
        const shots: Shot[] = persistedShots.length > 0 || !shotLoadFailed
          ? persistedShots.map((s: any, i: number) => normalizeStoryboardShot(
              { ...s, id: String(s.id) },
              chapterIndex,
              Number.isFinite(Number(s.index)) ? Number(s.index) : i,
              {
                id: String(s.id),
                chapterId,
                chapterIndex,
                shotIndex: Number.isFinite(Number(s.index)) ? Number(s.index) : i,
                status: s.status ?? 'pending',
                characterIds: Array.isArray(s.characterIds) ? s.characterIds.map(String) : [],
              },
            ))
          : (cachedChapter?.shots ?? []).map((shot, i) => ({
              ...shot,
              chapterId,
              chapterIndex,
              shotIndex: i,
            }));
        chapters.push({
          id: chapterId,
          index: chData.index ?? chapterIndex,
          title: toDisplayText(chData.title) || `第${chapterIndex + 1}章`,
          shots,
          description: toDisplayText(chData.content || chData.description),
        });
      }

      const chapterCount = chapters.length;
      const shotCount = chapters.reduce((sum: number, ch: Chapter) => sum + ch.shots.length, 0);
      const updateCounts = (p: Project | null) =>
        p?.id === project.id ? { ...p, chapterCount, shotCount } : p;

      set((state) => ({
        chapters,
        loading: false,
        error: shotLoadFailed ? '部分分镜暂时加载失败，已保留对应章节的上次可用内容' : null,
        project: updateCounts(state.project),
        projects: state.projects.map((item) =>
          item.id === project.id ? { ...item, chapterCount, shotCount } : item
        ),
      }));
      if (shouldSyncCanvas) {
        get().syncCanvasFromChapters({ chapters });
      }
      return;
    }

    // Fallback: 从 project.script JSON 解析（兼容旧数据）
    const res = typeof api.getProjectScript === 'function'
      ? await api.getProjectScript(projectId)
      : await api.getProject(projectId, 'full');
    if (requestId !== chapterLoadRequestId || get().project?.id !== projectId) return;
    if (res.code !== 0 || !res.data) {
      set({ loading: false, error: res.message });
      return;
    }
    const scriptRaw = res.data.script;
    const script = parseScriptData(scriptRaw);
    let rawChapters = Array.isArray((script as any).chapters)
      ? (script as any).chapters
      : [];

    // 如果 script 是纯文本而非 JSON，创建一个包含全文的章节
    if (rawChapters.length === 0 && typeof scriptRaw === 'string' && scriptRaw.trim()) {
      // 尝试判断是否是小说/长文本
      const text = scriptRaw.trim();
      if (text.length > 20) {
        rawChapters = [{
          title: '第一章',
          description: text,
          scenes: [],
        }];
      }
    }
    const chapters: Chapter[] = [];
    // ... rest of fallback parsing logic ...
    for (const ch of rawChapters) {
      const chapterId = String((ch as any).chapter_id ?? (ch as any).chapterId ?? `ch_${chapters.length + 1}`);
      const rawScenes = Array.isArray((ch as any).scenes) ? (ch as any).scenes : [];
      const shots: Shot[] = rawScenes.map((s: any, i: number) => {
        const id = String(s.scene_id ?? s.sceneId ?? s.id ?? `${chapterId}_shot_${i + 1}`);
        return normalizeStoryboardShot(
          { ...s, id },
          chapters.length,
          i,
          {
            id,
            chapterId,
            chapterIndex: chapters.length,
            shotIndex: i,
            characterIds: Array.isArray(s.characterIds) ? s.characterIds.map(String) : [],
          },
        );
      });
      chapters.push({
        id: chapterId,
        index: chapters.length,
        title: toDisplayText((ch as any).title) || `第${chapters.length + 1}章`,
        shots,
        description: toDisplayText(
          (ch as any).description
          ?? rawScenes.map((scene: any) => toDisplayText(scene?.description)).filter(Boolean).join('\n'),
        ),
      });
    }
    const chapterCount = chapters.length;
    const shotCount = chapters.reduce((sum: number, ch: Chapter) => sum + ch.shots.length, 0);
    const updateCounts = (stateProject: Project | null) => (
      stateProject?.id === project.id
        ? {
            ...stateProject,
            chapterCount,
            shotCount,
          }
        : stateProject
    );

    set((state) => ({
      chapters,
      loading: false,
      project: updateCounts(state.project),
      projects: state.projects.map((item) => (
        item.id === project.id
          ? {
              ...item,
              chapterCount,
              shotCount,
            }
          : item
      )),
    }));
    if (shouldSyncCanvas) {
      get().syncCanvasFromChapters({ chapters });
    }
  },

  loadAssets: async () => {
    const { project } = get();
    if (!project) return;
    const res = await api.listAssets({ projectId: project.id });
    if (res.code !== 0 || !Array.isArray(res.data)) return;
    const items: AssetItem[] = res.data.map((a: any) => ({
          id: a.id,
          type: a.type || 'image',
          name: a.name || '',
          url: a.url || a.thumbnailUrl || '',
          thumbnailUrl: a.thumbnailUrl || a.url || '',
          width: a.width,
          height: a.height,
          duration: a.duration,
          fileSize: a.fileSize,
          createdAt: a.createdAt || Date.now(),
          tags: a.tags ? (typeof a.tags === 'string' ? JSON.parse(a.tags) : a.tags) : [],
          category: a.category,
        }));
    set({ assets: items });
  },

  // ── shot operations ──
  updateShot: (shotId, updates) =>
    (() => {
      const state = get();
      state.pushState();
      state.setChapters(state.chapters.map((ch) => ({
        ...ch,
        shots: ch.shots.map((sh) =>
          sh.id === shotId ? { ...sh, ...updates } : sh,
        ),
      })));
    })(),

  setShotImage: (shotId, url) => {
    const { updateShot } = get();
    updateShot(shotId, { imageUrl: url, status: 'completed' });
  },

  generateAllPending: () => {
    const state = get();
    state.pushState();
    state.setChapters(state.chapters.map((ch) => ({
        ...ch,
        shots: ch.shots.map((sh) =>
          sh.status === 'pending' ? { ...sh, status: 'generating' as const } : sh,
        ),
      })));
  },

  addEmptyShot: (chapterIndex) => {
    const state = get();
    const chapter = state.chapters[chapterIndex];
    if (!chapter) return;
      const shot: Shot = {
        id: genId(),
        chapterIndex,
        shotIndex: chapter.shots.length,
        description: '',
        prompt: '',
        status: 'pending',
        characterIds: [],
      };
    state.pushState();
    state.setChapters(state.chapters.map((ch, i) =>
          i === chapterIndex ? { ...ch, shots: [...ch.shots, shot] } : ch,
    ));
  },

  /** Reorder shots within a chapter using a sorted array of shot IDs */
  reorderShots: (chapterIndex: number, shotIds: string[]) => {
    const state = get();
      const chapter = state.chapters[chapterIndex];
      if (!chapter) return;
      const shotMap = new Map(chapter.shots.map((sh) => [sh.id, sh]));
      const reordered = shotIds
        .map((id, idx) => {
          const shot = shotMap.get(id);
          if (!shot) return null;
          return { ...shot, shotIndex: idx };
        })
        .filter(Boolean) as Shot[];
    state.pushState();
    state.setChapters(state.chapters.map((ch, i) =>
          i === chapterIndex ? { ...ch, shots: reordered } : ch,
    ));
  },

  syncStoryboardTableToChapters: (tableNodeId, rows, options) => {
    const state = get();
    const tableNode = state.canvasNodes.find((node) => node.id === tableNodeId);
    if (tableNode?.data?.type !== 'storyboardTableNode') return;
    if (!Array.isArray(rows) || rows.length === 0) return;

    const tableData = tableNode.data as Record<string, unknown>;
    const defaultChapterId = String(tableData.chapterId ?? '').trim();
    const defaultChapterIndex = Number(tableData.chapterIndex ?? -1);
    const grouped = new Map<number, StoryboardTableRow[]>();
    for (const row of rows) {
      const rowChapterId = String(row.chapterId ?? '').trim();
      let targetIndex = rowChapterId
        ? state.chapters.findIndex((chapter) => String(chapter.id ?? '') === rowChapterId)
        : -1;
      if (targetIndex < 0 && Number.isFinite(Number(row.chapterIndex))) {
        targetIndex = Number(row.chapterIndex);
      }
      if (targetIndex < 0 && defaultChapterId) {
        targetIndex = state.chapters.findIndex(
          (chapter) => String(chapter.id ?? '') === defaultChapterId,
        );
      }
      if (targetIndex < 0 && defaultChapterIndex >= 0) {
        targetIndex = defaultChapterIndex;
      }
      if (targetIndex < 0 || !state.chapters[targetIndex]) continue;
      const bucket = grouped.get(targetIndex) ?? [];
      bucket.push(row);
      grouped.set(targetIndex, bucket);
    }
    if (grouped.size === 0) return;

    let changed = false;
    const nextChapters = state.chapters.map((chapter, targetChapterIndex) => {
      const chapterRows = grouped.get(targetChapterIndex);
      if (!chapterRows) return chapter;

      const existingById = new Map(chapter.shots.map((shot) => [String(shot.id), shot]));
      const existingByShotNo = new Map(
        chapter.shots.map((shot, index) => [
          Number(shot.shotIndex ?? index) + 1,
          shot,
        ]),
      );
      const consumed = new Set<string>();
      const nextRows = chapterRows.map((row, rowIndex) => {
        const rowData = row as StoryboardTableRow & Record<string, unknown>;
        const requestedShotId = String(
          rowData.shotId
            ?? rowData.shot_id
            ?? rowData.id
            ?? '',
        ).trim();
        const matched = (
          (requestedShotId && existingById.get(requestedShotId))
          || existingByShotNo.get(Number(row.shotNo))
        );
        if (matched) consumed.add(String(matched.id));

        const shot = matched ?? {
          id: requestedShotId || String(row.id),
          chapterId: chapter.id,
          chapterIndex: targetChapterIndex,
          shotIndex: rowIndex,
          description: '',
          prompt: '',
          status: 'pending' as const,
          characterIds: [],
        };
        const previousSpec = (
          shot.storyboardSpec && typeof shot.storyboardSpec === 'object'
            ? shot.storyboardSpec
            : {}
        ) as Record<string, unknown>;
        const durationRaw = String(row.duration ?? '');
        const durationRange = durationRaw.match(
          /(\d+(?:\.\d+)?)\s*(?:-|~|至|到)\s*(\d+(?:\.\d+)?)/,
        );
        const durationText = durationRange
          ? String(Number(durationRange[2]) - Number(durationRange[1]))
          : durationRaw.match(/[\d.]+/)?.[0];
        const camera = String(
          row.cameraAngle
            ?? rowData.camera
            ?? previousSpec.camera
            ?? shot.cameraAngle
            ?? '',
        );
        const shotType = String(row.shotType ?? previousSpec.shotType ?? (shot as any).shotType ?? '');
        const imageUrl = String(row.imageUrl ?? shot.imageUrl ?? '') || undefined;
        const storyboardSpec = {
          ...previousSpec,
          scene: String(row.scene ?? previousSpec.scene ?? ''),
          sceneId: String(row.sceneId ?? shot.sceneId ?? previousSpec.sceneId ?? ''),
          characters: row.characters ?? previousSpec.characters ?? '',
          characterIds: Array.isArray(row.characterIds)
            ? row.characterIds.map(String)
            : shot.characterIds ?? [],
          props: row.props ?? previousSpec.props ?? '',
          description: String(row.description ?? shot.description ?? ''),
          action: row.action ?? previousSpec.action ?? '',
          shotType,
          camera,
          focalLength: row.focalLength ?? previousSpec.focalLength ?? '',
          motion: row.motion ?? row.cameraMovement ?? previousSpec.motion ?? '',
          composition: row.composition ?? previousSpec.composition ?? '',
          lighting: row.lighting ?? previousSpec.lighting ?? '',
          dialogue: row.dialogue ?? shot.dialogue ?? '',
          narration: row.narration ?? previousSpec.narration ?? '',
          sound: row.sound ?? previousSpec.sound ?? '',
          duration: durationText ? Number(durationText) : shot.duration,
          prompt: String(row.prompt ?? shot.prompt ?? ''),
          storyboardPrompt: String(
            row.storyboardPrompt
              ?? rowData.storyboard_prompt
              ?? (shot as any).storyboardPrompt
              ?? previousSpec.storyboardPrompt
              ?? '',
          ),
          videoPrompt: String(
            row.videoPrompt
              ?? (shot as any).videoPrompt
              ?? previousSpec.videoPrompt
              ?? previousSpec.video_prompt
              ?? '',
          ),
          animationChain: row.animationChain ?? previousSpec.animationChain ?? '',
          physicsDetail: row.physicsDetail ?? previousSpec.physicsDetail ?? '',
          styleConsistency: row.styleConsistency ?? previousSpec.styleConsistency ?? '',
          energyLevel: row.energyLevel ?? previousSpec.energyLevel ?? '',
          transition: row.transition ?? previousSpec.transition ?? '',
        };
        return {
          ...shot,
          id: String(shot.id),
          chapterId: chapter.id,
          chapterIndex: targetChapterIndex,
          shotIndex: rowIndex,
          sceneId: String(row.sceneId ?? shot.sceneId ?? ''),
          scene: String(row.scene ?? (shot as any).scene ?? ''),
          props: String(row.props ?? (shot as any).props ?? ''),
          description: String(row.description ?? shot.description ?? ''),
          prompt: String(row.prompt ?? shot.prompt ?? ''),
          storyboardPrompt: String(
            row.storyboardPrompt
              ?? rowData.storyboard_prompt
              ?? (shot as any).storyboardPrompt
              ?? '',
          ) || undefined,
          videoPrompt: String(
            row.videoPrompt
              ?? (shot as any).videoPrompt
              ?? previousSpec.videoPrompt
              ?? previousSpec.video_prompt
              ?? '',
          ) || undefined,
          dialogue: String(row.dialogue ?? shot.dialogue ?? ''),
          cameraAngle: camera,
          shotType,
          action: String(row.action ?? (shot as any).action ?? ''),
          motion: String(row.motion ?? row.cameraMovement ?? (shot as any).motion ?? ''),
          cameraMovement: String(row.cameraMovement ?? row.motion ?? (shot as any).cameraMovement ?? ''),
          focalLength: String(row.focalLength ?? (shot as any).focalLength ?? ''),
          composition: String(row.composition ?? (shot as any).composition ?? ''),
          lighting: String(row.lighting ?? (shot as any).lighting ?? ''),
          narration: String(row.narration ?? (shot as any).narration ?? ''),
          sound: String(row.sound ?? (shot as any).sound ?? ''),
          characterIds: Array.isArray(row.characterIds)
            ? row.characterIds.map(String)
            : shot.characterIds,
          characterStageIds: Array.isArray(row.characterStageIds)
            ? row.characterStageIds.map(String)
            : shot.characterStageIds,
          storyboardSpec,
          duration: durationText ? Number(durationText) : shot.duration,
          imageUrl,
          status: imageUrl ? 'completed' as const : shot.status,
          storyboardUrl: String(row.storyboardUrl ?? shot.storyboardUrl ?? '') || undefined,
          storyboardFrames: Array.isArray(row.storyboardFrames)
            ? row.storyboardFrames
            : shot.storyboardFrames,
          audioUrl: String(row.audioUrl ?? shot.audioUrl ?? '') || undefined,
          notes: String(rowData.notes ?? row.narration ?? shot.notes ?? ''),
          title: shot.title || String(rowData.title ?? ''),
        };
      });
      const untouched = chapter.shots
        .filter((shot) => !consumed.has(String(shot.id)))
        .map((shot, index) => ({
          ...shot,
          chapterId: chapter.id,
          chapterIndex: targetChapterIndex,
          shotIndex: nextRows.length + index,
        }));
      const nextShots = [...nextRows, ...untouched];
      const chapterChanged = JSON.stringify(nextShots) !== JSON.stringify(chapter.shots);
      changed = changed || chapterChanged;
      return chapterChanged ? { ...chapter, shots: nextShots } : chapter;
    });

    if (!changed) return;
    set({ chapters: nextChapters });
    if (options?.syncCanvas !== false) {
      get().syncCanvasFromChapters({ chapters: nextChapters, persist: false });
    }
    if (options?.persist !== false && state.project?.id) {
      void get().syncChaptersToBackend(state.project.id);
    }
  },

  /** Sync canvas containers that have no matching chapter entry back into chapters[] */
  syncCanvasContainersToChapters: () => {
    const { canvasNodes, chapters } = get();
    const shotContainers = canvasNodes.filter(
      (n) => n.type === 'shotContainer' && !(n.data as any)?.source?.startsWith('chapter_layout'),
    );
    // During workspace startup chapters can still be loading. Rebuilding the
    // graph from an empty chapter list would silently delete newly-created
    // structural nodes and their edges.
    if (shotContainers.length === 0 || chapters.length === 0) return;

    const newChapters = chapters.map((ch) => ({ ...ch, shots: [...ch.shots] }));
    let changed = false;
    for (const node of shotContainers) {
      const nodeData = (node.data ?? {}) as Record<string, unknown>;
      const chapterIndex = Number(nodeData.chapterIndex ?? 0);
      const chapterId = nodeData.chapterId ? String(nodeData.chapterId) : null;
      const shotId = String(nodeData.shotId ?? node.id);
      const description = toDisplayText(nodeData.description);
      const prompt = toDisplayText(nodeData.prompt);
      const imageUrl = toDisplayText(nodeData.imageUrl) || undefined;

      // Find matching chapter by index or by id
      const chapter = newChapters[chapterIndex] ?? (chapterId ? newChapters.find((ch) => ch.id === chapterId) : undefined);
      if (!chapter) continue;

      const existingIdx = chapter.shots.findIndex((s) => s.id === shotId);
      if (existingIdx >= 0) {
        // Update existing shot
        const existingShot = chapter.shots[existingIdx];
        const nextShot = {
          ...existingShot,
          description: description || existingShot.description,
          prompt: prompt || existingShot.prompt,
          imageUrl: imageUrl || existingShot.imageUrl,
        };
        changed = changed || (
          nextShot.description !== existingShot.description
          || nextShot.prompt !== existingShot.prompt
          || nextShot.imageUrl !== existingShot.imageUrl
        );
        chapter.shots[existingIdx] = nextShot;
      } else {
        // Add new shot
        chapter.shots.push({
          id: shotId,
          chapterIndex: chapter.index,
          shotIndex: chapter.shots.length,
          description,
          prompt,
          imageUrl,
          status: imageUrl ? 'completed' : 'pending',
          characterIds: [],
        });
        changed = true;
      }
    }

    if (!changed) return;
    set({ chapters: newChapters });
    get().syncCanvasFromChapters({ chapters: newChapters });
  },

  syncCanvasFromChapters: (options) => {
    const { project, chapters, canvasNodes, canvasEdges } = get();
    const sourceChapters = options?.chapters ?? chapters;
    if (!project) return;

    const layout = buildChapterCanvasLayout(
      sourceChapters,
      canvasNodes,
      canvasEdges,
      { enableFrames: CANVAS_FRAMES_ENABLED },
    );
    const nextSource = options?.source ?? 'derived';
    const graphChanged = !sameCanvasArray(canvasNodes, layout.nodes)
      || !sameCanvasArray(canvasEdges, layout.edges);
    if (
      !graphChanged
      && project.id === get().canvasProjectId
      && nextSource === get().canvasSource
    ) {
      return;
    }

    set({
      canvasNodes: layout.nodes,
      canvasEdges: layout.edges,
      canvasProjectId: project.id,
      canvasSource: nextSource,
    });

    if (graphChanged && options?.persist !== false) {
      void get().persistCanvasState();
    }
  },

  addChild: (shotId) => {
    const state = get();
    for (const ch of state.chapters) {
        const idx = ch.shots.findIndex((sh) => sh.id === shotId);
        if (idx !== -1) {
          const child: Shot = {
            id: genId(),
            chapterIndex: ch.index,
            shotIndex: idx + 1,
            description: '',
            prompt: '',
            status: 'pending',
            characterIds: [],
          };
          state.pushState();
          state.setChapters(state.chapters.map((chap) =>
              chap.index === ch.index
                ? {
                    ...chap,
                    shots: [
                      ...chap.shots.slice(0, idx + 1),
                      child,
                      ...chap.shots.slice(idx + 1),
                    ],
                  }
                : chap,
          ));
          return;
        }
      }
  },

  parseScriptToChapters: (script) => {
    const chapters = splitScriptTextToChapters(script);
    const store = get();
    store.setChapters(chapters);
    if (store.project) {
      store.setProject({
        ...store.project,
        chapterCount: chapters.length,
        shotCount: chapters.reduce((sum, c) => sum + c.shots.length, 0),
      });
    }
  },

  // ── canvas mode ──
  canvasMode: 'overview',
  activeContainerId: null,
  enterContainer: (containerId) =>
    set({ canvasMode: 'container', activeContainerId: containerId }),
  exitContainer: () =>
    set((state) => ({
      canvasMode: 'overview',
      activeContainerId: null,
      selectedShotId: '',
      selectedScriptNodeId: '',
      rightPanel: 'chat',
      canvasNodes: state.canvasNodes.map((node) => (
        node.selected ? { ...node, selected: false } : node
      )),
    })),

  // ── UI state ──
  selectedShotId: INITIAL.selectedShotId,
  setSelectedShotId: (id) =>
    set((state) => {
      const rightPanel = id ? 'shotDetail' : 'chat';
      if (
        state.selectedShotId === id
        && state.selectedScriptNodeId === ''
        && state.rightPanel === rightPanel
      ) {
        return state;
      }
      return {
        selectedShotId: id,
        selectedScriptNodeId: '',
        rightPanel,
      };
    }),
  selectedScriptNodeId: INITIAL.selectedScriptNodeId,
  setSelectedScriptNodeId: (id) =>
    set((state) => {
      if (state.selectedScriptNodeId === id && state.selectedShotId === '') {
        return state;
      }
      return {
        selectedScriptNodeId: id,
        selectedShotId: '',
      };
    }),
  activeCanvasNodeId: INITIAL.activeCanvasNodeId,
  setActiveCanvasNodeId: (id) =>
    set((state) => state.activeCanvasNodeId === id ? state : { activeCanvasNodeId: id }),
  rightPanel: INITIAL.rightPanel,
  setRightPanel: (p) => set({ rightPanel: p, rightPanelCollapsed: false }),
  rightPanelCollapsed: INITIAL.rightPanelCollapsed,
  setRightPanelCollapsed: (collapsed) => set({ rightPanelCollapsed: collapsed }),
  leftPanelCollapsed: INITIAL.leftPanelCollapsed,
  setLeftPanelCollapsed: (collapsed) => set({ leftPanelCollapsed: collapsed }),
  leftPanelTab: INITIAL.leftPanelTab,
  setLeftPanelTab: (tab) => set({ leftPanelTab: tab }),

  // ── Assets ──
  assets: INITIAL.assets,
  setAssets: (list) => set({ assets: list }),
  addAsset: (item) => set((s) => ({ assets: [...s.assets, item] })),
  deleteAsset: (id) =>
    set((s) => ({ assets: s.assets.filter((a) => a.id !== id) })),
  updateAsset: (id, updates) =>
    set((s) => ({
      assets: s.assets.map((a) => (a.id === id ? { ...a, ...updates } : a)),
    })),
  getAssetsByType: (type) => get().assets.filter((a) => a.type === type),

  // ── Canvas Node/Edge Persistence ──
  canvasNodes: INITIAL.canvasNodes,
  canvasEdges: INITIAL.canvasEdges,
  canvasViewport: INITIAL.canvasViewport,
  canvasProjectId: INITIAL.canvasProjectId,
  canvasSource: INITIAL.canvasSource,
  setCanvasState: (nodes, edges, viewport, projectId, source = 'none') =>
    set((state) => {
      // API restore is authoritative over a temporary derived graph. Once the
      // persisted graph is restored, a later chapter-derived refresh must not
      // erase custom media nodes.
      if (source === 'derived' && state.canvasSource === 'api') {
        return state;
      }
      // User-driven updates must win over an in-flight API restore. Without
      // this marker, a slow empty/401 response can erase newly added nodes.
      const safeGraph = sanitizeCanvasGraph(nodes, edges, viewport);
      const nextProjectId = projectId === undefined ? state.canvasProjectId : projectId;
      const currentNodes = Array.isArray(state.canvasNodes) ? state.canvasNodes : [];
      const currentEdges = Array.isArray(state.canvasEdges) ? state.canvasEdges : [];
      const sameNodes = safeGraph.nodes.length === currentNodes.length
        && safeGraph.nodes.every((node, index) => node === currentNodes[index]);
      const sameEdges = safeGraph.edges.length === currentEdges.length
        && safeGraph.edges.every((edge, index) => edge === currentEdges[index]);
      const currentViewport = state.canvasViewport;
      const nextViewport = safeGraph.viewport;
      const sameViewport = currentViewport === nextViewport
        || (
          currentViewport?.x === nextViewport?.x
          && currentViewport?.y === nextViewport?.y
          && currentViewport?.zoom === nextViewport?.zoom
        );

      // Canvas effects often re-run after an unrelated store update. Do not
      // publish a new graph snapshot when normalization produced no change.
      // This is especially important with React 19 + Zustand external stores:
      // repeated equivalent snapshots can become an update-depth loop.
      if (
        sameNodes
        && sameEdges
        && sameViewport
        && nextProjectId === state.canvasProjectId
        && source === state.canvasSource
      ) {
        return state;
      }

      if (source === 'none') canvasMutationGeneration += 1;
      return {
        canvasNodes: safeGraph.nodes,
        canvasEdges: safeGraph.edges,
        canvasViewport: safeGraph.viewport,
        canvasProjectId: nextProjectId,
        canvasSource: source,
      };
    }),
  setCanvasViewport: (viewport) =>
    set((state) => {
      const nextViewport = sanitizeCanvasViewport(viewport);
      if (
        state.canvasViewport?.x === nextViewport?.x
        && state.canvasViewport?.y === nextViewport?.y
        && state.canvasViewport?.zoom === nextViewport?.zoom
      ) {
        return state;
      }
      return { canvasViewport: nextViewport };
    }),
  syncCanvasRelations: (options) => {
    const state = get();
    const result = reconcileCanvasRelations(state.canvasNodes, state.canvasEdges);
    if (!result.changed) return;

    if (options?.pushHistory !== false) {
      state.pushState();
    }

    canvasMutationGeneration += 1;
    set({
      canvasNodes: result.nodes,
      canvasSource: 'none',
    });

    const current = get();
    for (const [tableNodeId, rows] of result.storyboardTableUpdates) {
      current.syncStoryboardTableToChapters(tableNodeId, rows, {
        syncCanvas: false,
        persist: options?.persist !== false,
      });
    }

    if (options?.persist !== false) {
      void get().persistCanvasState();
    }
  },
  updateCanvasNodeData: (nodeId, updates, options) => {
    const state = get();
    const targetNode = state.canvasNodes.find((node) => node.id === nodeId);
    if (!targetNode) return;

    const targetData = targetNode.data && typeof targetNode.data === 'object'
      ? targetNode.data as Record<string, unknown>
      : {};
    const hasDataChanges = Object.entries(updates).some(([key, value]) => (
      !Object.is(targetData[key], value)
    ));

    const nextData = { ...targetNode.data, ...updates } as CanvasNodeData;
    const targetShotId = String(
      (nextData as Record<string, unknown>).shotId
        ?? (nextData as Record<string, unknown>).shot_id
        ?? '',
    ).trim();
    // Frame geometry lives in both `data.width/height` (what the frame node
    // renders from) and the top-level node fields (what React Flow and the
    // persisted graph use). Keep them in step so a resized frame survives a
    // reload instead of snapping back to its stored dimensions.
    const nextWidth = Number(updates.width);
    const nextHeight = Number(updates.height);
    const hasWidth = Number.isFinite(nextWidth) && nextWidth > 0;
    const hasHeight = Number.isFinite(nextHeight) && nextHeight > 0;
    const hasGeometryChanges = (
      (hasWidth && targetNode.width !== nextWidth)
      || (hasHeight && targetNode.height !== nextHeight)
      || (hasWidth && targetNode.measured?.width !== nextWidth)
      || (hasHeight && targetNode.measured?.height !== nextHeight)
    );
    if (!hasDataChanges && !hasGeometryChanges) return;

    const nextNodes = state.canvasNodes.map((node) =>
      node.id === nodeId
        ? {
            ...node,
            data: nextData,
            ...(hasWidth ? { width: nextWidth } : null),
            ...(hasHeight ? { height: nextHeight } : null),
            ...(hasWidth || hasHeight
              ? {
                  measured: {
                    ...(node.measured ?? {}),
                    ...(hasWidth ? { width: nextWidth } : null),
                    ...(hasHeight ? { height: nextHeight } : null),
                  },
                }
              : null),
          }
        : node,
    );
    const nextChapters = targetShotId
      ? state.chapters.map((chapter) => ({
          ...chapter,
          shots: chapter.shots.map((shot) => (
            String(shot.id) === targetShotId
              ? {
                  ...shot,
                  ...(updates.description !== undefined ? { description: String(updates.description ?? '') } : {}),
                  ...(updates.prompt !== undefined ? { prompt: String(updates.prompt ?? '') } : {}),
                  ...(updates.imageUrl !== undefined ? { imageUrl: String(updates.imageUrl ?? '') } : {}),
                  ...(updates.status !== undefined ? { status: String(updates.status) as Shot['status'] } : {}),
                  ...(updates.duration !== undefined
                    ? { duration: Number(updates.duration) || undefined }
                    : {}),
                  ...(updates.cameraAngle !== undefined
                    ? { cameraAngle: String(updates.cameraAngle ?? '') }
                    : {}),
                  ...(updates.camera !== undefined
                    ? { cameraAngle: String(updates.camera ?? '') }
                    : {}),
                }
              : shot
          )),
        }))
      : state.chapters;

    // A node-data edit is also a local canvas mutation. Mark it so an
    // in-flight initial restore cannot overwrite the user's update.
    canvasMutationGeneration += 1;
    set({
      canvasNodes: nextNodes,
      chapters: nextChapters,
      canvasSource: 'none',
    });
    get().syncCanvasRelations({
      persist: options?.persist !== false,
      pushHistory: false,
    });
    if (options?.persist !== false) {
      void get().persistCanvasState();
    }
  },
  dissolveFrame: (frameId) => {
    const state = get();
    const frame = state.canvasNodes.find((node) => node.id === frameId);
    if (!frame) return;

    const nodeById = new Map(state.canvasNodes.map((node) => [node.id, node] as const));
    const parentPosition = frame.parentId
      ? getAbsoluteCanvasNodePosition(nodeById.get(frame.parentId)!, nodeById)
      : { x: 0, y: 0 };

    // Re-root direct children at their absolute coordinates so dissolving the
    // container is a pure metadata change — nothing on screen moves.
    const nextNodes = state.canvasNodes
      .filter((node) => node.id !== frameId)
      .map((node) => {
        if (node.parentId !== frameId) return node;
        const absolute = getAbsoluteCanvasNodePosition(node, nodeById);
        const { extent: _extent, expandParent: _expandParent, ...rest } = node;
        return {
          ...rest,
          parentId: undefined,
          position: {
            x: absolute.x - parentPosition.x,
            y: absolute.y - parentPosition.y,
          },
        };
      });
    const nextEdges = state.canvasEdges.filter(
      (edge) => edge.source !== frameId && edge.target !== frameId,
    );

    get().pushState();
    canvasMutationGeneration += 1;
    set({ canvasNodes: nextNodes, canvasEdges: nextEdges, canvasSource: 'none' });
    void get().persistCanvasState();
  },
  deleteFrameWithChildren: (frameId) => {
    const state = get();
    const frame = state.canvasNodes.find((node) => node.id === frameId);
    if (!frame) return;

    const removedIds = new Set<string>([
      frameId,
      ...collectCanvasFrameDescendants(frameId, state.canvasNodes).map((node) => node.id),
    ]);
    const nextNodes = state.canvasNodes.filter((node) => !removedIds.has(node.id));
    const nextEdges = state.canvasEdges.filter(
      (edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target),
    );

    get().pushState();
    canvasMutationGeneration += 1;
    set({ canvasNodes: nextNodes, canvasEdges: nextEdges, canvasSource: 'none' });
    void get().persistCanvasState();
  },
  persistCanvasState: async () => {
    const state = get();
    const { project, canvasNodes, canvasEdges, canvasViewport, canvasProjectId } = state;
    const projectId = project?.id ?? canvasProjectId;
    if (!projectId) return;
    const persistGeneration = canvasPersistGeneration;
    const persistVersion = (canvasPersistVersions.get(projectId) ?? 0) + 1;
    canvasPersistVersions.set(projectId, persistVersion);

    // Coalesce bursts before cloning or sending the full graph. The snapshot
    // is captured when the debounced task actually runs, so rapid edits only
    // pay for one deep clone and one PATCH.
    return enqueueCanvasPersist(projectId, async () => {
      // Initialization and UI interactions can enqueue several snapshots in
      // one tick. Skip queued snapshots that were superseded before sending.
      if (
        persistGeneration !== canvasPersistGeneration
        || canvasPersistVersions.get(projectId) !== persistVersion
      ) {
        return;
      }
      const latestState = get();
      const graph = {
        nodes: latestState.canvasProjectId === projectId ? latestState.canvasNodes : canvasNodes,
        edges: latestState.canvasProjectId === projectId ? latestState.canvasEdges : canvasEdges,
        viewport: latestState.canvasProjectId === projectId ? latestState.canvasViewport : canvasViewport,
      } as { nodes: CanvasNode[]; edges: Edge[]; viewport: Viewport | null };
      const compacted = compactCanvasState(graph);
      const mediaSignature = canvasMediaSignature(compacted.media);
      const mediaChanged = canvasMediaSignatures.get(projectId) !== mediaSignature;
      try {
        const currentProject = latestState.project?.id === projectId
          ? latestState.project
          : latestState.projects.find((project) => project.id === projectId);
        const payload = {
          canvasLayout: compacted.layout,
          ...(mediaChanged ? { canvasMedia: compacted.media } : {}),
          ...(currentProject?.stateVersion
            ? { stateVersion: currentProject.stateVersion }
            : {}),
        };
        // Keep a narrow fallback for older test doubles/embedded clients. The
        // production API uses PUT /canvas so media replacement is atomic.
        const response = typeof api.updateCanvasState === 'function'
          ? await api.updateCanvasState(projectId, payload)
          : await api.updateProject(projectId, payload);
        if (response.code !== 0) {
          throw new Error(response.message || '保存画布失败');
        }
        if (mediaChanged) {
          canvasMediaSignatures.set(projectId, mediaSignature);
        }
        if (persistGeneration !== canvasPersistGeneration) return;
        const nextVersion = Number(response.data?.stateVersion ?? response.data?.state_version);
        if (nextVersion > 0) {
          set((state) => ({
            project: state.project?.id === projectId
              ? {
                  ...state.project,
                  ...(canvasPersistVersions.get(projectId) === persistVersion
                    ? {
                        canvasLayout: compacted.layout,
                        ...(mediaChanged ? { canvasMedia: compacted.media } : {}),
                      }
                    : {}),
                  stateVersion: nextVersion,
                }
              : state.project,
            projects: state.projects.map((project) => (
              project.id === projectId
                ? {
                    ...project,
                    ...(canvasPersistVersions.get(projectId) === persistVersion
                      ? {
                          canvasLayout: compacted.layout,
                          ...(mediaChanged ? { canvasMedia: compacted.media } : {}),
                        }
                      : {}),
                    stateVersion: nextVersion,
                  }
                : project
            )),
          }));
        }
      } catch (e) {
        console.error('[persistCanvasState] 保存画布失败:', e);
      }
    });
  },
  createCanvasRelation: (sourceId, targetId, relation = { type: 'related', label: '关联', strength: 1 }) => {
    const state = get();
    if (
      sourceId === targetId
      || !state.canvasNodes.some((node) => node.id === sourceId)
      || !state.canvasNodes.some((node) => node.id === targetId)
    ) {
      return null;
    }

    const relationType = relation?.type ?? 'related';
    const duplicate = state.canvasEdges.some((edge) =>
      edge.source === sourceId
      && edge.target === targetId
      && ((edge.data as any)?.relation?.type ?? (edge.type === 'relation' ? 'related' : undefined)) === relationType,
    );
    if (duplicate) return null;

    const edgeId = genId().replace(/^id_/, 'edge_relation_');
    const sourceNode = state.canvasNodes.find((node) => node.id === sourceId);
    const targetNode = state.canvasNodes.find((node) => node.id === targetId);
    const inheritedTargetData = sourceNode && targetNode
      ? inheritNodeInputs(
          [sourceNode],
          targetNode.data?.type ?? targetNode.type ?? '',
        )
      : {};
    const nextNodes = Object.keys(inheritedTargetData).length > 0
      ? state.canvasNodes.map((node) =>
          node.id === targetId
            ? { ...node, data: { ...node.data, ...inheritedTargetData } }
            : node,
        )
      : state.canvasNodes;
    state.pushState();
    state.setCanvasState(
      nextNodes,
      [
        ...state.canvasEdges,
        {
          id: edgeId,
          source: sourceId,
          target: targetId,
          type: 'relation',
          data: { relation },
        } as Edge,
      ],
      state.canvasViewport,
      state.canvasProjectId,
    );
    state.syncCanvasContainersToChapters();
    void state.persistCanvasState();
    return edgeId;
  },
  removeCanvasRelation: (edgeId) => {
    const state = get();
    if (!state.canvasEdges.some((edge) => edge.id === edgeId)) return;
    state.pushState();
    state.setCanvasState(
      state.canvasNodes,
      state.canvasEdges.filter((edge) => edge.id !== edgeId),
      state.canvasViewport,
      state.canvasProjectId,
    );
    void state.persistCanvasState();
  },

  // ── React Flow Change Handlers ──
  onNodesChange: (changes) => {
    set((state) => {
      const nextNodes = applyNodeChangesLocal(changes, state.canvasNodes);
      if (sameCanvasArray(state.canvasNodes, nextNodes)) return state;
      canvasMutationGeneration += 1;
      return {
        canvasNodes: nextNodes,
        canvasSource: 'none',
      };
    });
  },
  onEdgesChange: (changes) => {
    set((state) => {
      const nextEdges = applyEdgeChangesLocal(changes, state.canvasEdges);
      if (sameCanvasArray(state.canvasEdges as Edge[], nextEdges as Edge[])) return state;
      canvasMutationGeneration += 1;
      return {
        canvasEdges: nextEdges,
        canvasSource: 'none',
      };
    });
  },

  // ── Chain Actions ─────────────────────────────────────
  handleChainAction: (actionId, selectedNodes) => {
    if (actionId === 'chain_shot_to_image') {
      const current = get();
      const permission = requestCanvasImageGeneration({
        projectId: current.project?.id ?? current.canvasProjectId,
        requirementData: current.project?.requirementData,
      });
      if (permission !== true) {
        void permission.then((allowed) => {
          if (allowed) get().handleChainAction(actionId, selectedNodes);
        });
        return;
      }
    }
    const state = get();
    const nodeById = new Map(state.canvasNodes.map((node) => [node.id, node]));
    const uniqueSelectedNodes = selectedNodes.filter((node, index, list) =>
      nodeById.has(node.id) && list.findIndex((candidate) => candidate.id === node.id) === index,
    );
    const relationTypeOf = (edge: Edge) =>
      (edge.data as any)?.relation?.type ?? (edge.type === 'relation' ? 'related' : undefined);
    const newNodes: CanvasNode[] = [];
    const updatedNodes = new Map<string, CanvasNode>();
    const newEdges: Edge[] = [];
    const runs: Array<{ source: CanvasNode; targetIds: string[] }> = [];
    const frameBatches: Array<{
      source: CanvasNode;
      targetIds: string[];
      title: string;
      frameKey: string;
      chapterId: string;
      sourceLabel: string;
    }> = [];

    const addEdge = (sourceId: string, targetId: string, relation: RelationMeta) => {
      newEdges.push({
        id: genId().replace(/^id_/, 'edge_chain_'),
        source: sourceId,
        target: targetId,
        type: 'relation',
        data: {
          relation: {
            ...relation,
            metadata: {
              ...(relation.metadata ?? {}),
              generatedBy: actionId,
              sourceNodeId: sourceId,
            },
          },
        },
      });
    };

    for (const selected of uniqueSelectedNodes) {
      const source = nodeById.get(selected.id);
      if (!source) continue;
      const sourceType = source.data?.type ?? source.type;
      const sourceData = (source.data ?? {}) as Record<string, unknown>;

      if (actionId === 'chain_text_to_shot' && sourceType === 'textNode') {
        const existing = state.canvasEdges.find((edge) =>
          edge.source === source.id
            && relationTypeOf(edge) === 'text_to_shot'
            && nodeById.has(edge.target)
            && nodeById.get(edge.target)?.data?.type === 'storyboardTableNode',
        );
        if (existing) {
          const target = nodeById.get(existing.target);
          const targetStatus = String(
            state.nodeStatusMap[target?.id ?? '']
              ?? (target?.data as any)?.status
              ?? '',
          ).toLowerCase();
          if (!target || !targetStatus.startsWith('failed')) continue;
          runs.push({ source, targetIds: [target.id] });
          continue;
        }

        const targetId = genId().replace(/^id_/, 'storyboard_chain_');
        const width = Number(sourceData.width) || 200;
        const inherited = inheritNodeInputs([source], 'storyboardTableNode');
        const prompt = String(inherited.prompt ?? sourceData.text ?? '').trim();
        const targetNode = {
          id: targetId,
          type: 'storyboardTableNode',
          position: {
            x: (source.position?.x ?? 0) + width + 60,
            y: source.position?.y ?? 0,
          },
          data: {
            type: 'storyboardTableNode',
            source: 'chain_text_to_shot',
            chapterId: typeof sourceData.chapterId === 'string' ? sourceData.chapterId : undefined,
            title: `${String(sourceData.chapterTitle ?? '新章节')} · 分镜脚本`,
            // Do not display a prompt-only placeholder as a completed shot.
            // The structured model will create the first real rows.
            rows: [],
            status: 'pending',
            prompt,
            width: 480,
            height: 270,
            aspectRatio: '16:9',
            compact: true,
            ...inherited,
          },
        } as CanvasNode;
        const existingFrame = getCanvasFrameAncestor(source, nodeById);
        if (CANVAS_FRAMES_ENABLED && existingFrame) {
          // No `extent: 'parent'` here: frames grow to contain their children,
          // so children must stay free to move past the frame border.
          targetNode.parentId = existingFrame.id;
          targetNode.position = {
            x: (source.position?.x ?? 0) + width + 60,
            y: source.position?.y ?? 0,
          };
          const frameChildren = [
            ...collectCanvasFrameDescendants(existingFrame.id, state.canvasNodes).map((node) => node.id),
            targetNode.id,
          ];
          const wrapped = wrapCanvasNodesInFrame(
            [...state.canvasNodes, targetNode],
            frameChildren,
            {
              id: existingFrame.id,
              title: String((existingFrame.data as Record<string, unknown>)?.title ?? `${String(sourceData.chapterTitle ?? '剧本')} · 转换批次`),
              frameKey: String((existingFrame.data as Record<string, unknown>)?.frameKey ?? `chain:${source.id}`),
              chapterId: String((existingFrame.data as Record<string, unknown>)?.chapterId ?? sourceData.chapterId ?? ''),
              source: String((existingFrame.data as Record<string, unknown>)?.source ?? 'chain_text_to_shot'),
              existingFrame,
              enabled: CANVAS_FRAMES_ENABLED,
            },
          );
          if (wrapped) {
            updatedNodes.set(existingFrame.id, wrapped.frame);
            for (const child of wrapped.children) {
              updatedNodes.set(child.id, child);
            }
          }
          newNodes.push(targetNode);
        } else {
          const wrapped = wrapCanvasNodesInFrame(
            [...state.canvasNodes, targetNode],
            [source.id, targetNode.id],
            {
              id: genId().replace(/^id_/, 'frame_chain_'),
              title: `${String(sourceData.chapterTitle ?? '剧本')} · 转换批次`,
              frameKey: `chain:${source.id}`,
              chapterId: String(sourceData.chapterId ?? ''),
              source: 'chain_text_to_shot',
              enabled: CANVAS_FRAMES_ENABLED,
            },
          );
          if (wrapped) {
            updatedNodes.set(source.id, wrapped.children.find((node) => node.id === source.id) ?? source);
            newNodes.push(
              wrapped.frame,
              ...wrapped.children.filter((node) => node.id !== source.id),
            );
          } else {
            newNodes.push(targetNode);
          }
        }
        addEdge(source.id, targetId, { type: 'text_to_shot', label: '文本→分镜脚本', strength: 1 });
        runs.push({ source, targetIds: [targetId] });
        continue;
      }

      if (actionId === 'chain_shot_to_image' && sourceType === 'shotContainer') {
        const existing = state.canvasEdges.find((edge) =>
          edge.source === source.id
            && relationTypeOf(edge) === 'generated_image'
            && nodeById.has(edge.target),
        );
        if (existing) {
          const target = nodeById.get(existing.target);
          const targetStatus = String(
            state.nodeStatusMap[target?.id ?? '']
              ?? (target?.data as any)?.status
              ?? '',
          ).toLowerCase();
          if (!target || !targetStatus.startsWith('failed')) continue;
          runs.push({ source, targetIds: [target.id] });
          continue;
        }

        const targetId = genId().replace(/^id_/, 'image_chain_');
        const width = Number(sourceData.width) || 280;
        const inherited = inheritNodeInputs([source], 'imageNode');
        const targetNode = {
          id: targetId,
          type: 'imageNode',
          position: {
            x: (source.position?.x ?? 0) + width + 60,
            y: source.position?.y ?? 0,
          },
          data: {
            type: 'imageNode',
            source: 'chain_shot_to_image',
            src: '',
            width: 280,
            height: 200,
            ...inherited,
          },
        } as CanvasNode;
        const existingFrame = getCanvasFrameAncestor(source, nodeById);
        if (CANVAS_FRAMES_ENABLED && existingFrame) {
          // No `extent: 'parent'` here: frames grow to contain their children,
          // so children must stay free to move past the frame border.
          targetNode.parentId = existingFrame.id;
          targetNode.position = {
            x: (source.position?.x ?? 0) + width + 60,
            y: source.position?.y ?? 0,
          };
          const frameChildren = [
            ...collectCanvasFrameDescendants(existingFrame.id, state.canvasNodes).map((node) => node.id),
            targetNode.id,
          ];
          const wrapped = wrapCanvasNodesInFrame(
            [...state.canvasNodes, targetNode],
            frameChildren,
            {
              id: existingFrame.id,
              title: String((existingFrame.data as Record<string, unknown>)?.title ?? `${String(sourceData.title ?? '分镜')} · 转换批次`),
              frameKey: String((existingFrame.data as Record<string, unknown>)?.frameKey ?? `chain:${source.id}:image`),
              chapterId: String((existingFrame.data as Record<string, unknown>)?.chapterId ?? sourceData.chapterId ?? ''),
              source: String((existingFrame.data as Record<string, unknown>)?.source ?? 'chain_shot_to_image'),
              existingFrame,
              enabled: CANVAS_FRAMES_ENABLED,
            },
          );
          if (wrapped) {
            updatedNodes.set(existingFrame.id, wrapped.frame);
            for (const child of wrapped.children) {
              updatedNodes.set(child.id, child);
            }
          }
          newNodes.push(targetNode);
        } else {
          const wrapped = wrapCanvasNodesInFrame(
            [...state.canvasNodes, targetNode],
            [source.id, targetNode.id],
            {
              id: genId().replace(/^id_/, 'frame_chain_'),
              title: `${String(sourceData.title ?? '分镜')} · 转换批次`,
              frameKey: `chain:${source.id}:image`,
              chapterId: String(sourceData.chapterId ?? ''),
              source: 'chain_shot_to_image',
              enabled: CANVAS_FRAMES_ENABLED,
            },
          );
          if (wrapped) {
            updatedNodes.set(source.id, wrapped.children.find((node) => node.id === source.id) ?? source);
            newNodes.push(
              wrapped.frame,
              ...wrapped.children.filter((node) => node.id !== source.id),
            );
          } else {
            newNodes.push(targetNode);
          }
        }
        addEdge(source.id, targetId, { type: 'generated_image', label: '生成画面', strength: 1 });
        runs.push({ source, targetIds: [targetId] });
        continue;
      }

      if (actionId === 'chain_split_shot' && sourceType === 'shotContainer') {
        const splitTargets = state.canvasEdges
          .filter((edge) =>
            edge.source === source.id
            && relationTypeOf(edge) === 'sequence'
            && (edge.data as any)?.relation?.metadata?.generatedBy === actionId
            && nodeById.has(edge.target),
          )
          .map((edge) => nodeById.get(edge.target))
          .filter((node): node is CanvasNode => Boolean(node));
        if (splitTargets.length > 0) {
          frameBatches.push({
            source,
            targetIds: splitTargets.map((target) => target.id),
            title: `${String(sourceData.title ?? '分镜')} · 子镜头`,
            frameKey: `chain_split_shot:${source.id}`,
            chapterId: String(sourceData.chapterId ?? ''),
            sourceLabel: 'chain_split_shot',
          });
          runs.push({ source, targetIds: splitTargets.map((target) => target.id) });
          continue;
        }

        // Do not invent a target count before the model answers. The backend
        // will create exactly the returned children, including zero, one, or
        // many results.
        runs.push({ source, targetIds: [] });
      }
    }

    if (runs.length === 0) return;

    let graphNodesWithFrames = [...state.canvasNodes, ...newNodes];
    for (const batch of frameBatches) {
      graphNodesWithFrames = wrapCanvasBatchInFrame(
        graphNodesWithFrames,
        batch.targetIds,
        [batch.source.id],
        {
          id: genId().replace(/^id_/, 'frame_chain_split_'),
          title: batch.title,
          frameKey: batch.frameKey,
          chapterId: batch.chapterId,
          source: batch.sourceLabel,
          enabled: CANVAS_FRAMES_ENABLED,
        },
      );
    }

    const runNodeIds = new Set(runs.flatMap((run) => [run.source.id, ...run.targetIds]));
    const graphNodes = graphNodesWithFrames.map((node) => {
      const updatedNode = updatedNodes.get(node.id) ?? node;
      return runNodeIds.has(updatedNode.id)
        ? { ...updatedNode, data: { ...updatedNode.data, lastActionId: actionId } }
        : updatedNode;
    });
    const graphChanged = newNodes.length > 0 || newEdges.length > 0
      || updatedNodes.size > 0
      || graphNodes.some((node, index) => node !== state.canvasNodes[index]);
    if (graphChanged) {
      state.pushState();
      state.setCanvasState(
        graphNodes,
        [...state.canvasEdges, ...newEdges],
        state.canvasViewport,
        state.canvasProjectId,
      );
      state.syncCanvasContainersToChapters();
      void state.persistCanvasState();
    }
    for (const nodeId of runNodeIds) {
      get().setNodeStatus(nodeId, 'generating', '准备生成');
    }

    const projectId = state.project?.id ?? state.canvasProjectId;
    if (!projectId) {
      const message = '当前项目尚未准备好，无法执行画布生成。';
      for (const nodeId of runNodeIds) {
        get().setNodeStatus(nodeId, 'failed', message);
      }
      useChatStore.getState().addChatMessage({
        id: `chain_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role: 'assistant',
        content: message,
        createdAt: Date.now(),
      });
      return;
    }

    // Each source gets its own request so a returned image or text result can
    // never be attached to the wrong output node.
    void (async () => {
      await yieldToCanvasPaint();
      for (const run of runs) {
        const runNodeIds = [run.source.id, ...run.targetIds];
        for (const nodeId of runNodeIds) {
          get().setNodeStatus(nodeId, 'generating', actionId);
        }
        let accumulatedContent = '';
        let terminalReceived = false;
        let failureMessage = '';
        try {
          const syncGeneratedImageToSourceShot = (targetId: string, imageUrl: string) => {
            if (!imageUrl) return;
            const edge = get().canvasEdges.find((candidate) =>
              candidate.target === targetId
                && ((candidate.data as any)?.relation?.type
                  ?? (candidate.type === 'relation' ? 'related' : undefined)) === 'generated_image',
            );
            const sourceNode = edge
              ? get().canvasNodes.find((node) => node.id === edge.source)
              : undefined;
            if (sourceNode?.data?.type === 'shotContainer') {
              get().updateCanvasNodeData(sourceNode.id, {
                imageUrl,
                status: 'completed',
              });
            }
          };

          const requestNodes = [
            run.source,
            ...run.targetIds
              .map((targetId) => get().canvasNodes.find((node) => node.id === targetId))
              .filter((node): node is CanvasNode => Boolean(node)),
          ];
          if (isLovioaCanvasRoute()) {
            const lovioaResult = await runLovioaCanvasNodeAction({
              actionId,
              actionLabel: actionId,
              prompt: [
                `请执行画布链式动作：${actionId}。`,
                '保持源节点和目标节点的关系，只把结果绑定到这次链式操作涉及的节点。',
                `源节点：${run.source.id}`,
                `目标节点：${run.targetIds.join('、') || '由 Agent 根据当前分镜决定'}`,
              ].join('\n'),
              targetNodes: requestNodes.length > 0 ? requestNodes : [run.source],
              store: get(),
            });
            if (lovioaResult.jobs.length === 0 && lovioaResult.updates.length === 0) {
              throw new Error('Lovioa Agent 没有返回可写入画布的结果。');
            }
            for (const nodeId of runNodeIds) {
              get().setNodeStatus(
                nodeId,
                lovioaResult.jobs.length > 0 ? 'generating' : 'completed',
                lovioaResult.jobs.length > 0 ? '已提交 Lovioa Agent' : '画布更新完成',
              );
            }
            continue;
          }
          await api.sse<any>(
            `${COMIC_V2}/actions/generate`,
            {
              actionId,
              nodeIds: [run.source.id],
              targetNodeIds: run.targetIds,
              nodeData: requestNodes.map((node) => ({
                id: node.id,
                ...((node.data ?? {}) as Record<string, unknown>),
              })),
              projectId,
            },
            (chunk) => {
              const chunkData = chunk?.data && typeof chunk.data === 'object'
                ? chunk.data as Record<string, unknown>
                : {};
              if (chunk?.type === 'chunk' || chunk?.type === 'token') {
                accumulatedContent += typeof chunk.content === 'string'
                  ? chunk.content
                  : typeof chunk.data === 'string' ? chunk.data : '';
                return;
              }
              if (chunk?.type === 'node_update') {
                const nestedData = chunkData.data && typeof chunkData.data === 'object'
                  ? chunkData.data as Record<string, unknown>
                  : chunkData;
                const targetId = String(
                  chunkData.node_id
                    ?? chunkData.nodeId
                    ?? nestedData.node_id
                    ?? nestedData.nodeId
                    ?? run.targetIds[0]
                    ?? '',
                );
                const updates = {
                  ...nestedData,
                };
                delete updates.node_id;
                delete updates.nodeId;
                if (targetId && Object.keys(updates).length > 0 && typeof updates.imageUrl === 'string') {
                  syncGeneratedImageToSourceShot(targetId, updates.imageUrl);
                }
                if (targetId && Object.keys(updates).length > 0) {
                  get().updateCanvasNodeData(targetId, {
                    ...updates,
                    ...(updates.imageUrl ? { src: updates.imageUrl, status: 'completed' } : {}),
                  });
                }
              } else if (chunk?.type === 'business_action' && chunk.action === 'update_canvas_nodes') {
                const payload = chunk.payload && typeof chunk.payload === 'object'
                  ? chunk.payload as Record<string, unknown>
                  : {};
                const updates = Array.isArray(payload.updates) ? payload.updates : [];
                const deleteNodeIds = new Set(
                  (Array.isArray(payload.delete_node_ids)
                    ? payload.delete_node_ids
                    : Array.isArray(payload.deleteNodeIds)
                      ? payload.deleteNodeIds
                      : []
                  ).map((value) => String(value ?? '').trim()).filter(Boolean),
                );
                const createNodes = Array.isArray(payload.create_nodes)
                  ? payload.create_nodes
                  : Array.isArray(payload.createNodes)
                    ? payload.createNodes
                    : [];
                const updateById = new Map<string, Record<string, unknown>>();
                for (const item of updates) {
                  if (!item || typeof item !== 'object') continue;
                  const update = item as Record<string, unknown>;
                  const targetId = String(update.node_id ?? update.nodeId ?? '').trim();
                  const data = update.data && typeof update.data === 'object'
                    ? update.data as Record<string, unknown>
                    : {};
                  if (targetId && Object.keys(data).length > 0) {
                    updateById.set(targetId, data);
                  }
                }
                const currentNodes = get().canvasNodes;
                const normalizedCreated = createNodes
                  .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
                  .map((item) => {
                    const rawData = item.data && typeof item.data === 'object'
                      ? item.data as Record<string, unknown>
                      : {};
                    const id = String(item.id ?? item.node_id ?? '').trim() || genId();
                    const position = item.position && typeof item.position === 'object'
                      ? item.position as { x?: unknown; y?: unknown }
                      : {};
                    return {
                      ...item,
                      id,
                      type: String(item.type ?? rawData.type ?? 'shotContainer'),
                      position: {
                        x: Number(position.x ?? 0),
                        y: Number(position.y ?? 0),
                      },
                      data: rawData,
                    } as CanvasNode;
                  });
                const createdIds = new Set(normalizedCreated.map((node) => node.id));
                const nextNodes = currentNodes
                  .filter((node) => !deleteNodeIds.has(node.id))
                  .map((node) => {
                    const data = updateById.get(node.id);
                    return data
                      ? { ...node, data: { ...node.data, ...data } }
                      : node;
                  })
                  .filter((node) => !createdIds.has(node.id))
                  .concat(normalizedCreated);
                const nextEdges = get().canvasEdges.filter(
                  (edge) => !deleteNodeIds.has(edge.source) && !deleteNodeIds.has(edge.target),
                );
                if (updateById.size > 0 || deleteNodeIds.size > 0 || normalizedCreated.length > 0) {
                  const laidOutNodes = placeNewCanvasNodes(
                    nextNodes,
                    normalizedCreated.map((node) => node.id),
                    nextEdges,
                  );
                  get().setCanvasState(
                    laidOutNodes,
                    nextEdges,
                    get().canvasViewport,
                    get().canvasProjectId,
                  );
                  for (const node of normalizedCreated) {
                    get().setNodeStatus(node.id, 'completed', '生成完成');
                  }
                  void get().persistCanvasState();
                }
              } else if (chunk?.type === 'done') {
                const doneStatus = String(
                  chunk.status ?? chunkData.status ?? '',
                ).toLowerCase();
                if (doneStatus === 'failed' || doneStatus === 'error') {
                  failureMessage = String(
                    chunk.message
                      ?? chunk.error
                      ?? chunkData.message
                      ?? chunkData.error
                      ?? chunk.content
                      ?? chunkData.content
                      ?? '链式生成失败',
                  ).trim();
                  throw new Error(failureMessage || '链式生成失败');
                }
                terminalReceived = true;
                const imageUrl = typeof chunk.imageUrl === 'string'
                  ? chunk.imageUrl
                  : typeof chunkData.imageUrl === 'string' ? chunkData.imageUrl : '';
                if (imageUrl && run.targetIds[0]) {
                  syncGeneratedImageToSourceShot(run.targetIds[0], imageUrl);
                  get().updateCanvasNodeData(run.targetIds[0], {
                    imageUrl,
                    src: imageUrl,
                    status: 'completed',
                  });
                }
              } else if (chunk?.type === 'error') {
                failureMessage = String(
                  chunk.message
                    ?? chunk.error
                    ?? chunkData.message
                    ?? chunkData.error
                    ?? chunk.content
                    ?? chunkData.content
                    ?? '链式生成失败',
                ).trim();
                throw new Error(failureMessage || '链式生成失败');
              }
            },
          );
          if (!terminalReceived) {
            throw new Error(failureMessage || '服务未返回完成状态，请重新生成。');
          }
          for (const nodeId of run.targetIds) {
            get().setNodeStatus(nodeId, 'completed', '生成完成');
          }
          get().setNodeStatus(run.source.id, 'completed', '生成完成');
          if (accumulatedContent) {
            useChatStore.getState().addChatMessage({
              id: `chain_${actionId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              role: 'assistant',
              content: accumulatedContent,
              createdAt: Date.now(),
            });
          }
        } catch (error) {
          const message = error instanceof Error
            ? error.message
            : failureMessage || '链式生成失败';
          for (const nodeId of runNodeIds) {
            get().setNodeStatus(nodeId, 'failed', message);
          }
          useChatStore.getState().addChatMessage({
            id: `chain_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            role: 'assistant',
            content: message,
            createdAt: Date.now(),
          });
        }
      }

      // New shot nodes are local until the chapter reconciliation runs. This
      // keeps the left shot list and the canvas backed by the same records.
      const current = get();
      if (current.chapters.length > 0) {
        current.syncCanvasContainersToChapters();
        await current.syncChaptersToBackend(projectId);
      }
    })();
  },

  // ── Generate image nodes from storyboard table rows ──
  generateFromTableRows: (tableNodeId: string, selectedRowIds?: string[]) => {
    const current = get();
    const permission = requestCanvasImageGeneration({
      projectId: current.project?.id ?? current.canvasProjectId,
      requirementData: current.project?.requirementData,
    });
    if (permission !== true) {
      void permission.then((allowed) => {
        if (allowed) get().generateFromTableRows(tableNodeId, selectedRowIds);
      });
      return;
    }
    const state = get();
    const tableNode = state.canvasNodes.find(
      (n) => n.id === tableNodeId && (n.data as any)?.type === 'storyboardTableNode',
    );
    if (!tableNode) return;

    const tableData = tableNode.data as any;
    const rows: any[] = tableData.rows ?? [];
    const tableInputClips = Array.isArray(tableData.inputClips)
      ? tableData.inputClips.filter((clip: unknown) => Boolean(clip && typeof clip === 'object'))
      : [];
    const getTableRowKey = (row: any, index: number) => String(
      row?.id ?? row?.shotNo ?? row?.prompt ?? row?.description ?? `row_${index}`,
    );
    const indexedRows = rows.map((row, index) => ({
      row,
      rowKey: getTableRowKey(row, index),
    }));
    const selectedKeys = selectedRowIds?.length
      ? new Set(selectedRowIds.map(String))
      : null;
    const targetRows = selectedKeys
      ? indexedRows.filter((item) => selectedKeys.has(item.rowKey))
      : indexedRows;

    if (targetRows.length === 0) return;

    const tablePos = tableNode.position;
    const tableWidth = tableNode.width ?? 640;
    const baseX = tablePos.x + tableWidth + 60;
    const baseY = tablePos.y;

    // Rows are generated one action at a time. Stamp the project's locked
    // style onto every derived node so the generation request carries it even
    // when the backend cannot resolve the project lock itself.
    const activeStyle = getActiveStyleContext(state.project?.requirementData);
    const styleBinding = activeStyle
      ? {
          styleScope: 'project' as const,
          styleId: activeStyle.id || '',
          styleName: activeStyle.name,
          stylePrompt: activeStyle.prompt,
          style: activeStyle.prompt,
          styleReferenceImageUrl: activeStyle.previewImageUrl || '',
        }
      : {};

    const newNodes: any[] = [];
    const newEdges: any[] = [];
    const generatedRows: Array<{ nodeId: string; rowId: string }> = [];
    const updatedNodes = new Map<string, CanvasNode>();

    const existingNodesByRowId = new Map(
      state.canvasEdges
        .filter((edge) =>
          edge.source === tableNodeId &&
          ((edge.data as any)?.relation?.type ?? (edge.type === 'relation' ? 'related' : undefined)) === 'derived_from',
        )
        .map((edge) => state.canvasNodes.find((node) => node.id === edge.target))
        .filter((node): node is any => Boolean(node))
        .map((node) => [String((node.data as any)?.rowId ?? ''), node] as const)
        .filter(([rowId]) => Boolean(rowId)),
    );

    const currentNodeById = new Map(state.canvasNodes.map((node) => [node.id, node] as const));
    const existingFrame = getCanvasFrameAncestor(tableNode, currentNodeById);
    const existingFrameDescendantIds = existingFrame
      ? collectCanvasFrameDescendants(existingFrame.id, state.canvasNodes).map((node) => node.id)
      : [];

    for (const { row, rowKey } of targetRows) {
      const rowId = rowKey;
      const referenceBinding = resolveStoryboardReferenceBinding(
        row as Record<string, unknown>,
        state.assets,
        state.characterLibrary,
        state.sceneLibrary,
      );
      const inputClips = [
        ...tableInputClips,
        ...referenceBinding.inputClips,
      ].filter((clip, index, list) => (
        list.findIndex((candidate) => candidate.id === clip.id) === index
      ));
      const existingNode = rowId ? existingNodesByRowId.get(rowId) : undefined;
      if (existingNode) {
        const existingData = (existingNode.data ?? {}) as Record<string, unknown>;
        const existingStatus = String(
          state.nodeStatusMap[existingNode.id] ?? existingData.status ?? '',
        ).toLowerCase();
        const existingImage = String(
          existingData.imageUrl ?? existingData.src ?? '',
        ).trim();
        // Reuse a failed or incomplete output node. In-flight/completed rows
        // stay idempotent and must not start a second provider job.
        if (existingStatus.includes('generating') || existingImage) continue;
        updatedNodes.set(existingNode.id, {
          ...existingNode,
          data: {
            ...existingData,
            characterIds: referenceBinding.characterIds,
            characterStageIds: referenceBinding.characterStageIds,
            sceneId: referenceBinding.sceneId,
            referenceImageIds: referenceBinding.referenceImageIds,
            referenceImages: referenceBinding.referenceImages,
            referenceSources: referenceBinding.referenceSources,
            inputClips,
          },
        });
        generatedRows.push({ nodeId: existingNode.id, rowId });
        continue;
      }

      const nodeId = genId().replace(/^id_/, 'table_img_');
      const yOffset = newNodes.length * 220;

      newNodes.push({
        id: nodeId,
        type: 'imageNode',
        position: { x: baseX, y: baseY + yOffset },
        ...(CANVAS_FRAMES_ENABLED && existingFrame ? { parentId: existingFrame.id } : {}),
        data: {
          type: 'imageNode',
          src: '',
          alt: row.description || row.prompt || `镜头 ${row.shotNo}`,
          width: 280,
          height: 200,
          prompt: row.prompt || '',
          storyboardPrompt: row.storyboardPrompt || '',
          description: row.description || '',
          shotNo: row.shotNo,
          rowId,
          shotId: row.shotId || row.shot_id || '',
          chapterIndex: row.chapterIndex ?? row.chapter_index ?? 0,
          chapterId: row.chapterId || row.chapter_id || tableData.chapterId || '',
          sceneId: row.sceneId || row.scene_id || '',
          characterIds: Array.isArray(row.characterIds)
            ? row.characterIds.map(String)
            : Array.isArray(row.character_ids) ? row.character_ids.map(String) : [],
          characterStageIds: Array.isArray(row.characterStageIds)
            ? row.characterStageIds.map(String)
            : Array.isArray(row.character_stage_ids) ? row.character_stage_ids.map(String) : [],
          referenceImageIds: Array.isArray(row.referenceImageIds)
            ? row.referenceImageIds.map(String)
            : Array.isArray(row.reference_image_ids) ? row.reference_image_ids.map(String) : [],
          referenceImages: Array.isArray(row.referenceImages)
            ? row.referenceImages.map(String)
            : Array.isArray(row.reference_images) ? row.reference_images.map(String) : [],
          referenceSources: Array.isArray(row.storyboardReferenceImages)
            ? row.storyboardReferenceImages
            : Array.isArray(row.referenceSources) ? row.referenceSources : [],
          inputClips,
          source: 'storyboard_table',
          lastActionId: 'gen_shot_image',
          ...styleBinding,
        },
        selected: false,
      });
      generatedRows.push({ nodeId, rowId });

      newEdges.push({
        id: genId().replace(/^id_/, 'edge_table_img_'),
        source: tableNodeId,
        target: nodeId,
        type: 'relation',
        data: {
          relation: {
            type: 'derived_from',
            label: '派生',
            strength: 1,
            metadata: { generatedBy: 'generateFromTableRows', tableNodeId, rowId },
          },
        },
      });

    }

    if (newNodes.length === 0 && generatedRows.length === 0) return;

    let frameUpdate: CanvasNode | null = null;
    const frameChildIds = [
      ...(existingFrame ? existingFrameDescendantIds : []),
      tableNode.id,
      ...generatedRows.map(({ nodeId }) => nodeId),
      ...newNodes.map((node) => node.id),
    ].filter((nodeId, index, list) => list.indexOf(nodeId) === index);
    const wrapped = wrapCanvasNodesInFrame(
      [...state.canvasNodes, ...newNodes],
      frameChildIds,
      {
        id: existingFrame?.id ?? genId().replace(/^id_/, 'frame_table_'),
        title: String((existingFrame?.data as Record<string, unknown>)?.title ?? `${String(tableData.title ?? '分镜表')} · 转换批次`),
        frameKey: String((existingFrame?.data as Record<string, unknown>)?.frameKey ?? `table:${tableNodeId}`),
        chapterId: String((existingFrame?.data as Record<string, unknown>)?.chapterId ?? tableData.chapterId ?? ''),
        source: String((existingFrame?.data as Record<string, unknown>)?.source ?? 'generateFromTableRows'),
        enabled: CANVAS_FRAMES_ENABLED,
        ...(existingFrame ? { existingFrame } : {}),
      },
    );
    if (wrapped) {
      frameUpdate = wrapped.frame;
      for (const child of wrapped.children) {
        updatedNodes.set(child.id, child);
      }
    }

    const runNodeIds = new Set(generatedRows.map(({ nodeId }) => nodeId));
    const graphNodes = [
      ...state.canvasNodes,
      ...(frameUpdate && !existingFrame ? [frameUpdate] : []),
      ...newNodes,
    ].map((node) => {
      const updatedNode = updatedNodes.get(node.id) ?? node;
      return runNodeIds.has(updatedNode.id)
        ? { ...updatedNode, data: { ...updatedNode.data, lastActionId: 'gen_shot_image' } }
        : updatedNode;
    });
    const graphChanged = newNodes.length > 0
      || newEdges.length > 0
      || Boolean(frameUpdate)
      || updatedNodes.size > 0
      || graphNodes.some((node, index) => node !== state.canvasNodes[index]);

    if (graphChanged) {
      // Push undo state only when the graph itself changes. Retrying a failed
      // node should preserve the existing node and relation.
      if (newNodes.length > 0 || newEdges.length > 0 || updatedNodes.size > 0) state.pushState();

      state.setCanvasState(
        graphNodes,
        [...state.canvasEdges, ...newEdges],
        null,
        state.canvasProjectId,
      );
      void state.persistCanvasState();
    }
    for (const { nodeId } of generatedRows) {
      get().setNodeStatus(nodeId, 'generating', '准备生成');
    }

    // Generate each row through the node action endpoint so every result has
    // an explicit target node instead of being emitted into an unbound chat.
    const projectId = state.project?.id ?? state.canvasProjectId;
    if (!projectId || generatedRows.length === 0) return;

    void (async () => {
      await yieldToCanvasPaint();
      for (const generatedRow of generatedRows) {
        const node = get().canvasNodes.find((candidate) => candidate.id === generatedRow.nodeId);
        if (!node) continue;

        get().setNodeStatus(node.id, 'generating', '逐行生图');
        let appliedImageUrl = '';
        let terminalReceived = false;
        let terminalFailed = false;
        let failureMessage = '';

        const applyRowImage = (
          imageUrl: string,
          imageUrls?: string[],
          binding?: Record<string, unknown>,
        ) => {
          if (!imageUrl || imageUrl === appliedImageUrl) return;
          appliedImageUrl = imageUrl;
          const current = get();
          const nextNodes = current.canvasNodes.map((candidate) => {
            if (candidate.id === generatedRow.nodeId) {
              return {
                ...candidate,
                data: {
                  ...candidate.data,
                  src: imageUrl,
                  imageUrl,
                  ...(binding ?? {}),
                  ...(imageUrls?.length ? { imageUrls } : {}),
                  status: 'completed',
                },
              };
            }
            if (candidate.id === tableNodeId) {
              const tableData = candidate.data as any;
              const nextTableNode = {
                ...candidate,
                data: {
                    ...tableData,
                    rows: Array.isArray(tableData.rows)
                      ? tableData.rows.map((tableRow: any, rowIndex: number) =>
                        getTableRowKey(tableRow, rowIndex) === generatedRow.rowId
                          ? { ...tableRow, imageUrl, ...(binding ?? {}) }
                          : tableRow,
                      )
                    : tableData.rows,
                },
              };
              return nextTableNode;
            }
            return candidate;
          });
          const updatedTableNode = nextNodes.find((candidate) => candidate.id === tableNodeId);
          const updatedTableData = updatedTableNode?.data as any;
          const updatedRows = Array.isArray(updatedTableData?.rows)
            ? updatedTableData.rows
            : [];
          current.setCanvasState(
            nextNodes,
            current.canvasEdges,
            current.canvasViewport,
            current.canvasProjectId,
          );
          if (updatedRows.length > 0) {
            current.syncStoryboardTableToChapters(tableNodeId, updatedRows);
          }
          void current.persistCanvasState();
        };

        try {
          if (isLovioaCanvasRoute()) {
            const lovioaResult = await runLovioaCanvasNodeAction({
              actionId: 'gen_shot_image',
              actionLabel: '生成分镜表图片',
              prompt: [
                `请根据分镜表第 ${generatedRow.rowId} 行生成图片。`,
                `提示词：${String(node.data?.prompt || node.data?.description || '').trim()}`,
                '生成结果必须绑定到当前行对应的图片节点。',
              ].join('\n'),
              targetNodes: [node],
              generationOptions: {
                ratio: String(node.data?.aspectRatio || '16:9'),
                count: '1',
              },
              store: get(),
            });
            if (lovioaResult.jobs.length === 0) {
              throw new Error('Lovioa Agent 没有返回图片生成任务。');
            }
            continue;
          }
          await api.sse<any>(
            `${COMIC_V2}/actions/generate`,
            {
              actionId: 'gen_shot_image',
              nodeIds: [node.id],
              targetNodeIds: [node.id],
              nodeData: [{
                id: node.id,
                ...((node.data ?? {}) as Record<string, unknown>),
              }],
              projectId,
            },
            (chunk) => {
              const jobId = typeof chunk?.jobId === 'string' ? chunk.jobId : '';
              if (jobId) {
                const current = get();
                const currentNode = current.canvasNodes.find(
                  (candidate) => candidate.id === generatedRow.nodeId,
                );
                if (currentNode?.data?.lastJobId !== jobId) {
                  current.updateCanvasNodeData(
                    generatedRow.nodeId,
                    { lastJobId: jobId },
                    { persist: false },
                  );
                  // Persist the durable job handle immediately so a page
                  // refresh can resume through NodeComposer's job polling.
                  void current.persistCanvasState();
                }
              }
              const rawData = chunk?.data && typeof chunk.data === 'object'
                ? chunk.data as Record<string, unknown>
                : {};
              const imageUrl = typeof chunk?.imageUrl === 'string'
                ? chunk.imageUrl
                : typeof rawData.imageUrl === 'string'
                  ? rawData.imageUrl
                  : '';
              const imageUrls = Array.isArray(chunk?.imageUrls)
                ? chunk.imageUrls.filter((value: unknown): value is string => typeof value === 'string')
                : Array.isArray(rawData.imageUrls)
                  ? rawData.imageUrls.filter((value: unknown): value is string => typeof value === 'string')
                  : undefined;
              const binding: Record<string, unknown> = {};
              for (const key of [
                'shotId',
                'sceneId',
                'characterIds',
                'characterStageIds',
                'referenceImageIds',
                'referenceImages',
                'referenceSources',
                'referenceContext',
                'referenceResolutionWarning',
              ]) {
                const value = chunk?.[key] ?? rawData[key];
                if (value !== undefined) binding[key] = value;
              }

              if (chunk?.type === 'node_update' || chunk?.type === 'done') {
                if (chunk?.type === 'done') {
                  const doneStatus = String(
                    chunk.status ?? rawData.status ?? '',
                  ).toLowerCase();
                  if (doneStatus === 'failed' || doneStatus === 'error') {
                    terminalFailed = true;
                    failureMessage = String(
                      chunk.message
                        ?? chunk.error
                        ?? rawData.message
                        ?? rawData.error
                        ?? chunk.content
                        ?? rawData.content
                        ?? '图片生成失败',
                    ).trim();
                    return;
                  }
                  terminalReceived = true;
                }
                applyRowImage(imageUrl, imageUrls, binding);
              } else if (chunk?.type === 'error') {
                terminalFailed = true;
                failureMessage = String(
                  chunk.message
                    ?? chunk.error
                    ?? rawData.message
                    ?? rawData.error
                    ?? chunk.content
                    ?? rawData.content
                    ?? '图片生成失败',
                ).trim();
              }
            },
          );

          if (terminalFailed) {
            throw new Error(failureMessage || '图片生成失败');
          }
          if (!terminalReceived) {
            throw new Error('服务未返回完成状态，请重新生成。');
          }
          if (appliedImageUrl) {
            get().setNodeStatus(node.id, 'completed', '生成完成');
            await get().syncChaptersToBackend(projectId);
          } else {
            throw new Error('图片服务未返回图片');
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : '逐行生图失败';
          get().setNodeStatus(node.id, 'failed', message);
        }
      }
    })();
  },

  // ── Undo / Redo ──
  undoStack: INITIAL.undoStack,
  redoStack: INITIAL.redoStack,
  pushState: () => {
    const { canvasNodes, canvasEdges, canvasViewport, undoStack, chapters, selectedShotId, selectedScriptNodeId } = get();
    const snapshot: UndoSnapshot = {
      nodes: cloneGraph(canvasNodes),
      edges: cloneGraph(canvasEdges),
      viewport: canvasViewport ? { ...canvasViewport } : null,
    };
    // 将 chapters、选中状态等附加到 snapshot 上（扩展撤销范围）
    (snapshot as any)._chapters = cloneGraph(chapters);
    (snapshot as any)._selectedShotId = selectedShotId;
    (snapshot as any)._selectedScriptNodeId = selectedScriptNodeId;
    set({ undoStack: [...undoStack.slice(-49), snapshot], redoStack: [] });
  },
  undo: () => {
    const { undoStack, canvasNodes, canvasEdges, canvasViewport, chapters } = get();
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const current: UndoSnapshot = {
      nodes: cloneGraph(canvasNodes),
      edges: cloneGraph(canvasEdges),
      viewport: canvasViewport ? { ...canvasViewport } : null,
    };
    (current as any)._chapters = cloneGraph(chapters);
    (current as any)._selectedShotId = get().selectedShotId;
    (current as any)._selectedScriptNodeId = get().selectedScriptNodeId;
    set({
      undoStack: undoStack.slice(0, -1),
      redoStack: [...get().redoStack, current],
      canvasNodes: prev.nodes as CanvasNode[],
      canvasEdges: prev.edges,
      canvasViewport: prev.viewport,
      canvasSource: 'none',
      chapters: (prev as any)._chapters ?? get().chapters,
      selectedShotId: (prev as any)._selectedShotId ?? '',
      selectedScriptNodeId: (prev as any)._selectedScriptNodeId ?? '',
    });
    // 撤销后持久化
    get().persistCanvasState();
  },
  redo: () => {
    const { redoStack, canvasNodes, canvasEdges, canvasViewport, chapters } = get();
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const current: UndoSnapshot = {
      nodes: cloneGraph(canvasNodes),
      edges: cloneGraph(canvasEdges),
      viewport: canvasViewport ? { ...canvasViewport } : null,
    };
    (current as any)._chapters = cloneGraph(chapters);
    (current as any)._selectedShotId = get().selectedShotId;
    (current as any)._selectedScriptNodeId = get().selectedScriptNodeId;
    set({
      redoStack: redoStack.slice(0, -1),
      undoStack: [...get().undoStack, current],
      canvasNodes: next.nodes as CanvasNode[],
      canvasEdges: next.edges,
      canvasViewport: next.viewport,
      chapters: (next as any)._chapters ?? get().chapters,
      selectedShotId: (next as any)._selectedShotId ?? '',
      selectedScriptNodeId: (next as any)._selectedScriptNodeId ?? '',
    });
    // 重做后持久化
    get().persistCanvasState();
  },

  loadCanvasStateFromApi: async (projectId, options) => {
    const requestId = ++canvasLoadRequestId;
    const mutationGenerationAtStart = canvasMutationGeneration;
    const hasLocalMutation = () => canvasMutationGeneration !== mutationGenerationAtStart;
    const isCurrentRequest = () => {
      const current = get();
      return requestId === canvasLoadRequestId &&
        (!current.project?.id || current.project.id === projectId) &&
        (!current.canvasProjectId || current.canvasProjectId === projectId);
    };

    try {
      const store = get();
      if (!options?.skipLoadChapters) {
        // Canvas restore owns the final graph reconciliation. Loading
        // chapters here must not persist an intermediate derived graph that
        // can race with a user-created node or node-data edit.
        await store.loadChapters({ syncCanvas: false });
      }
      if (!isCurrentRequest()) return;

      const currentProject = get().project;
      // The project detail response can contain a stale canvasLayout cache.
      // The dedicated canvas endpoint is the source of truth after edits.
      const res = typeof api.getProjectCanvas === 'function'
        ? await api.getProjectCanvas(projectId)
        : currentProject?.id === projectId
          && currentProject.canvasLayout != null
          && typeof currentProject.canvasLayout === 'object'
          ? {
              code: 0,
              message: 'ok',
              data: {
                canvasLayout: currentProject.canvasLayout,
                canvasMedia: currentProject.canvasMedia ?? [],
              },
            }
          : await api.getProject(projectId, 'full');
      if (!isCurrentRequest()) return;
      if (hasLocalMutation()) return;

      if (res.code === 0 && res.data?.canvasLayout) {
        const layout = res.data.canvasLayout as {
          nodes?: unknown;
          edges?: unknown;
          viewport?: Viewport | null;
        };
        const rawPersistedGraph = sanitizeCanvasGraph(
          layout.nodes,
          layout.edges,
          layout.viewport,
        );
        const persistedGraphWithMedia = hydrateCanvasState(
          rawPersistedGraph,
          Array.isArray(res.data.canvasMedia)
            ? res.data.canvasMedia as CanvasMediaEntry[]
            : [],
        );
        canvasMediaSignatures.set(
          projectId,
          canvasMediaSignature(
            Array.isArray(res.data.canvasMedia)
              ? res.data.canvasMedia as CanvasMediaEntry[]
              : [],
          ),
        );
        const latest = get();
        const persistedGraph = mergeCurrentCustomNodes(
          persistedGraphWithMedia,
          latest.canvasProjectId === projectId ? latest.canvasNodes : [],
          latest.canvasProjectId === projectId ? latest.canvasEdges : [],
        );
        if (canvasLayoutMatchesChapters(persistedGraph.nodes, latest.chapters)) {
          const reconciled = latest.chapters.length > 0
            ? buildChapterCanvasLayout(
                latest.chapters,
                persistedGraph.nodes,
                persistedGraph.edges,
                { enableFrames: CANVAS_FRAMES_ENABLED },
              )
            : persistedGraph;
          const repaired = repairCollapsedCanvasGraph(reconciled.nodes);
          set({
            canvasNodes: repaired.nodes,
            canvasEdges: reconciled.edges,
            canvasViewport: repaired.movedCount > 0 ? null : persistedGraph.viewport,
            canvasProjectId: projectId,
            canvasSource: 'api',
          });
          if (repaired.movedCount > 0) {
            void get().persistCanvasState();
          }
          return;
        }

        // The persisted graph belongs to an older chapter/shot snapshot.
        // Rebuild structural nodes from the freshly loaded business data while
        // retaining only non-structural custom nodes from the old graph.
        const derived = buildChapterCanvasLayout(
          latest.chapters,
          persistedGraph.nodes,
          persistedGraph.edges,
          { enableFrames: CANVAS_FRAMES_ENABLED },
        );
        const repaired = repairCollapsedCanvasGraph(derived.nodes);
        set({
          canvasNodes: repaired.nodes,
          canvasEdges: repaired.edges,
          canvasViewport: repaired.movedCount > 0 ? null : persistedGraph.viewport,
          canvasProjectId: projectId,
          canvasSource: 'derived',
        });
        void get().persistCanvasState();
        return;
      }
      const latest = get();
      if (hasLocalMutation()) return;
      if (latest.chapters.length > 0) {
        latest.syncCanvasFromChapters({ persist: true, chapters: latest.chapters });
      } else {
        set({
          canvasNodes: [],
          canvasEdges: [],
          canvasViewport: null,
          canvasProjectId: projectId,
          canvasSource: 'api',
        });
      }
    } catch (e) {
      console.error('[loadCanvasStateFromApi] failed:', e);
      // 降级：从章节数据生成画布
      if (!isCurrentRequest()) return;
      const latest = get();
      if (latest.chapters.length > 0) {
        latest.syncCanvasFromChapters({ persist: true, chapters: latest.chapters });
      }
    }
  },

  loadProjectContext: async (projectId, options) => {
    const requestId = ++projectContextRequestId;
    try {
      const store = get();
      const currentProjectId = store.project?.id;
      if (currentProjectId !== projectId) {
        await store.fetchProject(projectId, {
          loadChapters: options?.loadChapters !== false,
        });
      } else {
        // Persisted Zustand state can be older than the server after a
        // restart or an external import. Refresh business data before
        // restoring the derived canvas graph.
        if (options?.loadChapters !== false) {
          await store.loadChapters({ syncCanvas: false });
        }
      }
      if (requestId !== projectContextRequestId || get().project?.id !== projectId) return;
      if (
        options?.loadDocuments !== false
        && typeof api.getProjectDocuments === 'function'
      ) {
        const documentsRes = await api.getProjectDocuments(
          projectId,
          options?.loadDocumentContent === true,
          { includeNovelFiles: options?.includeNovelFiles === true },
        );
        if (
          requestId !== projectContextRequestId
          || get().project?.id !== projectId
        ) return;
        if (documentsRes.code === 0 && documentsRes.data) {
          set((state) => ({
            project: state.project?.id === projectId
              ? mergeProjectDocuments(state.project, documentsRes.data)
              : state.project,
          }));
        }
      }
      if (options?.loadCanvas !== false) {
        await store.loadCanvasStateFromApi(projectId, {
          skipLoadChapters: options?.loadChapters === false,
        });
      }
      if (requestId !== projectContextRequestId || get().project?.id !== projectId) return;
      // Chat context 由 ChatPanel 的 send/loadChatHistory 路径管理，
      // 避免页面初始化时把旧 session 自动恢复成 running。
    } catch (e) {
      console.error('[loadProjectContext] failed:', e);
      if (requestId === projectContextRequestId && get().project?.id === projectId) {
        set({ error: e instanceof Error ? e.message : '加载项目上下文失败' });
      }
    }
  },

  loadProjectDocumentsContent: async (projectId) => {
    const response = await api.getProjectDocuments(projectId, true, {
      includeNovelFiles: true,
    });
    if (response.code !== 0 || !response.data) {
      throw new Error(response.message || '加载项目文档失败');
    }
    if (get().project?.id !== projectId) return;
    set((state) => ({
      project: state.project?.id === projectId
        ? mergeProjectDocuments(state.project, response.data)
        : state.project,
    }));
  },

  loadProjectDocumentContent: async (projectId, selector) => {
    const response = selector.kind
      ? await api.getProjectDocument(projectId, selector.kind)
      : selector.filePath
        ? await api.getProjectMarkdownFile(projectId, selector.filePath)
        : null;
    if (!response) return;
    if (response.code !== 0 || !response.data || get().project?.id !== projectId) {
      throw new Error(response.message || '加载项目文档失败');
    }
    const document = response.data;
    set((state) => {
      if (state.project?.id !== projectId) return state;
      const nextProject = { ...state.project };
      if (selector.kind === 'novel' || selector.kind === 'script') {
        const key = selector.kind === 'novel' ? 'markdownDocuments' : 'scriptDocument';
        if (key === 'scriptDocument') {
          nextProject.scriptDocument = document;
          const scriptContent = typeof document.contentMarkdown === 'string'
            ? document.contentMarkdown
            : typeof document.content_markdown === 'string'
              ? document.content_markdown
              : typeof document.rawText === 'string'
                ? document.rawText
                : typeof document.raw_text === 'string'
                  ? document.raw_text
                  : document.contentJson !== undefined
                    ? JSON.stringify(document.contentJson)
                    : document.content_json !== undefined
                      ? JSON.stringify(document.content_json)
                      : '';
          if (scriptContent) nextProject.script = scriptContent;
        } else {
          nextProject.markdownDocuments = [
            ...(nextProject.markdownDocuments || []).filter(
              (item) => item.kind !== selector.kind,
            ),
            document,
          ];
          const novelContent = typeof document.contentMarkdown === 'string'
            ? document.contentMarkdown
            : typeof document.content_markdown === 'string'
              ? document.content_markdown
              : '';
          if (novelContent) nextProject.novel = novelContent;
        }
      } else if (selector.filePath) {
        const path = selector.filePath;
        nextProject.markdownFiles = [
          ...(nextProject.markdownFiles || []).filter(
            (item) => (item.filePath || item.file_path) !== path,
          ),
          document,
        ];
      }
      return { project: nextProject };
    });
  },

  // ── Alignment ──
  alignmentGuides: INITIAL.alignmentGuides,
  setAlignmentGuides: (guides) => set({ alignmentGuides: guides }),
  clearAlignmentGuides: () => set({ alignmentGuides: [] }),

  // ── Canvas Layout Templates ──
  templates: INITIAL.templates,
  saveTemplate: async (name) => {
    const { project, canvasNodes, canvasEdges } = get();
    if (!project) return;
    const payload = {
      projectId: project.id,
      name,
      nodes: JSON.stringify(canvasNodes),
      edges: JSON.stringify(canvasEdges),
      edgeCount: canvasEdges.length,
    };
    const res = await api.post('/comic/v2/prompt-templates', payload);
    if (res.ok && res.data) {
      const data = res.data as any;
      set(s => ({ templates: [...s.templates, { id: String(data.id), name, nodeCount: canvasNodes.length, createdAt: Date.now() }] }));
    }
  },
  loadTemplate: async (templateId) => {
    const { project } = get();
    if (!project) return;
    const res = await api.get('/comic/v2/prompt-templates/' + templateId);
    if (res.ok && res.data) {
      try {
        const data = res.data as any;
        const nodes = JSON.parse(String(data.nodes || '[]')) || [];
        // Restore edges if available in template
        const edges = data.edges ? JSON.parse(String(data.edges || '[]')) : [];
        const safeGraph = sanitizeCanvasGraph(nodes, edges, null);
        set({
          canvasNodes: safeGraph.nodes,
          canvasEdges: safeGraph.edges,
          canvasViewport: safeGraph.viewport,
          canvasProjectId: project.id,
        });
      } catch {}
    }
  },
  listTemplates: async () => {
    const { project } = get();
    if (!project) return;
    const res = await api.get('/comic/v2/prompt-templates?projectId=' + project.id);
    if (res.ok && Array.isArray(res.data)) {
      set({ templates: res.data.map((t: any) => ({ id: t.id, name: t.name, nodeCount: t.nodeCount || 0, createdAt: t.createdAt || Date.now() })) });
    }
  },
  deleteTemplate: async (templateId) => {
    const res = await api.del('/comic/v2/prompt-templates/' + templateId);
    if (res.ok) {
      set(s => ({ templates: s.templates.filter(t => t.id !== templateId) }));
    }
  },

  // ── Run State ──
  nodeStatusMap: {} as Record<string, string>,
  nodeLogMap: {} as Record<string, string[]>,
  nodeRunTokens: {} as Record<string, string>,
  setNodeStatus: (nodeId, status, message) =>
    set((s) => {
      const nextStatus = message ? `${status}: ${message}` : status;
      if (s.nodeStatusMap[nodeId] === nextStatus) return s;
      return {
        nodeStatusMap: {
          ...s.nodeStatusMap,
          [nodeId]: nextStatus,
        },
      };
    }),
  appendLog: (nodeId, line) =>
    set((s) => ({
      nodeLogMap: {
        ...s.nodeLogMap,
        [nodeId]: [...(s.nodeLogMap[nodeId] || []), line],
      },
    })),
  beginRunToken: (nodeId) => {
    const token = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    set((s) => ({
      nodeRunTokens: { ...s.nodeRunTokens, [nodeId]: token },
    }));
    return token;
  },
  endRunToken: (_nodeId) => {
    // no-op: the token remains set so isCanceled can still validate with it
  },
  isCanceled: (nodeId, runToken) => {
    const state = get();
    const currentToken = state.nodeRunTokens[nodeId];
    if (!currentToken) return true; // no token means never started
    if (runToken == null) return false; // no token to compare against
    return currentToken !== runToken;
  },

  // ── Clipboard ──
  clipboard: null as { nodes: CanvasNode[]; edges: Edge[] } | null,
  copySelected: () =>
    set((s) => {
      const selectedIds = new Set(s.canvasNodes.filter((n) => n.selected).map((n) => n.id));
      return {
        clipboard: {
          nodes: cloneGraph(s.canvasNodes.filter((n) => selectedIds.has(n.id))),
          // Copy edges that connect selected nodes even when the edge itself
          // was not selected in React Flow.
          edges: cloneGraph(s.canvasEdges.filter((e) => selectedIds.has(e.source) && selectedIds.has(e.target))),
        },
      };
    }),
  duplicateSelected: () => {
    const state = get();
    const selectedNodes = state.canvasNodes.filter((node) => node.selected);
    if (selectedNodes.length === 0) return [];

    const selectedIds = new Set(selectedNodes.map((node) => node.id));
    const idMap = new Map<string, string>();
    const remappedNodes = selectedNodes.map((node) => {
      const newId = `node_${genId().replace(/^id_/, '')}`;
      idMap.set(node.id, newId);
      return { ...cloneGraph(node), id: newId };
    });
    const offset = 50;
    const newNodes = remappedNodes.map((node) => {
      const remappedParentId = node.parentId ? idMap.get(node.parentId) : undefined;
      const nextNode = {
        ...node,
        selected: true,
        position: {
          x: node.position?.x ?? 0,
          y: node.position?.y ?? 0,
        },
      };

      if (remappedParentId) {
        return { ...nextNode, parentId: remappedParentId };
      }

      const { parentId: _parentId, extent: _extent, ...orphanedNode } = nextNode;
      return {
        ...orphanedNode,
        position: {
          x: orphanedNode.position.x + offset,
          y: orphanedNode.position.y + offset,
        },
      };
    });

    const newEdges = state.canvasEdges
      .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
      .map((edge) => ({
        ...cloneGraph(edge),
        id: `edge_${genId().replace(/^id_/, '')}`,
        source: idMap.get(edge.source)!,
        target: idMap.get(edge.target)!,
        selected: true,
      }))
      .filter((edge) => edge.source !== edge.target);

    canvasMutationGeneration += 1;
    set({
      canvasNodes: [
        ...state.canvasNodes.map((node) => (
          node.selected ? { ...node, selected: false } : node
        )),
        ...newNodes,
      ],
      canvasEdges: [...state.canvasEdges, ...newEdges],
      canvasSource: 'none',
    });

    return newNodes.map((node) => node.id);
  },
  pasteFromClipboard: (viewport?: { x: number; y: number; zoom: number } | null) =>
    set((s) => {
      if (!s.clipboard || s.clipboard.nodes.length === 0) return {};
      const idMap = new Map<string, string>();

      // First pass: assign new IDs to all pasted nodes
      const remappedNodes = s.clipboard.nodes.map((n) => {
        const newId = `node_${genId().replace(/^id_/, '')}`;
        idMap.set(n.id, newId);
        return { ...n, id: newId };
      });

      // Calculate offset for pasted nodes
      // If viewport is provided, place nodes near viewport center
      // Otherwise, fall back to the original +50/+50 offset
      let offsetX = 50;
      let offsetY = 50;

      if (viewport) {
        // viewport.x and viewport.y represent the top-left corner of the visible area in flow coordinates
        // Calculate the center of the viewport in flow coordinates
        // Assuming canvas container dimensions are available (we use a default of 800x600 as fallback)
        // The caller should ideally pass container dimensions, but we can estimate
        const containerWidth = (window.innerWidth * 0.7) || 800; // Rough estimate
        const containerHeight = (window.innerHeight * 0.8) || 600;
        const centerX = viewport.x + (containerWidth / 2) / viewport.zoom;
        const centerY = viewport.y + (containerHeight / 2) / viewport.zoom;

        // Calculate the bounding box of the original nodes to center them
        let minX = Infinity;
        let minY = Infinity;
        for (const node of s.clipboard.nodes) {
          const x = node.position?.x ?? 0;
          const y = node.position?.y ?? 0;
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
        }

        // Offset to place the top-left of the selection at the viewport center
        offsetX = centerX - (Number.isFinite(minX) ? minX : 0);
        offsetY = centerY - (Number.isFinite(minY) ? minY : 0);
      }

      // Second pass: remap parentId
      const newNodes = remappedNodes.map((n) => {
        const remappedParentId = n.parentId ? idMap.get(n.parentId) : undefined;
        const nextNode = {
          ...n,
          selected: true,
          position: {
            x: remappedParentId ? (n.position?.x ?? 0) : (n.position?.x ?? 0) + offsetX,
            y: remappedParentId ? (n.position?.y ?? 0) : (n.position?.y ?? 0) + offsetY,
          },
        };
        if (remappedParentId) {
          return { ...nextNode, parentId: remappedParentId };
        }
        const { parentId: _parentId, extent: _extent, ...orphanedNode } = nextNode;
        return orphanedNode;
      });

      const newEdges = s.clipboard.edges
        .filter((e) => idMap.has(e.source) && idMap.has(e.target))
        .map((e) => ({
          ...e,
          id: `edge_${genId().replace(/^id_/, '')}`,
          source: idMap.get(e.source)!,
          target: idMap.get(e.target)!,
          selected: true,
        }))
        .filter((e) => e.source !== e.target);

      return {
        canvasNodes: [
          ...s.canvasNodes.map((n) =>
            n.selected ? { ...n, selected: false } : n,
          ),
          ...newNodes,
        ],
        canvasEdges: [...s.canvasEdges, ...newEdges],
      };
    }),

  // ── Character Library ──
  characterLibrary: INITIAL.characterLibrary,
  loadCharacterLibrary: async () => {
    const { project } = get();
    if (!project) return;
    set({ loading: true, error: null });
    try {
      const res = await api.listCharacters(project.id);
      if (res.code === 0 && Array.isArray(res.data)) {
        const characters: CharacterLibraryItem[] = res.data.map((c: any) => ({
          id: c.id,
          projectId: c.projectId ?? c.project_id ?? project.id,
          name: c.name || '',
          description: c.description || '',
          role: c.role || 'supporting',
          traits: parseStringList(c.traits),
          imageUrl: c.imageUrl || c.image_url || '',
          confirmed: c.confirmed || false,
          referenceImageIds: parseStringList(c.referenceImageIds),
          artStyle: c.artStyle || c.art_style || '',
          colorPalette: parseStringList(c.colorPalette),
          clothingStyle: c.clothingStyle || c.clothing_style || '',
          createdAt: c.createdAt ? new Date(c.createdAt).getTime() : Date.now(),
          updatedAt: c.updatedAt ? new Date(c.updatedAt).getTime() : undefined,
        }));
        const withStages = await Promise.all(
          characters.map(async (character) => {
            try {
              const stageRes = await api.listCharacterStages(project.id, character.id);
              const stages = stageRes.code === 0 && Array.isArray(stageRes.data)
                ? stageRes.data.map((stage: any) => ({
                    id: String(stage.id),
                    projectId: stage.projectId ?? stage.project_id ?? project.id,
                    characterId: String(stage.characterId ?? stage.character_id ?? character.id),
                    name: stage.name || stage.stageKey || '未命名阶段',
                    stageKey: stage.stageKey ?? stage.stage_key ?? '',
                    description: stage.description || '',
                    age: stage.age || '',
                    appearance: stage.appearance || '',
                    clothingStyle: stage.clothingStyle ?? stage.clothing_style ?? '',
                    ornaments: parseStringList(stage.ornaments),
                    chapterIds: parseStringList(stage.chapterIds ?? stage.chapter_ids),
                    chapterStart: stage.chapterStart ?? stage.chapter_start,
                    chapterEnd: stage.chapterEnd ?? stage.chapter_end,
                    imageUrl: stage.imageUrl ?? stage.image_url ?? '',
                    confirmed: Boolean(stage.confirmed),
                    referenceImageIds: parseStringList(stage.referenceImageIds ?? stage.reference_image_ids),
                    createdAt: stage.createdAt ? new Date(stage.createdAt).getTime() : Date.now(),
                    updatedAt: stage.updatedAt ? new Date(stage.updatedAt).getTime() : undefined,
                  }))
                : [];
              return { ...character, stages };
            } catch {
              return { ...character, stages: [] };
            }
          }),
        );
        set({ characterLibrary: withStages, loading: false });
      } else {
        set({ loading: false, error: res.message || '加载角色库失败' });
      }
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '加载角色库失败' });
    }
  },
  sceneLibrary: INITIAL.sceneLibrary,
  loadSceneLibrary: async () => {
    const { project } = get();
    if (!project) return;
    set({ loading: true, error: null });
    try {
      const res = await api.listScenes(project.id);
      if (res.code === 0 && Array.isArray(res.data)) {
        const scenes: SceneLibraryItem[] = res.data.map((scene: any) => ({
          id: scene.id,
          projectId: scene.projectId ?? scene.project_id ?? project.id,
          name: scene.name || '',
          description: scene.description || '',
          timeOfDay: scene.timeOfDay || scene.time_of_day || '',
          mood: scene.mood || '',
          characterIds: parseStringList(scene.characterIds ?? scene.character_ids),
          characterStageIds: parseStringList(scene.characterStageIds ?? scene.character_stage_ids),
          imageUrl: scene.imageUrl || '',
          referenceImageIds: parseStringList(scene.referenceImageIds ?? scene.reference_image_ids),
          confirmed: scene.confirmed || false,
          createdAt: scene.createdAt ? new Date(scene.createdAt).getTime() : Date.now(),
          updatedAt: scene.updatedAt ? new Date(scene.updatedAt).getTime() : undefined,
        }));
        set({ sceneLibrary: scenes, loading: false });
      } else {
        set({ loading: false, error: res.message || '加载场景库失败' });
      }
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '加载场景库失败' });
    }
  },
  createCharacterInLibrary: async (data) => {
    const { project } = get();
    if (!project) return null;
    set({ loading: true, error: null });
    try {
      const res = await api.createCharacter(project.id, data);
      if (res.code === 0 && res.data) {
        const newChar: CharacterLibraryItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? project.id,
          name: res.data.name || '',
          description: res.data.description || '',
          role: res.data.role || 'supporting',
          traits: Array.isArray(res.data.traits) ? res.data.traits : [],
          imageUrl: res.data.imageUrl || '',
          confirmed: res.data.confirmed || false,
          referenceImageIds: Array.isArray(res.data.referenceImageIds) ? res.data.referenceImageIds : [],
          artStyle: res.data.artStyle || '',
          colorPalette: Array.isArray(res.data.colorPalette) ? res.data.colorPalette : [],
          clothingStyle: res.data.clothingStyle || '',
          createdAt: res.data.createdAt ? new Date(res.data.createdAt).getTime() : Date.now(),
        };
        set((s) => ({
          characterLibrary: [newChar, ...s.characterLibrary],
          loading: false,
        }));
        return newChar;
      }
      set({ loading: false, error: res.message || '创建角色失败' });
      return null;
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '创建角色失败' });
      return null;
    }
  },
  updateCharacterInLibrary: async (characterId, data) => {
    const { project } = get();
    if (!project) return null;
    set({ loading: true, error: null });
    try {
      const res = await api.updateCharacter(project.id, characterId, data);
      if (res.code === 0 && res.data) {
        const updatedChar: CharacterLibraryItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? project.id,
          name: res.data.name || '',
          description: res.data.description || '',
          role: res.data.role || 'supporting',
          traits: Array.isArray(res.data.traits) ? res.data.traits : [],
          imageUrl: res.data.imageUrl || '',
          confirmed: res.data.confirmed || false,
          referenceImageIds: Array.isArray(res.data.referenceImageIds) ? res.data.referenceImageIds : [],
          artStyle: res.data.artStyle || '',
          colorPalette: Array.isArray(res.data.colorPalette) ? res.data.colorPalette : [],
          clothingStyle: res.data.clothingStyle || '',
          createdAt: res.data.createdAt ? new Date(res.data.createdAt).getTime() : Date.now(),
          updatedAt: Date.now(),
        };
        set((s) => ({
          characterLibrary: s.characterLibrary.map(c =>
            c.id === characterId ? updatedChar : c
          ),
          loading: false,
        }));
        return updatedChar;
      }
      set({ loading: false, error: res.message || '更新角色失败' });
      return null;
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '更新角色失败' });
      return null;
    }
  },
  deleteCharacterFromLibrary: async (characterId) => {
    const { project } = get();
    if (!project) return false;
    set({ loading: true, error: null });
    try {
      const res = await api.deleteCharacter(project.id, characterId);
      if (res.code === 0) {
        set((s) => ({
          characterLibrary: s.characterLibrary.filter(c => c.id !== characterId),
          loading: false,
        }));
        return true;
      }
      set({ loading: false, error: res.message || '删除角色失败' });
      return false;
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '删除角色失败' });
      return false;
    }
  },

  // ── Mood Board ──
  moodboardItems: INITIAL.moodboardItems,
  loadMoodBoard: async () => {
    const { project } = get();
    if (!project) return;
    try {
      const res = await api.listMoodBoard(project.id);
      if (res.code === 0 && Array.isArray(res.data)) {
        const items: MoodBoardItem[] = res.data.map((item: any) => ({
          id: item.id,
          projectId: item.projectId ?? project.id,
          assetId: item.assetId,
          imageUrl: item.imageUrl || '',
          label: item.label || '',
          tags: Array.isArray(item.tags) ? item.tags : [],
          position: item.position ?? 0,
          createdAt: item.createdAt || new Date().toISOString(),
        }));
        set({ moodboardItems: items });
      }
    } catch (err) {
      console.error('[loadMoodBoard] failed:', err);
    }
  },
  addMoodBoardItem: async (data) => {
    const { project } = get();
    if (!project) return null;
    try {
      const res = await api.addMoodBoardItem(project.id, data);
      if (res.code === 0 && res.data) {
        const newItem: MoodBoardItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? project.id,
          assetId: res.data.assetId,
          imageUrl: res.data.imageUrl || '',
          label: res.data.label || '',
          tags: Array.isArray(res.data.tags) ? res.data.tags : [],
          position: res.data.position ?? 0,
          createdAt: res.data.createdAt || new Date().toISOString(),
        };
        set((s) => ({ moodboardItems: [...s.moodboardItems, newItem] }));
        return newItem;
      }
      return null;
    } catch (err) {
      console.error('[addMoodBoardItem] failed:', err);
      return null;
    }
  },
  updateMoodBoardItem: async (itemId, data) => {
    const { project } = get();
    if (!project) return null;
    try {
      const res = await api.updateMoodBoardItem(project.id, itemId, data);
      if (res.code === 0 && res.data) {
        const updated: MoodBoardItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? project.id,
          assetId: res.data.assetId,
          imageUrl: res.data.imageUrl || '',
          label: res.data.label || '',
          tags: Array.isArray(res.data.tags) ? res.data.tags : [],
          position: res.data.position ?? 0,
          createdAt: res.data.createdAt || new Date().toISOString(),
        };
        set((s) => ({
          moodboardItems: s.moodboardItems.map((item) =>
            item.id === itemId ? updated : item,
          ),
        }));
        return updated;
      }
      return null;
    } catch (err) {
      console.error('[updateMoodBoardItem] failed:', err);
      return null;
    }
  },
  deleteMoodBoardItem: async (itemId) => {
    const { project } = get();
    if (!project) return false;
    try {
      const res = await api.deleteMoodBoardItem(project.id, itemId);
      if (res.code === 0) {
        set((s) => ({
          moodboardItems: s.moodboardItems.filter((item) => item.id !== itemId),
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[deleteMoodBoardItem] failed:', err);
      return false;
    }
  },
  reorderMoodBoardItems: async (itemIds) => {
    const { project } = get();
    if (!project || itemIds.length === 0) return false;
    try {
      const res = await api.reorderMoodBoardItems(project.id, itemIds);
      if (res.code !== 0) return false;
      const positions = new Map(itemIds.map((itemId, index) => [itemId, index]));
      set((s) => ({
        moodboardItems: [...s.moodboardItems]
          .map((item) => ({ ...item, position: positions.get(item.id) ?? item.position }))
          .sort((a, b) => a.position - b.position),
      }));
      return true;
    } catch (err) {
      console.error('[reorderMoodBoardItems] failed:', err);
      return false;
    }
  },

  // ── Collaboration: Share Links ──
  shareLinks: INITIAL.shareLinks,
  loadShareLinks: async () => {
    const { project } = get();
    if (!project) return;
    try {
      const res = await api.listShareLinks(project.id);
      if (res.code === 0 && res.data && Array.isArray(res.data.items)) {
        const links: ShareLink[] = res.data.items.map((item: any) => ({
          id: item.id,
          projectId: item.projectId,
          token: item.token,
          isEditable: item.isEditable,
          expiresAt: item.expiresAt,
          createdAt: item.createdAt,
          createdBy: item.createdBy,
        }));
        set({ shareLinks: links });
      }
    } catch (err) {
      console.error('[loadShareLinks] failed:', err);
    }
  },
  createShareLink: async (data) => {
    const { project } = get();
    if (!project) return null;
    try {
      const res = await api.createShareLink(project.id, data);
      if (res.code === 0 && res.data) {
        const link: ShareLink = {
          id: res.data.id,
          projectId: res.data.projectId,
          token: res.data.token,
          isEditable: res.data.isEditable,
          expiresAt: res.data.expiresAt,
          createdAt: res.data.createdAt,
          createdBy: res.data.createdBy,
        };
        set((s) => ({ shareLinks: [link, ...s.shareLinks] }));
        return link;
      }
      return null;
    } catch (err) {
      console.error('[createShareLink] failed:', err);
      return null;
    }
  },
  deleteShareLink: async (linkId) => {
    const { project } = get();
    if (!project) return false;
    try {
      const res = await api.deleteShareLink(project.id, linkId);
      if (res.code === 0) {
        set((s) => ({
          shareLinks: s.shareLinks.filter((l) => l.id !== linkId),
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[deleteShareLink] failed:', err);
      return false;
    }
  },

  // ── Collaboration: Project Members ──
  projectMembers: INITIAL.projectMembers,
  loadProjectMembers: async () => {
    const { project } = get();
    if (!project) return;
    try {
      const res = await api.listProjectMembers(project.id);
      if (res.code === 0 && res.data && Array.isArray(res.data.items)) {
        const members: ProjectMember[] = res.data.items.map((item: any) => ({
          id: item.id,
          projectId: item.projectId,
          userId: item.userId,
          role: item.role,
          invitedBy: item.invitedBy,
          createdAt: item.createdAt,
          email: item.email,
          nickname: item.nickname,
          avatar: item.avatar,
        }));
        set({ projectMembers: members });
      }
    } catch (err) {
      console.error('[loadProjectMembers] failed:', err);
    }
  },
  inviteProjectMember: async (data) => {
    const { project } = get();
    if (!project) return null;
    try {
      const res = await api.inviteProjectMember(project.id, data);
      if (res.code === 0 && res.data) {
        const member: ProjectMember = {
          id: res.data.id,
          projectId: res.data.projectId,
          userId: res.data.userId,
          role: res.data.role,
          invitedBy: res.data.invitedBy,
          createdAt: res.data.createdAt,
          email: res.data.email,
          nickname: res.data.nickname,
          avatar: res.data.avatar,
        };
        set((s) => ({ projectMembers: [member, ...s.projectMembers] }));
        return member;
      }
      return null;
    } catch (err) {
      console.error('[inviteProjectMember] failed:', err);
      return null;
    }
  },
  removeProjectMember: async (userId) => {
    const { project } = get();
    if (!project) return false;
    try {
      const res = await api.removeProjectMember(project.id, userId);
      if (res.code === 0) {
        set((s) => ({
          projectMembers: s.projectMembers.filter((m) => m.userId !== userId),
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[removeProjectMember] failed:', err);
      return false;
    }
  },
  updateProjectMemberRole: async (userId, role) => {
    const { project } = get();
    if (!project) return false;
    try {
      const res = await api.updateProjectMemberRole(project.id, userId, role);
      if (res.code === 0) {
        set((s) => ({
          projectMembers: s.projectMembers.map((m) =>
            m.userId === userId ? { ...m, role: role as ProjectMember['role'] } : m
          ),
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[updateProjectMemberRole] failed:', err);
      return false;
    }
  },

  // ── Collaboration: Comments ──
  comments: INITIAL.comments,
  loadComments: async (params) => {
    const { project } = get();
    if (!project) return;
    try {
      const res = await api.listComments(project.id, params);
      if (res.code === 0 && res.data && Array.isArray(res.data.items)) {
        const items: Comment[] = res.data.items.map((item: any) => ({
          id: item.id,
          projectId: item.projectId,
          shotId: item.shotId,
          nodeId: item.nodeId,
          userId: item.userId,
          content: item.content,
          parentId: item.parentId,
          timeSeconds: item.timeSeconds,
          chapterTitle: item.chapterTitle,
          shotDescription: item.shotDescription,
          dialogue: item.dialogue,
          createdAt: item.createdAt,
          userName: item.userName,
          userAvatar: item.userAvatar,
        }));
        set({ comments: items });
      }
    } catch (err) {
      console.error('[loadComments] failed:', err);
    }
  },
  createComment: async (data) => {
    const { project } = get();
    if (!project) return null;
    try {
      const res = await api.createComment(project.id, data);
      if (res.code === 0 && res.data) {
        const comment: Comment = {
          id: res.data.id,
          projectId: res.data.projectId,
          shotId: res.data.shotId,
          nodeId: res.data.nodeId,
          userId: res.data.userId,
          content: res.data.content,
          parentId: res.data.parentId,
          timeSeconds: res.data.timeSeconds,
          chapterTitle: res.data.chapterTitle,
          shotDescription: res.data.shotDescription,
          dialogue: res.data.dialogue,
          createdAt: res.data.createdAt,
          userName: res.data.userName,
          userAvatar: res.data.userAvatar,
        };
        set((s) => ({ comments: [comment, ...s.comments] }));
        return comment;
      }
      return null;
    } catch (err) {
      console.error('[createComment] failed:', err);
      return null;
    }
  },
  deleteComment: async (commentId) => {
    const { project } = get();
    if (!project) return false;
    try {
      const res = await api.deleteComment(project.id, commentId);
      if (res.code === 0) {
        set((s) => ({
          comments: s.comments.filter((c) => c.id !== commentId && c.parentId !== commentId),
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[deleteComment] failed:', err);
      return false;
    }
  },

  // ── Business Data Convenience Actions ──
  addShots: (shots) => {
    if (!shots.length) return;
    const store = get();
    const currentChapters = [...store.chapters];

    // Group shots by chapterId or chapterIndex
    const shotsByChapter = new Map<string | number, Shot[]>();
    for (const shot of shots) {
      const key = shot.chapterId ?? shot.chapterIndex;
      const existing = shotsByChapter.get(key) ?? [];
      existing.push(shot);
      shotsByChapter.set(key, existing);
    }

    // Append shots to matching chapters
    for (const [key, newShots] of shotsByChapter) {
      const chapterIdx = typeof key === 'number'
        ? key
        : currentChapters.findIndex(ch => ch.id === key);

      if (chapterIdx >= 0 && chapterIdx < currentChapters.length) {
        const chapter = currentChapters[chapterIdx];
        const existingIds = new Set(chapter.shots.map(s => s.id));
        const uniqueNewShots = newShots.filter(s => !existingIds.has(s.id));
        if (uniqueNewShots.length > 0) {
          currentChapters[chapterIdx] = {
            ...chapter,
            shots: [...chapter.shots, ...uniqueNewShots],
          };
        }
      }
    }

    get().setChapters(currentChapters);
  },

  addCharacters: (characters) => {
    if (!characters.length) return;
    const { characterLibrary } = get();
    const existingIds = new Set(characterLibrary.map(c => c.id));
    const uniqueNew = characters.filter(c => !existingIds.has(c.id));
    if (uniqueNew.length > 0) {
      set({ characterLibrary: [...characterLibrary, ...uniqueNew] });
    }
  },

  addScenes: (scenes) => {
    if (!scenes.length) return;
    const { sceneLibrary } = get();
    const existingIds = new Set(sceneLibrary.map(s => s.id));
    const uniqueNew = scenes.filter(s => !existingIds.has(s.id));
    if (uniqueNew.length > 0) {
      set({ sceneLibrary: [...sceneLibrary, ...uniqueNew] });
    }
  },

  clearBusinessData: () => {
    set({
      chapters: [],
      characterLibrary: [],
      sceneLibrary: [],
    });
  },

  // ── Reset ──
  reset: () => {
    canvasLoadRequestId += 1;
    invalidateCanvasPersistQueues();
    canvasMediaSignatures.clear();
    localStorage.removeItem('project-storage');
    set({ ...INITIAL });
  },
}),
    {
      name: 'project-storage',
      partialize: (state) => {
        // Canvas graphs are persisted through `canvasLayout` on the API.
        // Never mirror the full graph into localStorage: generated media can
        // exceed browser quotas and block the main thread on every set().
        const chapters = state.chapters.map((chapter) => ({
          ...chapter,
          shots: chapter.shots.map((shot) => {
            const imageUrl = shot.imageUrl?.trim();
            if (imageUrl?.startsWith('data:')) {
              const { imageUrl: _imageUrl, ...withoutInlineImage } = shot;
              return withoutInlineImage;
            }
            return shot;
          }),
        }));

        return {
          project: omitProjectDocumentBodies(state.project),
          projects: state.projects.map((project) => omitProjectDocumentBodies(project)),
          chapters,
          canvasViewport: state.canvasViewport,
          canvasProjectId: state.canvasProjectId,
          selectedShotId: state.selectedShotId,
          rightPanel: state.rightPanel,
          leftPanelCollapsed: state.leftPanelCollapsed,
          leftPanelTab: state.leftPanelTab,
          activeContainerId: state.activeContainerId,
          canvasMode: state.canvasMode,
          characterLibrary: state.characterLibrary,
          sceneLibrary: state.sceneLibrary,
          moodboardItems: state.moodboardItems,
        };
      },
      version: 3,
      merge: (persistedState, currentState) => {
        const state = persistedState as Partial<ProjectStore> | undefined;
        return {
          ...currentState,
          ...state,
          // Older localStorage snapshots can omit or null out these fields.
          // Keep the store contract stable during hydration so CanvasView can
          // render the empty state while the API graph is loading.
          canvasNodes: Array.isArray(state?.canvasNodes)
            ? state.canvasNodes
            : currentState.canvasNodes,
          canvasEdges: Array.isArray(state?.canvasEdges)
            ? state.canvasEdges
            : currentState.canvasEdges,
          canvasViewport: state?.canvasViewport ?? currentState.canvasViewport,
        };
      },
      migrate: (persistedState) => {
        if (!persistedState || typeof persistedState !== 'object') {
          return persistedState as ProjectStore;
        }
        const state = persistedState as Partial<ProjectStore>;
        return {
          ...state,
          canvasNodes: Array.isArray(state.canvasNodes) ? state.canvasNodes : [],
          canvasEdges: Array.isArray(state.canvasEdges) ? state.canvasEdges : [],
          canvasViewport: state.canvasViewport ?? null,
          project: omitProjectDocumentBodies(state.project ?? null),
          projects: (state.projects ?? []).map((project) => omitProjectDocumentBodies(project)),
        } as ProjectStore;
      },
    },
  ),
);
