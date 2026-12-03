import type { Edge } from '@xyflow/react';
import type { CanvasNode } from '../types';
import { defaultNodeData } from '../components/nodes/nodeDefaults';
import {
  readStoredArray,
  WORKSPACE_IMAGES_STORAGE_KEY,
  WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY,
  WORKSPACE_SHOTS_STORAGE_KEY,
} from '../../utils/agentArtifacts';

export const WORKSPACE_CANVAS_STORAGE_KEY = 'lovioa_workspace_canvas';

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function readWorkspaceArray<T>(key: string, override?: T[]): T[] {
  return Array.isArray(override) ? override : readStoredArray(key);
}

export function buildWorkspaceGraph({
  shots,
  images,
  referenceAssets,
}: {
  shots?: unknown[];
  images?: unknown[];
  referenceAssets?: unknown[];
} = {}): { nodes: CanvasNode[]; edges: Edge[] } {
  const sourceShots = readWorkspaceArray(WORKSPACE_SHOTS_STORAGE_KEY, shots);
  const sourceImages = readWorkspaceArray(WORKSPACE_IMAGES_STORAGE_KEY, images);
  const sourceReferenceAssets = readWorkspaceArray(
    WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY,
    referenceAssets,
  );
  const nodes: CanvasNode[] = [];
  const edges: Edge[] = [];

  sourceShots.forEach((shot, index) => {
    const shotId = readText((shot as any)?.id);
    if (!shotId) return;
    const row = Math.floor(index / 3);
    const column = index % 3;
    const nodeId = `workspace-shot-${shotId}`;
    const imageUrl = readText(
      (shot as any)?.src
        || (shot as any)?.imageUrl
        || (shot as any)?.referenceImageUrl,
    );
    nodes.push({
      id: nodeId,
      type: 'shotContainer',
      position: { x: 90 + column * 500, y: 90 + row * 380 },
      data: {
        ...defaultNodeData('shotContainer'),
        shotId,
        storyboardId: readText((shot as any)?.storyboardId),
        scene: readText((shot as any)?.scene || String(index + 1).padStart(2, '0')),
        title: readText((shot as any)?.title) || `镜头 ${String(index + 1).padStart(2, '0')}`,
        description: readText((shot as any)?.description || (shot as any)?.action),
        action: readText((shot as any)?.action),
        prompt: readText((shot as any)?.prompt),
        dialogue: readText((shot as any)?.dialogue),
        cameraAngle: readText((shot as any)?.camera || (shot as any)?.cameraAngle),
        shotSize: readText((shot as any)?.shotSize),
        storyboardStyle: (shot as any)?.storyboardStyle || null,
        referenceImages: Array.isArray((shot as any)?.referenceImages)
          ? (shot as any).referenceImages
          : [],
        referenceAssetKeys: Array.isArray((shot as any)?.referenceAssetKeys)
          ? (shot as any).referenceAssetKeys
          : [],
        referenceAssetIds: Array.isArray((shot as any)?.referenceAssetIds)
          ? (shot as any).referenceAssetIds
          : [],
        ...(imageUrl ? { src: imageUrl, imageUrl } : {}),
        width: 400,
        height: 280,
      },
      width: 400,
      height: 280,
    } as CanvasNode);
    if (index > 0) {
      edges.push({
        id: `workspace-shot-edge-${(sourceShots[index - 1] as any)?.id}-${shotId}`,
        source: `workspace-shot-${(sourceShots[index - 1] as any)?.id}`,
        target: nodeId,
        type: 'default',
        animated: false,
      });
    }
  });

  sourceImages.forEach((image, index) => {
    const src = readText(
      (image as any)?.src
        || (image as any)?.imageUrl
        || (image as any)?.url,
    );
    if (!src) return;
    const imageId = readText((image as any)?.id) || `image-${index + 1}`;
    const nodeId = `workspace-image-${imageId}`;
    const linkedShotId = readText(
      (image as any)?.storyboardShotId || (image as any)?.shotId,
    );
    nodes.push({
      id: nodeId,
      type: 'imageNode',
      position: { x: 1380, y: 90 + index * 280 },
      data: {
        ...defaultNodeData('imageNode'),
        imageId,
        src,
        imageUrl: src,
        url: src,
        title: readText((image as any)?.title) || `工作区图片 ${index + 1}`,
        prompt: readText((image as any)?.prompt),
        description: readText((image as any)?.meta || (image as any)?.description),
        category: readText((image as any)?.category),
        ...(linkedShotId ? { shotId: linkedShotId } : {}),
        width: 360,
        height: 230,
      },
      width: 360,
      height: 230,
    } as CanvasNode);
    if (linkedShotId) {
      edges.push({
        id: `workspace-image-edge-${linkedShotId}-${imageId}`,
        source: `workspace-shot-${linkedShotId}`,
        target: nodeId,
        type: 'default',
        animated: false,
      });
    }
  });

  sourceReferenceAssets.forEach((asset, index) => {
    const preview = readText(
      (asset as any)?.src
        || (asset as any)?.imageUrl
        || (asset as any)?.url,
    );
    if (!preview) return;
    const assetId = readText((asset as any)?.id) || String(index + 1);
    nodes.push({
      id: `workspace-reference-${assetId}`,
      type: 'imageNode',
      position: { x: 1780, y: 90 + index * 280 },
      data: {
        ...defaultNodeData('imageNode'),
        referenceAssetId: assetId,
        src: preview,
        imageUrl: preview,
        title: readText((asset as any)?.name || (asset as any)?.title) || `参考资产 ${index + 1}`,
        prompt: readText((asset as any)?.prompt),
        description: readText((asset as any)?.description),
        category: readText((asset as any)?.type),
        width: 360,
        height: 230,
      },
      width: 360,
      height: 230,
    } as CanvasNode);
  });

  sourceReferenceAssets
    .filter((asset) => !readText(
      (asset as any)?.src
        || (asset as any)?.imageUrl
        || (asset as any)?.url,
    ))
    .forEach((asset, index) => {
      const assetId = readText((asset as any)?.id) || `prompt-${index + 1}`;
      nodes.push({
        id: `workspace-reference-prompt-${assetId}`,
        type: 'imageNode',
        position: { x: 1780, y: 90 + index * 210 },
        data: {
          ...defaultNodeData('imageNode'),
          referenceAssetId: assetId,
          referenceAssetKey: readText((asset as any)?.key),
          referenceAssetType: readText((asset as any)?.type),
          title: readText((asset as any)?.name || (asset as any)?.title) || `参考资产 ${index + 1}`,
          prompt: readText((asset as any)?.prompt),
          generationMode: 'text_to_image',
          description: readText((asset as any)?.description),
          category: readText((asset as any)?.type),
          negativePrompt: readText((asset as any)?.negativePrompt),
          src: '',
          width: 360,
          height: 220,
        },
        width: 360,
        height: 220,
      } as CanvasNode);
    });

  return { nodes, edges };
}
