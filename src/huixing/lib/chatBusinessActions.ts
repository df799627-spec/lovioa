import api from '../api/client';
import { genId, useProjectStore } from '../store/useProjectStore';
import { toDisplayText } from './textContent';
import { placeNewCanvasNodes } from '../components/canvas/canvasLayout';
import type { Chapter, Shot, CanvasNode, StoryboardTableRow } from '../types';

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toDisplayText(item).trim()).filter(Boolean);
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => toDisplayText(item).trim()).filter(Boolean);
  }
  const text = toDisplayText(value).trim();
  return text ? [text] : [];
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function nodeCanvasType(node: CanvasNode): string {
  const data = node.data as Record<string, unknown>;
  return toDisplayText(data.type ?? node.type);
}

function relationTypeOf(edge: { type?: string; data?: unknown }): string {
  const data = edge.data as Record<string, any> | undefined;
  return toDisplayText(data?.relation?.type)
    || (edge.type === 'relation' ? 'related' : '');
}

function nodeMediaUrls(node: CanvasNode): string[] {
  const data = node.data as Record<string, unknown>;
  const clipUrls = Array.isArray(data.inputClips)
    ? data.inputClips.flatMap((clip) => {
        if (!clip || typeof clip !== 'object') return [];
        const record = clip as Record<string, unknown>;
        return normalizeStringList(record.url ?? record.thumbnailUrl);
      })
    : [];
  return [
    ...['src', 'imageUrl', 'referenceImageUrl', 'referenceUrl'].flatMap((key) => normalizeStringList(data[key])),
    ...normalizeStringList(data.imageUrls),
    ...normalizeStringList(data.storyboardFrames),
    ...clipUrls,
  ].filter((value, index, list) => list.indexOf(value) === index);
}

function nodeReferenceIds(node: CanvasNode): string[] {
  const data = node.data as Record<string, unknown>;
  return [
    ...normalizeStringList(data.imageId ?? data.image_id),
    ...normalizeStringList(data.referenceImageId),
    ...normalizeStringList(data.referenceImageIds),
    ...normalizeStringList(data.referenceAssetIds),
  ].filter((value, index, list) => list.indexOf(value) === index);
}

function generatedImageNodeId(image: Record<string, unknown>, index: number): string {
  const identity = toDisplayText(
    image.image_id
      ?? image.imageId
      ?? image.generation_id
      ?? image.generationId
      ?? image.image_path
      ?? image.imageUrl
      ?? image.url
      ?? `${image.shot_id ?? image.shotId ?? 'image'}:${index}`,
  );
  return `agent_image_${stableHash(identity)}`;
}

function shotNodeForImage(nodes: CanvasNode[], image: Record<string, unknown>): CanvasNode | undefined {
  const shotId = toDisplayText(image.shot_id ?? image.shotId);
  if (!shotId) return undefined;
  return nodes.find((node) => {
    const data = node.data as Record<string, unknown>;
    const isStoryboardTable = nodeCanvasType(node) === 'storyboardTableNode'
      && Array.isArray(data.rows)
      && data.rows.some((row) => (
        row && typeof row === 'object'
        && toDisplayText((row as Record<string, unknown>).id
          ?? (row as Record<string, unknown>).shotId
          ?? (row as Record<string, unknown>).shot_id) === shotId
      ));
    return ['shotContainer', 'shotNode'].includes(nodeCanvasType(node))
      && (
        toDisplayText(data.shotId ?? data.shot_id) === shotId
        || normalizeStringList(data.shotIds).includes(shotId)
        || node.id === shotId
      )
      || isStoryboardTable;
  });
}

function relationForGeneratedImage(source: CanvasNode): {
  type: 'generated_image' | 'reference' | 'derived_from';
  label: string;
} {
  const sourceType = nodeCanvasType(source);
  if (sourceType === 'shotContainer' || sourceType === 'shotNode') {
    return { type: 'generated_image', label: '生成画面' };
  }
  if (sourceType === 'imageNode') {
    return { type: 'reference', label: '参考图' };
  }
  return { type: 'derived_from', label: '派生' };
}

