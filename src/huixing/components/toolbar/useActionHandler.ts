import { useCallback, useRef, useState } from 'react';
import api, { COMIC_V2 } from '../../api/client';
import { DEFAULT_AGENT_ID } from '../../../config/agents';
import { useApp } from '../../../context/AppContext';
import { useChatStore } from '../../store/chatStore';
import { useProjectStore } from '../../store/useProjectStore';
import { getAgentSteps } from '../../../utils/agentArtifacts';
import { logger } from '../../lib/logger';
import { applyChatBusinessAction } from '../../lib/chatBusinessActions';
import { yieldToCanvasPaint } from '../../lib/yieldToCanvasPaint';
import { requestCanvasImageGeneration } from '../../lib/canvasGenerationGuard';
import type { NodeAction, CanvasNodeData } from '../../types';

function normalizeActionErrorMessage(value: unknown): string {
  const text = typeof value === 'string'
    ? value.trim()
    : value && typeof value === 'object'
      ? String(
          (value as Record<string, unknown>).message
            ?? (value as Record<string, unknown>).error
            ?? (value as Record<string, unknown>).content
            ?? '',
        ).trim()
      : '';
  if (text && text.length <= 80) {
    return text;
  }
  return '当前步骤暂时中断，请重新生成。';
}

function getChunkRecord(chunk: ActionChunk): Record<string, unknown> {
  return chunk.data && typeof chunk.data === 'object'
    ? chunk.data as Record<string, unknown>
    : {};
}

export function getChunkStatus(chunk: ActionChunk): string {
  const data = getChunkRecord(chunk);
  return String(chunk.status ?? data.status ?? '').trim().toLowerCase();
}

export function getChunkErrorMessage(chunk: ActionChunk): string {
  const data = getChunkRecord(chunk);
  return normalizeActionErrorMessage(
    chunk.message
      ?? chunk.error
      ?? data.message
      ?? data.error
      ?? data.content
      ?? chunk.content,
  );
}

function setRuntimeNodeStatus(
  nodeIds: string[],
  status: 'generating' | 'completed' | 'failed' | 'idle',
  message?: string,
): void {
  const store = useProjectStore.getState();
  for (const nodeId of nodeIds) {
    store.setNodeStatus(nodeId, status, message);
  }
}

function persistLastAction(nodeIds: string[], actionId: string): void {
  const store = useProjectStore.getState();
  const targetIds = new Set(nodeIds);
  const nextNodes = store.canvasNodes.map((node) => (
    targetIds.has(node.id)
      ? { ...node, data: { ...node.data, lastActionId: actionId } }
      : node
  ));
  if (nextNodes.every((node, index) => node === store.canvasNodes[index])) return;
  store.setCanvasState(
    nextNodes,
    store.canvasEdges,
    store.canvasViewport,
    store.canvasProjectId,
  );
  void store.persistCanvasState();
}

function persistLastJobId(nodeIds: string[], jobId: string): void {
  const store = useProjectStore.getState();
  const targetIds = new Set(nodeIds);
  const nextNodes = store.canvasNodes.map((node) => (
    targetIds.has(node.id) && node.data.lastJobId !== jobId
      ? { ...node, data: { ...node.data, lastJobId: jobId } }
      : node
  ));
  if (nextNodes.every((node, index) => node === store.canvasNodes[index])) return;
  store.setCanvasState(
    nextNodes,
    store.canvasEdges,
    store.canvasViewport,
    store.canvasProjectId,
  );
  void store.persistCanvasState();
}

// ------------------------------------------------------------------- //
//  Types
// ------------------------------------------------------------------- //

export interface ActionChunk {
  type: 'chunk' | 'token' | 'node_update' | 'done' | 'complete' | 'error' | 'canvas_action' | 'business_action' | 'image' | 'video';
  jobId?: string;
  data: unknown;
  content?: string;
  status?: string;
  message?: string;
  error?: unknown;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  action?: string;
  payload?: Record<string, unknown>;
}

export function getChunkContent(chunk: ActionChunk): string {
  if (typeof chunk.content === 'string') return chunk.content;
  return typeof chunk.data === 'string' ? chunk.data : '';
}

export function getChunkImageUrl(chunk: ActionChunk): string | undefined {
  if (chunk.imageUrl) return chunk.imageUrl;
  if (!chunk.data || typeof chunk.data !== 'object') return undefined;
  const data = chunk.data as Record<string, unknown>;
  if (typeof data.imageUrl === 'string') return data.imageUrl;
  const nested = data.data && typeof data.data === 'object'
    ? data.data as Record<string, unknown>
    : {};
  return typeof nested.imageUrl === 'string' ? nested.imageUrl : undefined;
}

export function getChunkVideoUrl(chunk: ActionChunk): string | undefined {
  if (chunk.videoUrl) return chunk.videoUrl;
  if (chunk.data && typeof chunk.data === 'object') {
    const data = chunk.data as Record<string, unknown>;
    const nested = data.data && typeof data.data === 'object'
      ? data.data as Record<string, unknown>
      : data;
    return typeof nested.videoUrl === 'string' ? nested.videoUrl : undefined;
  }
  return undefined;
}

export function getChunkAudioUrl(chunk: ActionChunk): string | undefined {
  if (chunk.audioUrl) return chunk.audioUrl;
  if (chunk.data && typeof chunk.data === 'object') {
    const data = chunk.data as Record<string, unknown>;
    const nested = data.data && typeof data.data === 'object'
      ? data.data as Record<string, unknown>
      : data;
    return typeof nested.audioUrl === 'string' ? nested.audioUrl : undefined;
  }
  return undefined;
}

