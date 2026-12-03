import { useEffect, useCallback, useRef, useState } from 'react';

interface SlideshowItem {
  id: string;
  imageUrl: string;
  title: string;
  description: string;
  chapterTitle: string;
  shotIndex: number;
  globalIndex: number;
  status: string;
  nodeId: string;
}

interface FullscreenSlideshowProps {
  items: SlideshowItem[];
  currentIndex: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
  onViewDetails?: (item: SlideshowItem) => void;
}

export default function FullscreenSlideshow({
  items,
  currentIndex,
  onClose,
  onNavigate,
  onViewDetails,
}: FullscreenSlideshowProps) {
  const total = items.length;
  const currentItem = items[currentIndex];
  const [imageLoaded, setImageLoaded] = useState(false);
  const touchStartXRef = useRef(0);
  const imageRef = useRef<HTMLImageElement>(null);

  const goTo = useCallback((index: number) => {
    setImageLoaded(false);
    onNavigate(index);
  }, [onNavigate]);

  const goPrev = useCallback(() => {
    goTo((currentIndex - 1 + total) % total);
  }, [currentIndex, total, goTo]);

  const goNext = useCallback(() => {
    goTo((currentIndex + 1) % total);
  }, [currentIndex, total, goTo]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'Home') {
        goTo(0);
      } else if (e.key === 'End') {
        goTo(total - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, goPrev, goNext, goTo, total]);

  // Mouse wheel navigation
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaX > 20) {
        goNext();
      } else if (e.deltaX < -20) {
        goPrev();
      }
    };
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleWheel);
  }, [goNext, goPrev]);

  // Touch swipe support
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      touchStartXRef.current = e.touches[0].clientX;
    };
    const handleTouchEnd = (e: TouchEvent) => {
      const diff = touchStartXRef.current - e.changedTouches[0].clientX;
      if (Math.abs(diff) > 50) {
        if (diff > 0) goNext();
        else goPrev();
      }
    };
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [goNext, goPrev]);

  // Lock body scroll
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  if (!currentItem) return null;

  const imageUrl = currentItem.imageUrl;

  return (
    <div
      className="slideshow-overlay"
      onClick={onClose}
    >
      {/* Close button */}
      <button
        type="button"
        onClick={onClose}
        className="slideshow-btn slideshow-btn-close absolute top-6 right-6"
        aria-label="关闭"
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 stroke-current fill-none stroke-2">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      {/* Previous button */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); goPrev(); }}
        className="slideshow-nav-btn slideshow-nav-btn-left"
        aria-label="上一张"
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 stroke-current fill-none stroke-2">
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>

      {/* Next button */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); goNext(); }}
        className="slideshow-nav-btn slideshow-nav-btn-right"
        aria-label="下一张"
      >
        <svg viewBox="0 0 24 24" className="w-6 h-6 stroke-current fill-none stroke-2">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>

      {/* Image area */}
      <div
        className="slideshow-image-area"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`slideshow-image-wrapper ${imageLoaded ? 'loaded' : ''}`}>
          <img
            ref={imageRef}
            key={currentIndex}
            src={imageUrl}
            alt={currentItem.title}
            className={`slideshow-image ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
            onLoad={() => setImageLoaded(true)}
            draggable={false}
          />
          {/* Loading indicator */}
          {!imageLoaded && (
            <div className="slideshow-loading-spinner" />
          )}
        </div>
      </div>

      {/* Bottom info bar */}
      <div
        className="slideshow-info-bar"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="slideshow-info-left">
          <span className="slideshow-counter">
            {currentIndex + 1} / {total}
          </span>
          <span className="slideshow-title">{currentItem.title}</span>
          {currentItem.description && (
            <span className="slideshow-description">{currentItem.description}</span>
          )}
        </div>
        <div className="slideshow-info-right">
          {onViewDetails && (
            <button
              type="button"
              onClick={() => onViewDetails(currentItem)}
              className="slideshow-detail-btn"
            >
              查看详情
            </button>
          )}
        </div>
      </div>

      {/* Keyboard hint */}
      <div className="slideshow-hint">
        ESC 关闭 / 方向键翻页 / 滚轮切换
      </div>
    </div>
  );
}
