import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';
import GlobalSearch from '../common/GlobalSearch';
import AdminSidebar from './AdminSidebar';
import { initTheme, toggleTheme } from '../../../lib/theme';
import { visibleNavGroups } from '../../config/navigation';
import { useAdminSession } from '../../hooks/useAdminSession';
import api from '../../api/client';

const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

/** `g` 组合键的目标页面；沿用历史映射以保持管理员既有肌肉记忆。 */
const SHORTCUT_PATHS: Record<string, string> = {
  d: '/',
  u: '/users',
  p: '/projects',
  s: '/skills',
  c: '/credits',
  r: '/review',
  f: '/feedback',
  m: '/monitor',
  n: '/notifications',
  t: '/storage',
  l: '/audit-logs',
};

export default function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, role } = useAdminSession();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const lastActivity = useRef(Date.now());

  useEffect(() => {
    setTheme(initTheme());
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const navGroups = useMemo(() => visibleNavGroups(role), [role]);

  // ---- 会话超时 ----
  useEffect(() => {
    const checkSession = () => {
      if (Date.now() - lastActivity.current > SESSION_TIMEOUT_MS) {
        api.setRuntimeToken(null, 'admin');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminUser');
        localStorage.removeItem('admin_refresh_token');
        navigate('/login');
      }
    };
    const interval = window.setInterval(checkSession, 60_000);
    return () => window.clearInterval(interval);
  }, [navigate]);

  useEffect(() => {
    const update = () => {
      lastActivity.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click'];
    events.forEach((event) => window.addEventListener(event, update));
    return () => events.forEach((event) => window.removeEventListener(event, update));
  }, []);

  // ---- 快捷键 ----
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return;
      }

      // g + 字母快速跳转：沿用原有映射，避免改变既有肌肉记忆
      if (event.key === 'g') {
        const onNextKey = (next: KeyboardEvent) => {
          window.removeEventListener('keydown', onNextKey);
          const path = SHORTCUT_PATHS[next.key];
          if (path) {
            next.preventDefault();
            navigate(path);
          }
        };
        window.addEventListener('keydown', onNextKey);
        window.setTimeout(() => window.removeEventListener('keydown', onNextKey), 1500);
      }

      // [ 折叠侧边栏
      if (event.key === '[') {
        setCollapsed((value) => !value);
      }
    },
    [navigate],
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  const handleLogout = () => {
    api.setRuntimeToken(null, 'admin');
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminUser');
    localStorage.removeItem('admin_refresh_token');
    navigate('/login');
  };

  const roleLabel =
    role === 'superadmin' ? '超级管理员' : role === 'admin' ? '管理员' : '成员';
  const initial = (user?.email || 'A').slice(0, 1).toUpperCase();

  return (
    <div className="admin-shell admin-scope">
      {mobileNavOpen && (
        <button
          className="admin-mobile-overlay"
          type="button"
          aria-label="关闭导航菜单"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <AdminSidebar
        groups={navGroups}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((value) => !value)}
        mobileOpen={mobileNavOpen}
        onNavigate={() => setMobileNavOpen(false)}
      />

      <div className="admin-main">
        <header className="admin-header">
          <button
            className="admin-mobile-menu-button"
            type="button"
            aria-label="打开导航菜单"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={16} strokeWidth={2} />
          </button>

          <GlobalSearch />
          <div className="admin-header-spacer" />

          <div className="admin-header-actions">
            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-btn-icon"
              title={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
              aria-label={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
              onClick={() => setTheme(toggleTheme())}
            >
              {theme === 'dark' ? (
                <Sun size={16} strokeWidth={1.75} />
              ) : (
                <Moon size={16} strokeWidth={1.75} />
              )}
            </button>

            <div className="admin-header-divider" aria-hidden="true" />

            <div className="admin-user-chip" title={user?.email}>
              <span className="admin-user-avatar" aria-hidden="true">
                {initial}
              </span>
              <span className="admin-user-meta">
                <span className="admin-user-email">{user?.email || '未知账号'}</span>
                <span className="admin-user-role">{roleLabel}</span>
              </span>
            </div>

            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-btn-icon"
              title="退出登录"
              aria-label="退出登录"
              onClick={handleLogout}
            >
              <LogOut size={16} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
