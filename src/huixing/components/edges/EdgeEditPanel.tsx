import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Film, Camera, Clock, FileText, RotateCcw } from 'lucide-react';
import type { Edge, Node } from '@xyflow/react';
import api from '../../api/client';
import { useProjectStore } from '../../store/useProjectStore';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface EdgeEditPanelProps {
  /** The edge to edit */
  edge: Edge;
  /** Called when edge data changes */
  onChange: (edgeId: string, data: Partial<Edge['data']>) => void;
  /** Called to close the panel */
  onClose: () => void;
  /** Screen position for the panel */
  position: { x: number; y: number };
  /** Source and target node data for AI suggestions */
  sourceNode?: Node;
  targetNode?: Node;
}

const TRANSITION_OPTIONS = [
  { value: 'cut', label: '切', description: '直接切换' },
  { value: 'fade', label: '淡', description: '淡入淡出' },
  { value: 'dissolve', label: '融', description: '叠化' },
  { value: 'wipe', label: '擦', description: '划像' },
  { value: 'zoom', label: '缩', description: '缩放转场' },
] as const;

const CAMERA_OPTIONS = [
  { value: 'push', label: '推', description: '镜头推进' },
  { value: 'pull', label: '拉', description: '镜头拉远' },
  { value: 'pan', label: '摇', description: '水平摇镜' },
  { value: 'tilt', label: '俯仰', description: '垂直摇镜' },
  { value: 'track', label: '移', description: '跟踪拍摄' },
] as const;

const DURATION_OPTIONS = [
  { value: 0.5, label: '0.5s' },
  { value: 1.0, label: '1.0s' },
  { value: 1.5, label: '1.5s' },
  { value: 2.0, label: '2.0s' },
] as const;

const PANEL_STYLE: React.CSSProperties = {
  position: 'fixed',
  zIndex: 9998,
  background: 'var(--color-workspace-panel)',
  border: '1px solid var(--color-workspace-border)',
  borderRadius: 'var(--r-lg)',
  padding: 'var(--spacing-4)',
  width: 'min(360px, calc(100vw - 32px))',
  minWidth: 0,
  maxWidth: 'calc(100vw - 32px)',
  maxHeight: 'calc(100vh - 32px)',
  overflowY: 'auto',
  boxShadow: 'var(--shadow-lg)',
};

const CARD_STYLE: React.CSSProperties = {
  background: 'var(--color-accent-muted)',
  border: '1px solid var(--color-workspace-border)',
  borderRadius: 'var(--r-md)',
  padding: 'var(--spacing-3)',
  marginBottom: 'var(--spacing-3)',
};

const SECTION_LABEL_STYLE: React.CSSProperties = {
  fontSize: 'var(--text-xs)',
  fontWeight: 600,
  color: 'var(--color-text-secondary)',
  marginBottom: 'var(--spacing-2)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--spacing-2)',
};

const OPTION_GRID_STYLE: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 'var(--spacing-2)',
};

const OPTION_BUTTON_STYLE: (selected: boolean) => React.CSSProperties = (selected) => ({
  padding: 'var(--spacing-2) var(--spacing-2)',
  background: selected ? 'var(--color-accent-muted)' : 'var(--color-accent-muted)',
  border: selected ? '1px solid var(--color-accent-border)' : '1px solid var(--color-workspace-border)',
  borderRadius: 'var(--r-sm)',
  cursor: 'pointer',
  textAlign: 'center' as const,
  transition: 'all 0.15s',
  color: selected ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
});

const DURATION_BUTTON_STYLE: (selected: boolean) => React.CSSProperties = (selected) => ({
  ...OPTION_BUTTON_STYLE(selected),
  padding: 'var(--spacing-2) var(--spacing-3)',
  fontSize: 'var(--text-xs)',
});

const TEXTAREA_STYLE: React.CSSProperties = {
  width: '100%',
  minHeight: '60px',
  padding: 'var(--spacing-2) var(--spacing-3)',
  background: 'var(--color-accent-muted)',
  border: '1px solid var(--color-workspace-border)',
  borderRadius: 'var(--r-sm)',
  color: 'var(--color-text-primary)',
  fontSize: 'var(--text-xs)',
  lineHeight: '1.5',
  resize: 'vertical' as const,
  fontFamily: 'inherit',
};

const AI_BUTTON_STYLE: React.CSSProperties = {
  width: '100%',
  padding: 'var(--spacing-3) var(--spacing-3)',
  background: 'var(--color-accent-muted)',
  border: '1px solid var(--color-accent-border)',
  borderRadius: 'var(--r-sm)',
  cursor: 'pointer',
  fontSize: 'var(--text-xs)',
  fontWeight: 500,
  color: 'var(--color-text-primary)',
  transition: 'all 0.15s',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--spacing-2)',
};

