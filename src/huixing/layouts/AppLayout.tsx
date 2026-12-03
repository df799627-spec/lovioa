import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, User, Crown, ChevronDown, BarChart3, Mic2 } from 'lucide-react';
import { useEffect, useState, useRef } from 'react';
import api from '../api/client';
import { useAuthStore } from '../store/useAuthStore';
import { useProjectStore } from '../store/useProjectStore';
import { displayProjectTitle } from '../lib/displayNames';
import { useChatStore } from '../store/chatStore';
import { useCardStore } from '../store/useCardStore';
import { clearAppLocalStorage } from '../lib/clearAppStorage';
import AnnouncementBanner from '../components/notifications/AnnouncementBanner';
import NotificationBell from '../components/notifications/NotificationBell';
import FeedbackButton from '../components/feedback/FeedbackButton';
import FloatingAiAssistant from '../components/ai/FloatingAiAssistant';
import SettingsPopover, { type SettingsSection } from '../components/settings/SettingsPopover';
import { isLocalRuntime, runtime } from '../lib/runtime';
import {
  GLASS_BACKGROUND_CHANGE_EVENT,
  GLASS_DEFAULT_BACKGROUND_IMAGE,
  getGlassBackgroundImage,
} from '../lib/theme';

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<{ nickname: string; email: string; credits?: number; avatar_url?: string } | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');
  const [glassBackgroundImage, setGlassBackgroundImage] = useState(() => getGlassBackgroundImage());
  const userMenuRef = useRef<HTMLDivElement>(null);
  const project = useProjectStore((s) => s.project);
  const fetchMe = useAuthStore((state) => state.fetchMe);
  const showWorkspaceProjectTitle = location.pathname.startsWith('/workspace/') && !!project?.title;
  const isWorkspaceRoute = location.pathname.startsWith('/workspace/');
  const isHomeRoute = location.pathname === '/' || location.pathname === '/projects';
  const isScrollablePageRoute = location.pathname === '/voice';
  const isStandalonePageRoute = isHomeRoute
    || location.pathname === '/vip'
    || location.pathname === '/usage'
    || location.pathname === '/voice'
    || location.pathname === '/profile'
    || isWorkspaceRoute;

  useEffect(() => {
    if (!api.isAuthenticated()) return;

    void fetchMe().then(() => {
      const nextUser = useAuthStore.getState().user;
      if (nextUser) setUser(nextUser);
    });
  }, [fetchMe]);

  const handleLogout = async () => {
    setShowLogoutConfirm(false);
    try {
      await api.post(`/comic/v2/auth/logout`);
    } catch {
      // Logout best-effort — still clear local state even if server is unreachable
    }
    api.setToken(null);
    useAuthStore.getState().clearUser();
    useProjectStore.getState().reset();
    useChatStore.getState().resetToWelcome();
    useCardStore.getState().reset();
    clearAppLocalStorage();
    navigate('/login');
  };

  // click outside to close user menu
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    if (showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showUserMenu]);

  useEffect(() => {
    if (!showUserMenu) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUserMenu(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showUserMenu]);

  useEffect(() => {
    const handleOpenSettings = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: SettingsSection }>).detail;
      const nextSection = detail?.section;
      if (
        nextSection === 'profile'
        || nextSection === 'security'
        || nextSection === 'models'
        || nextSection === 'preferences'
        || nextSection === 'shortcuts'
        || nextSection === 'membership'
        || nextSection === 'about'
      ) {
        setSettingsSection(nextSection);
      } else {
        setSettingsSection('profile');
      }
      setShowUserMenu(false);
      setShowSettings(true);
    };
    window.addEventListener('settings:open', handleOpenSettings);
    return () => window.removeEventListener('settings:open', handleOpenSettings);
  }, []);

  useEffect(() => {
    const syncGlassBackground = () => setGlassBackgroundImage(getGlassBackgroundImage());
    window.addEventListener(GLASS_BACKGROUND_CHANGE_EVENT, syncGlassBackground);
    return () => window.removeEventListener(GLASS_BACKGROUND_CHANGE_EVENT, syncGlassBackground);
  }, []);

  return (
    <div className={`app-layout ${isWorkspaceRoute ? 'h-full min-h-0' : 'min-h-screen'}${isScrollablePageRoute ? ' app-layout-scrollable' : ''} flex flex-col bg-[var(--color-workspace-bg)] text-[var(--color-workspace-text)]`}>
      <div className="theme-glass-background-layer" aria-hidden="true">
        <img
          src={glassBackgroundImage || GLASS_DEFAULT_BACKGROUND_IMAGE}
          alt=""
        />
      </div>
      <nav
        className={`app-global-nav relative z-20 flex items-center justify-between px-6 py-3 border-b border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)]${isHomeRoute ? ' app-global-nav-home' : ''}`}
        style={isStandalonePageRoute ? { display: 'none' } : undefined}
      >
        <Link to="/" className="text-lg font-bold tracking-wide">
          <span className="text-[var(--color-text-primary)]">绘星</span>
        </Link>
        {showWorkspaceProjectTitle && (
          <div
            className="flex items-center gap-2 px-4 py-2 rounded-[var(--r-full)] cursor-pointer font-medium text-base backdrop-blur-[10px] select-none transition hover:bg-[var(--color-accent-muted)]"
            style={{
              backgroundColor: 'var(--color-bg-elevated)',
              border: '1px solid var(--color-workspace-border)',
              color: 'var(--color-workspace-secondary)',
            }}
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 stroke-current fill-none stroke-2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            {displayProjectTitle(project?.title, '未命名项目')}
          </div>
        )}
        <div className="flex items-center gap-4">
          {isLocalRuntime && (
            <span
              title={runtime.dataPath ? `本地数据目录：${runtime.dataPath}` : '数据保存在本机'}
              className="hidden md:inline-flex items-center gap-1.5 rounded-[var(--r-full)] border border-[var(--color-workspace-border)] px-2.5 py-1 text-xs text-[var(--color-workspace-secondary)]"
            >
              <span className="h-1.5 w-1.5 rounded-[var(--r-full)] bg-[var(--color-status-success)]" />
              本地模式
            </span>
          )}
          <NotificationBell />
          {user ? (
            <>
              {/* VIP / Credits badge */}
              <button
                onClick={() => navigate('/vip')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-full)] text-xs border border-[var(--color-workspace-border)] text-[var(--color-workspace-secondary)] hover:border-[var(--color-brand-sub)] hover:text-[var(--color-brand-sub)] transition cursor-pointer"
              >
                <Crown size={14} className="text-[var(--color-canvas-accent)]" />
                {user.credits ?? '-'}
              </button>

              {/* User avatar + dropdown */}
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowUserMenu((open) => !open)}
                  className="account-nav-trigger flex items-center gap-2 cursor-pointer"
                  aria-label="打开用户菜单"
                  aria-haspopup="menu"
                  aria-expanded={showUserMenu}
                >
                  <span className="account-nav-avatar">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt="" />
                    ) : (
                      (user.nickname || user.email)[0]?.toUpperCase() || 'U'
                    )}
                  </span>
                  <span className="text-base text-[var(--color-workspace-secondary)] hidden sm:inline">
                    {user.nickname || user.email}
                  </span>
                  <ChevronDown size={12} className="text-[var(--color-workspace-secondary)] hidden sm:block" />
                </button>

                {showUserMenu && (
                  <div className="account-nav-menu" role="menu" aria-label="用户菜单">
                    <div className="account-nav-summary">
                      <span className="account-nav-summary-avatar">{(user.nickname || user.email)[0]?.toUpperCase() || 'U'}</span>
                      <div>
                        <strong>{user.nickname || '用户'}</strong>
                        <span>{user.email || ''}</span>
                      </div>
                    </div>
                    <div className="account-nav-menu-list">
                      <button type="button" role="menuitem" onClick={() => { setShowSettings(true); setSettingsSection('profile'); setShowUserMenu(false); }}>
                        <User size={14} /> 设置
                      </button>
                      <button type="button" role="menuitem" onClick={() => { navigate('/vip'); setShowUserMenu(false); }}>
                        <Crown size={14} /> 会员中心
                      </button>
                      <button type="button" role="menuitem" onClick={() => { navigate('/usage'); setShowUserMenu(false); }}>
                        <BarChart3 size={14} /> 用量统计
                      </button>
                      <button type="button" role="menuitem" onClick={() => { navigate('/voice'); setShowUserMenu(false); }}>
                        <Mic2 size={14} /> 语音工作台
                      </button>
                    </div>
                    <div className="account-nav-menu-divider" />
                    <button type="button" role="menuitem" className="is-danger" onClick={() => { setShowLogoutConfirm(true); setShowUserMenu(false); }}>
                      <LogOut size={14} /> 退出登录
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <Link to="/login" className="text-base text-[var(--color-brand-sub)] hover:underline">
              登录
            </Link>
          )}
        </div>
      </nav>
      <div
        className="app-announcement relative z-20"
        style={isStandalonePageRoute ? { display: 'none' } : undefined}
      >
        <AnnouncementBanner />
      </div>

      {/* Logout confirm dialog */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-[var(--color-overlay)]/80 px-4">
          <div className="bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-md)] p-6 max-w-sm w-full shadow-2xl">
            <div className="text-base font-medium text-[var(--color-workspace-text)] mb-2">确认退出</div>
            <div className="text-xs text-[var(--color-workspace-secondary)] mb-5">确定要退出登录吗？</div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={handleLogout}
                className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-danger)] text-[var(--color-danger-contrast)] hover:bg-[var(--color-action-hover)] cursor-pointer"
              >
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}

      <main className={`app-main relative z-0 min-h-0 flex flex-col ${isWorkspaceRoute ? 'app-main-workspace h-full flex-none p-0 overflow-hidden' : `flex-1 ${isStandalonePageRoute ? 'p-0' : 'p-6'}`} ${isHomeRoute ? 'app-main-home' : ''}${isScrollablePageRoute ? ' app-main-scrollable' : ''}`}>
        {isWorkspaceRoute ? (
          <div className="absolute inset-0 min-h-0">
            <Outlet />
          </div>
        ) : (
          <div className="relative flex-1 min-h-0">
            <Outlet />
          </div>
        )}
      </main>
      <SettingsPopover
        open={showSettings}
        initialSection={settingsSection}
        onClose={() => setShowSettings(false)}
      />
      {!isWorkspaceRoute && (
        <>
          <FloatingAiAssistant />
          <FeedbackButton />
        </>
      )}
    </div>
  );
}
