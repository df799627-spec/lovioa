import api from '../api/client';
import { DEFAULT_AGENT_ID } from '../../config/agents';
import { getAgentSteps } from '../../utils/agentArtifacts';
import type { CanvasNode, CanvasNodeData } from '../types';

type AgentJob = Record<string, unknown> & { id: string };
type CanvasStore = {
  project?: { id?: string; requirementData?: string } | null;
  canvasNodes: CanvasNode[];
  canvasEdges: Array<{
    id: string;
    source: string;
    target: string;
    type?: string;
    data?: any;
  }>;
  canvasProjectId?: string | null;
  updateCanvasNodeData: (
    nodeId: string,
    updates: Record<string, unknown>,
    options?: { persist?: boolean },
  ) => void;
  persistCanvasState: () => Promise<void> | void;
};

type CanvasActionOptions = {
  actionId?: string;
  actionLabel?: string;
  prompt: string;
  targetNodes: CanvasNode[];
  generationOptions?: Record<string, unknown>;
  toolValues?: Record<string, unknown>;
  signal?: AbortSignal;
  registerGenerationJob?: (job: Record<string, unknown>) => void;
  onText?: (text: string) => void;
  onStep?: (step: Record<string, unknown>) => void;
};

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function nodeType(node: CanvasNode): string {
  return String(node.type || node.data?.type || '').trim();
}

function nodeShotId(node: CanvasNode): string {
  return cleanText(node.data?.shotId || node.data?.shot_id);
}

function nodeImageUrl(node: CanvasNode): string {
  return cleanText(
    node.data?.src
      || node.data?.imageUrl
      || node.data?.url
      || node.data?.storyboardUrl,
  );
}

function selectedNodeIds(nodes: CanvasNode[], targets: CanvasNode[]): string[] {
  const targetIds = new Set(targets.map((node) => node.id));
  return nodes.filter((node) => node.selected || targetIds.has(node.id)).map((node) => node.id);
}

function buildStoryboardShots(nodes: CanvasNode[]) {
  return nodes
    .filter((node) => ['shotContainer', 'shotNode'].includes(nodeType(node)))
    .map((node, index) => {
      const data = node.data || {};
      return {
        id: nodeShotId(node) || node.id,
        nodeId: node.id,
        storyboardId: cleanText(data.storyboardId),
        scene: cleanText(data.scene) || String(index + 1).padStart(2, '0'),
        title: cleanText(data.title) || `镜头 ${String(index + 1).padStart(2, '0')}`,
        description: cleanText(data.description),
        action: cleanText(data.action),
        prompt: cleanText(data.prompt),
        shotSize: cleanText(data.shotSize),
        camera: cleanText(data.camera || data.cameraAngle),
        dialogue: cleanText(data.dialogue),
        storyboardStyle: data.storyboardStyle || data.stylePrompt || null,
        referenceImages: Array.isArray(data.referenceImages) ? data.referenceImages : [],
        referenceAssetKeys: Array.isArray(data.referenceAssetKeys) ? data.referenceAssetKeys : [],
        referenceAssetIds: Array.isArray(data.referenceAssetIds) ? data.referenceAssetIds : [],
        ...(nodeImageUrl(node) ? { src: nodeImageUrl(node), referenceImageUrl: nodeImageUrl(node) } : {}),
      };
    });
}

function buildReferenceAssets(nodes: CanvasNode[]) {
  return nodes
    .map((node) => {
      const data = node.data || {};
      const id = cleanText(data.referenceAssetId);
      const prompt = cleanText(data.referenceAssetPrompt || data.prompt);
      if (!id || !prompt) return null;
      return {
        id,
        key: cleanText(data.referenceAssetKey),
        type: cleanText(data.category || data.referenceAssetType) || 'reference',
        name: cleanText(data.referenceAssetName || data.title),
        description: cleanText(data.description),
        prompt,
        negativePrompt: cleanText(data.negativePrompt),
      };
    })
    .filter(Boolean);
}

