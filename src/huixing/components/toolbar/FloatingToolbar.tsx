import { useLayoutEffect, useRef, useState } from 'react';
import {
  StudioAICoreIcon,
  StudioCharacterIcon,
  StudioFilmIcon,
  StudioSceneIcon,
  WorkspaceArtboardIcon,
  WorkspaceAudioIcon,
  WorkspaceCameraIcon,
  WorkspaceClockIcon,
  WorkspaceCloseIcon,
  WorkspaceDeleteIcon,
  WorkspaceEditIcon,
  WorkspaceFileIcon,
  WorkspaceGridIcon,
  WorkspaceImagesIcon,
  WorkspaceMicIcon,
  WorkspaceScissorsIcon,
  WorkspaceTableIcon,
  WorkspaceVideoIcon,
  type WorkspaceIconComponent,
} from '../icons/WorkspaceIcons';
import { getActionsForType, getSharedActions, getBatchActions } from './actionRegistry';
import type { NodeAction, CanvasNodeType } from '../../types';
import { clampCanvasFloatingX, getCanvasFloatingLeftInset } from '../canvas/floatingPosition';

const iconMap: Record<string, WorkspaceIconComponent> = {
  Sparkles: StudioAICoreIcon,
  User: StudioCharacterIcon,
  Users: StudioCharacterIcon,
  UserPlus: StudioCharacterIcon,
  Landmark: StudioSceneIcon,
  FileText: WorkspaceFileIcon,
  FilePlus: WorkspaceFileIcon,
  Brush: WorkspaceArtboardIcon,
  LayoutGrid: WorkspaceGridIcon,
  Mountain: StudioSceneIcon,
  Clapperboard: StudioFilmIcon,
  Combine: WorkspaceGridIcon,
  Palette: WorkspaceArtboardIcon,
  Scissors: WorkspaceScissorsIcon,
  Video: WorkspaceVideoIcon,
  Camera: WorkspaceCameraIcon,
  Mic: WorkspaceMicIcon,
  Clock: WorkspaceClockIcon,
  ArrowRightLeft: WorkspaceGridIcon,
  Layers: WorkspaceGridIcon,
  Image: WorkspaceArtboardIcon,
  PenSquare: WorkspaceEditIcon,
  Wand: StudioAICoreIcon,
  Table: WorkspaceTableIcon,
  Images: WorkspaceImagesIcon,
  Trash2: WorkspaceDeleteIcon,
  X: WorkspaceCloseIcon,
  Wand2: StudioAICoreIcon,
  Maximize2: WorkspaceArtboardIcon,
  SunMedium: WorkspaceArtboardIcon,
  AudioLines: WorkspaceAudioIcon,
};

interface FloatingToolbarProps {
  position: { x: number; y: number };
  nodeTypes: CanvasNodeType[];
  selectedCount?: number;
  onAction: (action: NodeAction) => void;
  runningActionId?: string | null;
  batchProgress?: { completed: number; total: number } | null;
  onClose?: () => void;
}

// ── Group definitions — groups stay visible; they only provide visual order ──
interface ActionGroup {
  label: string;
  match: (action: NodeAction) => boolean;
}

const GROUPS: ActionGroup[] = [
  { label: '生成', match: (a) => ['novel_to_script','extract_resources','gen_shot_image','chain_text_to_shot','chain_shot_to_image','chain_shot_to_video','chain_split_shot','gen_scene','gen_storyboard','merge_images','gen_video','gen_audio','audio_to_video','generate_storyboard_table','generate_shot_images','generate_shot_videos'].includes(a.id) },
  { label: '编辑', match: (a) => ['rewrite_shot','expand_shot','expand','polish','optimize_prompt','gen_shot_prompt','style_transfer','remove_bg','image_to_image','image_upscale','portrait_retouch','cinematic_color_grade','adjust_camera','add_voiceover','adjust_speed','set_transition','split_shot','gen_narration_1st','gen_narration_3rd','gen_three_view','suggest_storyboard_order'].includes(a.id) },
  { label: '批量', match: (a) => !!a.isBatch },
];

const PRIMARY_ACTION_BY_TYPE: Partial<Record<CanvasNodeType, string>> = {
  textNode: 'chain_text_to_shot',
  shotContainer: 'gen_shot_image',
  imageNode: 'gen_scene',
  videoNode: 'gen_video',
  audioNode: 'gen_audio',
  storyboardTableNode: 'generate_shot_images',
};

function groupActions(actions: NodeAction[]): { group: ActionGroup; items: NodeAction[] }[] {
  const grouped: { group: ActionGroup; items: NodeAction[] }[] = [];

  for (const g of GROUPS) {
    if (g.label === '批量') {
      const batchItems = actions.filter((a) => g.match(a));
      if (batchItems.length > 0) {
        grouped.push({ group: g, items: batchItems });
      }
      continue;
    }
    const items = actions.filter((a) => g.match(a));
    if (items.length > 0) {
      grouped.push({ group: g, items });
    }
  }

  return grouped;
}

