import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import api from '../../api/client';
import { useProjectStore } from '../../store/useProjectStore';
import { extractProjectUiState } from '../../lib/projectMeta';
import { persistProjectUiState } from '../chat/cardActions/projectMetaPersistence';
import CompositePanel, {
  type PreviewRenderOptions,
  type TimelineShot,
} from '../chat/panels/CompositePanel';
import type { PreviewDraft } from '../../lib/projectMeta';

interface AnimaticPreviewProps {
  projectId: string;
  chapterIds?: string[];
  onClose?: () => void;
}

function formatMessage(message?: string) {
  const value = String(message || '').trim();
  if (/no images could be downloaded/i.test(value)) {
    return '暂无分镜图片';
  }
  if (/no shots found/i.test(value)) return '暂无分镜';
  if (/no chapters found/i.test(value)) return '暂无章节和分镜';
  return value || '视频合成失败，请稍后重试';
}

function timelineFromChapters(
  chapters: ReturnType<typeof useProjectStore.getState>['chapters'],
  chapterIds?: string[],
): TimelineShot[] {
  const selected = chapterIds?.length ? new Set(chapterIds.map(String)) : null;
  return chapters
    .filter((chapter) => !selected || selected.has(String(chapter.id)))
    .flatMap((chapter) => chapter.shots.map((shot, index) => ({
      id: String(shot.id),
      shotNo: index + 1,
      imageUrl: shot.imageUrl || '',
      description: shot.description || shot.title || `第 ${index + 1} 镜`,
      audioUrl: shot.audioUrl,
      duration: Number(shot.duration) || 3,
      voiceType: shot.voiceType,
      dialogue: shot.dialogue,
      chapterId: String(chapter.id || ''),
      chapterTitle: chapter.title,
      sceneId: shot.sceneId,
      characterIds: shot.characterIds,
      prompt: shot.prompt,
    })));
}

function draftForShots(draft: PreviewDraft | undefined, shots: TimelineShot[]): PreviewDraft {
  if (draft?.shots?.length) return draft;
  return {
    shots: shots.map((shot) => ({
      id: shot.id,
      duration: shot.duration,
      hidden: false,
      status: 'keep',
    })),
    updatedAt: Date.now(),
  };
}

