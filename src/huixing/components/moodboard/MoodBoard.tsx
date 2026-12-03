/**
 * MoodBoard - 灵感板组件
 *
 * 功能:
 * - 从素材库拖拽图片到灵感板
 * - 支持从文件夹拖拽图片到灵感板
 * - 每张灵感图显示：缩略图 + 标签
 * - 双击灵感图查看大图
 * - 右键删除灵感图
 * - 标签编辑（点击标签可编辑）
 * - 无限滚动网格布局
 * - 灵感图可拖拽到画布生成 imageNode
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import api from '../../api/client';
import { useToast } from '../Toast';
import ConfirmDialog from '../ConfirmDialog';
import { Image, X, Edit2, Check, Plus, Loader2 } from 'lucide-react';

/** 灵感板项目卡片 */
interface MoodBoardCardProps {
  item: {
    id: string;
    projectId: string;
    assetId?: string;
    imageUrl: string;
    label: string;
    tags: string[];
    position: number;
    createdAt: string;
  };
  onDelete: (id: string) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onPreview: (imageUrl: string) => void;
  onDragStart: (e: React.DragEvent, item: any) => void;
  onDrop: (e: React.DragEvent, itemId: string) => void;
  onDragEnd: () => void;
}

function MoodBoardCard({ item, onDelete, onUpdateLabel, onPreview, onDragStart, onDrop, onDragEnd }: MoodBoardCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editLabel, setEditLabel] = useState(item.label);
  const [showContextMenu, setShowContextMenu] = useState(false);
  const [contextMenuPos, setContextMenuPos] = useState({ x: 0, y: 0 });
  const cardRef = useRef<HTMLDivElement>(null);

  const handleLabelSubmit = useCallback(() => {
    if (editLabel.trim() && editLabel !== item.label) {
      onUpdateLabel(item.id, editLabel.trim());
    }
    setIsEditing(false);
  }, [editLabel, item.id, item.label, onUpdateLabel]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleLabelSubmit();
    } else if (e.key === 'Escape') {
      setEditLabel(item.label);
      setIsEditing(false);
    }
  }, [handleLabelSubmit, item.label]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenuPos({ x: e.clientX, y: e.clientY });
    setShowContextMenu(true);
  }, []);

  const handleDoubleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    onPreview(item.imageUrl);
  }, [item.imageUrl, onPreview]);

  useEffect(() => {
    const handleClickOutside = () => setShowContextMenu(false);
    if (showContextMenu) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [showContextMenu]);

  return (
    <div
      ref={cardRef}
      className="group relative bg-[var(--color-workspace-panel)] rounded-[var(--r-sm)] overflow-hidden border border-[var(--color-workspace-border)] hover:border-[var(--color-workspace-active)] transition-all cursor-grab active:cursor-grabbing"
      draggable
      onDragStart={(e) => onDragStart(e, item)}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => onDrop(e, item.id)}
      onContextMenu={handleContextMenu}
      onDoubleClick={handleDoubleClick}
    >
      {/* 缩略图 */}
      <div className="aspect-square bg-[var(--color-workspace-canvas)] overflow-hidden">
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.label || '灵感图'}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[var(--color-workspace-secondary)]">
            <Image size={24} />
          </div>
        )}
      </div>

      {/* 标签编辑区 */}
      <div className="p-2">
        {isEditing ? (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={handleLabelSubmit}
              className="flex-1 bg-[var(--color-workspace-canvas)] border border-[var(--color-workspace-active)] rounded-[var(--r-sm)] px-1.5 py-0.5 text-xs text-[var(--color-workspace-text)] outline-none"
              autoFocus
            />
            <button
              type="button"
              onClick={handleLabelSubmit}
              className="p-0.5 text-[var(--color-workspace-active)] hover:bg-[var(--color-workspace-hover)] rounded-[var(--r-sm)]"
            >
              <Check size={12} />
            </button>
          </div>
        ) : (
          <div
            className="flex items-center justify-between gap-1 cursor-pointer"
            onClick={() => setIsEditing(true)}
          >
            <span className="text-xs text-[var(--color-workspace-text)] truncate flex-1">
              {item.label || '未命名'}
            </span>
            <Edit2 size={12} className="text-[var(--color-workspace-secondary)] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        )}
      </div>

      {/* 标签tags显示 */}
      {item.tags && item.tags.length > 0 && (
        <div className="px-2 pb-2 flex flex-wrap gap-1">
          {item.tags.slice(0, 3).map((tag, idx) => (
            <span
              key={idx}
              className="text-xs px-1.5 py-0.5 rounded-[var(--r-full)] bg-[var(--color-workspace-hover)] text-[var(--color-workspace-secondary)]"
            >
              {tag}
            </span>
          ))}
          {item.tags.length > 3 && (
            <span className="text-xs px-1.5 py-0.5 text-[var(--color-workspace-secondary)]">
              +{item.tags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* 右键菜单 */}
      {showContextMenu && (
        <div
          className="fixed z-50 bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] shadow-xl py-1 min-w-[120px]"
          style={{ left: contextMenuPos.x, top: contextMenuPos.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="w-full px-3 py-1.5 text-left text-base text-[var(--color-danger)] hover:bg-[var(--color-workspace-hover)] flex items-center gap-2"
            onClick={() => {
              onDelete(item.id);
              setShowContextMenu(false);
            }}
          >
            <X size={14} />
            删除
          </button>
          <button
            type="button"
            className="w-full px-3 py-1.5 text-left text-base text-[var(--color-workspace-text)] hover:bg-[var(--color-workspace-hover)] flex items-center gap-2"
            onClick={() => {
              setIsEditing(true);
              setShowContextMenu(false);
            }}
          >
            <Edit2 size={14} />
            编辑标签
          </button>
        </div>
      )}
    </div>
  );
}

/** 图片预览模态框 */
interface ImagePreviewModalProps {
  imageUrl: string | null;
  onClose: () => void;
}

function ImagePreviewModal({ imageUrl, onClose }: ImagePreviewModalProps) {
  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[200] bg-[var(--color-media-overlay-strong)] flex items-center justify-center p-8"
      onClick={onClose}
    >
      <div className="relative max-w-[90vw] max-h-[90vh]">
        <img
          src={imageUrl}
          alt="预览"
          className="max-w-full max-h-full object-contain rounded-[var(--r-sm)]"
        />
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 w-10 h-10 rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition-colors flex items-center justify-center"
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );
}

export default function MoodBoard() {
  const project = useProjectStore((s) => s.project);
  const moodboardItems = useProjectStore((s) => s.moodboardItems);
  const loadMoodBoard = useProjectStore((s) => s.loadMoodBoard);
  const addMoodBoardItem = useProjectStore((s) => s.addMoodBoardItem);
  const updateMoodBoardItem = useProjectStore((s) => s.updateMoodBoardItem);
  const deleteMoodBoardItem = useProjectStore((s) => s.deleteMoodBoardItem);
  const reorderMoodBoardItems = useProjectStore((s) => s.reorderMoodBoardItems);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  // 加载灵感板数据
  useEffect(() => {
    if (project?.id) {
      setIsLoading(true);
      loadMoodBoard().finally(() => setIsLoading(false));
    }
  }, [project?.id, loadMoodBoard]);

  // 处理删除
  const requestDelete = useCallback((id: string) => {
    const item = moodboardItems.find((candidate) => candidate.id === id);
    if (item) setDeleteTarget({ id, label: item.label || '未命名' });
  }, [moodboardItems]);

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const deleted = await deleteMoodBoardItem(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    if (deleted) toast.success('灵感图已删除');
    else toast.error('灵感图删除失败，请重试');
  }, [deleteMoodBoardItem, deleteTarget, toast]);

  // 处理标签更新
  const handleUpdateLabel = useCallback(async (id: string, label: string) => {
    const updated = await updateMoodBoardItem(id, { label });
    if (!updated) toast.error('标签保存失败，请重试');
  }, [toast, updateMoodBoardItem]);

  // 处理拖拽到画布
  const handleDragStart = useCallback((e: React.DragEvent, item: any) => {
    setDraggedItemId(item.id);
    e.dataTransfer.setData('application/moodboard-item', JSON.stringify(item));
    e.dataTransfer.effectAllowed = 'copy';
  }, []);

  const handleReorderDrop = useCallback(async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggedItemId || draggedItemId === targetId) {
      setDraggedItemId(null);
      return;
    }

    const sourceIndex = moodboardItems.findIndex((item) => item.id === draggedItemId);
    const targetIndex = moodboardItems.findIndex((item) => item.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) {
      setDraggedItemId(null);
      return;
    }

    const nextItems = [...moodboardItems];
    const [moved] = nextItems.splice(sourceIndex, 1);
    nextItems.splice(targetIndex, 0, moved);
    const reordered = nextItems.map((item) => item.id);
    const saved = await reorderMoodBoardItems(reordered);
    if (saved) toast.success('灵感板顺序已保存');
    else toast.error('灵感板排序保存失败，请重试');
    setDraggedItemId(null);
  }, [draggedItemId, moodboardItems, reorderMoodBoardItems, toast]);

  // 处理从文件系统或素材库拖入
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (gridRef.current && !gridRef.current.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    // 处理从素材库拖入
    const assetData = e.dataTransfer.getData('application/asset-item');
    if (assetData) {
      try {
        const asset = JSON.parse(assetData);
        const added = await addMoodBoardItem({
          assetId: asset.id,
          imageUrl: asset.thumbnailUrl || asset.url,
          label: asset.name || asset.alt || '素材',
          tags: asset.tags || [],
        });
        if (!added) throw new Error('素材添加失败');
        toast.success('素材已加入灵感板');
      } catch (err) {
        console.error('[MoodBoard] Failed to add from asset:', err);
        toast.error(err instanceof Error ? err.message : '素材添加失败，请重试');
      }
      return;
    }

    // 处理从文件系统拖入
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const formData = new FormData();
        formData.append('file', file);
        if (project?.id) formData.append('project_id', project.id);
        formData.append('type', 'image');
        formData.append('name', file.name.replace(/\.[^/.]+$/, '') || '灵感图');
        const uploadResponse = await api.uploadAsset(formData);
        if (uploadResponse.code !== 0 || !uploadResponse.data) {
          throw new Error(uploadResponse.message || '图片上传失败');
        }
        const uploadedAsset = uploadResponse.data;
        const added = await addMoodBoardItem({
          assetId: uploadedAsset.id,
          imageUrl: uploadedAsset.thumbnailUrl || uploadedAsset.url,
          label: file.name.replace(/\.[^/.]+$/, ''),
        });
        if (!added) throw new Error('灵感图添加失败');
        toast.success(`已加入灵感板：${file.name}`);
      } catch (err) {
        console.error('[MoodBoard] Failed to add from file:', err);
        toast.error(err instanceof Error ? err.message : '文件添加失败，请重试');
      }
    }
  }, [addMoodBoardItem, project?.id, toast]);

  // 空状态
  if (!isLoading && moodboardItems.length === 0) {
    return (
      <div
        ref={gridRef}
        className={`h-full flex flex-col items-center justify-center p-8 transition-colors ${
          isDragOver ? 'bg-[var(--color-workspace-active)]/10' : ''
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="text-center max-w-xs">
          <div className="w-16 h-16 mx-auto mb-4 rounded-[var(--r-full)] bg-[var(--color-workspace-hover)] flex items-center justify-center">
            <Image size={24} className="text-[var(--color-workspace-secondary)]" />
          </div>
          <h3 className="text-lg font-medium text-[var(--color-workspace-text)] mb-2">
            灵感板
          </h3>
          <p className="text-base text-[var(--color-workspace-secondary)] mb-4">
            拖拽素材库中的图片或从文件夹拖拽图片到此处，收集创作灵感
          </p>
          <div className="flex items-center justify-center gap-2 text-xs text-[var(--color-workspace-secondary)]">
            <Plus size={14} />
            <span>支持拖拽添加</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className={`h-full overflow-y-auto p-4 transition-colors ${
        isDragOver ? 'bg-[var(--color-workspace-active)]/10' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* 加载状态 */}
      {isLoading && (
        <div className="flex items-center justify-center h-32">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--color-workspace-secondary)]" />
        </div>
      )}

      {/* 网格布局 */}
      {!isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
          {moodboardItems.map((item) => (
            <MoodBoardCard
              key={item.id}
              item={item}
              onDelete={requestDelete}
              onUpdateLabel={handleUpdateLabel}
              onPreview={setPreviewUrl}
              onDragStart={handleDragStart}
              onDrop={handleReorderDrop}
              onDragEnd={() => setDraggedItemId(null)}
            />
          ))}
        </div>
      )}

      {/* 图片预览模态框 */}
      <ImagePreviewModal imageUrl={previewUrl} onClose={() => setPreviewUrl(null)} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除灵感图"
        message={deleteTarget ? `确定删除“${deleteTarget.label}”吗？删除后无法恢复。` : ''}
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
