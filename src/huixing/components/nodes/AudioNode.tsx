import { memo, useCallback, useRef, useState } from 'react';
import { AudioLines, Upload } from 'lucide-react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { AudioNodeData, CanvasFlowNode, CanvasNode } from '../../types';
import { useApp } from '../../../context/AppContext';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import NodeConnectHandle from './NodeConnectHandle';
import NodeStatusBadge from './NodeStatusBadge';
import { useProjectStore } from '../../store/useProjectStore';
import { api, COMIC_V2 } from '../../api/client';
import {
  composerInputClipUpdates,
  mergeComposerSpec,
  parseComposerSpec,
  persistCanvasNodeData,
} from './nodeData';
import { useCanvasMediaVisibility } from './useCanvasMediaVisibility';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../../lib/lovioaCanvasAgent';

type AudioNodeProps = NodeProps<CanvasFlowNode<AudioNodeData>>;

const AUDIO_MODEL_IDS: Record<string, string> = {
  'Edge TTS': 'edge-tts',
};

function resolveAudioModelId(model?: string): string {
  const label = String(model ?? '').trim();
  return AUDIO_MODEL_IDS[label] || label || 'lib_audio';
}

function AudioNode({ data, id, selected }: AudioNodeProps) {
  const { registerGenerationJob } = useApp();
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const generationAbortRef = useRef<AbortController | null>(null);
  const composerData = data as AudioNodeData;
  const mediaSourceKey = [composerData.videoUrl, data.src].filter(Boolean).join('|');
  const { hostRef: mediaHostRef, visible: mediaVisible } = useCanvasMediaVisibility(mediaSourceKey, selected);
  const persistComposerData = useCallback(
    (updates: Record<string, unknown>) => persistCanvasNodeData(id, updates),
    [id],
  );
  const updateAudio = useCallback((src: string) => {
    const store = useProjectStore.getState();
    const nextNodes: CanvasNode[] = store.canvasNodes.map((node) =>
      node.id === id
        ? ({ ...node, data: { ...node.data, src, status: 'completed' as const } } as CanvasNode)
        : node,
    );
    store.setCanvasState(nextNodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    void store.persistCanvasState();
  }, [id]);

  const handleUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !file.type.startsWith('audio/')) return;
    setUploading(true);
    try {
      if (isLovioaCanvasRoute()) {
        const response = await api.uploadCanvasAsset(file);
        updateAudio(response.url);
        return;
      }
      const formData = new FormData();
      formData.append('file', file);
      formData.append('type', 'audio');
      const response = await api.uploadAsset(formData);
      if (response.code === 0 && response.data?.url) updateAudio(response.data.url);
      else throw new Error(response.message || '上传失败');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  }, [updateAudio]);

  const generateAudio = useCallback(async (prompt: string, settings?: ComposerSettings) => {
    const store = useProjectStore.getState();
    const projectId = store.project?.id;
    if (!projectId) {
      store.setNodeStatus(id, 'failed', '当前项目不存在，无法生成音频');
      return;
    }

    const controller = new AbortController();
    generationAbortRef.current = controller;
    const actionId = settings?.actionId || 'gen_audio';
    const modelId = resolveAudioModelId(settings?.model);
    const parsedOptions = parseComposerSpec(settings?.spec);
    const options: Record<string, string> = {
      resolution: parsedOptions.resolution || '2K',
      ratio: parsedOptions.ratio || '9:16',
      count: parsedOptions.count || '1',
    };
    persistComposerData({ lastActionId: actionId });
    store.setNodeStatus(id, 'generating', '生成中...');

    if (isLovioaCanvasRoute()) {
      try {
        const targetNode = store.canvasNodes.find((node) => node.id === id);
        if (!targetNode) throw new Error('找不到当前音频节点。');
        const result = await runLovioaCanvasNodeAction({
          actionId,
          actionLabel: '生成音频',
          prompt: [
            `请为当前音频节点生成音频。旁白或配音文案：${prompt}`,
            '生成结果必须绑定到当前音频节点。',
          ].filter(Boolean).join('\n'),
          targetNodes: [targetNode],
          generationOptions: options,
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
            type: 'audioNode',
            data: {
              ...data,
              model: settings?.model || modelId,
              spec: mergeComposerSpec(settings?.spec, {}),
              ...(settings?.toolValues || {}),
              prompt,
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
          const audioUrl = typeof updateData.audioUrl === 'string' ? updateData.audioUrl : '';
          const normalizedUpdate: Record<string, unknown> = {
            ...updateData,
            ...(audioUrl ? { src: audioUrl } : {}),
          };
          const nextNodes: CanvasNode[] = current.canvasNodes.map((node): CanvasNode =>
            node.id === id
              ? { ...node, data: { ...node.data, ...normalizedUpdate } } as CanvasNode
              : node,
          );
          current.setCanvasState(nextNodes, current.canvasEdges, current.canvasViewport, current.canvasProjectId);
          void current.persistCanvasState();
          if (updateData.src || updateData.audioUrl || updateData.videoUrl) {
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
      className="canvas-node canvas-production-node group relative canvas-audio-node"
      style={{ width: data.width, height: data.height ?? 220 }}
    >
      <div ref={mediaHostRef} className="canvas-production-node-result flex items-center justify-center" style={{ width: data.width, height: data.height }}>
        {uploading ? (
          <div className="flex flex-col items-center gap-2 text-[var(--color-workspace-muted)]">
            <AudioLines size={24} strokeWidth={1.75} className="animate-pulse opacity-50" />
            <span className="text-xs">正在上传音频...</span>
          </div>
        ) : composerData.videoUrl && mediaVisible ? (
          <div className="flex h-full w-full flex-col gap-2 p-2">
            <video
              className="min-h-0 flex-1 w-full rounded-[var(--r-sm)] object-cover"
              controls
              playsInline
              preload="metadata"
              src={composerData.videoUrl}
            />
            {data.src && <audio className="w-full" controls preload="metadata" src={data.src} />}
          </div>
        ) : data.src && mediaVisible ? (
          <audio className="w-[calc(100%-28px)]" controls preload="metadata" src={data.src} />
        ) : composerData.videoUrl || data.src ? (
          <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--color-workspace-muted)]">
            <AudioLines size={24} strokeWidth={1.75} className="opacity-35" />
            <span className="text-xs">进入视口后加载音频</span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-[var(--color-workspace-muted)]">
            <AudioLines size={24} strokeWidth={1.75} className="opacity-35" />
            <span className="text-xs">还没有音频素材</span>
            <div className="flex gap-2">
              <button type="button" className="canvas-node-inline-action" onClick={() => fileInputRef.current?.click()}>
                <Upload size={12} /> 上传音频
              </button>
            </div>
          </div>
        )}
      </div>
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[var(--color-bg-tertiary)] !border-[1.5px] !border-[var(--color-text-muted)] !opacity-0 rounded-[var(--r-full)]"
      />
      <NodeConnectHandle nodeId={id} topPercent="50%" />
      <NodeStatusBadge nodeId={id} status={data.status ?? 'idle'} errorMessage={data.errorMessage} />
      <input ref={fileInputRef} type="file" accept="audio/*" onChange={handleUpload} hidden />
      </div>
      {selected && (
        <NodeComposer
          kind="audio"
          nodeId={id}
          lastJobId={composerData.lastJobId}
          actionId={String(composerData.lastActionId || 'gen_audio')}
          visible
          onCancel={() => {
            generationAbortRef.current?.abort();
            useProjectStore.getState().setNodeStatus(id, 'idle');
          }}
          initialPrompt={composerData.prompt || ''}
          placeholder="输入角色配音或旁白文案..."
          modelLabel={String(composerData.model || 'Edge TTS')}
          modelOptions={['Edge TTS']}
          initialModel={String(composerData.model || '')}
          specLabel="Edge TTS · 中文语音"
          initialSpec={composerData.spec}
          initialMarked={Boolean(composerData.marked)}
          initialToolValues={{ style: composerData.style, effect: composerData.effect }}
          referenceName={composerData.referenceName}
          referenceUrl={composerData.referenceUrl}
          inputClips={composerData.inputClips}
          quickActions={[]}
          onSubmit={generateAudio}
          onReferenceChange={(reference) => persistComposerData({
            referenceName: reference?.name || '',
            referenceUrl: reference?.url || '',
          })}
          onPromptChange={(prompt) => persistComposerData({ prompt })}
          onModelChange={(model) => persistComposerData({ model })}
          onSpecChange={(spec) => persistComposerData({ spec })}
          onMarkedChange={(marked) => persistComposerData({ marked })}
          onToolChange={(tool, value) => persistComposerData({ [tool]: value })}
          onInputClipsChange={(clips) => persistComposerData(composerInputClipUpdates(clips))}
        />
      )}
    </>
  );
}

export default memo(AudioNode, (prev, next) =>
  prev.id === next.id &&
  prev.selected === next.selected &&
  prev.data?.src === next.data?.src &&
  prev.data?.videoUrl === next.data?.videoUrl &&
  prev.data?.prompt === next.data?.prompt &&
  prev.data?.effect === next.data?.effect &&
  prev.data?.style === next.data?.style &&
  prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
  prev.data?.referenceUrl === next.data?.referenceUrl &&
  prev.data?.referenceName === next.data?.referenceName &&
  prev.data?.inputClips === next.data?.inputClips &&
  prev.data?.width === next.data?.width &&
  prev.data?.height === next.data?.height,
);
