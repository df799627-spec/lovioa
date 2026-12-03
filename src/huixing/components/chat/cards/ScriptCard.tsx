import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  Check,
  RefreshCw,
  FileText,
  Copy,
  Plus,
} from 'lucide-react';
import { useCardStore } from '../../../store/useCardStore';
import CardShell from './CardShell';

// --- Types ---

export interface ScriptChapter {
  id: string;
  title: string;
  content: string;
  confirmed: boolean;
}

export interface ScriptCardData {
  title: string;
  subtitle?: string;
  contentMarkdown?: string;
  chapters: ScriptChapter[];
  status: 'generating' | 'ready' | 'confirmed';
}

interface ScriptCardProps {
  cardId?: string;
  data: ScriptCardData;
  onConfirmChapter: (chapterId: string) => void;
  onConfirmAll: () => void;
  onConvertToStoryboard?: () => void;
  onRegenerateChapter: (chapterId: string) => void;
  onRegenerateAll: () => void;
  onEditChapter: (chapterId: string, newContent: string) => void;
  onAddChapter: () => void;
}

// --- Helpers ---

function getStatusLabel(status: ScriptCardData['status']): string {
  switch (status) {
    case 'generating': return '生成中';
    case 'ready': return '待确认';
    case 'confirmed': return '已确认';
  }
}

