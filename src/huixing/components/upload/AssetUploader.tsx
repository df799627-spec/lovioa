import { useState, useRef, useCallback, useEffect } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import api from '../../api/client';
import type { AssetItem, AssetType } from '../../types';
import { Upload, X, FileImage, FileVideo, FileAudio, File, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';

// ── Helpers ─────────────────────────────────────────────────

const FILE_TYPE_MAP: Record<string, AssetType> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'image/svg+xml': 'image',
  'image/bmp': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
  'video/ogg': 'video',
  'video/quicktime': 'video',
  'video/x-matroska': 'video',
  'audio/mpeg': 'audio',
  'audio/wav': 'audio',
  'audio/ogg': 'audio',
  'audio/flac': 'audio',
  'audio/aac': 'audio',
  'audio/webm': 'audio',
};

const EXT_TO_TYPE: Record<string, AssetType> = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image',
  webp: 'image', svg: 'image', bmp: 'image',
  mp4: 'video', webm: 'video', ogv: 'video', mov: 'video', mkv: 'video',
  mp3: 'audio', wav: 'audio', ogg: 'audio', flac: 'audio', aac: 'audio',
};

function detectAssetType(file: File): AssetType {
  if (file.type && FILE_TYPE_MAP[file.type]) return FILE_TYPE_MAP[file.type];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return EXT_TO_TYPE[ext] || 'document';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const TYPE_ICON: Record<AssetType, React.ReactNode> = {
  image: <FileImage size={24} />,
  video: <FileVideo size={24} />,
  audio: <FileAudio size={24} />,
  '3d': <File size={24} />,
  document: <File size={24} />,
};

const TYPE_LABEL: Record<AssetType, string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  '3d': '3D',
  document: '文档',
};

// ── Category filter options ──────────────────────────────────

const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: '', label: '未分类' },
  { value: 'character', label: '角色' },
  { value: 'scene', label: '场景' },
  { value: 'prop', label: '道具' },
  { value: 'background', label: '背景' },
  { value: 'effect', label: '特效' },
  { value: 'ui', label: 'UI' },
  { value: 'reference', label: '参考' },
];

const TYPE_FILTERS: { value: AssetType | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
];

// ── File preview interface ───────────────────────────────────

interface FileEntry {
  id: string;
  file: File;
  assetType: AssetType;
  previewUrl?: string;
}

