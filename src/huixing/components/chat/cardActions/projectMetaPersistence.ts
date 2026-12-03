import api from '../../../api/client';
import { buildProjectRequirementData } from '../../../lib/projectMeta';
import { useProjectStore } from '../../../store/useProjectStore';
import type { ProjectUiState } from '../../../lib/projectMeta';

const pendingWrites = new Map<string, Promise<void>>();

/**
 * Persist workflow state in the project so chat cards survive refresh/reload.
 * The card store is intentionally ephemeral; requirementData is the durable
 * cross-page state channel already used by the project API.
 */
export async function persistProjectUiState(
  projectId: string,
  updates: Partial<ProjectUiState>,
): Promise<void> {
  const previous = pendingWrites.get(projectId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const store = useProjectStore.getState();
    const currentProject = store.project?.id === projectId
      ? store.project
      : store.projects.find((project) => project.id === projectId) ?? null;
    const requirementData = buildProjectRequirementData(currentProject?.requirementData, updates);
    const response = await api.updateProject(projectId, {
      requirementData,
      ...(currentProject?.stateVersion
        ? { stateVersion: currentProject.stateVersion }
        : {}),
    });

    if (response.code !== 0) {
      throw new Error(response.message || '项目状态保存失败');
    }

    const nextVersion = Number(response.data?.stateVersion ?? response.data?.state_version);
    const patch = {
      requirementData,
      ...(nextVersion > 0 ? { stateVersion: nextVersion } : {}),
    } as any;
    if (store.project?.id === projectId) {
      store.setProject({ ...store.project, ...patch });
    }
    store.setProjects(store.projects.map((project) => (
      project.id === projectId ? { ...project, ...patch } : project
    )));
  });
  pendingWrites.set(projectId, next);
  try {
    await next;
  } finally {
    if (pendingWrites.get(projectId) === next) {
      pendingWrites.delete(projectId);
    }
  }
}