function getStatusStyle(status: ScriptCardData['status']): React.CSSProperties {
  const base: React.CSSProperties = {
    fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)',
    fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0,
  };
  switch (status) {
    case 'generating': return { ...base, background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' };
    case 'ready': return { ...base, background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' };
    case 'confirmed': return { ...base, background: 'var(--color-success-muted)', color: 'var(--color-success)' };
  }
}

// --- Component ---

const ScriptCard: React.FC<ScriptCardProps> = ({
  cardId, data, onConfirmChapter, onConfirmAll, onConvertToStoryboard,
  onRegenerateChapter, onRegenerateAll, onEditChapter, onAddChapter,
}) => {
  const safeChapters = Array.isArray(data.chapters) ? data.chapters : [];
  const [chapters, setChapters] = useState<ScriptChapter[]>(safeChapters);
  const [status, setStatus] = useState<ScriptCardData['status']>(data.status);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [hoveredChapter, setHoveredChapter] = useState<string | null>(null);
  const [hoveredActions, setHoveredActions] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);

  // 跟踪上次同步的 props 值，避免覆盖用户正在编辑的本地状态
  const chaptersSignature = JSON.stringify(safeChapters);
  const prevDataRef = useRef<{ chaptersSignature: string; status: ScriptCardData['status'] } | null>(null);
  useEffect(() => {
    const prev = prevDataRef.current;
    if (!prev || prev.chaptersSignature !== chaptersSignature || prev.status !== data.status) {
      if (editingId === null) {
        setChapters(safeChapters);
      }
      setStatus(data.status);
    }
    prevDataRef.current = { chaptersSignature, status: data.status };
  }, [chaptersSignature, data.status, editingId]);

  const persistCardState = useCallback((
    nextChapters: ScriptChapter[],
    nextStatus: ScriptCardData['status'],
    keepCanonicalMarkdown = true,
  ) => {
    if (!cardId) return;
    const existing = useCardStore.getState().getCard(cardId);
    const nextData = { ...data, chapters: nextChapters, status: nextStatus };
    if (!keepCanonicalMarkdown) {
      delete nextData.contentMarkdown;
    }
    useCardStore.getState().setCard(cardId, {
      id: cardId, messageId: existing?.messageId ?? '', type: 'script',
      status: nextStatus, data: nextData,
    });
  }, [cardId, data]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const startEdit = useCallback((chapter: ScriptChapter) => {
    setEditingId(chapter.id); setEditDraft(chapter.content);
  }, []);

  const saveEdit = useCallback(() => {
    if (editingId !== null) {
      const nextChapters = chapters.map((ch) => ch.id === editingId ? { ...ch, content: editDraft } : ch);
      setChapters(nextChapters); persistCardState(nextChapters, 'ready', false);
      onEditChapter(editingId, editDraft); setStatus('ready'); setEditingId(null); setEditDraft('');
    }
  }, [chapters, editingId, editDraft, onEditChapter, persistCardState]);

  const cancelEdit = useCallback(() => { setEditingId(null); setEditDraft(''); }, []);

  const copyAll = useCallback(() => {
    const text = chapters.map((ch) => `${ch.title}\n${ch.content || ''}`).join('\n\n');
    navigator.clipboard.writeText(text).then(() => {
      setCopyFeedback(true); setTimeout(() => setCopyFeedback(false), 1500);
    });
  }, [chapters]);

  const allConfirmed = chapters.length > 0 && chapters.every((ch) => ch.confirmed);
  const canShowEmptyActions = chapters.length === 0 && status !== 'generating';

  const updateChapter = useCallback((chapterId: string, patch: Partial<ScriptChapter>) => {
    const nextChapters = chapters.map((ch) => ch.id === chapterId ? { ...ch, ...patch } : ch);
    const nextStatus = nextChapters.length > 0 && nextChapters.every((chapter) => chapter.confirmed)
      ? 'confirmed'
      : 'ready';
    setChapters(nextChapters); persistCardState(nextChapters, nextStatus);
  }, [chapters, persistCardState]);

  const addChapterLocal = useCallback(() => {
    const nextIndex = chapters.length + 1;
    const chapterId = `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newChapter = { id: chapterId, title: `第${nextIndex}章`, content: '', confirmed: false };
    const nextChapters = [...chapters, newChapter];
    setChapters(nextChapters); persistCardState(nextChapters, 'ready', false); setStatus('ready');
  }, [chapters, persistCardState]);

  const getStatusBadge = () => {
    const style = getStatusStyle(status);
    return <span style={style}>{getStatusLabel(status)}</span>;
  };

  const actions = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}
      onMouseEnter={() => setHoveredActions(true)}
      onMouseLeave={() => setHoveredActions(false)}
    >
      <button
        onClick={() => { addChapterLocal(); onAddChapter(); }}
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
          background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
          cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s ease',
          whiteSpace: 'nowrap',
        }}
      >
        <Plus size={14} />
        新增章节
      </button>
      <button
        onClick={() => { persistCardState(chapters, 'generating'); setStatus('generating'); onRegenerateAll(); }}
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
          background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
          cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s ease',
          whiteSpace: 'nowrap',
          opacity: hoveredActions ? 1 : 0.4,
        }}
      >
        <RefreshCw size={14} />
        全部重新生成
      </button>
      <button
        onClick={() => {
          const nextChapters = chapters.map((ch) => ({ ...ch, confirmed: true }));
          setChapters(nextChapters); persistCardState(nextChapters, 'confirmed');
          setStatus('confirmed'); onConfirmAll();
        }}
        disabled={status === 'generating'}
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--r-sm)', border: 'none',
          background: allConfirmed ? 'var(--color-success-muted)' : 'var(--color-accent)',
          color: allConfirmed ? 'var(--color-success)' : 'var(--color-bg-primary)',
          fontSize: 'var(--text-xs)', cursor: status === 'generating' ? 'not-allowed' : 'pointer',
          fontWeight: 500, transition: 'all 0.15s ease', whiteSpace: 'nowrap',
          opacity: allConfirmed ? 0.7 : 1,
        }}
        >
        <Check size={14} />
        全部确认
      </button>
      {onConvertToStoryboard && (
        <button
          onClick={onConvertToStoryboard}
          disabled={chapters.length === 0 || status === 'generating'}
          style={{
            display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
            borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
            background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
            cursor: chapters.length === 0 || status === 'generating' ? 'default' : 'pointer',
            fontWeight: 500, transition: 'all 0.15s ease', whiteSpace: 'nowrap',
            opacity: chapters.length === 0 || status === 'generating' ? 0.5 : 1,
          }}
        >
          转写分镜
        </button>
      )}
      <button
        onClick={copyAll}
        style={{
          display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
          borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
          background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
          cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s ease',
          whiteSpace: 'nowrap',
          opacity: hoveredActions ? 1 : 0.4,
        }}
      >
        <Copy size={14} />
        {copyFeedback ? '已复制' : '复制全文'}
      </button>
    </div>
  );

  return (
    <CardShell
      title={data.title}
      subtitle={data.subtitle}
      icon={<FileText size={16} />}
      statusBadge={getStatusBadge()}
      actions={actions}
    >
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
        {chapters.length === 0 && (
          <div
            style={{
              padding: 'var(--spacing-6) var(--spacing-5)',
              textAlign: 'center',
              color: 'var(--color-text-secondary)',
              fontSize: 'var(--text-base)',
            }}
          >
            <div style={{ marginBottom: canShowEmptyActions ? 12 : 0 }}>
              {status === 'generating' ? '正在生成章节内容...' : '暂无章节'}
            </div>
            {canShowEmptyActions && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}>
                <button
                  onClick={() => { addChapterLocal(); onAddChapter(); }}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)',
                    padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)', border: 'none',
                    background: 'var(--color-accent)', color: 'var(--color-accent-contrast)', fontSize: 'var(--text-xs)',
                    cursor: 'pointer', fontWeight: 500,
                  }}
                >
                  <Plus size={14} />
                  新增章节
                </button>
                <button
                  onClick={() => { persistCardState(chapters, 'generating'); setStatus('generating'); onRegenerateAll(); }}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-1)',
                    padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
                    background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
                    cursor: 'pointer', fontWeight: 500,
                  }}
                >
                  <RefreshCw size={14} />
                  重新生成
                </button>
              </div>
            )}
          </div>
        )}
        {chapters.map((chapter) => {
          const isExpanded = expandedIds.has(chapter.id);
          const isEditing = editingId === chapter.id;
          const isHovered = hoveredChapter === chapter.id;

          return (
            <div key={chapter.id}>
              <div
                style={{
                  display: 'flex', alignItems: 'center',
                  padding: 'var(--spacing-3) var(--spacing-5)', cursor: 'pointer', gap: 'var(--spacing-2)',
                  userSelect: 'none', transition: 'background 0.15s ease',
                  background: isHovered ? 'var(--color-bg-hover)' : 'transparent',
                }}
                onClick={() => !isEditing && toggleExpand(chapter.id)}
                onMouseEnter={() => setHoveredChapter(chapter.id)}
                onMouseLeave={() => setHoveredChapter(null)}
              >
                {isExpanded ? (
                  <ChevronDown size={14} style={{ color: 'var(--color-text-secondary)', flexShrink: 0 }} />
                ) : (
                  <ChevronRight size={14} style={{ color: 'var(--color-text-secondary)', flexShrink: 0 }} />
                )}
                <span
                  style={{
                    flex: 1, fontSize: 'var(--text-base)', fontWeight: 500,
                    color: 'var(--color-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}
                >
                  {chapter.title}
                </span>
                <span
                  style={{
                    fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', fontWeight: 500, flexShrink: 0,
                    background: chapter.confirmed ? 'var(--color-success-muted)' : 'var(--color-border-subtle)',
                    color: chapter.confirmed ? 'var(--color-success)' : 'var(--color-text-secondary)',
                  }}
                >
                  {chapter.confirmed ? '已确认' : status === 'generating' ? '生成中' : '待确认'}
                </span>
                <div style={{ display: 'flex', gap: 'var(--spacing-1)', flexShrink: 0, opacity: isHovered ? 1 : 0, transition: 'opacity 0.15s ease' }}>
                  <button
                    style={{
                      width: 24, height: 24, background: 'transparent', border: 'none',
                      color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: 0, borderRadius: 'var(--r-sm)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      transition: 'all 0.15s ease',
                    }}
                    onClick={(e) => { e.stopPropagation(); startEdit(chapter); }}
                    title="编辑"
                    aria-label="编辑"
                  >
                    <Edit3 size={14} />
                  </button>
                  {!chapter.confirmed && (
                    <button
                      style={{
                        width: 24, height: 24, background: 'transparent', border: 'none',
                        color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: 0, borderRadius: 'var(--r-sm)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        transition: 'all 0.15s ease',
                      }}
                      onClick={(e) => {
                        e.stopPropagation(); updateChapter(chapter.id, { confirmed: true });
                        onConfirmChapter(chapter.id); setStatus('ready');
                      }}
                      title="确认"
                      aria-label="确认"
                    >
                      <Check size={14} />
                    </button>
                  )}
                  <button
                    style={{
                      width: 24, height: 24, background: 'transparent', border: 'none',
                      color: 'var(--color-text-tertiary)', cursor: 'pointer', padding: 0, borderRadius: 'var(--r-sm)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      transition: 'all 0.15s ease',
                    }}
                    onClick={(e) => {
                      e.stopPropagation(); updateChapter(chapter.id, { confirmed: false });
                      onRegenerateChapter(chapter.id); setStatus('ready');
                    }}
                    title="重新生成"
                    aria-label="重新生成"
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>

              {isExpanded && !isEditing && (
                <div
                  style={{
                    padding: '0 var(--spacing-5) var(--spacing-3) var(--spacing-10)', fontSize: 'var(--text-base)',
                    lineHeight: 1.6, color: 'var(--color-text-secondary)',
                    whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  }}
                >
                  {chapter.content}
                </div>
              )}
              {isExpanded && isEditing && (
                <div style={{ padding: '0 var(--spacing-5) var(--spacing-3) var(--spacing-10)' }}>
                  <textarea
                    className="chat-card-inline-editor"
                    style={{
                      width: '100%', minHeight: 100,
                      color: 'var(--color-text-primary)', fontSize: 'var(--text-base)',
                      lineHeight: 1.6, padding: 'var(--spacing-3)', resize: 'vertical',
                      fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
                    }}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    autoFocus
                  />
                  <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-2)', justifyContent: 'flex-end' }}>
                    <button
                      style={{
                        display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
                        borderRadius: 'var(--r-sm)', border: 'var(--color-border-default)',
                        background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)',
                        cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s ease',
                      }}
                      onClick={cancelEdit}
                    >
                      取消
                    </button>
                    <button
                      style={{
                        display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', padding: 'var(--spacing-2) var(--spacing-3)',
                        borderRadius: 'var(--r-sm)', border: 'none', background: 'var(--color-accent)',
                        color: 'var(--color-accent-contrast)', fontSize: 'var(--text-xs)', cursor: 'pointer', fontWeight: 500,
                        transition: 'all 0.15s ease',
                      }}
                      onClick={saveEdit}
                    >
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </CardShell>
  );
};

export default ScriptCard;
