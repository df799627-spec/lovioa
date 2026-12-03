import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { TextNodeData, CanvasFlowNode } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { useApp } from '../../../context/AppContext';
import { api, COMIC_V2 } from '../../api/client';
import RelationDot from './RelationDot';
import NodeConnectHandle from './NodeConnectHandle';
import NodeStatusBadge from './NodeStatusBadge';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import MentionInput from '../../../components/MentionInput/MentionInput';
import {
  mergeComposerSpec,
  parseComposerSpec,
  persistCanvasNodeData,
  composerInputClipUpdates,
} from './nodeData';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../../lib/lovioaCanvasAgent';

type TextNodeProps = NodeProps<CanvasFlowNode<TextNodeData>>;

const DEFAULT_HEIGHT = 120;
const TEXT_MODEL_IDS: Record<string, string> = {
  'GVLM 3.1': 'g_text_3',
  'G text 3': 'g_text_3',
  'G text 2': 'g_text_2',
};

function resolveTextModelId(model?: string): string {
  const label = String(model ?? '').trim();
  if (!label || label.startsWith('服务默认')) return '';
  return TEXT_MODEL_IDS[label] || label || 'g_text_3';
}

function getGeneratedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function TextNode({ data, id, selected }: TextNodeProps) {
  const { registerGenerationJob } = useApp();
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(data.text || '');
  const generationAbortRef = useRef<AbortController | null>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComposingRef = useRef(false);
  const savedTextRef = useRef(data.text || '');
  const computedHeight = Math.max(data.height ?? DEFAULT_HEIGHT, (data.fontSize ?? 16) * 1.5);
  const persistComposerData = useCallback(
    (updates: Record<string, unknown>) => persistCanvasNodeData(id, updates),
    [id],
  );

  // Keep savedTextRef in sync with data.text coming from parent/props
  useEffect(() => {
    savedTextRef.current = data.text || '';
  }, [data.text]);

  const startEditing = useCallback(() => {
    setEditValue(data.text || '');
    setEditing(true);
  }, [data.text]);

  useEffect(() => {
    const handleEditNode = (event: Event) => {
      const nodeId = String((event as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '');
      if (nodeId === id) startEditing();
    };
    window.addEventListener('canvas:editNode', handleEditNode);
    return () => window.removeEventListener('canvas:editNode', handleEditNode);
  }, [id, startEditing]);

  const generateText = useCallback(async (prompt: string, settings?: ComposerSettings) => {
    const store = useProjectStore.getState();
    const projectId = store.project?.id;
    if (!projectId) {
      store.setNodeStatus(id, 'failed', '当前项目不存在，无法生成文本');
      return;
    }

    const controller = new AbortController();
    const actionId = settings?.actionId || 'polish';
    const model = resolveTextModelId(settings?.model);
    const options = parseComposerSpec(settings?.spec);
    let streamedContent = '';
    let hasAppliedTextUpdate = false;
    generationAbortRef.current = controller;
    persistComposerData({ lastActionId: actionId });
    store.setNodeStatus(id, 'generating', '生成中...');

    if (isLovioaCanvasRoute()) {
      try {
        const targetNode = store.canvasNodes.find((node) => node.id === id);
        if (!targetNode) throw new Error('找不到当前文本节点。');
        const result = await runLovioaCanvasNodeAction({
          actionId,
          actionLabel: '生成或润色文本',
          prompt: [
            `请生成或润色当前文本节点。用户要求：${prompt}`,
            '如果目标节点属于分镜，请把最终内容写回对应分镜；如果是普通文本节点，请返回可直接写入节点的最终文本更新。',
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
          model,
          nodeData: [{
            id,
            type: 'textNode',
            data: {
              ...data,
              model: settings?.model || model,
              spec: mergeComposerSpec(settings?.spec, options),
              ...(settings?.toolValues || {}),
              prompt,
              inputClips: data.inputClips,
            },
          }],
          generationOptions: options,
        },
        (chunk) => {
          if (chunk.type === 'chunk' || chunk.type === 'token') {
            streamedContent += typeof chunk.content === 'string' ? chunk.content : '';
          }

          const jobId = typeof (chunk as unknown as { jobId?: unknown }).jobId === 'string'
            ? String((chunk as unknown as { jobId: string }).jobId)
            : '';
          if (jobId && data.lastJobId !== jobId) persistComposerData({ lastJobId: jobId });
          if (chunk.type === 'error') {
            useProjectStore.getState().setNodeStatus(id, 'failed', chunk.content || '生成失败');
            return;
          }

          if (chunk.type === 'node_update' && chunk.data) {
            // The action stream has emitted both flat node updates and
            // `{ data: { node_id, data: { text } } }` envelopes over time.
            // Normalize both shapes before merging into the canvas node.
            const nestedData = chunk.data.data;
            const updateData = {
              ...chunk.data,
              ...(nestedData && typeof nestedData === 'object' && !Array.isArray(nestedData)
                ? nestedData as Record<string, unknown>
                : {}),
            };
            const chunkNodeId = String(
              updateData.node_id ?? updateData.nodeId ?? chunk.nodeId ?? '',
            );
            if (chunkNodeId !== id) return;
            delete updateData.node_id;
            delete updateData.nodeId;
            delete updateData.data;
            const current = useProjectStore.getState();
            const nodes = current.canvasNodes.map((node) =>
              node.id === id
                ? { ...node, data: { ...node.data, ...updateData } }
                : node,
            );
            current.setCanvasState(nodes, current.canvasEdges, current.canvasViewport, current.canvasProjectId);
            void current.persistCanvasState();
            if (updateData.text !== undefined) {
              hasAppliedTextUpdate = true;
              savedTextRef.current = String(updateData.text);
              current.setNodeStatus(id, 'completed', '生成完成');
            }
          }

          // Some providers close with a `done` event after streaming content
          // but omit the explicit node_update event. Text actions still have
          // an unambiguous result, so apply it instead of only showing success.
          if (chunk.type === 'done' && !hasAppliedTextUpdate) {
            const generatedText = getGeneratedText(streamedContent || chunk.content);
            if (!generatedText) return;
            const current = useProjectStore.getState();
            current.updateCanvasNodeData(id, { text: generatedText });
            savedTextRef.current = generatedText;
            current.setNodeStatus(id, 'completed', '生成完成');
            hasAppliedTextUpdate = true;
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

  const doSave = useCallback(() => {
    setEditing(false);
    const currentText = editValue;

    // Guard: only save if the value actually changed
    if (currentText === savedTextRef.current) return;

    const store = useProjectStore.getState();
    const nodes = store.canvasNodes.map((n) => {
      if (n.id === id) {
        return {
          ...n,
          data: {
            ...n.data,
            text: currentText,
            height: (n.data as TextNodeData).height ?? DEFAULT_HEIGHT,
          },
        };
      }
      return n;
    });
    store.pushState();
    store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    void store.persistCanvasState();
  }, [editValue, id]);

  const handleBlur = useCallback(() => {
    // 200ms delay to prevent accidental saves when clicking outside the dialog
    blurTimerRef.current = setTimeout(() => {
      doSave();
    }, 200);
  }, [doSave]);

  const handleFocus = useCallback(() => {
    // Cancel blur timer when the textarea regains focus
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Cancel edit and restore original value
        if (blurTimerRef.current) {
          clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        setEditing(false);
        setEditValue(savedTextRef.current);
      }
      // Ctrl+Enter / Cmd+Enter to save immediately
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isComposingRef.current) {
        e.preventDefault();
        if (blurTimerRef.current) {
          clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        doSave();
      }
    },
    [doSave],
  );

  return (
    <div
      className="canvas-node canvas-text-node canvas-production-node group relative flex flex-col rounded-[var(--r-md)]"
      style={{
        width: data.width,
        height: computedHeight,
        fontSize: data.fontSize ?? 16,
        color: data.color ?? 'var(--color-workspace-secondary)',
      }}
    >
      {/* Left: original text area */}
      <div
        className="canvas-production-node-result canvas-text-content relative"
        style={{ width: data.width, height: computedHeight, flexShrink: 0 }}
      >
        <RelationDot nodeId={id} />
        <Handle
          type="target"
          position={Position.Left}
          className="!w-2 !h-2 !bg-[var(--color-bg-tertiary)] !border-[1.5px] !border-[var(--color-text-muted)] !opacity-0 rounded-[var(--r-full)]"
        />

        {editing ? (
          <MentionInput
            value={editValue}
            onChange={(nextValue) => setEditValue(nextValue)}
            onCompositionStart={() => { isComposingRef.current = true; }}
            onCompositionEnd={() => { isComposingRef.current = false; }}
            onBlur={handleBlur}
            onFocus={handleFocus}
            onKeyDown={handleKeyDown}
            autoFocus
            className="canvas-text-inline-editor w-full h-full text-[var(--color-workspace-text)] resize-none overflow-auto"
            style={{ fontSize: data.fontSize ?? 16 }}
          />
        ) : (
          <div
            className="outline-none whitespace-pre-wrap break-words leading-relaxed cursor-pointer rounded-[var(--r-sm)] px-0.5 text-node-scrollable"
            style={{
              maxHeight: '100%',
              overflow: 'auto',
              fontWeight: data.fontWeight ?? 400,
              fontStyle: data.fontStyle ?? 'normal',
              textDecoration: data.textDecoration ?? 'none',
            }}
          >
            {data.text || (
              <span className="opacity-30 italic select-none">空文本</span>
            )}
          </div>
        )}

      </div>
      <NodeConnectHandle nodeId={id} topPercent="50%" />
      <NodeStatusBadge nodeId={id} status={(data as Record<string, unknown>).status as string | undefined} />
      {selected && (
        <NodeComposer
          kind="text"
          nodeId={id}
          lastJobId={data.lastJobId}
          actionId={String(data.lastActionId || 'polish')}
          visible
          onCancel={() => {
            generationAbortRef.current?.abort();
            useProjectStore.getState().setNodeStatus(id, 'idle');
          }}
          initialPrompt={data.prompt || data.text || ''}
          placeholder="输入内容或让 AI 生成…"
          modelLabel={String(data.model || '服务默认文本模型')}
          modelOptions={[]}
          initialModel={String(data.model || '')}
          specLabel=""
          initialSpec={data.spec}
          initialMarked={Boolean(data.marked)}
          initialToolValues={{ style: data.style }}
          referenceName={data.referenceName}
          referenceUrl={data.referenceImageUrl || data.referenceUrl}
          inputClips={data.inputClips}
          quickActions={[]}
          onSubmit={generateText}
          onReferenceChange={(reference) => persistComposerData({
            referenceName: reference?.name || '',
            referenceUrl: reference?.url || '',
            referenceImageUrl: reference?.url || '',
          })}
          onPromptChange={(prompt) => persistComposerData({ prompt })}
          onModelChange={(model) => persistComposerData({ model })}
          onSpecChange={(spec) => persistComposerData({ spec })}
          onMarkedChange={(marked) => persistComposerData({ marked })}
          onToolChange={(tool, value) => persistComposerData({ [tool]: value })}
          onInputClipsChange={(clips) => persistComposerData(composerInputClipUpdates(clips))}
        />
      )}

    </div>
  );
}

export default memo(TextNode, (prev, next) => {
  return prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data?.text === next.data?.text &&
    prev.data?.width === next.data?.width &&
    prev.data?.height === next.data?.height &&
    prev.data?.fontSize === next.data?.fontSize &&
    prev.data?.color === next.data?.color &&
    prev.data?.fontWeight === next.data?.fontWeight &&
    prev.data?.prompt === next.data?.prompt &&
    prev.data?.model === next.data?.model &&
    prev.data?.spec === next.data?.spec &&
    prev.data?.style === next.data?.style &&
    prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
    prev.data?.referenceUrl === next.data?.referenceUrl &&
    prev.data?.referenceName === next.data?.referenceName &&
    prev.data?.inputClips === next.data?.inputClips;
});
