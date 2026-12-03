import { memo, useRef, useCallback, useState, useEffect } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Video, Upload } from 'lucide-react';
import type { VideoNodeData, CanvasFlowNode } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { useApp } from '../../../context/AppContext';
import { api, COMIC_V2 } from '../../api/client';
import RelationDot from './RelationDot';
import NodeStatusBadge from './NodeStatusBadge';
import NodeConnectHandle from './NodeConnectHandle';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import { useCanvasMediaVisibility } from './useCanvasMediaVisibility';
import { resolveCanvasStyleBinding } from '../../lib/canvasStyle';
import { getActiveStyleContext } from '../../lib/projectMeta';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../../lib/lovioaCanvasAgent';
import {
  aspectRatioToNumber,
  mergeComposerSpec,
  parseComposerSpec,
  persistCanvasNodeData,
  resolveCanvasAspectRatio,
  composerInputClipUpdates,
} from './nodeData';

type VideoNodeProps = NodeProps<CanvasFlowNode<VideoNodeData>>;

const VIDEO_MODEL_IDS: Record<string, string> = {
  '2.0': 'g_video_2',
  'Seedance 2.0': 'g_video_1',
  'Wan 2.7': 'wan_2_7',
  '豆包 · Seedance 2.0 Mini': 'video_doubao_local',
  '豆包 · Seedance 2.0': 'video_doubao_seedance_2',
  '豆包 · Seedance 2.0 Fast': 'video_doubao_seedance_2_fast',
  '豆包 · Seedance 2.5': 'video_doubao_seedance_2_5',
};

function resolveVideoModelId(model?: string): string {
  const label = String(model ?? '').trim();
  if (!label || label.startsWith('服务默认')) return '';
  return VIDEO_MODEL_IDS[label] || label || 'g_video_2';
}

