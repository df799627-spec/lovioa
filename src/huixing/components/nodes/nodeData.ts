import type { CanvasComposerState, CanvasInputClip, CanvasNode, CanvasNodeType } from '../../types';
import { genId, useProjectStore } from '../../store/useProjectStore';
import {
  buildNewNode,
  createDefaultEdge,
  getConnectionRelation,
} from '../canvas/connectHelpers';
import { inheritNodeInputs } from '../canvas/nodeInputInheritance';
import {
  wrapCanvasBatchInFrame,
} from '../../lib/canvasFrame';
import { CANVAS_FRAMES_ENABLED } from '../../lib/canvasFeatures';
import {
  resolveStoryboardReferenceBinding,
} from '../../utils/storyboardTableAssetMatch';

export const CANVAS_ASPECT_RATIOS = [
  'adaptive',
  '1:1', '1:2', '2:1', '9:16', '16:9',
  '3:4', '4:3', '3:2', '2:3', '5:4',
  '4:5', '21:9', '9:21',
] as const;

export type CanvasAspectRatio = (typeof CANVAS_ASPECT_RATIOS)[number];

export function aspectRatioToNumber(value: string | undefined, fallback = 16 / 9): number {
  const [width, height] = String(value ?? '').split(':').map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return fallback;
  }
  return width / height;
}

export function resolveCanvasAspectRatio(
  aspectRatio?: string,
  spec?: string,
  fallback: CanvasAspectRatio = '16:9',
): CanvasAspectRatio {
  const candidate = String(aspectRatio || parseComposerSpec(spec).ratio || '').trim().toLowerCase();
  return /^\d{1,2}:\d{1,2}$/.test(candidate) || candidate === 'adaptive'
    ? candidate as CanvasAspectRatio
    : fallback;
}

export function resolveCanvasFrame(
  width: number | undefined,
  aspectRatio?: string,
  spec?: string,
): { width: number; height: number; aspectRatio: CanvasAspectRatio } {
  const resolvedAspectRatio = resolveCanvasAspectRatio(aspectRatio, spec);
  const frameWidth = Math.max(160, Number(width) || 480);
  return {
    width: frameWidth,
    height: Math.max(90, Math.round(frameWidth / aspectRatioToNumber(resolvedAspectRatio))),
    aspectRatio: resolvedAspectRatio,
  };
}

/** Update one node and persist it without coupling leaf nodes to store internals. */
export function persistCanvasNodeData(nodeId: string, updates: Record<string, unknown>): void {
  const store = useProjectStore.getState();
  const nodes: CanvasNode[] = store.canvasNodes.map((node) =>
    node.id === nodeId
      ? { ...node, data: { ...node.data, ...updates } }
      : node,
  );

  if (nodes.every((node, index) => node === store.canvasNodes[index])) return;
  store.pushState();
  store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
  void store.persistCanvasState();
}

export function openCanvasLibrary(
  tab: '项目素材' | '资源库',
  tag?: string,
  nodeId?: string,
): void {
  const store = useProjectStore.getState();
  store.setLeftPanelTab(tab);
  store.setLeftPanelCollapsed(false);
  window.dispatchEvent(
    new CustomEvent('canvas:openLeftPanel', {
      detail: { tab, tag, nodeId },
    }),
  );
}

export function parseComposerSpec(spec?: string): Partial<Record<'quality' | 'resolution' | 'ratio' | 'count' | 'duration', string>> {
  if (!spec) return {};
  const quality = ['低画质', '标准画质', '高画质'].find((value) => spec.includes(value));
  const resolution = spec.match(/\b(?:\d{3,4}P|[1-4]K)\b/i)?.[0];
  const ratio = spec.match(/\b(?:\d+:\d+|adaptive)\b/i)?.[0];
  const count = spec.match(/\b\d+(?=张|个)\b/)?.[0];
  const duration = spec.match(/\b\d+s\b/)?.[0];
  return {
    ...(quality ? { quality } : {}),
    ...(resolution ? { resolution } : {}),
    ...(ratio ? { ratio } : {}),
    ...(count ? { count } : {}),
    ...(duration ? { duration } : {}),
  };
}

