import type { ReactNode } from 'react';

export type BadgeTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'accent';

export interface BadgeProps {
  tone?: BadgeTone;
  /** 显示一个状态圆点 */
  dot?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

const TONE_CLASS: Record<BadgeTone, string> = {
  success: 'admin-badge-success',
  warning: 'admin-badge-warning',
  danger: 'admin-badge-danger',
  info: 'admin-badge-info',
  neutral: 'admin-badge-neutral',
  accent: 'admin-badge-accent',
};

export default function Badge({
  tone = 'neutral',
  dot = false,
  icon,
  children,
  className,
}: BadgeProps) {
  return (
    <span className={`admin-badge ${TONE_CLASS[tone]}${className ? ` ${className}` : ''}`}>
      {dot && <span className="admin-badge-dot" aria-hidden="true" />}
      {icon}
      {children}
    </span>
  );
}
