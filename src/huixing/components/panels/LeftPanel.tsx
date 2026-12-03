import { useState, useEffect, useRef, useMemo } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import api, { resolveMediaUrl } from '../../api/client';
import { useToast } from '../Toast';
import { Loader2 } from 'lucide-react';
import {
  WorkspaceArtboardIcon as Image,
  WorkspaceAudioIcon as Music,
  WorkspaceAddIcon as Plus,
  WorkspaceSearchIcon as Search,
  WorkspaceCloseIcon as X,
  WorkspaceImagesIcon as LayoutGrid,
  WorkspaceVideoIcon as FileVideo,
  WorkspaceFileIcon as File,
  WorkspaceFolderIcon as FolderOpen,
  WorkspaceBookIcon as BookOpen,
  WorkspaceMoreIcon as MoreHorizontal,
  WorkspaceEyeIcon as Eye,
  WorkspaceEditIcon as Pencil,
  WorkspaceDownloadIcon as Download,
  WorkspaceDeleteIcon as Trash2,
  WorkspaceRefreshIcon as RefreshCw,
  WorkspaceFilmIcon as Film,
} from '../icons/WorkspaceIcons';
import type {
  AssetLibraryItem,
  AssetItem,
  AssetType,
  Chapter,
  Shot,
  CanvasNode,
  CharacterLibraryItem,
  SceneLibraryItem,
  StoryboardTableRow,
} from '../../types';
import AssetUploader from '../upload/AssetUploader';
import AssetPreview from './AssetPreview';
import NodeListPanel from './NodeListPanel';
import { CharacterLibrary } from '../characters/CharacterLibrary';
import { SceneLibrary } from '../scenes/SceneLibrary';
import { persistCanvasNodeData } from '../nodes/nodeData';
import ConfirmDialog from '../ConfirmDialog';


interface LeftPanelProps {
  items: AssetLibraryItem[];
  activeTab?: (typeof tabs)[number];
  onActiveTabChange?: (tab: (typeof tabs)[number]) => void;
  onClose?: () => void;
}

const tabs = ['剧本', '节点', '项目素材', '分镜列表', '资源库'] as const;
const tabLabels: Record<(typeof tabs)[number], string> = {
  剧本: '剧本',
  节点: '节点菜单',
  项目素材: '项目素材',
  分镜列表: '分镜列表',
  资源库: '资源库',
};

// ── Category filters for 资源库 tab ──────────────────────────
const ASSET_TYPE_FILTERS: { key: AssetType | 'all'; label: string; icon: React.ReactNode }[] = [
  { key: 'all', label: '全部', icon: <FolderOpen size={14} /> },
  { key: 'image', label: '图片', icon: <Image size={14} /> },
  { key: 'audio', label: '音频', icon: <Music size={14} /> },
  { key: 'video', label: '视频', icon: <FileVideo size={14} /> },
  { key: '3d', label: '3D', icon: <File size={14} /> },
  { key: 'document', label: '文档', icon: <File size={14} /> },
];

const ASSET_TYPE_ICON: Record<string, React.ReactNode> = {
  image: <Image size={14} />,
  audio: <Music size={14} />,
  video: <FileVideo size={14} />,
  '3d': <File size={14} />,
  document: <File size={14} />,
};

const ASSET_TYPE_LABEL: Record<string, string> = {
  image: '图片',
  audio: '音频',
  video: '视频',
  '3d': '3D',
  document: '文档',
};

const STORYBOARD_STATUSES: Shot['status'][] = ['pending', 'generating', 'completed', 'failed'];

const toText = (value: unknown): string => (typeof value === 'string' ? value : value == null ? '' : String(value));

type StoryboardListItem = {
  shot: Shot;
  chapterRefId: string;
  sourceNodeId?: string;
  sourceNodeType?: string;
  sourceRowId?: string;
};

type ScriptListItem = {
  chapter: Chapter;
  chapterRefId: string;
  textNodeId: string;
};

type DeleteTarget =
  | { kind: 'asset'; asset: AssetItem }
  | { kind: 'shot'; item: StoryboardListItem }
  | { kind: 'chapter'; item: ScriptListItem };

function resolveChapterRefId(chapter: Chapter | null, fallbackData?: Record<string, unknown>): string {
  if (chapter?.id) return chapter.id;
  if (chapter) return String(chapter.index);
  return toText(
    fallbackData?.chapterId
      ?? fallbackData?.chapter_id
      ?? fallbackData?.chapterIndex
      ?? fallbackData?.chapter_index
      ?? '',
  );
}

function getNodeData(node: CanvasNode): Record<string, unknown> {
  return (node.data as Record<string, unknown> | undefined) ?? {};
}

function isNodeType(node: CanvasNode, type: string): boolean {
  const data = getNodeData(node);
  return node.type === type || data.type === type;
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(toText).map((item) => item.trim()).filter(Boolean);
  }
  const text = toText(value).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(toText).map((item) => item.trim()).filter(Boolean);
  } catch {
    // Keep plain text values below.
  }
  return text.split(/[、,，/|]/).map((item) => item.trim()).filter(Boolean);
}

function normalizeShotStatus(value: unknown, imageUrl = ''): Shot['status'] {
  const status = toText(value);
  if (STORYBOARD_STATUSES.includes(status as Shot['status'])) return status as Shot['status'];
  return imageUrl ? 'completed' : 'pending';
}

function buildStoryboardShotFromTableRow(
  row: StoryboardTableRow,
  index: number,
  tableData: Record<string, unknown>,
  tableNodeId: string,
): StoryboardListItem {
  const data = row as StoryboardTableRow & Record<string, unknown>;
  const imageUrl = toText(data.imageUrl ?? data.image_url);
  const storyboardUrl = toText(data.storyboardUrl ?? data.storyboard_url);
  const shotId = toText(data.shotId ?? data.shot_id ?? data.id) || `${tableNodeId}-row-${index}`;
  const shotNo = Number(data.shotNo ?? data.shot_no);
  const chapterRefId = toText(
    data.chapterId
      ?? data.chapter_id
      ?? tableData.chapterId
      ?? tableData.chapter_id,
  );

  return {
    shot: {
      id: shotId,
      chapterIndex: Number(data.chapterIndex ?? data.chapter_index ?? 0) || 0,
      shotIndex: Number.isFinite(shotNo) && shotNo > 0 ? shotNo - 1 : index,
      description: toText(data.description) || `未命名分镜 ${index + 1}`,
      prompt: toText(data.prompt),
      imageUrl,
      storyboardUrl,
      storyboardFrames: Array.isArray(data.storyboardFrames)
        ? data.storyboardFrames.map(toText).filter(Boolean)
        : undefined,
      status: normalizeShotStatus(data.status, imageUrl || storyboardUrl),
      characterIds: stringList(data.characterIds ?? data.character_ids),
      dialogue: toText(data.dialogue),
      cameraAngle: toText(data.cameraAngle ?? data.camera_angle),
      shotType: toText(data.shotType ?? data.shot_type),
      notes: toText(data.notes),
      sceneId: toText(data.sceneId ?? data.scene_id) || undefined,
      chapterId: chapterRefId || undefined,
    },
    chapterRefId,
    sourceNodeId: tableNodeId,
    sourceNodeType: 'storyboardTableNode',
    sourceRowId: toText(data.id) || shotId,
  };
}