/** Merge dialog selections back into the compact spec persisted on a node. */
export function mergeComposerSpec(
  currentSpec: string | undefined,
  updates: Record<string, string>,
): string {
  let result = currentSpec || '';
  const replacements: Array<[string, RegExp]> = [
    ['quality', /低画质|标准画质|高画质/],
    ['ratio', /\b(?:\d+:\d+|adaptive)\b/i],
    ['resolution', /\b(?:\d{3,4}P|[1-4]K)\b/i],
    ['duration', /\b\d+s\b/],
  ];

  for (const [key, pattern] of replacements) {
    const value = updates[key];
    if (!value) continue;
    result = pattern.test(result) ? result.replace(pattern, value) : `${result} · ${value}`;
  }

  if (updates.count) {
    const suffix = result.includes('个') ? '个' : '张';
    result = /\b\d+(?=张|个)\b/.test(result)
      ? result.replace(/\b\d+(?=张|个)\b/, updates.count)
      : `${result} · ${updates.count}${suffix}`;
  }

  return result.replace(/^ · | · $/g, '');
}

/** Keep legacy generation fields aligned when an upstream clip is removed. */
export function composerInputClipUpdates(clips: CanvasInputClip[]): Partial<CanvasComposerState> {
  const imageUrls = clips
    .filter((clip) => (clip.kind === 'image' || clip.kind === 'shot') && clip.url)
    .map((clip) => clip.url as string);
  const videoUrls = clips
    .filter((clip) => clip.kind === 'video' && clip.url)
    .map((clip) => clip.url as string);
  const audioUrls = clips
    .filter((clip) => clip.kind === 'audio' && clip.url)
    .map((clip) => clip.url as string);
  const assetIds = clips
    .flatMap((clip) => clip.assetIds || [])
    .filter((value, index, list) => list.indexOf(value) === index);
  const sourceNodeIds = clips.map((clip) => clip.id);

  return {
    inputClips: clips,
    sourceNodeIds,
    inputNodeIds: sourceNodeIds,
    sourceNodeTypes: [...new Set(clips.map((clip) => clip.nodeType))],
    referenceImages: imageUrls.length > 0 ? imageUrls : undefined,
    referenceImageUrl: imageUrls[0],
    referenceUrl: imageUrls[0],
    referenceImageIds: assetIds.length > 0 ? assetIds : undefined,
    referenceAssetIds: assetIds.length > 0 ? assetIds : undefined,
    referenceVideoUrl: videoUrls[0],
    audioUrl: audioUrls[0],
    referenceAudioUrl: audioUrls[0],
  };
}

/**
 * Put a generated artifact next to its source instead of overwriting a node
 * whose data shape cannot render that artifact.
 */
type DerivedCanvasTargetType = Exclude<
  CanvasNodeType,
  'shotContainer' | 'shotNode' | 'chapterNode'
>;

export interface DerivedCanvasNodeRequest {
  sourceNodeId: string | string[];
  targetType: DerivedCanvasTargetType;
  updates: Record<string, unknown>;
  positionOffset?: { x?: number; y?: number };
}

