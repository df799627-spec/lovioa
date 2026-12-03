import type { CanvasInputClip, CanvasNode, CanvasNodeData, CanvasNodeType } from '../../types';

type NodeDataRecord = Record<string, unknown>;

function getData(node: CanvasNode): NodeDataRecord {
  return (node.data ?? {}) as NodeDataRecord;
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstText(nodes: CanvasNode[], keys: string[]): string {
  for (const node of nodes) {
    const data = getData(node);
    for (const key of keys) {
      const value = textValue(data[key]);
      if (value) return value;
    }
  }
  return '';
}

function firstMediaValue(node: CanvasNode, keys: string[]): string {
  const data = getData(node);
  for (const key of keys) {
    const directValue = textValue(data[key]);
    if (directValue) return directValue;
    if (Array.isArray(data[key])) {
      const arrayValue = data[key].map(textValue).find(Boolean);
      if (arrayValue) return arrayValue;
    }
  }
  return '';
}

function rowValues(data: NodeDataRecord, keys: string[]): string[] {
  if (!Array.isArray(data.rows)) return [];
  return data.rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const record = row as NodeDataRecord;
    return keys.map((key) => textValue(record[key])).filter(Boolean);
  });
}

function collectText(nodes: CanvasNode[], keys: string[]): string {
  return nodes
    .flatMap((node) => {
      const data = getData(node);
      return [
        ...keys.map((key) => textValue(data[key])).filter(Boolean),
        ...rowValues(data, keys),
      ];
    })
    .filter((value, index, list) => list.indexOf(value) === index)
    .join('\n\n');
}

function collectMedia(
  nodes: CanvasNode[],
  keys: string[],
  sourceTypesForSrc: string[] = [],
): string[] {
  return nodes
    .flatMap((node) => {
      const data = getData(node);
      const nodeType = getNodeType(node);
      const directKeys = keys.filter(
        (key) => key !== 'src' || sourceTypesForSrc.length === 0 || sourceTypesForSrc.includes(nodeType),
      );
      return [
        ...directKeys.map((key) => textValue(data[key])).filter(Boolean),
        ...rowValues(data, keys),
      ];
    })
    .filter((value, index, list) => list.indexOf(value) === index);
}

function collectReferenceIds(nodes: CanvasNode[]): string[] {
  return nodes
    .flatMap((node) => {
      const data = getData(node);
      const values = [
        ...(Array.isArray(data.referenceImageIds) ? data.referenceImageIds : []),
        ...(Array.isArray(data.referenceAssetIds) ? data.referenceAssetIds : []),
        ...(typeof data.referenceImageId === 'string' ? [data.referenceImageId] : []),
      ];
      return values.map((value) => textValue(value)).filter(Boolean);
    })
    .filter((value, index, list) => list.indexOf(value) === index);
}

function getNodeType(node: CanvasNode): string {
  const dataType = getData(node).type;
  return typeof dataType === 'string' && dataType ? dataType : String(node.type ?? '');
}

function inputClipKind(nodeType: string): CanvasInputClip['kind'] {
  switch (nodeType) {
    case 'imageNode':
      return 'image';
    case 'videoNode':
      return 'video';
    case 'audioNode':
      return 'audio';
    case 'shotContainer':
    case 'shotNode':
      return 'shot';
    case 'storyboardTableNode':
      return 'table';
    default:
      return 'text';
  }
}

function inputClipLabel(node: CanvasNode, kind: CanvasInputClip['kind']): string {
  const data = getData(node);
  const explicitLabel = firstText([node], ['title', 'label', 'name']);
  if (explicitLabel) return explicitLabel;

  const defaults: Record<CanvasInputClip['kind'], string> = {
    image: '图片',
    video: '视频',
    audio: '音频',
    text: '文本',
    shot: '分镜',
    table: '分镜表',
  };
  if (kind === 'text' && textValue(data.text)) return '文本';
  return defaults[kind];
}

