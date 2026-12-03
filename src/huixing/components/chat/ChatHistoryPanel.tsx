import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Search, Plus, Trash2, Edit3, MessageSquare, Clock } from 'lucide-react';
import { displaySessionTitle } from '../../lib/displayNames';

// ── Types ──────────────────────────────────────────────────────────

export interface ChatHistoryItem {
  id: string;
  title: string;
  lastMessage: string;
  updatedAt: number;
  messageCount: number;
  stage?: string;
}

export interface ChatHistoryPanelProps {
  items: ChatHistoryItem[];
  activeId?: string;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onNewChat: () => void;
}

// ── Helpers ────────────────────────────────────────────────────────

function relativeTime(ts: number): string {
  const now = Date.now();
  const diff = now - ts;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  if (days === 1) return '昨天';
  if (days < 30) return `${days}天前`;
  const date = new Date(ts);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen) + '…';
}

const STAGE_COLORS: Record<string, { bg: string; text: string }> = {
  draft: { bg: 'var(--color-border-strong)', text: 'var(--color-text-primary)' },
  outline: { bg: 'var(--color-accent-muted)', text: 'var(--color-accent)' },
  writing: { bg: 'var(--color-warning-muted)', text: 'var(--color-text-tertiary)' },
  review: { bg: 'var(--color-accent-muted)', text: 'var(--color-text-secondary)' },
  done: { bg: 'var(--color-status-success-muted)', text: 'var(--color-status-success)' },
};

// ── Component ──────────────────────────────────────────────────────

