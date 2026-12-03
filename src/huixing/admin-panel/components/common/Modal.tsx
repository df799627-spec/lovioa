import { useEffect } from 'react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  closeOnBackdropClick?: boolean;
}

export default function Modal({ isOpen, onClose, title, children, closeOnBackdropClick = true }: ModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="admin-modal-backdrop"
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--color-overlay)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
      onClick={closeOnBackdropClick ? onClose : undefined}
    >
      <div
        className="admin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title || '对话框'}
        style={{
          background: 'var(--color-workspace-panel)',
          border: '1px solid var(--color-workspace-border)',
          borderRadius: 'var(--r-lg)',
          padding: 'var(--spacing-6)',
          maxWidth: '90vw',
          maxHeight: '90vh',
          overflow: 'auto',
          minWidth: 400,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <h3
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 700,
              margin: '0 0 var(--spacing-4)',
              color: 'var(--color-brand-text)',
            }}
          >
            {title}
          </h3>
        )}
        {children}
      </div>
    </div>
  );
}