function buildInputClip(node: CanvasNode): CanvasInputClip {
  const data = getData(node);
  const nodeType = getNodeType(node);
  const kind = inputClipKind(nodeType);
  const text = collectText([node], ['text', 'description', 'prompt', 'content']);
  const imageUrl = firstMediaValue(node, [
    ...(nodeType === 'imageNode' ? ['src'] : []),
    'imageUrl',
    'imageUrls',
    'storyboardUrl',
    'storyboardFrames',
    'referenceImageUrl',
    'referenceUrl',
    'characterImageUrl',
    'sceneImageUrl',
  ]);
  const videoUrl = firstMediaValue(node, [
    ...(nodeType === 'videoNode' ? ['src'] : []),
    'videoUrl',
    'referenceVideoUrl',
  ]);
  const audioUrl = firstMediaValue(node, [
    ...(nodeType === 'audioNode' ? ['src'] : []),
    'audioUrl',
    'referenceAudioUrl',
  ]);
  const url = kind === 'image' || kind === 'shot'
    ? imageUrl
    : kind === 'video'
      ? videoUrl
      : kind === 'audio'
        ? audioUrl
        : undefined;
  const thumbnailUrl = kind === 'image' || kind === 'shot'
    ? url
    : kind === 'video'
      ? firstMediaValue(node, ['poster', 'thumbnailUrl', 'coverUrl'])
      : undefined;
  const assetIds = [
    ...(Array.isArray(data.referenceImageIds) ? data.referenceImageIds : []),
    ...(Array.isArray(data.referenceAssetIds) ? data.referenceAssetIds : []),
    ...(typeof data.referenceImageId === 'string' ? [data.referenceImageId] : []),
  ]
    .map(textValue)
    .filter((value, index, list) => value && list.indexOf(value) === index);

  return {
    id: node.id,
    nodeType,
    label: inputClipLabel(node, kind),
    kind,
    ...(url ? { url } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(text ? { text } : {}),
    ...(assetIds.length > 0 ? { assetIds } : {}),
  };
}

function buildStoryboardRows(sourceNodes: CanvasNode[]): Record<string, unknown>[] {
  return sourceNodes.flatMap((node, nodeIndex) => {
    const data = getData(node);
    const sourceType = getNodeType(node);
    if (Array.isArray(data.rows) && data.rows.length > 0) {
      return data.rows
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map((row, rowIndex) => ({
          ...row,
          id: textValue(row.id) || `inherited_row_${node.id}_${rowIndex + 1}`,
          shotNo: Number(row.shotNo) || rowIndex + 1,
        }));
    }

    const description = firstText([node], ['description', 'text', 'prompt', 'content']);
    const prompt = firstText([node], ['prompt', 'description', 'text', 'content']) || description;
    const imageUrl = firstText([node], [
      ...(sourceType === 'imageNode' ? ['src'] : []),
      'imageUrl',
      'storyboardUrl',
      'referenceUrl',
      'referenceImageUrl',
    ]);
    const videoUrl = firstText([node], [
      'videoUrl',
      ...(sourceType === 'videoNode' ? ['src'] : []),
    ]);
    const audioUrl = firstText([node], [
      'audioUrl',
      ...(sourceType === 'audioNode' ? ['src'] : []),
    ]);

    if (!description && !prompt && !imageUrl && !videoUrl && !audioUrl) return [];

    return [{
      id: `inherited_row_${node.id}_${nodeIndex + 1}`,
      shotNo: nodeIndex + 1,
      duration: '3s',
      description: description || prompt || '新分镜',
      scene: '',
      characters: '',
      props: '',
      dialogue: '',
      narration: '',
      sound: '',
      prompt,
      cameraAngle: '',
      shotType: '',
      motion: '',
      ...(imageUrl ? {
        imageUrl,
        storyboardUrl: imageUrl,
        referenceImageUrl: imageUrl,
      } : {}),
      ...(videoUrl ? { videoUrl, referenceVideoUrl: videoUrl } : {}),
      ...(audioUrl ? { audioUrl } : {}),
    }];
  });
}

/**
 * Build the actual payload inherited by a downstream node.
 *
 * The graph edge is only the visual relationship. These fields make the
 * relationship executable by node actions and survive a canvas reload.
 */
export function inheritNodeInputs(
  sourceNodes: CanvasNode[],
  targetType: CanvasNodeType | string,
): Record<string, unknown> {
  if (sourceNodes.length === 0) return {};

  const sourceNodeIds = sourceNodes.map((node) => node.id);
  const sourceTypes = sourceNodes.map(getNodeType);
  const descriptions = collectText(sourceNodes, ['text', 'prompt', 'description', 'content']);
  const imageUrls = collectMedia(sourceNodes, [
    'src',
    'imageUrl',
    'storyboardUrl',
    'referenceUrl',
    'referenceImageUrl',
    'characterImageUrl',
    'sceneImageUrl',
  ], ['imageNode']);
  const videoUrls = collectMedia(sourceNodes, ['videoUrl', 'src'], ['videoNode']);
  const audioUrls = collectMedia(sourceNodes, ['audioUrl', 'src'], ['audioNode']);
  const referenceImageIds = collectReferenceIds(sourceNodes);
  const firstData = getData(sourceNodes[0]);
  const inheritedChapterId = firstText(sourceNodes, ['chapterId', 'chapter_id']);
  const inheritedChapterIndex = sourceNodes
    .map((node) => Number(getData(node).chapterIndex))
    .find((value) => Number.isFinite(value));

  const inherited: Record<string, unknown> = {
    sourceNodeIds,
    inputNodeIds: sourceNodeIds,
    sourceNodeTypes: [...new Set(sourceTypes)],
    inputClips: sourceNodes.map(buildInputClip),
  };

  if (inheritedChapterId) inherited.chapterId = inheritedChapterId;
  if (Number.isFinite(inheritedChapterIndex)) inherited.chapterIndex = inheritedChapterIndex;
  if (descriptions) {
    inherited.prompt = firstText(sourceNodes, ['prompt', 'description', 'text', 'content']) || descriptions;
    inherited.inputPrompt = descriptions;
  }
  if (imageUrls.length > 0) {
    inherited.referenceImages = imageUrls;
    inherited.referenceImageUrl = imageUrls[0];
    inherited.referenceUrl = imageUrls[0];
  }
  if (videoUrls.length > 0) inherited.referenceVideoUrl = videoUrls[0];
  if (audioUrls.length > 0) {
    inherited.audioUrl = audioUrls[0];
    inherited.referenceAudioUrl = audioUrls[0];
  }
  if (referenceImageIds.length > 0) {
    inherited.referenceImageIds = referenceImageIds;
    inherited.referenceAssetIds = referenceImageIds;
  }

  // Preserve structured creative controls from a source shot or composer.
  for (const key of [
    'style',
    'camera',
    'effect',
    'role',
    'roleId',
    'characterId',
    'characterImageUrl',
    'scene',
    'sceneId',
    'sceneImageUrl',
    'spec',
  ]) {
    if (firstData[key] !== undefined && firstData[key] !== '') {
      inherited[key] = firstData[key];
    }
  }

  if (targetType === 'shotContainer' || targetType === 'shotNode') {
    if (descriptions) {
      inherited.description = descriptions;
      inherited.title = firstText(sourceNodes, ['title', 'label']) || undefined;
    }
    if (imageUrls.length > 0) inherited.referenceImageUrl = imageUrls[0];
  } else if (targetType === 'imageNode') {
    inherited.description = descriptions;
    inherited.generationMode = sourceTypes.includes('imageNode')
      ? 'image_to_image'
      : sourceTypes.some((type) => ['shotContainer', 'shotNode', 'storyboardTableNode'].includes(type))
        ? 'storyboard_to_image'
        : sourceTypes.includes('textNode')
          ? 'text_to_image'
          : undefined;
  } else if (targetType === 'videoNode') {
    inherited.description = descriptions;
    inherited.generationMode = sourceTypes.includes('imageNode') || imageUrls.length > 0
      ? 'image_to_video'
      : sourceTypes.includes('audioNode') || audioUrls.length > 0
        ? 'audio_to_video'
        : 'text_to_video';
  } else if (targetType === 'textNode') {
    inherited.text = descriptions;
    inherited.audioReferenceUrl = audioUrls[0] || undefined;
  } else if (targetType === 'storyboardTableNode') {
    const rows = buildStoryboardRows(sourceNodes);
    if (rows.length > 0) inherited.rows = rows;
    if (descriptions) {
      inherited.prompt = descriptions;
      inherited.inputPrompt = descriptions;
    }
  }

  return Object.fromEntries(
    Object.entries(inherited).filter(([, value]) => value !== undefined && value !== ''),
  );
}

export function mergeInheritedNodeData(
  sourceNodes: CanvasNode[],
  targetType: CanvasNodeType | string,
  baseData: CanvasNodeData | Record<string, unknown>,
): CanvasNodeData | Record<string, unknown> {
  return {
    ...baseData,
    ...inheritNodeInputs(sourceNodes, targetType),
  };
}
