import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface BreadcrumbItem {
  label: ReactNode;
  path?: string;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
}

export default function Breadcrumb({ items }: BreadcrumbProps) {
  return (
    <nav className="admin-breadcrumb" aria-label="面包屑">
      {items.map((item, index) => (
        <span key={index} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          {index > 0 && (
            <span className="admin-breadcrumb-sep" aria-hidden="true">
              <ChevronRight size={14} strokeWidth={2} />
            </span>
          )}
          {item.path ? (
            <Link to={item.path} className="admin-breadcrumb-link">
              {item.label}
            </Link>
          ) : (
            <span className="admin-breadcrumb-current" aria-current="page">
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
