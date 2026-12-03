import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAdminSession } from '../../hooks/useAdminSession';
import { roleCanAccess, type AdminRouteMeta } from '../../config/navigation';

/**
 * 路由级角色守卫。
 *
 * 之前只有侧边栏做角色过滤，手输 URL 仍可进入。
 * 这里做实质拦截，越权时展示 403 而不是静默渲染页面。
 */
export default function RequireRole({
  roles,
  children,
}: {
  roles: string[];
  children: ReactNode;
}) {
  const { role, user } = useAdminSession();

  // 尚未完成登录态读取时不拦截，交给 AdminGuard 处理
  if (!user) return <>{children}</>;

  const meta = { roles } as Pick<AdminRouteMeta, 'roles'>;
  if (!roleCanAccess(role, meta)) {
    return <ForbiddenPage requiredRoles={roles} currentRole={role} />;
  }

  return <>{children}</>;
}

export function ForbiddenPage({
  requiredRoles,
  currentRole,
}: {
  requiredRoles?: string[];
  currentRole?: string;
}) {
  const label = (value: string) =>
    value === 'superadmin' ? '超级管理员' : value === 'admin' ? '管理员' : value;

  return (
    <div className="admin-page">
      <div className="admin-card admin-card-padded">
        <div className="admin-empty" role="alert">
          <span
            className="admin-empty-icon"
            style={{ color: 'var(--admin-danger)', background: 'var(--admin-danger-muted)' }}
            aria-hidden="true"
          >
            <ShieldAlert size={20} strokeWidth={1.75} />
          </span>
          <span className="admin-empty-title">没有访问权限</span>
          <span className="admin-empty-description">
            当前账号角色为「{label(currentRole || '未知')}」，
            该页面需要{requiredRoles?.map(label).join(' 或 ') || '更高'}权限。
            如需访问，请联系超级管理员授权。
          </span>
        </div>
      </div>
    </div>
  );
}

/** 未登录时跳转到登录页 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const token = localStorage.getItem('adminToken');
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
