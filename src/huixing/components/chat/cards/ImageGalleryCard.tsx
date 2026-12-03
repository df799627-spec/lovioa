import { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, Check, Image as ImageIcon, X, Download } from 'lucide-react';
import CardShell from './CardShell';

// Types
export interface GalleryImage {
  id: string;
  shotNo: number;
  url: string;
  description?: string;
  duration?: string;
  status: 'generating' | 'ready' | 'confirmed';
  shotId?: string;
  chapterId?: string;
  assetId?: string;
  source?: 'shot' | 'asset';
}

export interface ImageGalleryCardData {
  title: string;
  subtitle?: string;
  images: GalleryImage[];
  status: 'generating' | 'ready' | 'confirmed';
  currentPage: number;
  totalPages: number;
}

interface ImageGalleryCardProps {
  cardId?: string;
  data: ImageGalleryCardData;
  onRegenerateImage?: (imageId: string) => void;
  onRegenerateAll?: () => void;
  onConfirmImage?: (imageId: string) => void;
  onConfirmAll?: () => void;
  onPageChange?: (page: number) => void;
}

// Component
export default function ImageGalleryCard({
  data, onRegenerateImage, onRegenerateAll, onConfirmImage, onConfirmAll, onPageChange,
}: ImageGalleryCardProps) {
  const [previewImage, setPreviewImage] = useState<GalleryImage | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const safeImages = Array.isArray(data.images) ? data.images : [];
  const isGenerating = data.status === 'generating';
  const allConfirmed = safeImages.length > 0 && safeImages.every((img) => img.status === 'confirmed');

  
  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const amount = 240;
      scrollRef.current.scrollBy({ left: direction === 'left' ? -amount : amount, behavior: 'smooth' });
    }
  };

  const downloadImage = useCallback(async (url: string, filename: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objectUrl);
    } catch (e) {
      console.error('Download failed:', e);
    }
  }, []);

  useEffect(() => {
    if (!previewImage) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewImage(null);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const idx = safeImages.findIndex((img) => img.id === previewImage.id);
        const next = e.key === 'ArrowLeft' ? idx - 1 : idx + 1;
        if (next >= 0 && next < safeImages.length) setPreviewImage(safeImages[next]);
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [previewImage, safeImages]);

  const statusBadge = isGenerating ? (
    <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}>生成中</span>
  ) : allConfirmed ? (
    <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-success-muted)', color: 'var(--color-success)' }}>全部确认</span>
  ) : (
    <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}>待确认</span>
  );

  const actions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', flexWrap: 'wrap', width: '100%' }}>
      {!isGenerating && (
        <>
          <button onClick={onRegenerateAll}
            style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)', background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', cursor: 'pointer', transition: 'all 0.15s ease', whiteSpace: 'nowrap' }}>
            <RefreshCw size={14} />重新生成
          </button>
          <button onClick={onConfirmAll}
            style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)', border: 'none', background: 'var(--color-accent)', color: 'var(--color-accent-contrast)', fontSize: 'var(--text-xs)', cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s ease', whiteSpace: 'nowrap' }}>
            <Check size={14} />全部确认
          </button>
        </>
      )}
      {isGenerating && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          正在生成图片...
        </span>
      )}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--spacing-2)', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 'var(--spacing-1)', alignItems: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
          <button onClick={() => onPageChange?.(data.currentPage - 1)} disabled={data.currentPage <= 1}
            aria-label="上一页"
            style={{ width: 24, height: 24, borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)', background: 'transparent', color: data.currentPage <= 1 ? 'var(--color-text-tertiary)' : 'var(--color-text-secondary)', cursor: data.currentPage <= 1 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease', opacity: data.currentPage <= 1 ? 0.5 : 1, padding: 0 }}>
            <ChevronLeft size={14} />
          </button>
          <span>{data.currentPage} / {data.totalPages}</span>
          <button onClick={() => onPageChange?.(data.currentPage + 1)} disabled={data.currentPage >= data.totalPages}
            aria-label="下一页"
            style={{ width: 24, height: 24, borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)', background: 'transparent', color: data.currentPage >= data.totalPages ? 'var(--color-text-tertiary)' : 'var(--color-text-secondary)', cursor: data.currentPage >= data.totalPages ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease', opacity: data.currentPage >= data.totalPages ? 0.5 : 1, padding: 0 }}>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <CardShell
        title={data.title}
        subtitle={data.subtitle}
        icon={<ImageIcon size={16} />}
        statusBadge={statusBadge}
        actions={actions}
        headerExtra={
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
            {safeImages.filter((i) => i.status === 'ready' || i.status === 'confirmed').length}/{safeImages.length}
          </span>
        }
      >
        {/* Gallery */}
        <div style={{ position: 'relative', padding: 'var(--spacing-3) 0' }}>
          <button onClick={() => scroll('left')} aria-label="向左滚动"
            style={{ position: 'absolute', left: 4, top: '50%', transform: 'translateY(-50%)', zIndex: 2, width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--color-border-default)', background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease' }}>
            <ChevronLeft size={16} />
          </button>
          <button onClick={() => scroll('right')} aria-label="向右滚动"
            style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)', zIndex: 2, width: 28, height: 28, borderRadius: '50%', border: '1px solid var(--color-border-default)', background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease' }}>
            <ChevronRight size={16} />
          </button>

          <div ref={scrollRef} style={{ display: 'flex', gap: 'var(--spacing-3)', overflow: 'auto', padding: '0 var(--spacing-4)', scrollBehavior: 'smooth', scrollbarWidth: 'none' }}>
            {safeImages.map((img) => (
              <div key={img.id}
                style={{ flexShrink: 0, width: 180, borderRadius: 'var(--r-md)', overflow: 'hidden', border: '1px solid var(--color-border-subtle)', background: 'var(--color-workspace-canvas)', cursor: 'pointer', transition: 'all 0.2s ease', opacity: img.status === 'generating' ? 0.5 : 1 }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--color-border-strong)'; e.currentTarget.style.transform = 'translateY(-1px)'; const footer = e.currentTarget.querySelector('.gallery-img-actions') as HTMLElement | null; if (footer) footer.style.opacity = '1'; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--color-border-subtle)'; e.currentTarget.style.transform = 'none'; const footer = e.currentTarget.querySelector('.gallery-img-actions') as HTMLElement | null; if (footer) footer.style.opacity = '0'; }}
              >
                <div style={{ width: '100%', height: 130, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', background: 'var(--color-workspace-canvas)' }}
                  onClick={() => img.status !== 'generating' && setPreviewImage(img)}>
                  {img.status === 'generating' ? (
                    <RefreshCw size={24} color="var(--color-text-secondary)" />
                  ) : img.url ? (
                    <img src={img.url} alt={img.description || `镜${img.shotNo}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <ImageIcon size={28} color="var(--color-text-tertiary)" />
                  )}
                  <span style={{ position: 'absolute', top: 6, left: 6, padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-media-overlay-medium)', fontSize: 'var(--text-xs)', color: 'var(--color-media-text-primary)' }}>
                    #{img.shotNo}
                  </span>
                  {img.source === 'asset' && (
                    <span style={{ position: 'absolute', bottom: 6, left: 6, padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-accent-muted)', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>素材</span>
                  )}
                  {img.status === 'confirmed' && (
                    <span style={{ position: 'absolute', top: 6, right: 6, width: 18, height: 18, borderRadius: 'var(--r-sm)', background: 'var(--color-success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Check size={12} color="var(--color-on-solid)" />
                    </span>
                  )}
                </div>
                <div className="gallery-img-footer" style={{ padding: 'var(--spacing-2)' }}>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-1)', lineHeight: 1.6 }}>
                    镜{img.shotNo} {img.duration ? `- ${img.duration}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--spacing-1)', opacity: 0, transition: 'opacity 0.15s ease' }} className="gallery-img-actions">
                    {img.status !== 'generating' && (
                      <>
                        <button onClick={() => onRegenerateImage?.(img.id)} disabled={!img.shotId} title="重新生成" aria-label="重新生成图片"
                          style={{ width: 20, height: 20, borderRadius: 'var(--r-sm)', border: 'none', background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)', cursor: img.shotId ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease', padding: 0, opacity: img.shotId ? 1 : 0.4 }}>
                          <RefreshCw size={12} />
                        </button>
                        <button onClick={() => onConfirmImage?.(img.id)} disabled={!img.shotId} title="确认" aria-label="确认图片"
                          style={{ width: 20, height: 20, borderRadius: 'var(--r-sm)', border: 'none', background: 'var(--color-accent)', color: 'var(--color-accent-contrast)', cursor: img.shotId ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s ease', padding: 0, opacity: img.shotId ? 1 : 0.4 }}>
                          <Check size={12} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardShell>

      {/* Fullscreen Preview Modal */}
      {previewImage && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 100, display: 'flex',
            alignItems: 'center', justifyContent: 'center',
            background: 'var(--color-media-overlay-heavy)', backdropFilter: 'blur(8px)',
            animation: 'card-slide-up 0.25s ease',
          }}
          onClick={() => setPreviewImage(null)}
        >
          <div style={{ position: 'relative', maxWidth: '90vw', maxHeight: '90vh' }}
            onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setPreviewImage(null)}
              style={{ position: 'absolute', top: -40, right: 0, background: 'none', border: 'none', color: 'var(--color-text-primary)', cursor: 'pointer', padding: 0 }}>
              <X size={24} />
            </button>
            {previewImage.url && (
              <img src={previewImage.url} alt={previewImage.description || ''}
                style={{ maxWidth: '100%', maxHeight: '85vh', borderRadius: 'var(--r-lg)', objectFit: 'contain', boxShadow: 'var(--shadow-sm)' }} />
            )}
            {previewImage.url && (
              <button onClick={(e) => { e.stopPropagation(); downloadImage(previewImage.url, `shot_${previewImage.shotNo}.png`); }}
                style={{ position: 'absolute', bottom: 60, right: 0, width: 36, height: 36, borderRadius: 'var(--r-md)', border: '1px solid var(--color-border-default)', background: 'var(--color-media-control-bg)', color: 'var(--color-media-text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                title="下载图片" aria-label="下载图片">
                <Download size={16} />
              </button>
            )}
            <div style={{ textAlign: 'center', marginTop: 'var(--spacing-3)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6 }}>
              镜{previewImage.shotNo} {previewImage.description ? `- ${previewImage.description}` : ''}{previewImage.duration ? ` - ${previewImage.duration}` : ''}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
