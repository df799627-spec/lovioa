import React, { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Edit3, FileText, Save, X } from 'lucide-react';
import { splitNovelChapters } from '../../../lib/novelChapters';
import { isOutlineFile } from '../../../lib/novelArtifacts';
import type { NovelPreviewSnapshot } from '../../../lib/projectMeta';
import type {
  OutlineEditOptions,
  OutlineEditResult,
} from '../../../api/detailedOutlineStream';

export interface NovelPreviewChapter {
  id: string;
  title: string;
  content: string;
}

export interface NovelPreviewWindow {
  documentId: string;
  title?: string;
  contentMarkdown: string;
  offset: number;
  limit: number;
  totalLength: number;
  version?: number;
  hasPrevious: boolean;
  hasNext: boolean;
  nextOffset?: number | null;
}

export interface NovelPreviewWindowSavePayload {
  offset: number;
  originalContent: string;
  content: string;
  expectedVersion?: number;
}

export interface NovelPreviewChapterFileSavePayload {
  filePath: string;
  content: string;
  expectedVersion?: number;
}

export interface NovelPreviewDocument {
  id: string;
  filePath?: string;
  kind: 'settings' | 'detailed_outline' | 'generic' | string;
  title?: string;
  contentMarkdown: string;
  contentLength?: number;
  content_length?: number;
  hasContent?: boolean;
  has_content?: boolean;
  version?: number;
  status?: string;
  updatedAt?: string | number;
}

export interface NovelPreviewPanelProps {
  headerPortalTarget?: Element | null;
  title?: string;
  novel?: string;
  novelDocumentId?: string;
  novelDocumentLength?: number;
  novelWindow?: NovelPreviewWindow | null;
  novelWindowLoading?: boolean;
  novelWindowSaving?: boolean;
  onRequestNovelWindow?: (offset: number) => void | Promise<void>;
  onSaveNovelWindow?: (payload: NovelPreviewWindowSavePayload) => void | Promise<void>;
  novelChapterDocuments?: NovelPreviewDocument[];
  novelChapterLoading?: boolean;
  novelChapterSaving?: boolean;
  onRequestNovelChapter?: (filePath: string) => void | Promise<void>;
  onSaveNovelChapter?: (payload: NovelPreviewChapterFileSavePayload) => void | Promise<void>;
  onSplitNovel?: () => void | Promise<void>;
  novelStatus?: string;
  outline?: string;
  settingsDocuments?: NovelPreviewDocument[];
  detailedOutlineDocuments?: NovelPreviewDocument[];
  disabled?: boolean;
  onAIEdit?: (request: OutlineEditOptions) => Promise<OutlineEditResult>;
  onSaveSettingDocument?: (payload: {
    filePath: string;
    content: string;
    expectedVersion?: number;
  }) => Promise<void>;
  onSaveDetailedOutline?: (payload: {
    filePath: string;
    content: string;
    expectedVersion?: number;
  }) => Promise<void>;
  onSaveNovel?: (novel: string) => void;
  onRequestAI?: (request: {
    type: 'rewrite' | 'continue' | 'polish' | 'compare' | 'summary' | 'characters' | 'events' | 'draft';
    chapter: NovelPreviewChapter;
    outline?: string;
    excerpt?: string;
  }) => void;
  onGenerateScript?: (chapter: NovelPreviewChapter) => void;
  snapshots?: NovelPreviewSnapshot[];
  onSaveSnapshot?: (snapshot: NovelPreviewSnapshot) => void;
  onRestoreSnapshot?: (snapshot: NovelPreviewSnapshot) => void;
}

type NovelPreviewView = 'novel' | 'detailed-outline' | 'settings';

interface NovelOutlineChapter {
  title: string;
  content: string;
}

interface NovelRange {
  id: string;
  label: string;
  chapters: NovelPreviewChapter[];
}

interface DocumentRange {
  id: string;
  label: string;
  document: NovelPreviewDocument;
}

const EMPTY_DOCUMENTS: NovelPreviewDocument[] = [];

