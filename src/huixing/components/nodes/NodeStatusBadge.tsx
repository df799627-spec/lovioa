import { useState } from 'react';
import { Check, X, AlertCircle } from 'lucide-react';
import type { NodeUIStatus } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import NodeGenerationWave from './NodeGenerationWave';

export interface NodeStatusBadgeProps {
  nodeId?: string;
  status?: NodeUIStatus | string;
  errorMessage?: string;
  onRetry?: () => void;
}

function normalizeStatus(status?: NodeUIStatus | string): NodeUIStatus {
  const normalized = String(status ?? '').split(':', 1)[0].trim().toLowerCase();
  if (['generating', 'running', 'queued', 'storyboard-generating'].includes(normalized)) {
    return 'generating';
  }
  if (['completed', 'done', 'success'].includes(normalized)) {
    return 'completed';
  }
  if (['failed', 'error'].includes(normalized)) {
    return 'failed';
  }
  return 'idle';
}

function getStatusMessage(status?: string): string | undefined {
  const separator = String(status ?? '').indexOf(':');
  return separator >= 0 ? String(status).slice(separator + 1).trim() || undefined : undefined;
}

export default function NodeStatusBadge({ nodeId, status, errorMessage, onRetry }: NodeStatusBadgeProps) {
  const [showError, setShowError] = useState(false);
  const runtimeStatus = useProjectStore((state) => (
    nodeId ? state.nodeStatusMap[nodeId] : undefined
  ));
  const resolvedStatus = normalizeStatus(runtimeStatus || status);
  const resolvedErrorMessage = errorMessage || getStatusMessage(runtimeStatus);
  const retry = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    if (nodeId) {
      window.dispatchEvent(new CustomEvent('canvas:retryNode', { detail: { nodeId } }));
    }
  };

  if (resolvedStatus === 'idle') return null;

  return (
    <>
      {resolvedStatus === 'generating' && <NodeGenerationWave />}
      <div className="absolute bottom-1 right-1 z-20">
        {resolvedStatus === 'generating' && (
          <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)]/90 text-[var(--color-accent)] rounded-[var(--r-full)] px-1.5 py-0.5 text-xs backdrop-blur-sm border border-[var(--color-border-default)] shadow-md">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-[var(--r-full)] bg-[var(--color-accent)] opacity-75" />
              <span className="relative inline-flex rounded-[var(--r-full)] h-2 w-2 bg-[var(--color-accent)]" />
            </span>
            <span>生成中...</span>
          </div>
        )}

        {resolvedStatus === 'completed' && (
          <div className="flex items-center justify-center bg-[var(--color-action-success)] text-[var(--color-accent)] rounded-[var(--r-full)] w-5 h-5 shadow-md">
            <Check size={12} strokeWidth={2} />
          </div>
        )}

        {resolvedStatus === 'failed' && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowError((prev) => !prev);
              }}
              className="flex items-center justify-center bg-[var(--color-action-danger)] text-[var(--color-accent)] rounded-[var(--r-full)] w-5 h-5 shadow-md hover:bg-[var(--color-action-hover)] transition-colors cursor-pointer"
              title={resolvedErrorMessage || '操作失败'}
            >
              <X size={12} strokeWidth={2} />
            </button>

            {showError && (
              <div
                className="absolute bottom-6 right-0 bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] p-2 min-w-[160px] max-w-[220px] shadow-lg"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-1.5">
                  <AlertCircle size={12} className="text-[var(--color-danger)] mt-0.5 shrink-0" />
                  <span className="text-xs text-[var(--color-workspace-text)] leading-tight break-words">
                    {resolvedErrorMessage || '操作失败'}
                  </span>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    retry();
                    setShowError(false);
                  }}
                  className="mt-1.5 w-full text-xs bg-[var(--color-workspace-hover)] hover:bg-[var(--color-workspace-border)] text-[var(--color-workspace-text)] rounded-[var(--r-sm)] px-1.5 py-1 transition-colors"
                >
                  重试
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
