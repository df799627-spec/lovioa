import type {
  AssetItem,
  CanvasInputClip,
  CharacterLibraryItem,
  SceneLibraryItem,
  StoryboardTableRow,
} from '../types';

function libraryAsset(
  item: CharacterLibraryItem | SceneLibraryItem,
  category: 'character' | 'scene',
): AssetItem {
  return {
    id: item.id,
    type: 'image',
    name: item.name,
    url: item.imageUrl || '',
    thumbnailUrl: item.imageUrl || '',
    createdAt: item.createdAt || Date.now(),
    category,
  };
}

/**
 * The project keeps uploaded/generated assets and the semantic character/
 * scene libraries separately. Storyboard references need one common list.
 */
export function buildStoryboardReferenceAssets(
  assets: AssetItem[],
  characters: CharacterLibraryItem[] = [],
  scenes: SceneLibraryItem[] = [],
): AssetItem[] {
  const result = [...(assets || [])];
  const keys = new Set(
    result
      .filter((asset) => asset.name?.trim() && asset.category)
      .map((asset) => `${asset.category}:${asset.name.trim().toLocaleLowerCase()}`),
  );

  for (const character of characters) {
    const key = `character:${character.name.trim().toLocaleLowerCase()}`;
    if (character.name?.trim() && !keys.has(key)) {
      result.push(libraryAsset(character, 'character'));
      keys.add(key);
    }
  }
  for (const scene of scenes) {
    const key = `scene:${scene.name.trim().toLocaleLowerCase()}`;
    if (scene.name?.trim() && !keys.has(key)) {
      result.push(libraryAsset(scene, 'scene'));
      keys.add(key);
    }
  }
  return result;
}

export interface StoryboardReferenceBinding {
  characterIds: string[];
  characterStageIds: string[];
  sceneId: string;
  referenceImageIds: string[];
  referenceImages: string[];
  referenceSources: Array<Record<string, unknown>>;
  inputClips: CanvasInputClip[];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
}

function uniqueStrings(values: string[]): string[] {
  return values.filter((value, index, list) => list.indexOf(value) === index);
}

function assetUrl(asset: AssetItem | undefined): string {
  return asset?.url || asset?.thumbnailUrl || '';
}

function assetThumbnailUrl(asset: AssetItem | undefined): string {
  return asset?.thumbnailUrl || asset?.url || '';
}

function normalizedName(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, '')
    .toLocaleLowerCase();
}

function findStructuredMentionAsset(
  mentionKey: string,
  assets: AssetItem[],
): AssetItem | undefined {
  const normalizedKey = normalizedName(mentionKey);
  const separatorIndex = normalizedKey.indexOf(':');
  const category = separatorIndex >= 0 ? normalizedKey.slice(0, separatorIndex) : '';
  const name = separatorIndex >= 0 ? normalizedKey.slice(separatorIndex + 1) : normalizedKey;

  return assets.find((asset) => {
    const assetName = normalizedName(asset.name);
    const assetCategory = normalizedName(asset.category);
    if (!assetName || assetName !== name) return false;
    return !category || !assetCategory || assetCategory === category;
  });
}

/**
 * Hide the internal storyboard asset protocol from user-facing table text.
 * The stored value stays untouched so generation and persistence keep using
 * the canonical token.
 */
