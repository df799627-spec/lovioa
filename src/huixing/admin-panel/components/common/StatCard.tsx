import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

export interface StatCardProps {
  title: string;
  value: ReactNode;
  icon?: LucideIcon;
  trend?: { value: string; positive: boolean };
  loading?: boolean;
  /** 点击卡片时触发（会让卡片可聚焦、可键盘激活） */
  onClick?: () => void;
  /** 数值后缀，如 "次"、"分" */
  suffix?: string;
}

export default function StatCard({
  title,
  value,
  icon: Icon,
  trend,
  loading,
  onClick,
  suffix,
}: StatCardProps) {
  if (loading) {
    return (
      <div className="admin-stat" aria-busy="true">
        <div className="admin-skeleton" style={{ height: 14, width: '55%' }} />
        <div className="admin-skeleton" style={{ height: 26, width: '38%' }} />
      </div>
    );
  }

  const interactive = Boolean(onClick);

  return (
    <div
      className="admin-stat"
      onClick={onClick}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      style={interactive ? { cursor: 'pointer' } : undefined}
    >
      <div className="admin-stat-label">
        <span>{title}</span>
        {Icon && (
          <span className="admin-stat-icon" aria-hidden="true">
            <Icon size={16} strokeWidth={1.85} />
          </span>
        )}
      </div>
      <div className="admin-stat-value">
        <span>{value}</span>
        {suffix && (
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--admin-text-tertiary)' }}>
            {suffix}
          </span>
        )}
        {trend && (
          <span className={`admin-stat-trend ${trend.positive ? 'admin-stat-trend-up' : 'admin-stat-trend-down'}`}>
            {trend.positive ? (
              <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" />
            ) : (
              <ArrowDownRight size={12} strokeWidth={2} aria-hidden="true" />
            )}{' '}
            {trend.value}
          </span>
        )}
      </div>
    </div>
  );
}

/** 把一组 StatCard 摆成响应式网格 */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="admin-stat-grid">{children}</div>;
}
