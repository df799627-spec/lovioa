import React from 'react';
import { AlertTriangle, RefreshCw, X, MessageSquare } from 'lucide-react';
import CardShell from './CardShell';

// ── Types ──────────────────────────────────────────────────────────
export interface ErrorCardData {
  title: string;
  message: string;
  errorCode?: string;
  retryCount?: number;
  canRetry: boolean;
}

interface ErrorCardProps {
  data: ErrorCardData;
  onRetry: () => void;
  onDismiss: () => void;
  onFeedback?: () => void;
}

// ── Component ───────────────────────────────────────────────────────
const ErrorCard: React.FC<ErrorCardProps> = ({ data, onRetry, onDismiss, onFeedback }) => {
  const { title, message, errorCode, retryCount, canRetry } = data;

  return (
    <CardShell
      title={title}
      icon={<AlertTriangle size={20} color="var(--color-danger)" />}
      headerExtra={
        <button onClick={onDismiss}
          style={{
            background: 'transparent', border: '1px solid var(--color-border-default)',
            color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: 'var(--spacing-1)', borderRadius: 'var(--r-sm)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.2s ease',
          }}
          aria-label="关闭">
          <X size={14} />
        </button>
      }
      actions={
        <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
          {canRetry && (
            <button onClick={onRetry}
              style={{
                display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-4)',
                fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-on-solid)',
                background: 'var(--color-danger)', border: 'none', borderRadius: 'var(--r-sm)',
                cursor: 'pointer', transition: 'all 0.2s ease',
              }}>
              <RefreshCw size={14} />
              重新生成
            </button>
          )}
          {onFeedback && (
            <button onClick={onFeedback} aria-label="提供反馈"
              style={{
                display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-4)',
                fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--color-text-secondary)',
                backgroundColor: 'transparent', border: '1px solid var(--color-border-default)',
                borderRadius: 'var(--r-sm)', cursor: 'pointer', transition: 'all 0.2s ease',
              }}>
              <MessageSquare size={14} />
              反馈
            </button>
          )}
        </div>
      }
    >
      {/* Body */}
      <p style={{ margin: '0 0 var(--spacing-2) 0', fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
        {message}
      </p>

      {errorCode && (
        <p style={{ margin: '0 0 var(--spacing-2) 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', fontFamily: 'var(--font-mono)', background: 'var(--color-danger-muted)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-1) var(--spacing-2)', width: 'fit-content' }}>
          Error code: {errorCode}
        </p>
      )}

      {retryCount !== undefined && retryCount > 0 && (
        <p style={{ margin: '0 0 var(--spacing-3) 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-1) var(--spacing-2)', width: 'fit-content' }}>
          重试次数：{retryCount}
        </p>
      )}
    </CardShell>
  );
};

export default ErrorCard;
