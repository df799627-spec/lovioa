import { memo, useState, useMemo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import type { RelationType, RelationMeta } from '../../types';

// Color palette per relation type — toggles between semantic CSS variables for relation-type identity
// and generic white for the main stroke. The label badge picks up the relation color.
const RELATION_COLORS: Record<RelationType, string> = {
  sequence: 'var(--color-success)',
  text_to_shot: 'var(--color-workspace-secondary)',
  derived_from: 'var(--color-info)',
  generated_image: 'var(--color-info)',
  generated_video: 'var(--color-success)',
  reference: 'var(--color-info)',
  parent_child: 'var(--color-warning)',
  version_of: 'var(--color-danger)',
  inspiration: 'var(--color-text-secondary)',
  input_output: 'var(--color-text-tertiary)',
  feedback: 'var(--color-danger)',
  related: 'var(--color-workspace-muted)',
};

const RELATION_LABELS: Record<RelationType, string> = {
  sequence: '顺序',
  text_to_shot: '文本→镜头',
  derived_from: '派生',
  generated_image: '生成画面',
  generated_video: '图生视频',
  reference: '参考',
  parent_child: '包含',
  version_of: '版本',
  inspiration: '灵感',
  input_output: '输入→输出',
  feedback: '反馈',
  related: '关联',
};

// Lens language icons for transition types
const TRANSITION_ICONS: Record<string, string> = {
  cut: '⏺',
  fade: '◐',
  dissolve: '◑',
  wipe: '➜',
  zoom: '⊙',
};

const CAMERA_ICONS: Record<string, string> = {
  push: '↓',
  pull: '↑',
  pan: '↔',
  tilt: '↕',
  track: '⟿',
};

const TRANSITION_LABELS: Record<string, string> = {
  cut: '切',
  fade: '淡',
  dissolve: '融',
  wipe: '擦',
  zoom: '缩',
};

const CAMERA_LABELS: Record<string, string> = {
  push: '推',
  pull: '拉',
  pan: '摇',
  tilt: '俯仰',
  track: '移',
};

function RelationEdge(props: EdgeProps) {
  const {
    id, sourceX, sourceY, targetX, targetY,
    sourcePosition, targetPosition, selected, data,
  } = props;
  const [showTooltip, setShowTooltip] = useState(false);

  const meta = data?.relation as RelationMeta | undefined;
  const relType: RelationType = meta?.type ?? 'related';
  const color = meta?.color ?? RELATION_COLORS[relType];
  const isSupportRelation = ['reference', 'inspiration', 'feedback', 'related', 'version_of']
    .includes(relType);
  const isDashed = meta?.dashed ?? isSupportRelation;
  const label = meta?.label ?? RELATION_LABELS[relType];
  const transitionType = meta?.transitionType;
  const cameraMotion = meta?.cameraMotion;
  const duration = meta?.duration ?? 1.0;
  const lensDescription = meta?.lensDescription;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition,
  });

  const strokeWidth = selected ? 2 : 1.5;

  // Build the icon display for transition/camera
  const transitionIcon = transitionType ? TRANSITION_ICONS[transitionType] : null;
  const cameraIcon = cameraMotion ? CAMERA_ICONS[cameraMotion] : null;
  const showIcons = transitionIcon || cameraIcon;
  // Edge labels become disproportionately expensive in a zoomed-out graph.
  // Keep selected edge details available while omitting labels from the
  // overview where they would overlap and create many DOM nodes.
  const showEdgeDetails = selected
    || (data as Record<string, unknown> | undefined)?.showEdgeDetails === true;

  // Build tooltip content
  const tooltipContent = useMemo(() => {
    const parts: string[] = [];
    if (transitionType) {
      parts.push(`转场: ${TRANSITION_LABELS[transitionType] || transitionType}`);
    }
    if (cameraMotion) {
      parts.push(`镜头: ${CAMERA_LABELS[cameraMotion] || cameraMotion}`);
    }
    if (duration) {
      parts.push(`时长: ${duration}s`);
    }
    if (lensDescription) {
      parts.push(`描述: ${lensDescription}`);
    }
    return parts.join('\n');
  }, [transitionType, cameraMotion, duration, lensDescription]);

  // Calculate center position for labels and icons
  const centerX = labelX;
  const centerY = labelY;

  return (
    <>
      {/* Main edge — white line */}
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: 'var(--color-accent)',
          strokeWidth,
          strokeDasharray: isDashed ? '6 3' : undefined,
          opacity: selected ? 1 : isSupportRelation ? 0.35 : 0.68,
          transition: 'opacity 0.15s, stroke-width 0.15s',
          cursor: 'pointer',
        }}
      />

      {/* Label on the edge */}
      {showEdgeDetails && label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${centerX}px,${centerY - 12}px)`,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 'var(--spacing-1)',
                padding: '2px var(--spacing-2)',
                borderRadius: 'var(--r-lg)',
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                color: 'var(--color-accent)',
                backgroundColor: color,
                opacity: selected ? 1 : 0.8,
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}

      {/* Transition, Camera motion icons, and Duration label */}
      {showEdgeDetails && showIcons && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${centerX}px,${centerY + 14}px)`,
              pointerEvents: 'none',
            }}
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 'var(--spacing-1)',
                padding: '2px var(--spacing-2)',
                borderRadius: 'var(--r-sm)',
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                color: 'var(--color-accent)',
                backgroundColor: selected ? 'var(--color-info)' : 'var(--color-workspace-muted)',
                opacity: selected ? 1 : 0.7,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              {transitionIcon && (
                <span title={`转场: ${TRANSITION_LABELS[transitionType!] || transitionType}`}>
                  {transitionIcon}
                </span>
              )}
              {cameraIcon && (
                <span title={`镜头运动: ${CAMERA_LABELS[cameraMotion!] || cameraMotion}`}>
                  {cameraIcon}
                </span>
              )}
              {duration !== undefined && (
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    opacity: 0.8,
                    marginLeft: 2,
                  }}
                  title={`转场时长: ${duration}s`}
                >
                  {duration}s
                </span>
              )}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}

      {/* Tooltip for full lens description */}
      {showTooltip && tooltipContent && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${centerX}px,${centerY + 40}px)`,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                background: 'var(--color-bg-elevated)',
                border: '1px solid var(--color-border-default)',
                color: 'var(--color-accent)',
                padding: 'var(--spacing-2) var(--spacing-3)',
                borderRadius: 'var(--r-sm)',
                fontSize: 'var(--text-xs)',
                lineHeight: 1.5,
                whiteSpace: 'pre-line',
                maxWidth: 200,
                boxShadow: 'var(--shadow-md)',
              }}
            >
              {tooltipContent}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}

    </>
  );
}

export default memo(RelationEdge);