function applyComicGeneratedImages(payload: Record<string, unknown>): boolean {
  const store = useProjectStore.getState();
  const agentType = toDisplayText(payload.agent_type ?? payload.agentType).toLowerCase();
  const targetProjectId = toDisplayText(payload.project_id ?? payload.projectId);
  if (agentType !== 'comic' || (targetProjectId && targetProjectId !== store.project?.id)) {
    return false;
  }

  const images = Array.isArray(payload.images)
    ? payload.images.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    : [];
  if (images.length === 0 || !store.project?.id) return false;

  const nextNodes = [...store.canvasNodes];
  const nextEdges = [...store.canvasEdges];
  const completedShots = new Map<string, {
    imageUrl: string;
    prompt: string;
    imageId: string;
    referenceImages: string[];
    referenceImageIds: string[];
  }>();
  let applied = false;

  images.forEach((image, index) => {
    const src = toDisplayText(
      image.image_url
        ?? image.imageUrl
        ?? image.image_path
        ?? image.url
        ?? image.src,
    );
    if (!src) return;

    const imageShotId = toDisplayText(image.shot_id ?? image.shotId);
    const imageId = toDisplayText(image.image_id ?? image.imageId);
    const nodeId = generatedImageNodeId(image, index);
    const existing = nextNodes.find((node) => node.id === nodeId)
      ?? nextNodes.find((node) => {
        const data = node.data as Record<string, unknown>;
        return nodeCanvasType(node) === 'imageNode'
          && imageId
          && toDisplayText(data.imageId ?? data.image_id ?? data.generationId) === imageId;
      })
      // The chapter layout creates one stable pending image node per shot.
      // Reuse it instead of adding a second completed node when the provider
      // returns a new image id.
      ?? nextNodes.find((node) => {
        if (nodeCanvasType(node) !== 'imageNode' || !imageShotId) return false;
        const data = node.data as Record<string, unknown>;
        const shotId = toDisplayText(data.shotId ?? data.shot_id ?? data.rowId);
        const src = toDisplayText(data.src ?? data.imageUrl);
        return shotId === imageShotId && !src;
      })
      ?? nextNodes.find((node) => {
        if (nodeCanvasType(node) !== 'imageNode' || !imageShotId) return false;
        const data = node.data as Record<string, unknown>;
        return toDisplayText(data.shotId ?? data.shot_id ?? data.rowId) === imageShotId
          && toDisplayText(data.src ?? data.imageUrl) === src;
      });
    const targetId = existing?.id ?? nodeId;
    const rawInputClips = image.input_clips ?? image.inputClips;
    const inputClips: unknown[] = Array.isArray(rawInputClips) ? rawInputClips : [];
    const requestedIds = [
      ...normalizeStringList(image.source_node_ids ?? image.sourceNodeIds),
      ...normalizeStringList(image.input_node_ids ?? image.inputNodeIds),
      ...inputClips.flatMap((clip) => (
        clip && typeof clip === 'object'
          ? normalizeStringList((clip as Record<string, unknown>).id)
          : []
      )),
    ];
    const referenceUrls = normalizeStringList(
      image.reference_images ?? image.referenceImages ?? image.reference_urls ?? image.referenceUrls,
    );
    const referenceIds = normalizeStringList(
      image.reference_image_ids ?? image.referenceImageIds,
    );
    const sourceNodes = new Map<string, CanvasNode>();
    for (const node of nextNodes) {
      if (node.id === targetId) continue;
      if (
        requestedIds.includes(node.id)
        || referenceUrls.some((url) => nodeMediaUrls(node).includes(url))
        || referenceIds.some((id) => nodeReferenceIds(node).includes(id))
      ) {
        sourceNodes.set(node.id, node);
      }
    }
    const shotNode = shotNodeForImage(nextNodes, image);
    if (shotNode && shotNode.id !== targetId) sourceNodes.set(shotNode.id, shotNode);
    const resolvedSources = [...sourceNodes.values()];
    const sourceNode = resolvedSources.find((node) =>
      ['shotContainer', 'shotNode'].includes(nodeCanvasType(node)),
    ) ?? resolvedSources[0];
    const shotId = imageShotId || toDisplayText(
      (existing?.data as Record<string, unknown> | undefined)?.shotId
        ?? (existing?.data as Record<string, unknown> | undefined)?.rowId,
    );
    const width = Number(image.width) > 0 ? Number(image.width) : 480;
    const height = Number(image.height) > 0 ? Number(image.height) : 270;
    const sourceData = sourceNode?.data as Record<string, unknown> | undefined;
    const sourceWidth = Number(sourceData?.width ?? sourceNode?.width ?? 280) || 280;
    const siblingCount = nextNodes.filter((node) =>
      nodeCanvasType(node) === 'imageNode'
      && toDisplayText((node.data as Record<string, unknown>).shotId) === shotId,
    ).length;
    const position = sourceNode
      ? {
          x: Number(sourceNode.position?.x ?? 0) + sourceWidth + 60,
          y: Number(sourceNode.position?.y ?? 0) + siblingCount * (height + 40),
        }
      : {
          x: Math.max(0, ...nextNodes.map((node) => Number(node.position?.x ?? 0))) + 340,
          y: siblingCount * (height + 40),
        };
    const requestedSourceNodeIds = [...new Set([
      ...requestedIds,
      ...resolvedSources.map((node) => node.id),
    ])];
    const resolvedSourceNodeIds = resolvedSources.map((node) => node.id);
    const nextData = {
      ...(existing?.data ?? {}),
      type: 'imageNode',
      src,
      imageUrl: src,
      imageId: imageId || undefined,
      generationId: imageId || undefined,
      shotId: shotId || undefined,
      sceneId: toDisplayText(image.scene_id ?? image.sceneId) || undefined,
      prompt: toDisplayText(image.prompt),
      description: toDisplayText(image.prompt),
      width,
      height,
      status: 'completed',
      source: 'comic_agent',
      agentType: 'comic',
      generationMode: referenceUrls.length > 0 || resolvedSources.some((node) => nodeCanvasType(node) === 'imageNode')
        ? 'image_to_image'
        : 'storyboard_to_image',
      sourceNodeIds: requestedSourceNodeIds,
      resolvedSourceNodeIds,
      inputNodeIds: requestedSourceNodeIds,
      referenceImages: referenceUrls,
      referenceImageIds: referenceIds,
      inputClips,
    };
    const nextNode = existing
      ? { ...existing, data: nextData }
      : {
          id: nodeId,
          type: 'imageNode',
          position,
          data: nextData,
        } as CanvasNode;
    const existingIndex = nextNodes.findIndex((node) => node.id === nextNode.id);
    if (existingIndex >= 0) nextNodes[existingIndex] = nextNode as CanvasNode;
    else nextNodes.push(nextNode as CanvasNode);

    for (const source of resolvedSources) {
      const relation = relationForGeneratedImage(source);
      if (nextEdges.some((edge) =>
        edge.source === source.id
          && edge.target === nextNode.id
          && relationTypeOf(edge) === relation.type,
      )) continue;
      nextEdges.push({
        id: `edge_agent_image_${stableHash(`${source.id}|${nextNode.id}|${relation.type}`)}`,
        source: source.id,
        target: nextNode.id,
        type: 'relation',
        data: {
          relation: {
            ...relation,
            strength: 1,
            metadata: {
              generatedBy: 'comic_agent_generate_image',
              imageId: imageId || undefined,
            },
          },
        },
      });
    }

    for (const source of resolvedSources) {
      if (!['shotContainer', 'shotNode'].includes(nodeCanvasType(source))) continue;
      const sourceIndex = nextNodes.findIndex((node) => node.id === source.id);
      if (sourceIndex < 0) continue;
      const sourceNodeData = nextNodes[sourceIndex].data as Record<string, unknown>;
      const imageUrls = [...normalizeStringList(sourceNodeData.imageUrls), src]
        .filter((value, urlIndex, list) => list.indexOf(value) === urlIndex);
      nextNodes[sourceIndex] = {
        ...nextNodes[sourceIndex],
        data: {
          ...sourceNodeData,
          imageUrl: src,
          imageUrls,
          status: 'completed',
        } as unknown as CanvasNode['data'],
      } as CanvasNode;
    }
    if (shotId) {
      completedShots.set(shotId, {
        imageUrl: src,
        prompt: toDisplayText(image.prompt),
        imageId,
        referenceImages: referenceUrls,
        referenceImageIds: referenceIds,
      });
    }
    applied = true;
  });

  if (!applied) return false;
  const nextChapters = store.chapters.map((chapter) => ({
    ...chapter,
    shots: chapter.shots.map((shot) => {
      const update = completedShots.get(String(shot.id));
      if (!update) return shot;
      return {
        ...shot,
        imageUrl: update.imageUrl,
        status: 'completed' as const,
        prompt: update.prompt || shot.prompt,
        referenceImages: update.referenceImages.length
          ? update.referenceImages
          : shot.referenceImages,
        referenceImageIds: update.referenceImageIds.length
          ? update.referenceImageIds
          : shot.referenceImageIds,
      };
    }),
  }));
  for (let index = 0; index < nextNodes.length; index += 1) {
    const node = nextNodes[index];
    if (nodeCanvasType(node) !== 'storyboardTableNode') continue;
    const data = node.data as Record<string, unknown>;
    if (!Array.isArray(data.rows)) continue;
    const rows = data.rows.map((row) => {
      if (!row || typeof row !== 'object') return row;
      const rowData = row as Record<string, unknown>;
      const shotId = toDisplayText(rowData.id ?? rowData.shotId ?? rowData.shot_id);
      const update = completedShots.get(shotId);
      return update
        ? {
            ...rowData,
            imageUrl: update.imageUrl,
            status: 'completed',
            prompt: update.prompt || rowData.prompt,
          }
        : row;
    });
    nextNodes[index] = {
      ...node,
      data: { ...data, rows },
    } as CanvasNode;
  }
  store.pushState();
  store.setChapters(nextChapters);
  store.setCanvasState(
    nextNodes,
    nextEdges,
    store.canvasViewport,
    store.canvasProjectId || store.project.id,
  );
  store.syncCanvasContainersToChapters();
  persistProjectChapters();
  void store.persistCanvasState();
  return true;
}

