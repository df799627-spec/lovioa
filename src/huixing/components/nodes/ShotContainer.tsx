import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Layout, ChevronDown, ChevronRight } from 'lucide-react';
import type { ShotContainerData, CanvasFlowNode, CanvasNode, CanvasNodeType } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { useApp } from '../../../context/AppContext';
import api, { COMIC_V2, resolveMediaUrl } from '../../api/client';
import RelationDot from './RelationDot';
import NodeConnectHandle from './NodeConnectHandle';
import NodeStatusBadge from './NodeStatusBadge';
import { NodeContextMenu, type ContextMenuItem } from './NodeContextMenu';
import { SHOT_CONTAINER_CHILD_OPTIONS } from '../../components/canvas/connectHelpers';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import { useCanvasMediaVisibility } from './useCanvasMediaVisibility';
import { requestCanvasImageGeneration } from '../../lib/canvasGenerationGuard';
import { resolveCanvasStyleBinding } from '../../lib/canvasStyle';
import { getActiveStyleContext } from '../../lib/projectMeta';
import {
  composerInputClipUpdates,
  mergeComposerSpec,
  parseComposerSpec,
  persistCanvasNodeData,
} from './nodeData';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../../lib/lovioaCanvasAgent';

type ShotContainerProps = NodeProps<CanvasFlowNode<ShotContainerData>>;

const DEFAULT_WIDTH = 400;
const DEFAULT_HEIGHT = 300;
const TITLE_BAR_HEIGHT = 32;

const SHOT_MODEL_IDS: Record<string, string> = {
  'G image 2': 'g_image_2',
  'G image 1': 'g_image_1',
  'Flux 1.1': 'flux_1_1',
};

export function resolveShotModelId(model?: string): string {
  const label = String(model ?? '').trim();
  if (!label || label.startsWith('服务默认')) return '';
  return SHOT_MODEL_IDS[label] || label || 'g_image_2';
}

