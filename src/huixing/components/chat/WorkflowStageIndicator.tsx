import React from 'react';
import { FileText, Layout, Image, Mic, Play, Download } from 'lucide-react';

// ── Types ──────────────────────────────────────────────────────────
export interface StageDef {
  id: string;
  label: string;
  icon: React.ReactNode;
  status: 'done' | 'running' | 'pending';
}

export interface WorkflowStageIndicatorProps {
  stages: StageDef[];
  compact?: boolean;
}

// ── Icon map ───────────────────────────────────────────────────────
const STAGE_ICONS: Record<string, React.ReactNode> = {
  script: <FileText size={12} />,
  storyboard: <Layout size={12} />,
  image: <Image size={12} />,
  voice: <Mic size={12} />,
  compose: <Play size={12} />,
  export: <Download size={12} />,
};

// ── Default stages ─────────────────────────────────────────────────
export const DEFAULT_STAGES: StageDef[] = [
  { id: 'script', label: '剧本', icon: STAGE_ICONS.script, status: 'pending' },
  { id: 'storyboard', label: '分镜', icon: STAGE_ICONS.storyboard, status: 'pending' },
  { id: 'image', label: '生图', icon: STAGE_ICONS.image, status: 'pending' },
  { id: 'voice', label: '配音', icon: STAGE_ICONS.voice, status: 'pending' },
  { id: 'compose', label: '合成', icon: STAGE_ICONS.compose, status: 'pending' },
  { id: 'export', label: '导出', icon: STAGE_ICONS.export, status: 'pending' },
];

// ── Component ──────────────────────────────────────────────────────
const WorkflowStageIndicator: React.FC<WorkflowStageIndicatorProps> = ({
  stages,
  compact = false,
}) => {
  if (!stages || stages.length === 0) return null;

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: compact ? 2 : 4,
      padding: compact ? '4px 8px' : '6px 12px',
      borderRadius: 'var(--r-md)',
      background: 'var(--color-accent-muted)',
      border: '1px solid var(--color-border-subtle)',
    }}>
      {stages.map((stage, idx) => {
        const isDone = stage.status === 'done';
        const isRunning = stage.status === 'running';
        const isPending = stage.status === 'pending';

        return (
          <React.Fragment key={stage.id}>
            {/* Step circle + label */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: compact ? 3 : 4,
              opacity: isPending ? 0.4 : 1,
              transition: 'opacity 0.2s',
            }}>
              <div style={{
                width: compact ? 20 : 24,
                height: compact ? 20 : 24,
                borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: isDone
                  ? 'var(--color-accent)'
                  : isRunning
                    ? 'var(--color-accent-muted)'
                    : 'var(--color-accent-muted)',
                border: isRunning ? '2px solid var(--color-accent)' : 'none',
                color: isDone ? 'var(--color-accent)' : isRunning ? 'var(--color-accent)' : 'var(--color-text-muted)',
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                transition: 'all 0.2s',
                animation: isRunning ? 'pulse-dot 2s ease-in-out infinite' : undefined,
              }}>
                {isDone ? (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  stage.icon
                )}
              </div>
              {!compact && (
                <span style={{
                  fontSize: 'var(--text-xs)',
                  color: isDone ? 'var(--color-accent)' : isRunning ? 'var(--color-accent)' : 'var(--color-text-tertiary)',
                  fontWeight: isRunning ? 600 : 400,
                  whiteSpace: 'nowrap',
                  transition: 'color 0.2s',
                }}>
                  {stage.label}
                </span>
              )}
            </div>

            {/* Connector */}
            {idx < stages.length - 1 && (
              <div style={{
                flex: 1,
                height: 1,
                minWidth: compact ? 12 : 16,
                maxWidth: compact ? 20 : 32,
                background: isDone
                  ? 'var(--color-accent)'
                  : 'var(--color-border-default)',
                transition: 'background 0.2s',
              }} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export default WorkflowStageIndicator;