function buildChapterFromParagraphs(paragraphs: string[], index: number): Chapter {
  const title = paragraphs[0]?.split('\n')[0]?.trim().slice(0, 40) || `第${index + 1}章`;
  const description = paragraphs.join('\n\n').trim();
  return {
    id: `ch_ai_${index + 1}`,
    index,
    title,
    description,
    shots: [],
  };
}

function normalizeShot(
  shot: Record<string, unknown>,
  index: number,
  chapterIndex: number,
  chapterId: string,
): Shot {
  const storyboardSpec = (
    shot.storyboardSpec && typeof shot.storyboardSpec === 'object'
      ? shot.storyboardSpec
      : {}
  ) as Record<string, unknown>;
  const description = toDisplayText(shot.description ?? shot.prompt ?? shot.label ?? shot.content);
  const prompt = toDisplayText(shot.prompt ?? shot.description ?? shot.label ?? shot.content) || description;
  const imageUrl = toDisplayText(shot.imageUrl ?? shot.image_url);
  const characterIds = normalizeStringList(shot.characterIds ?? shot.character_ids);
  const referenceImageIds = normalizeStringList(shot.referenceImageIds ?? shot.reference_image_ids);
  const referenceImages = normalizeStringList(
    shot.referenceImages
      ?? shot.reference_images
      ?? shot.referenceImageUrls
      ?? shot.reference_image_urls,
  );
  const referenceSources = Array.isArray(shot.referenceSources)
    ? shot.referenceSources
    : Array.isArray(shot.reference_sources) ? shot.reference_sources : [];
  return {
    id: toDisplayText(shot.id ?? shot.shotId ?? shot.shot_id) || genId(),
    chapterIndex,
    shotIndex: index,
    chapterId,
    description,
    prompt,
    imageUrl,
    status: toDisplayText(shot.status).toLowerCase() === 'completed' && imageUrl
      ? 'completed'
      : 'pending',
    characterIds,
    characterStageIds: normalizeStringList(shot.characterStageIds ?? shot.character_stage_ids),
    dialogue: toDisplayText(shot.dialogue),
    cameraAngle: toDisplayText(shot.cameraAngle ?? shot.camera),
    notes: toDisplayText(shot.notes ?? shot.narration),
    title: toDisplayText(shot.title ?? shot.label),
    sceneId: toDisplayText(shot.sceneId ?? shot.scene_id),
    referenceImageIds,
    referenceImages,
    referenceSources,
    videoPrompt: toDisplayText(
      shot.videoPrompt
      ?? shot.video_prompt
      ?? storyboardSpec.videoPrompt
      ?? storyboardSpec.video_prompt,
    ),
    audioUrl: toDisplayText(shot.audioUrl ?? shot.audio_url),
  };
}