export function buildLovioaCanvasContext(
  targetNodes: CanvasNode[] = [],
  store: CanvasStore,
) {
  const nodes = Array.isArray(store.canvasNodes) ? store.canvasNodes : [];
  const edges = Array.isArray(store.canvasEdges) ? store.canvasEdges : [];
  const storyboardShots = buildStoryboardShots(nodes);
  const images = nodes
    .filter((node) => nodeType(node) === 'imageNode')
    .map((node, index) => {
      const src = nodeImageUrl(node);
      if (!src) return null;
      return {
        id: cleanText(node.data?.imageId) || node.id,
        nodeId: node.id,
        index,
        title: cleanText(node.data?.title) || `画布图片 ${index + 1}`,
        meta: cleanText(node.data?.description || node.data?.meta),
        category: cleanText(node.data?.category),
        src,
        url: src,
        storyboardShotId: nodeShotId(node),
      };
    })
    .filter(Boolean);
  const target = targetNodes[0] || nodes.find((node) => node.selected) || null;
  const targetData = target?.data || {};
  const selectedShot = storyboardShots.find((shot) => (
    shot.nodeId === target?.id
      || (nodeShotId(target) && shot.id === nodeShotId(target))
  )) || null;
  const styleNode = nodes.find((node) => {
    const data = node.data || {};
    return cleanText(data.style || data.storyboardStyle || data.styleLock);
  });
  const styleData = styleNode?.data || {};

  return {
    surface: 'canvas',
    taskId: `canvas-node-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    selectedNodeIds: selectedNodeIds(nodes, targetNodes),
    targetNodeId: target?.id || '',
    targetNodeType: target ? nodeType(target) : '',
    targetNode: target
      ? {
          id: target.id,
          type: nodeType(target),
          data: target.data,
        }
      : null,
    activeShot: selectedShot,
    activeShotId: selectedShot?.id || '',
    storyboardShots,
    referenceAssets: buildReferenceAssets(nodes),
    images,
    promptReferenceImages: images,
    promptReferenceImageUrls: images.map((image) => image.url),
    activeStyle: cleanText(
      styleData.style
        || styleData.storyboardStyle
        || styleData.styleLock
        || selectedShot?.storyboardStyle,
    ),
    styleId: cleanText(styleData.styleId),
    styleLock: cleanText(styleData.styleLock),
    canvas: {
      nodes: nodes.map((node) => ({
        id: node.id,
        type: nodeType(node),
        selected: Boolean(node.selected),
        position: node.position,
        data: node.data,
      })),
      edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        relation: edge.data?.relation || null,
      })),
    },
    targetPrompt: cleanText(targetData.prompt || targetData.description || targetData.text),
  };
}

export function isLovioaCanvasRoute(): boolean {
  return typeof window !== 'undefined' && window.location.pathname === '/workspace/canvas';
}

export function collectLovioaAgentJobs(response: unknown): AgentJob[] {
  return getAgentSteps(response)
    .map((step) => {
      const result = step?.result as Record<string, unknown> | undefined;
      if (!result) return null;
      if (result.type === 'image_job') {
        return (result.job || result.imageJob) as AgentJob | undefined;
      }
      if (result.type === 'video_job') {
        const job = (result.job || result.videoJob) as AgentJob | undefined;
        return job ? { ...job, mode: job.mode || 'video' } : null;
      }
      return null;
    })
    .filter((job): job is AgentJob => Boolean(job?.id));
}

function registerJob(job: AgentJob, registerGenerationJob?: (job: Record<string, unknown>) => void): void {
  const payload = { ...job, sourceChannel: 'agent' };
  if (registerGenerationJob) {
    registerGenerationJob(payload);
  } else if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lovioa:registerGenerationJob', {
      detail: { job: payload },
    }));
  }
}

function resourceMatchesNode(resourceId: unknown, node: CanvasNode): boolean {
  const value = cleanText(resourceId);
  return Boolean(value) && (
    value === node.id
      || value === nodeShotId(node)
      || value === cleanText(node.data?.rowId)
  );
}

function patchNodeFromRequest(node: CanvasNode, patch: Record<string, unknown>): Record<string, unknown> {
  const next = { ...patch };
  if (next.camera !== undefined && next.cameraAngle === undefined) next.cameraAngle = next.camera;
  if (next.text === undefined && nodeType(node) === 'textNode' && next.content !== undefined) {
    next.text = next.content;
  }
  delete next.id;
  delete next.nodeId;
  delete next.node_id;
  delete next.resourceType;
  delete next.resourceId;
  return next;
}

function applyLovioaCanvasResults(
  response: unknown,
  targetNodes: CanvasNode[],
  store: CanvasStore,
  registerGenerationJob?: (job: Record<string, unknown>) => void,
) {
  const jobs = collectLovioaAgentJobs(response);
  const targetIds = new Set(targetNodes.map((node) => node.id));
  const updates: Array<{ nodeId: string; patch: Record<string, unknown> }> = [];

  jobs.forEach((job) => {
    registerJob(job, registerGenerationJob);
    targetNodes.forEach((node) => {
      store.updateCanvasNodeData(node.id, {
        lastJobId: job.id,
        status: job.status || 'queued',
        statusMessage: '已加入 Lovioa 生成队列',
        generationType: job.mode || (job.videoJob ? 'video' : 'image'),
      }, { persist: false });
    });
  });

  getAgentSteps(response)
    .flatMap((step) => {
      const result = step?.result as Record<string, unknown> | undefined;
      if (!result || result.type !== 'update_request') return [];
      return Array.isArray(result.requests) ? result.requests : [result];
    })
    .filter((request) => request && typeof request === 'object')
    .forEach((request) => {
      const record = request as Record<string, unknown>;
      const patch = record.patch;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      const target = store.canvasNodes.find((node) => (
        resourceMatchesNode(record.resourceId, node)
          || (targetIds.has(node.id) && record.resourceType === 'canvas_node')
      ));
      if (!target) return;
      updates.push({
        nodeId: target.id,
        patch: patchNodeFromRequest(target, patch as Record<string, unknown>),
      });
    });

  updates.forEach(({ nodeId, patch }) => {
    if (Object.keys(patch).length > 0) {
      store.updateCanvasNodeData(nodeId, patch as CanvasNodeData, { persist: false });
    }
  });

  if (jobs.length > 0 || updates.length > 0) {
    void store.persistCanvasState();
  }
  return { jobs, updates };
}

export async function runLovioaCanvasNodeAction({
  actionId = 'canvas_action',
  actionLabel = actionId,
  prompt,
  targetNodes,
  generationOptions = {},
  toolValues = {},
  signal,
  registerGenerationJob,
  onText,
  onStep,
  store,
}: CanvasActionOptions & { store?: CanvasStore }) {
  if (!isLovioaCanvasRoute()) {
    throw new Error('Lovioa 画布适配器只能在 /workspace/canvas 使用。');
  }
  if (!store) throw new Error('画布 Agent 缺少当前画布状态。');
  const projectId = cleanText(store.project?.id || store.canvasProjectId);
  if (!projectId) throw new Error('当前项目不存在，无法执行画布 Agent 动作。');
  if (!targetNodes.length) throw new Error('没有找到要操作的画布节点。');

  const targetNodeSummary = targetNodes
    .map((node) => `节点 ${node.id}（${nodeType(node)}）：${JSON.stringify(node.data)}`)
    .join('\n');
  const selectedModel = cleanText(generationOptions.model);
  const targetType = nodeType(targetNodes[0]);
  const response = await api.runAgentStream({
    agentId: DEFAULT_AGENT_ID,
    prompt: [
      `请在 Lovioa 画布中执行“${actionLabel}”（动作标识：${actionId}）。`,
      '只处理目标节点，保持其他节点不变。',
      '如果需要生成图片或视频，必须使用真实生成工具提交任务，并让返回结果带上任务。',
      '如果是修改已有分镜或节点内容，必须执行真实更新并返回 update_request。',
      '不要只给建议，不要只输出解释。',
      prompt,
      targetNodeSummary,
    ].filter(Boolean).join('\n'),
    maxSteps: 10000,
    context: {
      ...buildLovioaCanvasContext(targetNodes, store),
      projectId,
      actionId,
      actionLabel,
      ...(targetType === 'imageNode' || targetType === 'shotNode'
        ? { imageModel: selectedModel }
        : {}),
      ...(targetType === 'videoNode'
        ? { videoModel: selectedModel }
        : {}),
      generationOptions,
      toolValues,
      targetNodeIds: targetNodes.map((node) => node.id),
    },
  }, {
    onText: (event) => onText?.(cleanText(event?.text)),
    onStep: (step) => onStep?.(step as Record<string, unknown>),
  }, { signal });

  const result = applyLovioaCanvasResults(response, targetNodes, store, registerGenerationJob);
  return { response, ...result };
}

export async function runLovioaCanvasTextSuggestion({
  actionId,
  actionLabel,
  currentText,
  nodeId,
  store,
  signal,
}: {
  actionId: string;
  actionLabel: string;
  currentText: string;
  nodeId: string;
  store: CanvasStore;
  signal?: AbortSignal;
}): Promise<string> {
  if (!isLovioaCanvasRoute()) {
    throw new Error('画布文本助手只能在 /workspace/canvas 使用。');
  }
  const targetNode = store.canvasNodes.find((node) => node.id === nodeId);
  if (!targetNode) throw new Error('找不到当前文本节点。');

  let streamedText = '';
  const response = await api.runAgentStream({
    agentId: DEFAULT_AGENT_ID,
    prompt: [
      `请对当前文本节点执行“${actionLabel}”（动作标识：${actionId}）。`,
      '只返回可以直接替换原文本的最终内容，不要解释过程，不要输出 Markdown 包装。',
      `当前文本：${currentText}`,
    ].join('\n'),
    maxSteps: 10000,
    context: {
      ...buildLovioaCanvasContext([targetNode], store),
      actionId,
      actionLabel,
    },
  }, {
    onText: (event) => {
      const text = cleanText(event?.text);
      if (text) streamedText = text;
    },
  }, { signal });

  const result = response && typeof response === 'object'
    ? response as Record<string, unknown>
    : {};
  const finalText = streamedText
    || cleanText(result.message)
    || cleanText(result.text);
  if (!finalText) throw new Error('文本助手没有返回可用内容。');
  return finalText;
}
