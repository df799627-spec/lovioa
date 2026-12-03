import { memo, useState, useCallback, useRef, useEffect } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Image, Upload, ZoomIn, Maximize2, Download, X } from 'lucide-react';
import type { ImageNodeData, CanvasFlowNode } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { useApp } from '../../../context/AppContext';
import { api, COMIC_V2, resolveMediaUrl } from '../../api/client';
import RelationDot from './RelationDot';
import NodeStatusBadge from './NodeStatusBadge';
import NodeConnectHandle from './NodeConnectHandle';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import { useCanvasMediaVisibility } from './useCanvasMediaVisibility';
import {
  aspectRatioToNumber,
  mergeComposerSpec,
  parseComposerSpec,
  persistCanvasNodeData,
  resolveCanvasAspectRatio,
  composerInputClipUpdates,
} from './nodeData';
import { requestCanvasImageGeneration } from '../../lib/canvasGenerationGuard';
import { resolveCanvasStyleBinding } from '../../lib/canvasStyle';
import { getActiveStyleContext } from '../../lib/projectMeta';
import {
  isLovioaCanvasRoute,
  runLovioaCanvasNodeAction,
} from '../../lib/lovioaCanvasAgent';

type ImageNodeProps = NodeProps<CanvasFlowNode<ImageNodeData>>;

function imageVariantKey(data: ImageNodeData | undefined): string {
  const rawVariants = (data as (ImageNodeData & { imageUrls?: unknown }) | undefined)?.imageUrls;
  return Array.isArray(rawVariants)
    ? rawVariants.filter((value): value is string => typeof value === 'string').join('|')
    : '';
}

const IMAGE_MODEL_IDS: Record<string, string> = {
  'Lib Image': 'g_image_2',
  'G image 2': 'g_image_1',
  'Flux 1.1': 'flux_1_1',
};

function resolveImageModelId(model?: string): string {
  const label = String(model ?? '').trim();
  if (!label || label.startsWith('服务默认')) return '';
  return IMAGE_MODEL_IDS[label] || label || 'g_image_2';
}

