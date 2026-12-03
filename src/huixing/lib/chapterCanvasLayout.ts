import type { Edge } from '@xyflow/react';
import type { CanvasNode, Chapter, Shot, StoryboardTableRow } from '../types';
import { toDisplayText } from './textContent';
import { isCanvasFrameNode, wrapCanvasNodesInFrame } from './canvasFrame';
import { isChapterLayoutNode } from './canvasNodeClassification';

type CanvasNodeLike = CanvasNode & {
  data?: Record<string, unknown>;
};

function toNumber(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function getShotKey(shot: Shot): string {
  return toDisplayText(shot.id);
}

function getExistingShotKey(node: CanvasNodeLike): string {
  const data = node.data ?? {};
  return toDisplayText(data.shotId ?? data.shot_id ?? node.id);
}

function getExistingChapterKey(node: CanvasNodeLike): string {
  const data = node.data ?? {};
  return toDisplayText(data.chapterId ?? data.chapter_id ?? node.id);
}

function getNodeMediaKey(node: CanvasNodeLike): string {
  const data = node.data ?? {};
  return toDisplayText(data.rowId ?? data.shotId ?? data.shot_id);
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => toDisplayText(item)).filter(Boolean);
  }
  const text = toDisplayText(value);
  return text ? [text] : [];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Carry a node's frame membership across a layout rebuild.
 *
 * Only `parentId` is preserved. Frame children are deliberately not pinned
 * with `extent: 'parent'` — frames grow to contain their children instead of
 * clamping them — so any stale extent from older graphs is dropped here too.
 */
function preserveCanvasParent(
  existingNode?: CanvasNodeLike,
  enableFrames = true,
): Pick<CanvasNode, 'parentId'> {
  if (!enableFrames || !existingNode?.parentId) return {};
  return {
    parentId: existingNode.parentId,
  };
}

