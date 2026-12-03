import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  PanelLeft,
  Palette,
  Redo2,
  Save,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ReactFlowProvider } from '@xyflow/react';
import { useApp } from '../../context/AppContext';
import CanvasView from '../../huixing/components/canvas/CanvasView';
import { defaultNodeData } from '../../huixing/components/nodes/nodeDefaults';
import { ToastProvider } from '../../huixing/components/Toast';
import StyleLibrary from '../../huixing/components/prompts/StyleLibrary';
import LeftPanel from '../../huixing/components/panels/LeftPanel';
import { useProjectStore } from '../../huixing/store/useProjectStore';
import { preloadCreativeVideoCapabilities } from '../../services/api';
import Workspace from '../Workspace/Workspace';
import WorkflowNav from '../../components/WorkflowNav/WorkflowNav';
import {
  readStoredArray,
  WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY,
  WORKSPACE_SHOTS_STORAGE_KEY,
} from '../../utils/agentArtifacts';
import '../../huixing/fang-canvas.css';
import '../Workspace/Workspace.css';
import './CanvasWorkspace.css';

const CANVAS_STORAGE_KEY = 'lovioa_workspace_canvas';
const WORKSPACE_IMAGES_STORAGE_KEY = 'lovioa_workspace_images';

function readText(value) {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function buildWorkspaceGraph() {
  const shots = readStoredArray(WORKSPACE_SHOTS_STORAGE_KEY);
  const images = readStoredArray(WORKSPACE_IMAGES_STORAGE_KEY);
  const referenceAssets = readStoredArray(WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY);
  const nodes = [];
  const edges = [];

  shots.forEach((shot, index) => {
    const shotId = readText(shot?.id);
    if (!shotId) return;
    const row = Math.floor(index / 3);
    const column = index % 3;
    const nodeId = `workspace-shot-${shotId}`;
    const imageUrl = readText(shot?.src || shot?.imageUrl || shot?.referenceImageUrl);
    nodes.push({
      id: nodeId,
      type: 'shotContainer',
      position: { x: 90 + column * 500, y: 90 + row * 380 },
      data: {
        ...defaultNodeData('shotContainer'),
        shotId,
        storyboardId: readText(shot?.storyboardId),
        scene: readText(shot?.scene || String(index + 1).padStart(2, '0')),
        title: readText(shot?.title) || `镜头 ${String(index + 1).padStart(2, '0')}`,
        description: readText(shot?.description || shot?.action),
        action: readText(shot?.action),
        prompt: readText(shot?.prompt),
        dialogue: readText(shot?.dialogue),
        sourceExcerpt: readText(shot?.sourceExcerpt),
        expression: readText(shot?.expression),
        cameraAngle: readText(shot?.camera || shot?.cameraAngle),
        shotSize: readText(shot?.shotSize),
        storyboardStyle: shot?.storyboardStyle || null,
        referenceImages: Array.isArray(shot?.referenceImages) ? shot.referenceImages : [],
        referenceAssetKeys: Array.isArray(shot?.referenceAssetKeys) ? shot.referenceAssetKeys : [],
        referenceAssetIds: Array.isArray(shot?.referenceAssetIds) ? shot.referenceAssetIds : [],
        ...(imageUrl ? { src: imageUrl, imageUrl } : {}),
        width: 400,
        height: 280,
      },
      width: 400,
      height: 280,
    });
    if (index > 0) {
      edges.push({
        id: `workspace-shot-edge-${shots[index - 1]?.id}-${shotId}`,
        source: `workspace-shot-${shots[index - 1]?.id}`,
        target: nodeId,
        type: 'default',
        animated: false,
      });
    }
  });

  images.forEach((image, index) => {
    const src = readText(image?.src || image?.imageUrl || image?.url);
    if (!src) return;
    const imageId = readText(image?.id) || `image-${index + 1}`;
    const nodeId = `workspace-image-${imageId}`;
    const linkedShotId = readText(image?.storyboardShotId || image?.shotId);
    nodes.push({
      id: nodeId,
      type: 'imageNode',
      position: { x: 1380, y: 90 + index * 280 },
      data: {
        ...defaultNodeData('imageNode'),
        imageId,
        src,
        imageUrl: src,
        url: src,
        title: readText(image?.title) || `工作区图片 ${index + 1}`,
        prompt: readText(image?.prompt),
        description: readText(image?.meta || image?.description),
        category: readText(image?.category),
        ...(linkedShotId ? { shotId: linkedShotId } : {}),
        width: 360,
        height: 230,
      },
      width: 360,
      height: 230,
    });
    if (linkedShotId) {
      edges.push({
        id: `workspace-image-edge-${linkedShotId}-${imageId}`,
        source: `workspace-shot-${linkedShotId}`,
        target: nodeId,
        type: 'default',
        animated: false,
      });
    }
  });

  // Reference assets remain available to the Agent through context. Only add
  // assets with a stable visual payload as image nodes; prompt-only assets
  // still get compact text nodes so the Agent and the user can inspect them.
  referenceAssets.forEach((asset, index) => {
    const preview = readText(asset?.src || asset?.imageUrl || asset?.url);
    if (!preview) return;
    const nodeId = `workspace-reference-${readText(asset?.id) || index + 1}`;
    nodes.push({
      id: nodeId,
      type: 'imageNode',
      position: { x: 1780, y: 90 + index * 280 },
      data: {
        ...defaultNodeData('imageNode'),
        referenceAssetId: readText(asset?.id),
        src: preview,
        imageUrl: preview,
        title: readText(asset?.name || asset?.title) || `参考资产 ${index + 1}`,
        prompt: readText(asset?.prompt),
        description: readText(asset?.description),
        category: readText(asset?.type),
        width: 360,
        height: 230,
      },
      width: 360,
      height: 230,
    });
  });

  referenceAssets
    .filter((asset) => !readText(asset?.src || asset?.imageUrl || asset?.url))
    .forEach((asset, index) => {
      const assetId = readText(asset?.id) || `prompt-${index + 1}`;
      nodes.push({
        id: `workspace-reference-prompt-${assetId}`,
        type: 'imageNode',
        position: { x: 1780, y: 90 + index * 210 },
        data: {
          ...defaultNodeData('imageNode'),
          referenceAssetId: assetId,
          referenceAssetKey: readText(asset?.key),
          referenceAssetType: readText(asset?.type),
          title: readText(asset?.name || asset?.title) || `参考资产 ${index + 1}`,
          prompt: readText(asset?.prompt),
          generationMode: 'text_to_image',
          description: readText(asset?.description),
          category: readText(asset?.type),
          negativePrompt: readText(asset?.negativePrompt),
          src: '',
          width: 360,
          height: 220,
        },
        width: 360,
        height: 220,
      });
    });

  return { nodes, edges };
}

function readCanvasSnapshot(projectId = '') {
  const storageKey = projectId
    ? `${CANVAS_STORAGE_KEY}:${projectId}`
    : CANVAS_STORAGE_KEY;
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (
      Array.isArray(value?.nodes)
      && Array.isArray(value?.edges)
    ) {
      return value;
    }
  } catch {
    // The API-backed project is still authoritative when local cache is bad.
  }
  return buildWorkspaceGraph();
}