function updateProjectCounts() {
  const store = useProjectStore.getState();
  const project = store.project;
  if (!project) return;

  const chapterCount = store.chapters.length;
  const shotCount = store.chapters.reduce((sum, chapter) => sum + chapter.shots.length, 0);
  const nextProject = {
    ...project,
    chapterCount,
    shotCount,
  };

  store.setProject(nextProject);
  store.setProjects(
    store.projects.map((item) => (
      item.id === project.id
        ? {
            ...item,
            chapterCount,
            shotCount,
          }
        : item
    )),
  );
}

function syncCanvasFromChapters() {
  const store = useProjectStore.getState();
  if (!store.project) return;
  store.syncCanvasFromChapters();
}

function persistProjectChapters(): void {
  const store = useProjectStore.getState();
  if (store.project?.id) {
    void store.syncChaptersToBackend(store.project.id);
  }
}

function characterNameKey(value: unknown): string {
  return toDisplayText(value)
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[（(]/g, '（')
    .replace(/[）)]/g, '）')
    .trim()
    .toLocaleLowerCase();
}

function characterIdentityText(value: unknown): string {
  const text = toDisplayText(value).trim();
  if (!text) return '';
  const contextWords = /正在|随后|然后|走进|走出|奔跑|跑向|回头|转身|看向|望向|注视|坐在|站在|躺在|拿着|握着|挥舞|对着|朝着|雨夜|车站|街道|房间|客厅|地牢|办公室|森林|门口/;
  return text
    .split(/[，,。；;、]/)
    .map((part) => part.trim())
    .filter((part) => part && !contextWords.test(part))
    .join('、');
}

