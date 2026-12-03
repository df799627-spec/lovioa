import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Folder, Loader2, Search, User } from 'lucide-react';
import { adminGlobalSearch } from '../../api/admin-api';
import type { GlobalSearchResult } from '../../api/admin-api';

const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  admin: '管理员',
  superadmin: '超级管理员',
};

export default function GlobalSearch() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
      if (event.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (!query.trim()) {
      requestIdRef.current += 1;
      setResults(null);
      setLoading(false);
      return;
    }
    const requestId = ++requestIdRef.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const res = await adminGlobalSearch(query.trim());
      if (requestId !== requestIdRef.current) return;
      setResults(res.ok && res.data ? res.data : { users: [], projects: [] });
      setActiveIndex(0);
      setLoading(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const flatResults = results
    ? [
        ...results.users.map((user) => ({
          key: `user-${user.id}`,
          path: `/users/${user.id}`,
          type: 'user' as const,
          user,
          project: null,
        })),
        ...results.projects.map((project) => ({
          key: `project-${project.id}`,
          path: `/projects/${project.id}`,
          type: 'project' as const,
          user: null,
          project,
        })),
      ]
    : [];

  const handleNavigate = (path: string) => {
    setOpen(false);
    setQuery('');
    setResults(null);
    navigate(path);
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (flatResults.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % flatResults.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + flatResults.length) % flatResults.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = flatResults[activeIndex];
      if (target) handleNavigate(target.path);
    }
  };

  const totalResults = flatResults.length;
  const empty = !loading && query.trim() && results && totalResults === 0;
  const idle = !query.trim() && !loading;

  return (
    <div ref={containerRef} className="admin-global-search">
      <button
        type="button"
        className="admin-global-search-trigger"
        onClick={() => {
          setOpen(true);
          window.setTimeout(() => inputRef.current?.focus(), 0);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Search size={14} strokeWidth={2} aria-hidden="true" />
        <span className="admin-grow" style={{ textAlign: 'left' }}>
          搜索用户 / 项目…
        </span>
        <kbd className="admin-global-search-kbd">Ctrl K</kbd>
      </button>

      {open && (
        <div className="admin-command-panel" role="dialog" aria-label="全局搜索">
          <div className="admin-command-input-row">
            <Search size={14} strokeWidth={2} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="输入邮箱、昵称或项目名称…"
              aria-label="全局搜索关键词"
              className="admin-command-input"
              autoFocus
            />
            {loading && (
              <Loader2 className="admin-spinner" size={14} strokeWidth={2} aria-hidden="true" />
            )}
          </div>

          {idle && (
            <div className="admin-command-hint">
              <span>输入关键词搜索用户或项目</span>
              <span className="admin-command-keys">
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <span>选择</span>
                <kbd>↵</kbd>
                <span>打开</span>
              </span>
            </div>
          )}

          {empty && <div className="admin-command-hint">未找到匹配的用户或项目</div>}

          {totalResults > 0 && (
            <div className="admin-command-results">
              {flatResults.map((item, index) => {
                const Icon = item.type === 'user' ? User : Folder;
                const title =
                  item.type === 'user'
                    ? item.user?.nickname || item.user?.email
                    : item.project?.title;
                const subtitle =
                  item.type === 'user' ? item.user?.email : item.project?.status;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-command-item${index === activeIndex ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleNavigate(item.path)}
                  >
                    <span className="admin-command-item-icon" aria-hidden="true">
                      <Icon size={15} strokeWidth={1.9} />
                    </span>
                    <span className="admin-command-item-main">
                      <span className="admin-command-item-title">{title}</span>
                      <span className="admin-command-item-subtitle">{subtitle}</span>
                    </span>
                    {item.type === 'user' && item.user?.role && (
                      <span className="admin-badge admin-badge-neutral">
                        {ROLE_LABEL[item.user.role] || item.user.role}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