interface ActionResultEvidence {
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  nodeUpdates: Record<string, unknown>[];
  businessActions: Record<string, unknown>[];
}

function storyboardRowsFromEvidence(
  evidence: ActionResultEvidence,
): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const update of evidence.nodeUpdates) {
    const data = update.data && typeof update.data === 'object'
      ? update.data as Record<string, unknown>
      : update;
    const values = data.rows;
    if (Array.isArray(values)) {
      rows.push(...values.filter((row): row is Record<string, unknown> => (
        Boolean(row && typeof row === 'object')
      )));
    }
  }
  for (const action of evidence.businessActions) {
    if (action.action !== 'update_canvas_nodes') continue;
    const payload = action.payload;
    if (!payload || typeof payload !== 'object') continue;
    const updates = (payload as Record<string, unknown>).updates;
    if (!Array.isArray(updates)) continue;
    for (const update of updates) {
      if (!update || typeof update !== 'object') continue;
      const data = (update as Record<string, unknown>).data;
      if (!data || typeof data !== 'object') continue;
      const values = (data as Record<string, unknown>).rows;
      if (Array.isArray(values)) {
        rows.push(...values.filter((row): row is Record<string, unknown> => (
          Boolean(row && typeof row === 'object')
        )));
      }
    }
  }
  return rows;
}

function storyboardContractError(
  actionId: string,
  evidence: ActionResultEvidence,
): string | undefined {
  if (![
    'generate_storyboard_table',
    'compose_storyboard_prompts',
    'compose_video_motion',
    'chain_text_to_shot',
  ].includes(actionId)) {
    return undefined;
  }
  const rows = storyboardRowsFromEvidence(evidence);
  if (rows.length === 0) {
    return '分镜结果没有有效行，请重新生成。';
  }
  for (const [index, row] of rows.entries()) {
    const required = actionId === 'compose_storyboard_prompts'
      ? ['prompt']
      : actionId === 'compose_video_motion'
        ? ['videoPrompt']
        : ['description'];
    const missing = required.filter((key) => !String(row[key] ?? '').trim());
    if (missing.length > 0) {
      return `第${index + 1}个分镜缺少结构化字段：${missing.join('、')}`;
    }
  }
  return undefined;
}

const IMAGE_RESULT_ACTIONS = new Set([
  'gen_storyboard', 'gen_three_view', 'merge_images', 'gen_shot_image',
  'gen_scene', 'style_transfer', 'remove_bg',
  'chain_shot_to_image', 'image_to_image', 'image_upscale',
  'gen_storyboard_dispatch', 'gen_storyboard_grid', 'gen_storyboard_four_grid',
  'gen_frame_prediction_after', 'gen_frame_prediction_before', 'gen_panorama',
  'gen_multiview_grid', 'portrait_retouch', 'cinematic_color_grade',
  'gen_face_sheet', 'gen_character_sheet', 'gen_scene_sheet', 'gen_product_sheet',
]);
const IMAGE_GENERATION_ACTIONS = new Set([
  ...IMAGE_RESULT_ACTIONS,
  'generate_shot_images',
]);
const VIDEO_RESULT_ACTIONS = new Set([
  'gen_video', 'adjust_camera', 'add_voiceover', 'adjust_speed',
  'set_transition', 'audio_to_video', 'gen_video_first_last', 'gen_video_first_frame',
]);
const AUDIO_RESULT_ACTIONS = new Set(['gen_audio']);
const TEXT_RESULT_ACTIONS = new Set(['novel_to_script']);

export function getActionCompletionError(
  actionId: string,
  evidence: ActionResultEvidence,
): string | undefined {
  if (IMAGE_RESULT_ACTIONS.has(actionId) && !evidence.imageUrl?.trim()) {
    return '图片服务未返回图片，请重新生成。';
  }
  if (VIDEO_RESULT_ACTIONS.has(actionId) && !evidence.videoUrl?.trim()) {
    return '视频服务未返回视频，请重新生成。';
  }
  if (AUDIO_RESULT_ACTIONS.has(actionId) && !evidence.audioUrl?.trim()) {
    return '音频服务未返回音频，请重新生成。';
  }

  const expectedActions: Record<string, string> = {
    to_shots: 'batch_create_shots',
    extract_characters: 'batch_create_characters',
    extract_scenes: 'batch_create_scenes',
    extract_props: 'batch_create_assets',
    extract_resources: 'batch_create_assets',
    split_script: 'split_script_chapters',
    gen_storyboard_json: 'update_storyboard',
    generate_storyboard_table: 'update_canvas_nodes',
    compose_storyboard_prompts: 'update_canvas_nodes',
    compose_video_motion: 'update_canvas_nodes',
    chain_text_to_shot: 'update_canvas_nodes',
    chain_split_shot: 'update_canvas_nodes',
    suggest_storyboard_order: 'reorder_canvas_nodes',
    generate_table_assets: 'batch_create_assets',
    suggest_transitions: 'update_transitions',
  };
  const expected = expectedActions[actionId];
  if (!expected) return undefined;

  const matchingAction = evidence.businessActions.find((item) => item.action === expected);
  if (!matchingAction) {
    return '结构化结果未写入画布，请重新生成。';
  }
  if (expected === 'update_canvas_nodes') {
    const payload = matchingAction.payload;
    const updates = payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).updates
      : undefined;
    const created = payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).create_nodes
      : undefined;
    const deleted = payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).delete_node_ids
      : undefined;
    if (
      (!Array.isArray(updates) || updates.length === 0)
      && (!Array.isArray(created) || created.length === 0)
      && (!Array.isArray(deleted) || deleted.length === 0)
    ) {
      return '分镜结果未写入目标节点，请重新生成。';
    }
    const storyboardError = storyboardContractError(actionId, evidence);
    if (storyboardError) return storyboardError;
  }
  const payload = matchingAction.payload && typeof matchingAction.payload === 'object'
    ? matchingAction.payload as Record<string, unknown>
    : {};
  const listKeys: Record<string, string> = {
    batch_create_shots: 'shots',
    batch_create_characters: 'characters',
    batch_create_scenes: 'scenes',
    split_script_chapters: 'paragraphs',
    update_storyboard: 'shots',
    batch_create_assets: 'assets',
    reorder_canvas_nodes: 'nodeIds',
  };
  const listKey = listKeys[expected];
  if (listKey && (!Array.isArray(payload[listKey]) || payload[listKey].length === 0)) {
    return '结构化结果内容为空，请重新生成。';
  }
  if (
    expected === 'update_transitions'
    && !['transitionType', 'cameraMotion', 'reason'].some((key) => String(payload[key] || '').trim())
  ) {
    return '转场建议为空，请重新生成。';
  }
  return undefined;
}