function uniqueReferenceImageUrls(data: VideoNodeData): string[] {
  const values = [
    data.referenceImageUrl,
    data.referenceUrl,
    ...(Array.isArray(data.referenceImages) ? data.referenceImages : []),
    ...(Array.isArray(data.inputClips)
      ? data.inputClips
        .filter((clip) => (clip.kind === 'image' || clip.kind === 'shot') && clip.url)
        .map((clip) => clip.url)
      : []),
  ];
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

function uniqueReferenceAudioUrl(data: VideoNodeData): string {
  const values = [
    data.referenceAudioUrl,
    ...(Array.isArray(data.inputClips)
      ? data.inputClips
        .filter((clip) => clip.kind === 'audio' && clip.url)
        .map((clip) => clip.url)
      : []),
  ];
  return values.map((value) => String(value || '').trim()).find(Boolean) || '';
}

function uniqueReferenceVideoUrls(data: VideoNodeData): string[] {
  const values = Array.isArray(data.inputClips)
    ? data.inputClips
      .filter((clip) => clip.kind === 'video' && clip.url)
      .map((clip) => clip.url)
    : [];
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

function VideoNode({ data, id, selected }: VideoNodeProps) {
  const { registerGenerationJob } = useApp();
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const generationAbortRef = useRef<AbortController | null>(null);
  const [videoError, setVideoError] = useState(false);
  const composerData = data as VideoNodeData;
  const videoAspectRatio = resolveCanvasAspectRatio(composerData.aspectRatio, composerData.spec);
  const videoFrameWidth = Math.max(160, Number(data.width) || 480);
  const videoFrameHeight = Math.max(90, Math.round(videoFrameWidth / aspectRatioToNumber(videoAspectRatio)));
  const { hostRef: mediaHostRef, visible: mediaVisible } = useCanvasMediaVisibility(data.src, selected);
  const persistComposerData = useCallback(
    (updates: Record<string, unknown>) => persistCanvasNodeData(id, updates),
    [id],
  );
  // Reset loading/error state when src changes
  useEffect(() => {
    if (data.src) {
      setVideoError(false);
    } else {
      setVideoError(false);
    }
  }, [data.src]);

  // ── Video Loading State ──
  const handleVideoWaiting = useCallback(() => {
    setVideoError(false);
  }, []);

  const handleVideoCanPlay = useCallback(() => {
    setVideoError(false);
  }, []);

  const handleVideoError = useCallback(() => {
    setVideoError(true);
  }, []);

  const handleRetryLoad = useCallback(() => {
    setVideoError(false);
    // Force reload by re-assigning src
    if (videoRef.current && data.src) {
      const currentSrc = videoRef.current.src;
      videoRef.current.src = '';
      videoRef.current.src = currentSrc;
      videoRef.current.load();
    }
  }, [data.src]);

  const handleReplaceVideo = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const generateVideo = useCallback(async (prompt: string, settings?: ComposerSettings) => {
    const store = useProjectStore.getState();
    const projectId = store.project?.id;
    if (!projectId) {
      store.setNodeStatus(id, 'failed', '当前项目不存在，无法生成视频');
      return;
    }

    const controller = new AbortController();
    generationAbortRef.current = controller;
    const actionId = settings?.actionId || 'gen_video';
    const selectedModel = String(settings?.model || composerData.model || '').trim();
    const modelId = resolveVideoModelId(selectedModel);
    const parsedOptions = parseComposerSpec(settings?.spec);
    const options: Record<string, string> = {
      resolution: parsedOptions.resolution || '',
      ratio: parsedOptions.ratio || '',
      duration: parsedOptions.duration || '',
      count: parsedOptions.count || '1',
    };
    const effectiveStyle = resolveCanvasStyleBinding(
      composerData,
      getActiveStyleContext(store.project?.requirementData),
    );
    persistComposerData({ lastActionId: actionId });
    store.setNodeStatus(id, 'generating', '生成中...');

    if (isLovioaCanvasRoute()) {
      try {
        if (modelId === 'video_doubao_local' || /doubao/i.test(selectedModel)) {
          const duration = Number.parseInt(options.duration, 10);
          const response = await api.createAgentVideo({
            prompt,
            model: modelId || 'video_doubao_local',
            aspectRatio: options.ratio,
            ...(Number.isFinite(duration) ? { duration } : {}),
            resolution: options.resolution,
            referenceImageUrls: uniqueReferenceImageUrls(composerData),
            referenceVideoUrls: uniqueReferenceVideoUrls(composerData),
            referenceAudioUrl: uniqueReferenceAudioUrl(composerData),
          });
          const job = response.data?.videoJob;
          const jobId = String(job?.id || '').trim();
          if (!jobId) throw new Error('豆包视频接口没有返回任务 ID。');
          persistComposerData({ lastJobId: jobId });
          store.setNodeStatus(id, 'generating', job?.status || '生成中...');
          return;
        }

        const targetNode = store.canvasNodes.find((node) => node.id === id);
        if (!targetNode) throw new Error('找不到当前视频节点。');
        const result = await runLovioaCanvasNodeAction({
          actionId,
          actionLabel: '生成视频',
          prompt: [
            `请为当前视频节点生成视频。视频提示词：${prompt}`,
            effectiveStyle?.stylePrompt || effectiveStyle?.style || '',
            '生成结果必须绑定到当前视频节点。',
          ].filter(Boolean).join('\n'),
          targetNodes: [targetNode],
          generationOptions: { ...options, model: modelId },
          toolValues: settings?.toolValues,
          signal: controller.signal,
          registerGenerationJob,
          store,
        });
        store.setNodeStatus(
          id,
          result.jobs.length > 0 ? 'generating' : 'completed',
          result.jobs.length > 0 ? '已提交 Lovioa Agent' : '画布更新完成',
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          store.setNodeStatus(id, 'failed', error instanceof Error ? error.message : '生成失败');
        }
      } finally {
        if (generationAbortRef.current === controller) generationAbortRef.current = null;
      }
      return;
    }

    try {
      await api.sse<{ type: string; nodeId?: string; data?: Record<string, unknown>; content?: string }>(
        `${COMIC_V2}/actions/generate`,
        {
          actionId,
          projectId,
          model: modelId,
          resolution: options.resolution,
          nodeData: [{
            id,
            type: 'videoNode',
            data: {
              ...data,
              ...(effectiveStyle || {}),
              model: settings?.model || modelId,
              spec: mergeComposerSpec(settings?.spec, options),
              ...(options.ratio ? { aspectRatio: options.ratio } : {}),
              ...(settings?.toolValues || {}),
              prompt,
              videoPrompt: prompt,
              inputClips: data.inputClips,
            },
          }],
          generationOptions: options,
        },
        (chunk) => {
          const jobId = typeof (chunk as unknown as { jobId?: unknown }).jobId === 'string'
            ? String((chunk as unknown as { jobId: string }).jobId)
            : '';
          if (jobId && data.lastJobId !== jobId) persistComposerData({ lastJobId: jobId });
          if (chunk.type === 'error') {
            useProjectStore.getState().setNodeStatus(id, 'failed', chunk.content || '生成失败');
            return;
          }
          const chunkNodeId = chunk.data?.node_id || chunk.nodeId;
          if (chunk.type !== 'node_update' || chunkNodeId !== id || !chunk.data) return;
          const updateData = { ...chunk.data };
          delete updateData.node_id;
          delete updateData.nodeId;
          const current = useProjectStore.getState();
          const nodes = current.canvasNodes.map((node) =>
            node.id === id
              ? { ...node, data: { ...node.data, ...updateData } }
              : node,
          );
          current.setCanvasState(nodes, current.canvasEdges, current.canvasViewport, current.canvasProjectId);
          void current.persistCanvasState();
          if (updateData.src || updateData.videoUrl) {
            setVideoError(false);
            current.setNodeStatus(id, 'completed', '生成完成');
          }
        },
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        store.setNodeStatus(id, 'failed', error instanceof Error ? error.message : '生成失败');
      }
    } finally {
      if (generationAbortRef.current === controller) {
        generationAbortRef.current = null;
      }
    }
  }, [data, id, persistComposerData]);

  return (
    <>
      <div
        className="canvas-node canvas-video-node canvas-production-node group relative rounded-[var(--r-md)]"
        style={{ width: videoFrameWidth, height: videoFrameHeight }}
      >
        <RelationDot nodeId={id} />
        <div ref={mediaHostRef} className="canvas-production-node-result" style={{ width: videoFrameWidth, height: videoFrameHeight }}>
          {data.src ? mediaVisible ? (
            <video
              ref={videoRef}
              src={data.src}
              poster={data.poster}
              preload="metadata"
              controls
              muted={data.muted ?? true}
              autoPlay={data.autoplay ?? false}
              loop
              playsInline
              className="w-full h-full object-cover cursor-default"
              onWaiting={handleVideoWaiting}
              onCanPlay={handleVideoCanPlay}
              onError={handleVideoError}
            />
          ) : (
            <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--color-workspace-muted)]">
              <Video size={24} strokeWidth={1.75} className="opacity-30" />
              <span className="text-xs opacity-70">进入视口后加载视频</span>
            </div>
          ) : (
            <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--color-workspace-muted)]">
              <Video size={24} strokeWidth={1.75} className="opacity-30" />
              <span className="text-xs opacity-70">还没有视频素材</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="canvas-node-inline-action pointer-events-auto"
                  onClick={(e) => { e.stopPropagation(); handleReplaceVideo(); }}
                >
                  <Upload size={12} />
                  上传视频
                </button>
              </div>
            </div>
          )}
        </div>
      {/* Error overlay with retry */}
      {data.src && mediaVisible && videoError && (
        <div
          className="absolute inset-0 bottom-9 flex flex-col items-center justify-center bg-[var(--color-media-overlay)] z-[1] cursor-pointer"
          onClick={handleRetryLoad}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--color-danger)] mb-2">
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
          <span className="text-xs text-[var(--color-status-danger)]">视频加载失败 · 重试</span>
        </div>
      )}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[var(--color-bg-tertiary)] !border-[1.5px] !border-[var(--color-text-muted)] !opacity-0 rounded-[var(--r-full)]"
      />
      <NodeConnectHandle nodeId={id} topPercent="50%" />
      <NodeStatusBadge
        nodeId={id}
        status={data.status ?? 'idle'}
        errorMessage={data.errorMessage}
      />
      </div>

      {selected && (
        <NodeComposer
          kind="video"
          nodeId={id}
          lastJobId={composerData.lastJobId}
          actionId={String(composerData.lastActionId || 'gen_video')}
          visible
          onCancel={() => {
            generationAbortRef.current?.abort();
            useProjectStore.getState().setNodeStatus(id, 'idle');
          }}
          initialPrompt={String(composerData.videoPrompt || composerData.prompt || '')}
          placeholder="描述视频画面和镜头运动..."
          modelLabel={String(composerData.model || '服务默认视频模型')}
          modelOptions={[
            'video_doubao_local',
            'video_doubao_seedance_2',
            'video_doubao_seedance_2_fast',
            'video_doubao_seedance_2_5',
          ]}
          initialModel={String(composerData.model || '')}
          specLabel={String(composerData.spec || '16:9 · 720P · 5s · 1个')}
          initialSpec={composerData.spec}
          initialMarked={Boolean(composerData.marked)}
          styleBinding={resolveCanvasStyleBinding(
            composerData,
            getActiveStyleContext(useProjectStore.getState().project?.requirementData),
          )}
          initialToolValues={{
            camera: composerData.camera,
            effect: composerData.effect,
            role: composerData.role,
            style: composerData.style,
          }}
          referenceName={composerData.referenceName}
          referenceUrl={composerData.referenceImageUrl || composerData.referenceUrl}
          referenceAudioUrl={composerData.referenceAudioUrl}
          inputClips={composerData.inputClips}
          quickActions={[]}
          onSubmit={generateVideo}
          onReferenceChange={(reference) => persistComposerData({
            referenceName: reference?.name || '',
            referenceUrl: reference?.url || '',
            referenceImageUrl: reference?.url || '',
          })}
          onPromptChange={(prompt) => persistComposerData({ prompt, videoPrompt: prompt })}
          onModelChange={(model) => persistComposerData({ model })}
          onSpecChange={(spec) => persistComposerData({ spec })}
          onMarkedChange={(marked) => persistComposerData({ marked })}
          onToolChange={(tool, value) => persistComposerData({ [tool]: value })}
          onClearStyle={() => persistComposerData({
            styleScope: 'inherit',
            styleId: '',
            styleName: '',
            stylePrompt: '',
            style: '',
            styleReferenceImageUrl: '',
            styleLock: '',
            styleLockHash: '',
          })}
          onInputClipsChange={(clips) => persistComposerData(composerInputClipUpdates(clips))}
        />
      )}

    </>
  );
}

export default memo(VideoNode, (prev, next) => {
  return prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data?.src === next.data?.src &&
    prev.data?.prompt === next.data?.prompt &&
    prev.data?.videoPrompt === next.data?.videoPrompt &&
    prev.data?.styleScope === next.data?.styleScope &&
    prev.data?.styleId === next.data?.styleId &&
    prev.data?.stylePrompt === next.data?.stylePrompt &&
    prev.data?.styleLock === next.data?.styleLock &&
    prev.data?.styleReferenceImageUrl === next.data?.styleReferenceImageUrl &&
    prev.data?.camera === next.data?.camera &&
    prev.data?.effect === next.data?.effect &&
    prev.data?.role === next.data?.role &&
    prev.data?.style === next.data?.style &&
    prev.data?.spec === next.data?.spec &&
    prev.data?.aspectRatio === next.data?.aspectRatio &&
    prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
    prev.data?.referenceUrl === next.data?.referenceUrl &&
    prev.data?.referenceName === next.data?.referenceName &&
    prev.data?.inputClips === next.data?.inputClips &&
    prev.data?.firstFrameUrl === next.data?.firstFrameUrl &&
    prev.data?.lastFrameUrl === next.data?.lastFrameUrl;
});