interface UploadProgress {
  fileName: string;
  percent: number;
  status: 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

// ── AssetUploader Component ──────────────────────────────────

interface AssetUploaderProps {
  /** Called after uploads complete so the parent can close/hide the uploader */
  onComplete?: () => void;
  /** Extra CSS classes */
  className?: string;
}

export default function AssetUploader({ onComplete, className = '' }: AssetUploaderProps) {
  const project = useProjectStore((s) => s.project);
  const assets = useProjectStore((s) => s.assets);
  const addAsset = useProjectStore((s) => s.addAsset);
  const loadAssets = useProjectStore((s) => s.loadAssets);

  // ── State ──
  const [isDragOver, setIsDragOver] = useState(false);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [uploads, setUploads] = useState<UploadProgress[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [typeFilter, setTypeFilter] = useState<AssetType | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadsRef = useRef<UploadProgress[]>([]);
  const filesRef = useRef<FileEntry[]>([]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  // Cleanup remaining preview URLs on unmount only.
  useEffect(() => {
    return () => {
      filesRef.current.forEach((f) => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
    };
  }, []);

  // ── Drag / Drop handlers ──

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Only set false if we actually left the drop zone (not a child)
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  }, []);

  const addFiles = useCallback((incoming: FileList | File[]) => {
    const newEntries: FileEntry[] = Array.from(incoming)
      .filter((f) => !files.some((existing) => existing.file.name === f.name && existing.file.size === f.size))
      .map((file) => {
        const assetType = detectAssetType(file);
        let previewUrl: string | undefined;
        if (assetType === 'image') {
          previewUrl = URL.createObjectURL(file);
        }
        return {
          id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file,
          assetType,
          previewUrl,
        };
      });
    if (newEntries.length > 0) {
      setFiles((prev) => [...prev, ...newEntries]);
    }
  }, [files]);

  useEffect(() => {
    uploadsRef.current = uploads;
  }, [uploads]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  }, [addFiles]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
    }
    // Reset so the same file can be re-selected
    e.target.value = '';
  }, [addFiles]);

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const entry = prev.find((f) => f.id === id);
      if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  // ── Upload ──

  const handleUpload = useCallback(async () => {
    if (!project || files.length === 0) return;
    setIsUploading(true);

    const progressList: UploadProgress[] = files.map((f) => ({
      fileName: f.file.name,
      percent: 0,
      status: 'uploading' as const,
    }));
    setUploads(progressList);
    uploadsRef.current = progressList;

    let successfulUploads = 0;
    for (let i = 0; i < files.length; i++) {
      const entry = files[i];
      const fd = new FormData();
      fd.append('file', entry.file);
      fd.append('project_id', project.id);
      fd.append('type', entry.assetType);
      fd.append('name', entry.file.name || 'untitled');

      try {
        // Update to ~10% to show we started
        setUploads((prev) =>
          prev.map((u, idx) => (idx === i ? { ...u, percent: 10 } : u)),
        );

        const res = await api.uploadAsset(fd);

        if (res.code === 0 && res.data) {
          const d = res.data;
          const newAsset: AssetItem = {
            id: d.id,
            type: d.type || entry.assetType,
            name: d.name || entry.file.name,
            url: d.url || d.thumbnailUrl || entry.previewUrl || '',
            thumbnailUrl: d.thumbnailUrl,
            width: d.width,
            height: d.height,
            duration: d.duration,
            fileSize: d.fileSize || entry.file.size,
            createdAt: d.createdAt || Date.now(),
            tags: d.tags ? (typeof d.tags === 'string' ? JSON.parse(d.tags) : d.tags) : [],
            category: d.category,
          };
          addAsset(newAsset);
          successfulUploads += 1;

          setUploads((prev) =>
            prev.map((u, idx) => (idx === i ? { ...u, percent: 100, status: 'done' } : u)),
          );
          uploadsRef.current = uploadsRef.current.map((u, idx) =>
            idx === i ? { ...u, percent: 100, status: 'done' } : u,
          );
        } else {
          setUploads((prev) =>
            prev.map((u, idx) =>
              idx === i ? { ...u, status: 'error', errorMessage: res.message || '上传失败' } : u,
            ),
          );
          uploadsRef.current = uploadsRef.current.map((u, idx) =>
            idx === i ? { ...u, status: 'error', errorMessage: res.message || '上传失败' } : u,
          );
        }
      } catch (err) {
        setUploads((prev) =>
          prev.map((u, idx) =>
            idx === i
              ? { ...u, status: 'error', errorMessage: err instanceof Error ? err.message : '网络错误' }
              : u,
          ),
        );
        uploadsRef.current = uploadsRef.current.map((u, idx) =>
          idx === i
            ? { ...u, status: 'error', errorMessage: err instanceof Error ? err.message : '网络错误' }
            : u,
        );
      }
    }

    setIsUploading(false);
    // Refresh assets from backend
    await loadAssets();

    // Clear completed successfully
    const allDone = successfulUploads === files.length && files.length > 0;
    if (allDone) {
      // Clear file list after a brief pause so user can see completion
      setTimeout(() => {
        setFiles([]);
        setUploads([]);
        uploadsRef.current = [];
        onComplete?.();
      }, 1500);
    }
    setIsDragOver(false);
  }, [project, files, addAsset, loadAssets, onComplete]);

  // ── Filtered assets (for display) ──

  const filteredAssets = assets.filter((a) => {
    if (typeFilter !== 'all' && a.type !== typeFilter) return false;
    if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
    return true;
  });

  // ── Render ──

  const hasQueuedFiles = files.length > 0;
  const hasCompletedUploads = uploads.some((u) => u.status === 'done');

  return (
    <div className={`flex flex-col gap-4 ${className}`}>
      {/* ── Drop Zone ── */}
      <div
        className={`asset-uploader-dropzone
          relative border-2 border-dashed rounded-[var(--r-md)] p-8 text-center cursor-pointer
          transition-all duration-200
          ${isDragOver
            ? 'border-[var(--color-canvas-accent)] bg-[var(--color-accent-muted)] scale-[1.02]'
            : 'border-[var(--color-workspace-border)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-workspace-hover)]'
          }
        `}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*"
          className="hidden"
          onChange={handleInputChange}
        />

        <div className="flex flex-col items-center gap-3 pointer-events-none">
          <div className={`p-3 rounded-[var(--r-full)] transition-colors ${
            isDragOver ? 'bg-[var(--color-accent-muted)] text-[var(--color-canvas-accent)]' : 'bg-[var(--color-workspace-hover)] text-[var(--color-workspace-muted)]'
          }`}>
            <Upload size={24} />
          </div>
          <div>
            <p className="text-base text-[var(--color-workspace-secondary)]">
              {isDragOver ? '松开以上传文件' : '拖拽文件到此处，或点击选择'}
            </p>
            <p className="text-xs text-[var(--color-workspace-muted)] mt-1">
              支持 JPG, PNG, GIF, WebP, MP4, WebM, MP3, WAV 等格式
            </p>
          </div>
        </div>

        {isDragOver && (
          <div className="absolute inset-0 rounded-[var(--r-md)] border-2 border-[var(--color-canvas-accent)] pointer-events-none animate-pulse" />
        )}
      </div>

      {/* ── Selected file queue ── */}
      {hasQueuedFiles && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--color-workspace-secondary)] font-medium">
              待上传 ({files.length} 个文件)
            </span>
            {!isUploading && (
              <button
                onClick={() => {
                  files.forEach((f) => { if (f.previewUrl) URL.revokeObjectURL(f.previewUrl); });
                  setFiles([]);
                  setUploads([]);
                }}
                className="text-xs text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)] transition cursor-pointer"
              >
                清空列表
              </button>
            )}
          </div>

          <div className="max-h-48 overflow-y-auto space-y-1.5">
            {files.map((entry) => {
              const upload = uploads.find((_, i) => files.indexOf(entry) === i);
              return (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 p-2 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)]"
                >
                  {/* Icon / preview */}
                  <div className="w-10 h-10 rounded-[var(--r-sm)] overflow-hidden bg-[var(--color-bg-tertiary)] flex items-center justify-center shrink-0">
                    {entry.previewUrl ? (
                      <img src={entry.previewUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[var(--color-workspace-muted)]">
                        {TYPE_ICON[entry.assetType]}
                      </span>
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-[var(--color-workspace-secondary)] truncate">
                      {entry.file.name}
                    </div>
                    <div className="text-xs text-[var(--color-workspace-muted)]">
                      {formatFileSize(entry.file.size)} &middot; {TYPE_LABEL[entry.assetType]}
                    </div>
                  </div>

                  {/* Progress / status / remove */}
                  {upload ? (
                    <div className="flex items-center gap-2 shrink-0">
                      {upload.status === 'uploading' && (
                        <div className="flex items-center gap-1.5">
                          <Loader2 size={14} className="text-[var(--color-canvas-accent)] animate-spin" />
                          <span className="text-xs text-[var(--color-workspace-muted)]">{upload.percent}%</span>
                        </div>
                      )}
                      {upload.status === 'done' && (
                        <CheckCircle size={14} className="text-[var(--color-success)]" />
                      )}
                      {upload.status === 'error' && (
                        <div className="flex items-center gap-1" title={upload.errorMessage}>
                          <AlertCircle size={14} className="text-[var(--color-danger)]" />
                        </div>
                      )}
                    </div>
                  ) : (
                    !isUploading && (
                      <button
                        onClick={() => removeFile(entry.id)}
                        className="text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)] transition cursor-pointer shrink-0"
                      >
                        <X size={14} />
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>

          {/* Upload progress bar */}
          {uploads.some((u) => u.status === 'uploading') && (
            <div className="w-full h-1 bg-[var(--color-workspace-border)] rounded-[var(--r-full)] overflow-hidden">
              <div
                className="h-full bg-[var(--color-canvas-accent)] rounded-[var(--r-full)] transition-all duration-300"
                style={{
                  width: `${Math.round(
                    uploads.reduce((sum, u) => sum + (u.status === 'done' ? 100 : u.percent), 0) /
                      Math.max(uploads.length, 1),
                  )}%`,
                }}
              />
            </div>
          )}

          {/* Upload button */}
          {!isUploading && !hasCompletedUploads && (
            <button
              onClick={handleUpload}
              disabled={!project}
              className="w-full py-2 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Upload size={14} />
              上传 {files.length} 个文件
            </button>
          )}

          {!project && (
            <p className="text-xs text-[var(--color-danger)] text-center">
              请选择项目
            </p>
          )}
        </div>
      )}

      {/* ── Filters ── */}
      {assets.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--color-workspace-secondary)] font-medium">
              已上传资产 ({assets.length})
            </span>
          </div>

          {/* Type filter */}
          <div className="flex gap-1.5 flex-wrap">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => setTypeFilter(f.value)}
                className={`px-2.5 py-1 text-xs rounded-[var(--r-full)] border transition cursor-pointer ${
                  typeFilter === f.value
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)] border-[var(--color-accent)]'
                    : 'bg-transparent text-[var(--color-workspace-muted)] border-[var(--color-workspace-border)] hover:border-[var(--color-workspace-secondary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Category filter */}
          <div className="flex gap-1.5 flex-wrap">
            {CATEGORY_OPTIONS.map((f) => (
              <button
                key={f.value}
                onClick={() => setCategoryFilter(f.value)}
                className={`px-2 py-0.5 text-xs rounded-[var(--r-full)] border transition cursor-pointer ${
                  categoryFilter === f.value
                    ? 'bg-[var(--color-accent)]/80 text-[var(--color-accent-contrast)] border-[var(--color-accent)]'
                    : 'bg-transparent text-[var(--color-workspace-muted)] border-[var(--color-workspace-border)] hover:border-[var(--color-workspace-secondary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Asset grid */}
          {filteredAssets.length === 0 ? (
            <div className="text-xs text-[var(--color-workspace-muted)] text-center py-6">
              没有匹配的资产
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto">
              {filteredAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="group relative rounded-[var(--r-sm)] overflow-hidden border border-[var(--color-workspace-border)] bg-[var(--color-workspace-hover)]"
                >
                  <div className="aspect-square flex items-center justify-center bg-[var(--color-bg-tertiary)]">
                    {asset.thumbnailUrl || (asset.type === 'image' && asset.url) ? (
                      <img
                        src={asset.thumbnailUrl || asset.url}
                        alt={asset.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="text-[var(--color-workspace-muted)] opacity-50">
                        {TYPE_ICON[asset.type]}
                      </span>
                    )}
                  </div>
                  <div className="px-1.5 py-1">
                    <div className="text-xs text-[var(--color-workspace-secondary)] truncate">
                      {asset.name}
                    </div>
                    {asset.fileSize && (
                      <div className="text-xs text-[var(--color-workspace-muted)]">
                        {formatFileSize(asset.fileSize)}
                      </div>
                    )}
                  </div>
                  {/* Type badge */}
                  <div className="absolute top-1 left-1 px-1 py-0.5 bg-[var(--color-media-control-bg)] rounded-[var(--r-sm)] text-xs text-[var(--color-media-text-secondary)]">
                    {TYPE_LABEL[asset.type]}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Upload errors summary ── */}
      {uploads.some((u) => u.status === 'error') && (
        <div className="p-3 rounded-[var(--r-sm)] bg-[var(--color-danger-muted)] border border-[var(--color-danger-muted)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--color-danger)] mb-1">
            <AlertCircle size={14} />
            <span>部分文件上传失败</span>
          </div>
          <ul className="text-xs text-[var(--color-status-danger)] list-disc list-inside space-y-0.5">
            {uploads
              .filter((u) => u.status === 'error')
              .map((u, i) => (
                <li key={i}>
                  {u.fileName}: {u.errorMessage || '未知错误'}
                </li>
              ))}
          </ul>
          <button
            onClick={() => setUploads([])}
            className="mt-2 text-xs text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-secondary)] transition cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}
    </div>
  );
}
