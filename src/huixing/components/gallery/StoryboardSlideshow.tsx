import { useState, useCallback, useEffect, useRef } from 'react';
import { Play, Pause, X, ChevronLeft, ChevronRight, SkipBack, SkipForward } from 'lucide-react';
import type { StoryboardRow } from '../chat/panels/StoryboardPanel';

interface StoryboardSlideshowProps {
  rows: StoryboardRow[];
  title?: string;
  onClose: () => void;
}

export default function StoryboardSlideshow({ rows, title, onClose }: StoryboardSlideshowProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const currentRow = rows[currentIndex];
  const totalRows = rows.length;

  const goTo = useCallback((index: number) => {
    setCurrentIndex(Math.max(0, Math.min(index, totalRows - 1)));
  }, [totalRows]);

  const goNext = useCallback(() => {
    if (currentIndex < totalRows - 1) {
      goTo(currentIndex + 1);
    } else if (playing) {
      setPlaying(false);
    }
  }, [currentIndex, totalRows, goTo, playing]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) goTo(currentIndex - 1);
  }, [currentIndex, goTo]);

  // Auto-play timer
  useEffect(() => {
    if (playing) {
      const durationSeconds = Number.parseFloat(String(currentRow?.duration ?? 3).replace(/[^\d.]/g, '')) || 3;
      const duration = Math.max(2, durationSeconds) * 1000;
      timerRef.current = setTimeout(() => {
        goNext();
      }, duration);
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [playing, currentIndex, currentRow?.duration, goNext]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { goNext(); return; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { goPrev(); return; }
      if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p); return; }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goNext, goPrev, onClose]);

  if (!currentRow) return null;

  return (
    <div
      className="storyboard-slideshow-overlay fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-media-overlay-strong)] backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="storyboard-slideshow-shell relative w-full max-w-5xl mx-4 flex flex-col" style={{ maxHeight: '90vh' }}>
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-[var(--color-media-text-primary)]">
              {title || '分镜预览'}
            </h2>
            <span className="text-xs text-[var(--color-workspace-secondary)]">
              {currentIndex + 1} / {totalRows}
            </span>
          </div>
          <button onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer">
            <X size={20} />
          </button>
        </div>

        {/* Main content */}
        <div className="flex-1 flex gap-6 min-h-0">
          {/* Image area */}
          <div className="flex-1 bg-[var(--color-bg-secondary)] border border-[var(--color-border-default)] rounded-[var(--r-md)] flex items-center justify-center overflow-hidden relative"
            style={{ minHeight: 400 }}>
            {currentRow.imageUrl ? (
              <img src={currentRow.imageUrl} alt={currentRow.description}
                className="max-w-full max-h-full object-contain" />
            ) : (
              <div className="flex flex-col items-center gap-3 text-[var(--color-text-muted)]">
                <Play size={24} />
                <span className="text-base">暂无图片</span>
              </div>
            )}
            {/* Shot number badge */}
            <div className="absolute top-3 left-3 px-2 py-1 rounded-[var(--r-sm)] bg-[var(--color-media-overlay)] text-[var(--color-media-text-secondary)] text-xs">
              镜号 {currentRow.shotNo}
            </div>
          </div>

          {/* Info panel */}
          <div className="w-72 shrink-0 bg-[var(--color-bg-secondary)] border border-[var(--color-border-default)] rounded-[var(--r-md)] p-4 flex flex-col gap-3 overflow-y-auto">
            <div>
              <div className="text-xs text-[var(--color-accent)] font-medium mb-1">画面描述</div>
              <div className="text-base text-[var(--color-text-primary)] leading-relaxed">{currentRow.description}</div>
            </div>
            {currentRow.dialogue && (
              <div>
                <div className="text-xs text-[var(--color-accent)] font-medium mb-1">台词</div>
                <div className="text-base text-[var(--color-text-primary)]">{currentRow.dialogue}</div>
              </div>
            )}
            {currentRow.narration && (
              <div>
                <div className="text-xs text-[var(--color-accent)] font-medium mb-1">旁白</div>
                <div className="text-base text-[var(--color-text-primary)]">{currentRow.narration}</div>
              </div>
            )}
            {currentRow.camera && (
              <div>
                <div className="text-xs text-[var(--color-accent)] font-medium mb-1">景别/运镜</div>
                <div className="text-base text-[var(--color-text-primary)]">{currentRow.camera}</div>
              </div>
            )}
            {currentRow.characters && (
              <div>
                <div className="text-xs text-[var(--color-accent)] font-medium mb-1">角色</div>
                <div className="text-base text-[var(--color-text-primary)]">{currentRow.characters}</div>
              </div>
            )}
            <div className="flex gap-2 text-xs text-[var(--color-workspace-secondary)] mt-auto">
              <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--color-bg-tertiary)]">{currentRow.duration || '3s'}</span>
              {currentRow.resolution && (
                <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--color-bg-tertiary)]">{currentRow.resolution}</span>
              )}
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-center gap-3 mt-4">
          <button onClick={() => goTo(0)} disabled={totalRows <= 1}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">
            <SkipBack size={14} />
          </button>
          <button onClick={goPrev} disabled={currentIndex === 0}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">
            <ChevronLeft size={20} />
          </button>
          <button onClick={() => setPlaying((p) => !p)}
            className="w-10 h-10 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] transition cursor-pointer">
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button onClick={goNext} disabled={currentIndex === totalRows - 1}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">
            <ChevronRight size={20} />
          </button>
          <button onClick={() => goTo(totalRows - 1)} disabled={totalRows <= 1}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] text-[var(--color-media-text-secondary)] hover:text-[var(--color-media-text-primary)] hover:bg-[var(--color-media-control-bg-hover)] transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">
            <SkipForward size={14} />
          </button>
          <span className="text-xs text-[var(--color-workspace-secondary)] ml-2">
            {playing ? '自动播放中' : '暂停'}
          </span>
        </div>

        {/* Progress bar */}
        <div className="flex gap-1 mt-3 px-2">
          {rows.map((_, idx) => (
            <button key={idx} onClick={() => goTo(idx)}
              style={{
                flex: 1, height: 3, borderRadius: 'var(--r-sm)', border: 'none', cursor: 'pointer',
                background: idx === currentIndex ? 'var(--color-accent)' : 'var(--color-border-default)',
                transition: 'all 0.2s',
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
