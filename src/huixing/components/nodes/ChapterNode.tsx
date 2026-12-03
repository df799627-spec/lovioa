import { memo } from 'react';
import { BookOpen, FileText } from 'lucide-react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { LegacyCanvasNodeData } from '../../types';
import RelationDot from './RelationDot';
import NodeConnectHandle from './NodeConnectHandle';

type ChapterCanvasNode = Node<LegacyCanvasNodeData> & { parentId?: string };

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function ChapterNode({ id, data, selected, width, height }: NodeProps<ChapterCanvasNode>) {
  const title = text(data.title ?? data.label) || '未命名章节';
  const content = text((data as Record<string, unknown>).chapterContent ?? data.description ?? data.content);
  const chapterIndex = Number((data as Record<string, unknown>).chapterIndex);
  const chapterLabel = Number.isFinite(chapterIndex) ? `第 ${chapterIndex + 1} 章` : '章节单元';
  const paragraphs = content.split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean);
  const preview = paragraphs.slice(0, 4);
  const nodeWidth = typeof data.width === 'number' ? data.width : width ?? 380;
  const nodeHeight = typeof data.height === 'number' ? data.height : height ?? 290;

  return (
    <article
      className={`relative overflow-hidden rounded-[var(--r-md)] border bg-[var(--color-bg-tertiary)] ${
        selected
          ? 'border-[var(--color-canvas-accent)] shadow-xl ring-1 ring-[var(--color-canvas-accent)]/25'
          : 'border-[var(--color-border-default)] shadow-lg'
      }`}
      style={{ width: nodeWidth, height: nodeHeight }}
      aria-label={`${chapterLabel} ${title}`}
    >
      <header className="flex items-center gap-2 border-b border-[var(--color-canvas-accent)]/25 bg-[var(--color-canvas-accent)]/8 px-3 py-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-canvas-accent)]/15 text-[var(--color-canvas-accent)]">
          <BookOpen size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--color-canvas-accent)]">
            {chapterLabel}
          </div>
          <h3 className="truncate text-xs font-semibold text-[var(--color-workspace-text)]">{title}</h3>
        </div>
        <span className="shrink-0 rounded-[var(--r-full)] border border-[var(--color-workspace-border)] px-1.5 py-0.5 text-xs text-[var(--color-workspace-muted)]">
          小说
        </span>
      </header>

      <div className="flex h-[calc(100%-58px)] flex-col px-3 py-2.5">
        <div className="mb-2 flex items-center gap-1.5 text-xs text-[var(--color-workspace-muted)]">
          <FileText size={12} />
          <span>{content.replace(/\s/g, '').length} 字</span>
          <span className="text-[var(--color-workspace-border)]">·</span>
          <span>章节单元</span>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-hidden">
          {preview.length > 0 ? (
            preview.map((paragraph, index) => (
              <p key={`${id}-${index}`} className="line-clamp-2 text-xs leading-5 text-[var(--color-workspace-secondary)]">
                {paragraph}
              </p>
            ))
          ) : (
            <p className="text-xs leading-5 text-[var(--color-workspace-muted)]">本章还没有正文内容</p>
          )}
        </div>
        {paragraphs.length > preview.length && (
          <div className="mt-2 border-t border-dashed border-[var(--color-workspace-border)] pt-2 text-xs text-[var(--color-workspace-muted)]">
            + {paragraphs.length - preview.length} 个段落
          </div>
        )}
      </div>

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-2 !border-[var(--color-workspace-panel)] !bg-[var(--color-canvas-accent)]"
      />
      <RelationDot nodeId={id} />
      <NodeConnectHandle nodeId={id} />
    </article>
  );
}

export default memo(ChapterNode);
