import {
  X,
  User,
  Mountain,
  Image as ImageIcon,
  Upload,
  Download,
  Pencil,
  Trash2,
  FileText,
  Music,
  FileVideo,
} from 'lucide-react';
import { useState } from 'react';
import type { AssetItem } from '../../types';
import api, { resolveMediaUrl } from '../../api/client';
import { useToast } from '../Toast';

interface AssetPreviewProps {
  asset: AssetItem;
  onClose: () => void;
  onDragStart: (event: React.DragEvent<HTMLButtonElement>, asset: AssetItem) => void;
  onRename?: (asset: AssetItem) => void;
  onDelete?: (asset: AssetItem) => void;
  onDownload?: (asset: AssetItem) => void;
  onAssetUpdated?: (asset: AssetItem) => void;
}

/**
 * AssetPreview — full-size preview popover for asset library items.
 *
 * Supports:
 * - characters (three-view thumbnails)
 * - scenes (sceneType badge + related shot count)
 * - images / videos / audio
 * - dark-theme overlay with backdrop click to close
 */
export default function AssetPreview({
  asset,
  onClose,
  onDragStart,
  onRename,
  onDelete,
  onDownload,
  onAssetUpdated,
}: AssetPreviewProps) {
  // ── Three-view upload state ──────────────────────────
  const [threeViewFiles, setThreeViewFiles] = useState<Record<string, File | null>>({ front: null, side: null, back: null });
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  if (!asset) return null;

  const handleThreeViewFile = (view: 'front' | 'side' | 'back', file: File | null) => {
    setThreeViewFiles((prev) => ({ ...prev, [view]: file }));
  };

  const handleUploadThreeView = async () => {
    const hasFile = Object.values(threeViewFiles).some(Boolean);
    if (!hasFile) return;
    setUploading(true);
    try {
      const fd = new FormData();
      if (threeViewFiles.front) fd.append('front', threeViewFiles.front);
      if (threeViewFiles.side) fd.append('side', threeViewFiles.side);
      if (threeViewFiles.back) fd.append('back', threeViewFiles.back);
      const response = await api.uploadThreeView(asset.id, fd);
      if (response.code !== 0) {
        throw new Error(response.message || '上传失败');
      }
      const updatedAsset = {
        ...asset,
        ...((response.data || {}) as Partial<AssetItem>),
      };
      onAssetUpdated?.(updatedAsset);
      toast.success('三视图上传成功');
      setThreeViewFiles({ front: null, side: null, back: null });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '三视图上传失败');
    } finally {
      setUploading(false);
    }
  };

  // ── Derived helpers ──────────────────────────────────
  const inferredType = (() => {
    if (asset.type === 'image' && asset.name.match(/角色|人物|少年|精灵|女|男|战士|弓箭|法师/i)) return 'character';
    if (asset.type === 'image' && asset.name.match(/场景|竹林|古城|街道|山水|外景|内景|森林|山/i)) return 'scene';
    return asset.type;
  })();

  // Character view thumbnails (front / side / back)
  const relatedShotCount = Array.isArray((asset as AssetItem & { relatedShotIds?: string[] }).relatedShotIds)
    ? (asset as AssetItem & { relatedShotIds?: string[] }).relatedShotIds?.length || 0
    : 0;
  const sceneType = (() => {
    if (asset.name.includes('竹林')) return '自然';
    if (asset.name.includes('古城')) return '城市';
    return null;
  })();

  // ── Overlay backdrop click ───────────────────────────
  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  // ── Drag handler ─────────────────────────────────────
  const handleDragStart = (e: React.DragEvent<HTMLButtonElement>) => {
    onDragStart(e, asset);
    e.dataTransfer.effectAllowed = 'move';
  };

  const mediaUrl = resolveMediaUrl(asset.url || asset.thumbnailUrl || '');
  const thumbnailUrl = resolveMediaUrl(asset.thumbnailUrl || asset.url || '');
  const typeLabel = inferredType === 'character'
    ? '角色资源'
    : inferredType === 'scene'
      ? '场景资源'
      : asset.type === 'video'
        ? '视频资源'
        : asset.type === 'audio'
          ? '音频资源'
          : asset.type === 'document'
            ? '文档资源'
            : '图片资源';

  return (
    <div
      className="asset-preview-overlay fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-media-overlay)] backdrop-blur-sm"
      onClick={handleBackdropClick}
    >
      <div
        className="asset-preview-shell relative w-full max-w-lg mx-4 bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)] rounded-[var(--r-md)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Close button ──────────────────────────── */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-10 w-7 h-7 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer"
        >
          <X size={16} />
        </button>

        {/* ── Main preview ──────────────────────────── */}
        <div className="w-full h-56 bg-[var(--color-bg-elevated)] flex items-center justify-center relative">
          {asset.type === 'video' && mediaUrl ? (
            <video src={mediaUrl} poster={thumbnailUrl || undefined} controls className="w-full h-full object-contain" />
          ) : asset.type === 'audio' && mediaUrl ? (
            <div className="flex w-full flex-col items-center gap-4 px-8">
              <Music size={24} className="text-[var(--color-accent)]" />
              <audio src={mediaUrl} controls className="w-full" />
            </div>
          ) : asset.type === 'document' ? (
            <div className="flex flex-col items-center gap-3 text-[var(--color-text-secondary)]">
              <FileText size={24} />
              <span className="max-w-[80%] truncate text-xs">{asset.name}</span>
            </div>
          ) : thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt={asset.name}
              className="w-full h-full object-contain"
              draggable={false}
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-[var(--color-media-text-tertiary)]">
              {asset.type === 'video' ? <FileVideo size={24} /> : <ImageIcon size={40} />}
              <span className="text-xs">无预览图</span>
            </div>
          )}

          {/* Type indicator overlay */}
          <div className="absolute top-3 left-3 px-2 py-1 rounded-[var(--r-sm)] bg-[var(--color-overlay)]/70 text-[var(--color-accent-contrast)] text-xs flex items-center gap-1.5">
            {inferredType === 'character' && <User size={14} />}
            {inferredType === 'scene' && <Mountain size={14} />}
            {inferredType !== 'character' && inferredType !== 'scene' && asset.type === 'video' && <FileVideo size={14} />}
            {inferredType !== 'character' && inferredType !== 'scene' && asset.type === 'audio' && <Music size={14} />}
            {inferredType !== 'character' && inferredType !== 'scene' && !['video', 'audio'].includes(asset.type) && <ImageIcon size={14} />}
            <span>{typeLabel}</span>
          </div>
        </div>

        {/* ── Body ──────────────────────────────────── */}
        <div className="p-5 space-y-4">
          {/* Name + description */}
          <div>
            <h3 className="text-base font-semibold text-[var(--color-text-primary)]">{asset.name}</h3>
            {asset.width && asset.height && (
              <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
                {asset.width} x {asset.height}
                {asset.fileSize && ` · ${(asset.fileSize / 1024 / 1024).toFixed(1)} MB`}
              </p>
            )}
          </div>

          {/* ── Tags as pills ─────────────────────────── */}
          {asset.tags && asset.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {asset.tags.map((tag) => (
                <span
                  key={tag}
                  className="px-2.5 py-0.5 text-xs rounded-[var(--r-full)] bg-[var(--color-bg-elevated)] text-[var(--color-text-secondary)] border border-[var(--color-border-default)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* ── Character: three-view thumbnails + upload ── */}
          {inferredType === 'character' && (
            <div>
              <p className="text-xs text-[var(--color-text-secondary)] mb-2">三视图</p>
              <div className="flex gap-2 mb-2">
                {(['front', 'side', 'back'] as const).map((view) => {
                  const label = view === 'front' ? '正面' : view === 'side' ? '侧面' : '背面';
                  const existingUrl = view === 'front' ? asset.threeViewFront : view === 'side' ? asset.threeViewSide : asset.threeViewBack;
                  const localFile = threeViewFiles[view];

                  return (
                    <label
                      key={view}
                      className="flex-1 h-20 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] flex flex-col items-center justify-center gap-1 border border-[var(--color-border-default)] cursor-pointer hover:border-[var(--color-accent)] transition relative overflow-hidden"
                    >
                      {existingUrl && !localFile ? (
                        <img src={existingUrl} alt={label} className="w-full h-full object-cover" />
                      ) : localFile ? (
                        <span className="text-xs text-[var(--color-accent)] text-center px-1">{localFile.name}</span>
                      ) : (
                        <>
                          <div className="w-8 h-8 rounded-[var(--r-full)] bg-white/20" />
                          <span className="text-xs text-[var(--color-text-secondary)]">{label}</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleThreeViewFile(view, e.target.files?.[0] || null)}
                      />
                    </label>
                  );
                })}
              </div>
              {(Object.values(threeViewFiles).some(Boolean) || asset.threeViewFront || asset.threeViewSide || asset.threeViewBack) && (
                <button
                  onClick={handleUploadThreeView}
                  disabled={uploading}
                  className="w-full py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Upload size={12} />
                  {uploading ? '上传中...' : '上传三视图'}
                </button>
              )}
            </div>
          )}

          {/* ── Scene: sceneType badge + related shot count ── */}
          {inferredType === 'scene' && (
            <div className="flex gap-3">
              {sceneType && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)]">
                  <Mountain size={12} className="text-[var(--color-text-secondary)]" />
                  <span className="text-xs text-[var(--color-text-primary)]">{sceneType}</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)]">
                <span className="text-xs text-[var(--color-text-secondary)]">相关分镜</span>
                <span className="text-xs text-[var(--color-text-primary)]">{relatedShotCount}</span>
              </div>
            </div>
          )}

          {/* ── "拖入画布" drag button ─────────────────── */}
          <button
            draggable
            onDragStart={handleDragStart}
            className="w-full py-2.5 text-base font-medium rounded-[var(--r-md)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] active:bg-[var(--color-text-primary)] transition cursor-pointer flex items-center justify-center gap-2"
          >
            <ImageIcon size={16} />
            拖入画布
          </button>
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => onDownload?.(asset)}
              disabled={!mediaUrl}
              className="flex items-center justify-center gap-1 rounded-[var(--r-sm)] border border-[var(--color-border-default)] py-2 text-xs text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download size={14} /> 下载
            </button>
            <button
              type="button"
              onClick={() => onRename?.(asset)}
              className="flex items-center justify-center gap-1 rounded-[var(--r-sm)] border border-[var(--color-border-default)] py-2 text-xs text-[var(--color-text-secondary)] transition hover:bg-[var(--color-bg-elevated)]"
            >
              <Pencil size={14} /> 重命名
            </button>
            <button
              type="button"
              onClick={() => onDelete?.(asset)}
              className="col-span-2 flex items-center justify-center gap-1 rounded-[var(--r-sm)] border border-[var(--color-danger)]/40 py-2 text-xs text-[var(--color-danger)] transition hover:bg-[var(--color-danger-muted)]"
            >
              <Trash2 size={14} /> 删除资产
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