function shotToStoryboardRow(shot: Shot, shotIndex: number): StoryboardTableRow {
  const rawShot = shot as Shot & Record<string, unknown>;
  const storyboardSpec = (
    rawShot.storyboardSpec && typeof rawShot.storyboardSpec === 'object'
      ? rawShot.storyboardSpec
      : {}
  ) as Record<string, unknown>;
  const stringValue = (value: unknown): string => toDisplayText(value);
  const listValue = (value: unknown): string => (
    Array.isArray(value) ? value.map(stringValue).filter(Boolean).join('、') : stringValue(value)
  );
  const characterIds = uniqueStrings([
    ...shot.characterIds,
    ...stringList(rawShot.character_ids),
  ]);
  const referenceImageIds = uniqueStrings([
    ...stringList(shot.referenceImageIds),
    ...stringList(rawShot.reference_image_ids),
  ]);
  const referenceImages = uniqueStrings([
    ...stringList(rawShot.referenceImages),
    ...stringList(rawShot.reference_images),
    ...stringList(rawShot.referenceImageUrls),
    ...stringList(rawShot.reference_image_urls),
  ]);
  const referenceSources = Array.isArray(rawShot.referenceSources)
    ? rawShot.referenceSources
    : Array.isArray(rawShot.reference_sources) ? rawShot.reference_sources : [];
  const prompt = stringValue(shot.prompt || storyboardSpec.prompt);

  return {
    id: String(shot.id),
    shotNo: Number(shot.shotIndex ?? shotIndex) + 1,
    duration: shot.duration ? `${shot.duration}s` : '3s',
    description: stringValue(shot.description || storyboardSpec.description),
    scene: stringValue(rawShot.scene ?? rawShot.sceneName ?? storyboardSpec.scene),
    sceneId: stringValue(shot.sceneId ?? rawShot.scene_id ?? storyboardSpec.sceneId),
    characters: listValue(rawShot.characters ?? rawShot.characterNames ?? storyboardSpec.characters ?? characterIds),
    characterIds: uniqueStrings([
      ...characterIds,
      ...stringList(storyboardSpec.characterIds),
    ]),
    props: listValue(rawShot.props ?? storyboardSpec.props),
    dialogue: stringValue(shot.dialogue || storyboardSpec.dialogue),
    narration: stringValue(rawShot.narration ?? storyboardSpec.narration),
    sound: stringValue(rawShot.sound ?? rawShot.soundDesign ?? storyboardSpec.sound),
    prompt,
    storyboardPrompt: stringValue(
      rawShot.storyboardPrompt
      ?? rawShot.storyboard_prompt
      ?? storyboardSpec.storyboardPrompt,
    ),
    cameraAngle: stringValue(shot.cameraAngle || storyboardSpec.camera),
    shotType: stringValue(rawShot.shotType ?? storyboardSpec.shotType),
    focalLength: stringValue(rawShot.focalLength ?? storyboardSpec.focalLength),
    motion: stringValue(rawShot.motion ?? rawShot.cameraMovement ?? storyboardSpec.motion),
    lighting: stringValue(rawShot.lighting ?? storyboardSpec.lighting),
    composition: stringValue(rawShot.composition ?? storyboardSpec.composition),
    action: stringValue(rawShot.action ?? storyboardSpec.action),
    animationChain: stringValue(rawShot.animationChain ?? storyboardSpec.animationChain),
    physicsDetail: stringValue(rawShot.physicsDetail ?? storyboardSpec.physicsDetail),
    styleConsistency: stringValue(rawShot.styleConsistency ?? storyboardSpec.styleConsistency),
    energyLevel: stringValue(rawShot.energyLevel ?? storyboardSpec.energyLevel),
    transition: stringValue(rawShot.transition ?? storyboardSpec.transition),
    imageUrl: stringValue(shot.imageUrl),
    storyboardUrl: stringValue(shot.storyboardUrl),
    storyboardFrames: Array.isArray(shot.storyboardFrames) ? shot.storyboardFrames : [],
    storyboardModel: stringValue(shot.storyboardModel),
    storyboardReferenceHash: stringValue(shot.storyboardReferenceHash),
    storyboardReferenceImages: referenceSources as StoryboardTableRow['storyboardReferenceImages'],
    referenceImageIds,
    referenceImages,
    videoUrl: stringValue(rawShot.videoUrl),
    videoModel: stringValue(shot.modelName),
    videoPrompt: stringValue(
      rawShot.videoPrompt
      ?? rawShot.video_prompt
      ?? storyboardSpec.videoPrompt
      ?? storyboardSpec.video_prompt,
    ),
    videoEffect: (
      rawShot.videoEffect
      ?? rawShot.video_effect
      ?? storyboardSpec.videoEffect
      ?? storyboardSpec.video_effect
      ?? {}
    ) as Record<string, unknown>,
    audioUrl: stringValue(shot.audioUrl),
  };
}

function buildStoryboardTableNode(
  chapter: Chapter,
  chapterIndex: number,
  existingNode?: CanvasNodeLike,
  legacyPosition?: { x: number; y: number },
  enableFrames = true,
): CanvasNode {
  const existingData = (existingNode?.data ?? {}) as Record<string, unknown>;
  const existingRows = Array.isArray(existingData.rows)
    ? existingData.rows as StoryboardTableRow[]
    : [];
  const generatedRows = chapter.shots.map((shot, shotIndex) => shotToStoryboardRow(shot, shotIndex));
  const rows = generatedRows.map((row) => {
    const existingRow = existingRows.find((candidate) => String(candidate.id) === row.id);
    if (!existingRow) return row;
    return {
      ...row,
      ...existingRow,
      prompt: toDisplayText(existingRow.prompt) || row.prompt,
      storyboardPrompt: toDisplayText(existingRow.storyboardPrompt) || row.storyboardPrompt,
      sceneId: toDisplayText(existingRow.sceneId) || row.sceneId,
      characterIds: existingRow.characterIds?.length ? existingRow.characterIds : row.characterIds,
      referenceImageIds: existingRow.referenceImageIds?.length
        ? existingRow.referenceImageIds
        : row.referenceImageIds,
      referenceImages: existingRow.referenceImages?.length
        ? existingRow.referenceImages
        : row.referenceImages,
      storyboardReferenceImages: existingRow.storyboardReferenceImages?.length
        ? existingRow.storyboardReferenceImages
        : row.storyboardReferenceImages,
      videoPrompt: toDisplayText(existingRow.videoPrompt) || row.videoPrompt,
    };
  });
  const existingPosition = existingNode?.position ?? legacyPosition;
  const position = existingPosition && Number.isFinite(Number(existingPosition.x)) && Number.isFinite(Number(existingPosition.y))
    ? existingPosition
    : { x: 520, y: 80 + chapterIndex * 340 };
  const width = toNumber(existingData.width ?? existingNode?.width ?? 480, 480);
  const height = toNumber(existingData.height ?? existingNode?.height ?? 270, 270);

  return {
    id: existingNode?.id || `storyboard_${chapter.id ?? chapterIndex}`,
    type: 'storyboardTableNode',
    position,
    ...preserveCanvasParent(existingNode, enableFrames),
    data: {
      ...existingData,
      type: 'storyboardTableNode',
      chapterId: toDisplayText(chapter.id ?? existingData.chapterId) || `chapter_${chapterIndex}`,
      title: toDisplayText(existingData.title) || `${chapter.title || `第 ${chapterIndex + 1} 章`} · 分镜脚本`,
      rows,
      shotIds: chapter.shots.map((shot) => shot.id),
      width,
      height,
      aspectRatio: toDisplayText(existingData.aspectRatio) || '16:9',
      compact: true,
      source: 'chapter_layout',
    },
    width,
    height,
  } as unknown as CanvasNode;
}

