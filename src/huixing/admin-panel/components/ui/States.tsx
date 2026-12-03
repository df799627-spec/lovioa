import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, Inbox, RotateCw } from 'lucide-react';
import Button from './Button';

export interface EmptyStateProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  /** 紧凑模式，用于卡片内部 */
  compact?: boolean;
}

export default function EmptyState({
  title = '暂无数据',
  description,
  icon: Icon = Inbox,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div className="admin-empty" style={compact ? { padding: 'var(--spacing-8) var(--spacing-4)' } : undefined}>
      <span className="admin-empty-icon" aria-hidden="true">
        <Icon size={20} strokeWidth={1.75} />
      </span>
      <span className="admin-empty-title">{title}</span>
      {description && <span className="admin-empty-description">{description}</span>}
      {action}
    </div>
  );
}

export interface ErrorStateProps {
  message?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
}

export function ErrorState({
  message = '加载失败，请稍后重试',
  onRetry,
  retrying = false,
}: ErrorStateProps) {
  return (
    <div className="admin-error-state" role="alert">
      <AlertTriangle size={20} strokeWidth={1.75} aria-hidden="true" />
      <span>{message}</span>
      {onRetry && (
        <Button
          size="sm"
          variant="secondary"
          loading={retrying}
          icon={<RotateCw size={14} strokeWidth={2} />}
          onClick={onRetry}
        >
          重试
        </Button>
      )}
    </div>
  );
}

/** 骨架块，用于局部加载占位 */
export function Skeleton({
  width = '100%',
  height = 14,
  radius,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
}) {
  return (
    <div
      className="admin-skeleton"
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}