export function formatStoryboardAssetMentionsForDisplay(
  value: string,
  assets: AssetItem[] = [],
): string {
  if (!value) return '';
  return String(value).replace(
    /@asset(?:\[([^\]\s]+)\]|:([^\s@，。！？,.;；：（）[\]【】<>"]+))/giu,
    (fullMatch, bracketKey, colonKey) => {
      const key = String(bracketKey || colonKey || '').trim();
      const parsed = findStructuredMentionAsset(key, assets);
      const fallbackName = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
      const displayName = String(parsed?.name || fallbackName).trim();
      return displayName ? `@${displayName}` : fullMatch;
    },
  );
}

/**
 * Restore structured tokens after a user edits the readable version.
 * Matching is intentionally limited to tokens that existed before editing;
 * ordinary text containing an @ sign is left alone.
 */
export function restoreStoryboardAssetMentions(
  value: string,
  previousValue: string,
  assets: AssetItem[] = [],
): string {
  if (!value || !previousValue) return value;
  const previousTokens = [...String(previousValue).matchAll(
    /@asset(?:\[([^\]\s]+)\]|:([^\s@，。！？,.;；：（）[\]【】<>"]+))/giu,
  )];
  if (previousTokens.length === 0) return value;

  let restored = String(value);
  let searchFrom = 0;
  previousTokens.forEach((match) => {
    const rawToken = String(match[0]);
    const key = String(match[1] || match[2] || '').trim();
    const parsed = findStructuredMentionAsset(key, assets);
    const fallbackName = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
    const displayToken = `@${String(parsed?.name || fallbackName).trim()}`;
    const tokenIndex = restored.indexOf(displayToken, searchFrom);
    if (tokenIndex < 0) return;
    restored = `${restored.slice(0, tokenIndex)}${rawToken}${restored.slice(tokenIndex + displayToken.length)}`;
    searchFrom = tokenIndex + rawToken.length;
  });
  return restored;
}

function matchesName(left: unknown, right: unknown): boolean {
  const a = normalizedName(left);
  const b = normalizedName(right);
  return Boolean(a && b && (a.includes(b) || b.includes(a)));
}

/**
 * Resolve a storyboard row into durable reference images and editable clips.
 * IDs are preferred; names remain a compatibility fallback for model output
 * that only contains scene/character text.
 */
export function resolveStoryboardReferenceBinding(
  row: Partial<StoryboardTableRow> & Record<string, unknown>,
  assets: AssetItem[] = [],
  characters: CharacterLibraryItem[] = [],
  scenes: SceneLibraryItem[] = [],
): StoryboardReferenceBinding {
  const assetById = new Map(assets.map((asset) => [String(asset.id), asset]));
  const characterById = new Map(characters.map((character) => [String(character.id), character]));
  const sceneById = new Map(scenes.map((scene) => [String(scene.id), scene]));
  const rowCharacterIds = stringList(row.characterIds ?? row.character_ids);
  const rowCharacterNames = String(row.characters ?? '')
    .split(/[,，、/]/)
    .map((value) => value.trim())
    .filter(Boolean);
  const rowCharacterStageIds = stringList(
    row.characterStageIds ?? row.character_stage_ids,
  );
  const selectedCharacters = [
    ...rowCharacterIds
      .map((id) => characterById.get(id))
      .filter((item): item is CharacterLibraryItem => Boolean(item)),
    ...characters.filter((character) => (
      !rowCharacterIds.includes(String(character.id))
      && rowCharacterNames.some((name) => matchesName(character.name, name))
    )),
  ].filter((character, index, list) => (
    list.findIndex((item) => item.id === character.id) === index
  ));
  const selectedStages = characters
    .flatMap((character) => character.stages || [])
    .filter((stage) => rowCharacterStageIds.includes(String(stage.id)));

  const rowSceneId = String(row.sceneId ?? row.scene_id ?? '').trim();
  const rowSceneText = String(row.scene ?? '').trim();
  const selectedScene = sceneById.get(rowSceneId)
    || scenes.find((scene) => matchesName(scene.name, rowSceneText));
  const excludedReferenceIds = new Set(
    stringList(row.excludedReferenceIds ?? row.excluded_reference_ids),
  );
  const excludedReferenceClipIds = new Set(
    stringList(row.excludedReferenceClipIds ?? row.excluded_reference_clip_ids),
  );
  const matchedCharacterAssets = matchCharactersToAssets(
    String(row.characters ?? ''),
    assets,
  );
  const matchedSceneAssets = matchScenesToAssets(
    String(row.scene ?? ''),
    assets,
  );

  const referenceImageIds: string[] = [];
  const referenceImages: string[] = [];
  const referenceSources: Array<Record<string, unknown>> = [];
  const inputClips: CanvasInputClip[] = [];
  const seenReferenceKeys = new Set<string>();

  const addReference = (params: {
    sourceKind: 'character' | 'scene' | 'storyboard';
    sourceId: string;
    sourceName: string;
    referenceId?: string;
    fallbackUrl?: string;
    index: number;
  }) => {
    const referenceId = String(params.referenceId ?? '').trim();
    if (referenceId && excludedReferenceIds.has(referenceId)) return;
    const clipId = `storyboard-${params.sourceKind}-${params.sourceId}-${referenceId || params.index}`;
    if (excludedReferenceClipIds.has(clipId)) return;
    const resolvedAsset = referenceId ? assetById.get(referenceId) : undefined;
    const url = assetUrl(resolvedAsset) || String(params.fallbackUrl ?? '').trim();
    const thumbnailUrl = assetThumbnailUrl(resolvedAsset) || url;
    const key = referenceId || `${params.sourceKind}:${params.sourceId}:${url}`;
    if (!url && !referenceId) return;
    if (seenReferenceKeys.has(key)) return;
    seenReferenceKeys.add(key);

    if (referenceId) referenceImageIds.push(referenceId);
    if (url) referenceImages.push(url);
    referenceSources.push({
      kind: params.sourceKind,
      name: params.sourceName,
      assetId: referenceId || undefined,
      url,
      ...(params.sourceKind === 'character'
        ? { characterId: params.sourceId }
        : params.sourceKind === 'scene'
          ? { sceneId: params.sourceId }
          : {}),
    });
    inputClips.push({
      id: clipId,
      nodeType: 'referenceAsset',
      label: params.sourceName,
      kind: 'image',
      ...(url ? { url, thumbnailUrl } : {}),
      ...(referenceId ? { assetIds: [referenceId] } : {}),
    });
  };

  selectedCharacters.forEach((character) => {
    const stages = (character.stages || []).filter((stage) => (
      rowCharacterStageIds.includes(String(stage.id))
    ));
    const ids = uniqueStrings([
      ...stringList(character.referenceImageIds),
      ...stringList(stages.flatMap((stage) => stage.referenceImageIds || [])),
    ]);
    if (ids.length > 0) {
      ids.forEach((referenceId, index) => addReference({
        sourceKind: 'character',
        sourceId: character.id,
        sourceName: character.name,
        referenceId,
        fallbackUrl: index === 0 ? character.imageUrl : '',
        index,
      }));
    } else {
      addReference({
        sourceKind: 'character',
        sourceId: character.id,
        sourceName: character.name,
        fallbackUrl: character.imageUrl,
        index: 0,
      });
    }
  });

  if (selectedScene) {
    const ids = uniqueStrings(selectedScene.referenceImageIds || []);
    if (ids.length > 0) {
      ids.forEach((referenceId, index) => addReference({
        sourceKind: 'scene',
        sourceId: selectedScene.id,
        sourceName: selectedScene.name,
        referenceId,
        fallbackUrl: index === 0 ? selectedScene.imageUrl : '',
        index,
      }));
    } else {
      addReference({
        sourceKind: 'scene',
        sourceId: selectedScene.id,
        sourceName: selectedScene.name,
        fallbackUrl: selectedScene.imageUrl,
        index: 0,
      });
    }
  }

  const storyboardReferences = Array.isArray(row.storyboardReferenceImages)
    ? row.storyboardReferenceImages
      .filter((reference) => Boolean(reference && typeof reference === 'object'))
      .map((reference) => reference as Record<string, unknown>)
    : [];
  storyboardReferences.forEach((reference, index) => addReference({
    sourceKind: 'storyboard',
    sourceId: String(reference.assetId ?? reference.resourceId ?? `row-${index + 1}`),
    sourceName: String(reference.name ?? '分镜参考图'),
    referenceId: String(reference.assetId ?? '').trim() || undefined,
    fallbackUrl: String(reference.url ?? '').trim(),
    index,
  }));

  matchedCharacterAssets
    .filter((asset) => !characterById.has(String(asset.id)))
    .forEach((asset, index) => addReference({
    sourceKind: 'character',
    sourceId: asset.id,
    sourceName: asset.name,
    referenceId: asset.id,
    fallbackUrl: assetUrl(asset),
    index,
  }));
  matchedSceneAssets
    .filter((asset) => !sceneById.has(String(asset.id)))
    .forEach((asset, index) => addReference({
    sourceKind: 'scene',
    sourceId: asset.id,
    sourceName: asset.name,
    referenceId: asset.id,
    fallbackUrl: assetUrl(asset),
    index,
  }));

  const directReferenceIds = stringList(row.referenceImageIds ?? row.reference_image_ids);
  const directReferenceImages = stringList(row.referenceImages ?? row.reference_images);
  directReferenceIds.forEach((referenceId, index) => addReference({
    sourceKind: 'storyboard',
    sourceId: rowSceneId || 'row',
    sourceName: rowSceneText || '分镜参考',
    referenceId,
    fallbackUrl: directReferenceImages[index],
    index,
  }));
  directReferenceImages.forEach((url, index) => {
    if (directReferenceIds[index]) return;
    addReference({
      sourceKind: 'storyboard',
      sourceId: rowSceneId || 'row',
      sourceName: rowSceneText || '分镜参考',
      fallbackUrl: url,
      index,
    });
  });
  const rowImageUrl = String(
    row.storyboardUrl ?? row.imageUrl ?? row.referenceImageUrl ?? '',
  ).trim();
  if (rowImageUrl) {
    const rowId = String(row.id ?? row.shotId ?? 'row');
    const shotClipId = `storyboard-shot-${rowId}`;
    if (!excludedReferenceClipIds.has(shotClipId)) {
      addReference({
        sourceKind: 'storyboard',
        sourceId: rowId,
        sourceName: '分镜首帧',
        fallbackUrl: rowImageUrl,
        index: 0,
      });
    }
  }
  const existingInputClips = Array.isArray(row.inputClips)
    ? row.inputClips.filter((clip): clip is CanvasInputClip => (
      Boolean(clip && typeof clip === 'object' && String((clip as CanvasInputClip).id ?? '').trim())
    ))
    : [];

  return {
    characterIds: uniqueStrings([
      ...rowCharacterIds,
      ...selectedCharacters.map((character) => character.id),
    ]),
    characterStageIds: uniqueStrings([
      ...rowCharacterStageIds,
      ...selectedStages.map((stage) => stage.id),
    ]),
    sceneId: selectedScene?.id || rowSceneId,
    referenceImageIds: uniqueStrings(referenceImageIds),
    referenceImages: uniqueStrings(referenceImages),
    referenceSources,
    inputClips: [
      ...existingInputClips,
      ...inputClips,
    ].filter((clip, index, list) => (
      list.findIndex((candidate) => candidate.id === clip.id) === index
    )),
  };
}

export function assetPreviewUrl(asset: AssetItem): string {
  return asset.thumbnailUrl || asset.url || '';
}

/**
 * Finds named character/scene assets mentioned inline in a shot description.
 * Longest names win so "林越（少年）" is not split by a shorter alias first.
 */
export function findAssetsMentionedInText(
  text: string,
  assets: AssetItem[],
  categories: string[] = ['character', 'scene'],
): AssetItem[] {
  if (!text?.trim() || !assets?.length) return [];

  const normalizedText = text.toLocaleLowerCase();
  return assets
    .filter((asset) => categories.includes(asset.category ?? '') && asset.name?.trim())
    .filter((asset) => normalizedText.includes(asset.name.trim().toLocaleLowerCase()))
    .sort((a, b) => b.name.trim().length - a.name.trim().length);
}

/**
 * Match character names from a comma/separator-delimited text against the asset library.
 * Returns matched assets sorted by relevance.
 */
export function matchCharactersToAssets(
  charactersText: string,
  assets: AssetItem[],
): AssetItem[] {
  if (!charactersText?.trim() || !assets?.length) return [];

  // Split character text by common separators
  const names = charactersText
    .split(/[,，、/]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (names.length === 0) return [];

  // Filter assets that are character type
  const characterAssets = assets.filter((a) => a.category === 'character');

  // Match each name against asset names (case-insensitive)
  const matched = new Set<string>();
  const result: AssetItem[] = [];

  for (const name of names) {
    for (const asset of characterAssets) {
      if (matched.has(asset.id)) continue;
      const assetName = asset.name?.toLowerCase() ?? '';
      const nameLower = name.toLowerCase();
      if (assetName.includes(nameLower) || nameLower.includes(assetName)) {
        result.push(asset);
        matched.add(asset.id);
      }
    }
  }

  return result;
}

/**
 * Match scene names from text against the asset library.
 */
export function matchScenesToAssets(
  sceneText: string,
  assets: AssetItem[],
): AssetItem[] {
  if (!sceneText?.trim() || !assets?.length) return [];

  const sceneName = sceneText.trim().toLowerCase();
  const sceneAssets = assets.filter((a) => a.category === 'scene');

  return sceneAssets.filter((asset) => {
    const assetName = asset.name?.toLowerCase() ?? '';
    return assetName.includes(sceneName) || sceneName.includes(assetName);
  });
}

/**
 * Match prop names from text against the asset library.
 */
export function matchPropsToAssets(
  propsText: string,
  assets: AssetItem[],
): AssetItem[] {
  if (!propsText?.trim() || !assets?.length) return [];

  const names = propsText
    .split(/[,，、/]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (names.length === 0) return [];

  const propAssets = assets.filter((a) => a.category === 'prop');
  const matched = new Set<string>();
  const result: AssetItem[] = [];

  for (const name of names) {
    for (const asset of propAssets) {
      if (matched.has(asset.id)) continue;
      const assetName = asset.name?.toLowerCase() ?? '';
      const nameLower = name.toLowerCase();
      if (assetName.includes(nameLower) || nameLower.includes(assetName)) {
        result.push(asset);
        matched.add(asset.id);
      }
    }
  }

  return result;
}