function persistGeneratedCharacters(characters: Record<string, unknown>[]): void {
  const projectId = useProjectStore.getState().project?.id;
  if (!projectId || characters.length === 0) return;

  void (async () => {
    try {
      const existingResponse = await api.listCharacters(projectId);
      const existing = Array.isArray(existingResponse.data) ? existingResponse.data : [];
      const existingByName = new Map(
        existing
          .filter((item: any) => characterNameKey(item?.name))
          .map((item: any) => [characterNameKey(item?.name), item]),
      );
      const results = await Promise.allSettled(characters.map(async (character) => {
        const name = toDisplayText(character.name) || '未命名角色';
        const old = existingByName.get(characterNameKey(name));
        const payload = {
          name,
          description: characterIdentityText(character.description ?? character.prompt),
          role: toDisplayText(character.role) || 'supporting',
          traits: Array.isArray(character.traits) ? character.traits : [],
          imageUrl: toDisplayText(character.imageUrl) || toDisplayText(old?.imageUrl),
          confirmed: Boolean(character.confirmed),
          referenceImageIds: Array.isArray(character.referenceImageIds)
            ? character.referenceImageIds
            : (Array.isArray(old?.referenceImageIds) ? old.referenceImageIds : []),
          artStyle: toDisplayText(character.art_style ?? character.artStyle),
          clothingStyle: toDisplayText(character.clothing_style ?? character.clothingStyle)
            || toDisplayText(old?.clothingStyle),
        };
        return old?.id
          ? api.updateCharacter(projectId, String(old.id), payload)
          : api.createCharacter(projectId, payload).then((response) => {
            if (response?.code === 0 && response.data) {
              existingByName.set(characterNameKey(name), response.data);
            }
            return response;
          });
      }));
      const failures = results.filter((result) => result.status === 'rejected');
      const rejectedResponses = results.filter(
        (result) => result.status === 'fulfilled' && result.value?.code !== 0,
      );
      if (failures.length > 0 || rejectedResponses.length > 0) {
        throw new Error(`角色保存失败 ${failures.length + rejectedResponses.length} 项`);
      }
      await useProjectStore.getState().loadCharacterLibrary();
    } catch (error) {
      console.error('[chatBusinessActions] 保存角色失败:', error);
    }
  })();
}

function persistGeneratedScenes(scenes: Record<string, unknown>[]): void {
  const projectId = useProjectStore.getState().project?.id;
  if (!projectId || scenes.length === 0) return;

  void (async () => {
    try {
      const existingResponse = await api.listScenes(projectId);
      const existing = Array.isArray(existingResponse.data) ? existingResponse.data : [];
      const existingByName = new Map(
        existing.map((item: any) => [String(item?.name ?? '').trim(), item]),
      );
      const results = await Promise.allSettled(scenes.map(async (scene) => {
        const name = toDisplayText(scene.name) || '未命名场景';
        const payload = {
          name,
          description: toDisplayText(scene.description ?? scene.scene_desc),
          timeOfDay: toDisplayText(scene.era ?? scene.timeOfDay),
          mood: toDisplayText(scene.art_style ?? scene.mood),
          characterIds: Array.isArray(scene.characterIds) ? scene.characterIds : [],
          imageUrl: toDisplayText(scene.imageUrl),
          confirmed: Boolean(scene.confirmed),
        };
        const old = existingByName.get(name);
        return old?.id
          ? api.updateScene(projectId, String(old.id), payload)
          : api.createScene(projectId, payload);
      }));
      const failures = results.filter((result) => result.status === 'rejected');
      const rejectedResponses = results.filter(
        (result) => result.status === 'fulfilled' && result.value?.code !== 0,
      );
      if (failures.length > 0 || rejectedResponses.length > 0) {
        throw new Error(`场景保存失败 ${failures.length + rejectedResponses.length} 项`);
      }
      await useProjectStore.getState().loadSceneLibrary();
    } catch (error) {
      console.error('[chatBusinessActions] 保存场景失败:', error);
    }
  })();
}