function buildStoryboardShotFromCanvasNode(node: CanvasNode, index: number): StoryboardListItem | null {
  if (!isNodeType(node, 'shotContainer') && !isNodeType(node, 'shotNode')) return null;
  const data = node.data as Record<string, unknown> | undefined;
  if (!data) return null;

  const shotId = toText(data.shotId ?? data.shot_id ?? node.id);
  const imageUrl = toText(data.imageUrl ?? data.image_url ?? data.src);
  const storyboardUrl = toText(data.storyboardUrl ?? data.storyboard_url);

  return {
    shot: {
      id: shotId,
      chapterIndex: Number(data.chapterIndex ?? data.chapter_index ?? 0) || 0,
      shotIndex: index,
      description: toText(data.description) || toText(data.title) || `未命名分镜 ${index + 1}`,
      prompt: toText(data.prompt),
      imageUrl,
      storyboardUrl,
      status: normalizeShotStatus(data.status, imageUrl || storyboardUrl),
      characterIds: stringList(data.characterIds ?? data.character_ids),
      dialogue: toText(data.dialogue),
      cameraAngle: toText(data.cameraAngle),
      notes: toText(data.notes),
      chapterId: toText(data.chapterId ?? data.chapter_id) || undefined,
    },
    chapterRefId: resolveChapterRefId(null, data),
    sourceNodeId: node.id,
    sourceNodeType: toText(data.type) || node.type,
  };
}

function buildStoryboardItemsFromCanvasNodes(canvasNodes: CanvasNode[]): StoryboardListItem[] {
  const tableItems = canvasNodes.flatMap((node) => {
    if (!isNodeType(node, 'storyboardTableNode')) return [];
    const data = getNodeData(node);
    const rows = Array.isArray(data.rows) ? data.rows : [];
    return rows.map((row, index) => (
      buildStoryboardShotFromTableRow(
        row as StoryboardTableRow,
        index,
        data,
        node.id,
      )
    ));
  });
  const nodeItems = canvasNodes
    .map((node, index) => buildStoryboardShotFromCanvasNode(node, index))
    .filter((item): item is StoryboardListItem => Boolean(item));
  const seenShotIds = new Set<string>();
  return [...tableItems, ...nodeItems].filter((item) => {
    if (seenShotIds.has(item.shot.id)) return false;
    seenShotIds.add(item.shot.id);
    return true;
  });
}

function mergeStoryboardItems(
  chapters: Chapter[],
  canvasItems: StoryboardListItem[],
): StoryboardListItem[] {
  const chapterItems = chapters.flatMap((chapter) =>
    chapter.shots.map((shot) => ({
      shot,
      chapterRefId: resolveChapterRefId(chapter),
    })),
  );
  if (chapterItems.length === 0) return canvasItems;

  const knownShotIds = new Set(chapterItems.map((item) => item.shot.id));
  return [
    ...chapterItems,
    ...canvasItems.filter((item) => !knownShotIds.has(item.shot.id)),
  ];
}

function buildCanvasLibraryItems(canvasNodes: CanvasNode[], chapters: Chapter[] = []): {
  characters: CharacterLibraryItem[];
  scenes: SceneLibraryItem[];
  other: AssetLibraryItem[];
} {
  const characters: CharacterLibraryItem[] = [];
  const scenes: SceneLibraryItem[] = [];
  const other: AssetLibraryItem[] = [];
  const characterKeys = new Set<string>();
  const sceneKeys = new Set<string>();
  const otherKeys = new Set<string>();

  const addCharacter = (raw: Record<string, unknown>, index: number) => {
    const resourceCategory = toText(raw.resourceCategory ?? raw.resource_category).toLowerCase();
    const isCharacterResource = ['character', '人物', '角色'].includes(resourceCategory);
    const id = toText(raw.characterId ?? raw.character_id ?? raw.roleId ?? raw.role_id);
    const name = toText(
      raw.role
        ?? raw.character
        ?? raw.characterName
        ?? raw.character_name
        ?? raw.referenceName
        ?? raw.characters
        ?? (isCharacterResource ? raw.title ?? raw.label ?? raw.name : ''),
    );
    const imageUrl = toText(
      raw.characterImageUrl
        ?? raw.character_image_url
        ?? (name ? raw.referenceImageUrl ?? raw.reference_image_url : ''),
    );
    if (!isCharacterResource && !id && !imageUrl) return;
    const key = id || name || imageUrl;
    if (characterKeys.has(key)) return;
    characterKeys.add(key);
    characters.push({
      id: id || `canvas-character-${index + 1}`,
      projectId: '',
      name: name || `角色 ${index + 1}`,
      description: toText(raw.characterDescription ?? raw.character_description),
      role: 'supporting',
      traits: stringList(raw.characterTraits ?? raw.character_traits),
      imageUrl,
      confirmed: false,
      referenceImageIds: stringList(raw.referenceImageIds ?? raw.reference_image_ids),
      colorPalette: [],
      createdAt: Date.now(),
    });
  };

  const addScene = (raw: Record<string, unknown>, index: number) => {
    const resourceCategory = toText(raw.resourceCategory ?? raw.resource_category).toLowerCase();
    const isSceneResource = ['scene', '场景'].includes(resourceCategory);
    const id = toText(raw.sceneId ?? raw.scene_id);
    const name = toText(
      raw.scene
        ?? raw.sceneName
        ?? raw.scene_name
        ?? (isSceneResource ? raw.title ?? raw.label ?? raw.name : ''),
    );
    const imageUrl = toText(raw.sceneImageUrl ?? raw.scene_image_url);
    if (!isSceneResource && !id && !name && !imageUrl) return;
    const key = id || name || imageUrl;
    if (sceneKeys.has(key)) return;
    sceneKeys.add(key);
    scenes.push({
      id: id || `canvas-scene-${index + 1}`,
      projectId: '',
      name: name || `场景 ${index + 1}`,
      description: toText(raw.sceneDescription ?? raw.scene_description),
      timeOfDay: toText(raw.timeOfDay ?? raw.time_of_day),
      mood: toText(raw.mood),
      characterIds: stringList(raw.characterIds ?? raw.character_ids),
      imageUrl,
      confirmed: false,
      createdAt: Date.now(),
    });
  };

  const addOther = (node: CanvasNode, index: number) => {
    const data = getNodeData(node);
    const type = toText(data.type) || toText(node.type);
    if (!['imageNode', 'videoNode', 'audioNode'].includes(type)) return;
    const url = toText(data.src ?? data.url ?? data.imageUrl ?? data.videoUrl ?? data.audioUrl);
    const label = toText(data.title ?? data.name ?? data.alt) || `${type} ${index + 1}`;
    if (!url && !label) return;
    const key = node.id || url || label;
    if (otherKeys.has(key)) return;
    otherKeys.add(key);
    const assetType: AssetType = type === 'videoNode' ? 'video' : type === 'audioNode' ? 'audio' : 'image';
    other.push({
      id: `canvas-${node.id}`,
      label,
      category: ASSET_TYPE_LABEL[assetType] || assetType,
      thumbnailUrl: assetType === 'image' ? url : toText(data.poster ?? data.thumbnailUrl),
      nodeType: type as AssetLibraryItem['nodeType'],
      nodeData: {
        type: type as 'imageNode' | 'videoNode' | 'audioNode',
        src: url,
        alt: label,
        width: Number(data.width) || 200,
        height: Number(data.height) || 200,
      },
    });
  };

  canvasNodes.forEach((node, index) => {
    const data = getNodeData(node);
    addCharacter(data, index);
    addScene(data, index);
    addOther(node, index);
    if (isNodeType(node, 'storyboardTableNode') && Array.isArray(data.rows)) {
      data.rows.forEach((row, rowIndex) => {
        const rowData = row as Record<string, unknown>;
        addCharacter(rowData, index + rowIndex);
        addScene(rowData, index + rowIndex);
      });
    }
  });

  chapters.forEach((chapter) => {
    chapter.shots.forEach((shot, shotIndex) => {
      const rawShot = shot as Shot & Record<string, unknown>;
      const characterNames = stringList(
        rawShot.characters
          ?? rawShot.characterNames
          ?? rawShot.character_names,
      );
      if (characterNames.length > 0) {
        characterNames.forEach((name, nameIndex) => {
          addCharacter({
            ...rawShot,
            character: name,
            characterId: stringList(rawShot.characterIds)[nameIndex] || name,
          }, shotIndex + nameIndex);
        });
      } else {
        addCharacter(rawShot, shotIndex);
      }
      addScene(rawShot, shotIndex);
    });
  });

  return { characters, scenes, other };
}

