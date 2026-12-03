import { useState, useEffect, useMemo, useCallback } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import api, { resolveMediaUrl } from '../../api/client';
import {
  Image,
  Music,
  Plus,
  Search,
  X,
  FileVideo,
  File,
  FolderOpen,
  Loader2,
  ChevronDown,
  Palette,
  MoreHorizontal,
  Eye,
  Pencil,
  Download,
  Trash2,
} from 'lucide-react';
import type { AssetItem, AssetType, StyleKnowledge } from '../../types';
import AssetUploader from '../upload/AssetUploader';
import AssetPreview from '../panels/AssetPreview';
import { displayProjectTitle } from '../../lib/displayNames';
import { getStylePreviewUrl } from '../../lib/stylePreview';
import { useToast } from '../Toast';
import ConfirmDialog from '../ConfirmDialog';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

type LibraryTab = 'mine' | 'styles';

// ── Category filters ──────────────────────────────────────────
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

const STYLE_CATEGORY_LABELS: Record<string, string> = {
  film: '电影',
  animation: '动画',
  brand: '品牌',
  custom: '自定义',
};

interface MaterialsViewProps {
  onAssetSelect?: (asset: AssetItem) => void;
  onStyleSelect?: (style: StyleKnowledge) => void;
}

export default function MaterialsView({ onAssetSelect, onStyleSelect }: MaterialsViewProps) {
  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);

  const [libraryTab, setLibraryTab] = useState<LibraryTab>('mine');
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [styles, setStyles] = useState<StyleKnowledge[]>([]);
  const [stylesLoading, setStylesLoading] = useState(false);
  const [stylesLoaded, setStylesLoaded] = useState(false);
  const [stylesError, setStylesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>('all');
  const [showUploader, setShowUploader] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [showProjectDropdown, setShowProjectDropdown] = useState(false);
  const [assetPreview, setAssetPreview] = useState<AssetItem | null>(null);
  const [assetMenuId, setAssetMenuId] = useState<string | null>(null);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editingAssetName, setEditingAssetName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AssetItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();

  // 加载项目列表
  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  // 加载素材
  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listAssets({
        projectId: selectedProjectId || undefined,
        type: typeFilter === 'all' ? undefined : typeFilter,
        search: searchQuery || undefined,
        limit: 100,
      });
      if (res.code === 0 && res.data) {
        // Handle both array response and paginated response
        const data = res.data as any;
        if (Array.isArray(data)) {
          setAssets(data);
        } else if (data.items && Array.isArray(data.items)) {
          setAssets(data.items);
        }
      }
    } catch (error) {
      console.error('Failed to load assets:', error);
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedProjectId, typeFilter]);

  useEffect(() => {
    if (libraryTab !== 'mine') return;
    void loadAssets();
  }, [libraryTab, loadAssets]);

  useEffect(() => {
    if (libraryTab !== 'styles' || stylesLoaded) return;
    let cancelled = false;
    const loadStyles = async () => {
      setStylesLoading(true);
      setStylesError(null);
      try {
        // 旧库（legacy）已下线，风格列表统一读手写风格库 manual。
        const response = await api.listStyleKnowledge({
          limit: 1000,
          libraryNamespace: 'manual',
        });
        if (cancelled) return;
        if (response.code !== 0 || !Array.isArray(response.data)) {
          setStylesError(response.message || '加载公开风格失败');
          return;
        }
        setStyles(response.data.filter((style) => style.is_public));
        setStylesLoaded(true);
      } catch (error) {
        if (!cancelled) {
          setStylesError(error instanceof Error ? error.message : '加载公开风格失败');
        }
      } finally {
        if (!cancelled) setStylesLoading(false);
      }
    };
    void loadStyles();
    return () => {
      cancelled = true;
    };
  }, [libraryTab, stylesLoaded]);

  // 筛选资产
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

  const styleCategories = useMemo(
    () => ['all', ...Array.from(new Set(styles.map((style) => style.category).filter(Boolean)))],
    [styles],
  );
  const [styleCategory, setStyleCategory] = useState('all');
  const filteredStyles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return styles.filter((style) => {
      if (styleCategory !== 'all' && style.category !== styleCategory) return false;
      if (!query) return true;
      return [style.name, style.description, ...style.tags]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(query));
    });
  }, [searchQuery, styleCategory, styles]);

  // 处理上传完成
  const handleUploadComplete = () => {
    setShowUploader(false);
    loadAssets();
  };

  const handleAssetDragStart = (event: React.DragEvent<HTMLButtonElement>, asset: AssetItem) => {
    const payload = {
      id: asset.id,
      label: asset.name,
      category: asset.type,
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
    event.dataTransfer.setData('application/json', JSON.stringify(payload));
    event.dataTransfer.setData('application/asset-item', JSON.stringify(asset));
    event.dataTransfer.setData('text/plain', JSON.stringify({
      url: asset.url || asset.thumbnailUrl || '',
      label: asset.name,
      sourceKind: 'asset',
      sourceNodeId: asset.id,
    }));
    event.dataTransfer.effectAllowed = 'copy';
  };

  const handleDownloadAsset = (asset: AssetItem) => {
    const url = resolveMediaUrl(asset.url || asset.thumbnailUrl || '');
    if (!url) {
      toast.warning('该素材没有可下载文件');
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = asset.name || 'asset';
    link.target = '_blank';
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setAssetMenuId(null);
  };

  const handleSaveAssetName = async (asset: AssetItem) => {
    const name = editingAssetName.trim();
    if (!name) {
      toast.warning('素材名称不能为空');
      return;
    }
    if (name === asset.name) {
      setEditingAssetId(null);
      return;
    }
    try {
      const response = await api.updateAsset(asset.id, { name });
      if (response.code !== 0) throw new Error(response.message || '重命名失败');
      const serverName = String((response.data as Partial<AssetItem> | undefined)?.name || name);
      setAssets((current) => current.map((item) => item.id === asset.id ? { ...item, name: serverName } : item));
      setAssetPreview((current) => current?.id === asset.id ? { ...current, name: serverName } : current);
      setEditingAssetId(null);
      toast.success('素材已重命名');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '素材重命名失败');
    }
  };

  const requestDeleteAsset = (asset: AssetItem) => {
    setDeleteTarget(asset);
  };

  const handleDeleteAsset = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await api.deleteAsset(deleteTarget.id);
      if (response.code !== 0) throw new Error(response.message || '删除失败');
      setAssets((current) => current.filter((item) => item.id !== deleteTarget.id));
      setAssetPreview((current) => current?.id === deleteTarget.id ? null : current);
      setAssetMenuId(null);
      setEditingAssetId((current) => current === deleteTarget.id ? null : current);
      toast.success('素材已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '素材删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  // 选中的项目名称
  const selectedProject = selectedProjectId
    ? projects.find((p) => p.id === selectedProjectId)
    : null;

  return (
    <div className="home-library-view home-surface-page" style={{ animation: 'fadeIn 0.3s', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* 标题区域 */}
      <div className="home-library-header" style={{ marginBottom: 'var(--spacing-5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 'var(--spacing-4)', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'bold', marginBottom: 'var(--spacing-2)' }}>
            素材库
          </h2>
          <p className="home-library-header-subtitle" style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)' }}>
            {libraryTab === 'mine' ? '项目素材' : '公开画风'}
          </p>
        </div>
        <div
          className="home-library-tabs"
          role="tablist"
          aria-label="素材库分类"
          style={{
            display: 'inline-flex',
            padding: 'var(--spacing-1)',
            borderRadius: 'var(--r-xl)',
            background: 'var(--color-accent-muted)',
            border: '1px solid var(--color-border-default)',
          }}
        >
          {[
            { key: 'mine' as const, label: '我的素材', icon: <FolderOpen size={14} /> },
            { key: 'styles' as const, label: '风格', icon: <Palette size={14} /> },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={libraryTab === tab.key}
              onClick={() => setLibraryTab(tab.key)}
              className={`home-library-tab ${libraryTab === tab.key ? 'is-selected' : ''}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                padding: 'var(--spacing-2) var(--spacing-3)',
                border: 'none',
                borderRadius: 'var(--r-lg)',
                fontSize: 'var(--text-base)',
                cursor: 'pointer',
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 顶部工具栏 */}
      <div
        className={`home-library-toolbar ${libraryTab === 'mine' ? 'home-library-toolbar--mine' : 'home-library-toolbar--styles'}`}
        style={{
          display: 'flex',
          gap: 'var(--spacing-3)',
          marginBottom: 'var(--spacing-5)',
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        {libraryTab === 'mine' && (
          <>
            {/* 项目选择器 */}
            <div className="home-library-project-picker" style={{ position: 'relative' }}>
              <button
                type="button"
                className="home-library-project-picker__trigger"
                onClick={() => setShowProjectDropdown(!showProjectDropdown)}
                aria-expanded={showProjectDropdown}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--r-lg)',
                  fontSize: 'var(--text-base)',
                  cursor: 'pointer',
                  minWidth: 120,
                }}
              >
                <FolderOpen size={14} />
                <span style={{ flex: 1, textAlign: 'left' }}>
                  {selectedProject ? displayProjectTitle(selectedProject.title) : '全部项目'}
                </span>
                <ChevronDown size={14} />
              </button>
              {showProjectDropdown && (
                <div
                  className="home-library-project-menu"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    left: 0,
                    minWidth: 200,
                    background: 'var(--color-popup-surface)',
                    border: '1px solid var(--color-border-default)',
                    borderRadius: 'var(--r-lg)',
                    padding: 'var(--spacing-2) 0',
                    zIndex: 100,
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  <div
                    className={`home-library-project-option ${!selectedProjectId ? 'is-selected' : ''}`}
                    onClick={() => {
                      setSelectedProjectId(null);
                      setShowProjectDropdown(false);
                    }}
                    style={{
                      padding: 'var(--spacing-3) var(--spacing-4)',
                      fontSize: 'var(--text-base)',
                      cursor: 'pointer',
                    }}
                  >
                    全部项目
                  </div>
                  {projects.map((p) => (
                    <div
                      key={p.id}
                      className={`home-library-project-option ${selectedProjectId === p.id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelectedProjectId(p.id);
                        setShowProjectDropdown(false);
                      }}
                      style={{
                        padding: 'var(--spacing-3) var(--spacing-4)',
                        fontSize: 'var(--text-base)',
                        cursor: 'pointer',
                      }}
                    >
                      {displayProjectTitle(p.title)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* 搜索框 */}
        <div className="ui-search-field" style={{ flex: 1, minWidth: 200, padding: '0 var(--spacing-3)' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-secondary)',
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={libraryTab === 'mine' ? '搜索素材名称或标签...' : '搜索画风名称、描述或标签...'}
            style={{
              width: '100%',
              padding: 'var(--spacing-2) var(--spacing-6)',
              background: 'transparent',
              border: '0',
              color: 'var(--color-text-primary)',
              fontSize: 'var(--text-base)',
              outline: 'none',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="home-library-search-clear"
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                cursor: 'pointer',
              }}
              aria-label="清除搜索"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* 上传按钮 */}
        {libraryTab === 'mine' && (
          <button
            className="btn btn--primary btn--sm home-library-upload-action"
            onClick={() => setShowUploader(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
            }}
          >
            <Plus size={14} />
            上传素材
          </button>
        )}
      </div>

      {libraryTab === 'mine' ? (
        <>
          {/* 类型筛选 */}
          <div className="home-library-type-filters" style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-5)', flexWrap: 'wrap' }}>
            {ASSET_TYPE_FILTERS.map((f) => (
              <button
                key={f.key}
                className={`home-library-filter ${typeFilter === f.key ? 'is-selected' : ''}`}
                onClick={() => setTypeFilter(f.key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--r-xl)',
                  fontSize: 'var(--text-base)',
                  cursor: 'pointer',
                }}
              >
                {f.icon}
                {f.label}
              </button>
            ))}
          </div>

          {/* 素材网格 */}
        <div className="home-library-content home-library-content--assets" style={{ flex: 1, overflow: 'auto' }}>
            {loading ? (
              <div
                className="home-library-asset-grid"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 'var(--spacing-16) 0',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <Loader2 size={24} className="animate-spin" style={{ color: 'var(--color-accent)' }} />
                <span style={{ marginTop: 'var(--spacing-3)', fontSize: 'var(--text-base)' }}>加载中...</span>
              </div>
            ) : filteredAssets.length === 0 ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 'var(--spacing-16) 0',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <Image size={24} style={{ opacity: 0.4, marginBottom: 'var(--spacing-4)' }} />
                <span style={{ fontSize: 'var(--text-base)', marginBottom: 'var(--spacing-1)' }}>
                  {searchQuery || typeFilter !== 'all' ? '没有匹配的素材' : '暂无素材'}
                </span>
                <span style={{ fontSize: 'var(--text-xs)', marginBottom: 'var(--spacing-4)' }}>
                  上传素材开始创作
                </span>
                <button
                  type="button"
                  className="home-library-empty-action"
                  onClick={() => setShowUploader(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-2)',
                    padding: 'var(--spacing-2) var(--spacing-4)',
                    borderRadius: 'var(--r-lg)',
                    fontSize: 'var(--text-base)',
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={14} />
                  上传素材
                </button>
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                  gap: 'var(--spacing-4)',
                }}
              >
                {filteredAssets.map((asset) => {
                  const displayUrl = asset.thumbnailUrl || (asset.type === 'image' ? asset.url : undefined);
                  const isEditing = editingAssetId === asset.id;

                  return (
                    <div
                      className="home-library-asset-card"
                      key={asset.id}
                      onClick={() => onAssetSelect?.(asset)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setAssetMenuId(asset.id);
                      }}
                      style={{
                        background: 'var(--color-bg-tertiary)',
                        borderRadius: 'var(--r-lg)',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        transition: 'all 0.2s',
                        border: '1px solid transparent',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.borderColor = 'var(--color-border-default)';
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.borderColor = 'transparent';
                        e.currentTarget.style.transform = 'none';
                      }}
                    >
                      {/* 缩略图 */}
                      <div
                        className="home-library-asset-media"
                        style={{
                          height: 120,
                          background: 'var(--color-bg-hover)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                        }}
                      >
                        {displayUrl ? (
                          <img
                            src={displayUrl}
                            alt={asset.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <div style={{ color: 'var(--color-text-secondary)' }}>
                            {ASSET_TYPE_ICON[asset.type] || <File size={24} />}
                          </div>
                        )}
                        {/* 类型标签 */}
                        <span
                          className="home-library-asset-type-badge"
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            padding: 'var(--spacing-1) var(--spacing-2)',
                            borderRadius: 'var(--r-sm)',
                            fontSize: 'var(--text-xs)',
                          }}
                        >
                          {ASSET_TYPE_LABEL[asset.type] || asset.type}
                        </span>
                        <button
                          type="button"
                          className="home-library-asset-menu-trigger"
                          aria-label={`素材操作 ${asset.name}`}
                          title="素材操作"
                          onClick={(event) => {
                            event.stopPropagation();
                            setAssetMenuId((current) => current === asset.id ? null : asset.id);
                          }}
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            width: 28,
                            height: 28,
                            display: 'grid',
                            placeItems: 'center',
                            borderRadius: 'var(--r-md)',
                            cursor: 'pointer',
                          }}
                        >
                          <MoreHorizontal size={14} />
                        </button>
                        {assetMenuId === asset.id && (
                          <div
                            className="home-library-asset-menu"
                            role="menu"
                            onClick={(event) => event.stopPropagation()}
                            style={{
                              position: 'absolute',
                              right: 8,
                              top: 42,
                              zIndex: 10,
                              width: 138,
                              overflow: 'hidden',
                              border: '1px solid var(--color-border-default)',
                              borderRadius: 'var(--r-lg)',
                              background: 'var(--color-popup-surface)',
                              boxShadow: 'var(--shadow-lg)',
                            }}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              className="home-library-asset-menu-item"
                              onClick={() => {
                                setAssetPreview(asset);
                                setAssetMenuId(null);
                              }}
                            >
                              <Eye size={14} /> 预览
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="home-library-asset-menu-item"
                              onClick={() => {
                                setEditingAssetId(asset.id);
                                setEditingAssetName(asset.name);
                                setAssetMenuId(null);
                              }}
                            >
                              <Pencil size={14} /> 重命名
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="home-library-asset-menu-item"
                              onClick={() => handleDownloadAsset(asset)}
                            >
                              <Download size={14} /> 下载
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="home-library-asset-menu-item is-danger"
                              onClick={() => requestDeleteAsset(asset)}
                            >
                              <Trash2 size={14} /> 删除
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 信息 */}
                      <div className="home-library-asset-info" style={{ padding: 'var(--spacing-3)' }}>
                        {isEditing ? (
                          <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-2)' }}>
                            <input
                              autoFocus
                              value={editingAssetName}
                              onChange={(event) => setEditingAssetName(event.target.value)}
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') void handleSaveAssetName(asset);
                                if (event.key === 'Escape') setEditingAssetId(null);
                              }}
                              aria-label={`重命名 ${asset.name}`}
                              style={{
                                minWidth: 0,
                                flex: 1,
                                padding: 'var(--spacing-1) var(--spacing-2)',
                                border: '1px solid var(--color-accent)',
                                borderRadius: 'var(--r-md)',
                                background: 'var(--color-bg-elevated)',
                                color: 'var(--color-text-primary)',
                                fontSize: 'var(--text-xs)',
                                outline: 'none',
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn--primary btn--sm home-library-inline-save"
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleSaveAssetName(asset);
                              }}
                            >
                              保存
                            </button>
                          </div>
                        ) : (
                          <div
                            style={{
                              fontSize: 'var(--text-base)',
                              fontWeight: 500,
                              marginBottom: 'var(--spacing-1)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {asset.name}
                          </div>
                        )}
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                          {asset.width && asset.height && (
                            <span>{asset.width} x {asset.height}</span>
                          )}
                          {asset.fileSize && (
                            <span style={{ marginLeft: 'var(--spacing-2)' }}>
                              {(asset.fileSize / 1024).toFixed(0)} KB
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="home-library-content home-library-content--styles" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--spacing-3)',
              marginBottom: 'var(--spacing-4)',
            }}
          >
            <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-text-primary)' }}>公开画风</div>
            <Palette size={20} style={{ flexShrink: 0, color: 'var(--color-accent)' }} />
          </div>

          <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-5)', overflowX: 'auto', paddingBottom: 2 }}>
            {styleCategories.map((category) => (
              <button
                key={category}
                type="button"
                className={`home-library-filter ${styleCategory === category ? 'is-selected' : ''}`}
                onClick={() => setStyleCategory(category)}
                style={{
                  flexShrink: 0,
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--r-xl)',
                  fontSize: 'var(--text-xs)',
                  cursor: 'pointer',
                }}
              >
                {category === 'all' ? '全部' : STYLE_CATEGORY_LABELS[category] || category}
              </button>
            ))}
          </div>

          {stylesError ? (
            <div style={{ padding: 'var(--spacing-16) var(--spacing-5)', textAlign: 'center', color: 'var(--color-danger)' }}>
              <Palette size={24} style={{ opacity: 0.55, marginBottom: 'var(--spacing-3)' }} />
              <div style={{ fontSize: 'var(--text-base)' }}>{stylesError}</div>
              <button
                type="button"
                className="btn btn--secondary btn--sm home-library-reload"
                onClick={() => {
                  setStylesLoaded(false);
                  setStylesError(null);
                }}
                style={{
                  marginTop: 'var(--spacing-4)',
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--r-lg)',
                }}
              >
                重新加载
              </button>
            </div>
          ) : stylesLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 'var(--spacing-16) 0', color: 'var(--color-text-secondary)' }}>
              <Loader2 size={24} className="animate-spin" style={{ color: 'var(--color-accent)' }} />
              <span style={{ marginTop: 'var(--spacing-3)', fontSize: 'var(--text-base)' }}>正在加载公开画风...</span>
            </div>
          ) : filteredStyles.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 'var(--spacing-16) 0', color: 'var(--color-text-secondary)' }}>
              <Palette size={24} style={{ opacity: 0.4, marginBottom: 'var(--spacing-4)' }} />
              <span style={{ fontSize: 'var(--text-base)' }}>{styles.length === 0 ? '暂时没有公开画风' : '没有匹配的画风'}</span>
              <span style={{ marginTop: 'var(--spacing-2)', fontSize: 'var(--text-xs)' }}>换个关键词试试</span>
            </div>
          ) : (
            <div className="home-library-style-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 'var(--spacing-4)' }}>
              {filteredStyles.map((style, index) => (
                <article
                  className="home-library-style-card"
                  key={style.id}
                  style={{
                    overflow: 'hidden',
                    borderRadius: 'var(--r-xl)',
                    background: 'var(--color-bg-tertiary)',
                    border: '1px solid var(--color-border-default)',
                    animation: `fadeIn 0.35s ease ${Math.min(index, 8) * 35}ms both`,
                  }}
                >
                  <div className="home-library-style-card__media" style={{ height: 150, position: 'relative', background: 'var(--color-bg-hover)' }}>
                    {getStylePreviewUrl(style) ? (
                      <img
                        src={resolveMediaUrl(getStylePreviewUrl(style))}
                        alt={style.name}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: 'var(--color-text-tertiary)' }}>
                        <Palette size={24} />
                      </div>
                    )}
                  </div>
                  <div className="home-library-style-card__body" style={{ padding: 'var(--spacing-4)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--spacing-2)' }}>
                      <h3 style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                        {style.name}
                      </h3>
                      <span style={{ flexShrink: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                        {STYLE_CATEGORY_LABELS[style.category] || style.category}
                      </span>
                    </div>
                    <p style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', minHeight: 34, margin: 'var(--spacing-2) 0 var(--spacing-3)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
                      {style.description || '暂无描述'}
                    </p>
                    <div style={{ minHeight: 17, overflow: 'hidden', marginBottom: 'var(--spacing-3)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', lineHeight: 1.5, whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
                      {style.tags.length > 0 ? `标签：${style.tags.slice(0, 3).join(' · ')}` : ' '}
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary btn--block home-library-style-card__action"
                      onClick={() => onStyleSelect?.(style)}
                    >
                      <StudioAICoreIcon size={14} />
                      使用此画风
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 上传模态框 */}
      {showUploader && (
        <div
          className="home-library-upload-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--color-bg-elevated)',
            backdropFilter: 'blur(4px)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowUploader(false);
          }}
        >
          <div
            className="home-library-upload-modal"
            style={{
              background: 'var(--color-bg-elevated)',
              border: '1px solid var(--color-border-default)',
              borderRadius: 'var(--r-xl)',
              padding: 'var(--spacing-6)',
              maxWidth: 480,
              width: '100%',
              margin: 'var(--spacing-4)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 'var(--spacing-4)' }}>
              <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>上传素材</h3>
              <button
                type="button"
                className="btn btn--ghost btn--icon btn--sm home-library-upload-close"
                onClick={() => setShowUploader(false)}
              >
                <X size={20} />
              </button>
            </div>
            <AssetUploader onComplete={handleUploadComplete} />
          </div>
        </div>
      )}
      {assetPreview && (
        <AssetPreview
          asset={assetPreview}
          onClose={() => setAssetPreview(null)}
          onDragStart={handleAssetDragStart}
          onRename={(asset) => {
            setAssetPreview(null);
            setEditingAssetId(asset.id);
            setEditingAssetName(asset.name);
          }}
          onDelete={requestDeleteAsset}
          onDownload={handleDownloadAsset}
          onAssetUpdated={(updatedAsset) => {
            setAssets((current) => current.map((item) => item.id === updatedAsset.id ? updatedAsset : item));
            setAssetPreview(updatedAsset);
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除素材"
        message={deleteTarget ? `确定删除“${deleteTarget.name}”吗？删除后无法恢复。` : ''}
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => void handleDeleteAsset()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