function applyNodeImageUpdate(nodeId: string, chunk: ActionChunk): void {
  const rawData = chunk.data && typeof chunk.data === 'object'
    ? chunk.data as Record<string, unknown>
    : {};
  const nestedData = rawData.data && typeof rawData.data === 'object'
    ? rawData.data as Record<string, unknown>
    : rawData;
  const targetNodeId = String(rawData.node_id ?? rawData.nodeId ?? nodeId);
  const updates = { ...nestedData } as Record<string, unknown>;
  delete updates.node_id;
  delete updates.nodeId;
  const imageUrl = getChunkImageUrl(chunk);
  const videoUrl = typeof updates.videoUrl === 'string' ? updates.videoUrl : undefined;
  const audioUrl = typeof updates.audioUrl === 'string' ? updates.audioUrl : undefined;
  const src = imageUrl || videoUrl || audioUrl;
  if (!src || !targetNodeId) return;
  if (imageUrl) {
    updates.imageUrl = imageUrl;
  }
  updates.src = src;
  const store = useProjectStore.getState();
  const targetNode = store.canvasNodes.find((node) => node.id === targetNodeId);
  const targetShotId = targetNode?.data && typeof targetNode.data === 'object'
    ? String((targetNode.data as Record<string, unknown>).shotId ?? '')
    : '';

  store.updateCanvasNodeData(targetNodeId, updates);
  if (targetShotId) {
    store.updateShot(targetShotId, {
      ...(imageUrl ? { imageUrl: src } : {}),
      status: 'completed',
    });
  }
}

function applyNodeUpdate(nodeId: string, chunk: ActionChunk): void {
  const rawData = chunk.data && typeof chunk.data === 'object'
    ? chunk.data as Record<string, unknown>
    : {};
  const nestedData = rawData.data && typeof rawData.data === 'object'
    ? rawData.data as Record<string, unknown>
    : rawData;
  const targetNodeId = String(
    rawData.node_id
      ?? rawData.nodeId
      ?? nestedData.node_id
      ?? nestedData.nodeId
      ?? nodeId,
  );
  const updates = { ...nestedData } as Record<string, unknown>;
  delete updates.node_id;
  delete updates.nodeId;
  if (!targetNodeId || Object.keys(updates).length === 0) return;

  const mediaUrl = typeof updates.imageUrl === 'string'
    ? updates.imageUrl
    : typeof updates.videoUrl === 'string'
      ? updates.videoUrl
      : typeof updates.audioUrl === 'string'
        ? updates.audioUrl
        : '';
  if (mediaUrl && updates.src === undefined) updates.src = mediaUrl;
  useProjectStore.getState().updateCanvasNodeData(targetNodeId, updates);
}

