import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, MessageSquare, FolderOpen, ArrowRight } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import { useChatStore } from '../../store/chatStore';
import { displayProjectTitle, displaySessionTitle } from '../../lib/displayNames';

interface SearchResult {
  id: string;
  type: 'project' | 'session';
  title: string;
  subtitle: string;
}

interface SearchDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function SearchDialog({ open, onClose }: SearchDialogProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const projects = useProjectStore((s) => s.projects);
  const sessions = useChatStore((s) => s.sessions);

  // 搜索逻辑
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }
    const q = query.toLowerCase();
    const filtered: SearchResult[] = [];

    // 搜索项目
    for (const p of projects) {
      const title = displayProjectTitle(p.title);
      if (title.toLowerCase().includes(q)) {
        filtered.push({
          id: p.id,
          type: 'project',
          title,
          subtitle: '项目',
        });
      }
    }

    // 搜索对话
    for (const s of sessions) {
      const title = displaySessionTitle(s.title);
      if (title.toLowerCase().includes(q)) {
        filtered.push({
          id: s.id ?? '',
          type: 'session',
          title,
          subtitle: '对话',
        });
      }
    }

    setResults(filtered.slice(0, 20));
    setSelectedIndex(0);
  }, [query, projects, sessions]);

  const handleSelect = useCallback((result: SearchResult) => {
    onClose();
    if (result.type === 'project') {
      navigate(`/workspace/${result.id}`);
    } else {
      // 跳转到首页并选中对应会话
      navigate('/', { state: { sessionId: result.id } });
    }
  }, [navigate, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      handleSelect(results[selectedIndex]);
    } else if (e.key === 'Escape') {
      onClose();
    }
  }, [results, selectedIndex, handleSelect, onClose]);

  // 全局快捷键 Cmd+K
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (open) {
          onClose();
        } else {
          setQuery('');
          // trigger open
          (document.querySelector('[data-search-trigger]') as HTMLButtonElement)?.click();
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  // 打开时聚焦输入框
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="auth-search-overlay fixed inset-0 z-[100] flex items-start justify-center pt-[15vh]"
      onClick={onClose}
      style={{ background: 'var(--color-overlay)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="auth-search-dialog w-full max-w-lg rounded-[var(--r-md)] overflow-hidden animate-[fadeIn_0.15s_ease-out]"
        style={{
          background: 'var(--color-bg-elevated)',
          border: '1px solid var(--color-border-default)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input */}
        <div
          className="ui-search-field flex items-center gap-3 px-4"
          style={{
            borderBottom: '1px solid var(--color-border-subtle)',
          }}
        >
          <Search size={16} style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            placeholder="搜索项目、对话..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 py-4 bg-transparent outline-none"
            style={{
              color: 'var(--color-text-primary)',
              fontSize: 'var(--text-base)',
              fontFamily: 'inherit',
            }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="flex items-center justify-center w-5 h-5 rounded-[var(--r-full)] border-none cursor-pointer"
              style={{
                background: 'var(--color-border-default)',
                color: 'var(--color-text-tertiary)',
              }}
            >
              <X size={12} />
            </button>
          )}
          <kbd
            className="px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs flex-shrink-0"
            style={{
              background: 'var(--color-bg-hover)',
              color: 'var(--color-text-muted)',
              border: '1px solid var(--color-border-subtle)',
              fontFamily: 'inherit',
            }}
          >
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto p-2">
          {results.length === 0 && query.trim() ? (
            <div
              className="flex flex-col items-center py-8 text-base"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <Search size={24} style={{ opacity: 0.3, marginBottom: 'var(--spacing-2)' }} />
              未找到匹配结果
            </div>
          ) : results.length === 0 ? (
            <div
              className="flex flex-col items-center py-8 text-base"
              style={{ color: 'var(--color-text-tertiary)' }}
            >
              <Search size={24} style={{ opacity: 0.3, marginBottom: 'var(--spacing-2)' }} />
              输入关键词搜索项目和对话
              <div className="mt-3 flex items-center gap-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                <kbd
                  className="px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs"
                  style={{
                    background: 'var(--color-bg-hover)',
                    border: '1px solid var(--color-border-subtle)',
                    fontFamily: 'inherit',
                  }}
                >
                  ↑↓
                </kbd>
                导航
                <kbd
                  className="px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs"
                  style={{
                    background: 'var(--color-bg-hover)',
                    border: '1px solid var(--color-border-subtle)',
                    fontFamily: 'inherit',
                  }}
                >
                  Enter
                </kbd>
                打开
                <kbd
                  className="px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs"
                  style={{
                    background: 'var(--color-bg-hover)',
                    border: '1px solid var(--color-border-subtle)',
                    fontFamily: 'inherit',
                  }}
                >
                  Esc
                </kbd>
                关闭
              </div>
            </div>
          ) : (
            results.map((result, i) => (
              <button
                key={`${result.type}-${result.id}`}
                onClick={() => handleSelect(result)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-[var(--r-md)] border-none cursor-pointer text-left transition-colors"
                style={{
                  background: i === selectedIndex
                    ? 'var(--color-bg-hover)'
                    : 'transparent',
                  color: 'var(--color-text-primary)',
                  fontFamily: 'inherit',
                }}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <div
                  className="w-8 h-8 rounded-[var(--r-sm)] flex items-center justify-center flex-shrink-0"
                  style={{
                    background: result.type === 'project'
                      ? 'var(--color-info-muted)'
                      : 'var(--color-choice-muted)',
                    color: result.type === 'project' ? 'var(--color-text-secondary)' : 'var(--color-accent)',
                  }}
                >
                  {result.type === 'project' ? <FolderOpen size={14} /> : <MessageSquare size={14} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-base truncate">{result.title}</div>
                  <div className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                    {result.subtitle}
                  </div>
                </div>
                <ArrowRight size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
