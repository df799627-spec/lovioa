import React from 'react';

// ── Types ────────────────────────────────────────────────────────────────────

export interface StreamingSkeletonData {
  type: 'text' | 'table' | 'image' | 'video' | 'voiceover';
  estimatedSize?: 'small' | 'medium' | 'large';
}

interface StreamingSkeletonProps {
  data: StreamingSkeletonData;
  streaming: boolean;
}

// ── Animation keyframes (injected once) ──────────────────────────────────────

const STYLE_ID = 'streaming-skeleton-shimmer-style';

function injectShimmerStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    /* Enter animation: slide-up 0.25s ease */
    @keyframes slideUp {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    /* Use the shared skeleton surface and highlight tokens. */
    @keyframes skeleton-shimmer {
      0%   { background-position: -400px 0; }
      100% { background-position:  400px 0; }
    }
  `;
  document.head.appendChild(style);
}

// ── Shared token-backed skeleton colors ──

const BASE_COLOR = 'var(--color-bg-secondary)';
const HIGHLIGHT  = 'var(--color-accent-muted)';

const shimmerGradient: React.CSSProperties = {
  backgroundImage: `linear-gradient(90deg, ${BASE_COLOR} 25%, ${HIGHLIGHT} 50%, ${BASE_COLOR} 75%)`,
  backgroundSize: '800px 100%',
  animation: 'skeleton-shimmer 2s ease-in-out infinite',
};

const sizeMap: Record<string, { height: number; width: number | string }> = {
  small:  { height: 80,  width: '100%' },
  medium: { height: 160, width: '100%' },
  large:  { height: 280, width: '100%' },
};

// ── Sub-skeletons ────────────────────────────────────────────────────────────

function TextSkeleton({ estimatedSize }: { estimatedSize?: string }) {
  const lineCount = estimatedSize === 'small' ? 2 : estimatedSize === 'large' ? 5 : 3;
  const widths = ['100%', '85%', '70%', '90%', '60%'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
      {Array.from({ length: lineCount }).map((_, i) => (
        <div
          key={i}
          style={{
            ...shimmerGradient,
            height: 12,
            width: widths[i % widths.length],
            borderRadius: 'var(--r-sm)',
            /* Keep the base surface token explicit for the fallback paint. */
            backgroundColor: BASE_COLOR,
          }}
        />
      ))}
    </div>
  );
}

function TableSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0, borderRadius: 'var(--r-sm)', overflow: 'hidden' }}>
      {/* Header */}
      <div
        style={{
          ...shimmerGradient,
          height: 28,
          width: '100%',
          /* Keep the shared highlight token explicit for the fallback paint. */
          backgroundColor: 'var(--color-accent-muted)',
        }}
      />
      {/* Rows */}
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          style={{
            ...shimmerGradient,
            height: 24,
            width: '100%',
            backgroundColor: i % 2 === 0 ? 'var(--color-accent-muted)' : 'transparent',
          }}
        />
      ))}
    </div>
  );
}

function ImageSkeleton({ estimatedSize }: { estimatedSize?: string }) {
  const size = sizeMap[estimatedSize ?? 'medium'] ?? sizeMap.medium;

  return (
    <div
      style={{
        ...size,
        borderRadius: 'var(--r-lg)',
        /* Keep the base surface token explicit for the fallback paint. */
        backgroundColor: BASE_COLOR,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Shimmer overlay */}
      <div
        style={{
          ...shimmerGradient,
          position: 'absolute',
          inset: 0,
          borderRadius: 'var(--r-lg)',
        }}
      />
      {/* Image icon hint */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: 32,
          height: 32,
          borderRadius: 'var(--r-md)',
          /* Keep the shared highlight token explicit for the fallback paint. */
          background: 'var(--color-accent-muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      </div>
    </div>
  );
}

function VideoSkeleton({ estimatedSize }: { estimatedSize?: string }) {
  const size = sizeMap[estimatedSize ?? 'medium'] ?? sizeMap.medium;

  return (
    <div
      style={{
        ...size,
        borderRadius: 'var(--r-lg)',
        /* Keep the base surface token explicit for the fallback paint. */
        backgroundColor: BASE_COLOR,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Shimmer overlay */}
      <div
        style={{
          ...shimmerGradient,
          position: 'absolute',
          inset: 0,
          borderRadius: 'var(--r-lg)',
        }}
      />
      {/* Play icon */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: 40,
          height: 40,
          borderRadius: '50%',
          /* Keep the shared highlight token explicit for the fallback paint. */
          background: 'var(--color-accent-muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--color-text-muted)">
          <polygon points="5 3 19 12 5 21 5 3" />
        </svg>
      </div>
    </div>
  );
}

function VoiceoverSkeleton() {
  const widths = ['100%', '75%', '55%'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
      {widths.map((w, i) => (
        <div
          key={i}
          style={{
            ...shimmerGradient,
            height: 10,
            width: w,
            borderRadius: 'var(--r-sm)',
        /* Keep the base surface token explicit for the fallback paint. */
            backgroundColor: BASE_COLOR,
          }}
        />
      ))}
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

function StreamingSkeleton({ data, streaming }: StreamingSkeletonProps) {
  // Inject the keyframe style on first render
  React.useEffect(() => {
    injectShimmerStyle();
  }, []);

  if (!streaming) return null;

  const { type, estimatedSize } = data;

  /* Card surface, border, radius, and elevation all come from shared tokens. */
  const containerStyle: React.CSSProperties = {
    padding: 'var(--spacing-3)',
    borderRadius: 'var(--r-lg)',
    backgroundColor: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-subtle)',
    boxShadow: 'var(--shadow-sm)',
    /* Enter animation: slide-up 0.25s ease */
    animation: 'slideUp 0.25s ease',
  };

  let content: React.ReactNode;

  switch (type) {
    case 'text':
      content = <TextSkeleton estimatedSize={estimatedSize} />;
      break;
    case 'table':
      content = <TableSkeleton />;
      break;
    case 'image':
      content = <ImageSkeleton estimatedSize={estimatedSize} />;
      break;
    case 'video':
      content = <VideoSkeleton estimatedSize={estimatedSize} />;
      break;
    case 'voiceover':
      content = <VoiceoverSkeleton />;
      break;
    default:
      content = <TextSkeleton estimatedSize={estimatedSize} />;
  }

  return <div style={containerStyle}>{content}</div>;
}

export default StreamingSkeleton;