function buildLovioaCanvasContext(selectedNodes: { id: string; data: CanvasNodeData }[]) {
  const store = useProjectStore.getState();
  const storyboardShots = store.canvasNodes
    .filter((node) => node.type === 'shotContainer' || node.data?.type === 'shotContainer')
    .map((node, index) => ({
      id: String(node.data?.shotId || node.id),
      storyboardId: String(node.data?.storyboardId || ''),
      scene: String(node.data?.scene || String(index + 1).padStart(2, '0')),
      title: String(node.data?.title || ''),
      description: String(node.data?.description || ''),
      action: String(node.data?.action || ''),
      prompt: String(node.data?.prompt || ''),
      shotSize: String(node.data?.shotSize || ''),
      camera: String(node.data?.camera || node.data?.cameraAngle || ''),
      dialogue: String(node.data?.dialogue || ''),
      storyboardStyle: node.data?.storyboardStyle || null,
      referenceImages: Array.isArray(node.data?.referenceImages) ? node.data.referenceImages : [],
      referenceAssetKeys: Array.isArray(node.data?.referenceAssetKeys) ? node.data.referenceAssetKeys : [],
      referenceAssetIds: Array.isArray(node.data?.referenceAssetIds) ? node.data.referenceAssetIds : [],
    }));
  const images = store.canvasNodes
    .filter((node) => node.type === 'imageNode' || node.data?.type === 'imageNode')
    .map((node, index) => {
      const src = String(node.data?.src || node.data?.imageUrl || node.data?.url || '').trim();
      if (!src) return null;
      return {
        id: String(node.data?.imageId || node.id),
        index,
        title: String(node.data?.title || `画布图片 ${index + 1}`),
        meta: String(node.data?.description || ''),
        category: String(node.data?.category || ''),
        src,
        url: src,
      };
    })
    .filter(Boolean);
  const selectedShot = storyboardShots.find((shot) => (
    selectedNodes.some((node) => String(node.data?.shotId || node.id) === shot.id)
  )) || null;

  return {
    surface: 'canvas',
    taskId: `canvas-action-${Date.now()}`,
    activeShot: selectedShot,
    activeShotId: selectedShot?.id || '',
    storyboardShots,
    images,
    promptReferenceImages: images,
    promptReferenceImageUrls: images.map((image) => image.url),
    canvas: {
      nodes: store.canvasNodes.map((node) => ({
        id: node.id,
        type: node.type || node.data?.type,
        selected: Boolean(node.selected),
        data: node.data,
      })),
      edges: store.canvasEdges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        relation: edge.data?.relation || null,
      })),
    },
  };
}

async function runLovioaCanvasAction(
  action: NodeAction,
  selectedNodes: { id: string; data: CanvasNodeData }[],
  signal: AbortSignal,
  registerGenerationJob: (job: Record<string, unknown>) => void,
  opts?: UseActionHandlerOptions,
) {
  const nodeIds = selectedNodes.map((node) => node.id);
  const prompt = [
    `请在 Lovioa 画布中执行动作：${action.label}（动作标识：${action.id}）。`,
    '只处理当前选中的节点，保持其他节点不变。',
    '需要生成图片或视频时，提交真实生成任务并把任务绑定到当前节点。',
    ...selectedNodes.map((node) => (
      `节点 ${node.id}：${JSON.stringify(node.data)}`
    )),
  ].join('\n');
  const steps = [];
  const response = await api.runAgentStream({
    agentId: DEFAULT_AGENT_ID,
    prompt,
    maxSteps: 10000,
    context: buildLovioaCanvasContext(selectedNodes),
  }, {
    onText: (event) => opts?.onStreamAction?.(action.id, String(event?.text || '')),
    onStep: (step) => {
      steps.push(step);
      opts?.onStreamAction?.(action.id, String(step?.summary || ''));
    },
  }, { signal });

  const store = useProjectStore.getState();
  const jobResults = getAgentSteps(response)
    .map((step) => (
      step?.result?.type === 'image_job' || step?.result?.type === 'video_job'
        ? step.result.job
        : null
    ))
    .filter((job) => job?.id);
  jobResults.forEach((job) => {
    registerGenerationJob({ ...job, sourceChannel: 'agent' });
    nodeIds.forEach((nodeId) => {
      store.updateCanvasNodeData(nodeId, {
        lastJobId: job.id,
        status: job.status || 'queued',
        statusMessage: '已加入 Lovioa 生成队列',
      });
    });
  });

  const requests = getAgentSteps(response)
    .filter((step) => step?.result?.type === 'update_request')
    .flatMap((step) => (
      Array.isArray(step.result.requests) ? step.result.requests : [step.result]
    ))
    .filter((request) => request?.resourceType === 'storyboard_shot');
  requests.forEach((request) => {
    const target = store.canvasNodes.find((node) => (
      String(node.data?.shotId || node.id) === String(request.resourceId)
    ));
    if (!target || !request.patch || typeof request.patch !== 'object') return;
    store.updateCanvasNodeData(target.id, request.patch as Record<string, unknown>);
  });
  if (jobResults.length > 0 || requests.length > 0) {
    void store.persistCanvasState();
  }
  return {
    response,
    steps,
    changed: jobResults.length > 0 || requests.length > 0,
  };
}

interface UseActionHandlerOptions {
  onStreamAction?: (actionId: string, result: string) => void;
  onBusinessAction?: (
    action: string,
    payload: Record<string, unknown>,
    sourceNodeIds: string[],
  ) => void;
}

interface NodeProgressEntry {
  actionLabel: string;
  status: 'running' | 'error' | 'done';
  progress: { message?: string; percent?: number };
}

