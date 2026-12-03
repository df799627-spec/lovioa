import React from 'react';
import {
  CheckCircle,
  Circle,
  ArrowRight,
  FileText,
  Layout,
  Image,
  Mic,
  Play,
  Download,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ContextStage {
  id: string;
  label: string;
  icon: string;
  status: 'pending' | 'active' | 'done' | 'skipped';
  detail?: string;
}

export interface ContextPanelProps {
  stages: ContextStage[];
  currentStage: string;
  title?: string;
  onStageClick?: (stageId: string) => void;
}

// ---------------------------------------------------------------------------
// Icon mapping
// ---------------------------------------------------------------------------

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement> & { size?: number }>;

const iconMap: Record<string, IconComponent> = {
  FileText,
  Layout,
  Image,
  Mic,
  Play,
  Download,
};

function resolveIcon(
  name: string,
): IconComponent {
  return iconMap[name] ?? FileText;
}

// ---------------------------------------------------------------------------
// Status helpers
// ---------------------------------------------------------------------------

function statusColor(status: ContextStage['status']): string {
  switch (status) {
    case 'done':
      return 'var(--color-success)';
    case 'active':
      return 'var(--color-accent)';
    case 'skipped':
      return 'var(--color-status-neutral)';
    case 'pending':
    default:
      return 'var(--color-text-muted)';
  }
}

// ---------------------------------------------------------------------------
// Stage item
// ---------------------------------------------------------------------------

interface StageItemProps {
  stage: ContextStage;
  onClick?: () => void;
}

const StageItem: React.FC<StageItemProps> = ({ stage, onClick }) => {
  const Icon = resolveIcon(stage.icon);
  const color = statusColor(stage.status);
  const isClickable = stage.status === 'done' || stage.status === 'active';

  return (
    <button
      type="button"
      onClick={isClickable ? onClick : undefined}
      disabled={!isClickable}
      title={stage.detail ?? stage.label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--spacing-2)',
        padding: 'var(--spacing-1) var(--spacing-3)',
        borderRadius: 'var(--r-sm)',
        border: 'none',
        background:
          stage.status === 'active'
            ? 'var(--color-choice-muted)'
            : 'transparent',
        cursor: isClickable ? 'pointer' : 'default',
        color,
        fontSize: 'var(--text-base)',
        fontFamily: 'inherit',
        transition: 'background 0.2s, color 0.2s',
        outline: 'none',
        position: 'relative',
      }}
    >
      {/* Status indicator */}
      {stage.status === 'done' && (
        <CheckCircle size={14} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
      )}
      {stage.status === 'active' && (
        <span
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 14,
            height: 14,
            flexShrink: 0,
          }}
        >
          <Circle
            size={14}
            fill="var(--color-accent)"
            stroke="var(--color-accent)"
            style={{ position: 'absolute', top: 0, left: 0 }}
          />
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--color-accent)',
              animation: 'contextPulse 1.4s ease-in-out infinite',
            }}
          />
        </span>
      )}
      {stage.status === 'skipped' && (
          <Circle
          size={14}
          stroke="var(--color-text-tertiary)"
          fill="none"
          style={{ flexShrink: 0 }}
        />
      )}
      {stage.status === 'pending' && (
        <Circle
          size={14}
          stroke="var(--color-text-tertiary)"
          fill="none"
          style={{ flexShrink: 0 }}
        />
      )}

      {/* Icon */}
      <Icon size={14} style={{ flexShrink: 0 }} />

      {/* Label */}
      <span
        style={{
          textDecoration: stage.status === 'skipped' ? 'line-through' : 'none',
          opacity: stage.status === 'skipped' ? 0.5 : 1,
          whiteSpace: 'nowrap',
        }}
      >
        {stage.label}
      </span>
    </button>
  );
};

// ---------------------------------------------------------------------------
// ContextPanel
// ---------------------------------------------------------------------------

const ContextPanel: React.FC<ContextPanelProps> = ({
  stages,
  currentStage: _currentStage,
  title,
  onStageClick,
}) => {
  return (
    <>
      {/* Keyframes for the pulsing dot */}
      <style>{`
        @keyframes contextPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.6); }
        }
      `}</style>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 0,
          padding: 'var(--spacing-2) var(--spacing-3)',
          background: 'var(--color-bg-tertiary)',
          borderBottom: '1px solid var(--color-workspace-border)',
          borderRadius: 0,
          overflowX: 'auto',
          minHeight: 36,
          boxSizing: 'border-box',
        }}
      >
        {title && (
          <span
            style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-secondary)',
              marginRight: 'var(--spacing-3)',
              whiteSpace: 'nowrap',
              fontWeight: 500,
            }}
          >
            {title}
          </span>
        )}

        {stages.map((stage, idx) => {
          const isLast = idx === stages.length - 1;
          return (
            <React.Fragment key={stage.id}>
              <StageItem
                stage={stage}
                onClick={onStageClick ? () => onStageClick(stage.id) : undefined}
              />
              {!isLast && (
                <ArrowRight
                  size={14}
                  style={{
                    color: 'var(--color-text-muted)',
                    margin: '0 var(--spacing-1)',
                    flexShrink: 0,
                  }}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </>
  );
};

export default ContextPanel;