function buildPendingImageNode(
  chapter: Chapter,
  chapterIndex: number,
  shot: Shot,
  shotIndex: number,
  tableNode: CanvasNodeLike,
  existingNode?: CanvasNodeLike,
  enableFrames = true,
): CanvasNode {
  const rawShot = shot as Shot & Record<string, unknown>;
  const existingData = (existingNode?.data ?? {}) as Record<string, unknown>;
  const row = shotToStoryboardRow(shot, shotIndex);
  const width = toNumber(existingData.width ?? existingNode?.width ?? 280, 280);
  const height = toNumber(existingData.height ?? existingNode?.height ?? 200, 200);
  const tableWidth = toNumber(tableNode.data?.width ?? tableNode.width ?? 480, 480);
  const tablePosition = tableNode.position ?? { x: 520, y: 80 + chapterIndex * 340 };
  const existingPosition = existingNode?.position;
  const position = existingPosition
    && Number.isFinite(Number(existingPosition.x))
    && Number.isFinite(Number(existingPosition.y))
    ? existingPosition
    : {
        x: Number(tablePosition.x ?? 0) + tableWidth + 60,
        y: Number(tablePosition.y ?? 0) + shotIndex * (height + 20),
      };
  const src = toDisplayText(
    existingData.src
      ?? existingData.imageUrl
      ?? shot.imageUrl,
  );
  const referenceImageIds = uniqueStrings([
    ...row.referenceImageIds ?? [],
    ...stringList(rawShot.referenceImageId),
    ...stringList(rawShot.referenceAssetIds),
  ]);
  const referenceImages = uniqueStrings([
    ...row.referenceImages ?? [],
    ...stringList(rawShot.referenceImageUrl),
    ...stringList(rawShot.referenceImages),
  ]);
  const existingStatus = toDisplayText(existingData.status);
  const normalizedExistingStatus = existingStatus.split(':', 1)[0].trim().toLowerCase();
  const status = src
    ? 'completed'
    : ['generating', 'running', 'queued', 'storyboard-generating', 'failed', 'error'].includes(normalizedExistingStatus)
      ? existingStatus
      : 'pending';
  return {
    id: existingNode?.id || `planned_image_${shot.id}`,
    type: 'imageNode',
    position,
    ...preserveCanvasParent(existingNode, enableFrames),
    data: {
      ...existingData,
      type: 'imageNode',
      src,
      imageUrl: src || undefined,
      alt: row.description || row.prompt || `镜头 ${row.shotNo}`,
      prompt: row.prompt,
      storyboardPrompt: row.storyboardPrompt,
      description: row.description,
      chapterId: chapter.id ?? existingData.chapterId ?? `chapter_${chapterIndex}`,
      chapterIndex,
      shotId: String(shot.id),
      rowId: String(shot.id),
      sceneId: row.sceneId || undefined,
      characterIds: row.characterIds ?? [],
      referenceImageIds,
      referenceImages,
      referenceSources: row.storyboardReferenceImages ?? [],
      videoPrompt: row.videoPrompt || undefined,
      audioUrl: row.audioUrl || undefined,
      width,
      height,
      status,
      source: existingData.source || 'chapter_layout_pending',
      generationMode: 'storyboard_to_image',
      sourceNodeIds: Array.isArray(existingData.sourceNodeIds)
        ? existingData.sourceNodeIds.map((item) => toDisplayText(item)).filter(Boolean)
        : [tableNode.id],
      inputNodeIds: Array.isArray(existingData.inputNodeIds)
        ? existingData.inputNodeIds.map((item) => toDisplayText(item)).filter(Boolean)
        : [tableNode.id],
      lastActionId: toDisplayText(existingData.lastActionId) || 'gen_shot_image',
    },
    width,
    height,
  } as unknown as CanvasNode;
}