function ShotContainer({ data, id, selected }: ShotContainerProps) {
  const { registerGenerationJob } = useApp();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.title || '');
  const [createMenuPos, setCreateMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const generationAbortRef = useRef<AbortController | null>(null);

  const isExpanded = data.expanded !== false;
  const extraData = data as Record<string, unknown>;
  const shotNumber = extraData.shotNo ?? extraData.shotIndex;
  const displayTitle = data.title || (shotNumber ? `镜头 ${shotNumber}` : '分镜');
  const imageVariants = Array.isArray(data.imageUrls)
    ? data.imageUrls.filter((value): value is string => typeof value === 'string' && value.length > 0)
    : [];
  const imageVariantKey = imageVariants.join('|');
  const activeImageUrl = imageVariants[activeImageIndex] || data.imageUrl;
  const previewUrl = data.storyboardUrl || activeImageUrl;
  const previewDisplayUrl = resolveMediaUrl(previewUrl);
  const { hostRef: mediaHostRef, visible: mediaVisible } = useCanvasMediaVisibility(previewDisplayUrl, selected);
  const hasLoadedPreview = Boolean(previewUrl && mediaVisible);
  const persistComposerData = useCallback(
    (updates: Record<string, unknown>) => persistCanvasNodeData(id, updates),
    [id],
  );

  useEffect(() => {
    setActiveImageIndex(0);
  }, [data.imageUrl, imageVariantKey]);

  // Count child nodes by parentId
  const childCount = useProjectStore(
    useCallback((s) => s.canvasNodes.filter((n) => n.parentId === id).length, [id]),
  );

  // Toggle expanded state
  const toggleExpanded = useCallback(() => {
    const store = useProjectStore.getState();
    const nodes: CanvasNode[] = store.canvasNodes.map((n) =>
      n.id !== id
        ? n
        : {
            ...n,
            data: {
              ...(n.data as ShotContainerData),
              expanded: !isExpanded,
            } as ShotContainerData,
          },
    );
    store.pushState();
    store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    void store.persistCanvasState();
  }, [id, isExpanded]);

  // Sync title draft when data changes externally
  useEffect(() => {
    setTitleDraft(data.title || '');
  }, [data.title]);

  // Auto-focus title input when editing starts
  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  // ---- title editing ----
  const persistTitle = useCallback(
    (newTitle: string) => {
      const store = useProjectStore.getState();
      const nodes: CanvasNode[] = store.canvasNodes.map((n) =>
        n.id !== id
          ? n
          : {
              ...n,
              data: {
                ...(n.data as ShotContainerData),
                title: newTitle.trim(),
              } as ShotContainerData,
            },
      );
      store.pushState();
      store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
      void store.persistCanvasState();
    },
    [id],
  );

  const commitTitle = useCallback(() => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== data.title) {
      persistTitle(trimmed);
    }
  }, [titleDraft, data.title, persistTitle]);

  const startEditingTitle = useCallback(() => {
    setTitleDraft(data.title || '');
    setEditingTitle(true);
  }, [data.title]);

  useEffect(() => {
    const handleEditNode = (event: Event) => {
      const nodeId = String((event as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '');
      if (nodeId === id) startEditingTitle();
    };
    window.addEventListener('canvas:editNode', handleEditNode);
    return () => window.removeEventListener('canvas:editNode', handleEditNode);
  }, [id, startEditingTitle]);

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitTitle();
      }
      if (e.key === 'Escape') {
        setEditingTitle(false);
        setTitleDraft(data.title || '');
      }
    },
    [commitTitle, data.title],
  );

  const generateShotImage = useCallback(async (prompt: string, settings?: ComposerSettings) => {
    const store = useProjectStore.getState();
    const projectId = store.project?.id;
    if (!projectId) {
      store.setNodeStatus(id, 'failed', '当前项目不存在，无法生成分镜画面');
      return;
    }
    const permission = requestCanvasImageGeneration({
      projectId,
      requirementData: store.project?.requirementData,
      nodeStyle: data,
    });
    if (permission !== true && !(await permission)) return;

    const controller = new AbortController();
    generationAbortRef.current = controller;
    const modelId = resolveShotModelId(settings?.model);
    const parsedOptions = parseComposerSpec(settings?.spec);
    const options: Record<string, string> = {
      quality: parsedOptions.quality || '标准画质',
      resolution: parsedOptions.resolution || '2K',
      ratio: parsedOptions.ratio || '16:9',
      count: parsedOptions.count || '1',
    };
    const effectiveStyle = resolveCanvasStyleBinding(
      data,
      getActiveStyleContext(store.project?.requirementData),
    );
    const actionId = settings?.actionId || 'gen_shot_image';
    persistComposerData({ lastActionId: actionId });
    store.setNodeStatus(id, 'generating', '生成中...');

    if (isLovioaCanvasRoute()) {
      try {
        const targetNode = store.canvasNodes.find((node) => node.id === id);
        if (!targetNode) throw new Error('找不到当前分镜节点。');
        const result = await runLovioaCanvasNodeAction({
          actionId,
          actionLabel: '生成分镜画面',
          prompt: [
            `请为当前分镜生成画面。最终提示词：${prompt}`,
            effectiveStyle?.stylePrompt || effectiveStyle?.style || '',
            '生成结果必须绑定到当前分镜节点。',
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
      await api.sse<{
        type: string;
        nodeId?: string;
        imageUrl?: string;
        data?: Record<string, unknown>;
        content?: string;
        imageUrls?: string[];
      }>(
        `${COMIC_V2}/actions/generate`,
        {
          actionId,
          projectId,
          model: modelId,
          resolution: options.resolution,
          nodeData: [{
            id,
            type: 'shotContainer',
            data: {
              ...data,
              ...(effectiveStyle || {}),
              model: settings?.model || modelId,
              spec: mergeComposerSpec(settings?.spec, options),
              ...(options.ratio ? { aspectRatio: options.ratio } : {}),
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
          const chunkData = chunk.data && typeof chunk.data === 'object'
            ? chunk.data as Record<string, unknown>
            : {};
          const imageUrl = typeof chunk.imageUrl === 'string'
            ? chunk.imageUrl
            : typeof chunkData.imageUrl === 'string'
              ? chunkData.imageUrl
              : '';
          const imageUrls = Array.isArray(chunk.imageUrls)
            ? chunk.imageUrls.filter((value): value is string => typeof value === 'string')
            : Array.isArray(chunkData.imageUrls)
              ? chunkData.imageUrls.filter((value): value is string => typeof value === 'string')
              : undefined;
          const primaryImageUrl = imageUrl || imageUrls?.[0] || '';
          const targetNodeId = typeof chunkData.node_id === 'string'
            ? chunkData.node_id
            : chunk.nodeId || id;
          if ((chunk.type === 'node_update' || chunk.type === 'done') && primaryImageUrl && targetNodeId === id) {
            const current = useProjectStore.getState();
            const nodes: CanvasNode[] = current.canvasNodes.map((node) =>
              node.id !== id
                ? node
                : {
                    ...node,
                    data: {
                      ...(node.data as ShotContainerData),
                      imageUrl: primaryImageUrl,
                      src: primaryImageUrl,
                      ...(imageUrls?.length ? { imageUrls } : {}),
                    } as ShotContainerData,
                  },
            );
            current.setCanvasState(nodes, current.canvasEdges, current.canvasViewport, current.canvasProjectId);
            void current.persistCanvasState();
            const shotId = String((current.canvasNodes.find((node) => node.id === id)?.data as any)?.shotId ?? id);
            current.updateShot(shotId, { imageUrl: primaryImageUrl, status: 'completed' });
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

  const retryGeneration = useCallback(() => {
    void generateShotImage(
      String(data.prompt || data.description || '').trim(),
      {
        model: String(data.model || ''),
        spec: String(data.spec || '16:9 · 标准画质 · 2K · 1张'),
        marked: Boolean(data.marked),
        toolValues: {
          camera: data.camera,
          effect: data.effect,
          role: data.role,
          style: data.style,
        },
      },
    );
  }, [data, generateShotImage]);

  // ---- node creation menu ----
  const openCreateMenu = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setCreateMenuPos({ x: event.clientX, y: event.clientY });
  }, []);

  const closeCreateMenu = useCallback(() => {
    setCreateMenuPos(null);
  }, []);

  const requestCreateNode = useCallback(
    (type: CanvasNodeType) => {
      if (!createMenuPos) return;
      window.dispatchEvent(
        new CustomEvent('canvas:createNodeRequest', {
          detail: {
            type,
            shotId: data.shotId || id,
            screenPosition: createMenuPos,
            parentId: id,
          },
        }),
      );
      closeCreateMenu();
    },
    [closeCreateMenu, createMenuPos, data.shotId, id],
  );

  const createMenuItems: ContextMenuItem[] = SHOT_CONTAINER_CHILD_OPTIONS.map((option) => ({
    label: option.label,
    onClick: () => requestCreateNode(option.nodeType!),
  }));

  const width = data.width ?? DEFAULT_WIDTH;
  const resultHeight = data.height ?? DEFAULT_HEIGHT;
  const height = isExpanded ? resultHeight + TITLE_BAR_HEIGHT : TITLE_BAR_HEIGHT;

  return (
    <div
      className="canvas-node canvas-shot-node canvas-production-node group relative rounded-[var(--r-md)]"
      style={{
        width,
        height,
      }}
      data-context-target
      onDoubleClick={openCreateMenu}
    >
      {/* ---- Title bar ---- */}
      <div
        className="canvas-node-header flex items-center justify-between shrink-0 px-3 select-none"
        style={{ height: TITLE_BAR_HEIGHT }}
      >
        <div className="flex items-center gap-1 flex-1 min-w-0">
          <button
            type="button"
            className="flex-shrink-0 p-0.5 rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--color-accent-muted)]"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpanded();
            }}
            title={isExpanded ? '折叠' : '展开'}
            aria-label={isExpanded ? '折叠分镜容器' : '展开分镜容器'}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          {editingTitle ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={handleTitleKeyDown}
              onBlur={commitTitle}
              className="h-6 flex-1 border border-[var(--color-border-default)] bg-[var(--color-accent-muted)] px-2 text-xs text-[var(--color-workspace-secondary)] outline-none rounded-[var(--r-full)]"
            />
          ) : (
            <>
              <span className="canvas-node-type">镜头</span>
              <span className="text-xs font-semibold text-[var(--color-workspace-text)] truncate flex-1">
                {displayTitle}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {childCount > 0 && (
              <span className="canvas-node-count">
                {childCount > 0 ? `${childCount} 个子节点` : '待编排'}
              </span>
          )}
        </div>
      </div>

      {/* ---- Body: child nodes render here via React Flow parentId ---- */}
      {isExpanded && (
        <div
          className="canvas-node-body w-full relative"
          style={{ height: height - TITLE_BAR_HEIGHT }}
        >
          <div
            ref={mediaHostRef}
            className="canvas-production-node-result canvas-shot-node-result"
            style={{ width, height: resultHeight }}
          >
          {/* ---- Keep the shot recognizable without requiring selection ---- */}
          {hasLoadedPreview && (
            <div className="absolute top-2 left-2 pointer-events-none select-none z-0">
              <img
                src={previewDisplayUrl}
                alt={data.description || displayTitle}
                loading="lazy"
                decoding="async"
                className="canvas-node-preview h-[78px] w-[118px] rounded-[var(--r-sm)] object-cover"
                draggable={false}
              />
              {!data.storyboardUrl && imageVariants.length > 1 && (
                <div className="pointer-events-auto mt-1 flex items-center gap-1 rounded-[var(--r-sm)] bg-[var(--color-media-overlay)] p-1">
                  {imageVariants.map((url, index) => (
                    <button
                      type="button"
                      key={`${url}-${index}`}
                      className={`h-6 w-6 overflow-hidden rounded-[var(--r-sm)] border ${
                        index === activeImageIndex
                          ? 'border-[var(--color-canvas-accent)]'
                          : 'border-[var(--color-media-control-border-strong)] opacity-70 hover:opacity-100'
                      }`}
                      title={`查看第 ${index + 1} 张画面`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setActiveImageIndex(index);
                      }}
                    >
                      <img
                        src={resolveMediaUrl(url)}
                        alt={`第 ${index + 1} 张画面`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                  <span className="px-1 text-xs text-[var(--color-media-text-secondary)]">{imageVariants.length} 张结果</span>
                </div>
              )}
            </div>
          )}
          {data.description && (
            <p className={`canvas-node-description absolute left-2 top-[88px] max-w-[calc(100%-16px)] text-xs leading-[1.45] line-clamp-2 break-all ${
              hasLoadedPreview ? 'pl-[108px]' : ''
            }`}>
              {data.description}
            </p>
          )}
          <span className="canvas-media-label pointer-events-none absolute left-3 top-3">
            <Layout size={12} /> 分镜结果
          </span>
          </div>
        </div>
      )}

      {/* ---- Compare overlay ---- */}
      {showCompare && data.imageUrl && data.previousImageUrl && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-media-overlay-strong)] backdrop-blur-sm"
          onClick={() => setShowCompare(false)}>
          <div className="flex gap-4 p-4 max-w-[90vw] max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col items-center gap-2">
              <img src={resolveMediaUrl(data.previousImageUrl)} alt="上一版" className="max-h-[70vh] max-w-[40vw] rounded-[var(--r-md)] border border-[var(--color-border-default)] object-contain" />
              <span className="text-xs text-[var(--color-text-secondary)]">上一版</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <img src={resolveMediaUrl(data.imageUrl)} alt="当前版" className="max-h-[70vh] max-w-[40vw] rounded-[var(--r-md)] border border-[var(--color-accent)] object-contain" />
              <span className="text-xs text-[var(--color-accent)]">当前版</span>
            </div>
          </div>
        </div>
      )}

      {/* ---- Handles ---- */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[var(--color-bg-tertiary)] !border-[1.5px] !border-[var(--color-text-muted)] !opacity-0 rounded-[var(--r-full)]"
      />
      <NodeConnectHandle nodeId={id} />
      <NodeStatusBadge
        nodeId={id}
        status={extraData.status as string | undefined}
        errorMessage={extraData.errorMessage as string | undefined}
        onRetry={retryGeneration}
      />
      {/* ---- Relation dot ---- */}
      <RelationDot nodeId={id} />
      {selected && (
        <NodeComposer
          kind="shot"
          nodeId={id}
          lastJobId={extraData.lastJobId as string | undefined}
          actionId={String(extraData.lastActionId || 'gen_shot_image')}
          visible
          onCancel={() => {
            if (extraData.lastJobId) {
              const jobId = String(extraData.lastJobId);
              const cancel = isLovioaCanvasRoute()
                ? api.cancelCanvasGenerationJob(jobId)
                : api.cancelActionJob(jobId);
              void cancel.catch(() => undefined);
            }
            generationAbortRef.current?.abort();
            useProjectStore.getState().setNodeStatus(id, 'idle');
          }}
          initialPrompt={data.prompt || data.description || ''}
          placeholder="描述这个分镜的画面构图、镜头角度、光影氛围..."
          modelLabel={String(data.model || '服务默认图片模型')}
          modelOptions={[]}
          initialModel={String(data.model || '')}
          specLabel={String(data.spec || '16:9 · 标准画质 · 2K · 1张')}
          initialSpec={data.spec}
          initialMarked={Boolean(data.marked)}
          styleBinding={resolveCanvasStyleBinding(
            data,
            getActiveStyleContext(useProjectStore.getState().project?.requirementData),
          )}
          initialToolValues={{
            camera: data.camera,
            effect: data.effect,
            role: data.role,
            style: data.style,
          }}
          referenceName={data.referenceName}
          referenceUrl={data.referenceImageUrl || data.referenceUrl}
          inputClips={data.inputClips}
          quickActions={[]}
          onSubmit={generateShotImage}
          onReferenceChange={(reference) => persistComposerData({
            referenceName: reference?.name || '',
            referenceUrl: reference?.url || '',
            referenceImageUrl: reference?.url || '',
          })}
          onOpenStyleLibrary={() => {
            window.dispatchEvent(new CustomEvent('workspace:openStyleLibrary', {
              detail: { nodeId: id },
            }));
          }}
          onPromptChange={(prompt) => persistComposerData({ prompt })}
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

      {/* ---- Context menu ... ---- */}
      {createMenuPos && (
        <NodeContextMenu
          position={createMenuPos}
          items={createMenuItems}
          menuId={id}
          onClose={closeCreateMenu}
        />
      )}

    </div>
  );
}

export default memo(ShotContainer, (prev, next) => {
  return prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data?.imageUrl === next.data?.imageUrl &&
    prev.data?.imageUrls?.join('|') === next.data?.imageUrls?.join('|') &&
    prev.data?.storyboardUrl === next.data?.storyboardUrl &&
    (prev.data?.storyboardReferenceImages?.length ?? 0) === (next.data?.storyboardReferenceImages?.length ?? 0) &&
    prev.data?.description === next.data?.description &&
    prev.data?.styleScope === next.data?.styleScope &&
    prev.data?.styleId === next.data?.styleId &&
    prev.data?.stylePrompt === next.data?.stylePrompt &&
    prev.data?.styleLock === next.data?.styleLock &&
    prev.data?.styleReferenceImageUrl === next.data?.styleReferenceImageUrl &&
    prev.data?.camera === next.data?.camera &&
    prev.data?.effect === next.data?.effect &&
    prev.data?.role === next.data?.role &&
    prev.data?.style === next.data?.style &&
    prev.data?.title === next.data?.title &&
    prev.data?.expanded === next.data?.expanded &&
    prev.data?.status === next.data?.status &&
    prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
    prev.data?.referenceUrl === next.data?.referenceUrl &&
    prev.data?.referenceName === next.data?.referenceName &&
    prev.data?.inputClips === next.data?.inputClips;
});
