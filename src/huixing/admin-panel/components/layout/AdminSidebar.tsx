import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Star } from 'lucide-react';
import type { AdminNavGroup } from '../../config/navigation';

interface SidebarProps {
  groups: AdminNavGroup[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onNavigate: () => void;
}

const COLLAPSE_KEY = 'adminNavCollapsedGroups';

function readCollapsedGroups(): string[] {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * 多级侧边栏导航。
 * - 一级为分组（可折叠），二级为页面
 * - 收起为图标栏时，分组自动展开为图标直排
 * - 当前路由所属分组默认展开，并记住用户手动的折叠状态
 */
export default function AdminSidebar({
  groups,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onNavigate,
}: SidebarProps) {
  const { pathname } = useLocation();
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(readCollapsedGroups);
  const navRef = useRef<HTMLElement>(null);

  const activeGroupId = useMemo(() => {
    return groups.find((group) =>
      group.items.some(
        (item) =>
          item.path === pathname ||
          (item.path !== '/' && pathname.startsWith(`${item.path}/`)),
      ),
    )?.id;
  }, [groups, pathname]);

  // 切换路由时把当前分组滚入可视区域
  useEffect(() => {
    if (collapsed) return;
    const node = navRef.current?.querySelector<HTMLElement>('.admin-nav-item.is-active');
    node?.scrollIntoView({ block: 'nearest' });
  }, [pathname, collapsed]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId];
      try {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
      } catch {
        /* 存储不可用时静默降级为内存状态 */
      }
      return next;
    });
  };

  const isGroupOpen = (group: AdminNavGroup) => {
    if (collapsed) return true;
    if (group.id === activeGroupId) return !collapsedGroups.includes(group.id);
    return !collapsedGroups.includes(group.id);
  };

  return (
    <aside
      className={`admin-sidebar${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}
      aria-label="后台导航"
    >
      <div className="admin-sidebar-brand">
        <span className="admin-sidebar-logo" aria-hidden="true">
          <Star size={20} strokeWidth={2} />
        </span>
        {!collapsed && <span className="admin-sidebar-brand-text">绘星 · 管理后台</span>}
      </div>

      <nav className="admin-sidebar-nav" ref={navRef}>
        {groups.map((group) => {
          const open = isGroupOpen(group);
          const GroupIcon = group.icon;
          return (
            <div
              key={group.id}
              className={`admin-nav-group${open ? ' is-open' : ''}`}
            >
              {collapsed ? (
                <div className="admin-nav-group-rail" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  className="admin-nav-group-toggle"
                  aria-expanded={open}
                  aria-controls={`nav-group-${group.id}`}
                  onClick={() => toggleGroup(group.id)}
                >
                  <GroupIcon size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span className="admin-nav-group-label">{group.label}</span>
                  <ChevronDown
                    size={14}
                    strokeWidth={2}
                    className={`admin-nav-group-chevron${open ? ' is-open' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              )}

              <div
                id={`nav-group-${group.id}`}
                className="admin-nav-group-items"
                hidden={!open}
              >
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.path === pathname ||
                    (item.path !== '/' && pathname.startsWith(`${item.path}/`));
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={item.path === '/'}
                      title={collapsed ? item.label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={({ isActive: linkActive }) =>
                        `admin-nav-item${linkActive || isActive ? ' is-active' : ''}`
                      }
                      onClick={onNavigate}
                    >
                      <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
                      {!collapsed && <span className="admin-nav-item-label">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <button
        type="button"
        className="admin-sidebar-collapse"
        onClick={onToggleCollapsed}
        aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        title={collapsed ? '展开侧边栏' : '收起侧边栏'}
      >
        {collapsed ? (
          <PanelLeftOpen size={16} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <>
            <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>收起</span>
          </>
        )}
      </button>
    </aside>
  );
}