export function useActionHandler(opts?: UseActionHandlerOptions) {
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [nodeProgress, setNodeProgress] = useState<Map<string, NodeProgressEntry>>(new Map());
  const [reconnecting, setReconnecting] = useState<{ attempt: number; maxAttempts: number | null } | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ completed: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunRef = useRef<{ id: number; actionId: string; nodeIds: string[] } | null>(null);
  const runSequenceRef = useRef(0);
  const { registerGenerationJob } = useApp();

  const handleAction = useCallback(
    async (
      action: NodeAction,
      selectedNodes: { id: string; data: CanvasNodeData }[],
      options?: { model?: string; resolution?: string },
    ) => {
      const controller = new AbortController();
      const runId = ++runSequenceRef.current;
      const nodeIds = selectedNodes.map((n) => n.id);
      const currentProject = useProjectStore.getState();
      const projectId = currentProject.project?.id ?? currentProject.canvasProjectId;
      const isLovioaCanvas = typeof window !== 'undefined'
        && window.location.pathname === '/workspace/canvas';

      if (activeRunRef.current) return;
      if (IMAGE_GENERATION_ACTIONS.has(action.id)) {
        const permission = requestCanvasImageGeneration({
          projectId,
          requirementData: currentProject.project?.requirementData,
        });
        if (permission !== true && !(await permission)) return;
      }

      activeRunRef.current = { id: runId, actionId: action.id, nodeIds };
      abortRef.current = controller;
      setRunningActionId(action.id);
      setReconnecting(null);
      persistLastAction(nodeIds, action.id);
      setRuntimeNodeStatus(nodeIds, 'generating', action.label);

      // Mark all target nodes as running
      const entry: NodeProgressEntry = {
        actionLabel: action.label,
        status: 'running',
        progress: { message: undefined, percent: undefined },
      };
      setNodeProgress((prev) => {
        const next = new Map(prev);
        for (const id of nodeIds) {
          next.set(id, entry);
        }
        return next;
      });
      // Let React Flow paint the pending node before opening the SSE request.
      await yieldToCanvasPaint();

      if (isLovioaCanvas) {
        try {
          await runLovioaCanvasAction(
            action,
            selectedNodes,
            controller.signal,
            registerGenerationJob,
            opts,
          );
          setRuntimeNodeStatus(nodeIds, 'completed', 'Lovioa Agent 已完成');
          setNodeProgress((prev) => {
            const next = new Map(prev);
            nodeIds.forEach((id) => {
              next.set(id, {
                actionLabel: action.label,
                status: 'done',
                progress: { message: '完成', percent: 100 },
              });
            });
            return next;
          });
        } catch (error) {
          if (error?.name !== 'AbortError') {
            const message = error?.message || 'Lovioa Agent 执行失败';
            setRuntimeNodeStatus(nodeIds, 'failed', message);
            setNodeProgress((prev) => {
              const next = new Map(prev);
              nodeIds.forEach((id) => {
                next.set(id, {
                  actionLabel: action.label,
                  status: 'error',
                  progress: { message },
                });
              });
              return next;
            });
          }
        } finally {
          activeRunRef.current = null;
          setRunningActionId(null);
          setReconnecting(null);
          abortRef.current = null;
        }
        return;
      }

      let accumulatedContent = '';
      let runFailed = false;
      let terminalReceived = false;
      let failureReported = false;
      let resultImageUrl = '';
      let resultVideoUrl = '';
      let resultAudioUrl = '';
      const nodeUpdates: Record<string, unknown>[] = [];
      const businessActions: Record<string, unknown>[] = [];

      const markRunFailed = (message: string) => {
        runFailed = true;
        if (failureReported) return;
        failureReported = true;
        logger.error('useActionHandler', message);
        setNodeProgress((prev) => {
          const next = new Map(prev);
          for (const id of nodeIds) {
            next.set(id, {
              actionLabel: action.label,
              status: 'error',
              progress: { message },
            });
          }
          return next;
        });
        setRuntimeNodeStatus(nodeIds, 'failed', message);
        useChatStore.getState().addChatMessage({
          id: `action_err_${Date.now()}`,
          role: 'assistant',
          content: message,
          createdAt: Date.now(),
        });
      };

      try {
        const context = {
          script: selectedNodes
            .map((n) =>
              n.data.type === 'shotContainer'
                ? (n.data as any).description
                : '',
            )
            .filter(Boolean)
            .join('\n'),
        };

          const sseBody: Record<string, unknown> = {
            actionId: action.id,
            nodeIds: selectedNodes.map((n) => n.id),
            targetNodeIds: nodeIds,
            nodeData: selectedNodes.map((n) => ({ id: n.id, ...n.data })),
            projectContext: context,
            projectId,
          };
          if (options?.model) {
            sseBody.model = options.model;
          }
          if (options?.resolution) {
            sseBody.resolution = options.resolution;
          }

        await api.sse<ActionChunk>(
          `${COMIC_V2}/actions/generate`,
          sseBody,
          (chunk) => {
            if (activeRunRef.current?.id !== runId || controller.signal.aborted) {
              return;
            }
            if (chunk.jobId) persistLastJobId(nodeIds, chunk.jobId);
            const imageUrl = getChunkImageUrl(chunk);
            const videoUrl = getChunkVideoUrl(chunk);
            const audioUrl = getChunkAudioUrl(chunk);
            if (imageUrl) resultImageUrl = imageUrl;
            if (videoUrl) resultVideoUrl = videoUrl;
            if (audioUrl) resultAudioUrl = audioUrl;
            if (chunk.type === 'token' || chunk.type === 'chunk') {
              accumulatedContent += getChunkContent(chunk);
              opts?.onStreamAction?.(action.id, accumulatedContent);
              // Update node progress message to "生成中..."
              setNodeProgress((prev) => {
                const next = new Map(prev);
                for (const id of nodeIds) {
                  const existing = next.get(id);
                  if (existing && existing.status === 'running') {
                    next.set(id, { ...existing, progress: { message: '生成中...' } });
                  }
                }
                return next;
              });
            } else if (chunk.type === 'done' || chunk.type === 'complete') {
              const terminalStatus = getChunkStatus(chunk);
              if (terminalStatus === 'failed' || terminalStatus === 'error') {
                markRunFailed(getChunkErrorMessage(chunk));
                return;
              }
              if (runFailed || terminalReceived) return;
              const completionError = getActionCompletionError(action.id, {
                imageUrl: resultImageUrl,
                videoUrl: resultVideoUrl,
                audioUrl: resultAudioUrl,
                nodeUpdates,
                businessActions,
              });
              if (completionError) {
                markRunFailed(completionError);
                return;
              }
              terminalReceived = true;
              const finalContent = getChunkContent(chunk);
              if (!accumulatedContent && finalContent) {
                accumulatedContent = finalContent;
              }
              // Clear progress for all target nodes
              setNodeProgress((prev) => {
                const next = new Map(prev);
                for (const id of nodeIds) {
                  next.set(id, { actionLabel: action.label, status: 'done', progress: { message: '完成', percent: 100 } });
                }
                return next;
              });
              // Delay removal so the user sees "done" briefly
              setTimeout(() => {
                setNodeProgress((prev) => {
                  const next = new Map(prev);
                  for (const id of nodeIds) {
                    const entry = next.get(id);
                    if (entry?.status === 'done') {
                      next.delete(id);
                    }
                  }
                  return next;
                });
              }, 1500);
              setRuntimeNodeStatus(nodeIds, 'completed', '生成完成');
              if (TEXT_RESULT_ACTIONS.has(action.id) && accumulatedContent && nodeIds.length > 0) {
                useProjectStore.getState().updateCanvasNodeData(nodeIds[0], {
                  text: accumulatedContent,
                });
              }
              if (accumulatedContent) {
                useChatStore.getState().addChatMessage({
                  id: `action_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  role: 'assistant',
                  content: accumulatedContent,
                  createdAt: Date.now(),
                });
              }
              // If the response contains imageUrl, update the target shot node.
              if (imageUrl && nodeIds.length > 0) {
                applyNodeImageUpdate(nodeIds[0], {
                  ...chunk,
                  data: {
                    ...(chunk.data && typeof chunk.data === 'object' ? chunk.data as Record<string, unknown> : {}),
                    imageUrl,
                  },
                });
              }
            } else if (chunk.type === 'node_update') {
              // Handle node_update events that may contain imageUrl or videoUrl
              if (chunk.data && typeof chunk.data === 'object') {
                nodeUpdates.push(chunk.data as Record<string, unknown>);
              }
              applyNodeUpdate(nodeIds[0] || '', chunk);
            } else if (chunk.type === 'business_action') {
              const action = (chunk as any).action;
              const payload = (chunk as any).payload;
              businessActions.push({
                action,
                payload: payload && typeof payload === 'object' ? payload : {},
              });
              if (action) {
                const applied = applyChatBusinessAction(action, payload || {});
                if (
                  !applied
                  && [
                    'batch_create_shots',
                    'update_canvas_nodes',
                    'update_storyboard',
                  ].includes(action)
                ) {
                  markRunFailed('结构化结果没有明确的落点，未写入画布。');
                }
                opts?.onBusinessAction?.(action, payload || {}, nodeIds);
              }
            // canvas_action is no longer emitted by the backend (replaced by business_action).
            // Kept for backward compatibility in case old SSE streams still reference it.
            // } else if (chunk.type === 'canvas_action') {
            //   const action = (chunk as any).action;
            //   const payload = (chunk as any).payload;
            //   if (action) {
            //     dispatchCanvasAction(action, payload || {});
            //   }
            } else if (chunk.type === 'error') {
              markRunFailed(getChunkErrorMessage(chunk));
            }
          },
          controller.signal,
          (attempt, maxAttempts) => {
            if (activeRunRef.current?.id !== runId || controller.signal.aborted) {
              return;
            }
            setReconnecting({ attempt, maxAttempts });
          },
        );
        if (!terminalReceived && !runFailed) {
          throw new Error('服务未返回完成状态，请重新生成。');
        }
      } catch (err: any) {
        if (activeRunRef.current?.id !== runId) {
          return;
        }

        if (err.name !== 'AbortError' && !runFailed) {
          markRunFailed('当前步骤暂时中断，请重新生成。');
        }
      } finally {
        if (activeRunRef.current?.id === runId) {
          // Clear node progress if still present (for aborted / error fallback)
          setNodeProgress((prev) => {
            const next = new Map(prev);
            for (const id of nodeIds) {
              const entry = next.get(id);
              // Only clear entries that belong to this run (still running or error with no newer run)
              if (entry && entry.status !== 'done') {
                next.delete(id);
              }
            }
            return next;
          });
          activeRunRef.current = null;
          setRunningActionId(null);
          setReconnecting(null);
          abortRef.current = null;
        }
      }
    },
    [opts, registerGenerationJob],
  );

  // ── Batch action handler ──
  // Executes a single-node action sequentially for each selected node,
  // tracking overall progress (e.g. "3/5 已完成").
  const handleBatchAction = useCallback(
    async (
      action: NodeAction,
      selectedNodes: { id: string; data: CanvasNodeData }[],
      options?: { model?: string; resolution?: string },
    ) => {
      if (!action.isBatch || !action.batchActionId) return;

      const singleActionId = action.batchActionId;
      const currentProject = useProjectStore.getState();
      const projectId = currentProject.project?.id ?? currentProject.canvasProjectId;
      const isLovioaCanvas = typeof window !== 'undefined'
        && window.location.pathname === '/workspace/canvas';
      if (isLovioaCanvas) {
        const nodeIds = selectedNodes.map((node) => node.id);
        if (nodeIds.length === 0) return;
        const controller = new AbortController();
        const runId = ++runSequenceRef.current;
        activeRunRef.current = { id: runId, actionId: action.id, nodeIds };
        abortRef.current = controller;
        setRunningActionId(action.id);
        setRuntimeNodeStatus(nodeIds, 'generating', action.label);
        setNodeProgress(() => new Map(nodeIds.map((id) => [id, {
          actionLabel: action.label,
          status: 'running',
          progress: { message: 'Lovioa Agent 执行中...' },
        }])));
        try {
          await runLovioaCanvasAction(
            { ...action, id: singleActionId || action.id },
            selectedNodes,
            controller.signal,
            registerGenerationJob,
            opts,
          );
          setRuntimeNodeStatus(nodeIds, 'completed', 'Lovioa Agent 已完成');
        } catch (error) {
          if (error?.name !== 'AbortError') {
            setRuntimeNodeStatus(nodeIds, 'failed', error?.message || 'Lovioa Agent 执行失败');
          }
        } finally {
          activeRunRef.current = null;
          abortRef.current = null;
          setRunningActionId(null);
          setNodeProgress(new Map());
        }
        return;
      }
      if (IMAGE_GENERATION_ACTIONS.has(singleActionId)) {
        const permission = requestCanvasImageGeneration({
          projectId,
          requirementData: currentProject.project?.requirementData,
        });
        if (permission !== true && !(await permission)) return;
      }
      const total = selectedNodes.length;
      let processed = 0;
      let succeeded = 0;
      let hasError = false;

      const runId = ++runSequenceRef.current;
      const controller = new AbortController();

      activeRunRef.current = { id: runId, actionId: action.id, nodeIds: selectedNodes.map((n) => n.id) };
      abortRef.current = controller;
      setRunningActionId(action.id);
      setReconnecting(null);
      persistLastAction(selectedNodes.map((node) => node.id), singleActionId);
      setBatchProgress({ completed: 0, total });
      setRuntimeNodeStatus(selectedNodes.map((node) => node.id), 'generating', action.label);

      // Mark all target nodes as running initially
      const entry: NodeProgressEntry = {
        actionLabel: action.label,
        status: 'running',
        progress: { message: '等待中...' },
      };
      setNodeProgress((prev) => {
        const next = new Map(prev);
        for (const n of selectedNodes) {
          next.set(n.id, entry);
        }
        return next;
      });
      // Batch targets should be visible before the first provider call starts.
      await yieldToCanvasPaint();

      try {
        for (let i = 0; i < selectedNodes.length; i++) {
          // Check if cancelled or superseded
          if (activeRunRef.current?.id !== runId || controller.signal.aborted) {
            break;
          }

          const node = selectedNodes[i];
          let accumulatedContent = '';
          let nodeFailed = false;
          let terminalReceived = false;
          let failureReported = false;
          let resultImageUrl = '';
          let resultVideoUrl = '';
          let resultAudioUrl = '';
          const nodeUpdates: Record<string, unknown>[] = [];
          const businessActions: Record<string, unknown>[] = [];

          const markNodeFailed = (message: string) => {
            nodeFailed = true;
            if (failureReported) return;
            failureReported = true;
            logger.error('useActionHandler batch', message);
            setNodeProgress((prev) => {
              const next = new Map(prev);
              next.set(node.id, {
                actionLabel: action.label,
                status: 'error',
                progress: { message },
              });
              return next;
            });
            setRuntimeNodeStatus([node.id], 'failed', message);
            hasError = true;
          };

          // Mark current node as actively running
          setNodeProgress((prev) => {
            const next = new Map(prev);
            next.set(node.id, { actionLabel: action.label, status: 'running', progress: { message: '生成中...' } });
            return next;
          });

          const context = {
            script: node.data.type === 'shotContainer'
              ? (node.data as any).description
              : '',
          };

          const sseBody: Record<string, unknown> = {
            actionId: singleActionId,
            nodeIds: [node.id],
            nodeData: [{ id: node.id, ...node.data }],
            targetNodeIds: [node.id],
            projectContext: context,
            projectId: (() => {
              const store = useProjectStore.getState();
              return store.project?.id ?? store.canvasProjectId;
            })(),
          };
          if (options?.model) sseBody.model = options.model;
          if (options?.resolution) sseBody.resolution = options.resolution;

          try {
            await api.sse<ActionChunk>(
              `${COMIC_V2}/actions/generate`,
              sseBody,
              (chunk) => {
                if (activeRunRef.current?.id !== runId || controller.signal.aborted) return;
                if (chunk.jobId) persistLastJobId([node.id], chunk.jobId);
                const imageUrl = getChunkImageUrl(chunk);
                const videoUrl = getChunkVideoUrl(chunk);
                const audioUrl = getChunkAudioUrl(chunk);
                if (imageUrl) resultImageUrl = imageUrl;
                if (videoUrl) resultVideoUrl = videoUrl;
                if (audioUrl) resultAudioUrl = audioUrl;
                if (chunk.type === 'token' || chunk.type === 'chunk') {
                  accumulatedContent += getChunkContent(chunk);
                  opts?.onStreamAction?.(action.id, accumulatedContent);
                } else if (chunk.type === 'business_action') {
                  const act = (chunk as any).action;
                  const payload = (chunk as any).payload;
                  businessActions.push({
                    action: act,
                    payload: payload && typeof payload === 'object' ? payload : {},
                  });
                  if (act) {
                    applyChatBusinessAction(act, payload || {});
                    opts?.onBusinessAction?.(act, payload || {}, [node.id]);
                  }
                // canvas_action is no longer emitted by the backend (replaced by business_action).
                // Kept for backward compatibility in case old SSE streams still reference it.
                // } else if (chunk.type === 'canvas_action') {
                //   const act = (chunk as any).action;
                //   const payload = (chunk as any).payload;
                //   if (act) dispatchCanvasAction(act, payload || {});
                } else if (chunk.type === 'node_update') {
                  // Handle node_update events that may contain imageUrl or videoUrl
                  if (chunk.data && typeof chunk.data === 'object') {
                    nodeUpdates.push(chunk.data as Record<string, unknown>);
                  }
                  applyNodeUpdate(node.id, chunk);
                } else if (chunk.type === 'error') {
                  markNodeFailed(getChunkErrorMessage(chunk));
                } else if (chunk.type === 'done' || chunk.type === 'complete') {
                  const terminalStatus = getChunkStatus(chunk);
                  if (terminalStatus === 'failed' || terminalStatus === 'error') {
                    markNodeFailed(getChunkErrorMessage(chunk));
                    return;
                  }
                  if (!nodeFailed && !terminalReceived) {
                    terminalReceived = true;
                    const completionError = getActionCompletionError(singleActionId, {
                      imageUrl: resultImageUrl,
                      videoUrl: resultVideoUrl,
                      audioUrl: resultAudioUrl,
                      nodeUpdates,
                      businessActions,
                    });
                    if (completionError) {
                      markNodeFailed(completionError);
                    }
                  }
                }
              },
              controller.signal,
              (attempt, maxAttempts) => {
                if (activeRunRef.current?.id !== runId || controller.signal.aborted) return;
                setReconnecting({ attempt, maxAttempts });
              },
            );

            if (nodeFailed) {
              hasError = true;
              processed++;
              setBatchProgress({ completed: processed, total });
              continue;
            }
            if (!terminalReceived) {
              throw new Error('服务未返回完成状态，请重新生成。');
            }

            // Mark current node as done
            processed++;
            succeeded++;
            setBatchProgress({ completed: processed, total });
            setNodeProgress((prev) => {
              const next = new Map(prev);
              next.set(node.id, { actionLabel: action.label, status: 'done', progress: { message: '完成', percent: 100 } });
              return next;
            });

            // Brief display of "done" then clear
            setTimeout(() => {
              setNodeProgress((prev) => {
                const next = new Map(prev);
                const e = next.get(node.id);
                if (e?.status === 'done') next.delete(node.id);
                return next;
              });
            }, 1500);
            setRuntimeNodeStatus([node.id], 'completed', '生成完成');

            if (accumulatedContent) {
              useChatStore.getState().addChatMessage({
                id: `batch_${singleActionId}_${node.id}_${Date.now()}`,
                role: 'assistant',
                content: accumulatedContent,
                createdAt: Date.now(),
              });
            }
          } catch (nodeErr: any) {
            if (nodeErr.name === 'AbortError') break;
            logger.error('useActionHandler batch node', nodeErr);
            setNodeProgress((prev) => {
              const next = new Map(prev);
              next.set(node.id, {
                actionLabel: action.label,
                status: 'error',
                progress: { message: '连接断开' },
              });
              return next;
            });
            setRuntimeNodeStatus([node.id], 'failed', '连接断开');
            hasError = true;
            // Continue with next node even if one fails
            processed++;
            setBatchProgress({ completed: processed, total });
          }
        }

        // Final batch summary message
        const summaryMsg = hasError
          ? `批量操作完成：${succeeded}/${total} 成功，部分节点执行失败`
          : `批量操作完成：${succeeded}/${total} 全部成功`;
        useChatStore.getState().addChatMessage({
          id: `batch_summary_${Date.now()}`,
          role: 'assistant',
          content: summaryMsg,
          createdAt: Date.now(),
        });
      } finally {
        if (activeRunRef.current?.id === runId) {
          // Clean up any remaining running/error entries
          setNodeProgress((prev) => {
            const next = new Map(prev);
            for (const n of selectedNodes) {
              const e = next.get(n.id);
              if (e && e.status !== 'done') next.delete(n.id);
            }
            return next;
          });
          activeRunRef.current = null;
          setRunningActionId(null);
          setReconnecting(null);
          abortRef.current = null;
          // Keep batchProgress visible briefly then clear
          setTimeout(() => setBatchProgress(null), 2000);
        }
      }
    },
    [opts, registerGenerationJob],
  );

  const cancelAction = useCallback(() => {
    const activeRun = activeRunRef.current;
    if (!activeRun) return;

    abortRef.current?.abort();
    if (activeRunRef.current?.id === activeRun.id) {
      // Clear node progress for the cancelled run
      setNodeProgress((prev) => {
        const next = new Map(prev);
        for (const id of activeRun.nodeIds) {
          next.delete(id);
        }
        return next;
      });
      activeRunRef.current = null;
      abortRef.current = null;
      setRunningActionId(null);
      setReconnecting(null);
      setBatchProgress(null);
      setRuntimeNodeStatus(activeRun.nodeIds, 'idle');
    }
  }, []);

  return { handleAction, handleBatchAction, cancelAction, runningActionId, nodeProgress, reconnecting, batchProgress };
}