/* ── 图片查看器 ── */
function ImageViewer({ src, alt, onClose }: { src: string; alt?: string; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const dragStart = useRef({ x: 0, y: 0, tx: 0, ty: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  // 禁止页面滚动 & ESC 关闭
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // 滚轮缩放（以鼠标位置为中心）
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setScale((prevScale) => {
      const nextScale = Math.min(Math.max(prevScale * delta, 0.1), 20);
      // 以鼠标位置为缩放中心，调整平移
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const mx = e.clientX - rect.left - rect.width / 2;
        const my = e.clientY - rect.top - rect.height / 2;
        const ratio = nextScale / prevScale;
        setTranslate((t) => ({
          x: mx - ratio * (mx - t.x),
          y: my - ratio * (my - t.y),
        }));
      }
      return nextScale;
    });
  }, []);

  // 拖拽平移
  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return; // 仅左键
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, tx: translate.x, ty: translate.y };
  }, [translate]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setTranslate({ x: dragStart.current.tx + dx, y: dragStart.current.ty + dy });
  }, [dragging]);

  const handlePointerUp = useCallback(() => {
    setDragging(false);
  }, []);

  // 适应屏幕：根据图片实际尺寸和视口计算缩放比
  const fitScreen = useCallback(() => {
    if (!naturalSize) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
      return;
    }
    const vw = window.innerWidth * 0.9;
    const vh = window.innerHeight * 0.85;
    const fitScale = Math.min(vw / naturalSize.w, vh / naturalSize.h, 1);
    setScale(fitScale);
    setTranslate({ x: 0, y: 0 });
  }, [naturalSize]);

  // 原图大小：1:1 像素显示
  const originalSize = useCallback(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, []);

  // 图片加载完成时记录自然尺寸并自动适应屏幕
  const handleImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    setNaturalSize({ w: naturalWidth, h: naturalHeight });
    // 自动适应屏幕
    const vw = window.innerWidth * 0.9;
    const vh = window.innerHeight * 0.85;
    const fitScale = Math.min(vw / naturalWidth, vh / naturalHeight, 1);
    setScale(fitScale);
    setTranslate({ x: 0, y: 0 });
  }, []);

  // 下载
  const handleDownload = useCallback(() => {
    const a = document.createElement('a');
    a.href = src;
    a.download = alt || 'image';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [src, alt]);

  return (
    <div
      ref={containerRef}
      className="image-viewer-overlay"
      onWheel={handleWheel}
      onClick={(e) => {
        // 点击背景关闭（非图片区域）
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* 图片容器 */}
      <div
        className="image-viewer-image-wrapper"
        style={{
          transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`,
          cursor: dragging ? 'grabbing' : scale > 1 ? 'grab' : 'default',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt={alt || ''}
          className="image-viewer-image"
          draggable={false}
          onLoad={handleImageLoad}
          style={naturalSize ? { width: naturalSize.w, height: naturalSize.h } : undefined}
        />
      </div>

      {/* 底部工具栏 */}
      <div
        className="image-viewer-toolbar"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={originalSize}
          className="image-viewer-toolbar-btn"
          title="原图大小 (1:1)"
        >
          <ZoomIn size={16} />
          <span>1:1</span>
        </button>
        <button
          onClick={fitScreen}
          className="image-viewer-toolbar-btn"
          title="适应屏幕"
        >
          <Maximize2 size={16} />
          <span>适应</span>
        </button>
        <button
          onClick={handleDownload}
          className="image-viewer-toolbar-btn"
          title="下载"
        >
          <Download size={16} />
          <span>下载</span>
        </button>
        <div className="image-viewer-toolbar-divider" />
        <button
          onClick={onClose}
          className="image-viewer-toolbar-btn image-viewer-toolbar-btn-close"
          title="关闭 (ESC)"
        >
          <X size={16} />
          <span>关闭</span>
        </button>
      </div>
    </div>
  );
}

/* ── ImageNode ── */
function ImageNode({ data, selected, id }: ImageNodeProps) {
  const { registerGenerationJob } = useApp();
  const [imgError, setImgError] = useState(false);
  const [imgLoading, setImgLoading] = useState(true);
  const [showViewer, setShowViewer] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const generationAbortRef = useRef<AbortController | null>(null);
  const hasSrc = !!data.src;
  const composerData = data as ImageNodeData;
  const imageAspectRatio = resolveCanvasAspectRatio(composerData.aspectRatio, composerData.spec);
  const imageFrameWidth = Math.max(160, Number(data.width) || 480);
  const imageFrameHeight = Math.max(90, Math.round(imageFrameWidth / aspectRatioToNumber(imageAspectRatio)));
  const rawImageVariants = (data as ImageNodeData & { imageUrls?: unknown }).imageUrls;
  const imageVariants = Array.isArray(rawImageVariants)
    ? rawImageVariants.filter((value): value is string => typeof value === 'string' && value.length > 0)
    : [];
  const imageVariantKey = imageVariants.join('|');
  const activeImageSrc = imageVariants[activeImageIndex] || data.src;
  // SSE results use the canonical `/output` path. Resolve it only at render
  // time so private media receives the current auth token without persisting
  // that token into the canvas graph.
  const activeImageDisplayUrl = resolveMediaUrl(activeImageSrc);
  const { hostRef: mediaHostRef, visible: mediaVisible } = useCanvasMediaVisibility(activeImageDisplayUrl, selected);
  const persistComposerData = useCallback(
    (updates: Record<string, unknown>) => persistCanvasNodeData(id, updates),
    [id],
  );
  // 当 src 变化时重置 loading 状态
  useEffect(() => {
    setImgLoading(true);
    setImgError(false);
  }, [data.src]);

  useEffect(() => {
    setActiveImageIndex(0);
  }, [data.src, imageVariantKey]);

  const handleImageDoubleClick = useCallback((e: React.MouseEvent) => {
    // 单击保留给节点选中和画布操作，双击才打开图片查看器。
    if (hasSrc && !imgError) {
      e.stopPropagation();
      setShowViewer(true);
    }
  }, [hasSrc, imgError]);

  const updateNodeSrc = useCallback((newSrc: string) => {
    const store = useProjectStore.getState();
    const nodes = store.canvasNodes.map((n) => {
      if (n.id === id) {
        return { ...n, data: { ...n.data, src: newSrc, imageUrl: newSrc, imageUrls: undefined } };
      }
      return n;
    });
    store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    void store.persistCanvasState();
    setImgError(false);
    setImgLoading(true);
  }, [id]);

  const uploadImageAsset = useCallback(async (file: File) => {
    if (isLovioaCanvasRoute()) {
      const result = await api.uploadCanvasAsset(file);
      return result.url;
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', 'image');
    const result = await api.uploadAsset(formData);
    if (result.code !== 0 || !result.data?.url) {
      throw new Error(result.message || '上传失败');
    }
    return result.data.url;
  }, []);

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 验证文件类型
    if (!file.type.startsWith('image/')) {
      setUploadError('请选择图片文件');
      return;
    }

    setIsUploading(true);
    setUploadError(null);

    try {
      updateNodeSrc(await uploadImageAsset(file));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传失败');
    } finally {
      setIsUploading(false);
      // 重置 input 以允许重复选择同一文件
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [updateNodeSrc, uploadImageAsset]);

  // ── Ctrl+V 粘贴图片 ──
  useEffect(() => {
    if (!selected) return;

    const handlePaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      // 查找图片类型的 item
      const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'));
      if (!imageItem) return;

      // 阻止默认粘贴行为，避免影响其他逻辑
      e.preventDefault();
      e.stopPropagation();

      // 获取图片文件
      const file = imageItem.getAsFile();
      if (!file) return;

      setIsUploading(true);
      setUploadError(null);

      try {
        updateNodeSrc(await uploadImageAsset(file));
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : '上传失败');
      } finally {
        setIsUploading(false);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [selected, updateNodeSrc, uploadImageAsset]);

  // ── 拖拽上传处理 ──
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    // 仅在空状态时启用拖拽
    if (hasSrc) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, [hasSrc]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (hasSrc) return;
    e.preventDefault();
    e.stopPropagation();
  }, [hasSrc]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (hasSrc) return;
    e.preventDefault();
    e.stopPropagation();
    // 检查是否真的离开了节点区域
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      setIsDragOver(false);
    }
  }, [hasSrc]);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    if (hasSrc) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const file = files[0];

    // 验证文件类型
    if (!file.type.startsWith('image/')) {
      setUploadError('请拖拽图片文件');
      return;
    }

    setIsUploading(true);
    setUploadError(null);

    try {
      updateNodeSrc(await uploadImageAsset(file));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '上传失败');
    } finally {
      setIsUploading(false);
    }
  }, [hasSrc, updateNodeSrc, uploadImageAsset]);

  const generateImage = useCallback(async (prompt: string, settings?: ComposerSettings) => {
    const store = useProjectStore.getState();
    const projectId = store.project?.id;
    if (!projectId) {
      store.setNodeStatus(id, 'failed', '当前项目不存在，无法生成图片');
      return;
    }
    const permission = requestCanvasImageGeneration({
      projectId,
      requirementData: store.project?.requirementData,
      nodeStyle: composerData,
    });
    if (permission !== true && !(await permission)) return;

    const controller = new AbortController();
    generationAbortRef.current = controller;
    const actionId = settings?.actionId || 'gen_scene';
    const modelId = resolveImageModelId(settings?.model);
    const parsedOptions = parseComposerSpec(settings?.spec);
    const defaultRatio = actionId === 'gen_scene' || actionId === 'gen_panorama' ? '2:1' : '16:9';
    const spec = mergeComposerSpec(settings?.spec, {
      quality: parsedOptions.quality || '标准画质',
      resolution: parsedOptions.resolution || '2K',
      ratio: parsedOptions.ratio || defaultRatio,
      count: parsedOptions.count || '1',
    });
    const options: Record<string, string> = {
      quality: parsedOptions.quality || '标准画质',
      resolution: parsedOptions.resolution || '2K',
      ratio: parsedOptions.ratio || defaultRatio,
      count: parsedOptions.count || '1',
    };
    const effectiveStyle = resolveCanvasStyleBinding(
      composerData,
      getActiveStyleContext(store.project?.requirementData),
    );
    persistComposerData({
      lastActionId: actionId,
      aspectRatio: options.ratio,
      spec,
    });
    store.setNodeStatus(id, 'generating', '生成中...');

    if (isLovioaCanvasRoute()) {
      try {
        const targetNode = store.canvasNodes.find((node) => node.id === id);
        if (!targetNode) throw new Error('找不到当前图片节点。');
        const result = await runLovioaCanvasNodeAction({
          actionId,
          actionLabel: '生成图片',
          prompt: [
            `请为当前图片节点生成图片。最终提示词：${prompt}`,
            effectiveStyle?.stylePrompt || effectiveStyle?.style || '',
            '生成结果必须绑定到当前图片节点。',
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
      await api.sse<{
        type: string;
        nodeId?: string;
        imageUrl?: string;
        imageUrls?: string[];
        data?: Record<string, unknown>;
        content?: string;
      }>(
        `${COMIC_V2}/actions/generate`,
        {
          actionId,
          projectId,
          model: modelId,
          resolution: options.resolution,
          nodeData: [{
            id,
            type: 'imageNode',
            data: {
              ...data,
              ...(effectiveStyle || {}),
              model: settings?.model || modelId,
              spec,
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
          const chunkData = chunk.data && typeof chunk.data === 'object' ? chunk.data : {};
          const targetNodeId = String(chunkData.node_id || chunk.nodeId || id);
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
          if ((chunk.type === 'node_update' || chunk.type === 'done') && targetNodeId === id && primaryImageUrl) {
            const current = useProjectStore.getState();
            const nodes = current.canvasNodes.map((node) => {
              if (node.id !== id) return node;
              return {
                ...node,
                data: {
                  ...node.data,
                  src: primaryImageUrl,
                  imageUrl: primaryImageUrl,
                  ...(imageUrls?.length ? { imageUrls } : {}),
                },
              };
            });
            current.setCanvasState(nodes, current.canvasEdges, current.canvasViewport, current.canvasProjectId);
            void current.persistCanvasState();
            setImgError(false);
            setImgLoading(true);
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

  const handleReplaceImage = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // 拖拽状态：仅空状态时才显示拖拽提示
  const showDropHint = isDragOver && !hasSrc;

  return (
    <>
      <div
        className="canvas-node canvas-image-node canvas-production-node group relative rounded-[var(--r-md)]"
        style={{ width: imageFrameWidth, height: imageFrameHeight }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <RelationDot nodeId={id} />
        <div ref={mediaHostRef} className="canvas-production-node-result" style={{ width: imageFrameWidth, height: imageFrameHeight }}>
          {hasSrc && !imgError ? mediaVisible ? (
            <div className="relative w-full h-full">
              <img
                src={activeImageDisplayUrl}
                alt={data.alt ?? ''}
                loading="lazy"
                decoding="async"
                className={`w-full h-full object-cover cursor-zoom-in ${imgLoading ? 'opacity-0 absolute' : ''}`}
                onDoubleClick={handleImageDoubleClick}
                onLoad={() => setImgLoading(false)}
                onError={() => { setImgError(true); setImgLoading(false); }}
              />
              {imageVariants.length > 1 && (
                <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1 rounded-[var(--r-sm)] bg-[var(--color-media-overlay)] p-1 backdrop-blur-sm">
                  {imageVariants.map((url, index) => (
                    <button
                      type="button"
                      key={`${url}-${index}`}
                      className={`h-8 w-8 overflow-hidden rounded-[var(--r-sm)] border ${
                        index === activeImageIndex
                          ? 'border-[var(--color-canvas-accent)]'
                          : 'border-[var(--color-media-control-border-strong)] opacity-70 hover:opacity-100'
                      }`}
                      title={`查看第 ${index + 1} 张结果`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setActiveImageIndex(index);
                        setImgError(false);
                        setImgLoading(true);
                      }}
                    >
                      <img
                        src={resolveMediaUrl(url)}
                        alt={`第 ${index + 1} 张结果`}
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
          ) : (
            <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-2 text-[var(--color-workspace-muted)]">
              <Image size={24} strokeWidth={1.75} className="opacity-30" />
              <span className="text-xs opacity-70">进入视口后加载图片</span>
            </div>
          ) : (
            <div className="pointer-events-none w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--color-workspace-muted)]">
              {isUploading ? (
                <div className="w-6 h-6 border-2 border-[var(--color-workspace-muted)] border-t-[var(--color-accent)] rounded-[var(--r-full)] animate-spin" />
              ) : showDropHint ? (
                <Upload size={24} strokeWidth={1.75} className="opacity-50 text-[var(--color-accent)]" />
              ) : (
                <Image size={24} strokeWidth={1.75} className="opacity-30" />
              )}
              {!isUploading && (
                <>
                  <span className="text-xs opacity-70">还没有图片素材</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="canvas-node-inline-action pointer-events-auto"
                      onClick={(e) => { e.stopPropagation(); handleReplaceImage(); }}
                    >
                      <Upload size={12} />
                      上传图片
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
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
          kind="image"
          nodeId={id}
          lastJobId={composerData.lastJobId}
          actionId={String(composerData.lastActionId || 'gen_scene')}
          visible
          onCancel={() => {
            if (composerData.lastJobId) {
              const cancel = isLovioaCanvasRoute()
                ? api.cancelCanvasGenerationJob(composerData.lastJobId)
                : api.cancelActionJob(composerData.lastJobId);
              void cancel.catch(() => undefined);
            }
            generationAbortRef.current?.abort();
            useProjectStore.getState().setNodeStatus(id, 'idle');
          }}
          initialPrompt={composerData.prompt || ''}
          placeholder="描述图片需求…"
          modelLabel={String(composerData.model || '服务默认图片模型')}
          modelOptions={[]}
          initialModel={String(composerData.model || '')}
          specLabel={String(composerData.spec || '1:1 · 标准画质 · 2K · 1张')}
          initialSpec={composerData.spec}
          initialMarked={Boolean(composerData.marked)}
          styleBinding={resolveCanvasStyleBinding(
            composerData,
            getActiveStyleContext(useProjectStore.getState().project?.requirementData),
          )}
          initialToolValues={{
            effect: composerData.effect,
            role: composerData.role,
            style: composerData.style,
          }}
          referenceName={composerData.referenceName}
          referenceUrl={composerData.referenceImageUrl || composerData.referenceUrl}
          inputClips={composerData.inputClips}
          quickActions={[]}
          onSubmit={generateImage}
          onUpload={() => fileInputRef.current?.click()}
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

      {/* 隐藏的文件输入 */}
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} style={{ display: 'none' }} />

      {/* 全屏图片查看器 — Portal 到 body */}
      {showViewer && (
        <ImageViewer
          src={activeImageDisplayUrl}
          alt={data.alt}
          onClose={() => setShowViewer(false)}
        />
      )}

    </>
  );
}

export default memo(ImageNode, (prev, next) => {
  return prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data?.src === next.data?.src &&
    imageVariantKey(prev.data) === imageVariantKey(next.data) &&
    prev.data?.prompt === next.data?.prompt &&
    prev.data?.styleScope === next.data?.styleScope &&
    prev.data?.styleId === next.data?.styleId &&
    prev.data?.stylePrompt === next.data?.stylePrompt &&
    prev.data?.styleLock === next.data?.styleLock &&
    prev.data?.styleReferenceImageUrl === next.data?.styleReferenceImageUrl &&
    prev.data?.effect === next.data?.effect &&
    prev.data?.role === next.data?.role &&
    prev.data?.style === next.data?.style &&
    prev.data?.spec === next.data?.spec &&
    prev.data?.aspectRatio === next.data?.aspectRatio &&
    prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
    prev.data?.referenceUrl === next.data?.referenceUrl &&
    prev.data?.referenceName === next.data?.referenceName &&
    prev.data?.inputClips === next.data?.inputClips &&
    prev.data?.width === next.data?.width &&
    prev.data?.height === next.data?.height;
});
