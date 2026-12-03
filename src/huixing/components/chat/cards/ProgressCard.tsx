import React from 'react';
import { CheckCircle, Loader2, Circle, ArrowRight } from 'lucide-react';
import CardShell from './CardShell';

// ── Types ──────────────────────────────────────────────────────────
export interface ProgressStage {
  id: string;
  label: string;
  icon: string;
  status: 'pending' | 'running' | 'done' | 'skipped';
  detail?: string;
}

export interface ProgressCardData {
  title: string;
  stages: ProgressStage[];
  currentStage: string;
}

interface ProgressCardProps {
  cardId?: string;
  data: ProgressCardData;
  onStageClick?: (stageId: string) => void;
}

// ── Stage Icon ──────────────────────────────────────────────────────
const StageIcon: React.FC<{ icon: string; size?: number }> = ({ icon, size = 16 }) => {
  const iconMap: Record<string, string> = {
    'script': '📝', 'storyboard': '🎬', 'image': '🎨',
    'voice': '🎙️', 'compose': '🎞️', 'export': '📦',
  };
  return <span style={{ fontSize: size }}>{iconMap[icon] || icon}</span>;
};

// ── Status Indicator ────────────────────────────────────────────────
const StatusIndicator: React.FC<{ status: ProgressStage['status'] }> = ({ status }) => {
  switch (status) {
    case 'done': return <CheckCircle size={20} style={{ color: 'var(--color-success)' }} />;
    case 'running': return <Loader2 size={20} style={{ color: 'var(--color-text-secondary)', animation: 'spin 1s linear infinite' }} />;
    case 'pending': return <Circle size={20} style={{ color: 'var(--color-text-tertiary)' }} />;
    case 'skipped': return <Circle size={20} style={{ color: 'var(--color-text-tertiary)', opacity: 0.5 }} />;
    default: return null;
  }
};

// ── Component ───────────────────────────────────────────────────────
const ProgressCard: React.FC<ProgressCardProps> = ({ data, onStageClick }) => {
  const { title, currentStage } = data;
  const stages = Array.isArray(data.stages) ? data.stages : [];

  return (
    <CardShell title={title}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, overflowX: 'auto', padding: 'var(--spacing-1) 0' }}>
        {stages.map((stage, index) => {
          const isCurrent = stage.id === currentStage;
          const isLast = index === stages.length - 1;
          const isDone = stage.status === 'done';
          const isRunning = stage.status === 'running';

          return (
            <React.Fragment key={stage.id}>
              <div
                onClick={() => onStageClick?.(stage.id)}
                role={onStageClick ? 'button' : undefined}
                tabIndex={onStageClick ? 0 : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)',
                  background: isCurrent ? 'var(--color-accent-muted)' : isDone ? 'var(--color-success-muted)' : 'var(--color-bg-secondary)',
                  border: `1px solid ${isCurrent ? 'var(--color-border-strong)' : isDone ? 'var(--color-success-muted)' : 'var(--color-border-subtle)'}`,
                  minWidth: 'fit-content', transition: 'all 0.2s ease',
                  cursor: onStageClick ? 'pointer' : 'default',
                  opacity: stage.status === 'skipped' ? 0.5 : stage.status === 'pending' ? 0.6 : 1,
                  borderStyle: stage.status === 'skipped' ? 'dashed' : 'solid',
                }}
              >
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 28, height: 28, borderRadius: 'var(--r-sm)',
                  background: isDone ? 'var(--color-success-muted)' : isRunning ? 'var(--color-border-subtle)' : 'var(--color-bg-tertiary)',
                  flexShrink: 0,
                }}>
                  <StageIcon icon={stage.icon} size={20} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>{stage.label}</span>
                  {stage.detail && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap' }}>{stage.detail}</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, marginLeft: 'var(--spacing-1)' }}>
                  <StatusIndicator status={stage.status} />
                </div>
              </div>
              {!isLast && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 var(--spacing-1)', flexShrink: 0, color: isDone ? 'var(--color-success-muted)' : isRunning ? 'var(--color-text-secondary)' : 'var(--color-text-tertiary)' }}>
                  <ArrowRight size={16} />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </CardShell>
  );
};

export default ProgressCard;
