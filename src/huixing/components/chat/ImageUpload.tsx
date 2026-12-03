import { useState, useRef, useCallback, useEffect } from 'react';
import { Image, X, Upload } from 'lucide-react';
import { useToast } from '../Toast';

// ── Types ─────────────────────────────────────────────────────

export interface ImageUploadProps {
  /** Callback when files are selected (via drag, paste, or click) */
  onUpload: (files: File[]) => void;
  /** Disable drag/drop/paste handling */
  disabled?: boolean;
  /** The wrapped content (typically the input area) */
  children: React.ReactNode;
}

interface ImagePreview {
  id: string;
  file: File;
  url: string;
}

// ── Supported image types ─────────────────────────────────────

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'];
const ACCEPTED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

function isImageFile(file: File): boolean {
  if (ACCEPTED_IMAGE_TYPES.includes(file.type)) return true;
  const ext = '.' + file.name.split('.').pop()?.toLowerCase();
  return ACCEPTED_EXTENSIONS.includes(ext);
}

function isFileTooLarge(file: File): boolean {
  return file.size > MAX_FILE_SIZE;
}

// ── ImageUpload Component ─────────────────────────────────────

export default function ImageUpload({ onUpload, disabled = false, children }: ImageUploadProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [previews, setPreviews] = useState<ImagePreview[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const previewsRef = useRef<ImagePreview[]>([]);
  const toast = useToast();

  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);

  // Cleanup remaining preview URLs on unmount only.
  useEffect(() => {
    return () => {
      previewsRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  // ── Create previews from files ─────────────────────────────

  const addPreviews = useCallback((files: File[]) => {
    const imageFiles = files.filter(isImageFile);
    if (imageFiles.length === 0) return;

    // 过滤超大文件并提示
    const oversized = imageFiles.filter(isFileTooLarge);
    const validFiles = imageFiles.filter((f) => !isFileTooLarge(f));
    if (oversized.length > 0) {
      toast.warning(`以下图片超过 10MB 限制，已跳过：${oversized.map((f) => `${f.name} (${(f.size / 1024 / 1024).toFixed(1)}MB)`).join('、')}`);
    }
    if (validFiles.length === 0) return;

    const newPreviews: ImagePreview[] = validFiles.map((file) => ({
      id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      url: URL.createObjectURL(file),
    }));

    setPreviews((prev) => [...prev, ...newPreviews]);
  }, [toast]);

  // ── Remove a preview ───────────────────────────────────────

  const removePreview = useCallback((id: string) => {
    setPreviews((prev) => {
      const preview = prev.find((p) => p.id === id);
      if (preview) URL.revokeObjectURL(preview.url);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  // ── Confirm upload (send files to parent) ──────────────────

  const confirmUpload = useCallback(() => {
    if (previews.length === 0) return;
    const files = previews.map((p) => p.file);
    onUpload(files);
    // Clear previews after upload
    previews.forEach((p) => URL.revokeObjectURL(p.url));
    setPreviews([]);
  }, [previews, onUpload]);

  // ── Drag & Drop handlers ───────────────────────────────────

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, [disabled]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, [disabled]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    // Only set false if we left the container (not a child)
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  }, [disabled]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      addPreviews(files);
    }
  }, [disabled, addPreviews]);

  // ── Paste handler (Ctrl+V / Cmd+V) ─────────────────────────

  useEffect(() => {
    if (disabled) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const files: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && isImageFile(item.getAsFile() as File)) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }

      if (files.length > 0) {
        e.preventDefault();
        addPreviews(files);
      }
    };

    // Listen on the container or document
    const container = containerRef.current;
    if (container) {
      container.addEventListener('paste', handlePaste);
      return () => container.removeEventListener('paste', handlePaste);
    }
  }, [disabled, addPreviews]);

  // ── Render ─────────────────────────────────────────────────

  const hasPreviews = previews.length > 0;

  return (
    <div
      ref={containerRef}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative"
      tabIndex={0}
    >
      {children}

      {/* Drag overlay */}
      {isDragOver && (
        <div
          className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[var(--r-md)] border-2 border-dashed border-[var(--color-media-border-strong)] pointer-events-none"
          style={{ backgroundColor: 'var(--color-overlay)' }}
        >
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="p-4 rounded-[var(--r-full)] bg-[var(--color-media-control-bg-strong)]">
              <Image size={24} className="text-[var(--color-media-text-primary)]" />
            </div>
            <div className="text-base text-[var(--color-media-text-primary)] font-medium">
              拖拽图片到此处上传
            </div>
            <div className="text-xs text-[var(--color-workspace-muted)]">
              支持 PNG, JPG, GIF, WebP
            </div>
          </div>
        </div>
      )}

      {/* Preview thumbnails area */}
      {hasPreviews && (
        <div className="mt-2 mb-1">
          <div className="flex items-center gap-1 mb-1.5">
            <span className="text-xs text-[var(--color-workspace-muted)]">
              待上传图片 ({previews.length})
            </span>
            <button
              type="button"
              onClick={() => {
                previews.forEach((p) => URL.revokeObjectURL(p.url));
                setPreviews([]);
              }}
              className="text-xs text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)] transition cursor-pointer ml-auto"
            >
              清空
            </button>
          </div>

          {/* Horizontal scroll thumbnails */}
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-[var(--color-workspace-border)] scrollbar-track-transparent">
            {previews.map((preview) => (
              <div
                key={preview.id}
                className="relative shrink-0 group"
              >
                <div className="w-16 h-16 rounded-[var(--r-sm)] overflow-hidden border border-[var(--color-workspace-border)] bg-[var(--color-workspace-hover)]">
                  <img
                    src={preview.url}
                    alt={preview.file.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                {/* Remove button */}
                <button
                  type="button"
                  onClick={() => removePreview(preview.id)}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-[var(--r-full)] bg-[var(--color-danger)] text-[var(--color-danger-contrast)] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer hover:bg-[var(--color-action-danger)]"
                  title="移除图片"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>

          {/* Upload confirm button */}
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={confirmUpload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] transition cursor-pointer"
            >
              <Upload size={12} />
              上传 {previews.length} 张图片
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