export function AnimaticPreview({ projectId, chapterIds, onClose }: AnimaticPreviewProps) {
  const project = useProjectStore((state) => (
    state.project?.id === projectId ? state.project : null
  ));
  const chapters = useProjectStore((state) => state.chapters);
  const setProject = useProjectStore((state) => state.setProject);
  const loadChapters = useProjectStore((state) => state.loadChapters);
  const [videoUrl, setVideoUrl] = useState(project?.videoUrl || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const mountedRef = useRef(true);

  const uiState = extractProjectUiState(project?.requirementData);
  const timelineShots = useMemo(
    () => timelineFromChapters(chapters, chapterIds),
    [chapters, chapterIds?.join('|')],
  );
  const initialDraft = useMemo(
    () => draftForShots(uiState.previewDraft, timelineShots),
    [timelineShots, uiState.previewDraft],
  );

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (videoUrl) return;
    void api.listAnimatics(projectId).then((response) => {
      if (!mountedRef.current || response.code !== 0 || !Array.isArray(response.data)) return;
      const latest = response.data.find((item: any) => (
        item?.status === 'completed' && String(item.videoUrl || '').trim()
      ));
      if (latest?.videoUrl) setVideoUrl(String(latest.videoUrl));
    }).catch(() => {
      // The timeline remains useful even when no previous render can be loaded.
    });
  }, [projectId, videoUrl]);

  const handleGenerate = useCallback(async (options: PreviewRenderOptions) => {
    setBusy(true);
    setMessage('正在启动视频合成...');
    try {
      const { previewDraft, ...renderOptions } = options;
      const start = await api.generateAnimatic(projectId, {
        chapterIds,
        options: renderOptions,
        previewDraft: previewDraft as Record<string, unknown> | undefined,
      });
      if (start.code !== 0 || !start.data) {
        throw new Error(formatMessage(start.message));
      }

      const generationId = String(
        start.data.id ?? start.data.generationId ?? start.data.generation_id ?? '',
      ).trim();
      if (!generationId) throw new Error('视频合成任务未返回任务编号');

      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const status = await api.getAnimaticStatus(projectId, generationId);
        if (status.code !== 0 || !status.data) {
          throw new Error(status.message || '视频合成状态获取失败');
        }
        if (mountedRef.current) {
          setMessage(`${formatMessage(status.data.message)} ${status.data.progress ?? 0}%`);
        }
        const state = String(status.data.status || '').toLowerCase();
        if (state === 'error' || state === 'failed') {
          throw new Error(formatMessage(status.data.message));
        }
        if (state !== 'completed' && state !== 'done') continue;

        const result = await api.getAnimaticResult(projectId, generationId);
        const nextVideoUrl = String(
          result.data?.videoUrl ?? result.data?.video_url ?? status.data.videoUrl ?? '',
        ).trim();
        if (!nextVideoUrl) throw new Error('视频合成完成但未返回视频地址');
        if (!mountedRef.current) return;
        setVideoUrl(nextVideoUrl);
        setMessage('视频已合成');
        const currentProject = useProjectStore.getState().project;
        if (currentProject?.id === projectId) {
          setProject({ ...currentProject, videoUrl: nextVideoUrl });
        }
        return;
      }
      throw new Error('视频合成时间较长，请稍后重试');
    } catch (error) {
      if (mountedRef.current) setMessage(error instanceof Error ? error.message : '视频合成失败，请重试');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, [chapterIds, projectId, setProject]);

  const handleDraftChange = useCallback((draft: PreviewDraft) => {
    void persistProjectUiState(projectId, { previewDraft: draft }).catch((error) => {
      setMessage(error instanceof Error ? error.message : '预览草稿保存失败');
    });
  }, [projectId]);

  const handleRegenerateShot = useCallback(async (shot: TimelineShot) => {
    setBusy(true);
    setMessage(`正在重新生成第 ${shot.shotNo} 镜画面...`);
    try {
      const response = await api.generateShot(shot.id);
      if (response.code !== 0 || !response.data?.imageUrl) {
        throw new Error(response.message || '镜头画面生成失败');
      }
      await loadChapters();
      setVideoUrl('');
      const currentProject = useProjectStore.getState().project;
      if (currentProject?.id === projectId) {
        setProject({ ...currentProject, videoUrl: '' });
      }
      setMessage(`第 ${shot.shotNo} 镜已重新生成，请重新合成视频`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '镜头画面生成失败，请重试');
    } finally {
      setBusy(false);
    }
  }, [loadChapters, projectId, setProject]);

  const handleApplyDraft = useCallback(async (draft: PreviewDraft) => {
    setBusy(true);
    setMessage('正在应用预览草稿...');
    try {
      const projectShots = chapters.flatMap((chapter) => chapter.shots);
      const shotMap = new Map(projectShots.map((shot) => [String(shot.id), shot]));
      const validDraftShots = draft.shots.filter((shot) => shotMap.has(String(shot.id)));
      await Promise.all(validDraftShots
        .filter((shot) => Number(shot.duration) > 0)
        .map(async (draftShot) => {
          const current = shotMap.get(String(draftShot.id));
          const duration = Number(draftShot.duration);
          if (!current || current.duration === duration) return;
          const response = await api.updateShot(String(draftShot.id), { duration });
          if (response.code !== 0) throw new Error(response.message || '镜头时长保存失败');
        }));
      const reorderResponse = await api.reorderProjectShots(
        projectId,
        validDraftShots.map((shot) => String(shot.id)),
      );
      if (reorderResponse.code !== 0) {
        throw new Error(reorderResponse.message || '镜头顺序保存失败');
      }
      await persistProjectUiState(projectId, { previewDraft: draft });
      await loadChapters();
      setMessage('预览草稿已应用');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '预览草稿应用失败，请重试');
    } finally {
      setBusy(false);
    }
  }, [chapters, loadChapters, projectId]);

  const handleDisplayChange = useCallback((options: {
    aspectRatio?: PreviewRenderOptions['aspectRatio'];
    audioMode?: PreviewRenderOptions['audioMode'];
    subtitleVisible?: boolean;
    backgroundMusic?: string;
  }) => {
    void persistProjectUiState(projectId, {
      ...(options.aspectRatio ? { previewAspectRatio: options.aspectRatio } : {}),
      ...(options.audioMode ? { previewAudioMode: options.audioMode } : {}),
      ...(options.subtitleVisible !== undefined ? { previewSubtitleVisible: options.subtitleVisible } : {}),
      ...(options.backgroundMusic !== undefined ? { previewBackgroundMusic: options.backgroundMusic } : {}),
    });
  }, [projectId]);

  return (
    <div className="animatic-preview-overlay fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-media-overlay)] p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-label="动态故事板预览"
        className="animatic-preview-shell relative max-h-[calc(100vh-32px)] w-full max-w-5xl overflow-y-auto rounded-[var(--r-md)] bg-[var(--color-bg-primary)] shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-[var(--color-border-default)] bg-[var(--color-bg-primary)] px-5 py-3">
          <div className="flex-1">
            {message && <p className="mt-1 text-xs text-[var(--color-text-tertiary)]">{message}</p>}
          </div>
          {busy && <Loader2 className="h-4 w-4 animate-spin text-[var(--color-accent)]" />}
          {onClose && (
            <button
              onClick={onClose}
              aria-label="关闭预览"
              className="rounded-[var(--r-sm)] p-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <CompositePanel
          title="视频合成"
          videoUrl={videoUrl}
          duration={timelineShots.reduce((sum, shot) => sum + shot.duration, 0)}
          timelineShots={timelineShots}
          previewDraft={initialDraft}
          disabled={busy}
          onGenerate={handleGenerate}
          onRegenerate={handleGenerate}
          onDraftChange={handleDraftChange}
          onApplyDraft={handleApplyDraft}
          onRegenerateShot={handleRegenerateShot}
          previewAspectRatio={uiState.previewAspectRatio}
          previewAudioMode={uiState.previewAudioMode}
          previewSubtitleVisible={uiState.previewSubtitleVisible}
          previewBackgroundMusic={uiState.previewBackgroundMusic}
          onDisplayOptionsChange={handleDisplayChange}
          onDownload={() => {
            if (!videoUrl) return;
            const link = document.createElement('a');
            link.href = videoUrl;
            link.download = `animatic_${projectId}.mp4`;
            link.click();
          }}
        />
      </div>
    </div>
  );
}