function buildDerivedCanvasNode(
  canvasNodes: CanvasNode[],
  request: DerivedCanvasNodeRequest,
): { node: CanvasNode; sources: CanvasNode[] } | null {
  const { sourceNodeId, targetType, updates, positionOffset } = request;
  const sourceIds = Array.isArray(sourceNodeId) ? sourceNodeId : [sourceNodeId];
  const sources = sourceIds
    .map((id) => canvasNodes.find((node) => node.id === id))
    .filter((node): node is CanvasNode => Boolean(node));
  const source = sources[0];
  if (!source || sources.length === 0) return null;

  const sourceData = source.data as Record<string, unknown>;
  const sourceWidth = Number(sourceData.width ?? 240) || 240;
  const sourceHeight = Number(sourceData.height ?? 180) || 180;
  const inherited = inheritNodeInputs(sources, targetType);
  const sourcePrompt = String(
    sourceData.prompt
      ?? sourceData.text
      ?? sourceData.description
      ?? sourceData.content
      ?? '',
  ).trim();
  const targetDefaults: Record<string, unknown> = {
    ...inherited,
    source: String(updates.source ?? 'derived_canvas_nodes'),
    prompt: String(inherited.prompt ?? sourcePrompt).trim(),
    ...updates,
  };

  if (targetType === 'videoNode') {
    targetDefaults.src = String(updates.videoUrl ?? updates.src ?? '');
    targetDefaults.width = 480;
    targetDefaults.height = 270;
    targetDefaults.aspectRatio = String(
      updates.aspectRatio
        ?? inherited.aspectRatio
        ?? '16:9',
    );
  } else if (targetType === 'audioNode') {
    targetDefaults.src = String(updates.audioUrl ?? updates.src ?? '');
    targetDefaults.width = 320;
    targetDefaults.height = 220;
  } else if (targetType === 'imageNode') {
    targetDefaults.src = String(updates.imageUrl ?? updates.src ?? '');
    targetDefaults.width = 480;
    targetDefaults.height = 270;
    targetDefaults.aspectRatio = '16:9';
  } else if (targetType === 'textNode') {
    const text = String(updates.text ?? updates.prompt ?? '').trim();
    targetDefaults.text = text;
    targetDefaults.fontSize = 16;
    targetDefaults.width = 280;
    targetDefaults.height = 160;
  } else if (targetType === 'storyboardTableNode') {
    targetDefaults.title = String(
      updates.title
        ?? sourceData.title
        ?? sourceData.chapterTitle
        ?? '新分镜脚本',
    );
    targetDefaults.rows = Array.isArray(updates.rows)
      ? updates.rows
      : Array.isArray(inherited.rows)
        ? inherited.rows
        : [];
    targetDefaults.width = 480;
    targetDefaults.height = 270;
    targetDefaults.aspectRatio = '16:9';
    targetDefaults.compact = true;
  }

  const position = {
    x: source.position.x
      + sourceWidth
      + 48
      + Number(positionOffset?.x ?? 0),
    y: source.position.y
      + Math.max(0, (sourceHeight - Number(targetDefaults.height)) / 2)
      + Number(positionOffset?.y ?? 0),
  };
  const newNode = buildNewNode(targetType, position, targetDefaults) as CanvasNode;
  if (source.parentId) {
    // Deliberately no `extent: 'parent'`. Frame children must be able to move
    // past the frame border; the frame grows to follow them (see
    // expandCanvasFramesForDraggedNodes). Pinning the extent would fight that
    // behaviour and freeze the child inside the frame.
    newNode.parentId = source.parentId;
  }
  return { node: newNode, sources };
}

export function createDerivedCanvasNodes(
  requests: DerivedCanvasNodeRequest[],
): string[] {
  const store = useProjectStore.getState();
  if (requests.length === 0) return [];

  const newNodes: CanvasNode[] = [];
  const newEdges = [];
  const sourceNodes = new Map<string, CanvasNode>();
  for (const request of requests) {
    const result = buildDerivedCanvasNode(store.canvasNodes, request);
    if (!result) continue;
    for (const source of result.sources) {
      sourceNodes.set(source.id, source);
    }
    newNodes.push({ ...result.node, selected: true });
    newEdges.push(
      ...result.sources.map((sourceNode) => createDefaultEdge(
        sourceNode.id,
        result.node.id,
        getConnectionRelation(sourceNode.data?.type ?? sourceNode.type, request.targetType),
      )),
    );
  }
  if (newNodes.length === 0) return [];

  const graphNodes = wrapCanvasBatchInFrame(
    [...store.canvasNodes, ...newNodes],
    newNodes.map((node) => node.id),
    [...sourceNodes.keys()],
    {
      id: genId().replace(/^id_/, 'frame_derived_'),
      title: `${newNodes[0].data?.type === 'videoNode' ? '分镜视频' : '批量生成'} · 转换批次`,
      frameKey: `derived:${[...sourceNodes.keys()].sort().join(',')}:${newNodes[0].data?.type ?? newNodes[0].type}`,
      chapterId: String(
        (sourceNodes.values().next().value?.data as Record<string, unknown> | undefined)?.chapterId ?? '',
      ),
      source: 'derived_canvas_nodes',
      enabled: CANVAS_FRAMES_ENABLED,
    },
  );
  store.pushState();
  store.setCanvasState(
    graphNodes.map((node) => node.selected ? { ...node, selected: true } : { ...node, selected: false }),
    [
      ...store.canvasEdges,
      ...newEdges,
    ],
    store.canvasViewport,
    store.canvasProjectId,
  );
  void store.persistCanvasState();
  for (const node of newNodes) {
    // The node is only queued here. The action handler marks it as generating
    // immediately before its own SSE request starts; using `generating` now
    // would make the storyboard video loop skip every freshly created node.
    store.setNodeStatus(node.id, 'pending', '等待逐镜生成');
  }
  return newNodes.map((node) => node.id);
}

