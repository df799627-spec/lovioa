import React, { useState, useEffect } from 'react';
import { X, Plus, Image, Sun, Moon, CloudSun, Sunset, Pencil, Trash2 } from 'lucide-react';
import api from '../../api/client';
import type { SceneLibraryItem } from '../../types';
import ConfirmDialog from '../ConfirmDialog';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface SceneLibraryProps {
  projectId: string;
  onSceneSelect?: (scene: SceneLibraryItem) => void;
  selectedSceneIds?: string[];
  fallbackScenes?: SceneLibraryItem[];
}

const TIME_LABELS: Record<string, string> = {
  morning: '清晨',
  day: '白天',
  evening: '傍晚',
  night: '夜晚',
};

const MOOD_LABELS: Record<string, string> = {
  happy: '欢乐',
  sad: '悲伤',
  tense: '紧张',
  peaceful: '宁静',
  mysterious: '神秘',
  romantic: '浪漫',
  epic: '宏大',
};

const TIME_ICONS: Record<string, React.ReactNode> = {
  morning: <Sun size={14} />,
  day: <CloudSun size={14} />,
  evening: <Sunset size={14} />,
  night: <Moon size={14} />,
};

export function SceneLibrary({
  projectId,
  onSceneSelect,
  selectedSceneIds = [],
  fallbackScenes = [],
}: SceneLibraryProps) {
  const [scenes, setScenes] = useState<SceneLibraryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingScene, setEditingScene] = useState<SceneLibraryItem | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [formData, setFormData] = useState<Partial<SceneLibraryItem>>({
    name: '',
    description: '',
    timeOfDay: '',
    mood: '',
    characterIds: [],
  });
  const [deleteTarget, setDeleteTarget] = useState<SceneLibraryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadScenes();
  }, [projectId]);

  const loadScenes = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listScenes(projectId);
      if (res.code === 0 && Array.isArray(res.data)) {
        const normalized = res.data.map((s: any) => ({
          id: s.id,
          projectId: s.projectId ?? s.project_id ?? projectId,
          name: s.name || '',
          description: s.description || '',
          timeOfDay: s.timeOfDay || s.time_of_day || '',
          mood: s.mood || '',
          characterIds: Array.isArray(s.characterIds) ? s.characterIds : [],
          imageUrl: s.imageUrl || s.image_url || '',
          confirmed: s.confirmed || false,
          createdAt: s.createdAt ? new Date(s.createdAt).getTime() : Date.now(),
          updatedAt: s.updatedAt ? new Date(s.updatedAt).getTime() : undefined,
        }));
        setScenes(normalized);
      } else {
        setError(res.message || '加载场景列表失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载场景列表失败');
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!formData.name?.trim()) {
      setError('场景名称不能为空');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.createScene(projectId, {
        name: formData.name,
        description: formData.description,
        timeOfDay: formData.timeOfDay,
        mood: formData.mood,
        characterIds: formData.characterIds,
        confirmed: false,
      });

      if (res.code === 0 && res.data) {
        const newScene: SceneLibraryItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? projectId,
          name: res.data.name || '',
          description: res.data.description || '',
          timeOfDay: res.data.timeOfDay || '',
          mood: res.data.mood || '',
          characterIds: Array.isArray(res.data.characterIds) ? res.data.characterIds : [],
          imageUrl: res.data.imageUrl || '',
          confirmed: res.data.confirmed || false,
          createdAt: res.data.createdAt ? new Date(res.data.createdAt).getTime() : Date.now(),
        };
        setScenes([newScene, ...scenes]);
        setShowCreateDialog(false);
        resetFormData();
      } else {
        setError(res.message || '创建场景失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建场景失败');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingScene || !formData.name?.trim()) {
      setError('场景名称不能为空');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.updateScene(projectId, editingScene.id, {
        name: formData.name,
        description: formData.description,
        timeOfDay: formData.timeOfDay,
        mood: formData.mood,
        characterIds: formData.characterIds,
      });

      if (res.code === 0 && res.data) {
        const updatedScene: SceneLibraryItem = {
          ...editingScene,
          name: res.data.name || '',
          description: res.data.description || '',
          timeOfDay: res.data.timeOfDay || '',
          mood: res.data.mood || '',
          characterIds: Array.isArray(res.data.characterIds) ? res.data.characterIds : [],
          updatedAt: Date.now(),
        };
        setScenes(scenes.map(s => s.id === editingScene.id ? updatedScene : s));
        setEditingScene(null);
        resetFormData();
      } else {
        setError(res.message || '更新场景失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新场景失败');
    } finally {
      setLoading(false);
    }
  };

  const requestDelete = (sceneId: string) => {
    const scene = scenes.find((item) => item.id === sceneId);
    if (scene) setDeleteTarget(scene);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setLoading(true);
    setError(null);
    try {
      const res = await api.deleteScene(projectId, deleteTarget.id);
      if (res.code === 0) {
        setScenes(scenes.filter(s => s.id !== deleteTarget.id));
      } else {
        setError(res.message || '删除场景失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除场景失败');
    } finally {
      setLoading(false);
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const resetFormData = () => {
    setFormData({
      name: '',
      description: '',
      timeOfDay: '',
      mood: '',
      characterIds: [],
    });
    setError(null);
  };

  const visibleScenes = scenes.length > 0 ? scenes : fallbackScenes;

  const openEditDialog = (scene: SceneLibraryItem) => {
    setEditingScene(scene);
    setFormData({
      name: scene.name,
      description: scene.description || '',
      timeOfDay: scene.timeOfDay || '',
      mood: scene.mood || '',
      characterIds: scene.characterIds || [],
    });
  };

  const renderDialog = () => {
    if (!showCreateDialog && !editingScene) return null;

    const isEdit = !!editingScene;
    const title = isEdit ? '编辑场景' : '创建场景';

    return (
      <div className="fixed inset-0 bg-[var(--color-overlay-soft)] flex items-center justify-center z-50">
        <div className="bg-[var(--color-bg-primary)] rounded-[var(--r-sm)] w-full max-w-lg max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between p-4 border-b border-[var(--color-border-default)]">
            <h2 className="text-xl font-semibold text-[var(--color-text-primary)]">{title}</h2>
            <button
              onClick={() => {
                setShowCreateDialog(false);
                setEditingScene(null);
                resetFormData();
              }}
              className="p-1 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 space-y-4">
            {error && (
              <div className="bg-[var(--color-danger-muted)] text-[var(--color-danger)] p-3 rounded-[var(--r-sm)]">
                {error}
              </div>
            )}

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                场景名称 *
              </label>
              <input
                type="text"
                value={formData.name || ''}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                placeholder="例如：天台相遇、密室推理"
              />
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                场景描述
              </label>
              <textarea
                value={formData.description || ''}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)] min-h-[80px]"
                placeholder="描述场景的环境、氛围等"
              />
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                时间段
              </label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(TIME_LABELS).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFormData({ ...formData, timeOfDay: key })}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-base border transition ${
                      formData.timeOfDay === key
                        ? 'bg-[var(--color-info)] text-[var(--color-on-solid)] border-[var(--color-info)]'
                        : 'bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] border-[var(--color-border-default)] hover:bg-[var(--color-bg-hover)]'
                    }`}
                  >
                    {TIME_ICONS[key]}
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                <StudioAICoreIcon size={16} className="inline mr-1" />
                氛围
              </label>
              <div className="flex flex-wrap gap-2">
                {Object.entries(MOOD_LABELS).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFormData({ ...formData, mood: key })}
                    className={`px-3 py-1.5 rounded-[var(--r-sm)] text-base border transition ${
                      formData.mood === key
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)] border-[var(--color-accent)]'
                        : 'bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] border-[var(--color-border-default)] hover:bg-[var(--color-bg-hover)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 p-4 border-t border-[var(--color-border-default)]">
            <button
              onClick={() => {
                setShowCreateDialog(false);
                setEditingScene(null);
                resetFormData();
              }}
              className="px-4 py-2 border border-[var(--color-border-default)] rounded-[var(--r-sm)] hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)]"
            >
              取消
            </button>
            <button
              onClick={isEdit ? handleUpdate : handleCreate}
              disabled={loading}
              className="px-4 py-2 bg-[var(--color-info)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] hover:bg-[var(--color-action-hover)] disabled:opacity-50"
            >
              {loading ? '处理中...' : (isEdit ? '保存' : '创建')}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="left-library-panel h-full flex flex-col">
      <div className="left-library-header flex items-center justify-between px-1 pb-3">
        <div className="flex items-center gap-2">
          <Image className="h-4 w-4 text-[var(--color-canvas-accent)]" />
          <h2 className="text-xs font-bold tracking-wide text-[var(--color-text-secondary)]">场景库</h2>
          <span className="left-library-count rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-1.5 py-0.5 text-xs leading-none text-[var(--color-text-tertiary)]">
            {visibleScenes.length}
          </span>
        </div>
        <button
          onClick={() => setShowCreateDialog(true)}
          className="left-library-create flex items-center gap-1 rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-2 py-1 text-xs text-[var(--color-text-secondary)] transition hover:border-[var(--color-canvas-accent)] hover:bg-[var(--color-workspace-hover)]"
        >
          <Plus className="h-3 w-3" />
          新建
        </button>
      </div>

      {error && (
        <div className="left-library-error mb-3 rounded-[var(--r-sm)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-muted)] p-2.5 text-xs text-[var(--color-danger)]">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {loading && visibleScenes.length === 0 ? (
          <div className="left-library-loading flex items-center justify-center h-32 text-[var(--color-text-tertiary)]">
            加载中...
          </div>
        ) : visibleScenes.length === 0 ? (
          <div className="left-library-empty flex flex-col items-center justify-center h-32 text-[var(--color-text-tertiary)]">
            <Image className="w-12 h-12 mb-2 opacity-50" />
            <p>暂无场景</p>
          </div>
        ) : (
          <div className="left-library-index-list">
            {visibleScenes.map((scene, index) => (
              <div
                key={scene.id}
                className={`left-library-index-row ${selectedSceneIds.includes(scene.id) ? 'is-selected' : ''}`}
              >
                <button
                  type="button"
                  className="left-library-index-media is-landscape"
                  onClick={() => onSceneSelect?.(scene)}
                  title={`选择场景 ${scene.name}`}
                >
                  {scene.imageUrl ? (
                    <img
                      src={scene.imageUrl}
                      alt=""
                    />
                  ) : (
                    <Image className="h-4 w-4 text-[var(--color-text-tertiary)]" />
                  )}
                </button>
                <div className="left-library-index-body">
                  <div className="left-library-index-line">
                    <strong>{scene.name || `场景 ${index + 1}`}</strong>
                    {scene.timeOfDay && (
                      <span className="left-library-index-badge is-neutral">
                        {TIME_ICONS[scene.timeOfDay]}
                        {TIME_LABELS[scene.timeOfDay] || scene.timeOfDay}
                      </span>
                    )}
                    {scene.confirmed && <span className="left-library-index-confirmed">已确认</span>}
                  </div>
                  <div className="left-library-index-description">
                    {scene.description || (scene.mood ? MOOD_LABELS[scene.mood] || scene.mood : '暂无场景描述')}
                  </div>
                  <div className="left-library-index-meta">
                    {scene.characterIds?.length ? `${scene.characterIds.length} 个角色` : '暂无关联角色'}
                    {scene.mood ? ` · ${MOOD_LABELS[scene.mood] || scene.mood}` : ''}
                  </div>
                  <div className="left-library-index-actions">
                    <button
                      type="button"
                      aria-label={`编辑场景 ${scene.name}`}
                      title="编辑场景"
                      onClick={event => {
                        event.stopPropagation();
                        openEditDialog(scene);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`删除场景 ${scene.name}`}
                      title="删除场景"
                      onClick={event => {
                        event.stopPropagation();
                        requestDelete(scene.id);
                      }}
                      className="is-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {renderDialog()}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除场景"
        message={deleteTarget ? `确定删除场景“${deleteTarget.name}”吗？删除后无法恢复。` : ''}
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default SceneLibrary;
