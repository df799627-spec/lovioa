import React from 'react';
import { CheckCircle, Loader2, AlertCircle, Clock } from 'lucide-react';
import CardShell from './CardShell';

// ── Types ──────────────────────────────────────────────────────────
export interface ToolStep {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
}

export interface ToolProgressData {
  title: string;
  steps: ToolStep[];
  message?: string;
}

interface ToolProgressProps {
  data: ToolProgressData;
}

// ── Keyframes (injected once) ──────────────────────────────────────
const STYLE_ID = 'tool-progress-keyframes';

function injectKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    @keyframes spin {
      from { transform: rotate(0deg); }
      to   { transform: rotate(360deg); }
    }
    @keyframes shimmerSlide {
      0%   { background-position: -200% 0; }
      100% { background-position: 200% 0; }
    }
  `;
  document.head.appendChild(style);
}

// ── Component ──────────────────────────────────────────────────────
export default function ToolProgress({ data }: ToolProgressProps) {
  React.useEffect(() => { injectKeyframes(); }, []);

  const steps = Array.isArray(data.steps) ? data.steps : [];
  const doneCount = steps.filter((s) => s.status === 'done').length;
  const total = steps.length;
  if (total === 0) return null;
  const progress = Math.round((doneCount / total) * 100);

  return (
    <CardShell
      title={data.title}
      icon={<Loader2 size={14} style={{ color: 'var(--color-text-secondary)', animation: 'spin 1s linear infinite' }} />}
      headerExtra={data.message && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginLeft: 'var(--spacing-1)' }}>{data.message}</span>
      )}
    >
      {/* Progress Bar */}
      <div
        style={{
          width: '100%',
          height: 4,
          background: 'var(--color-border-subtle)',
          borderRadius: 'var(--r-sm)',
          overflow: 'hidden',
          marginBottom: 'var(--spacing-3)',
        }}
      >
        <div
          style={{
            width: `${progress}%`,
            height: '100%',
            background: 'var(--color-text-secondary)',
            borderRadius: 'var(--r-sm)',
            transition: 'width 0.3s ease',
          }}
        />
      </div>

      {/* Steps */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
        {steps.map((step) => {
          const isRunning = step.status === 'running';
          const isDone = step.status === 'done';
          const isError = step.status === 'error';

          return (
            <div
              key={step.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--spacing-2)',
                fontSize: 'var(--text-base)',
                lineHeight: 1.6,
                color: isDone ? 'var(--color-success)' : isError ? 'var(--color-danger)' : isRunning ? 'var(--color-text-secondary)' : 'var(--color-text-tertiary)',
                padding: 'var(--spacing-1) var(--spacing-2)',
                borderRadius: 'var(--r-sm)',
                background: isRunning ? 'var(--color-accent-muted)' : 'transparent',
                transition: 'all 0.2s ease',
              }}
            >
              {isDone ? (
                <CheckCircle size={12} />
              ) : isRunning ? (
                <Loader2 size={12} style={{ animation: 'spin 0.8s linear infinite', color: 'var(--color-text-secondary)' }} />
              ) : isError ? (
                <AlertCircle size={12} />
              ) : (
                <Clock size={12} />
              )}
              <span style={{ flex: 1 }}>{step.label}</span>
              {step.detail && (
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>{step.detail}</span>
              )}
              {isRunning && (
                <div
                  style={{
                    width: 24,
                    height: 3,
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--color-bg-secondary)',
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </CardShell>
  );
}
