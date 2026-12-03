import DefaultEdge from './DefaultEdge';
import RelationEdge from './RelationEdge';
import { memo } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps, type EdgeTypes } from '@xyflow/react';

const SmoothStepEdge = memo(function SmoothStepEdge(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    selected,
  } = props;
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
});

export const edgeTypes: EdgeTypes = {
  default: DefaultEdge,
  smoothstep: SmoothStepEdge,
  relation: RelationEdge,
};
