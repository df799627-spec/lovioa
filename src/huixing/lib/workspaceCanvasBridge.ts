import type { Edge } from '@xyflow/react';
import type { CanvasNode, RelationMeta } from '../types';
import { defaultNodeData } from '../components/nodes/nodeDefaults';
import {
  findNextAvailableCanvasPosition,
  placeNewCanvasNodes,
} from '../components/canvas/canvasLayout';
import { useProjectStore } from '../store/useProjectStore';
import {
  buildWorkspaceGraph,
  WORKSPACE_CANVAS_STORAGE_KEY,
} from './workspaceCanvasGraph';

type WorkspaceShot = Record<string, any>;
type WorkspaceReferenceAsset = Record<string, any>;
type WorkspaceAgentOutput = Record<string, any>;

const LOCAL_CANVAS_PROJECT_ID = 'lovioa-workspace-canvas';

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function stableToken(value: unknown): string {
  const input = text(value) || 'item';
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${input.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 42)}-${(
    hash >>> 0
  ).toString(36)}`;
}

function canvasStorageKey(projectId = ''): string {
  return projectId
    ? `${WORKSPACE_CANVAS_STORAGE_KEY}:${projectId}`
    : WORKSPACE_CANVAS_STORAGE_KEY;
}

function readLocalGraph(
  projectId: string,
  shots: WorkspaceShot[],
  referenceAssets: WorkspaceReferenceAsset[],
) {
  try {
    const stored = JSON.parse(localStorage.getItem(canvasStorageKey(projectId)) || 'null');
    if (Array.isArray(stored?.nodes) && Array.isArray(stored?.edges)) {
      return {
        nodes: stored.nodes as CanvasNode[],
        edges: stored.edges as Edge[],
        viewport: stored.viewport || null,
      };
    }
  } catch (error) {
    console.error('[workspaceCanvasBridge] 读取本地画布失败:', error);
  }

  const graph = buildWorkspaceGraph({ shots, referenceAssets });
  return { ...graph, viewport: null };
}

function writeLocalGraph(
  projectId: string,
  graph: { nodes: CanvasNode[]; edges: Edge[]; viewport: any },
) {
  try {
    localStorage.setItem(canvasStorageKey(projectId), JSON.stringify(graph));
  } catch (error) {
    console.error('[workspaceCanvasBridge] 保存本地画布失败:', error);
    throw error;
  }
}

function nodeType(node: CanvasNode): string {
  return text(node.data?.type || node.type);
}

function sourceKey(node: CanvasNode): string {
  return text((node.data as Record<string, unknown> | undefined)?.sourceKey);
}

function shotNodeFor(nodes: CanvasNode[], shotId: string): CanvasNode | null {
  return nodes.find((node) => (
    text((node.data as Record<string, unknown> | undefined)?.shotId) === shotId
      && ['shotContainer', 'storyboardTableNode', 'shotNode'].includes(nodeType(node))
  )) || null;
}

function removeLegacyAgentPromptNodes(
  nodes: CanvasNode[],
  edges: Edge[],
): { nodes: CanvasNode[]; edges: Edge[] } {
  const removedIds = new Set(
    nodes
      .filter((node) => {
        if (nodeType(node) !== 'textNode') return false;
        const data = (node.data || {}) as Record<string, unknown>;
        const key = text(data.sourceKey);
        return (
          key.startsWith('workspace-agent-prompt:')
          || key.startsWith('workspace-agent-reference:')
          || text(node.id).startsWith('workspace-agent-prompt-')
          || text(node.id).startsWith('workspace-reference-prompt-')
        );
      })
      .map((node) => node.id),
  );
  if (removedIds.size === 0) return { nodes, edges };
  return {
    nodes: nodes.filter((node) => !removedIds.has(node.id)),
    edges: edges.filter((edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target)),
  };
}

function relationFor(source: CanvasNode, target: CanvasNode): RelationMeta {
  const sourceType = nodeType(source);
  const targetType = nodeType(target);
  if (sourceType === 'storyboardTableNode' && targetType === 'imageNode') {
    return { type: 'derived_from', label: '分镜→生图', strength: 1 };
  }
  if (sourceType === 'storyboardTableNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '分镜→视频', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'imageNode') {
    return { type: 'generated_image', label: '分镜生图', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '分镜生视频', strength: 1 };
  }
  return { type: 'derived_from', label: '分镜关联', strength: 1 };
}

function hasRelation(
  edges: Edge[],
  source: string,
  target: string,
  relationType: string,
): boolean {
  return edges.some((edge) => (
    edge.source === source
      && edge.target === target
      && text((edge.data as any)?.relation?.type || edge.type) === relationType
  ));
}

function addRelation(edges: Edge[], source: CanvasNode, target: CanvasNode): Edge[] {
  if (source.id === target.id) return edges;
  const relation = relationFor(source, target);
  if (hasRelation(edges, source.id, target.id, relation.type)) return edges;
  return [
    ...edges,
    {
      id: `workspace-agent-edge-${stableToken(`${source.id}:${target.id}:${relation.type}`)}`,
      source: source.id,
      target: target.id,
      type: 'relation',
      data: {
        relation: {
          ...relation,
          metadata: {
            generatedBy: 'workspace_agent',
            sourceKey: sourceKey(source),
          },
        },
      },
    } as Edge,
  ];
}

function ensureShotNode(nodes: CanvasNode[], shot: WorkspaceShot): CanvasNode | null {
  const shotId = text(shot?.id);
  if (!shotId) return null;
  const existing = shotNodeFor(nodes, shotId);
  if (existing) return existing;
  const candidateGraph = buildWorkspaceGraph({ shots: [shot] });
  const candidate = candidateGraph.nodes.find((node) => node.id === `workspace-shot-${shotId}`);
  if (!candidate) return null;
  return {
    ...candidate,
    position: findNextAvailableCanvasPosition(nodes, candidate),
  };
}

function upsertCanvasNode(
  nodes: CanvasNode[],
  type: 'imageNode' | 'videoNode' | 'storyboardTableNode',
  data: Record<string, unknown>,
  anchor: CanvasNode | null,
): { nodes: CanvasNode[]; node: CanvasNode; created: boolean } {
  const key = text(data.sourceKey);
  const existing = nodes.find((node) => sourceKey(node) === key);
  const width = Number(data.width) || (type === 'storyboardTableNode' ? 720 : 480);
  const height = Number(data.height) || (type === 'storyboardTableNode' ? 420 : 270);
  const nextData = {
    ...defaultNodeData(type),
    ...data,
    type,
    width,
    height,
  };

  if (existing) {
    const updated = {
      ...existing,
      type,
      data: { ...existing.data, ...nextData },
      width,
      height,
    } as CanvasNode;
    return {
      nodes: nodes.map((node) => (node.id === existing.id ? updated : node)),
      node: updated,
      created: false,
    };
  }

  const created = {
    id: `workspace-agent-${type}-${stableToken(key)}`,
    type,
    position: {
      x: (anchor?.position?.x ?? 120) + Number(anchor?.data?.width || anchor?.width || 400) + 72,
      y: anchor?.position?.y ?? 120,
    },
    data: nextData,
    width,
    height,
  } as CanvasNode;
  created.position = findNextAvailableCanvasPosition(nodes, created);
  return {
    nodes: [...nodes, created],
    node: created,
    created: true,
  };
}

function mergeUnique<T extends Record<string, any>>(items: T[]): T[] {
  const result = new Map<string, T>();
  items.forEach((item) => {
    const id = text(item?.id || item?.key);
    if (id && !result.has(id)) result.set(id, item);
  });
  return [...result.values()];
}

function buildStoryboardRow(
  shot: WorkspaceShot,
  index: number,
  videoOutput?: WorkspaceAgentOutput,
) {
  return {
    id: text(shot.id) || `workspace-agent-row-${index + 1}`,
    shotNo: index + 1,
    chapterIndex: Number(shot.chapterIndex || shot.chapter_index || 0) || undefined,
    duration: text(shot.duration || shot.time),
    description: text(shot.description || shot.action),
    scene: text(shot.scene || String(index + 1).padStart(2, '0')),
    sceneId: text(shot.sceneId || shot.scene_id),
    chapterId: text(shot.chapterId || shot.chapter_id),
    characters: text(shot.characters || shot.characterNames),
    characterIds: Array.isArray(shot.characterIds) ? shot.characterIds : [],
    props: text(shot.props),
    dialogue: text(shot.dialogue),
    narration: text(shot.narration),
    sound: text(shot.sound),
    prompt: text(shot.imagePrompt || shot.prompt || shot.description),
    cameraAngle: text(shot.camera || shot.cameraAngle),
    shotType: text(shot.shotType || shot.shotSize),
    focalLength: text(shot.focalLength),
    motion: text(shot.motion),
    cameraMovement: text(shot.cameraMovement),
    lighting: text(shot.lighting),
    composition: text(shot.composition),
    action: text(shot.action),
    physicsDetail: text(shot.physicsDetail),
    styleConsistency: text(shot.styleConsistency),
    energyLevel: text(shot.energyLevel),
    transition: text(shot.transition),
    imageUrl: text(shot.src || shot.imageUrl),
    videoUrl: text(videoOutput?.src || shot.videoUrl),
    videoPrompt: text(shot.videoPrompt || shot.prompt),
    videoModel: text(videoOutput?.model || shot.videoModel),
    storyboardPrompt: text(shot.storyboardPrompt),
    storyboardStyle: shot.storyboardStyle || null,
    referenceImages: Array.isArray(shot.referenceImages) ? shot.referenceImages : [],
    referenceImageIds: Array.isArray(shot.referenceImageIds) ? shot.referenceImageIds : [],
    inputClips: Array.isArray(shot.inputClips) ? shot.inputClips : [],
  };
}

export async function syncWorkspaceAgentToCanvas({
  shots = [],
  referenceAssets = [],
  agentOutputs = [],
  projectId = '',
}: {
  shots?: WorkspaceShot[];
  referenceAssets?: WorkspaceReferenceAsset[];
  agentOutputs?: WorkspaceAgentOutput[];
  projectId?: string;
} = {}): Promise<{ createdNodeIds: string[]; updatedNodeIds: string[]; edgeCount: number }> {
  const normalizedShots = mergeUnique(shots);
  const normalizedAssets = mergeUnique(referenceAssets);
  const normalizedOutputs = Array.isArray(agentOutputs) ? agentOutputs : [];
  const store = useProjectStore.getState();
  const activeProjectId = text(projectId || store.project?.id || '');
  const useStoreGraph = Boolean(
    store.canvasProjectId
      && (
        store.canvasProjectId === activeProjectId
        || (!activeProjectId && store.canvasProjectId === LOCAL_CANVAS_PROJECT_ID)
      ),
  );
  const currentGraph = useStoreGraph
    ? {
        nodes: store.canvasNodes,
        edges: store.canvasEdges,
        viewport: store.canvasViewport,
      }
    : readLocalGraph(activeProjectId, normalizedShots, normalizedAssets);
  const cleaned = removeLegacyAgentPromptNodes(currentGraph.nodes, currentGraph.edges);
  let nodes = [...cleaned.nodes];
  let edges = [...cleaned.edges];
  const createdNodeIds: string[] = [];
  const updatedNodeIds: string[] = [];

  const groupedShots = new Map<string, WorkspaceShot[]>();
  normalizedShots.forEach((shot) => {
    const groupKey = text(shot.storyboardId) || 'workspace-agent-storyboard';
    groupedShots.set(groupKey, [...(groupedShots.get(groupKey) || []), shot]);
  });

  groupedShots.forEach((groupShots, storyboardId) => {
    const firstShot = groupShots[0];
    let firstShotNode = shotNodeFor(nodes, text(firstShot?.id));
    if (!firstShotNode) {
      firstShotNode = ensureShotNode(nodes, firstShot);
      if (firstShotNode) nodes = [...nodes, firstShotNode];
    }

    const outputForShot = (shot: WorkspaceShot) => normalizedOutputs.find((output) => (
      text(output.shotId) === text(shot.id)
    ));
    const rows = groupShots.map((shot, index) => (
      buildStoryboardRow(shot, index, outputForShot(shot))
    ));
    const tableResult = upsertCanvasNode(nodes, 'storyboardTableNode', {
      source: 'workspace_agent',
      sourceKey: `workspace-agent-storyboard:${storyboardId}`,
      storyboardId,
      title: text(firstShot?.storyboardTitle) || 'AI 分镜列表',
      rows,
      shotIds: groupShots.map((shot) => text(shot.id)).filter(Boolean),
      width: 720,
      height: Math.min(760, Math.max(360, 260 + rows.length * 78)),
      compact: false,
    }, firstShotNode);
    if (tableResult.created) createdNodeIds.push(tableResult.node.id);
    else updatedNodeIds.push(tableResult.node.id);
    nodes = tableResult.nodes;

    groupShots.forEach((shot) => {
      const shotId = text(shot.id);
      if (!shotId) return;
      let shotNode = shotNodeFor(nodes, shotId);
      if (!shotNode) {
        shotNode = ensureShotNode(nodes, shot);
        if (shotNode) nodes = [...nodes, shotNode];
      }
      const output = outputForShot(shot);
      const imageResult = upsertCanvasNode(nodes, 'imageNode', {
        source: 'workspace_agent',
        sourceKey: `workspace-agent-image:${shotId}`,
        shotId,
        storyboardId,
        title: `${text(shot.title) || `镜头 ${text(shot.scene) || shotId}`} · 生图`,
        prompt: text(shot.imagePrompt || shot.prompt || shot.description),
        generationMode: 'storyboard_to_image',
        aspectRatio: text(shot.aspectRatio) || '16:9',
        src: text(shot.imageUrl || shot.imageSrc || shot.src),
        imageUrl: text(shot.imageUrl || shot.imageSrc || shot.src),
        width: 480,
        height: 270,
      }, shotNode);
      if (imageResult.created) createdNodeIds.push(imageResult.node.id);
      else updatedNodeIds.push(imageResult.node.id);
      nodes = imageResult.nodes;

      const videoResult = upsertCanvasNode(nodes, 'videoNode', {
        source: 'workspace_agent',
        sourceKey: `workspace-agent-video:${shotId}`,
        shotId,
        storyboardId,
        title: `${text(shot.title) || `镜头 ${text(shot.scene) || shotId}`} · 视频`,
        prompt: text(shot.videoPrompt || shot.prompt || shot.description),
        videoPrompt: text(shot.videoPrompt || shot.prompt || shot.description),
        generationMode: 'storyboard_to_video',
        aspectRatio: text(shot.aspectRatio) || '16:9',
        src: text(output?.src || shot.videoUrl),
        width: 480,
        height: 270,
      }, shotNode);
      if (videoResult.created) createdNodeIds.push(videoResult.node.id);
      else updatedNodeIds.push(videoResult.node.id);
      nodes = videoResult.nodes;

      edges = addRelation(edges, tableResult.node, imageResult.node);
      edges = addRelation(edges, tableResult.node, videoResult.node);
      if (shotNode) {
        edges = addRelation(edges, shotNode, imageResult.node);
        edges = addRelation(edges, shotNode, videoResult.node);
      }
    });
  });

  normalizedAssets.forEach((asset) => {
    const prompt = text(asset.prompt);
    const assetId = text(asset.id || asset.key);
    if (!prompt || !assetId) return;
    const relatedShot = normalizedShots.find((shot) => (
      (Array.isArray(shot.referenceAssetIds) && shot.referenceAssetIds.map(text).includes(assetId))
        || (Array.isArray(shot.referenceAssetKeys) && shot.referenceAssetKeys.map(text).includes(text(asset.key)))
    ));
    const anchor = relatedShot ? shotNodeFor(nodes, text(relatedShot.id)) : null;
    const imageResult = upsertCanvasNode(nodes, 'imageNode', {
      source: 'workspace_agent',
      sourceKey: `workspace-agent-reference-image:${assetId}`,
      referenceAssetId: assetId,
      referenceAssetKey: text(asset.key),
      title: `${text(asset.name || asset.title) || '参考资产'} · 生图`,
      prompt,
      generationMode: 'text_to_image',
      width: 420,
      height: 250,
    }, anchor);
    if (imageResult.created) createdNodeIds.push(imageResult.node.id);
    else updatedNodeIds.push(imageResult.node.id);
    nodes = imageResult.nodes;
    if (relatedShot) {
      const shotNode = shotNodeFor(nodes, text(relatedShot.id));
      if (shotNode) edges = addRelation(edges, shotNode, imageResult.node);
    }
  });

  nodes = placeNewCanvasNodes(nodes, createdNodeIds, edges);
  const graph = { nodes, edges, viewport: currentGraph.viewport };
  if (useStoreGraph) {
    store.setCanvasState(nodes, edges, currentGraph.viewport, store.canvasProjectId, 'none');
    store.syncCanvasRelations({ persist: false, pushHistory: false });
    await store.persistCanvasState();
  } else {
    writeLocalGraph(activeProjectId, graph);
  }
  return { createdNodeIds, updatedNodeIds, edgeCount: edges.length };
}