function persistGeneratedAssets(assets: Record<string, unknown>[]): void {
  const projectId = useProjectStore.getState().project?.id;
  if (!projectId || assets.length === 0) return;

  void (async () => {
    try {
      const results = await Promise.allSettled(assets.map((asset) => api.createAsset({
        projectId,
        type: 'image',
        name: toDisplayText(asset.name) || '未命名资产',
        description: toDisplayText(asset.prompt ?? asset.description),
        tags: [toDisplayText(asset.category ?? 'planning')].filter(Boolean),
      })));
      const failures = results.filter((result) => result.status === 'rejected');
      const rejectedResponses = results.filter(
        (result) => result.status === 'fulfilled' && result.value?.code !== 0,
      );
      if (failures.length > 0 || rejectedResponses.length > 0) {
        throw new Error(`资产保存失败 ${failures.length + rejectedResponses.length} 项`);
      }
      await useProjectStore.getState().loadAssets();
    } catch (error) {
      console.error('[chatBusinessActions] 保存资产提示词失败:', error);
    }
  })();
}

function persistExtractedResourcesToLibraries(assets: Record<string, unknown>[]): void {
  const projectId = useProjectStore.getState().project?.id;
  if (!projectId || assets.length === 0) return;

  const getCategory = (asset: Record<string, unknown>): 'character' | 'scene' | 'other' => {
    const category = toDisplayText(asset.category ?? asset.type).toLowerCase();
    if (['character', '人物', '角色'].includes(category)) return 'character';
    if (['scene', '场景'].includes(category)) return 'scene';
    return 'other';
  };

  const characters = assets
    .filter((asset) => getCategory(asset) === 'character')
    .map((asset, index) => ({
      id: toDisplayText(asset.id) || `extracted-character-${Date.now()}-${index}`,
      projectId,
      name: toDisplayText(asset.name ?? asset.title) || '未命名角色',
      description: characterIdentityText(asset.description ?? asset.appearance ?? asset.prompt),
      role: toDisplayText(asset.role) || 'supporting',
      traits: Array.isArray(asset.traits) ? asset.traits.map(String) : [],
      imageUrl: toDisplayText(asset.imageUrl ?? asset.image_url),
      confirmed: Boolean(asset.confirmed),
      referenceImageIds: [],
      colorPalette: [],
      createdAt: Date.now(),
    }));

  const scenes = assets
    .filter((asset) => getCategory(asset) === 'scene')
    .map((asset, index) => ({
      id: toDisplayText(asset.id) || `extracted-scene-${Date.now()}-${index}`,
      projectId,
      name: toDisplayText(asset.name ?? asset.title) || '未命名场景',
      description: toDisplayText(asset.description ?? asset.location ?? asset.prompt),
      timeOfDay: toDisplayText(asset.timeOfDay ?? asset.time_of_day),
      mood: toDisplayText(asset.mood),
      characterIds: Array.isArray(asset.characterIds) ? asset.characterIds.map(String) : [],
      imageUrl: toDisplayText(asset.imageUrl ?? asset.image_url),
      confirmed: Boolean(asset.confirmed),
      createdAt: Date.now(),
    }));

  if (characters.length > 0) {
    const store = useProjectStore.getState();
    const existingByName = new Map(
      store.characterLibrary.map((item) => [characterNameKey(item.name), item]),
    );
    const hydratedCharacters = characters.map((character) => {
      const existing = existingByName.get(characterNameKey(character.name));
      return existing
        ? {
            ...character,
            id: existing.id,
            imageUrl: existing.imageUrl || character.imageUrl,
            referenceImageIds: existing.referenceImageIds || [],
          }
        : character;
    });
    store.addCharacters(hydratedCharacters as any);
    persistGeneratedCharacters(hydratedCharacters);
  }
  if (scenes.length > 0) {
    const store = useProjectStore.getState();
    store.addScenes(scenes as any);
    persistGeneratedScenes(scenes);
  }
}

