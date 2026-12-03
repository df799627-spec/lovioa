/**
 * 项目上下文加载器 —— 在切换项目时自动清理旧项目的卡片状态
 * 并在切换前持久化当前项目的画布状态。
 */
import { useCardStore } from '../store/useCardStore';
import { useProjectStore } from '../store/useProjectStore';

/**
 * 切换项目时自动清理旧项目的卡片状态，
 * 并保存当前项目的画布状态到后端。
 * 在 `selectProjectContext` 或路由切换时调用。
 */
export async function switchProject(projectId: string): Promise<void> {
  const current = useCardStore.getState();
  const projectStore = useProjectStore.getState();
  const currentProjectId = projectStore.project?.id;

  if (currentProjectId && currentProjectId !== projectId) {
    // 切换了项目 —— 先保存当前项目画布
    await projectStore.persistCanvasState().catch((e) =>
      console.warn('[switchProject] 保存当前画布失败:', e),
    );
    // Do not render the old project's documents while the new project loads.
    projectStore.setProject(null);
  }

  // Keep the old project's bucket persisted, but expose only the selected
  // project's cards to renderers and action handlers.
  current.setActiveProject(projectId);
}
