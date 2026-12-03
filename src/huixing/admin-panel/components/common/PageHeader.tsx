import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useAdminPageMeta } from '../../hooks/useAdminPageMeta';

export interface PageHeaderProps {
  /** 页面标题；缺省时从导航元数据自动推导 */
  title?: ReactNode;
  /** 副标题/说明；缺省时从导航元数据自动推导 */
  description?: ReactNode;
  /** 标题前的图标；缺省时从导航元数据自动推导 */
  icon?: LucideIcon;
  /** 右侧操作区 */
  actions?: ReactNode;
  /** 标题上方（通常放面包屑） */
  breadcrumb?: ReactNode;
  /** 额外内容，渲染在标题下方 */
  children?: ReactNode;
  className?: string;
}

/**
 * 后台页面统一头部。
 *
 * 用法：
 *   <PageHeader actions={<Button>新建</Button>} />
 *   <PageHeader title="自定义标题" description="..." />
 *
 * 不传 title 时会自动读取当前路由对应的导航配置，
 * 这样新增页面只要在 config/navigation.ts 里登记一次即可。
 */
export default function PageHeader({
  title,
  description,
  icon,
  actions,
  breadcrumb,
  children,
  className,
}: PageHeaderProps) {
  const meta = useAdminPageMeta();
  const resolvedTitle = title ?? meta?.label ?? '';
  const resolvedDescription = description ?? meta?.description;
  const Icon = icon ?? meta?.icon;

  return (
    <div className={`admin-page-header${className ? ` ${className}` : ''}`}>
      <div className="admin-page-header-main">
        {breadcrumb}
        <h1 className="admin-page-title">
          {Icon && (
            <span className="admin-page-title-icon" aria-hidden="true">
              <Icon size={17} strokeWidth={1.9} />
            </span>
          )}
          <span>{resolvedTitle}</span>
        </h1>
        {resolvedDescription && (
          <p className="admin-page-description">{resolvedDescription}</p>
        )}
        {children}
      </div>
      {actions && <div className="admin-page-actions">{actions}</div>}
    </div>
  );
}