function ChatHistoryPanel({
  items,
  activeId,
  onSelect,
  onDelete,
  onRename,
  onNewChat,
}: ChatHistoryPanelProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  // Filter items by search
  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter((it) => it.title.toLowerCase().includes(q));
  }, [items, search]);

  // Sort by updatedAt descending
  const sorted = useMemo(
    () => [...filtered].sort((a, b) => b.updatedAt - a.updatedAt),
    [filtered],
  );

  // Focus edit input when editing starts
  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  const handleStartEdit = useCallback((item: ChatHistoryItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
  }, []);

  const handleFinishEdit = useCallback(() => {
    if (editingId && editTitle.trim()) {
      onRename(editingId, editTitle.trim());
    }
    setEditingId(null);
    setEditTitle('');
  }, [editingId, editTitle, onRename]);

  const handleEditKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        handleFinishEdit();
      } else if (e.key === 'Escape') {
        setEditingId(null);
        setEditTitle('');
      }
    },
    [handleFinishEdit],
  );

  // ── Render ─────────────────────────────────────────────────────

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: 'var(--color-bg-tertiary)',
        color: 'var(--color-text-primary)',
        fontSize: 'var(--text-base)',
      }}
    >
      {/* Header: New chat + Search */}
      <div style={{ padding: 'var(--spacing-3) var(--spacing-3) 0', flexShrink: 0 }}>
        <button
          onClick={onNewChat}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--spacing-2)',
            padding: 'var(--spacing-2) 0',
            borderRadius: 'var(--r-md)',
            border: '1px solid var(--color-border-default)',
            background: 'var(--color-bg-hover)',
            color: 'var(--color-text-primary)',
            cursor: 'pointer',
            fontSize: 'var(--text-base)',
            fontWeight: 500,
            transition: 'background 0.15s, border-color 0.15s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--color-border-default)';
            e.currentTarget.style.borderColor = 'var(--color-border-strong)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'var(--color-bg-hover)';
            e.currentTarget.style.borderColor = 'var(--color-border-default)';
          }}
        >
          <Plus size={14} />
          新建对话
        </button>

        <div
          className="ui-search-field"
          style={{
            position: 'relative',
            marginTop: 'var(--spacing-3)',
            marginBottom: 'var(--spacing-1)',
          }}
        >
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder="搜索对话..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: 'var(--spacing-2) var(--spacing-3) var(--spacing-2) var(--spacing-8)',
              borderRadius: 0,
              border: 0,
              background: 'transparent',
              color: 'var(--color-text-primary)',
              fontSize: 'var(--text-xs)',
              outline: 'none',
              transition: 'border-color 0.15s',
            }}
            onFocus={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-border-strong)';
            }}
            onBlur={(e) => {
              e.currentTarget.style.borderColor = 'var(--color-border-default)';
            }}
          />
        </div>
      </div>

      {/* List */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 'var(--spacing-1) var(--spacing-2) var(--spacing-3)',
        }}
      >
        {sorted.length === 0 ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              minHeight: 160,
              color: 'var(--color-text-muted)',
              gap: 'var(--spacing-2)',
            }}
          >
            <MessageSquare size={24} strokeWidth={1.75} />
            <span style={{ fontSize: 'var(--text-xs)' }}>
              {search.trim() ? '没有匹配的对话' : '暂无对话记录'}
            </span>
          </div>
        ) : (
          sorted.map((item) => {
            const isActive = item.id === activeId;
            const isEditing = item.id === editingId;
            const stageColor = item.stage
              ? STAGE_COLORS[item.stage] ?? STAGE_COLORS.draft
              : null;

            return (
              <div
                key={item.id}
                onClick={() => {
                  if (!isEditing) onSelect(item.id);
                }}
                style={{
                  position: 'relative',
                  padding: 'var(--spacing-3) var(--spacing-3) var(--spacing-3) var(--spacing-3)',
                  marginBottom: 2,
                  borderRadius: 'var(--r-md)',
                  cursor: isEditing ? 'default' : 'pointer',
                  background: isActive
                    ? 'var(--color-accent-muted)'
                    : 'transparent',
                  borderLeft: isActive
                    ? '2px solid var(--color-accent)'
                    : '2px solid transparent',
                  transition: 'background 0.15s',
                }}
                onMouseEnter={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.background = 'var(--color-bg-hover)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.background = 'transparent';
                  }
                }}
              >
                {/* Title row */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-2)',
                    marginBottom: 'var(--spacing-1)',
                  }}
                >
                  {isEditing ? (
                    <input
                      ref={editInputRef}
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={handleFinishEdit}
                      onKeyDown={handleEditKeyDown}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        flex: 1,
                        padding: '2px var(--spacing-2)',
                        borderRadius: 'var(--r-sm)',
                        border: '1px solid var(--color-accent)',
                        background: 'var(--color-bg-hover)',
                        color: 'var(--color-text-primary)',
                        fontSize: 'var(--text-base)',
                        fontWeight: 500,
                        outline: 'none',
                      }}
                    />
                  ) : (
                    <>
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          handleStartEdit(item);
                        }}
                        style={{
                          flex: 1,
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: isActive ? 'var(--color-text-secondary)' : 'var(--color-text-secondary)',
                        }}
                      >
                        {displaySessionTitle(item.title, '未命名对话')}
                      </span>
                      {/* Stage badge */}
                      {stageColor && (
                        <span
                          style={{
                            flexShrink: 0,
                            padding: '1px var(--spacing-2)',
                            borderRadius: 'var(--r-sm)',
                            fontSize: 'var(--text-xs)',
                            fontWeight: 500,
                            background: stageColor.bg,
                            color: stageColor.text,
                          }}
                        >
                          {item.stage}
                        </span>
                      )}
                      {/* Message count badge */}
                      {item.messageCount > 0 && (
                        <span
                          style={{
                            flexShrink: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '1px var(--spacing-2)',
                            borderRadius: 'var(--r-sm)',
                            fontSize: 'var(--text-xs)',
                            background: 'var(--color-accent-muted)',
                            color: 'var(--color-text-secondary)',
                          }}
                        >
                          <MessageSquare size={12} />
                          {item.messageCount}
                        </span>
                      )}
                    </>
                  )}
                </div>

                {/* Last message preview */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-1)',
                    color: 'var(--color-text-muted)',
                    fontSize: 'var(--text-xs)',
                    lineHeight: '16px',
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {truncate(item.lastMessage, 40)}
                  </span>
                  <span
                    style={{
                      flexShrink: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      fontSize: 'var(--text-xs)',
                    }}
                  >
                    <Clock size={12} />
                    {relativeTime(item.updatedAt)}
                  </span>
                </div>

                {/* Hover actions */}
                {!isEditing && (
                  <div
                    className="chat-history-actions"
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: 8,
                      display: 'flex',
                      gap: 2,
                      opacity: 0,
                      transition: 'opacity 0.15s',
                    }}
                  >
                    <button
                      title="重命名"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartEdit(item);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                        height: 24,
                        borderRadius: 'var(--r-sm)',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-text-secondary)',
                        cursor: 'pointer',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--color-border-default)';
                        e.currentTarget.style.color = 'var(--color-text-primary)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.color = 'var(--color-text-secondary)';
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                    <button
                      title="删除"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(item.id);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                        height: 24,
                        borderRadius: 'var(--r-sm)',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-text-secondary)',
                        cursor: 'pointer',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--color-status-danger-muted)';
                        e.currentTarget.style.color = 'var(--color-danger)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.color = 'var(--color-text-secondary)';
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Hover-reveal styles via global CSS injection */}
      <style>{`
        .chat-history-actions {
          opacity: 0 !important;
        }
        div:hover > .chat-history-actions {
          opacity: 1 !important;
        }
      `}</style>
    </div>
  );
}

export default ChatHistoryPanel;