function buildScriptListItems(chapters: Chapter[]): ScriptListItem[] {
  return chapters.map((chapter) => ({
    chapter,
    chapterRefId: chapter.id ? String(chapter.id) : String(chapter.index),
    textNodeId: `text_${chapter.id ? String(chapter.id) : String(chapter.index)}`,
  }));
}

// ── Global asset types (我的资产 tab — kept for reference) ──
export default function LeftPanel({
  items,
  activeTab: activeTabProp,
  onActiveTabChange,
  onClose,
}: LeftPanelProps) {
  const [internalActiveTab, setInternalActiveTab] = useState<(typeof tabs)[number]>('剧本');
  const [activeTag, setActiveTag] = useState('人物');
  const [libraryTargetNodeId, setLibraryTargetNodeId] = useState<string | null>(null);
  const [activeChapterRefId, setActiveChapterRefId] = useState('');

  const chapters = useProjectStore((s) => s.chapters);
  const canvasNodes = useProjectStore((s) => s.canvasNodes);
  const characterLibrary = useProjectStore((s) => s.characterLibrary);
  const sceneLibrary = useProjectStore((s) => s.sceneLibrary);
  const selectedShotId = useProjectStore((s) => s.selectedShotId);
  const selectedScriptNodeId = useProjectStore((s) => s.selectedScriptNodeId);
  const setSelectedShotId = useProjectStore((s) => s.setSelectedShotId);
  const setSelectedScriptNodeId = useProjectStore((s) => s.setSelectedScriptNodeId);
  const enterContainer = useProjectStore((s) => s.enterContainer);
  const syncCanvasFromChapters = useProjectStore((s) => s.syncCanvasFromChapters);
  const pushState = useProjectStore((s) => s.pushState);
  const setLeftPanelCollapsed = useProjectStore((s) => s.setLeftPanelCollapsed);
  const setRightPanel = useProjectStore((s) => s.setRightPanel);
  const setChapters = useProjectStore((s) => s.setChapters);
  const updateShot = useProjectStore((s) => s.updateShot);
  const toast = useToast();

  // Asset store
  const assets = useProjectStore((s) => s.assets);
  const loadAssets = useProjectStore((s) => s.loadAssets);
  const loading = useProjectStore((s) => s.loading);
  const project = useProjectStore((s) => s.project);
  const projectId = project?.id || '';
  const activeTab = activeTabProp ?? internalActiveTab;
  const setActiveTab = onActiveTabChange ?? setInternalActiveTab;

  // Global asset tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>('all');
  const [expandedAssetId, setExpandedAssetId] = useState<string | null>(null);
  const [assetMenuId, setAssetMenuId] = useState<string | null>(null);
  const [assetPreview, setAssetPreview] = useState<AssetItem | null>(null);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editingAssetName, setEditingAssetName] = useState('');
  const [runningShotId, setRunningShotId] = useState<string | null>(null);
  const [shotMenuId, setShotMenuId] = useState<string | null>(null);
  const [chapterMenuId, setChapterMenuId] = useState<string | null>(null);
  const [editingChapterRefId, setEditingChapterRefId] = useState<string | null>(null);
  const [editingChapterTitle, setEditingChapterTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Uploader modal
  const [showUploader, setShowUploader] = useState(false);

  const canvasLibraryItems = useMemo(
    () => buildCanvasLibraryItems(canvasNodes ?? [], chapters),
    [canvasNodes, chapters],
  );

  const storyboardItems = useMemo<StoryboardListItem[]>(
    () => mergeStoryboardItems(chapters, buildStoryboardItemsFromCanvasNodes(canvasNodes ?? [])),
    [chapters, canvasNodes],
  );

  const fallbackCharacters = useMemo(() => {
    const projectCharacters = characterLibrary.filter(
      (character) => !projectId || !character.projectId || character.projectId === projectId,
    );
    return projectCharacters.length > 0 ? projectCharacters : canvasLibraryItems.characters;
  }, [characterLibrary, canvasLibraryItems.characters, projectId]);

  const fallbackScenes = useMemo(() => {
    const projectScenes = sceneLibrary.filter(
      (scene) => !projectId || !scene.projectId || scene.projectId === projectId,
    );
    return projectScenes.length > 0 ? projectScenes : canvasLibraryItems.scenes;
  }, [canvasLibraryItems.scenes, projectId, sceneLibrary]);

  const projectAssetItems = useMemo(() => {
    const realAssets: AssetLibraryItem[] = assets.map((asset) => {
      const nodeType: AssetLibraryItem['nodeType'] = asset.type === 'video'
        ? 'videoNode'
        : asset.type === 'audio'
          ? 'audioNode'
          : 'imageNode';
      return {
        id: `asset-${asset.id}`,
        label: asset.name || '未命名资产',
        category: ASSET_TYPE_LABEL[asset.type] || asset.type,
        thumbnailUrl: asset.thumbnailUrl || (asset.type === 'image' ? asset.url : undefined),
        nodeType,
        nodeData: {
          type: nodeType,
          src: asset.url || asset.thumbnailUrl || '',
          alt: asset.name,
          width: asset.width || 200,
          height: asset.height || 200,
        },
      };
    });
    const candidates = [...realAssets, ...items, ...canvasLibraryItems.other];
    const seen = new Set<string>();
    return candidates.filter((item) => {
      const key = item.id || `${item.label}:${item.thumbnailUrl || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [assets, canvasLibraryItems.other, items]);

  const scriptItems = useMemo<ScriptListItem[]>(() => buildScriptListItems(chapters), [chapters]);

  const loadedAssetsProjectIdRef = useRef<string | null>(null);

  // Load assets when the component mounts or project changes.
  useEffect(() => {
    if (!project?.id) return;
    if (project.localOnly || project.id === 'lovioa-workspace-canvas') return;
    if (loadedAssetsProjectIdRef.current === project.id) return;
    loadedAssetsProjectIdRef.current = project.id;
    loadAssets();
  }, [project?.id, loadAssets]);

  useEffect(() => {
    const handleOpenPanel = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: typeof tabs[number]; tag?: string; nodeId?: string }>).detail;
      if (detail?.tab) setActiveTab(detail.tab);
      if (detail?.tag) setActiveTag(detail.tag);
      setLibraryTargetNodeId(detail?.nodeId ? String(detail.nodeId) : null);
      setLeftPanelCollapsed(false);
    };
    window.addEventListener('canvas:openLeftPanel', handleOpenPanel);
    return () => window.removeEventListener('canvas:openLeftPanel', handleOpenPanel);
  }, [setActiveTab, setLeftPanelCollapsed]);

  useEffect(() => {
    const handleOpenAssetPanel = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: 'upload' | 'select' }>).detail;
      setActiveTab('资源库');
      setLeftPanelCollapsed(false);
      setAssetMenuId(null);
      if (detail?.mode === 'upload') {
        setShowUploader(true);
      }
    };
    window.addEventListener('canvas:openAssetPanel', handleOpenAssetPanel);
    return () => window.removeEventListener('canvas:openAssetPanel', handleOpenAssetPanel);
  }, [setActiveTab, setLeftPanelCollapsed]);

  const applyLibrarySelection = (updates: Record<string, unknown>) => {
    if (!libraryTargetNodeId) return;
    const targetNodeId = libraryTargetNodeId;
    persistCanvasNodeData(targetNodeId, updates);
    setLibraryTargetNodeId(null);
    setLeftPanelCollapsed(true);
    window.dispatchEvent(new CustomEvent('canvas:focusNode', {
      detail: { nodeId: targetNodeId },
    }));
  };

  // ── Drag helpers ───────────────────────────────────────
  const handleDragStart = (e: React.DragEvent, item: AssetLibraryItem) => {
    e.dataTransfer.setData('application/json', JSON.stringify(item));
    e.dataTransfer.setData('text/plain', JSON.stringify({
      url: item.thumbnailUrl || item.nodeData?.src || '',
      label: item.label,
      sourceKind: 'asset',
      sourceNodeId: item.id,
    }));
    e.dataTransfer.effectAllowed = 'move';
  };

  /** Drag from resource library (real assets) */
  const handleAssetDragStart = (e: React.DragEvent, asset: AssetItem) => {
    const payload: AssetLibraryItem = {
      id: asset.id,
      label: asset.name,
      category: ASSET_TYPE_LABEL[asset.type] || asset.type,
      thumbnailUrl: asset.thumbnailUrl || asset.url,
      nodeType: 'imageNode',
      nodeData: {
        type: 'imageNode',
        src: asset.url || asset.thumbnailUrl || '',
        alt: asset.name,
        width: asset.width || 200,
        height: asset.height || 200,
      },
    };
    e.dataTransfer.setData('application/json', JSON.stringify(payload));
    e.dataTransfer.setData('text/plain', JSON.stringify({
      url: asset.url || asset.thumbnailUrl || '',
      label: asset.name,
      sourceKind: 'asset',
      sourceNodeId: asset.id,
    }));
    e.dataTransfer.effectAllowed = 'move';
  };

  // ── Upload complete handler ────────────────────────────
  const handleUploadComplete = () => {
    setShowUploader(false);
    loadAssets();
  };

  // ── Status badge ──────────────────────────────────────
  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      pending: 'text-[var(--color-workspace-muted)]',
      generating: 'text-[var(--color-action-warning)]',
      completed: 'text-[var(--color-success)]',
      failed: 'text-[var(--color-danger)]',
    };
    const label: Record<string, string> = {
      pending: '待生成',
      generating: '生成中',
      completed: '已完成',
      failed: '失败',
    };
    return (
      <span className={`left-shot-index-status text-xs ${map[status] || ''}`}>
        {label[status] || status}
      </span>
    );
  };

  // ── Filtered assets ───────────────────────────────────
  const filteredAssets = assets.filter((a) => {
    if (typeFilter !== 'all' && a.type !== typeFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        a.name.toLowerCase().includes(q) ||
        (a.tags && a.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }
    return true;
  });

  const getAssetUrl = (asset: AssetItem): string =>
    resolveMediaUrl(asset.url || asset.thumbnailUrl || '');

  const downloadUrl = (value: unknown, fileName: string) => {
    const url = resolveMediaUrl(value);
    if (!url) {
      toast.warning('没有可下载的结果');
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName || 'download';
    link.target = '_blank';
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadAsset = (asset: AssetItem) => {
    const url = getAssetUrl(asset);
    if (!url) {
      toast.warning('该资产没有可下载文件');
      return;
    }
    downloadUrl(url, asset.name || 'asset');
    setAssetMenuId(null);
  };

  const handleSaveAssetName = async (asset: AssetItem) => {
    const name = editingAssetName.trim();
    if (!name) {
      toast.warning('资产名称不能为空');
      return;
    }
    if (name === asset.name) {
      setEditingAssetId(null);
      return;
    }
    try {
      const response = await api.updateAsset(asset.id, { name });
      if (response.code !== 0) throw new Error(response.message || '重命名失败');
      const serverName = String((response.data as any)?.name || name);
      useProjectStore.getState().updateAsset(asset.id, { name: serverName });
      setEditingAssetId(null);
      toast.success('资产已重命名');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '资产重命名失败');
    }
  };

  const requestDeleteAsset = (asset: AssetItem) => {
    setDeleteTarget({ kind: 'asset', asset });
  };

  const handleDeleteAsset = async () => {
    if (deleteTarget?.kind !== 'asset') return;
    setDeleting(true);
    try {
      const response = await api.deleteAsset(deleteTarget.asset.id);
      if (response.code !== 0) throw new Error(response.message || '删除失败');
      useProjectStore.getState().deleteAsset(deleteTarget.asset.id);
      setExpandedAssetId((current) => current === deleteTarget.asset.id ? null : current);
      setAssetMenuId(null);
      setEditingAssetId((current) => current === deleteTarget.asset.id ? null : current);
      toast.success('资产已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '资产删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleGenerateShot = async (item: StoryboardListItem) => {
    if (runningShotId) return;
    setRunningShotId(item.shot.id);
    setShotMenuId(null);
    updateShot(item.shot.id, { status: 'generating' });
    try {
      const response = await api.generateShot(item.shot.id);
      if (response.code !== 0) throw new Error(response.message || '图片生成失败');
      const data = (response.data || {}) as Record<string, unknown>;
      const imageUrl = toText(data.imageUrl ?? data.image_url);
      updateShot(item.shot.id, {
        ...(imageUrl ? { imageUrl } : {}),
        status: 'completed',
      });
      syncCanvasFromChapters({ persist: false });
      toast.success(`镜头 ${item.shot.shotIndex + 1} 图片已生成`);
    } catch (error) {
      updateShot(item.shot.id, { status: 'failed' });
      toast.error(error instanceof Error ? error.message : '图片生成失败');
    } finally {
      setRunningShotId(null);
    }
  };

  const handleGenerateStoryboard = async (item: StoryboardListItem) => {
    if (runningShotId) return;
    setRunningShotId(item.shot.id);
    setShotMenuId(null);
    updateShot(item.shot.id, { status: 'generating' });
    try {
      const response = await api.generateShotStoryboard(item.shot.id);
      if (response.code !== 0) throw new Error(response.message || '故事板生成失败');
      const data = (response.data || {}) as Record<string, unknown>;
      updateShot(item.shot.id, {
        status: 'completed',
        storyboardUrl: toText(data.storyboardUrl ?? data.storyboard_url),
        storyboardFrames: Array.isArray(data.storyboardFrames ?? data.storyboard_frames)
          ? ((data.storyboardFrames ?? data.storyboard_frames) as unknown[]).map(String)
          : undefined,
      });
      syncCanvasFromChapters({ persist: false });
      toast.success(`镜头 ${item.shot.shotIndex + 1} 故事板已生成`);
    } catch (error) {
      updateShot(item.shot.id, { status: 'failed' });
      toast.error(error instanceof Error ? error.message : '故事板生成失败');
    } finally {
      setRunningShotId(null);
    }
  };

  const requestDeleteShot = (item: StoryboardListItem) => {
    setDeleteTarget({ kind: 'shot', item });
  };

  const handleDeleteShot = async () => {
    if (deleteTarget?.kind !== 'shot') return;
    const item = deleteTarget.item;
    setDeleting(true);
    setShotMenuId(null);
    try {
      const response = await api.deleteShot(item.shot.id);
      if (response.code !== 0) throw new Error(response.message || '删除分镜失败');
      const currentChapters = useProjectStore.getState().chapters;
      setChapters(currentChapters.map((chapter) => ({
        ...chapter,
        shots: chapter.shots
          .filter((shot) => shot.id !== item.shot.id)
          .map((shot, index) => ({ ...shot, shotIndex: index })),
      })));
      syncCanvasFromChapters({ persist: true });
      toast.success('分镜已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '分镜删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  // ── Click shot: focus the chapter's storyboard table and open its editor ──
  const handleShotClick = (item: StoryboardListItem) => {
    setSelectedShotId(item.shot.id);
    setActiveChapterRefId(item.chapterRefId);
    const findShotNode = (nodes: CanvasNode[]) => nodes.find((node) => {
      if (item.sourceNodeId && node.id === item.sourceNodeId) {
        return isNodeType(node, 'shotContainer') || isNodeType(node, 'shotNode');
      }
      if (!isNodeType(node, 'shotContainer') && !isNodeType(node, 'shotNode')) return false;
      const data = getNodeData(node);
      return toText(data.shotId ?? data.shot_id ?? node.id) === item.shot.id;
    });
    const findStoryboardTable = (nodes: CanvasNode[]) => nodes.find((node) => {
      const data = getNodeData(node);
      if (!isNodeType(node, 'storyboardTableNode')) return false;
      if (item.sourceNodeId && node.id === item.sourceNodeId) return true;
      const chapterId = toText(data?.chapterId ?? data?.chapter_id);
      if (chapterId && chapterId === item.chapterRefId) return true;
      const rows = Array.isArray(data.rows) ? data.rows : [];
      return rows.some((row) => (
        toText((row as Record<string, unknown>).id) === item.shot.id
        || toText((row as Record<string, unknown>).shotId ?? (row as Record<string, unknown>).shot_id) === item.shot.id
      ));
    });

    let shotNode = findShotNode(canvasNodes);
    let tableNode = findStoryboardTable(canvasNodes);
    if (!shotNode && !tableNode) {
      // A list item can briefly arrive before the derived canvas catches up.
      // Rebuild from the business source instead of focusing a stale node.
      syncCanvasFromChapters({ persist: false });
      const latestCanvasNodes = useProjectStore.getState().canvasNodes;
      shotNode = findShotNode(latestCanvasNodes);
      tableNode = findStoryboardTable(latestCanvasNodes);
    }

    if (shotNode) {
      window.dispatchEvent(new CustomEvent('canvas:focusNode', {
        detail: { nodeId: shotNode.id },
      }));
      enterContainer(shotNode.id);
      return;
    }

    if (!tableNode) {
      return;
    }

    window.dispatchEvent(new CustomEvent('canvas:focusNode', {
      detail: {
        nodeId: tableNode.id,
      },
    }));
    window.dispatchEvent(new CustomEvent('canvas:openStoryboardTable', {
      detail: {
        nodeId: tableNode.id,
        rowId: item.sourceRowId || item.shot.id,
      },
    }));
  };

  const handleEditShot = (item: StoryboardListItem) => {
    handleShotClick(item);
    setRightPanel('shotDetail');
    setShotMenuId(null);
  };

  const handleScriptClick = (item: ScriptListItem) => {
    setSelectedScriptNodeId(item.textNodeId);
    setActiveChapterRefId(item.chapterRefId);
    window.dispatchEvent(new CustomEvent('canvas:focusNode', { detail: { nodeId: item.textNodeId } }));
  };

  const handleSaveChapterTitle = async (item: ScriptListItem) => {
    const title = editingChapterTitle.trim();
    if (!title) {
      toast.warning('章节名称不能为空');
      return;
    }
    const chapterId = item.chapter.id;
    try {
      if (project?.id && chapterId) {
        const response = await api.updateChapter(project.id, chapterId, { title });
        if (response.code !== 0) throw new Error(response.message || '章节重命名失败');
      }
      pushState();
      const nextChapters = useProjectStore.getState().chapters.map((chapter) => (
        resolveChapterRefId(chapter) === item.chapterRefId
          ? { ...chapter, title }
          : chapter
      ));
      setChapters(nextChapters);
      syncCanvasFromChapters({ persist: true });
      setEditingChapterRefId(null);
      setChapterMenuId(null);
      toast.success('章节已重命名');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '章节重命名失败');
    }
  };

  const requestDeleteChapter = (item: ScriptListItem) => {
    setDeleteTarget({ kind: 'chapter', item });
  };

  const handleDeleteChapter = async () => {
    if (deleteTarget?.kind !== 'chapter') return;
    const item = deleteTarget.item;
    setDeleting(true);
    try {
      if (project?.id && item.chapter.id) {
        const response = await api.deleteChapter(project.id, item.chapter.id);
        if (response.code !== 0) throw new Error(response.message || '章节删除失败');
      }
      const currentChapters = useProjectStore.getState().chapters;
      const nextChapters = currentChapters
        .filter((chapter) => resolveChapterRefId(chapter) !== item.chapterRefId)
        .map((chapter, index) => ({
          ...chapter,
          index,
          shots: chapter.shots.map((shot, shotIndex) => ({
            ...shot,
            chapterIndex: index,
            shotIndex,
          })),
        }));
      pushState();
      setChapters(nextChapters);
      syncCanvasFromChapters({ persist: true });
      if (project?.id) {
        void useProjectStore.getState().syncChaptersToBackend(project.id);
      }
      if (activeChapterRefId === item.chapterRefId) {
        setActiveChapterRefId(nextChapters[0] ? resolveChapterRefId(nextChapters[0]) : '');
        setSelectedScriptNodeId(nextChapters[0] ? `text_${resolveChapterRefId(nextChapters[0])}` : '');
      }
      setChapterMenuId(null);
      toast.success('章节已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '章节删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  // ── Tab content renderers ─────────────────────────────

  // ── 剧本 ───────────────────────────────────────────────
  const renderScript = () => {
    return (
      <>
        {scriptItems.length === 0 ? (
          <div className="left-script-index-empty">
            <BookOpen size={20} />
            <span>暂无章节</span>
            <small>导入或创建剧本后，章节会显示在这里</small>
          </div>
        ) : (
          <nav className="left-script-index" aria-label="章节索引">
            <div className="left-script-index-heading">
              <div className="left-script-index-heading-label">
                <BookOpen size={14} />
                <span>章节索引</span>
              </div>
              <span className="left-script-index-count">{scriptItems.length}</span>
            </div>
            <div className="left-script-index-list">
              {scriptItems.map((item, i) => {
                const { chapter } = item;
                const isSelected =
                  selectedScriptNodeId === item.textNodeId ||
                  activeChapterRefId === item.chapterRefId;
                const title = chapter.title || `第${i + 1}章`;
                const summary = chapter.description || chapter.shots[0]?.prompt || chapter.shots[0]?.description || '暂无章节内容';
                const isEditing = editingChapterRefId === item.chapterRefId;
                const isMenuOpen = chapterMenuId === item.chapterRefId;
                return (
                  <div
                    key={chapter.id || chapter.index}
                    className={`relative ${isSelected ? 'is-selected' : ''}`}
                  >
                    {isEditing ? (
                      <div className="left-panel-inline-edit flex items-center gap-1.5 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] p-2">
                        <input
                          autoFocus
                          value={editingChapterTitle}
                          onChange={(event) => setEditingChapterTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void handleSaveChapterTitle(item);
                            if (event.key === 'Escape') setEditingChapterRefId(null);
                          }}
                          aria-label={`重命名 ${title}`}
                          className="left-panel-inline-edit__input min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--color-accent)] bg-[var(--color-workspace-input)] px-2 py-1.5 text-xs text-[var(--color-workspace-text)] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveChapterTitle(item)}
                          className="rounded-[var(--r-sm)] bg-[var(--color-accent)] px-2 py-1.5 text-xs text-[var(--color-accent-contrast)]"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingChapterRefId(null)}
                          className="rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-2 py-1.5 text-xs text-[var(--color-workspace-muted)]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleScriptClick(item)}
                          className={`left-script-index-item ${isSelected ? 'is-selected' : ''} pr-9`}
                          aria-current={isSelected ? 'location' : undefined}
                          title={`定位到${title}`}
                        >
                          <span className="left-script-index-number">{String(i + 1).padStart(2, '0')}</span>
                          <span className="left-script-index-copy">
                            <strong>{title}</strong>
                            <span>{summary}</span>
                            <small>{chapter.shots.length} 个镜头</small>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`章节 ${i + 1} 操作`}
                          title="章节操作"
                          onClick={(event) => {
                            event.stopPropagation();
                            setChapterMenuId(isMenuOpen ? null : item.chapterRefId);
                          }}
                          className="absolute right-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[var(--r-sm)] text-[var(--color-workspace-muted)] transition hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)]"
                        >
                          <MoreHorizontal size={14} />
                        </button>
                        {isMenuOpen && (
                          <div
                            role="menu"
                            className="left-panel-menu absolute right-2 top-10 z-30 w-36 overflow-hidden rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] py-1 shadow-2xl"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setEditingChapterRefId(item.chapterRefId);
                                setEditingChapterTitle(title);
                                setChapterMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
                            >
                              <Pencil size={14} /> 重命名
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => requestDeleteChapter(item)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-danger)] transition hover:bg-[var(--color-danger-muted)]"
                            >
                              <Trash2 size={14} /> 删除章节
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </nav>
        )}
      </>
    );
  };

  // ── 分镜列表 ─────────────────────────────────────────
  const renderShots = () => {
    if (storyboardItems.length === 0) {
      return (
        <div className="left-panel-empty text-xs text-[var(--color-workspace-muted)] text-center py-8">
          暂无分镜 · 导入剧本
        </div>
      );
    }
    return storyboardItems.map((item, i) => {
      const { shot } = item;
      const isMenuOpen = shotMenuId === shot.id;
      return (
      <div
        key={shot.id}
        onClick={() => handleShotClick(item)}
        className={`left-shot-index-item relative flex items-center gap-3 p-2.5 rounded-[var(--r-sm)] cursor-pointer transition ${
          selectedShotId === shot.id
            ? 'is-selected bg-[var(--color-workspace-hover)] ring-1 ring-[var(--color-accent)]'
            : 'hover:bg-[var(--color-workspace-hover)]'
        }`}
      >
        <div className="left-shot-index-media w-12 h-12 rounded-[var(--r-sm)] overflow-hidden bg-[var(--color-bg-tertiary)] flex items-center justify-center shrink-0">
          {shot.imageUrl ? (
            <img src={shot.imageUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <Image size={16} className="text-[var(--color-workspace-muted)]" />
          )}
        </div>
        <div className="left-shot-index-copy flex-1 min-w-0">
          <div className="left-shot-index-title text-xs text-[var(--color-workspace-secondary)] truncate">
            #{i + 1} {shot.description.slice(0, 30)}
          </div>
          <div className="left-shot-index-prompt text-xs text-[var(--color-workspace-muted)] mt-0.5">
            {shot.prompt ? `${shot.prompt.slice(0, 40)}...` : ''}
          </div>
        </div>
        {statusBadge(shot.status)}
        <button
          type="button"
          aria-label={`镜头 ${i + 1} 操作`}
          title="镜头操作"
          onClick={(event) => {
            event.stopPropagation();
            setShotMenuId(isMenuOpen ? null : shot.id);
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--r-sm)] text-[var(--color-workspace-muted)] transition hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)]"
        >
          <MoreHorizontal size={16} />
        </button>
        {isMenuOpen && (
          <div
            role="menu"
            className="left-panel-menu absolute right-2 top-12 z-30 w-44 overflow-hidden rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] py-1 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => handleEditShot(item)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
            >
              <Pencil size={14} /> 编辑分镜
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={runningShotId !== null}
              onClick={() => void handleGenerateShot(item)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {runningShotId === shot.id ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              生成图片
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={runningShotId !== null}
              onClick={() => void handleGenerateStoryboard(item)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Film size={14} /> 生成故事板
            </button>
            {(shot.imageUrl || shot.storyboardUrl) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const url = resolveMediaUrl(shot.storyboardUrl || shot.imageUrl || '');
                  if (url) window.open(url, '_blank', 'noopener,noreferrer');
                  setShotMenuId(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
              >
                <Eye size={14} /> 预览结果
              </button>
            )}
            {(shot.imageUrl || shot.storyboardUrl) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  downloadUrl(
                    shot.storyboardUrl || shot.imageUrl,
                    `shot-${shot.shotIndex + 1}.${shot.storyboardUrl ? 'png' : 'png'}`,
                  );
                  setShotMenuId(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
              >
              <Download size={14} /> 下载结果
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => requestDeleteShot(item)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-danger)] transition hover:bg-[var(--color-danger-muted)]"
            >
              <Trash2 size={14} /> 删除分镜
            </button>
          </div>
        )}
      </div>
      );
    });
  };

  // ── 项目素材 (character library + scene library) ─────────────
  const renderProjectAssets = () => {
    const tag = activeTag;
    if (tag === '人物') {
      if (!projectId) return <div className="left-panel-empty text-xs text-[var(--color-workspace-muted)] text-center py-8">暂无项目</div>;
      return (
        <CharacterLibrary
          projectId={projectId}
          fallbackCharacters={fallbackCharacters}
          onCharacterSelect={(character) => {
            applyLibrarySelection({
              role: character.name,
              roleId: character.id,
              characterId: character.id,
              characterImageUrl: character.imageUrl || '',
              referenceName: character.name,
              referenceUrl: character.imageUrl || '',
              referenceImageUrl: character.imageUrl || '',
            });
          }}
        />
      );
    }
    if (tag === '场景') {
      if (!projectId) return <div className="left-panel-empty text-xs text-[var(--color-workspace-muted)] text-center py-8">暂无项目</div>;
      return (
        <SceneLibrary
          projectId={projectId}
          fallbackScenes={fallbackScenes}
          onSceneSelect={(scene) => {
            applyLibrarySelection({
              scene: scene.name,
              sceneId: scene.id,
              sceneImageUrl: scene.imageUrl || '',
              referenceName: scene.name,
              referenceUrl: scene.imageUrl || '',
              referenceImageUrl: scene.imageUrl || '',
            });
          }}
        />
      );
    }
    // 其他标签沿用原有素材列表
    if (projectAssetItems.length === 0) {
      return (
        <div className="left-panel-empty text-xs text-[var(--color-workspace-muted)] text-center py-8">
          暂无项目素材
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-3">
        {projectAssetItems.map((item) => (
          <div
            key={item.id}
            className="left-asset-card border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] overflow-hidden"
            draggable
            onDragStart={(e) => handleDragStart(e, item)}
          >
            <div
              className="left-asset-card__media h-20 flex items-center justify-center relative"
              style={{ background: item.gradient || 'var(--color-workspace-hover)' }}
            >
              <div className="absolute top-1.5 left-1.5 w-5 h-5 bg-[var(--color-accent)] rounded-[var(--r-sm)] flex items-center justify-center z-2">
                <svg viewBox="0 0 24 24" className="w-3 h-3 fill-black stroke-none">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </div>
              {item.thumbnailUrl ? (
                <img
                  src={item.thumbnailUrl}
                  alt={item.label}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Image size={20} className="text-[var(--color-workspace-muted)]" />
              )}
            </div>
            <div className="left-asset-card__body px-2.5 py-2 flex items-center justify-between">
              <span className="text-xs text-[var(--color-workspace-secondary)] truncate">
                {item.label}
              </span>
              <span className="text-xs text-[var(--color-workspace-muted)] shrink-0 ml-1">
                {item.category}
              </span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ── 资源库 (real assets from API / store) ────────────
  const renderResourceLibrary = () => (
    <div className="canvas-left-panel__resource flex flex-col gap-3">
      {/* Search bar */}
      <div className="ui-search-field">
        <Search
          size={14}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-workspace-muted)] pointer-events-none"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="搜索资产名称或标签..."
          className="w-full pl-8 pr-8 py-2 text-xs text-[var(--color-workspace-secondary)] placeholder-[var(--color-workspace-muted)] outline-none transition"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-secondary)] cursor-pointer"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Type filter pills */}
      <div className="canvas-left-panel__resource-filters flex gap-1.5 flex-wrap">
        {ASSET_TYPE_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setTypeFilter(f.key)}
            className={`canvas-left-panel__resource-filter px-2.5 py-1 text-xs rounded-[var(--r-full)] border transition cursor-pointer flex items-center gap-1 ${
              typeFilter === f.key
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)] border-[var(--color-accent)]'
                : 'bg-transparent text-[var(--color-workspace-muted)] border-[var(--color-workspace-border)] hover:border-[var(--color-workspace-secondary)]'
            }`}
          >
            {f.icon}
            {f.label}
                </button>
              ))}
            </div>

      {/* Asset grid */}
      {loading ? (
        <div className="flex flex-col items-center gap-2 py-10 text-[var(--color-workspace-muted)]">
          <Loader2 size={24} className="animate-spin text-[var(--color-canvas-accent)]" />
          <span className="text-xs">加载中...</span>
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="canvas-left-panel__resource-empty flex flex-col items-center gap-2 py-10 text-[var(--color-workspace-muted)]">
          <Image size={24} className="opacity-40" />
          <span className="text-xs">{searchQuery || typeFilter !== 'all' ? '没有匹配的资产' : '暂无资产'}</span>
          <span className="text-xs">上传素材开始创作</span>
          <button
            onClick={() => setShowUploader(true)}
            className="canvas-left-panel__resource-upload mt-2 px-4 py-1.5 text-xs bg-[var(--color-workspace-hover)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-bg-hover)] transition cursor-pointer flex items-center gap-1"
          >
            <Plus size={12} /> 上传资产
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {filteredAssets.map((asset) => {
            const isExpanded = expandedAssetId === asset.id;
            const displayUrl = asset.thumbnailUrl || (asset.type === 'image' ? asset.url : undefined);

            return (
              <div
                key={asset.id}
                className={`border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] overflow-hidden transition ${
                  isExpanded ? 'col-span-2' : ''
                }`}
              >
                {/* Card thumbnail / header */}
                <div
                  className="relative cursor-pointer"
                  onClick={() => setExpandedAssetId(isExpanded ? null : asset.id)}
                >
                  <div
                    className={`${isExpanded ? 'h-36' : 'h-24'} flex items-center justify-center transition-all duration-200 bg-[var(--color-workspace-hover)]`}
                  >
                    {displayUrl ? (
                      <img
                        src={displayUrl}
                        alt={asset.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-[var(--color-workspace-muted)]">
                        {ASSET_TYPE_ICON[asset.type]}
                        <span className="text-xs opacity-60">{asset.name}</span>
                      </div>
                    )}
                  </div>

                  {/* Type badge */}
                  <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-[var(--color-media-control-bg)] rounded-[var(--r-sm)] text-xs text-[var(--color-media-text-strong)] flex items-center gap-1">
                    {ASSET_TYPE_ICON[asset.type]}
                    <span>{ASSET_TYPE_LABEL[asset.type] || asset.type}</span>
                  </div>

                  {/* Name overlay */}
                  <div className="absolute bottom-0 left-0 right-0 px-2 py-1.5 bg-[var(--color-media-caption-gradient)]">
                    <span className="text-xs text-[var(--color-media-text-primary)] truncate block">
                      {asset.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`资产操作 ${asset.name}`}
                    title="资产操作"
                    onClick={(event) => {
                      event.stopPropagation();
                      setAssetMenuId(assetMenuId === asset.id ? null : asset.id);
                    }}
                    className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] transition hover:bg-[var(--color-media-control-bg-hover)] hover:text-[var(--color-media-text-primary)]"
                  >
                    <MoreHorizontal size={14} />
                  </button>
                  {assetMenuId === asset.id && (
                    <div
                      role="menu"
                      className="left-panel-menu absolute right-1.5 top-10 z-30 w-36 overflow-hidden rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] py-1 shadow-2xl"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAssetPreview(asset);
                          setAssetMenuId(null);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
                      >
                        <Eye size={14} /> 预览
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExpandedAssetId(asset.id);
                          setEditingAssetId(asset.id);
                          setEditingAssetName(asset.name);
                          setAssetMenuId(null);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
                      >
                        <Pencil size={14} /> 重命名
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleDownloadAsset(asset)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)]"
                      >
                        <Download size={14} /> 下载
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => requestDeleteAsset(asset)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-[var(--color-danger)] transition hover:bg-[var(--color-danger-muted)]"
                      >
                        <Trash2 size={14} /> 删除
                      </button>
                    </div>
                  )}
                </div>

                {/* Expanded detail panel */}
                {isExpanded && (
                  <div className="px-3 py-2.5 space-y-2 bg-[var(--color-workspace-hover)]">
                    {editingAssetId === asset.id ? (
                      <div className="left-panel-inline-edit flex items-center gap-1.5">
                        <input
                          autoFocus
                          value={editingAssetName}
                          onChange={(event) => setEditingAssetName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void handleSaveAssetName(asset);
                            if (event.key === 'Escape') setEditingAssetId(null);
                          }}
                          aria-label={`重命名 ${asset.name}`}
                          className="left-panel-inline-edit__input min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--color-accent)] bg-[var(--color-workspace-input)] px-2 py-1.5 text-xs text-[var(--color-workspace-text)] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveAssetName(asset)}
                          className="rounded-[var(--r-sm)] bg-[var(--color-accent)] px-2 py-1.5 text-xs text-[var(--color-accent-contrast)]"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAssetId(null)}
                          className="rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-2 py-1.5 text-xs text-[var(--color-workspace-muted)]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-medium text-[var(--color-workspace-text)]">
                          {asset.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAssetId(asset.id);
                            setEditingAssetName(asset.name);
                          }}
                          className="shrink-0 rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-active)] hover:text-[var(--color-workspace-text)]"
                          aria-label={`重命名 ${asset.name}`}
                        >
                          <Pencil size={12} />
                        </button>
                      </div>
                    )}
                    {/* Asset info */}
                    <div className="flex flex-wrap gap-2 text-xs text-[var(--color-workspace-muted)]">
                      {asset.width && asset.height && (
                        <span>{asset.width} x {asset.height}</span>
                      )}
                      {asset.fileSize && (
                        <span>{(asset.fileSize / 1024).toFixed(0)} KB</span>
                      )}
                      {asset.category && (
                        <span className="px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)]">{asset.category}</span>
                      )}
                    </div>

                    {/* Tags */}
                    {asset.tags && asset.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {asset.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-tertiary)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {libraryTargetNodeId && (
                      <button
                        type="button"
                        onClick={() => applyLibrarySelection({
                          referenceAssetId: asset.id,
                          referenceAssetIds: [asset.id],
                          referenceName: asset.name,
                          referenceUrl: asset.url || asset.thumbnailUrl || '',
                          ...(asset.type === 'image'
                            ? {
                                referenceImageId: asset.id,
                                referenceImageIds: [asset.id],
                                referenceImageUrl: asset.url || asset.thumbnailUrl || '',
                              }
                            : {}),
                        })}
                        className="w-full py-1.5 text-xs rounded-[var(--r-sm)] border border-[var(--color-accent)] text-[var(--color-accent)] hover:bg-[var(--color-accent-muted)] transition cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Plus size={12} /> 引用到当前节点
                      </button>
                    )}

                    {/* Drag to canvas */}
                    <button
                      draggable
                      onDragStart={(e) => handleAssetDragStart(e, asset)}
                      className="w-full py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] transition cursor-pointer flex items-center justify-center gap-1"
                    >
                      <LayoutGrid size={12} /> 拖入画布
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssetPreview(asset)}
                      className="w-full py-1.5 text-xs rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-bg-hover)] transition cursor-pointer flex items-center justify-center gap-1"
                    >
                      <Eye size={12} /> 预览资产
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {assetPreview && (
        <AssetPreview
          asset={assetPreview}
          onClose={() => setAssetPreview(null)}
          onDragStart={(event, selectedAsset) => {
            handleAssetDragStart(event, selectedAsset);
            setAssetPreview(null);
          }}
          onRename={(selectedAsset) => {
            setAssetPreview(null);
            setExpandedAssetId(selectedAsset.id);
            setEditingAssetId(selectedAsset.id);
            setEditingAssetName(selectedAsset.name);
          }}
          onDelete={requestDeleteAsset}
          onDownload={handleDownloadAsset}
          onAssetUpdated={(updatedAsset) => {
            useProjectStore.getState().updateAsset(updatedAsset.id, updatedAsset);
            setAssetPreview(updatedAsset);
          }}
        />
      )}
    </div>
  );

  // ── Footer label ─────────────────────────────────────
  const footerLabel = () => {
    if (activeTab === '剧本') return '添加章节';
    if (activeTab === '分镜列表') return '添加分镜';
    if (activeTab === '项目素材') return '打开资源库';
    return '上传资产';
  };

  const handleFooterClick = async () => {
    if (activeTab === '资源库') {
      setShowUploader(true);
    } else if (activeTab === '项目素材') {
      setActiveTab('资源库');
    } else if (activeTab === '剧本') {
      if (!project) return;
      const chapterCount = chapters.length;
      const title = chapterCount === 0 ? '第一章' : `第${chapterCount + 1}章`;
      const chRes = await api.createChapter(project.id, title);
      if (chRes.code === 0 && chRes.data) {
        pushState();
        const nextChapters: Chapter[] = [
          ...chapters,
          {
            id: chRes.data.id,
            index: chapterCount,
            title: chRes.data.title || title,
            shots: [],
          },
        ];
        useProjectStore.getState().setChapters(nextChapters);
        setActiveChapterRefId(resolveChapterRefId(nextChapters[nextChapters.length - 1]));
      }
    } else if (activeTab === '分镜列表') {
      // 没有章节就先创建章节，然后在第一个章节下创建分镜
      let currentChapters = chapters;
      if (currentChapters.length === 0 && project) {
        const chRes = await api.createChapter(project.id, '第一章');
        if (chRes.code === 0 && chRes.data) {
          const newChapter: Chapter = {
            id: chRes.data.id,
            index: 0,
            title: chRes.data.title || '第一章',
            shots: [],
          };
          currentChapters = [newChapter];
          pushState();
          useProjectStore.getState().setChapters(currentChapters);
        } else {
          return;
        }
      }
      if (currentChapters.length > 0) {
        const ch = currentChapters.find(
          (candidate) => resolveChapterRefId(candidate) === activeChapterRefId,
        ) || currentChapters[0];
        if (ch.id && project) {
          const shotRes = await api.createShot(project.id, ch.id, '新分镜');
          if (shotRes.code === 0 && shotRes.data) {
            pushState();
            const newShot: Shot = {
              id: shotRes.data.id,
              chapterIndex: ch.index,
              shotIndex: ch.shots.length,
              description: shotRes.data.description || '',
              prompt: '',
              status: 'pending' as const,
              characterIds: [],
            };
            useProjectStore.getState().setChapters(
              currentChapters.map((c) =>
                c.index === ch.index ? { ...c, shots: [...c.shots, newShot] } : c,
              ),
            );
            setActiveChapterRefId(resolveChapterRefId(ch));
          }
        } else {
          // fallback: local-only addEmptyShot
          useProjectStore.getState().addEmptyShot(0);
        }
      }
    }
  };

  // ── Render active tab ────────────────────────────────
  const renderContent = () => {
    switch (activeTab) {
      case '剧本':
        return renderScript();
      case '分镜列表':
        return renderShots();
      case '节点':
        return <NodeListPanel />;
      case '项目素材':
        return renderProjectAssets();
      case '资源库':
        return renderResourceLibrary();
      default:
        return null;
    }
  };

  return (
    <>
      <div
        className="workspace-left-panel canvas-left-panel h-full min-h-0 flex flex-col transition-all duration-200 shrink-0"
      >
        {/* Header tabs */}
        <div className="canvas-left-panel__header px-3 py-3 flex items-center justify-between gap-2">
          <div className="canvas-left-panel__tabs flex items-center gap-2 text-base font-medium min-w-0 overflow-hidden" role="tablist" aria-label="左侧面板分类">
            <div className="canvas-left-panel__tabs-scroll">
              {tabs.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setActiveTab(t)}
                  className={`left-panel-tab ${activeTab === t ? 'is-active' : ''}`}
                  aria-current={activeTab === t ? 'page' : undefined}
                  role="tab"
                  aria-selected={activeTab === t}
                >
                  {tabLabels[t]}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLeftPanelCollapsed(true);
              onClose?.();
            }}
            className="canvas-left-panel__close w-8 h-8 shrink-0 flex items-center justify-center rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] hover:text-[var(--color-workspace-text)] hover:bg-[var(--color-workspace-hover)] cursor-pointer transition"
            aria-label="关闭左侧面板"
            title="关闭左侧面板"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tags row (项目素材 tab only) */}
        {activeTab === '项目素材' && (
          <div className="canvas-left-panel__tags px-4 py-3 flex gap-4 text-xs items-center text-[var(--color-workspace-secondary)] overflow-x-auto">
            {['人物', '场景', '其他'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTag(t)}
                className={`left-panel-tag shrink-0 cursor-pointer ${
                  activeTag === t
                    ? 'text-[var(--color-canvas-accent)]'
                    : ''
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        )}

        {/* Content area */}
        <div className="canvas-left-panel__content flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3">
          {renderContent()}
        </div>

        {/* Footer button */}
        {activeTab !== '节点' && (
          <div className="canvas-left-panel__footer px-4 py-4">
            <button
              onClick={handleFooterClick}
              className="canvas-left-panel__footer-button w-full py-2.5 text-[var(--color-workspace-secondary)] text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              + {footerLabel()}
            </button>
          </div>
        )}
      </div>

      {/* Uploader modal */}
      {showUploader && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-media-overlay)] backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowUploader(false);
          }}
        >
          <div
            className="relative w-full max-w-lg mx-4 max-h-[85vh] overflow-y-auto bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)] rounded-[var(--r-md)] shadow-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-[var(--color-text-primary)]">上传资产</h3>
              <button
                onClick={() => setShowUploader(false)}
                className="w-7 h-7 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <AssetUploader onComplete={handleUploadComplete} />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'chapter'
            ? '删除章节'
            : deleteTarget?.kind === 'shot'
              ? '删除分镜'
              : '删除资产'
        }
        message={
          deleteTarget?.kind === 'chapter'
            ? `确定删除章节“${deleteTarget.item.chapter.title || '未命名章节'}”吗？章节内的分镜也会被删除。`
            : deleteTarget?.kind === 'shot'
              ? `确定删除镜头“${deleteTarget.item.shot.description || `镜头 ${deleteTarget.item.shot.shotIndex + 1}`}”吗？`
              : deleteTarget?.kind === 'asset'
                ? `确定删除资产“${deleteTarget.asset.name}”吗？删除后无法恢复。`
                : ''
        }
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => {
          if (deleteTarget?.kind === 'chapter') void handleDeleteChapter();
          else if (deleteTarget?.kind === 'shot') void handleDeleteShot();
          else if (deleteTarget?.kind === 'asset') void handleDeleteAsset();
        }}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </>
  );
}
