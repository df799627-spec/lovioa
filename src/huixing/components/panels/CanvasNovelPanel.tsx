import { useMemo, useState, type DragEvent } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  GripVertical,
  Move,
} from 'lucide-react';
import { splitNovelChapters, type NovelChapter } from '../../lib/novelChapters';
import { useProjectStore } from '../../store/useProjectStore';

export const CANVAS_CHAPTER_MIME = 'application/canvas-chapter';

export type CanvasChapterDragPayload = {
  id: string;
  title: string;
  content: string;
  index: number;
};

function resolveNovel(project: ReturnType<typeof useProjectStore.getState>['project']): string {
  if (project?.novel?.trim()) return project.novel;

  const novelDocument = [
    ...(project?.markdownDocuments || []),
    ...(project?.markdownFiles || []),
  ].find((document) => document.kind === 'novel');
  const documentRecord = novelDocument as Record<string, unknown> | undefined;
  return String(documentRecord?.contentMarkdown ?? documentRecord?.content_markdown ?? '');
}

function chapterSummary(chapter: NovelChapter): string {
  const firstParagraph = chapter.content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .find(Boolean);
  return firstParagraph || '本章还没有正文内容';
}

export function chapterDragPayload(chapter: NovelChapter, index: number): CanvasChapterDragPayload {
  return {
    id: chapter.id,
    title: chapter.title || `第${index + 1}章`,
    content: chapter.content,
    index,
  };
}

function handleChapterDragStart(event: DragEvent<HTMLElement>, chapter: NovelChapter, index: number) {
  const payload = chapterDragPayload(chapter, index);
  event.dataTransfer.setData(CANVAS_CHAPTER_MIME, JSON.stringify(payload));
  event.dataTransfer.setData('text/plain', `章节：${payload.title}`);
  event.dataTransfer.effectAllowed = 'copy';
}

function ChapterPreview({
  chapter,
  index,
  total,
  onPrevious,
  onNext,
}: {
  chapter: NovelChapter;
  index: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const paragraphs = chapter.content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const visibleParagraphs = paragraphs.slice(0, 8);

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--color-workspace-canvas)]">
      <div className="border-b border-[var(--color-workspace-border)] px-4 py-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-canvas-accent)]">
            Chapter {String(index + 1).padStart(2, '0')}
          </span>
          <span className="text-xs text-[var(--color-workspace-muted)]">
            {index + 1} / {total}
          </span>
        </div>
        <h2 className="text-base font-semibold leading-6 text-[var(--color-workspace-text)]">
          {chapter.title}
        </h2>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {visibleParagraphs.length > 0 ? (
          <div className="space-y-4">
            {visibleParagraphs.map((paragraph, paragraphIndex) => (
              <p
                key={`${chapter.id}-${paragraphIndex}`}
                className="whitespace-pre-wrap text-xs leading-7 text-[var(--color-workspace-secondary)]"
              >
                {paragraph}
              </p>
            ))}
            {paragraphs.length > visibleParagraphs.length && (
              <div className="border-t border-dashed border-[var(--color-workspace-border)] pt-3 text-xs text-[var(--color-workspace-muted)]">
                还有 {paragraphs.length - visibleParagraphs.length} 个段落，拖入画布查看完整章节单元
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full min-h-32 items-center justify-center text-center text-xs text-[var(--color-workspace-muted)]">
            本章还没有正文内容
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--color-workspace-border)] px-4 py-3">
        <button
          type="button"
          onClick={onPrevious}
          disabled={index === 0}
          className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1.5 text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronLeft size={14} /> 上一章
        </button>
        <button
          type="button"
          draggable
          onDragStart={(event) => handleChapterDragStart(event, chapter, index)}
          className="flex items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--color-canvas-accent)]/45 bg-[var(--color-canvas-accent)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--color-canvas-accent)] transition hover:bg-[var(--color-canvas-accent)]/18"
          title="拖到画布中创建文本节点"
        >
          <Move size={12} /> 拖入画布
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={index === total - 1}
          className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1.5 text-xs text-[var(--color-workspace-secondary)] transition hover:bg-[var(--color-workspace-hover)] disabled:cursor-not-allowed disabled:opacity-35"
        >
          下一章 <ChevronRight size={14} /> </button>
      </div>
    </section>
  );
}

