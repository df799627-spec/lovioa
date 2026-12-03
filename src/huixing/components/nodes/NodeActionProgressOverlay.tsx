import { Loader2 } from 'lucide-react';

interface ActionProgressOverlayProps {
  actionLabel: string;
  progress: { message?: string; percent?: number };
  onCancel?: () => void;
}

export default function NodeActionProgressOverlay({ actionLabel, progress, onCancel }: ActionProgressOverlayProps) {
  return (
    <div
      className="canvas-action-progress-overlay absolute inset-0 z-20 flex flex-col items-center justify-center rounded-[var(--r-sm)]"
      onDoubleClick={e => e.stopPropagation()}
    >
      <Loader2 size={20} className="animate-spin text-[var(--color-workspace-text)] mb-2" />
      <span className="text-xs text-[var(--color-workspace-text)] font-medium mb-1">{actionLabel}</span>
      {progress.message && (
        <span className="text-xs text-[var(--color-workspace-secondary)] text-center px-4 mb-2">{progress.message}</span>
      )}
      {progress.percent != null && (
        <div className="w-4/5 h-1 rounded-[var(--r-full)] bg-[var(--color-workspace-hover)] overflow-hidden">
          <div
            className="h-full bg-[var(--color-workspace-text)] rounded-[var(--r-full)] transition-all duration-300"
            style={{ width: Math.min(progress.percent, 100) + '%' }}
          />
        </div>
      )}
      {onCancel && (
        <button
          onClick={e => { e.stopPropagation(); onCancel(); }}
          className="mt-2 px-3 py-1 text-xs rounded-[var(--r-full)] bg-[var(--color-workspace-hover)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-border)] hover:text-[var(--color-workspace-text)] transition cursor-pointer"
        >
          取消
        </button>
      )}
    </div>
  );
}