function getReferenceMatchKeys(
  node: CanvasNodeLike,
  role: 'reference' | 'output',
): string[] {
  const data = node.data ?? {};
  const ids = role === 'reference'
    ? [
        ...stringList(data.imageId),
        ...stringList(data.image_id),
        ...stringList(data.assetId),
        ...stringList(data.asset_id),
        ...stringList(data.characterId),
        ...stringList(data.sceneId),
      ]
    : [
        ...stringList(data.referenceImageIds),
        ...stringList(data.referenceAssetIds),
        ...stringList(data.characterIds),
        ...stringList(data.sceneId),
      ];
  const urls = role === 'reference'
    ? [
        ...stringList(data.src),
        ...stringList(data.imageUrl),
        ...stringList(data.referenceImageUrl),
      ]
    : [
        ...stringList(data.referenceImages),
        ...stringList(data.referenceImageUrl),
      ];
  return uniqueStrings([
    ...ids.map((value) => `id:${value}`),
    ...urls.map((value) => `url:${value}`),
  ]);
}

function addRelationEdge(
  edges: Edge[],
  source: CanvasNodeLike,
  target: CanvasNodeLike,
  relation: { type: string; label: string; strength?: number },
  metadata?: Record<string, unknown>,
): void {
  const duplicate = edges.some((edge) =>
    edge.source === source.id
      && edge.target === target.id
      && toDisplayText((edge.data as any)?.relation?.type) === relation.type,
  );
  if (duplicate) return;
  edges.push({
    id: `edge_${relation.type}_${source.id}_${target.id}`,
    source: source.id,
    target: target.id,
    type: 'relation',
    data: {
      relation: {
        ...relation,
        strength: relation.strength ?? 1,
        ...(metadata ? { metadata } : {}),
      },
    },
  });
}

/**
 * 检查一个位置是否与现有节点重叠。
 * 两个节点重叠的判断：中心点距离小于两者宽度之和的一半 × 阈值。
 */
function isPositionOccupied(
  x: number,
  y: number,
  width: number,
  height: number,
  existingNodes: Array<{ x: number; y: number; w: number; h: number }>,
  padding = 20,
): boolean {
  for (const node of existingNodes) {
    const overlapX = Math.abs(x - node.x) < (width + node.w) / 2 + padding;
    const overlapY = Math.abs(y - node.y) < (height + node.h) / 2 + padding;
    if (overlapX && overlapY) return true;
  }
  return false;
}

/**
 * 在给定起点附近查找第一个空闲位置。
 * 从起点开始，按螺旋形搜索，每次步进 STEP 像素。
 */