export function createDerivedCanvasNode(
  sourceNodeId: string | string[],
  targetType: DerivedCanvasTargetType,
  updates: Record<string, unknown>,
): string | null {
  return createDerivedCanvasNodes([{
    sourceNodeId,
    targetType,
    updates,
  }])[0] ?? null;
}

/**
 * Create one video node for every row in a storyboard table.
 *
 * The row id is persisted on the output node so repeated toolbar clicks are
 * idempotent and generation can be resumed for only incomplete outputs.
 */
export function createStoryboardVideoNodes(tableNodeId: string): string[] {
  const store = useProjectStore.getState();
  const tableNode = store.canvasNodes.find(
    (node) => node.id === tableNodeId
      && String((node.data as Record<string, unknown> | undefined)?.type ?? node.type)
        === 'storyboardTableNode',
  );
  if (!tableNode) return [];

  const tableData = tableNode.data as Record<string, unknown>;
  const tableInputClips = Array.isArray(tableData.inputClips)
    ? tableData.inputClips.filter((clip): clip is Record<string, unknown> => (
      Boolean(clip && typeof clip === 'object')
    ))
    : [];
  const rows = Array.isArray(tableData.rows)
    ? tableData.rows.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
    : [];
  if (rows.length === 0) return [];
  const uncomposedRow = rows.find((row) => (
    String(row.promptComposition ?? '').trim() !== 'llm'
      || String(row.videoPromptComposition ?? '').trim() !== 'llm'
      || !String(row.videoPrompt ?? '').trim()
  ));
  if (uncomposedRow) {
    throw new Error(`镜头 ${uncomposedRow.shotNo ?? '未知'} 尚未完成大模型提示词合成，不能创建视频节点`);
  }

  const getRowId = (row: Record<string, unknown>, index: number): string => {
    const candidate = [
      row.id,
      row.shotId,
      row.shot_id,
      row.shotNo,
      row.prompt,
      row.description,
    ]
      .map((value) => String(value ?? '').trim())
      .find(Boolean);
    return candidate || `row_${index}`;
  };
  const rowKey = (rowId: string) => `${tableNodeId}:${rowId}`;
  const existingNodesByRowId = new Map<string, CanvasNode>();
  // Reconcile by the persisted table + row identity first. Edges are a
  // useful legacy fallback, but they are not durable enough to be the only
  // source of truth after canvas persistence or frame regrouping.
  for (const node of store.canvasNodes) {
    if (String(node.data?.type ?? node.type) !== 'videoNode') continue;
    const data = node.data as Record<string, unknown>;
    const sourceTableId = String(data.storyboardTableId ?? '').trim();
    const rowId = String(data.rowId ?? '').trim();
    if (sourceTableId === tableNodeId && rowId) {
      existingNodesByRowId.set(rowKey(rowId), node);
    }
  }
  for (const edge of store.canvasEdges) {
    if (edge.source !== tableNodeId) continue;
    const relationType = String(
      (edge.data as Record<string, unknown> | undefined)?.relation
        && ((edge.data as Record<string, unknown>).relation as Record<string, unknown>).type
        || '',
    );
    if (!['generated_video', 'derived_from'].includes(relationType)) continue;
    const target = store.canvasNodes.find((node) => node.id === edge.target);
    if (!target || String(target.data?.type ?? target.type) !== 'videoNode') continue;
    const rowId = String((target.data as Record<string, unknown> | undefined)?.rowId ?? '').trim();
    if (rowId && !existingNodesByRowId.has(rowKey(rowId))) {
      existingNodesByRowId.set(rowKey(rowId), target);
    }
  }

  const existingNodeIds: string[] = [];
  const requests: DerivedCanvasNodeRequest[] = [];
  const rowIds = rows.map(getRowId);
  if (new Set(rowIds).size !== rowIds.length) {
    throw new Error('分镜表存在重复镜头标识，无法安全创建一对一视频节点');
  }
  rows.forEach((row, index) => {
    const rowId = getRowId(row, index);
    const existingNode = existingNodesByRowId.get(rowKey(rowId));
    const referenceBinding = resolveStoryboardReferenceBinding(
      row,
      store.assets,
      store.characterLibrary,
      store.sceneLibrary,
    );
    const inputClips = [
      ...tableInputClips,
      ...referenceBinding.inputClips,
    ].filter((clip, clipIndex, list) => (
      list.findIndex((candidate) => candidate.id === clip.id) === clipIndex
    ));
    const referenceImages = referenceBinding.referenceImages;
    const rowVideoPrompt = String(row.videoPrompt ?? '').trim();
    const storyboardVideoFields: Record<string, unknown> = {
      description: String(row.description ?? '').trim(),
      scene: row.scene ?? '',
      characters: row.characters ?? '',
      props: row.props ?? '',
      action: row.action ?? '',
      animationChain: row.animationChain ?? '',
      physicsDetail: row.physicsDetail ?? '',
      shotType: row.shotType ?? '',
      focalLength: row.focalLength ?? '',
      motion: row.motion ?? row.cameraMovement ?? '',
      cameraMovement: row.cameraMovement ?? row.motion ?? '',
      camera: row.camera ?? row.cameraAngle ?? '',
      cameraAngle: row.cameraAngle ?? '',
      composition: row.composition ?? '',
      lighting: row.lighting ?? '',
      dialogue: row.dialogue ?? '',
      dialogueLines: row.dialogueLines ?? [],
      narration: row.narration ?? '',
      sound: row.sound ?? '',
      styleConsistency: row.styleConsistency ?? '',
      energyLevel: row.energyLevel ?? '',
      transition: row.transition ?? '',
      referenceImages: referenceBinding.referenceImages,
      referenceImageUrl: referenceBinding.referenceImages[0] ?? '',
      referenceImageIds: referenceBinding.referenceImageIds,
      referenceAssetIds: referenceBinding.referenceImageIds,
      referenceSources: referenceBinding.referenceSources,
      inputClips,
      characterIds: referenceBinding.characterIds,
      characterStageIds: referenceBinding.characterStageIds,
      sceneId: referenceBinding.sceneId,
      promptComposition: 'llm',
      videoPromptComposition: 'llm',
    };
    if (existingNode) {
      existingNodeIds.push(existingNode.id);
      const existingData = existingNode.data as Record<string, unknown>;
      const existingUpdates: Record<string, unknown> = {
        rowId,
        storyboardTableId: tableNodeId,
        storyboardRowIndex: index,
        prompt: rowVideoPrompt,
        inputPrompt: rowVideoPrompt,
        videoPrompt: rowVideoPrompt,
        storyboardPrompt: String(row.storyboardPrompt ?? row.prompt ?? '').trim(),
        videoEffect: row.videoEffect ?? existingData.videoEffect ?? {},
      ...storyboardVideoFields,
      };
      const hasChanges = Object.entries(existingUpdates).some(([key, value]) => (
        JSON.stringify(existingData[key]) !== JSON.stringify(value)
      ));
      if (hasChanges) {
        persistCanvasNodeData(existingNode.id, existingUpdates);
      }
      return;
    }

    const rowPrompt = rowVideoPrompt;
    const referenceImageIds = referenceBinding.referenceImageIds;
    const hasReferenceImage = referenceImages.length > 0 || referenceImageIds.length > 0;

    requests.push({
      sourceNodeId: tableNodeId,
      targetType: 'videoNode',
      positionOffset: { y: index * 220 },
      updates: {
        prompt: rowPrompt,
        inputPrompt: rowPrompt,
        videoPrompt: rowPrompt,
        storyboardPrompt: String(row.storyboardPrompt ?? row.prompt ?? '').trim(),
        videoEffect: row.videoEffect ?? {},
        ...storyboardVideoFields,
        rowId,
        storyboardTableId: tableNodeId,
        storyboardRowIndex: index,
        shotNo: row.shotNo,
        shotId: row.shotId ?? row.shot_id ?? '',
        chapterId: row.chapterId ?? row.chapter_id ?? tableData.chapterId ?? '',
        chapterIndex: row.chapterIndex ?? row.chapter_index ?? tableData.chapterIndex ?? 0,
        scene: row.scene ?? '',
        sceneId: referenceBinding.sceneId,
        characters: row.characters ?? '',
        characterIds: referenceBinding.characterIds,
        motion: row.motion ?? row.cameraMovement ?? '',
        camera: row.camera ?? row.cameraMovement ?? '',
        duration: row.duration ?? '',
        aspectRatio: row.aspectRatio ?? tableData.aspectRatio ?? '16:9',
        referenceImages,
        referenceImageUrl: referenceImages[0] ?? '',
        referenceImageIds,
        referenceAssetIds: referenceImageIds,
        referenceSources: referenceBinding.referenceSources,
        inputClips,
        referenceVideoUrl: String(row.referenceVideoUrl ?? '').trim(),
        audioUrl: String(row.audioUrl ?? '').trim(),
        generationMode: hasReferenceImage
          ? 'image_to_video'
          : String(row.audioUrl ?? '').trim()
            ? 'audio_to_video'
            : 'text_to_video',
        source: 'storyboard_table',
        lastActionId: 'gen_video',
        videoUrl: String(row.videoUrl ?? '').trim(),
      },
    });
  });

  const createdNodeIds = createDerivedCanvasNodes(requests);
  for (const nodeId of createdNodeIds) {
    const node = useProjectStore.getState().canvasNodes.find((candidate) => candidate.id === nodeId);
    const nodeData = node?.data as Record<string, unknown> | undefined;
    if (String(nodeData?.src ?? '').trim()) {
      useProjectStore.getState().setNodeStatus(nodeId, 'completed', '已有视频素材');
    }
  }
  const resultIds = [...existingNodeIds, ...createdNodeIds];
  const uniqueResultIds = [...new Set(resultIds)];
  if (uniqueResultIds.length !== rows.length) {
    throw new Error(`分镜行数与视频节点数不一致：${rows.length} 行，${uniqueResultIds.length} 个视频节点`);
  }
  return uniqueResultIds;
}

