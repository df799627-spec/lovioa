import { useEffect, useRef } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { useOverlayDismiss } from '../hooks/useOverlayDismiss';
import './confirm-dialog.css';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  loading = false,
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  // 处理中不允许用 Esc / 点遮罩关掉，避免用户在刷新状态未知时丢失反馈。
  useOverlayDismiss(open, onCancel, !loading);

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="ui-overlay">
      <section
        className="ui-overlay__panel confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
      >
        <header className="ui-overlay__header confirm-dialog__header">
          <span className={`ui-overlay__state-mark${danger ? ' is-danger' : ''}`}>
            <AlertTriangle size={18} />
          </span>
          <div className="ui-overlay__heading">
            <h2 id="confirm-dialog-title" className="ui-overlay__title">{title}</h2>
            <p id="confirm-dialog-message" className="ui-overlay__description confirm-dialog__message">{message}</p>
          </div>
          <button
            type="button"
            className="ui-overlay__close"
            aria-label="关闭确认对话框"
            onClick={onCancel}
            disabled={loading}
          >
            <X size={16} />
          </button>
        </header>
        <footer className="ui-overlay__footer">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--secondary"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            {loading ? '处理中…' : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  );
}