function findFreePosition(
  baseX: number,
  baseY: number,
  width: number,
  height: number,
  occupied: Array<{ x: number; y: number; w: number; h: number }>,
  step = 320,
  maxAttempts = 50,
): { x: number; y: number } {
  if (!isPositionOccupied(baseX, baseY, width, height, occupied)) {
    return { x: baseX, y: baseY };
  }

  // 螺旋搜索：右 → 下 → 左 → 上 → 右 …
  const directions = [
    { dx: 1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: -1 },
  ];
  let dir = 0;
  let segmentLen = 1;
  let x = baseX;
  let y = baseY;
  let attempts = 0;

  for (let i = 0; i < maxAttempts && attempts < maxAttempts; i++) {
    for (let s = 0; s < segmentLen; s++) {
      x += directions[dir].dx * step;
      y += directions[dir].dy * step;
      attempts++;
      if (!isPositionOccupied(x, y, width, height, occupied)) {
        return { x, y };
      }
    }
    dir = (dir + 1) % 4;
    if (dir % 2 === 0) segmentLen++;
  }

  return { x: baseX, y: baseY };
}

function buildTextNode(
  chapter: Chapter,
  chapterIndex: number,
  existingNode?: CanvasNodeLike,
  enableFrames = true,
): CanvasNode {
  const existingData = (existingNode?.data ?? {}) as Record<string, unknown>;
  const existingPosition = existingNode?.position ?? { x: 0, y: 0 };
  const width = toNumber(existingData.width ?? existingNode?.width ?? 360, 360);
  const height = toNumber(existingData.height ?? existingNode?.height ?? 120, 120);
  const hasPosition =
    existingNode?.position != null &&
    Number.isFinite(Number(existingPosition.x)) &&
    Number.isFinite(Number(existingPosition.y)) &&
    (existingNode.id != null);
  const fallbackPosition = {
    x: 680,
    y: 260 + chapterIndex * 300,
  };

  return {
    id: existingNode?.id || `text_${chapter.id ?? chapterIndex}`,
    type: 'textNode',
    position: hasPosition ? existingPosition : fallbackPosition,
    ...preserveCanvasParent(existingNode, enableFrames),
    data: {
      ...existingData,
      type: 'textNode',
      text: toDisplayText(chapter.description) || chapter.shots.map((shot) => toDisplayText(shot.prompt)).filter(Boolean).join('\n\n'),
      chapterId: chapter.id ?? existingData.chapterId ?? String(chapterIndex),
      chapterIndex,
      chapterTitle: chapter.title,
      source: 'chapter_layout',
      fontSize: toNumber(existingData.fontSize ?? existingNode?.data?.fontSize ?? 14, 14),
      width,
      height,
    },
    width,
    height,
  } as CanvasNode;
}