export default function CanvasNovelPanel() {
  const project = useProjectStore((state) => state.project);
  const chapters = useMemo(
    () => splitNovelChapters(resolveNovel(project)),
    [project],
  );
  const [selectedId, setSelectedId] = useState('chapter-1');
  const selectedIndex = Math.max(
    0,
    chapters.findIndex((chapter) => chapter.id === selectedId),
  );
  const selectedChapter = chapters[selectedIndex] || chapters[0];

  if (chapters.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
        <BookOpen size={24} className="text-[var(--color-workspace-muted)] opacity-50" />
        <div className="text-base text-[var(--color-workspace-secondary)]">还没有可放入画布的章节</div>
        <div className="text-xs leading-6 text-[var(--color-workspace-muted)]">
          生成或导入正文后显示章节
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--color-workspace-border)] px-4 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookOpen size={14} className="text-[var(--color-canvas-accent)]" />
              <h1 className="truncate text-base font-semibold text-[var(--color-workspace-text)]">
                章节预览
              </h1>
              <span className="rounded-[var(--r-full)] bg-[var(--color-workspace-hover)] px-2 py-0.5 text-xs text-[var(--color-workspace-muted)]">
                {chapters.length} 章
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-[var(--color-workspace-muted)]">
              章节可拖入画布 · 支持编辑和生成
            </p>
          </div>
          <FileText size={16} className="shrink-0 text-[var(--color-workspace-muted)]" />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="border-b border-[var(--color-workspace-border)] px-3 py-3">
          <div className="mb-2 flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-[0.14em] text-[var(--color-workspace-muted)]">
            <GripVertical size={12} />
            章节单元
          </div>
          <div className="space-y-1.5">
            {chapters.map((chapter, index) => {
              const active = chapter.id === selectedChapter.id;
              return (
                <button
                  key={chapter.id}
                  type="button"
                  draggable
                  onClick={() => setSelectedId(chapter.id)}
                  onDragStart={(event) => handleChapterDragStart(event, chapter, index)}
                  className={`group flex w-full items-start gap-2 rounded-[var(--r-sm)] border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-[var(--color-canvas-accent)]/45 bg-[var(--color-canvas-accent)]/10'
                      : 'border-transparent hover:border-[var(--color-workspace-border)] hover:bg-[var(--color-workspace-hover)]'
                  }`}
                  title="拖到画布中创建文本节点"
                >
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--r-sm)] text-xs font-semibold ${
                    active
                      ? 'bg-[var(--color-canvas-accent)] text-[var(--color-accent-contrast)]'
                      : 'bg-[var(--color-workspace-hover)] text-[var(--color-workspace-muted)]'
                  }`}>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-xs font-medium text-[var(--color-workspace-text)]">
                      {chapter.title}
                    </strong>
                    <span className="mt-0.5 block truncate text-xs text-[var(--color-workspace-muted)]">
                      {chapterSummary(chapter)}
                    </span>
                  </span>
                  <Move size={12} className="mt-1 shrink-0 text-[var(--color-workspace-muted)] opacity-0 transition group-hover:opacity-100" />
                </button>
              );
            })}
          </div>
        </div>

        {selectedChapter && (
          <ChapterPreview
            chapter={selectedChapter}
            index={selectedIndex}
            total={chapters.length}
            onPrevious={() => setSelectedId(chapters[selectedIndex - 1]?.id || selectedChapter.id)}
            onNext={() => setSelectedId(chapters[selectedIndex + 1]?.id || selectedChapter.id)}
          />
        )}
      </div>
    </div>
  );
}
