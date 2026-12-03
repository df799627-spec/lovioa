import { useProjectStore } from '../../store/useProjectStore';

interface LeaveConfirmDialogProps {
  isOpen: boolean;
  pendingNav: string | null;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

export default function LeaveConfirmDialog({
  isOpen,
  pendingNav,
  onClose,
  onNavigate,
}: LeaveConfirmDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center bg-[var(--color-overlay)] px-4"
      onClick={() => { onClose(); }}
    >
      <div
        className="bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)] rounded-[var(--r-md)] p-6 max-w-sm w-full shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-base font-medium text-[var(--color-workspace-text)] mb-2">未保存的更改</div>
        <div className="text-xs text-[var(--color-workspace-secondary)] mb-5">你有未保存的更改，确定要离开吗？</div>
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => { onClose(); }}
            className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] border border-[var(--color-border-default)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
          >
            取消
          </button>
          <button
            onClick={() => {
              useProjectStore.getState().persistCanvasState();
              onClose();
              if (pendingNav) onNavigate(pendingNav);
            }}
            className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:opacity-90 cursor-pointer"
          >
            保存并离开
          </button>
          <button
            onClick={() => { onClose(); if (pendingNav) onNavigate(pendingNav); }}
            className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] bg-transparent border border-[var(--color-border-default)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            不保存离开
          </button>
        </div>
      </div>
    </div>
  );
}