export function buildChapterCanvasLayout(
  chapters: Chapter[],
  existingNodes: CanvasNode[] = [],
  existingEdges: Edge[] = [],
  options: { enableFrames?: boolean } = {},
): { nodes: CanvasNode[]; edges: Edge[] } {
  const enableFrames = options.enableFrames ?? true;
  const structuralNodeTypes = new Set([
    'frameNode',
    'shotContainer',
    'textNode',
    'chapterNode',
    'shotNode',
    'storyboardTableNode',
  ]);
  const preservedNodes = existingNodes.filter((node) => (
    !structuralNodeTypes.has(String(node.type ?? ''))
    && !structuralNodeTypes.has(String(node.data?.type ?? ''))
  ) || !isChapterLayoutNode(node));
  const shotNodeByKey = new Map<string, CanvasNodeLike>();
  const textNodeByKey = new Map<string, CanvasNodeLike>();
  const tableNodeByChapterKey = new Map<string, CanvasNodeLike>();
  const frameNodeByChapterKey = new Map<string, CanvasNodeLike>();
  const outputNodeByShotKey = new Map<string, CanvasNodeLike>();
  const legacyShotIdToTableId = new Map<string, string>();
  const referenceNodeIndex = new Map<string, CanvasNodeLike[]>();
  const preservedNodeSet = new Set<CanvasNodeLike>(preservedNodes);

  for (const node of existingNodes as CanvasNodeLike[]) {
    if (
      isChapterLayoutNode(node)
      && isCanvasFrameNode(node)
    ) {
      frameNodeByChapterKey.set(getExistingChapterKey(node), node);
    }
    if (
      isChapterLayoutNode(node)
      && (
        node.type === 'shotContainer'
        || node.data?.type === 'shotContainer'
        || node.type === 'shotNode'
        || node.data?.type === 'shotNode'
      )
    ) {
      shotNodeByKey.set(getExistingShotKey(node), node);
    }
    if (
      isChapterLayoutNode(node)
      && (
        node.type === 'textNode'
        || node.data?.type === 'textNode'
        || node.type === 'chapterNode'
        || node.data?.type === 'chapterNode'
      )
    ) {
      textNodeByKey.set(getExistingChapterKey(node), node);
    }
    if (
      isChapterLayoutNode(node)
      && (node.type === 'storyboardTableNode' || node.data?.type === 'storyboardTableNode')
    ) {
      tableNodeByChapterKey.set(getExistingChapterKey(node), node);
    }
    if (node.type === 'imageNode' || node.data?.type === 'imageNode') {
      const mediaKey = getNodeMediaKey(node);
      if (mediaKey) outputNodeByShotKey.set(mediaKey, node);
    }
    if (preservedNodeSet.has(node)) {
      for (const key of getReferenceMatchKeys(node, 'reference')) {
        const matches = referenceNodeIndex.get(key);
        if (matches) matches.push(node);
        else referenceNodeIndex.set(key, [node]);
      }
    }
  }

  const nodes: CanvasNode[] = [];
  const edges: Edge[] = [];
  const usedNodeIds = new Set<string>(preservedNodes.map((node) => String(node.id)));
  const makeUniqueNodeId = (candidate: string, suffix: string): string => {
    const base = candidate || `canvas_node_${suffix}`;
    if (!usedNodeIds.has(base)) {
      usedNodeIds.add(base);
      return base;
    }

    let index = 1;
    let next = `${base}_${suffix}`;
    while (usedNodeIds.has(next)) {
      index += 1;
      next = `${base}_${suffix}_${index}`;
    }
    usedNodeIds.add(next);
    return next;
  };

  // 收集已占用的位置（preserved nodes + 即将创建的 structural nodes）
  const occupied = preservedNodes.map((n) => ({
    x: n.position?.x ?? 0,
    y: n.position?.y ?? 0,
    w: n.width ?? 200,
    h: n.height ?? 160,
  }));

  chapters.forEach((chapter, chapterIndex) => {
    const chapterKey = chapter.id ? String(chapter.id) : String(chapterIndex);
    const textNode = buildTextNode(
      chapter,
      chapterIndex,
      textNodeByKey.get(chapterKey),
      enableFrames,
    );
    textNode.id = makeUniqueNodeId(String(textNode.id), `chapter_${chapterIndex}`);
    // 碰撞检测：如果 textNode 位置被占用，寻找空闲位置
    if (!textNodeByKey.has(chapterKey)) {
      const free = findFreePosition(
        textNode.position.x, textNode.position.y,
        textNode.width ?? 360, textNode.height ?? 120,
        occupied,
      );
      textNode.position = free;
    }
    occupied.push({ x: textNode.position.x, y: textNode.position.y, w: textNode.width ?? 360, h: textNode.height ?? 120 });

    const existingTableNode = tableNodeByChapterKey.get(chapterKey);
    const legacyShotNode = chapter.shots
      .map((shot) => shotNodeByKey.get(getShotKey(shot)))
      .find(Boolean);
    const tableNode = buildStoryboardTableNode(
      chapter,
      chapterIndex,
      existingTableNode,
      legacyShotNode?.position,
      enableFrames,
    );
    tableNode.id = makeUniqueNodeId(String(tableNode.id), `storyboard_${chapterIndex}`);
    if (!existingTableNode && !legacyShotNode) {
      const free = findFreePosition(
        tableNode.position.x,
        tableNode.position.y,
        tableNode.width ?? 380,
        tableNode.height ?? 244,
        occupied,
        420,
      );
      tableNode.position = free;
    }
    occupied.push({
      x: tableNode.position.x,
      y: tableNode.position.y,
      w: tableNode.width ?? 380,
      h: tableNode.height ?? 244,
    });

    const chapterOutputNodes: CanvasNode[] = [];
    for (const [shotIndex, shot] of chapter.shots.entries()) {
      const existingOutputNode = outputNodeByShotKey.get(String(shot.id));
      const outputNode = buildPendingImageNode(
        chapter,
        chapterIndex,
        shot,
        shotIndex,
        tableNode,
        existingOutputNode,
        enableFrames,
      );
      chapterOutputNodes.push(outputNode);
      if (!existingOutputNode) {
        const free = findFreePosition(
          outputNode.position.x,
          outputNode.position.y,
          outputNode.width ?? 280,
          outputNode.height ?? 200,
          occupied,
          300,
        );
        outputNode.position = free;
      }
      occupied.push({
        x: outputNode.position.x,
        y: outputNode.position.y,
        w: outputNode.width ?? 280,
        h: outputNode.height ?? 200,
      });
    }

    for (const shot of chapter.shots) {
      const existingShotNode = shotNodeByKey.get(getShotKey(shot));
      if (existingShotNode) {
        legacyShotIdToTableId.set(existingShotNode.id, tableNode.id);
      }
    }

    const existingFrameNode = frameNodeByChapterKey.get(chapterKey);
    const frameId = makeUniqueNodeId(
      String(existingFrameNode?.id || `frame_chapter_${chapterKey}`),
      `frame_${chapterIndex}`,
    );
    const chapterContentNodes = [textNode, tableNode, ...chapterOutputNodes];
    const wrappedFrame = wrapCanvasNodesInFrame(
      [...existingNodes, ...nodes, ...chapterContentNodes],
      chapterContentNodes.map((node) => node.id),
      {
        id: frameId,
        title: `${chapter.title || `第 ${chapterIndex + 1} 章`} · 转换批次`,
        frameKey: `chapter:${chapterKey}`,
        chapterId: chapterKey,
        source: 'chapter_layout',
        existingFrame: existingFrameNode,
        enabled: enableFrames,
      },
    );
    if (wrappedFrame) {
      nodes.push(wrappedFrame.frame, ...wrappedFrame.children);
    } else {
      nodes.push(...chapterContentNodes);
    }

    edges.push({
      id: `edge_${chapterKey}_${tableNode.id}`,
      source: textNode.id,
      target: tableNode.id,
      type: 'relation',
      data: {
        relation: {
          type: 'text_to_shot',
          label: '文本→分镜脚本',
        },
      },
    });

    for (const outputNode of chapterOutputNodes) {
      addRelationEdge(
        edges,
        tableNode,
        outputNode,
        { type: 'derived_from', label: '生成画面', strength: 1 },
        {
          generatedBy: 'chapter_canvas_layout',
          shotId: (outputNode.data as Record<string, unknown>)?.shotId,
        },
      );
      const matchingReferenceNodes = new Set<CanvasNodeLike>();
      for (const key of getReferenceMatchKeys(outputNode, 'output')) {
        for (const referenceNode of referenceNodeIndex.get(key) ?? []) {
          matchingReferenceNodes.add(referenceNode);
        }
      }
      for (const referenceNode of matchingReferenceNodes) {
        if (referenceNode.id === outputNode.id) continue;
        addRelationEdge(
          edges,
          referenceNode,
          outputNode,
          { type: 'reference', label: '参考', strength: 1 },
          {
            generatedBy: 'chapter_canvas_layout',
            shotId: (outputNode.data as Record<string, unknown>)?.shotId,
          },
        );
      }
    }
  });

  const nextNodeIds = new Set<string>([
    ...preservedNodes.map((node) => node.id),
    ...nodes.map((node) => node.id),
  ]);
  const edgeMap = new Map<string, Edge>();
  existingEdges.forEach((edge) => {
    const source = legacyShotIdToTableId.get(String(edge.source)) ?? String(edge.source);
    const target = legacyShotIdToTableId.get(String(edge.target)) ?? String(edge.target);
    if (!nextNodeIds.has(source) || !nextNodeIds.has(target) || source === target) return;
    edgeMap.set(edge.id, source === edge.source && target === edge.target
      ? edge
      : { ...edge, source, target });
  });
  edges.forEach((edge) => {
    edgeMap.set(edge.id, edge);
  });

  const nodeMap = new Map<string, CanvasNode>();
  preservedNodes.forEach((node) => nodeMap.set(node.id, node));
  nodes.forEach((node) => nodeMap.set(node.id, node));

  return {
    nodes: [...nodeMap.values()],
    edges: [...edgeMap.values()],
  };
}
