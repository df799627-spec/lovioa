import { memo } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

function DefaultEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <BaseEdge
      id={id}
      path={edgePath}
      style={{
        stroke: 'var(--color-accent)',
        strokeWidth: selected ? 2 : 1.5,
        opacity: selected ? 1 : 0.6,
        transition: 'opacity 0.15s, stroke-width 0.15s',
      }}
    />
  );
}

export default memo(DefaultEdge);