function parseOutlineChapters(rawOutline?: string): NovelOutlineChapter[] {
  const text = String(rawOutline || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return [];
  const headings = [...text.matchAll(/^(?:#{1,3}\s*)?(第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*章[^\n]*|序章|楔子|引子|尾声)\s*:?[^\n]*$/gmu)];
  if (headings.length === 0) return [];
  return headings.map((match, index) => {
    const start = match.index ?? 0;
    const end = headings[index + 1]?.index ?? text.length;
    const heading = match[0].replace(/^#{1,3}\s*/, '').trim();
    return {
      title: heading,
      content: text.slice(start + match[0].length, end).trim(),
    };
  });
}

function chunkChapters(chapters: NovelPreviewChapter[], chunkSize = 20): NovelRange[] {
  return Array.from({ length: Math.ceil(chapters.length / chunkSize) }, (_, index) => {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, chapters.length);
    return {
      id: `novel-range-${start + 1}-${end}`,
      label: `第 ${start + 1}-${end} 章`,
      chapters: chapters.slice(start, end),
    };
  });
}

function chunkDocuments(documents: NovelPreviewDocument[], chunkSize = 20): DocumentRange[] {
  return Array.from({ length: Math.ceil(documents.length / chunkSize) }, (_, index) => {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, documents.length);
    return {
      id: `document-range-${start + 1}-${end}`,
      label: `第 ${start + 1}-${end} 章`,
      document: documents[start],
    };
  });
}

function getChapterFileNumber(document: NovelPreviewDocument, fallback: number): number {
  const match = String(document.filePath || '').match(/novel\/0*(\d+)\.md$/u);
  return match ? Number(match[1]) : fallback;
}

function getDocumentRangeLabel(document: NovelPreviewDocument, index: number): string {
  const source = `${document.filePath || ''} ${document.title || ''}`;
  const match = source.match(/(\d{1,3})\s*[-_~至到]\s*(\d{1,3})/u);
  if (match) {
    return `第 ${Number(match[1])}-${Number(match[2])} 章`;
  }
  const start = index * 20 + 1;
  return `第 ${start}-${start + 19} 章`;
}

function buildDocumentRanges(documents: NovelPreviewDocument[]): DocumentRange[] {
  return documents.map((document, index) => ({
    id: document.id,
    label: getDocumentRangeLabel(document, index),
    document,
  }));
}

function getDocumentLabel(document: NovelPreviewDocument, index: number, fallback: string): string {
  if (document.title?.trim()) return document.title.trim();
  if (document.filePath?.trim()) return document.filePath.trim().split('/').pop() || document.filePath.trim();
  return `${fallback} ${index + 1}`;
}

function getNovelTitle(title?: string): string {
  return title?.replace(/\s*[-—]\s*小说\s*$/u, '').trim() || '小说';
}

interface ContentSelectProps {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}

const ContentSelect: React.FC<ContentSelectProps> = ({ label, value, options, onChange }) => (
  <label className="novel-preview-panel__capsule">
    <select
      aria-label={label}
      className="novel-preview-panel__capsule-select"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  </label>
);

interface DocumentReaderProps {
  label: string;
  ranges: DocumentRange[];
  selectedRangeIndex: number;
}

const DocumentReader: React.FC<DocumentReaderProps> = ({
  label,
  ranges,
  selectedRangeIndex,
}) => {
  const selectedRange = ranges[selectedRangeIndex] || ranges[0];
  const document = selectedRange?.document;

  if (!document) {
    return (
      <div className="novel-preview-panel__empty" style={emptyStateStyle}>
        <FileText size={24} strokeWidth={1.5} style={{ opacity: 0.35 }} />
        <div>{label}还没有内容</div>
      </div>
    );
  }

  return (
    <div className="novel-preview-panel__document-view">
      <div className="novel-preview-panel__document-scroll">
        <article className="novel-preview-panel__document-column">
          <h2 className="novel-preview-panel__document-title">
            {document.title || document.filePath || selectedRange.label}
          </h2>
          <pre className="novel-preview-panel__document-content">{document.contentMarkdown}</pre>
        </article>
      </div>
    </div>
  );
};

const NovelPreviewPanel: React.FC<NovelPreviewPanelProps> = (props) => {
  const novel = typeof props.novel === 'string' ? props.novel : '';
  const novelWindow = props.novelWindow;
  const novelChapterDocuments = useMemo(
    () => (props.novelChapterDocuments ?? [])
      .filter((document) => String(document.filePath || '').startsWith('novel/'))
      .sort((left, right) => (
        getChapterFileNumber(left, 0) - getChapterFileNumber(right, 0)
      )),
    [props.novelChapterDocuments],
  );
  const isChapterFileReader = novelChapterDocuments.length > 0;
  const isWindowReader = Boolean(props.novelDocumentId || novelWindow) && !isChapterFileReader;
  const outline = typeof props.outline === 'string' ? props.outline : '';
  const settingsDocuments = props.settingsDocuments ?? EMPTY_DOCUMENTS;
  const detailedOutlineDocuments = props.detailedOutlineDocuments ?? EMPTY_DOCUMENTS;
  const hasAuthoredOutlineDocument = settingsDocuments.some((document) => (
    isOutlineFile(document) && document.contentMarkdown.trim()
  ));
  const normalizedSettingsDocuments = useMemo(() => [
    ...settingsDocuments,
    ...(!hasAuthoredOutlineDocument && outline.trim()
      ? [{
          id: 'project-outline-fallback',
          filePath: 'outline/setting-outline.md',
          kind: 'outline',
          title: '设定总纲',
          contentMarkdown: outline,
        }]
      : []),
  ].filter((document) => document.contentMarkdown.trim()), [hasAuthoredOutlineDocument, outline, settingsDocuments]);
  const normalizedDetailedOutlineDocuments = useMemo(
    () => detailedOutlineDocuments.filter((document) => document.contentMarkdown.trim()),
    [detailedOutlineDocuments],
  );
  const outlineChapters = useMemo(() => parseOutlineChapters(outline), [outline]);
  const sourceChapters = useMemo(
    () => isWindowReader
      ? []
      : splitNovelChapters(novel, outlineChapters.map((chapter) => chapter.title)),
    [isWindowReader, novel, outlineChapters],
  );
  const novelRanges = useMemo(() => chunkChapters(sourceChapters), [sourceChapters]);
  const novelFileRanges = useMemo(
    () => chunkDocuments(novelChapterDocuments),
    [novelChapterDocuments],
  );
  const detailedRanges = useMemo(
    () => buildDocumentRanges(normalizedDetailedOutlineDocuments),
    [normalizedDetailedOutlineDocuments],
  );
  const settingsRanges = useMemo(
    () => buildDocumentRanges(normalizedSettingsDocuments),
    [normalizedSettingsDocuments],
  );
  const viewOptions = useMemo<Array<{ value: NovelPreviewView; label: string }>>(() => [
    ...((novel.trim() || isWindowReader || isChapterFileReader)
      ? [{ value: 'novel' as const, label: '正文' }]
      : []),
    ...(detailedRanges.length > 0 ? [{ value: 'detailed-outline' as const, label: '细纲' }] : []),
    ...(settingsRanges.length > 0 ? [{ value: 'settings' as const, label: '设定集' }] : []),
  ], [detailedRanges.length, isWindowReader, novel, settingsRanges.length]);
  const [activeView, setActiveView] = useState<NovelPreviewView>(() => viewOptions[0]?.value || 'novel');
  const [novelRangeIndex, setNovelRangeIndex] = useState(0);
  const [novelFileRangeIndex, setNovelFileRangeIndex] = useState(0);
  const [novelFileIndex, setNovelFileIndex] = useState(0);
  const [detailedRangeIndex, setDetailedRangeIndex] = useState(0);
  const [settingsRangeIndex, setSettingsRangeIndex] = useState(0);
  const [editingWindow, setEditingWindow] = useState(false);
  const [windowDraft, setWindowDraft] = useState('');
  const [editingChapterFile, setEditingChapterFile] = useState(false);
  const [chapterFileDraft, setChapterFileDraft] = useState('');
  const readerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (viewOptions.some((option) => option.value === activeView)) return;
    setActiveView(viewOptions[0]?.value || 'novel');
  }, [activeView, viewOptions]);

  useEffect(() => {
    setNovelRangeIndex((current) => Math.min(current, Math.max(0, novelRanges.length - 1)));
  }, [novelRanges.length]);

  useEffect(() => {
    setNovelFileRangeIndex((current) => Math.min(
      current,
      Math.max(0, novelFileRanges.length - 1),
    ));
    setNovelFileIndex(0);
  }, [novelFileRanges.length]);

  useEffect(() => {
    const currentRange = novelFileRanges[novelFileRangeIndex];
    const start = novelFileRangeIndex * 20;
    const maxIndex = currentRange ? Math.max(0, Math.min(19, novelChapterDocuments.length - start - 1)) : 0;
    setNovelFileIndex((current) => Math.min(current, maxIndex));
  }, [novelChapterDocuments.length, novelFileRangeIndex, novelFileRanges]);

  useEffect(() => {
    setDetailedRangeIndex((current) => Math.min(current, Math.max(0, detailedRanges.length - 1)));
  }, [detailedRanges.length]);

  useEffect(() => {
    setSettingsRangeIndex((current) => Math.min(current, Math.max(0, settingsRanges.length - 1)));
  }, [settingsRanges.length]);

  useEffect(() => {
    if (readerRef.current) {
      readerRef.current.scrollTop = 0;
    }
  }, [
    activeView,
    novelRangeIndex,
    novelFileRangeIndex,
    novelFileIndex,
    detailedRangeIndex,
    settingsRangeIndex,
  ]);

  useEffect(() => {
    setEditingWindow(false);
    setWindowDraft(novelWindow?.contentMarkdown || '');
  }, [novelWindow?.documentId, novelWindow?.offset, novelWindow?.contentMarkdown]);

  const currentNovelFileRange = novelFileRanges[novelFileRangeIndex];
  const currentNovelFileDocuments = currentNovelFileRange
    ? novelChapterDocuments.slice(novelFileRangeIndex * 20, novelFileRangeIndex * 20 + 20)
    : [];
  const currentNovelFile = currentNovelFileDocuments[novelFileIndex];

  useEffect(() => {
    setEditingChapterFile(false);
    setChapterFileDraft(currentNovelFile?.contentMarkdown || '');
    if (
      currentNovelFile
      && !currentNovelFile.contentMarkdown.trim()
      && currentNovelFile.hasContent !== false
      && currentNovelFile.has_content !== false
      && props.onRequestNovelChapter
    ) {
      void props.onRequestNovelChapter(currentNovelFile.filePath || '');
    }
  }, [
    currentNovelFile?.contentMarkdown,
    currentNovelFile?.filePath,
    currentNovelFile?.id,
    props.onRequestNovelChapter,
  ]);

  const currentNovelRange = novelRanges[novelRangeIndex];
  const currentDetailedRange = detailedRanges[detailedRangeIndex];
  const currentSettingsRange = settingsRanges[settingsRangeIndex];
  const currentRangeOptions = activeView === 'novel'
    ? (isChapterFileReader
      ? novelFileRanges.map((range) => ({ value: range.id, label: range.label }))
      : isWindowReader
      ? []
      : novelRanges.map((range) => ({ value: range.id, label: range.label })))
    : activeView === 'detailed-outline'
      ? detailedRanges.map((range) => ({ value: range.id, label: range.label }))
      : settingsRanges.map((range, index) => ({
        value: range.id,
        label: getDocumentLabel(range.document, index, '设定集'),
      }));
  const currentRangeValue = activeView === 'novel'
    ? isChapterFileReader
      ? currentNovelFileRange?.id || ''
      : currentNovelRange?.id || ''
    : activeView === 'detailed-outline'
      ? currentDetailedRange?.id || ''
      : currentSettingsRange?.id || '';

  const selectView = (value: string) => {
    setActiveView(value as NovelPreviewView);
  };

  const selectRange = (value: string) => {
    if (activeView === 'novel') {
      if (isChapterFileReader) {
        const nextIndex = novelFileRanges.findIndex((range) => range.id === value);
        if (nextIndex >= 0) {
          setNovelFileRangeIndex(nextIndex);
          setNovelFileIndex(0);
        }
        return;
      }
      const nextIndex = novelRanges.findIndex((range) => range.id === value);
      if (nextIndex >= 0) setNovelRangeIndex(nextIndex);
      return;
    }
    if (activeView === 'detailed-outline') {
      const nextIndex = detailedRanges.findIndex((range) => range.id === value);
      if (nextIndex >= 0) setDetailedRangeIndex(nextIndex);
      return;
    }
    const nextIndex = settingsRanges.findIndex((range) => range.id === value);
    if (nextIndex >= 0) setSettingsRangeIndex(nextIndex);
  };

  const selectNovelFile = (value: string) => {
    const nextIndex = currentNovelFileDocuments.findIndex(
      (document) => document.filePath === value,
    );
    if (nextIndex >= 0) setNovelFileIndex(nextIndex);
  };

  const beginWindowEdit = () => {
    if (!novelWindow) return;
    setWindowDraft(novelWindow.contentMarkdown);
    setEditingWindow(true);
  };

  const cancelWindowEdit = () => {
    setWindowDraft(novelWindow?.contentMarkdown || '');
    setEditingWindow(false);
  };

  const saveWindowEdit = async () => {
    if (!novelWindow || !props.onSaveNovelWindow) return;
    await props.onSaveNovelWindow({
      offset: novelWindow.offset,
      originalContent: novelWindow.contentMarkdown,
      content: windowDraft,
      expectedVersion: novelWindow.version,
    });
    setEditingWindow(false);
  };

  const beginChapterFileEdit = () => {
    if (!currentNovelFile?.contentMarkdown.trim()) return;
    setChapterFileDraft(currentNovelFile.contentMarkdown);
    setEditingChapterFile(true);
  };

  const cancelChapterFileEdit = () => {
    setChapterFileDraft(currentNovelFile?.contentMarkdown || '');
    setEditingChapterFile(false);
  };

  const saveChapterFileEdit = async () => {
    if (!currentNovelFile?.filePath || !props.onSaveNovelChapter) return;
    await props.onSaveNovelChapter({
      filePath: currentNovelFile.filePath,
      content: chapterFileDraft,
      expectedVersion: currentNovelFile.version,
    });
    setEditingChapterFile(false);
  };

  if (viewOptions.length === 0) {
    return (
      <div className="novel-preview-panel novel-preview-panel--immersive">
        <div className="novel-preview-panel__empty" style={emptyStateStyle}>
          <BookOpen size={28} strokeWidth={1.5} style={{ opacity: 0.35 }} />
          <div className="novel-preview-panel__empty-title">小说还没有内容</div>
          <div className="novel-preview-panel__empty-copy">生成后显示正文、细纲和设定集</div>
        </div>
      </div>
    );
  }

  const header = (
    <header className="novel-preview-panel__header">
      <div className="novel-preview-panel__heading">
        <h1 className="novel-preview-panel__title">{getNovelTitle(props.title)}</h1>
      </div>
      <div className="novel-preview-panel__header-controls">
        <ContentSelect
          label="预览内容"
          value={activeView}
          options={viewOptions}
          onChange={selectView}
        />
        {currentRangeOptions.length > 0 && (
          <ContentSelect
            label={activeView === 'settings' ? '文件' : isChapterFileReader ? '章节分组' : '目录'}
            value={currentRangeValue}
            options={currentRangeOptions}
            onChange={selectRange}
          />
        )}
        {activeView === 'novel' && isChapterFileReader && currentNovelFileDocuments.length > 0 && (
          <ContentSelect
            label="章节"
            value={currentNovelFile?.filePath || ''}
            options={currentNovelFileDocuments.map((document, index) => ({
              value: document.filePath || document.id,
              label: document.title || `第${getChapterFileNumber(document, index + 1)}章`,
            }))}
            onChange={selectNovelFile}
          />
        )}
        {activeView === 'novel' && !isChapterFileReader && (novel.trim() || isWindowReader) && props.onSplitNovel && (
          <button
            type="button"
            className="novel-preview-panel__button"
            disabled={props.disabled}
            title="点击生成章节文件"
            onClick={() => { void props.onSplitNovel?.(); }}
          >
            拆分章节
          </button>
        )}
        {activeView === 'novel' && isChapterFileReader && currentNovelFile && props.onSaveNovelChapter && (
          editingChapterFile ? (
            <>
              <button
                type="button"
                className="novel-preview-panel__button"
                disabled={props.novelChapterSaving}
                onClick={cancelChapterFileEdit}
              >
                <X size={14} /> 取消
              </button>
              <button
                type="button"
                className="novel-preview-panel__button novel-preview-panel__button--primary"
                disabled={props.novelChapterSaving}
                onClick={() => { void saveChapterFileEdit(); }}
              >
                <Save size={14} /> {props.novelChapterSaving ? '保存中…' : '保存当前章节'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="novel-preview-panel__button"
              disabled={props.novelChapterLoading || !currentNovelFile.contentMarkdown.trim() || props.disabled}
              title="只编辑当前 novel/NNN.md 文件"
              onClick={beginChapterFileEdit}
            >
              <Edit3 size={14} /> 编辑当前章节
            </button>
          )
        )}
        {activeView === 'novel' && isWindowReader && novelWindow && props.onSaveNovelWindow && (
          editingWindow ? (
            <>
              <button
                type="button"
                className="novel-preview-panel__button"
                disabled={props.novelWindowSaving}
                onClick={cancelWindowEdit}
              >
                <X size={14} /> 取消
              </button>
              <button
                type="button"
                className="novel-preview-panel__button novel-preview-panel__button--primary"
                disabled={props.novelWindowSaving}
                onClick={() => { void saveWindowEdit(); }}
              >
                <Save size={14} /> {props.novelWindowSaving ? '保存中…' : '保存当前段'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="novel-preview-panel__button"
              disabled={props.novelWindowLoading || props.disabled}
              title="只编辑当前 5000 字窗口，不会一次性加载整本小说"
              onClick={beginWindowEdit}
            >
              <Edit3 size={14} /> 编辑当前段
            </button>
          )
        )}
      </div>
    </header>
  );
  const headerContent = props.headerPortalTarget
    ? createPortal(
      <div className="novel-preview-panel--immersive novel-preview-panel__header-portal-shell">
        {React.cloneElement(header, { className: 'novel-preview-panel__header novel-preview-panel__header--portal' })}
      </div>,
      props.headerPortalTarget,
    )
    : header;

  return (
    <>
      {headerContent}
      <div className="novel-preview-panel novel-preview-panel--immersive">
        {activeView === 'novel' && isChapterFileReader ? (
          <div ref={readerRef} className="novel-preview-panel__reader-scroll">
            <article className="novel-preview-panel__reader-column">
              <div className="novel-preview-panel__window-meta">
                {props.novelChapterLoading
                  ? '正在读取当前章节…'
                  : currentNovelFile
                    ? `正在编辑 ${currentNovelFile.filePath || currentNovelFile.title || '当前章节'}`
                    : '请选择章节'}
              </div>
              {editingChapterFile ? (
                <textarea
                  aria-label="当前章节 Markdown"
                  className="novel-preview-panel__window-editor"
                  value={chapterFileDraft}
                  onChange={(event) => setChapterFileDraft(event.target.value)}
                  disabled={props.novelChapterSaving}
                />
              ) : (
                <div className="novel-preview-panel__chapter-content">
                  {currentNovelFile?.contentMarkdown || (
                    props.novelChapterLoading ? '正在加载当前章节…' : '暂无章节正文'
                  )}
                </div>
              )}
              <div className="novel-preview-panel__window-pager">
                <button
                  type="button"
                  className="novel-preview-panel__button"
                  disabled={props.novelChapterLoading || novelFileRangeIndex === 0 && novelFileIndex === 0}
                  onClick={() => {
                    if (novelFileIndex > 0) {
                      setNovelFileIndex((current) => current - 1);
                    } else if (novelFileRangeIndex > 0) {
                      setNovelFileRangeIndex((current) => current - 1);
                      setNovelFileIndex(19);
                    }
                  }}
                >
                  上一章
                </button>
                <button
                  type="button"
                  className="novel-preview-panel__button novel-preview-panel__button--primary"
                  disabled={
                    props.novelChapterLoading
                    || novelFileRangeIndex >= novelFileRanges.length - 1
                      && novelFileIndex >= currentNovelFileDocuments.length - 1
                  }
                  onClick={() => {
                    if (novelFileIndex < currentNovelFileDocuments.length - 1) {
                      setNovelFileIndex((current) => current + 1);
                    } else if (novelFileRangeIndex < novelFileRanges.length - 1) {
                      setNovelFileRangeIndex((current) => current + 1);
                      setNovelFileIndex(0);
                    }
                  }}
                >
                  下一章
                </button>
              </div>
            </article>
          </div>
        ) : activeView === 'novel' && isWindowReader ? (
          <div ref={readerRef} className="novel-preview-panel__reader-scroll">
            <article className="novel-preview-panel__reader-column">
              <div className="novel-preview-panel__window-meta">
                {props.novelWindowLoading
                  ? '正在读取正文窗口…'
                  : novelWindow
                    ? `正在阅读 ${novelWindow.offset + 1}-${Math.min(
                        novelWindow.offset + novelWindow.contentMarkdown.length,
                        novelWindow.totalLength,
                      )} / ${novelWindow.totalLength} 字`
                    : '正文已保存，打开后按窗口读取'}
              </div>
              {editingWindow ? (
                <textarea
                  aria-label="当前正文窗口"
                  className="novel-preview-panel__window-editor"
                  value={windowDraft}
                  onChange={(event) => setWindowDraft(event.target.value)}
                  disabled={props.novelWindowSaving}
                />
              ) : (
                <div className="novel-preview-panel__chapter-content">
                  {novelWindow?.contentMarkdown || (
                    props.novelWindowLoading ? '正在加载正文…' : '暂无正文'
                  )}
                </div>
              )}
              <div className="novel-preview-panel__window-pager">
                <button
                  type="button"
                  className="novel-preview-panel__button"
                  disabled={
                    props.novelWindowLoading
                    || !novelWindow?.hasPrevious
                    || !props.onRequestNovelWindow
                  }
                  onClick={() => {
                    if (!novelWindow || !props.onRequestNovelWindow) return;
                    void props.onRequestNovelWindow(
                      Math.max(0, novelWindow.offset - novelWindow.limit),
                    );
                  }}
                >
                  上一段
                </button>
                <button
                  type="button"
                  className="novel-preview-panel__button novel-preview-panel__button--primary"
                  disabled={
                    props.novelWindowLoading
                    || !novelWindow?.hasNext
                    || !props.onRequestNovelWindow
                  }
                  onClick={() => {
                    if (!novelWindow || !props.onRequestNovelWindow) return;
                    void props.onRequestNovelWindow(
                      novelWindow.nextOffset ?? novelWindow.offset + novelWindow.limit,
                    );
                  }}
                >
                  下一段
                </button>
              </div>
            </article>
          </div>
        ) : activeView === 'novel' && currentNovelRange ? (
          <div ref={readerRef} className="novel-preview-panel__reader-scroll">
            <article className="novel-preview-panel__reader-column">
              {currentNovelRange.chapters.map((chapter) => (
                <section className="novel-preview-panel__chapter" key={chapter.id}>
                  <h2 className="novel-preview-panel__chapter-title">{chapter.title}</h2>
                  <div className="novel-preview-panel__chapter-content">
                    {chapter.content || '本章暂无正文。'}
                  </div>
                </section>
              ))}
            </article>
          </div>
        ) : activeView === 'detailed-outline' ? (
          <DocumentReader
            label="细纲"
            ranges={detailedRanges}
            selectedRangeIndex={detailedRangeIndex}
          />
        ) : (
          <DocumentReader
            label="设定集"
            ranges={settingsRanges}
            selectedRangeIndex={settingsRangeIndex}
          />
        )}
      </div>
    </>
  );
};

const emptyStateStyle: CSSProperties = {
  minHeight: 300,
  padding: 'var(--spacing-6)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--spacing-2)',
  textAlign: 'center',
};

export default NovelPreviewPanel;
