import type { ActiveStyleContext } from './projectMeta';
import type { CanvasStyleBinding } from '../types';

type CanvasStyleData = Partial<CanvasStyleBinding> & Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function hasNodeStyleBinding(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as CanvasStyleData;
  if (data.styleScope === 'inherit' || data.styleScope === 'project') return false;
  return Boolean(
    text(data.styleId)
    || text(data.styleName)
    || text(data.stylePrompt)
    || text(data.style)
    || text(data.styleLock)
    || text(data.styleReferenceImageUrl),
  );
}

/**
 * Resolve the style that will be sent to a generation request.
 *
 * A node binding is intentionally checked before the project binding. Legacy
 * nodes without styleScope but with style fields remain node-local for
 * backwards compatibility; new project snapshots use styleScope=project.
 */
export function resolveCanvasStyleBinding(
  nodeValue: unknown,
  projectStyle?: ActiveStyleContext,
): CanvasStyleBinding | undefined {
  const data = (
    nodeValue && typeof nodeValue === 'object' && !Array.isArray(nodeValue)
      ? nodeValue
      : {}
  ) as CanvasStyleData;
  const scope = data.styleScope;

  if (scope !== 'inherit' && scope !== 'project' && hasNodeStyleBinding(data)) {
    const prompt = text(data.stylePrompt) || text(data.style);
    const lock = text(data.styleLock) || prompt;
    return {
      styleScope: 'node',
      ...(text(data.styleId) ? { styleId: text(data.styleId) } : {}),
      ...(text(data.styleName) ? { styleName: text(data.styleName) } : {}),
      ...(prompt ? { stylePrompt: prompt, style: prompt } : {}),
      ...(text(data.styleReferenceImageUrl)
        ? { styleReferenceImageUrl: text(data.styleReferenceImageUrl) }
        : {}),
      ...(lock ? { styleLock: lock } : {}),
      ...(text(data.styleLockHash) ? { styleLockHash: text(data.styleLockHash) } : {}),
    };
  }

  if (!projectStyle) return undefined;
  return {
    styleScope: 'project',
    ...(projectStyle.id ? { styleId: projectStyle.id } : {}),
    ...(projectStyle.name ? { styleName: projectStyle.name } : {}),
    ...(projectStyle.prompt ? { stylePrompt: projectStyle.prompt, style: projectStyle.prompt } : {}),
    ...(projectStyle.previewImageUrl
      ? { styleReferenceImageUrl: projectStyle.previewImageUrl }
      : {}),
    ...(projectStyle.styleLock
      ? { styleLock: projectStyle.styleLock }
      : projectStyle.prompt
        ? { styleLock: projectStyle.prompt }
        : {}),
    ...(projectStyle.styleLockHash ? { styleLockHash: projectStyle.styleLockHash } : {}),
    ...(projectStyle.styleLock ? { projectStyleLock: projectStyle.styleLock } : {}),
    ...(projectStyle.previewImageUrl
      ? { projectStyleReferenceImage: projectStyle.previewImageUrl }
      : {}),
  };
}
