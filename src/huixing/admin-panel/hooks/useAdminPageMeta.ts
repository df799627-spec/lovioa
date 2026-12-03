import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ADMIN_HIDDEN_ROUTES, ADMIN_ROUTES, type AdminRouteMeta } from '../config/navigation';

const APP_NAME = '绘星管理后台';

function matchPath(pattern: string, pathname: string): boolean {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);
  if (patternParts.length !== pathParts.length) return false;
  return patternParts.every((part, index) => part.startsWith(':') || part === pathParts[index]);
}

/**
 * 把当前路由映射到导航元数据，并同步 document.title。
 * 页面无需再各自写 useEffect(() => { document.title = ... })。
 */
export function useAdminPageMeta(): AdminRouteMeta | undefined {
  const { pathname } = useLocation();

  const meta =
    ADMIN_ROUTES.find((item) => item.path === pathname)
    ?? ADMIN_HIDDEN_ROUTES.find((item) => matchPath(item.path, pathname))
    ?? ADMIN_ROUTES
      .filter((item) => item.path !== '/' && pathname.startsWith(`${item.path}/`))
      .sort((a, b) => b.path.length - a.path.length)[0];

  useEffect(() => {
    document.title = meta ? `${meta.title ?? meta.label} - ${APP_NAME}` : APP_NAME;
  }, [meta]);

  return meta;
}

/** 只取当前页标题，不做匹配副作用 */
export function useAdminPageTitle(fallback = APP_NAME): string {
  const meta = useAdminPageMeta();
  return meta ? `${meta.title ?? meta.label} - ${APP_NAME}` : fallback;
}
