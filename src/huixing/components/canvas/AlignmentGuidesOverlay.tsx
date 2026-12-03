import React from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import type { AlignmentGuide } from '../../types';

const GUIDE_OPACITY = 0.7;
const GUIDE_WIDTH = 1;

/**
 * Renders thin cyan/blue alignment guides as an SVG overlay over the canvas.
 * Only renders when the store's alignmentGuides array is non-empty.
 */
const AlignmentGuidesOverlay: React.FC = () => {
  const guides = useProjectStore((s) => s.alignmentGuides);

  if (guides.length === 0) {
    return null;
  }

  return (
    <svg
      className="alignment-guides-overlay"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
      }}
    >
      {guides.map((guide: AlignmentGuide, index: number) =>
        guide.type === 'horizontal' ? (
          <line
            key={index}
            x1={guide.start}
            y1={guide.position}
            x2={guide.end}
            y2={guide.position}
            stroke="var(--color-canvas-cyan)"
            strokeWidth={GUIDE_WIDTH}
            opacity={GUIDE_OPACITY}
          />
        ) : (
          <line
            key={index}
            x1={guide.position}
            y1={guide.start}
            x2={guide.position}
            y2={guide.end}
            stroke="var(--color-canvas-cyan)"
            strokeWidth={GUIDE_WIDTH}
            opacity={GUIDE_OPACITY}
          />
        ),
      )}
    </svg>
  );
};

export default AlignmentGuidesOverlay;