/**
 * Create planning-only image nodes from extracted resources.
 * These nodes intentionally have no imageUrl/src so the user can review or
 * edit the generated prompt before manually generating each image.
 */
export function createExtractedResourceCanvasNodes(
  sourceNodeId: string,
  rawAssets: unknown[],
): string[] {
  const store = useProjectStore.getState();
  const source = store.canvasNodes.find((node) => node.id === sourceNodeId);
  if (!source) return [];

  const assets = rawAssets
    .filter((asset): asset is Record<string, unknown> => Boolean(asset && typeof asset === 'object'))
    .map((asset) => {
      const category = String(asset.category ?? asset.type ?? '').trim().toLowerCase();
      const normalizedCategory = category === '人物' || category === '角色' || category === 'character'
        ? 'character'
        : category === '场景' || category === 'scene'
          ? 'scene'
          : category === '道具' || category === '物品' || category === 'prop'
            ? 'prop'
            : '';
      const name = String(asset.name ?? asset.title ?? '').trim();
      const description = String(
        asset.description
          ?? asset.appearance
          ?? asset.location
          ?? asset.usage
          ?? '',
      ).trim();
      const prompt = String(asset.prompt ?? '').trim() || [name, description].filter(Boolean).join('，');
      return { ...asset, category: normalizedCategory, name, description, prompt };
    })
    .filter((asset) => asset.category && asset.name)
    .filter((asset, index, list) => (
      list.findIndex((candidate) => (
        candidate.category === asset.category && candidate.name === asset.name
      )) === index
    ));

  const sourceData = source.data as Record<string, unknown>;
  const characterByName = new Map(
    store.characterLibrary.map((character) => [
      String(character.name ?? '')
        .normalize('NFKC')
        .replace(/[\s\u3000]+/g, '')
        .replace(/[（(]/g, '（')
        .replace(/[）)]/g, '）')
        .toLocaleLowerCase(),
      character,
    ]),
  );
  const existingKeys = new Set(
    store.canvasNodes
      .filter((node) => (
        node.id !== sourceNodeId
        && String((node.data as Record<string, unknown>).extractionSource ?? '') === 'extract_resources'
        && String((node.data as Record<string, unknown>).sourceNodeId ?? '') === sourceNodeId
      ))
      .map((node) => {
        const data = node.data as Record<string, unknown>;
        return `${String(data.resourceCategory ?? '')}:${String(data.title ?? data.label ?? '')}`;
      }),
  );
  const pendingAssets = assets.filter((asset) => (
    !existingKeys.has(`${asset.category}:${asset.name}`)
  ));
  if (pendingAssets.length === 0) return [];

  const sourceWidth = Number(sourceData.width ?? source.width ?? 420) || 420;
  const columnCount = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(pendingAssets.length))));
  const nodeWidth = 320;
  const nodeHeight = 240;
  const gapX = 40;
  const gapY = 40;
  const startX = source.position.x + sourceWidth + 64;
  const startY = source.position.y;
  const sourceType = String(sourceData.type ?? source.type ?? '');
  const inherited = inheritNodeInputs([source], 'imageNode') as Record<string, unknown>;
  const safeInherited = { ...inherited };
  delete safeInherited.src;
  delete safeInherited.imageUrl;
  delete safeInherited.imageUrls;

  const newNodes = pendingAssets.map((asset, index) => {
    const row = Math.floor(index / columnCount);
    const column = index % columnCount;
    const existingCharacter = asset.category === 'character'
      ? characterByName.get(
          asset.name
            .normalize('NFKC')
            .replace(/[\s\u3000]+/g, '')
            .replace(/[（(]/g, '（')
            .replace(/[）)]/g, '）')
            .toLocaleLowerCase(),
        )
      : undefined;
    const existingImageUrl = String(existingCharacter?.imageUrl ?? '').trim();
    const referenceImageIds = existingCharacter?.referenceImageIds ?? [];
    const identityDescription = asset.description
      .split(/[，,。；;、]/)
      .map((part) => part.trim())
      .filter((part) => part && !/正在|随后|然后|走进|走出|奔跑|跑向|回头|转身|看向|望向|注视|坐在|站在|躺在|拿着|握着|挥舞|对着|朝着|雨夜|车站|街道|房间|客厅|地牢|办公室|森林|门口/.test(part))
      .join('、');
    const node = buildNewNode('imageNode', {
      x: startX + column * (nodeWidth + gapX),
      y: startY + row * (nodeHeight + gapY),
    }, {
      ...safeInherited,
      src: existingImageUrl,
      width: nodeWidth,
      height: nodeHeight,
      aspectRatio: '4:3',
      title: asset.name,
      label: asset.name,
      alt: asset.name,
      prompt: asset.category === 'character'
        ? [
            `角色三视图参考：${asset.name}`,
            `基础外貌与服装：${identityDescription}`,
            '正面全身、侧面全身、背面全身三视图并列；中性站姿、干净背景；禁止场景、动作和道具使用。',
          ].filter(Boolean).join('。')
        : asset.prompt,
      description: asset.description,
      resourceCategory: asset.category,
      generationMode: existingImageUrl ? 'reference' : 'manual',
      characterId: existingCharacter?.id ?? '',
      referenceImageUrl: existingImageUrl,
      referenceImages: existingImageUrl ? [existingImageUrl] : [],
      referenceImageIds,
      extractionType: 'resource',
      extractionSource: 'extract_resources',
      status: existingImageUrl ? 'completed' : 'idle',
      sourceNodeId,
      sourceNodeIds: [sourceNodeId],
      inputNodeIds: [sourceNodeId],
    }) as CanvasNode;
    if (source.parentId) {
      // See buildDerivedNode: frames grow around their children, so children
      // must not be clamped to the frame bounds.
      node.parentId = source.parentId;
    }
    return node;
  });

  const graphNodes = wrapCanvasBatchInFrame(
    [
      ...store.canvasNodes.map((node) => ({ ...node, selected: false })),
      ...newNodes,
    ],
    newNodes.map((node) => node.id),
    [source.id],
    {
      id: genId().replace(/^id_/, 'frame_extract_'),
      title: `${String(sourceData.title ?? sourceData.label ?? '剧本')} · 资源提取`,
      frameKey: `extract_resources:${sourceNodeId}`,
      chapterId: String(sourceData.chapterId ?? ''),
      source: 'extract_resources',
      enabled: CANVAS_FRAMES_ENABLED,
    },
  );

  store.pushState();
  store.setCanvasState(
    graphNodes.map((node) => node.selected ? { ...node, selected: true } : { ...node, selected: false }),
    [
      ...store.canvasEdges,
      ...newNodes.map((node) => createDefaultEdge(
        source.id,
        node.id,
        sourceType === 'textNode'
          ? { type: 'derived_from', label: '资源提取', strength: 1 }
          : getConnectionRelation(sourceType, 'imageNode'),
      )),
    ],
    store.canvasViewport,
    store.canvasProjectId,
  );
  void store.persistCanvasState();
  return newNodes.map((node) => node.id);
}
