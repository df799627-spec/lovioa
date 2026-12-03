import {
  Home,
  FolderOpen,
  Library,
  Users,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  BarChart3,
  Crown,
  LogOut,
  Mail,
  MessageSquare,
  Plus,
  Search,
  User,
  Sun,
  Moon,
} from 'lucide-react';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjectStore } from '../../store/useProjectStore';
import { useAuthStore } from '../../store/useAuthStore';
import api from '../../api/client';
import { displayProjectTitle, displaySessionTitle } from '../../lib/displayNames';

export type HomeView = 'home' | 'projects' | 'materials' | 'skills' | 'experts';

interface SidebarItem {
  id: HomeView;
  label: string;
  icon: React.ReactNode;
}

interface SessionItem {
  id: string;
  title?: string;
  project_title?: string | null;
  projectTitle?: string | null;
  agent_type?: string | null;
  agentType?: string | null;
  updatedAt?: number | string | null;
}

interface HomeSidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  activeView: HomeView;
  onViewChange: (view: HomeView) => void;
  onNewChat: () => void;
  userName?: string;
  credits?: number;
  hasActiveProject?: boolean;
  sessions?: SessionItem[];
  activeAgentType?: 'comic' | 'novel';
  activeSessionId?: string | null;
  onSessionSelect?: (sessionId: string) => void;
  onSessionRename?: (sessionId: string, title: string) => void | Promise<void>;
  onSearchClick?: () => void;
  onThemeClick?: () => void;
  onSettings?: () => void;
  isDarkTheme?: boolean;
  userEmail?: string;
  userAvatar?: string;
  isAuthenticated?: boolean;
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'home', label: '首页', icon: <Home size={20} /> },
  { id: 'projects', label: '项目列表', icon: <FolderOpen size={20} /> },
  { id: 'materials', label: '素材库', icon: <Library size={20} /> },
  { id: 'skills', label: '创作模式', icon: <StudioAICoreIcon size={20} /> },
  { id: 'experts', label: 'AI 专家', icon: <Users size={20} /> },
];

