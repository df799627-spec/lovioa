import { extractProjectUiState, getActiveStyleContext } from './projectMeta';
import { hasNodeStyleBinding } from './canvasStyle';

export interface CanvasGenerationGuardOptions {
  projectId?: string | null;
  requirementData?: unknown;
  nodeStyle?: unknown;
}

export interface CanvasStyleReminderEventDetail {
  projectId: string;
  handled: boolean;
  resolve: (allowed: boolean) => void;
}

const sessionReminderSeen = new Set<string>();

/**
 * Returns synchronously when no UI intervention is needed. When the
 * workspace handles the event, the returned promise resolves after the user
 * either selects a global style or explicitly continues without one.
 */
export function requestCanvasImageGeneration(
  options: CanvasGenerationGuardOptions,
): true | Promise<boolean> {
  const projectId = String(options.projectId ?? '').trim();
  if (!projectId) return true;

  const uiState = extractProjectUiState(options.requirementData);
  if (hasNodeStyleBinding(options.nodeStyle)) return true;
  if (getActiveStyleContext(options.requirementData) || uiState.styleReminderSeen || sessionReminderSeen.has(projectId)) {
    return true;
  }

  if (typeof window === 'undefined') return true;

  let settled = false;
  let resolvePromise: (allowed: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((resolve) => {
    resolvePromise = (allowed) => {
      if (settled) return;
      settled = true;
      resolve(allowed);
    };
  });
  const detail: CanvasStyleReminderEventDetail = {
    projectId,
    handled: false,
    resolve: resolvePromise,
  };

  window.dispatchEvent(new CustomEvent<CanvasStyleReminderEventDetail>(
    'workspace:requestGlobalStyle',
    { detail },
  ));

  // Store tests and embedded canvas consumers may not mount Workspace. In
  // that case the guard is intentionally non-blocking.
  if (!detail.handled) {
    resolvePromise(true);
    return true;
  }
  return promise;
}

export function markCanvasStyleReminderSeen(projectId: string): void {
  const normalizedProjectId = String(projectId).trim();
  if (normalizedProjectId) sessionReminderSeen.add(normalizedProjectId);
}
