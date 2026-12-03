import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { FolderOpen, ChevronDown, Plus } from 'lucide-react';
import { displayProjectTitle } from '../../lib/displayNames';

// ============================================================
// Types
// ============================================================

export interface ProjectSelectorOption {
  id: string;
  title: string;
  updatedAt: number;
  shotCount: number;
  status: string;
}

export interface ProjectSelectorProps {
  projects: ProjectSelectorOption[];
  activeId?: string;
  onSelect: (id: string) => void;
  onCreateNew: () => void;
  compact?: boolean;
  createLabel?: string;
  menuPosition?: 'absolute' | 'fixed';
}

// ============================================================
// Helpers
// ============================================================

function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  if (days < 30) return `${days}天前`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function statusLabel(status: string): string {
  const map: Record<string, string> = {
    draft: '草稿',
    generating: '生成中',
    completed: '已完成',
    error: '错误',
  };
  return map[status] || status;
}

function statusColor(status: string): string {
  const map: Record<string, string> = {
    draft: 'var(--color-status-neutral)',
    generating: 'var(--color-status-warning)',
    completed: 'var(--color-status-success)',
    error: 'var(--color-danger)',
  };
  return map[status] || 'var(--color-status-neutral)';
}

// ============================================================
// Component
// ============================================================

function ProjectSelector({
  projects,
  activeId,
  onSelect,
  onCreateNew,
  compact = false,
  createLabel = '新建项目',
  menuPosition = 'absolute',
}: ProjectSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open]);

  const uniqueProjects = useMemo(() => {
    return Array.from(
      new Map(projects.filter((project) => project.id).map((project) => [project.id, project])).values(),
    );
  }, [projects]);

  const activeProject = uniqueProjects.find((project) => project.id === activeId);
  const triggerRect = triggerRef.current?.getBoundingClientRect();
  const fixedMenuWidth = compact ? 260 : 280;
  const fixedMenuTop = (triggerRect?.bottom ?? 0) + 6;
  const fixedMenuLeft = triggerRect
    ? Math.min(
      Math.max(12, triggerRect.left),
      Math.max(12, window.innerWidth - fixedMenuWidth - 12),
    )
    : 12;
  const availableBelow = Math.max(0, window.innerHeight - fixedMenuTop - 12);
  const opensAbove = menuPosition === 'fixed' && availableBelow < 220 && (triggerRect?.top ?? 0) > 220;
  const fixedMenuMaxHeight = Math.min(
    380,
    Math.max(180, opensAbove ? (triggerRect?.top ?? 0) - 12 : availableBelow),
  );
  const fixedMenuRenderedTop = opensAbove
    ? Math.max(12, (triggerRect?.top ?? 0) - fixedMenuMaxHeight)
    : fixedMenuTop;

  const handleSelect = useCallback(
    (id: string) => {
      onSelect(id);
      setOpen(false);
    },
    [onSelect],
  );

  const handleCreateNew = useCallback(() => {
    onCreateNew();
    setOpen(false);
  }, [onCreateNew]);

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', display: 'inline-flex' }}
    >
      {/* Pill trigger */}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
          padding: compact
            ? 'var(--spacing-1) var(--spacing-2)'
            : 'var(--spacing-1) var(--spacing-3)',
          borderRadius: compact ? 'var(--r-sm)' : 'var(--r-xl)',
          border: '1px solid var(--color-workspace-border)',
          background: 'var(--color-bg-hover)',
          color: 'var(--color-text-primary)',
          cursor: 'pointer',
          fontSize: compact ? 'var(--text-xs)' : 'var(--text-base)',
          fontWeight: 500,
          maxWidth: compact ? 210 : 220,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          transition: 'border-color 0.15s, background 0.15s',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--color-border-strong)';
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--color-bg-hover)';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--color-border-default)';
          (e.currentTarget as HTMLButtonElement).style.background = 'var(--color-bg-hover)';
        }}
      >
        <FolderOpen size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            flex: 1,
            textAlign: 'left',
          }}
        >
          {displayProjectTitle(activeProject?.title, '选择项目')}
        </span>
        <ChevronDown
          size={14}
          style={{
            flexShrink: 0,
            opacity: 0.5,
            transition: 'transform 0.2s',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {/* Dropdown */}
      {open && (
        <div
          className="home-chat-popover"
          style={{
            position: menuPosition,
            top: menuPosition === 'fixed'
              ? fixedMenuRenderedTop
              : 'calc(100% + 6px)',
            left: menuPosition === 'fixed'
              ? fixedMenuLeft
              : 0,
            width: fixedMenuWidth,
            maxHeight: menuPosition === 'fixed' ? fixedMenuMaxHeight : 380,
            background: 'var(--color-popup-surface)',
            border: '1px solid var(--color-workspace-border)',
            borderRadius: 'var(--r-lg)',
            boxShadow: 'var(--shadow-popover)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            zIndex: 1200,
          }}
        >
          {/* Project list */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 'var(--spacing-1) var(--spacing-2)',
            }}
          >
            {uniqueProjects.length === 0 && (
              <div
                style={{
                  padding: 'var(--spacing-5) 0',
                  textAlign: 'center',
                  color: 'var(--color-text-muted)',
                  fontSize: 'var(--text-base)',
                }}
              >
                暂无项目
              </div>
            )}
            {uniqueProjects.map((project) => {
              const isActive = project.id === activeId;
              return (
                <button
                  key={project.id}
                  type="button"
                  data-project-id={project.id}
                  onClick={() => handleSelect(project.id)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--spacing-1)',
                    width: '100%',
                    padding: 'var(--spacing-2) var(--spacing-3)',
                    borderRadius: 'var(--r-md)',
                    border: 'none',
                    background: isActive ? 'var(--color-bg-hover)' : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.12s',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      (e.currentTarget as HTMLButtonElement).style.background =
                        'var(--color-bg-hover)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      (e.currentTarget as HTMLButtonElement).style.background =
                        'transparent';
                    }
                  }}
                >
                  {/* Title row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--spacing-2)',
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        color: isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                        fontSize: 'var(--text-base)',
                        fontWeight: isActive ? 600 : 400,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {displayProjectTitle(project.title)}
                    </span>
                    {/* Status badge */}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 'var(--spacing-1)',
                        padding: '1px var(--spacing-2)',
                        borderRadius: 'var(--r-lg)',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 500,
                        color: statusColor(project.status),
                        background: `${statusColor(project.status)}18`,
                        flexShrink: 0,
                      }}
                    >
                      {statusLabel(project.status)}
                    </span>
                  </div>
                  {/* Meta row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--spacing-3)',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--color-text-muted)',
                    }}
                  >
                    <span>{project.shotCount} 镜头</span>
                    <span>{formatRelativeTime(project.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Create new button */}
          <div
            style={{
              padding: 'var(--spacing-2) var(--spacing-3) var(--spacing-3)',
              borderTop: '1px solid var(--color-workspace-border)',
            }}
          >
            <button
              type="button"
              onClick={handleCreateNew}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 'var(--spacing-2)',
                width: '100%',
                padding: 'var(--spacing-2) 0',
                borderRadius: 'var(--r-md)',
                border: 'none',
                background: 'var(--color-accent)',
                color: 'var(--color-accent-contrast)',
                cursor: 'pointer',
                fontSize: 'var(--text-base)',
                fontWeight: 500,
                transition: 'opacity 0.15s',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.opacity = '0.85';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.opacity = '1';
              }}
            >
              <Plus size={14} />
              {createLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProjectSelector;
