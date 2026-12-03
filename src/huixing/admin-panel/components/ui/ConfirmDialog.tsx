import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Modal from './Modal';
import Button from './Button';

export type ConfirmTone = 'default' | 'danger';

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  message?: ReactNode;
  /** 额外说明/告警，展示为提示条 */
  notice?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  loading?: boolean;
  children?: ReactNode;
  /**
   * 高危操作二次确认：要求用户输入完全一致的字符串才可提交。
   * 例如删除用户时要求输入其邮箱。
   */
  requireTypedConfirmation?: string;
  typedConfirmationLabel?: ReactNode;
}

/**
 * 统一的确认弹窗，取代 window.confirm。
 * 支持输入型二次确认（requireTypedConfirmation）。
 */
export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  notice,
  confirmText = '确认',
  cancelText = '取消',
  tone = 'default',
  loading = false,
  children,
  requireTypedConfirmation,
  typedConfirmationLabel = '请输入以下内容以确认',
}: ConfirmDialogProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');

  // 每次打开时清空输入并聚焦
  useEffect(() => {
    if (!isOpen) {
      setTyped('');
      return;
    }
    if (requireTypedConfirmation) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, requireTypedConfirmation]);

  const typedOk = !requireTypedConfirmation || typed.trim() === requireTypedConfirmation;

  const handleConfirm = async () => {
    if (!typedOk) return;
    await onConfirm();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelText}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger-solid' : 'primary'}
            loading={loading}
            disabled={!typedOk}
            onClick={handleConfirm}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      {message && (
        <p
          style={{
            margin: 0,
            fontSize: 'var(--text-base)',
            color: 'var(--admin-text-secondary)',
            lineHeight: 1.6,
          }}
        >
          {message}
        </p>
      )}
      {notice && (
        <div
          role="note"
          style={{
            marginTop: 'var(--spacing-3)',
            padding: 'var(--spacing-2) var(--spacing-3)',
            borderRadius: 'var(--r-md)',
            border: '1px solid var(--admin-warning-border)',
            background: 'var(--admin-warning-muted)',
            color: 'var(--admin-warning)',
            fontSize: 'var(--text-xs)',
            lineHeight: 1.6,
          }}
        >
          {notice}
        </div>
      )}
      {children}
      {requireTypedConfirmation && (
        <div className="admin-field" style={{ marginTop: 'var(--spacing-4)' }}>
          <label className="admin-label" htmlFor={inputId}>
            {typedConfirmationLabel}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            className="admin-input"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <code className="admin-mono admin-text-tertiary">{requireTypedConfirmation}</code>
        </div>
      )}
    </Modal>
  );
}