export function applyChatBusinessAction(action: string, payload: Record<string, unknown>): boolean {
  const store = useProjectStore.getState();

  switch (action) {
    case 'create_comic_generated_images':
      return applyComicGeneratedImages(payload);

    case 'refresh_comic_canvas': {
      const agentType = toDisplayText(payload.agent_type ?? payload.agentType).toLowerCase();
      const targetProjectId = toDisplayText(payload.project_id ?? payload.projectId);
      if (agentType !== 'comic') return false;
      if (targetProjectId && targetProjectId !== store.project?.id) return false;
      void store.loadChapters({ syncCanvas: true });
      return true;
    }

    case 'update_canvas_nodes': {
      const updates = Array.isArray(payload.updates) ? payload.updates : [];
      const deleteNodeIds = new Set(
        toStringArray(payload.delete_node_ids ?? payload.deleteNodeIds),
      );
      const createNodes = Array.isArray(payload.create_nodes)
        ? payload.create_nodes
        : Array.isArray(payload.createNodes)
          ? payload.createNodes
          : [];
      const updateById = new Map<string, Record<string, unknown>>();
      const storyboardTableUpdates: Array<{
        nodeId: string;
        rows: StoryboardTableRow[];
      }> = [];
      for (const item of updates) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        const nodeId = toDisplayText(record.node_id ?? record.nodeId ?? record.id);
        const data = record.data && typeof record.data === 'object'
          ? record.data as Record<string, unknown>
          : {};
        if (!nodeId || Object.keys(data).length === 0) continue;
        updateById.set(nodeId, data);
        const targetNode = store.canvasNodes.find((node) => node.id === nodeId);
        const targetType = targetNode?.data?.type ?? targetNode?.type;
        if (
          targetType === 'storyboardTableNode'
          && Array.isArray(data.rows)
        ) {
          storyboardTableUpdates.push({
            nodeId,
            rows: data.rows as StoryboardTableRow[],
          });
        }
      }

      const normalizedCreated = createNodes
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, index) => {
          const rawData = item.data && typeof item.data === 'object'
            ? item.data as Record<string, unknown>
            : {};
          const id = toDisplayText(item.id ?? item.node_id ?? item.nodeId) || genId();
          const rawPosition = item.position && typeof item.position === 'object'
            ? item.position as Record<string, unknown>
            : {};
          const parentId = toDisplayText(
            item.parentId
              ?? item.parent_id
              ?? '',
          );
          const position = {
            x: Number(rawPosition.x ?? index * 340),
            y: Number(rawPosition.y ?? 0),
          };
          return {
            ...item,
            id,
            type: toDisplayText(item.type ?? rawData.type) || 'shotContainer',
            position,
            data: rawData,
            ...(parentId ? { parentId } : {}),
          } as CanvasNode;
        });
      const createdIds = new Set(normalizedCreated.map((node) => node.id));
      const nextNodes = store.canvasNodes
        .filter((node) => !deleteNodeIds.has(node.id))
        .map((node) => {
          const data = updateById.get(node.id);
          return data
            ? { ...node, data: { ...node.data, ...data } }
            : node;
        })
        .filter((node) => !createdIds.has(node.id))
        .concat(normalizedCreated);
      const nextEdges = store.canvasEdges.filter(
        (edge) => !deleteNodeIds.has(edge.source) && !deleteNodeIds.has(edge.target),
      );
      const applied = updateById.size > 0 || deleteNodeIds.size > 0 || normalizedCreated.length > 0;
      if (applied) {
        const laidOutNodes = placeNewCanvasNodes(
          nextNodes,
          normalizedCreated.map((node) => node.id),
          nextEdges,
        );
        store.setCanvasState(
          laidOutNodes,
          nextEdges,
          store.canvasViewport,
          store.canvasProjectId,
        );
        for (const update of storyboardTableUpdates) {
          store.syncStoryboardTableToChapters(update.nodeId, update.rows);
        }
        store.syncCanvasContainersToChapters();
        persistProjectChapters();
        void store.persistCanvasState();
      }
      return applied;
    }

    case 'split_script_chapters': {
      const chapters = Array.isArray(payload.chapters)
        ? payload.chapters.map((chapter: any, index: number) => ({
            id: toDisplayText(chapter.id ?? chapter.chapterId ?? `ch_ai_${index + 1}`),
            index,
            title: toDisplayText(chapter.title ?? `第${index + 1}章`) || `第${index + 1}章`,
            description: toDisplayText(chapter.content ?? chapter.description),
            shots: Array.isArray(chapter.shots)
              ? chapter.shots.map((shot: any, shotIndex: number) => normalizeShot(
                  shot,
                  shotIndex,
                  index,
                  toDisplayText(chapter.id ?? chapter.chapterId ?? `ch_ai_${index + 1}`),
                ))
              : [],
          }))
        : [];

      const paragraphs = toStringArray(payload.paragraphs);
      if (chapters.length > 0) {
        store.setChapters(chapters);
      } else if (paragraphs.length > 0) {
        const groupedChapters: Chapter[] = [];
        const chunkSize = 5;
        for (let i = 0; i < paragraphs.length; i += chunkSize) {
          groupedChapters.push(buildChapterFromParagraphs(paragraphs.slice(i, i + chunkSize), groupedChapters.length));
        }
        store.setChapters(groupedChapters);
      } else {
        return false;
      }

      updateProjectCounts();
      syncCanvasFromChapters();
      persistProjectChapters();
      return true;
    }

    case 'batch_create_shots': {
      const rawShots = Array.isArray(payload.shots) ? payload.shots : [];
      if (rawShots.length === 0) return false;

      const normalizedShots = rawShots.map((shot: any, index: number) => {
        const chapterId = toDisplayText(shot.chapterId ?? shot.chapter_id);
        const chapterIndex = Number.isFinite(Number(shot.chapterIndex ?? shot.chapter_index))
          ? Number(shot.chapterIndex ?? shot.chapter_index)
          : -1;
        const targetChapterId = chapterId
          || store.chapters[chapterIndex]?.id
          || (store.chapters.length === 1 ? store.chapters[0].id : '')
          || '';
        const targetChapterIndex = chapterIndex >= 0
          ? chapterIndex
          : store.chapters.findIndex((chapter) => chapter.id === targetChapterId);
        return normalizeShot(shot, index, targetChapterIndex >= 0 ? targetChapterIndex : 0, targetChapterId);
      });

      const invalidShots = normalizedShots.filter((shot) => (
        !shot.chapterId
        || !store.chapters.some((chapter) => chapter.id === shot.chapterId)
      ));
      if (invalidShots.length > 0) return false;
      store.addShots(normalizedShots);

      updateProjectCounts();
      syncCanvasFromChapters();
      persistProjectChapters();
      return true;
    }

    case 'batch_create_characters':
      if (Array.isArray(payload.characters)) {
        store.addCharacters(payload.characters as any);
        persistGeneratedCharacters(payload.characters as Record<string, unknown>[]);
        return true;
      }
      return false;

    case 'batch_create_scenes':
      if (Array.isArray(payload.scenes)) {
        store.addScenes(payload.scenes as any);
        persistGeneratedScenes(payload.scenes as Record<string, unknown>[]);
        return true;
      }
      return false;

    case 'batch_create_assets':
      if (Array.isArray(payload.assets)) {
        const assets = payload.assets as Record<string, unknown>[];
        store.setAssets(assets as any);
        if (String(payload.source ?? '') === 'ai_extract_resources') {
          persistExtractedResourcesToLibraries(assets);
        } else {
          persistGeneratedAssets(assets);
        }
        return true;
      }
      return false;

    case 'update_storyboard': {
      const shots = Array.isArray(payload.shots) ? payload.shots : [];
      if (shots.length === 0) return false;
      const currentChapters = store.chapters.length > 0
        ? store.chapters
        : [{
            id: 'ch_storyboard',
            index: 0,
            title: toDisplayText(payload.title ?? '分镜表'),
            description: toDisplayText(payload.subtitle ?? ''),
            shots: [],
          }];
      const chapterId = currentChapters[0]?.id || 'ch_storyboard';
      const nextChapters = currentChapters.map((chapter, chapterIndex) => (
        chapterIndex === 0
          ? {
              ...chapter,
              shots: shots.map((shot: any, shotIndex: number) => normalizeShot(
                shot,
                shotIndex,
                0,
                chapterId,
              )),
            }
          : chapter
      ));
      store.setChapters(nextChapters);
      updateProjectCounts();
      syncCanvasFromChapters();
      persistProjectChapters();
      return true;
    }

    case 'reorder_canvas_nodes': {
      const nodeIds = Array.isArray(payload.nodeIds)
        ? payload.nodeIds.map((id) => toDisplayText(id)).filter(Boolean)
        : [];
      if (nodeIds.length < 2) return false;

      const selectedNodes = nodeIds
        .map((nodeId) => store.canvasNodes.find((node) => node.id === nodeId))
        .filter(Boolean) as typeof store.canvasNodes;
      const shotIds = selectedNodes
        .map((node) => toDisplayText((node.data as any)?.shotId ?? node.id))
        .filter(Boolean);
      if (shotIds.length < 2) return false;

      const selectedShotIds = new Set(shotIds);
      const nextChapters = store.chapters.map((chapter) => {
        const ordered = shotIds
          .map((shotId) => chapter.shots.find((shot) => shot.id === shotId))
          .filter(Boolean) as Shot[];
        if (ordered.length < 2) return chapter;
        const remaining = chapter.shots.filter((shot) => !selectedShotIds.has(shot.id));
        return {
          ...chapter,
          shots: [...ordered, ...remaining].map((shot, index) => ({
            ...shot,
            chapterIndex: chapter.index,
            shotIndex: index,
          })),
        };
      });

      store.setChapters(nextChapters);
      updateProjectCounts();
      syncCanvasFromChapters();
      persistProjectChapters();
      return true;
    }

    default:
      return false;
  }
}