export default function FloatingToolbar({
  position,
  nodeTypes,
  selectedCount,
  onAction,
  runningActionId,
  batchProgress,
  onClose,
}: FloatingToolbarProps) {
  const count = selectedCount ?? nodeTypes.length;
  const uniqueTypes = [...new Set(nodeTypes)];
  const batchActions: NodeAction[] = uniqueTypes.length === 1
    ? getBatchActions(uniqueTypes[0], count)
    : [];

  const actions: NodeAction[] =
    nodeTypes.length === 1
      ? getActionsForType(nodeTypes[0])
      : getSharedActions(nodeTypes, count);

  // Only show actions that belong to a defined group — no orphan/chain actions
  const allActions = [...batchActions, ...actions].filter((a) =>
    GROUPS.some((g) => g.match(a)),
  );

  const primaryActionId = count === 1 && uniqueTypes.length === 1
    ? PRIMARY_ACTION_BY_TYPE[uniqueTypes[0]]
    : undefined;
  const primaryAction = primaryActionId
    ? allActions.find((action) => action.id === primaryActionId)
    : undefined;
  const grouped = groupActions(
    primaryAction ? allActions.filter((action) => action.id !== primaryAction.id) : allActions,
  );

  const toolbarRef = useRef<HTMLDivElement>(null);
  const [measuredToolbarWidth, setMeasuredToolbarWidth] = useState(0);

  useLayoutEffect(() => {
    const element = toolbarRef.current;
    if (!element) return;

    const updateWidth = () => {
      const width = Math.ceil(element.getBoundingClientRect().width);
      setMeasuredToolbarWidth((currentWidth) => (
        currentWidth === width ? currentWidth : width
      ));
    };

    updateWidth();
    window.addEventListener('resize', updateWidth);
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateWidth);
    observer?.observe(element);

    return () => {
      window.removeEventListener('resize', updateWidth);
      observer?.disconnect();
    };
  }, []);

  // ── Viewport clamping ──
  const vw = window.innerWidth;
  const leftInset = getCanvasFloatingLeftInset();
  const maxToolbarWidth = Math.min(720, Math.max(0, vw - leftInset - 16));
  const toolbarWidth = measuredToolbarWidth > 0
    ? Math.min(measuredToolbarWidth, maxToolbarWidth)
    : maxToolbarWidth;
  const anchorX = Number.isFinite(position.x) ? position.x : 16;
  const anchorY = Number.isFinite(position.y) ? position.y : 16;

  const adjustedX = clampCanvasFloatingX(anchorX, toolbarWidth, vw, leftInset);
  const toolbarHeight = 36;
  const adjustedY = Math.min(
    Math.max(12, anchorY),
    Math.max(12, window.innerHeight - toolbarHeight - 12),
  );

  if (grouped.length === 0 && !primaryAction) return null;

  const IconComp = (name: string) => iconMap[name] || WorkspaceArtboardIcon;
  const renderAction = (action: NodeAction, isPrimary = false) => {
    const ActionIcon = IconComp(action.icon);
    const isRunning = runningActionId === action.id;

    return (
      <button
        key={action.id}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => onAction(action)}
        disabled={isRunning}
        className={`canvas-head-button canvas-toolbar-button canvas-toolbar-action ${
          isPrimary ? 'is-active' : ''
        } ${isRunning ? 'opacity-50' : ''}`}
        aria-label={isRunning ? '处理中' : action.label}
        title={action.description || action.label}
      >
        <ActionIcon size={13} className="shrink-0" />
        <span className="canvas-toolbar-action-label">{action.label}</span>
        {isRunning && batchProgress && (
          <span className="canvas-toolbar-progress">
            {batchProgress.completed}/{batchProgress.total}
          </span>
        )}
        {isRunning && !batchProgress && (
          <span className="canvas-toolbar-running-dot" />
        )}
      </button>
    );
  };

  return (
    <div
      ref={toolbarRef}
      className="fixed z-[60] pointer-events-auto"
      style={{ left: adjustedX, top: adjustedY }}
    >
      <div
        className="canvas-head-commandbar canvas-floating-toolbar"
        onClick={(e) => e.stopPropagation()}
        aria-label="节点工具"
      >
        {primaryAction && (
          <>
            {renderAction(primaryAction, true)}
            {grouped.length > 0 && (
              <div className="canvas-head-divider" aria-hidden="true" />
            )}
          </>
        )}

        {grouped.map(({ group, items }, groupIndex) => {
          return (
            <div key={group.label} className="canvas-toolbar-group-wrapper" data-group={group.label}>
              {groupIndex > 0 && (
                <div className="canvas-head-divider" aria-hidden="true" />
              )}
              <div className="canvas-toolbar-group">
                {items.map((action) => renderAction(action))}
              </div>
            </div>
          );
        })}

        {/* ── Divider ── */}
        <div className="canvas-head-divider" aria-hidden="true" />

        {/* ── Close button ── */}
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onClose?.()}
          className="canvas-head-button canvas-toolbar-button"
          aria-label="关闭"
          title="关闭"
        >
          <WorkspaceCloseIcon size={15} />
        </button>
      </div>
    </div>
  );
}
