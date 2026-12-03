import Modal from './Modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'default';
  loading?: boolean;
  children?: React.ReactNode;
}

export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = '确认',
  cancelText = '取消',
  variant = 'default',
  loading = false,
  children,
}: ConfirmDialogProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <p
        style={{
          fontSize: 'var(--text-base)',
          color: 'var(--color-workspace-secondary)',
          marginBottom: 'var(--spacing-6)',
        }}
      >
        {message}
      </p>
      {children}
      <div style={{ display: 'flex', gap: 'var(--spacing-3)', justifyContent: 'flex-end', marginTop: children ? 16 : 0 }}>
        <button
          onClick={onClose}
          disabled={loading}
          style={{
            padding: 'var(--spacing-2) var(--spacing-5)',
            borderRadius: 'var(--r-md)',
            border: '1px solid var(--color-workspace-border)',
            background: 'transparent',
            color: 'var(--color-workspace-secondary)',
            cursor: loading ? 'not-allowed' : 'pointer',
            fontSize: 'var(--text-base)',
            opacity: loading ? 0.6 : 1,
          }}
        >
          {cancelText}
        </button>
        <button
          onClick={onConfirm}
          disabled={loading}
          style={{
            padding: 'var(--spacing-2) var(--spacing-5)',
            borderRadius: 'var(--r-md)',
            border: 'none',
            background: variant === 'danger'
              ? 'var(--color-status-danger-solid)'
              : 'var(--color-accent)',
            color: variant === 'danger'
              ? 'var(--color-danger-contrast)'
              : 'var(--color-accent-contrast)',
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
            fontSize: 'var(--text-base)',
            fontWeight: 600,
          }}
        >
          {loading ? '处理中...' : confirmText}
        </button>
      </div>
    </Modal>
  );
}