export default function EdgeEditPanel({
  edge,
  onChange,
  onClose,
  position,
  sourceNode,
  targetNode,
}: EdgeEditPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [isAILoading, setIsAILoading] = useState(false);
  const [aiError, setAIError] = useState<string | null>(null);

  const relationMeta = edge.data?.relation as {
    type?: string;
    label?: string;
    transitionType?: typeof TRANSITION_OPTIONS[number]['value'];
    cameraMotion?: typeof CAMERA_OPTIONS[number]['value'];
    duration?: number;
    lensDescription?: string;
  } | undefined;

  const currentTransition = relationMeta?.transitionType;
  const currentCamera = relationMeta?.cameraMotion;
  const currentDuration = relationMeta?.duration ?? 1.0;
  const currentDescription = relationMeta?.lensDescription ?? '';

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  // Close on click outside
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as globalThis.Node)) {
        onClose();
      }
    };
    setTimeout(() => window.addEventListener('pointerdown', handlePointerDown), 0);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [onClose]);

  const handleTransitionChange = useCallback((value: typeof TRANSITION_OPTIONS[number]['value'] | undefined) => {
    const newRelation = { ...relationMeta, transitionType: value };
    onChange(edge.id, { relation: newRelation });
  }, [edge.id, relationMeta, onChange]);

  const handleCameraChange = useCallback((value: typeof CAMERA_OPTIONS[number]['value'] | undefined) => {
    const newRelation = { ...relationMeta, cameraMotion: value };
    onChange(edge.id, { relation: newRelation });
  }, [edge.id, relationMeta, onChange]);

  const handleDurationChange = useCallback((value: number) => {
    const newRelation = { ...relationMeta, duration: value };
    onChange(edge.id, { relation: newRelation });
  }, [edge.id, relationMeta, onChange]);

  const handleDescriptionChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newRelation = { ...relationMeta, lensDescription: e.target.value };
    onChange(edge.id, { relation: newRelation });
  }, [edge.id, relationMeta, onChange]);

  const handleAISuggest = useCallback(async () => {
    if (!sourceNode || !targetNode) {
      setAIError('需要源节点和目标节点信息');
      return;
    }

    setIsAILoading(true);
    setAIError(null);

    try {
      const projectId = useProjectStore.getState().project?.id;
      if (!projectId) {
        throw new Error('当前项目不存在');
      }
      const sourceData = sourceNode.data as Record<string, unknown>;
      const targetData = targetNode.data as Record<string, unknown>;

      const response = await api.executeAiAction(projectId, 'suggest_transitions', {
        shots: [{
          sourceNodeType: sourceData?.type || 'unknown',
          sourceContent: sourceData?.description || sourceData?.text || '',
          targetNodeType: targetData?.type || 'unknown',
          targetContent: targetData?.description || targetData?.text || '',
        }],
      });

      const result: any = response.data?.result ?? response.data;
      let suggestion: { transitionType?: string; cameraMotion?: string; duration?: number; reason?: string } = {};

      if (result.transitionType || result.cameraMotion) {
        suggestion = result;
      } else if (typeof result === 'string') {
        const transitionMatch = result.match(/转场[类型]*[：:]\s*(\w+)/);
        const cameraMatch = result.match(/镜头运动[：:]\s*(\w+)/);
        const durationMatch = result.match(/时长[：:]\s*([\d.]+)/);

        if (transitionMatch) suggestion.transitionType = transitionMatch[1];
        if (cameraMatch) suggestion.cameraMotion = cameraMatch[1];
        if (durationMatch) suggestion.duration = parseFloat(durationMatch[1]);
      }

      if (suggestion.transitionType && TRANSITION_OPTIONS.some(o => o.value === suggestion.transitionType)) {
        handleTransitionChange(suggestion.transitionType as typeof TRANSITION_OPTIONS[number]['value']);
      }
      if (suggestion.cameraMotion && CAMERA_OPTIONS.some(o => o.value === suggestion.cameraMotion)) {
        handleCameraChange(suggestion.cameraMotion as typeof CAMERA_OPTIONS[number]['value']);
      }
      if (suggestion.duration && DURATION_OPTIONS.some(o => o.value === suggestion.duration)) {
        handleDurationChange(suggestion.duration);
      }
    } catch (err) {
      console.error('AI suggestion failed:', err);
      setAIError('AI 建议失败，请稍后重试');
    } finally {
      setIsAILoading(false);
    }
  }, [sourceNode, targetNode, handleTransitionChange, handleCameraChange, handleDurationChange]);

  const handleClear = useCallback(() => {
    const newRelation = { ...relationMeta, transitionType: undefined, cameraMotion: undefined, duration: undefined, lensDescription: undefined };
    onChange(edge.id, { relation: newRelation });
  }, [edge.id, relationMeta, onChange]);

  const panelWidth = Math.min(360, Math.max(0, window.innerWidth - 32));
  const panelHeight = Math.min(450, Math.max(0, window.innerHeight - 32));
  const adjustedPosition = {
    x: Math.max(16, Math.min(position.x, window.innerWidth - panelWidth - 16)),
    y: Math.max(16, Math.min(position.y, window.innerHeight - panelHeight - 16)),
  };

  return (
    <div
      ref={panelRef}
      className="canvas-edge-edit-panel"
      style={{
        ...PANEL_STYLE,
        left: adjustedPosition.x,
        top: adjustedPosition.y,
      }}
    >
      {/* Header */}
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>
          镜头语言标注
        </h3>
        <button onClick={onClose} className="text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors p-0.5 rounded-[var(--r-sm)]">
          <X size={16} />
        </button>
      </div>

      {/* AI Suggest Button */}
      <div style={CARD_STYLE}>
        <button
          onClick={handleAISuggest}
          disabled={isAILoading}
          style={{
            ...AI_BUTTON_STYLE,
            opacity: isAILoading ? 0.6 : 1,
            cursor: isAILoading ? 'wait' : 'pointer',
          }}
        >
          {isAILoading ? (
            <>
              <RotateCcw size={14} className="animate-spin" />
              <span>AI 分析中...</span>
            </>
          ) : (
            <>
              <StudioAICoreIcon size={14} />
              <span>AI 建议转场</span>
            </>
          )}
        </button>
        {aiError && (
          <div className="mt-2 text-xs" style={{ color: 'var(--color-danger)' }}>
            {aiError}
          </div>
        )}
      </div>

      {/* Transition Type Card */}
      <div style={CARD_STYLE}>
        <div style={SECTION_LABEL_STYLE}>
          <Film size={14} />
          <span>转场类型</span>
        </div>
        <div style={OPTION_GRID_STYLE}>
          {TRANSITION_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => handleTransitionChange(currentTransition === opt.value ? undefined : opt.value)}
              style={OPTION_BUTTON_STYLE(currentTransition === opt.value)}
              title={opt.description}
            >
              <div className="text-base font-semibold">{opt.label}</div>
              <div className="text-xs opacity-60 mt-0.5">{opt.value}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Camera Motion Card */}
      <div style={CARD_STYLE}>
        <div style={SECTION_LABEL_STYLE}>
          <Camera size={14} />
          <span>镜头运动</span>
        </div>
        <div style={OPTION_GRID_STYLE}>
          {CAMERA_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => handleCameraChange(currentCamera === opt.value ? undefined : opt.value)}
              style={OPTION_BUTTON_STYLE(currentCamera === opt.value)}
              title={opt.description}
            >
              <div className="text-base font-semibold">{opt.label}</div>
              <div className="text-xs opacity-60 mt-0.5">{opt.value}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Duration Card */}
      <div style={CARD_STYLE}>
        <div style={SECTION_LABEL_STYLE}>
          <Clock size={14} />
          <span>转场时长</span>
        </div>
        <div className="flex gap-1.5">
          {DURATION_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => handleDurationChange(opt.value)}
              style={DURATION_BUTTON_STYLE(currentDuration === opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lens Description Card */}
      <div style={CARD_STYLE}>
        <div style={SECTION_LABEL_STYLE}>
          <FileText size={14} />
          <span>镜头描述</span>
        </div>
        <textarea
          value={currentDescription}
          onChange={handleDescriptionChange}
          placeholder="输入镜头语言描述，如：缓慢推进，情绪渐强..."
          style={TEXTAREA_STYLE}
        />
      </div>

      {/* Clear Button */}
      <button
        onClick={handleClear}
        className="w-full py-2.5 px-3 text-xs rounded-[var(--r-sm)] transition-colors"
        style={{
          background: 'var(--color-danger-muted)',
          border: '1px solid var(--color-danger-muted)',
          cursor: 'pointer',
          color: 'var(--color-text-secondary)',
        }}
      >
        清除标注
      </button>
    </div>
  );
}
