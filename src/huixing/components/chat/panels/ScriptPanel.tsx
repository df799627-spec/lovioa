import React from 'react';
import { Plus, RefreshCw, Copy, Check, Edit3, Loader2 } from 'lucide-react';
import PreviewHeaderPortal from './PreviewHeaderPortal';

// ── Types ──────────────────────────────────────────────────────────
export interface ScriptChapter {
  id: string;
  title: string;
  content: string;
  confirmed: boolean;
}

export interface ScriptPanelProps {
  chapters: ScriptChapter[];
  title?: string;
  previewHeaderTarget?: Element | null;
  disabled?: boolean;
  onAddChapter?: () => void;
  onRegenerate?: () => void;
  onEditChapter?: (chapterId: string, newContent: string) => void;
  onConfirmChapter?: (chapterId: string) => void;
  onConfirmAll?: () => void;
}

// ── Helpers ──────────────────────────────────────────────────────────
function spinStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { animation: 'spin 1s linear infinite' };
}

function disabledStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'none' };
}

// ── Component ──────────────────────────────────────────────────────
const ScriptPanel: React.FC<ScriptPanelProps> = ({
  chapters,
  title,
  previewHeaderTarget,
  disabled = false,
  onAddChapter,
  onRegenerate,
  onEditChapter,
  onConfirmChapter,
  onConfirmAll,
}) => {
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editDraft, setEditDraft] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  const copyAll = () => {
    const text = chapters.map((ch) => `${ch.title}\n${ch.content}`).join('\n\n');
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const hasContent = chapters.length > 0;
  return (
    <div className="script-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="script-preview-panel__header">
          <span className="script-preview-panel__title">
            {title || '剧本内容'}
          </span>
          <div className="preview-panel-header-actions">
            {onAddChapter && (
              <button
                type="button"
                className="preview-panel-header-icon"
                onClick={onAddChapter}
                disabled={disabled}
                aria-label="新增章节"
                title="新增章节"
              >
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Plus size={14} />}
              </button>
            )}
            {onRegenerate && (
              <button
                type="button"
                className="preview-panel-header-icon"
                onClick={onRegenerate}
                disabled={disabled}
                aria-label="重新生成剧本"
                title="重新生成"
              >
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />}
              </button>
            )}
            {onConfirmAll && hasContent && (
              <button
                type="button"
                className="preview-panel-header-icon"
                onClick={onConfirmAll}
                disabled={disabled}
                aria-label="确认全部章节"
                title="确认全部"
              >
                <Check size={14} />
              </button>
            )}
            {hasContent && (
              <button
                type="button"
                className="preview-panel-header-icon"
                onClick={copyAll}
                disabled={disabled}
                aria-label={copied ? '已复制剧本' : '复制剧本'}
                title={copied ? '已复制' : '复制全文'}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            )}
          </div>
        </div>
      </PreviewHeaderPortal>

      {/* Empty state */}
      {!hasContent && (
        <div className="script-preview-panel__empty">
          <div style={{ marginBottom: 'var(--spacing-3)' }}>暂无剧本内容</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--spacing-2)' }}>
            {onAddChapter && (
              <button className="script-preview-panel__button script-preview-panel__button--primary" onClick={onAddChapter} style={disabledStyle(disabled)}>
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Plus size={14} />} 创建剧本
              </button>
            )}
            {onRegenerate && (
              <button className="script-preview-panel__button" onClick={onRegenerate} style={disabledStyle(disabled)}>
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />} AI 生成
              </button>
            )}
          </div>
        </div>
      )}

      {/* Chapter list */}
      {hasContent && (
        <div className="script-preview-panel__list">
          {chapters.map((chapter) => {
            const isEditing = editingId === chapter.id;

            return (
              <div key={chapter.id} className="script-preview-panel__chapter">
                <div
                  className="script-preview-panel__chapter-header"
                >
                  <span className="script-preview-panel__chapter-title">
                    {chapter.title}
                  </span>
                </div>

                {!isEditing && (
                  <div className="script-preview-panel__chapter-content">
                    {chapter.content || <span style={{ color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>暂无内容</span>}
                    <div className="script-preview-panel__chapter-actions">
                      <button className="script-preview-panel__icon-button" onClick={() => { setEditingId(chapter.id); setEditDraft(chapter.content); }} style={disabledStyle(disabled)} title="编辑" disabled={disabled}>
                        <Edit3 size={12} />
                      </button>
                      {!chapter.confirmed && onConfirmChapter && (
                        <button className="script-preview-panel__icon-button" onClick={() => onConfirmChapter(chapter.id)} style={disabledStyle(disabled)} title="确认" disabled={disabled}>
                          <Check size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Edit mode */}
                {isEditing && (
                  <div className="script-preview-panel__edit">
                    <textarea
                      className="script-preview-panel__textarea chat-card-inline-editor"
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      autoFocus
                    />
                    <div className="script-preview-panel__edit-actions">
                      <button className="script-preview-panel__button" onClick={() => { setEditingId(null); setEditDraft(''); }}>
                        取消
                      </button>
                      <button className="script-preview-panel__button script-preview-panel__button--primary" onClick={() => { onEditChapter?.(chapter.id, editDraft); setEditingId(null); }}>
                        保存
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
};

export default ScriptPanel;