function formatSessionTime(t: number | string | null | undefined): string {
  if (!t) return '';
  const d = typeof t === 'number' ? new Date(t * 1000) : new Date(t);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}天前`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export default function HomeSidebar({
  collapsed,
  onToggle,
  activeView,
  onViewChange,
  onNewChat,
  userName,
  credits = 0,
  hasActiveProject: _hasActiveProject,
  sessions = [],
  activeAgentType = 'comic',
  activeSessionId,
  onSessionSelect,
  onSessionRename,
  onSearchClick,
  onThemeClick,
  onSettings,
  isDarkTheme = true,
  userEmail,
  userAvatar,
  isAuthenticated = Boolean(userName),
}: HomeSidebarProps) {
  const navigate = useNavigate();
  const [contextMenu, setContextMenu] = useState<{ sessionId: string; x: number; y: number } | null>(null);
  const [editingSession, setEditingSession] = useState<{ id: string; title: string } | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [userMenuPosition, setUserMenuPosition] = useState({ left: 10, bottom: 72 });
  const editInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);

  const navItemPadding = 10;
  const navItemHPadding = 12;
  const sectionGap = 24;

  useEffect(() => {
    if (!editingSession) return;
    const frame = window.requestAnimationFrame(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingSession]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('click', closeMenu);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', closeMenu);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!showUserMenu) return;

    const updateMenuPosition = () => {
      const anchor = userMenuButtonRef.current?.getBoundingClientRect();
      if (!anchor) return;

      const menuWidth = 232;
      setUserMenuPosition({
        left: Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8)),
        bottom: Math.max(8, window.innerHeight - anchor.top + 8),
      });
    };
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowUserMenu(false);
    };

    updateMenuPosition();
    const frame = window.requestAnimationFrame(updateMenuPosition);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updateMenuPosition);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updateMenuPosition);
    };
  }, [collapsed, showUserMenu]);

  const saveSessionTitle = () => {
    if (!editingSession) return;
    const title = editingSession.title.trim();
    if (title) {
      void onSessionRename?.(editingSession.id, title);
    }
    setEditingSession(null);
  };

  const visibleSessions = sessions.filter((session) => (
    String(session.agent_type ?? session.agentType ?? 'comic').trim().toLowerCase() === activeAgentType
  ));

  const closeUserMenu = () => setShowUserMenu(false);
  const navigateFromUserMenu = (path: string) => {
    closeUserMenu();
    navigate(path);
  };
  const openSettingsFromUserMenu = () => {
    closeUserMenu();
    onSettings?.();
  };
  const openHomeFromUserMenu = () => {
    closeUserMenu();
    onViewChange('home');
    navigate('/');
  };
  const handleLogout = () => {
    api.setToken(null);
    useAuthStore.getState().clearUser();
    useProjectStore.getState().reset();
    navigate('/login');
  };
  const avatarInitial = userName?.trim()?.[0]?.toUpperCase() || 'U';

  // ===== Top bar: brand (left) + action icons (right) =====
  const topBar = (
    <div
      className="home-sidebar-topbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: collapsed ? 'center' : 'space-between',
        padding: collapsed ? '0' : '0 0 0 2px',
        minHeight: 36,
        marginBottom: 'var(--spacing-5)',
        flexShrink: 0,
        gap: 'var(--spacing-1)',
      }}
    >
      {!collapsed && (
        <span style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--color-text-primary)', whiteSpace: 'nowrap', letterSpacing: '0.5px' }}>
          绘星
        </span>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        {!collapsed && (
          <button
            onClick={onSearchClick}
            title="搜索"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-text-muted)',
              cursor: 'pointer',
              padding: 'var(--spacing-1)',
              borderRadius: 'var(--r-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-muted)'; }}
          >
            <Search size={16} />
          </button>
        )}
        {!collapsed && (
          <button
            onClick={onThemeClick}
            title={isDarkTheme ? '切换亮色主题' : '切换暗色主题'}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-text-muted)',
              cursor: 'pointer',
              padding: 'var(--spacing-1)',
              borderRadius: 'var(--r-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-muted)'; }}
          >
            {isDarkTheme ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        )}
        <button
          onClick={onToggle}
          title={collapsed ? '展开' : '折叠'}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-muted)',
            cursor: 'pointer',
            padding: 'var(--spacing-1)',
            borderRadius: 'var(--r-sm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'color 0.15s',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-muted)'; }}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
    </div>
  );

  // ===== Navigation items =====
  const navItems = (
    <div className="home-sidebar-nav" style={{ display: 'flex', flexDirection: 'column', gap: 2, marginBottom: sectionGap, flexShrink: 0 }}>
      {SIDEBAR_ITEMS.map((item) => {
        const isActive = activeView === item.id;
        return (
          <button
            key={item.id}
            onClick={() => onViewChange(item.id)}
            title={collapsed ? item.label : undefined}
            aria-label={item.label}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'flex-start',
              gap: 'var(--spacing-3)',
              padding: collapsed ? `${navItemPadding}px 0` : `${navItemPadding}px ${navItemHPadding}px`,
              borderRadius: 'var(--r-md)',
              border: 'none',
              background: isActive ? 'var(--color-accent-muted)' : 'transparent',
              color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              cursor: 'pointer',
              fontSize: 'var(--text-base)',
              fontWeight: isActive ? 500 : 400,
              transition: 'all 0.12s ease',
              whiteSpace: 'nowrap',
              width: '100%',
              fontFamily: 'inherit',
            }}
            onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--color-accent-muted)'; }}
            onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
          >
            {item.icon}
            {!collapsed && <span>{item.label}</span>}
          </button>
        );
      })}
    </div>
  );

  // ===== Session history =====
  const sessionList = !collapsed && (
    <div className="home-sidebar-sessions" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: `0 ${navItemHPadding}px 6px ${navItemHPadding}px` }}>
        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text-muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
          对话历史
        </span>
        <button
          onClick={onNewChat}
          title="新建会话"
          aria-label="新建会话"
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--color-text-muted)',
            cursor: 'pointer',
            padding: 'var(--spacing-1)',
            borderRadius: 'var(--r-sm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'color 0.15s',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-muted)'; }}
        >
          <Plus size={14} />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
        {visibleSessions.length === 0 ? (
          <div style={{ padding: `24px ${navItemHPadding}px`, textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
            暂无{activeAgentType === 'novel' ? '小说' : '漫剧'}对话记录
          </div>
        ) : (
          visibleSessions.slice(0, 50).map((session) => {
            const isActive = session.id === activeSessionId;
            const isEditing = editingSession?.id === session.id;
            return (
              <button
                key={session.id}
                onClick={() => onSessionSelect?.(session.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setEditingSession(null);
                  setContextMenu({
                    sessionId: session.id,
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                  padding: `${navItemPadding}px ${navItemHPadding}px`,
                  borderRadius: 'var(--r-md)',
                  border: 'none',
                  background: isActive ? 'var(--color-accent-muted)' : 'transparent',
                  color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontSize: 'var(--text-base)',
                  textAlign: 'left',
                  transition: 'background 0.12s ease',
                  width: '100%',
                  fontFamily: 'inherit',
                }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--color-accent-muted)'; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
              >
                <MessageSquare size={14} style={{ flexShrink: 0, opacity: 0.5 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {isEditing ? (
                    <input
                      ref={editInputRef}
                      value={editingSession.title}
                      aria-label="会话名称"
                      onChange={(event) => setEditingSession((current) => (
                        current ? { ...current, title: event.target.value } : current
                      ))}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          saveSessionTitle();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setEditingSession(null);
                        }
                      }}
                      onBlur={saveSessionTitle}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        border: '1px solid var(--color-accent)',
                        borderRadius: 'var(--r-sm)',
                        outline: 'none',
                        padding: '2px var(--spacing-1)',
                        background: 'var(--color-bg-secondary)',
                        color: 'var(--color-text-primary)',
                        font: 'inherit',
                      }}
                    />
                  ) : (
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {displaySessionTitle(session.title)}
                    </div>
                  )}
                  {(session.project_title || session.projectTitle) && (
                    <div style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-text-muted)',
                      marginTop: 1,
                    }}>
                      {displayProjectTitle(session.project_title || session.projectTitle)}
                    </div>
                  )}
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 1 }}>
                    {formatSessionTime(session.updatedAt)}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
      {contextMenu && (
        <div
          role="menu"
          aria-label="会话操作"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: Math.min(contextMenu.x, window.innerWidth - 140),
            top: Math.min(contextMenu.y, window.innerHeight - 52),
            zIndex: 1000,
            minWidth: 128,
            padding: 'var(--spacing-1)',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--r-md)',
            background: 'var(--color-bg-tertiary)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <button
            role="menuitem"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={() => {
              const session = sessions.find((item) => item.id === contextMenu.sessionId);
              if (!session) {
                setContextMenu(null);
                return;
              }
              setEditingSession({
                id: session.id,
                title: displaySessionTitle(session.title),
              });
              setContextMenu(null);
            }}
            style={{
              width: '100%',
              border: 'none',
              borderRadius: 'var(--r-sm)',
              padding: 'var(--spacing-2) var(--spacing-2)',
              background: 'transparent',
              color: 'var(--color-text-primary)',
              cursor: 'pointer',
              font: 'inherit',
              fontSize: 'var(--text-base)',
              textAlign: 'left',
            }}
            onMouseEnter={(event) => { event.currentTarget.style.background = 'var(--color-accent-muted)'; }}
            onMouseLeave={(event) => { event.currentTarget.style.background = 'transparent'; }}
          >
            重命名
          </button>
        </div>
      )}
    </div>
  );

  // ===== Bottom: user / credits =====
  const bottomArea = (
    <div className="home-sidebar-bottom" style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: collapsed ? 'auto' : 4, flexShrink: 0 }}>
      {!collapsed && (
        <button
          onClick={() => navigate('/vip')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
            padding: `${navItemPadding}px ${navItemHPadding}px`,
            borderRadius: 'var(--r-md)',
            border: 'none',
            background: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            fontSize: 'var(--text-base)',
            transition: 'color 0.15s',
            width: '100%',
            fontFamily: 'inherit',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
        >
          <Crown size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          <span>{credits} 积分</span>
        </button>
      )}

      {!collapsed ? (
        <div ref={userMenuRef} className="home-sidebar-user-menu-anchor">
          <button
            ref={userMenuButtonRef}
            type="button"
            className="home-sidebar-user-trigger"
            aria-label="打开用户菜单"
            aria-haspopup="menu"
            aria-expanded={showUserMenu}
            onClick={() => setShowUserMenu((open) => !open)}
          >
          <div
            className="home-sidebar-user-avatar"
          >
            {userAvatar ? (
              <img src={userAvatar} alt="" />
            ) : (
              avatarInitial
            )}
          </div>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--color-text-secondary)' }}>
            {userName || '用户'}
          </span>
          <ChevronUp
            size={14}
            className={`home-sidebar-user-chevron${showUserMenu ? ' is-open' : ''}`}
          />
          </button>
          {showUserMenu && (
            <UserMenu
              position={userMenuPosition}
              userName={userName}
              userEmail={userEmail}
              userAvatar={userAvatar}
              isAuthenticated={isAuthenticated}
              onHome={openHomeFromUserMenu}
              onUsage={() => navigateFromUserMenu('/usage')}
              onSettings={openSettingsFromUserMenu}
              onMembership={() => navigateFromUserMenu('/vip')}
              onContact={() => {
                closeUserMenu();
                window.location.href = 'mailto:contact@fanxingjuhui.com';
              }}
              onLogout={handleLogout}
            />
          )}
        </div>
      ) : (
        <div ref={userMenuRef} className="home-sidebar-user-menu-anchor is-collapsed">
          <button
            ref={userMenuButtonRef}
            type="button"
            className="home-sidebar-user-trigger"
            aria-label="打开用户菜单"
            aria-haspopup="menu"
            aria-expanded={showUserMenu}
            onClick={() => setShowUserMenu((open) => !open)}
          >
            <div className="home-sidebar-user-avatar">
              {userAvatar ? (
                <img src={userAvatar} alt="" />
              ) : (
                avatarInitial
              )}
            </div>
          </button>
          {showUserMenu && (
            <UserMenu
              position={userMenuPosition}
              userName={userName}
              userEmail={userEmail}
              userAvatar={userAvatar}
              isAuthenticated={isAuthenticated}
              onHome={openHomeFromUserMenu}
              onUsage={() => navigateFromUserMenu('/usage')}
              onSettings={openSettingsFromUserMenu}
              onMembership={() => navigateFromUserMenu('/vip')}
              onContact={() => {
                closeUserMenu();
                window.location.href = 'mailto:contact@fanxingjuhui.com';
              }}
              onLogout={handleLogout}
            />
          )}
        </div>
      )}
    </div>
  );

  return (
    <nav
      className="home-sidebar"
      style={{
        width: collapsed ? 56 : 240,
        minWidth: collapsed ? 56 : 240,
        height: '100%',
        background: 'var(--color-bg-primary)',
        display: 'flex',
        flexDirection: 'column',
        padding: collapsed ? '14px 8px 0' : '16px 10px 0 10px',
        flexShrink: 0,
        transition: 'width 0.2s ease, min-width 0.2s ease',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {topBar}
      {navItems}
      {sessionList}
      {bottomArea}
    </nav>
  );
}

interface UserMenuProps {
  position: { left: number; bottom: number };
  userName?: string;
  userEmail?: string;
  userAvatar?: string;
  isAuthenticated: boolean;
  onHome: () => void;
  onUsage: () => void;
  onSettings: () => void;
  onMembership: () => void;
  onContact: () => void;
  onLogout: () => void;
}

const UserMenu = ({
  position,
  userName,
  userEmail,
  userAvatar,
  isAuthenticated,
  onHome,
  onUsage,
  onSettings,
  onMembership,
  onContact,
  onLogout,
}: UserMenuProps) => {
  const avatarInitial = userName?.trim()?.[0]?.toUpperCase() || 'U';
  const menuAction = (handler: () => void) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    handler();
  };

  return (
    <div
      role="menu"
      aria-label="用户菜单"
      className="home-sidebar-user-menu"
      style={{ left: position.left, bottom: position.bottom }}
    >
      <div className="home-sidebar-user-summary">
        <div className="home-sidebar-user-avatar home-sidebar-user-avatar--menu">
          {userAvatar ? <img src={userAvatar} alt="" /> : avatarInitial}
        </div>
        <div className="home-sidebar-user-summary-copy">
          <strong>{userName || '用户'}</strong>
          <span>{userEmail || (isAuthenticated ? '已登录' : '未登录')}</span>
        </div>
      </div>

      <div className="home-sidebar-user-menu-list">
        <button type="button" role="menuitem" onClick={menuAction(onHome)}>
          <Home size={14} />
          <span>主页</span>
        </button>
        <button type="button" role="menuitem" onClick={menuAction(onUsage)}>
          <BarChart3 size={14} />
          <span>用量统计</span>
        </button>
        <button type="button" role="menuitem" onClick={menuAction(onSettings)}>
          <User size={14} />
          <span>设置</span>
        </button>
        <button type="button" role="menuitem" onClick={menuAction(onMembership)}>
          <Crown size={14} />
          <span>会员中心</span>
        </button>
        <button type="button" role="menuitem" onClick={menuAction(onContact)}>
          <Mail size={14} />
          <span>联系客服</span>
        </button>
      </div>

      <div className="home-sidebar-user-menu-divider" />
      {isAuthenticated ? (
        <button type="button" role="menuitem" className="is-danger" onClick={menuAction(onLogout)}>
          <LogOut size={14} />
          <span>退出登录</span>
        </button>
      ) : (
        <button type="button" role="menuitem" onClick={menuAction(() => window.location.assign('/login'))}>
          <User size={14} />
          <span>登录</span>
        </button>
      )}
    </div>
  );
};