function createLocalProject() {
  return {
    id: 'lovioa-workspace-canvas',
    title: 'Lovioa 工作区画布',
    status: 'draft',
    updatedAt: Date.now(),
    chapterCount: 0,
    shotCount: 0,
    projectType: 'manju',
    requirementData: '',
    localOnly: true,
  };
}

export default function CanvasWorkspace() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { generationHistory, authReady, currentUser } = useApp();
  const projectId = readText(searchParams.get('projectId'));
  const snapshot = useMemo(() => readCanvasSnapshot(projectId), [projectId]);
  const [chatOpen, setChatOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 900,
  );
  const [styleLibraryOpen, setStyleLibraryOpen] = useState(false);
  const [styleTargetNodeId, setStyleTargetNodeId] = useState('');
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const leftPanelTab = useProjectStore((state) => state.leftPanelTab);
  const canUndo = useProjectStore((state) => state.undoStack.length > 0);
  const canRedo = useProjectStore((state) => state.redoStack.length > 0);
  const hasCanvasContent = snapshot.nodes.length > 0;

  useEffect(() => {
    if (!authReady || !currentUser?.id) return;
    // Warm the shared capability request before a video node is opened.
    void preloadCreativeVideoCapabilities();
  }, [authReady, currentUser?.id]);

  useEffect(() => {
    const completedJobs = new Map(
      (Array.isArray(generationHistory) ? generationHistory : [])
        .map((job) => [readText(job?.id), job])
        .filter(([id]) => id),
    );
    if (completedJobs.size === 0) return;

    const store = useProjectStore.getState();
    let changed = false;
    store.canvasNodes.forEach((node) => {
      const jobId = readText(node.data?.lastJobId);
      const job = completedJobs.get(jobId);
      if (!job) return;
      const jobStatus = readText(job.status).toLowerCase();
      if (['failed', 'error', 'cancelled', 'canceled'].includes(jobStatus)) {
        changed = true;
        const message = readText(job.error || job.errorMessage || job.message) || 'Lovioa 生成失败';
        store.updateCanvasNodeData(node.id, {
          status: 'failed',
          errorMessage: message,
          statusMessage: message,
        }, { persist: false });
        store.setNodeStatus(node.id, 'failed', message);
        return;
      }
      const resultUrl = readText(
        job.resultImageUrl
          || job.resultVideoUrl
          || job.imageUrl
          || job.videoUrl
          || job.src,
      );
      if (!resultUrl) return;
      const isVideo = readText(job.mode).includes('video')
        || Boolean(job.resultVideoUrl || job.videoUrl);
      const currentUrl = readText(node.data?.src || node.data?.imageUrl || node.data?.videoUrl);
      if (currentUrl === resultUrl && node.data?.status === 'completed') return;
      changed = true;
      store.updateCanvasNodeData(node.id, {
        src: resultUrl,
        ...(isVideo ? { videoUrl: resultUrl } : { imageUrl: resultUrl }),
        status: 'completed',
        statusMessage: 'Lovioa 生成完成',
      }, { persist: false });
      store.setNodeStatus(node.id, 'completed', 'Lovioa 生成完成');

      const sourceEdge = store.canvasEdges.find((edge) => (
        edge.target === node.id
          && ((edge.data?.relation?.type || (edge.type === 'relation' ? 'related' : '')) === 'derived_from')
      ));
      const tableNode = sourceEdge
        ? useProjectStore.getState().canvasNodes.find((candidate) => (
          candidate.id === sourceEdge.source
          && (candidate.type === 'storyboardTableNode' || candidate.data?.type === 'storyboardTableNode')
        ))
        : null;
      const rowId = readText(node.data?.rowId);
      if (tableNode && rowId && Array.isArray(tableNode.data?.rows)) {
        store.updateCanvasNodeData(tableNode.id, {
          rows: tableNode.data.rows.map((row) => (
            readText(row?.id || row?.rowId) === rowId
              ? { ...row, imageUrl: resultUrl }
              : row
          )),
        }, { persist: false });
      }
    });
    if (changed) void store.persistCanvasState();
  }, [generationHistory]);

  useEffect(() => {
    const currentStore = useProjectStore.getState();
    const originalPersistCanvasState = currentStore.persistCanvasState;
    const originalLoadCanvasStateFromApi = currentStore.loadCanvasStateFromApi;
    const originalLoadProjectContext = currentStore.loadProjectContext;

    if (projectId) {
      useProjectStore.setState({
        project: null,
        canvasNodes: [],
        canvasEdges: [],
        canvasViewport: null,
        canvasProjectId: null,
        canvasSource: 'none',
        loading: true,
        error: null,
      });
      void currentStore.loadProjectContext(projectId, {
        loadChapters: true,
        loadCanvas: true,
        loadDocuments: false,
      });
      return () => {
        useProjectStore.setState({
          persistCanvasState: originalPersistCanvasState,
          loadCanvasStateFromApi: originalLoadCanvasStateFromApi,
          loadProjectContext: originalLoadProjectContext,
          project: null,
        });
      };
    }

    const localStorageKey = CANVAS_STORAGE_KEY;
    const persistLocalCanvas = async () => {
      const current = useProjectStore.getState();
      localStorage.setItem(localStorageKey, JSON.stringify({
        nodes: current.canvasNodes,
        edges: current.canvasEdges,
        viewport: current.canvasViewport,
      }));
    };

    useProjectStore.setState({
      project: createLocalProject(),
      canvasNodes: snapshot.nodes,
      canvasEdges: snapshot.edges,
      canvasViewport: snapshot.viewport || null,
      canvasProjectId: 'lovioa-workspace-canvas',
      // 空画布也是有效状态，不能让 CanvasView 把它当成“仍在加载”。
      canvasSource: 'derived',
      loading: false,
      error: null,
      persistCanvasState: persistLocalCanvas,
      loadCanvasStateFromApi: async () => {},
      loadProjectContext: async () => {},
    });

    return () => {
      useProjectStore.setState({
        persistCanvasState: originalPersistCanvasState,
        loadCanvasStateFromApi: originalLoadCanvasStateFromApi,
        loadProjectContext: originalLoadProjectContext,
        project: null,
      });
    };
  }, [projectId, snapshot]);

  const dispatchCanvasEvent = useCallback((name, detail = {}) => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }, []);

  useEffect(() => {
    const handleOpenStyleLibrary = (event) => {
      const nodeId = readText(event?.detail?.nodeId);
      setStyleTargetNodeId(nodeId);
      setStyleLibraryOpen(true);
    };
    window.addEventListener('workspace:openStyleLibrary', handleOpenStyleLibrary);
    return () => window.removeEventListener('workspace:openStyleLibrary', handleOpenStyleLibrary);
  }, []);

  const handleSave = useCallback(() => {
    void useProjectStore.getState().persistCanvasState();
  }, []);

  const handleApplyStyle = useCallback(async (prompt, style) => {
    const store = useProjectStore.getState();
    const targetNode = styleTargetNodeId
      ? store.canvasNodes.find((node) => node.id === styleTargetNodeId)
      : null;
    const selectedShots = store.canvasNodes.filter((node) => (
      node.selected
      && (node.type === 'shotContainer' || node.data?.type === 'shotContainer')
    ));
    const targetNodes = targetNode ? [targetNode] : selectedShots;
    if (targetNodes.length > 0) {
      store.pushState();
      targetNodes.forEach((node) => {
        store.updateCanvasNodeData(node.id, {
          storyboardStyle: prompt,
          styleId: style?.id || '',
          styleLock: style?.styleLock || prompt,
          styleLockHash: style?.styleLockHash || '',
          stylePreviewUrl: style?.previewImageUrl || '',
        }, { persist: false });
      });
      void store.persistCanvasState();
      return;
    }

    const styleNodeId = `canvas-style-${style?.id || Date.now()}`;
    const existingStyleNode = store.canvasNodes.find((node) => (
      node.type === 'textNode'
      && (node.data?.styleId || node.data?.styleLock || node.data?.storyboardStyle)
    ));
    if (existingStyleNode) {
      store.pushState();
      store.updateCanvasNodeData(existingStyleNode.id, {
        text: prompt,
        styleId: style?.id || '',
        styleLock: style?.styleLock || prompt,
        styleLockHash: style?.styleLockHash || '',
        stylePreviewUrl: style?.previewImageUrl || '',
        storyboardStyle: prompt,
      }, { persist: false });
      void store.persistCanvasState();
      return;
    }

    store.pushState();
    store.setCanvasState([
      ...store.canvasNodes,
      {
        id: styleNodeId,
        type: 'textNode',
        position: { x: 80, y: 80 },
        data: {
          ...defaultNodeData('textNode'),
          title: style?.name || '画风锁定',
          text: prompt,
          storyboardStyle: prompt,
          styleId: style?.id || '',
          styleLock: style?.styleLock || prompt,
          styleLockHash: style?.styleLockHash || '',
          stylePreviewUrl: style?.previewImageUrl || '',
          width: 390,
          height: 180,
        },
        width: 390,
        height: 180,
      },
    ], store.canvasEdges, store.canvasViewport, store.canvasProjectId);
    void store.persistCanvasState();
  }, [styleTargetNodeId]);

  const handleOrganize = useCallback(() => {
    dispatchCanvasEvent('canvas:agentAction', { action: 'organize' });
  }, [dispatchCanvasEvent]);

  const handleFitView = useCallback(() => {
    dispatchCanvasEvent('canvas:fitView');
  }, [dispatchCanvasEvent]);

  const handleZoom = useCallback((direction) => {
    dispatchCanvasEvent(direction === 'in' ? 'canvas:zoomIn' : 'canvas:zoomOut');
  }, [dispatchCanvasEvent]);

  return (
    <ToastProvider>
      <div className={`canvas-workspace-page${leftPanelOpen ? ' has-left-panel' : ''}${chatOpen ? ' has-chat' : ''}${styleLibraryOpen ? ' has-style-library' : ''}`}>
        <main className="canvas-workspace-page__main">
          <ReactFlowProvider>
            <CanvasView />
          </ReactFlowProvider>

          {!hasCanvasContent && (
            <section className="canvas-workspace-page__empty-state" aria-label="开始创作">
              <span className="canvas-workspace-page__empty-kicker">LOVIOA CANVAS</span>
              <h1>把灵感整理成可执行的画面</h1>
              <p>从对话、风格或已有素材开始，画布会把每一步连接起来。</p>
              <div className="canvas-workspace-page__empty-actions">
                <button type="button" onClick={() => setChatOpen(true)}>
                  <MessageSquare size={15} />
                  打开创作对话
                </button>
                <button type="button" onClick={() => setStyleLibraryOpen(true)}>
                  <Palette size={15} />
                  选择画风
                </button>
                <button type="button" onClick={() => setLeftPanelOpen(true)}>
                  <PanelLeft size={15} />
                  打开项目素材
                </button>
              </div>
            </section>
          )}

          {leftPanelOpen && (
            <aside className="canvas-workspace-page__left-panel" aria-label="画布左侧面板">
              <LeftPanel
                items={[]}
                activeTab={leftPanelTab}
                onActiveTabChange={(tab) => useProjectStore.getState().setLeftPanelTab(tab)}
                onClose={() => setLeftPanelOpen(false)}
              />
            </aside>
          )}

          <div className="canvas-workspace-page__overlay-toolbar" aria-label="画布工具">
          <WorkflowNav compact />
          <span className="canvas-workspace-page__tool-divider" aria-hidden="true" />
          <button
            type="button"
            className="canvas-workspace-page__tool canvas-workspace-page__tool--back"
            onClick={() => navigate('/workspace')}
            aria-label="返回工作台"
            title="返回工作台"
          >
            <ArrowLeft size={16} />
          </button>
          <span className="canvas-workspace-page__tool-divider" aria-hidden="true" />
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={() => setLeftPanelOpen((open) => !open)}
            aria-label={leftPanelOpen ? '关闭左侧面板' : '打开左侧面板'}
            title={leftPanelOpen ? '关闭左侧面板' : '打开左侧面板'}
            aria-pressed={leftPanelOpen}
          >
            <PanelLeft size={15} />
          </button>
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={() => useProjectStore.getState().undo()}
            disabled={!canUndo}
            aria-label="撤销"
            title="撤销"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={() => useProjectStore.getState().redo()}
            disabled={!canRedo}
            aria-label="重做"
            title="重做"
          >
            <Redo2 size={15} />
          </button>
          <span className="canvas-workspace-page__tool-divider" aria-hidden="true" />
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={() => handleZoom('out')}
            aria-label="缩小画布"
            title="缩小画布"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={() => handleZoom('in')}
            aria-label="放大画布"
            title="放大画布"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={handleFitView}
            aria-label="适配全部节点"
            title="适配全部节点"
          >
            <Maximize2 size={15} />
          </button>
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={handleOrganize}
            aria-label="自动整理节点"
            title="自动整理节点"
          >
            <LayoutGrid size={15} />
          </button>
          <span className="canvas-workspace-page__tool-divider" aria-hidden="true" />
          <button
            type="button"
            className="canvas-workspace-page__tool"
            onClick={handleSave}
            aria-label="保存画布"
            title="保存画布"
          >
            <Save size={15} />
          </button>
          <button
            type="button"
            className={`canvas-workspace-page__tool ${styleLibraryOpen ? 'is-active' : ''}`}
            onClick={() => {
              setStyleTargetNodeId('');
              setStyleLibraryOpen((open) => !open);
            }}
            aria-label="打开画风库"
            title="打开画风库"
          >
            <Palette size={15} />
          </button>
          <button
            type="button"
            className={`canvas-workspace-page__tool ${chatOpen ? 'is-active' : ''}`}
            onClick={() => setChatOpen((open) => !open)}
            aria-label={chatOpen ? '关闭工作台 Chat' : '打开工作台 Chat'}
            title={chatOpen ? '关闭工作台 Chat' : '打开工作台 Chat'}
          >
            <MessageSquare size={15} />
          </button>
          </div>

          {chatOpen && (
            <aside className="canvas-workspace-page__chat" aria-label="工作台 Chat">
              <Workspace chatOnly />
            </aside>
          )}
          {styleLibraryOpen && (
            <aside className="canvas-workspace-page__style-library" aria-label="画风库">
              <StyleLibrary
                scope="node"
                onApply={handleApplyStyle}
                onClose={() => {
                  setStyleTargetNodeId('');
                  setStyleLibraryOpen(false);
                }}
                title="画布画风库"
              />
            </aside>
          )}
        </main>
      </div>
    </ToastProvider>
  );
}
