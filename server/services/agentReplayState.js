function mergeItems(currentItems, nextItems) {
  const merged = new Map(
    (Array.isArray(currentItems) ? currentItems : [])
      .filter(item => item?.id)
      .map(item => [String(item.id), item]),
  );
  (Array.isArray(nextItems) ? nextItems : [])
    .filter(item => item?.id)
    .forEach(item => merged.set(String(item.id), item));
  return [...merged.values()];
}

export function applyAgentToolResultToContext(context, tool, result) {
  if (!context || !result || result.ok === false) return context;

  if (tool === 'create_storyboard' && result.type === 'storyboard') {
    const storyboard = result.storyboard || {};
    return {
      ...context,
      storyboardShots: mergeItems(context.storyboardShots, storyboard.shots),
      referenceAssets: mergeItems(context.referenceAssets, storyboard.referenceAssets),
    };
  }

  if (
    ['write_file', 'write', 'edit'].includes(tool)
    && result.type === 'file_write'
    && result.file?.id
  ) {
    return {
      ...context,
      files: mergeItems(context.files, [result.file]),
      agentFileIds: [...new Set([
        ...(Array.isArray(context.agentFileIds) ? context.agentFileIds : []),
        String(result.file.id),
      ])],
    };
  }

  if (tool === 'delete_image' && result.type === 'delete_request') {
    const deletedIds = new Set(
      (Array.isArray(result.imageIds) ? result.imageIds : [])
        .map(id => String(id || '').trim())
        .filter(Boolean),
    );
    return {
      ...context,
      images: (Array.isArray(context.images) ? context.images : [])
        .filter(image => !deletedIds.has(String(image?.id || ''))),
      workspaceImages: (Array.isArray(context.workspaceImages) ? context.workspaceImages : [])
        .filter(image => !deletedIds.has(String(image?.id || ''))),
      clipImageIds: (Array.isArray(context.clipImageIds) ? context.clipImageIds : [])
        .filter(id => !deletedIds.has(String(id || ''))),
    };
  }

  if (tool === 'delete_storyboard' && result.type === 'delete_request') {
    const deletedShotIds = new Set(
      (Array.isArray(result.shotIds) ? result.shotIds : [])
        .map(id => String(id || '').trim())
        .filter(Boolean),
    );
    const deletedAssetIds = new Set(
      (Array.isArray(result.referenceAssetIds) ? result.referenceAssetIds : [])
        .map(id => String(id || '').trim())
        .filter(Boolean),
    );
    const storyboardShots = (Array.isArray(context.storyboardShots) ? context.storyboardShots : [])
      .filter(shot => !deletedShotIds.has(String(shot?.id || '')));
    const referenceAssets = (Array.isArray(context.referenceAssets) ? context.referenceAssets : [])
      .filter(asset => !deletedAssetIds.has(String(asset?.id || '')));
    const activeShotId = String(context.activeShotId || context.activeShot?.id || '');
    if (!deletedShotIds.has(activeShotId)) {
      return { ...context, storyboardShots, referenceAssets };
    }
    return {
      ...context,
      storyboardShots,
      referenceAssets,
      activeShotId: storyboardShots[0]?.id || '',
      activeShot: storyboardShots[0] || null,
    };
  }

  return context;
}
