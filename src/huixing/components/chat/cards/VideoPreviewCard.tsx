import React, { useState, useRef, useCallback } from 'react';
import { Play, Download, RefreshCw, Check, Video, Maximize } from 'lucide-react';
import CardShell from './CardShell';

export interface VideoPreviewData {
  title: string;
  subtitle?: string;
  videoUrl: string;
  thumbnailUrl?: string;
  duration: number;
  width: number;
  height: number;
  status: 'generating' | 'ready' | 'confirmed';
  projectId?: string;
  generationId?: string;
}

interface VideoPreviewCardProps {
  data: VideoPreviewData;
  onDownload?: () => void;
  onRegenerate?: () => void;
  onConfirm?: () => void;
}

const formatDuration = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

const statusConfig: Record<VideoPreviewData['status'], { label: string; color: string; bg: string }> = {
  generating: { label: '生成中', color: 'var(--color-text-secondary)', bg: 'var(--color-border-subtle)' },
  ready: { label: '就绪', color: 'var(--color-success)', bg: 'var(--color-success-muted)' },
  confirmed: { label: '已确认', color: 'var(--color-success)', bg: 'var(--color-success-muted)' },
};

const VideoPreviewCard: React.FC<VideoPreviewCardProps> = ({ data, onDownload, onRegenerate, onConfirm }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const isGenerating = data.status === 'generating';
  const hasVideo = Boolean(data.videoUrl);

  const handleVideoClick = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) { video.play(); setIsPlaying(true); }
    else { video.pause(); setIsPlaying(false); }
  }, []);

  const handleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else container.requestFullscreen();
  }, []);

  const actions = !isGenerating ? (
    <div style={{ display: 'flex', gap: 'var(--spacing-2)', width: '100%' }}>
      <button onClick={onDownload} disabled={!onDownload || !hasVideo}
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-secondary)', backgroundColor: 'transparent', border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--r-sm)', cursor: onDownload && hasVideo ? 'pointer' : 'default', opacity: onDownload && hasVideo ? 1 : 0.5, transition: 'all 0.15s ease', outline: 'none' }}>
        <Download size={14} />下载
      </button>
      <button onClick={onRegenerate} disabled={!onRegenerate}
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-secondary)', backgroundColor: 'transparent', border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--r-sm)', cursor: onRegenerate ? 'pointer' : 'default', opacity: onRegenerate ? 1 : 0.5, transition: 'all 0.15s ease', outline: 'none' }}>
        <RefreshCw size={14} />重新生成
      </button>
      <button onClick={onConfirm} disabled={!onConfirm || data.status === 'generating'}
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-3)', fontSize: 'var(--text-base)', fontWeight: 500, color: data.status === 'confirmed' ? 'var(--color-success)' : 'var(--color-bg-primary)', backgroundColor: data.status === 'confirmed' ? 'var(--color-success-muted)' : 'var(--color-accent)', border: 'none', borderRadius: 'var(--r-sm)', cursor: onConfirm && data.status !== 'generating' ? 'pointer' : 'default', opacity: onConfirm ? 1 : 0.5, transition: 'all 0.15s ease', outline: 'none' }}>
        <Check size={14} />{data.status === 'confirmed' ? '已确认' : '确认'}
      </button>
    </div>
  ) : undefined;

  const statusBadge = (
    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: statusConfig[data.status].color, backgroundColor: statusConfig[data.status].bg, padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
      {data.status === 'confirmed' && <Check size={12} />}
      {statusConfig[data.status].label}
    </span>
  );

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={<Video size={16} />}
      statusBadge={statusBadge}
      actions={actions}
    >
      {/* Video Player Area */}
      <div>
        {isGenerating ? (
          <div style={{
            position: 'relative', width: '100%', aspectRatio: `${data.width} / ${data.height}`,
            backgroundColor: 'var(--color-workspace-canvas)', borderRadius: 'var(--r-md)', overflow: 'hidden',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-3)',
          }}>
            <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: '20%', left: '10%', right: '10%', height: '12px',
                backgroundColor: 'var(--color-accent-muted)', borderRadius: 'var(--r-sm)', animation: 'videoPreviewPulse 1.5s ease-in-out infinite' }} />
              <div style={{ position: 'absolute', top: '38%', left: '10%', right: '30%', height: '12px',
                backgroundColor: 'var(--color-accent-muted)', borderRadius: 'var(--r-sm)', animation: 'videoPreviewPulse 1.5s ease-in-out 0.3s infinite' }} />
              <div style={{ position: 'absolute', top: '56%', left: '10%', right: '50%', height: '12px',
                backgroundColor: 'var(--color-accent-muted)', borderRadius: 'var(--r-sm)', animation: 'videoPreviewPulse 1.5s ease-in-out 0.6s infinite' }} />
            </div>
            <Video size={24} color="var(--color-text-secondary)" style={{ opacity: 0.5, position: 'relative', zIndex: 1 }} />
            <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', fontWeight: 500, position: 'relative', zIndex: 1 }}>
              生成中...
            </span>
          </div>
        ) : hasVideo ? (
          <div ref={containerRef} style={{
            position: 'relative', width: '100%', aspectRatio: `${data.width} / ${data.height}`,
            backgroundColor: 'var(--color-workspace-canvas)', borderRadius: 'var(--r-md)', overflow: 'hidden',
          }}>
            <video ref={videoRef} src={data.videoUrl} poster={data.thumbnailUrl}
              onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)}
              onClick={handleVideoClick}
              style={{ width: '100%', height: '100%', objectFit: 'contain', cursor: 'pointer', display: 'block' }}
              playsInline preload="metadata">
              <source src={data.videoUrl} />
            </video>
            {!isPlaying && (
              <div onClick={handleVideoClick} style={{
                position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
                justifyContent: 'center', cursor: 'pointer', background: 'var(--color-overlay-soft)',
                transition: 'background 0.15s ease',
              }}>
                <div style={{
                  width: '48px', height: '48px', borderRadius: '50%', background: 'var(--color-media-control-bg)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  border: '1.5px solid var(--color-accent-border)',
                }}>
                  <Play size={20} color="var(--color-accent)" fill="var(--color-accent)" style={{ marginLeft: '2px' }} />
                </div>
              </div>
            )}
            <button aria-label="全屏播放" onClick={handleFullscreen} style={{
              position: 'absolute', top: '8px', right: '8px', width: '32px', height: '32px',
              borderRadius: 'var(--r-sm)', backgroundColor: 'var(--color-media-overlay-medium)', border: 'none', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              opacity: isPlaying ? 0.6 : 0, transition: 'opacity 0.15s ease', zIndex: 2,
            }}>
              <Maximize size={16} color="var(--color-accent)" />
            </button>
          </div>
        ) : (
          <div style={{
            position: 'relative', width: '100%', aspectRatio: `${data.width} / ${data.height}`,
            background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-md)', overflow: 'hidden',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'var(--spacing-6)',
            border: '1px solid var(--color-accent-muted)',
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--spacing-3)', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
              <div style={{ width: '72px', height: '72px', borderRadius: 'var(--r-full)', background: 'var(--color-border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--color-border-default)' }}>
                <Play size={24} color="var(--color-text-secondary)" fill="var(--color-text-secondary)" style={{ marginLeft: '2px' }} />
              </div>
              <div>
                <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-text-primary)' }}>视频预览待生成</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 'var(--spacing-1)', lineHeight: 1.6 }}>
                  点击「重新生成」继续生成视频预览
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Info Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', flexWrap: 'wrap', marginTop: 'var(--spacing-2)' }}>
        <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
          {formatDuration(data.duration)}
        </span>
        <span style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
          {data.width} x {data.height}
        </span>
      </div>

      <style>{`
        @keyframes videoPreviewPulse { 0%,100% { opacity: 0.4; } 50% { opacity: 1; } }
      `}</style>
    </CardShell>
  );
};

export default VideoPreviewCard;
