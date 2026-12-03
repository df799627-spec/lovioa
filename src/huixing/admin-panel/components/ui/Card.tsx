import type { ReactNode } from 'react';

export interface CardProps {
  children: ReactNode;
  /** 直接给内容加内边距（不带 header 时用） */
  padded?: boolean;
  className?: string;
}

export function Card({ children, padded = false, className }: CardProps) {
  return (
    <div className={`admin-card${padded ? ' admin-card-padded' : ''}${className ? ` ${className}` : ''}`}>
      {children}
    </div>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
}

export function CardHeader({ title, description, actions, icon }: CardHeaderProps) {
  return (
    <div className="admin-card-header">
      <div>
        <h3 className="admin-card-title">
          {icon}
          {title}
        </h3>
        {description && <p className="admin-page-description">{description}</p>}
      </div>
      {actions && <div className="admin-page-actions">{actions}</div>}
    </div>
  );
}

export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`admin-card-body${className ? ` ${className}` : ''}`}>{children}</div>;
}

/** 详情页常见的键值行 */
export function KeyValueRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="admin-kv-row">
      <span className="admin-kv-key">{label}</span>
      <span className="admin-kv-value">{children}</span>
    </div>
  );
}

export function KeyValueList({ children }: { children: ReactNode }) {
  return <div className="admin-kv-list">{children}</div>;
}
