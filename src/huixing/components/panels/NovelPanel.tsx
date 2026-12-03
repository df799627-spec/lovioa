import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import api from '../../api/client';
import {
  editOutline,
  updateDetailedOutlineFile,
} from '../../api/detailedOutlineStream';
import { useProjectStore } from '../../store/useProjectStore';
import { displayProjectTitle } from '../../lib/displayNames';
import { belongsToProject, isOutlineFile, sortOutlineFiles } from '../../lib/novelArtifacts';
import NovelPreviewPanel from '../chat/panels/NovelPreviewPanel';
import type {
  NovelPreviewChapter,
  NovelPreviewChapterFileSavePayload,
  NovelPreviewDocument,
  NovelPreviewWindowSavePayload,
} from '../chat/panels/NovelPreviewPanel';

export { splitNovelChapters } from '../../lib/novelChapters';

const FOUNDATION_PATHS = new Set([
  'settings/power-system.md',
  'settings/worldbuilding.md',
  'settings/golden-finger.md',
  'settings/characters.md',
  'settings/plot-lines.md',
  'settings/writing-style.md',
]);

function projectMarkdownDocuments(
  project: ReturnType<typeof useProjectStore.getState>['project'],
): NovelPreviewDocument[] {
  const files = (project?.markdownFiles || [])
    .filter((file) => belongsToProject(file, project?.id))
    .map((file) => ({
      id: file.id,
      filePath: file.filePath || file.file_path,
      kind: file.kind,
      title: file.title,
      contentMarkdown: file.contentMarkdown || file.content_markdown || '',
      contentLength: file.contentLength ?? file.content_length,
      content_length: file.content_length ?? file.contentLength,
      hasContent: file.hasContent ?? file.has_content,
      has_content: file.has_content ?? file.hasContent,
      version: file.version,
      status: file.status,
      updatedAt: file.updatedAt || file.updated_at,
    }));
  const legacyDocuments = (project?.markdownDocuments || [])
    .filter((file) => belongsToProject(file, project?.id))
    .map((file) => ({
      id: file.id,
      filePath: file.kind === 'outline' ? 'outline/setting-outline.md' : undefined,
      kind: file.kind,
      title: file.title,
      contentMarkdown: file.contentMarkdown || '',
      contentLength: file.contentLength ?? file.content_length,
      content_length: file.content_length ?? file.contentLength,
      hasContent: file.hasContent ?? file.has_content,
      has_content: file.has_content ?? file.hasContent,
      version: file.version,
      status: file.status,
      updatedAt: file.updatedAt,
    }));
  const filePaths = new Set(files.map((file) => file.filePath).filter(Boolean));
  return [
    ...files,
    ...legacyDocuments.filter((file) => !file.filePath || !filePaths.has(file.filePath)),
  ];
}

function normalizeOutline(project: ReturnType<typeof useProjectStore.getState>['project']): string {
  const markdownFiles = sortOutlineFiles(
    projectMarkdownDocuments(project).filter((file) => (
      isOutlineFile(file) && Boolean(file.contentMarkdown.trim())
    )),
  );
  if (markdownFiles.length > 0) {
    return markdownFiles
      .map((file) => file.contentMarkdown)
      .join('\n\n');
  }

  return '';
}

function normalizeDocuments(project: ReturnType<typeof useProjectStore.getState>['project']): {
  settings: NovelPreviewDocument[];
  detailedOutline: NovelPreviewDocument[];
  novelChapters: NovelPreviewDocument[];
} {
  const documents = projectMarkdownDocuments(project)
    .filter((file) => file.contentMarkdown.trim() || file.kind === 'novel');
  const uniqueDocuments = Array.from(
    new Map(documents.map((file) => [file.filePath || file.id, file])).values(),
  );

  return {
    settings: uniqueDocuments.filter((file) => (
      file.kind === 'settings' || file.kind === 'foundation' || isOutlineFile(file)
    )),
    detailedOutline: uniqueDocuments.filter((file) => file.kind === 'detailed_outline'),
    novelChapters: uniqueDocuments
      .filter((file) => file.kind === 'novel')
      .sort((left, right) => (
        String(left.filePath || '').localeCompare(String(right.filePath || ''), 'zh-CN', {
          numeric: true,
        })
      )),
  };
}

export default function NovelPanel() {
  const project = useProjectStore((state) => state.project);
  const setProject = useProjectStore((state) => state.setProject);
  const setProjects = useProjectStore((state) => state.setProjects);
  const fetchProject = useProjectStore((state) => state.fetchProject);
  const loadProjectDocumentsContent = useProjectStore(
    (state) => state.loadProjectDocumentsContent,
  );
  const loadProjectDocumentContent = useProjectStore(
    (state) => state.loadProjectDocumentContent,
  );
  const [busyAction, setBusyAction] = useState<'outline' | 'detailed-outline' | 'novel' | 'script' | null>(null);

  useEffect(() => {
    if (!project?.id) return;
    const documents = project.markdownDocuments || [];
    const files = project.markdownFiles || [];
    const hasUnloadedDocumentBody = documents.some((document) => (
      document.kind !== 'novel'
      &&
      document.hasContent !== false
      && typeof document.contentMarkdown !== 'string'
    ));
    const hasUnloadedFileBody = files.some((file) => (
      file.kind !== 'novel'
      &&
      (file.hasContent !== false && file.has_content !== false)
      && typeof file.contentMarkdown !== 'string'
      && typeof file.content_markdown !== 'string'
    ));
    if (!hasUnloadedDocumentBody && !hasUnloadedFileBody) return;
    void loadProjectDocumentsContent(project.id).catch((error) => {
      console.error('[NovelPanel] document load failed:', error);
    });
  }, [project?.id, loadProjectDocumentsContent]);

  const outline = normalizeOutline(project);
  const documents = useMemo(() => normalizeDocuments(project), [project]);
  const novelDocument = useMemo(
    () => projectMarkdownDocuments(project).find((document) => document.kind === 'novel'),
    [project],
  );
  const novelStatus = projectMarkdownDocuments(project)
    .find((document) => document.kind === 'novel')?.status;
  const [novelWindow, setNovelWindow] = useState<{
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
  } | null>(null);
  const [novelWindowLoading, setNovelWindowLoading] = useState(false);
  const [novelWindowSaving, setNovelWindowSaving] = useState(false);
  const loadNovelWindow = useCallback(async (offset = 0) => {
    if (!project?.id || !novelDocument?.id) return;
    setNovelWindowLoading(true);
    try {
      const response = await api.getProjectDocumentWindow(
        project.id,
        'novel',
        offset,
        5000,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '正文读取失败');
      }
      const data = response.data as Record<string, unknown>;
      const nextOffset = Number(data.nextOffset ?? data.next_offset);
      setNovelWindow({
        documentId: String(data.id || novelDocument.id),
        title: String(data.title || novelDocument.title || '小说正文'),
        contentMarkdown: String(data.contentMarkdown ?? data.content_markdown ?? ''),
        offset: Number(data.offset ?? 0),
        limit: Number(data.limit ?? 5000),
        version: Number.isFinite(Number(data.version)) ? Number(data.version) : undefined,
        totalLength: Number(
          data.totalLength
            ?? data.total_length
            ?? novelDocument.contentLength
            ?? novelDocument.content_length
            ?? 0,
        ),
        hasPrevious: Boolean(data.hasPrevious ?? data.has_previous),
        hasNext: Boolean(data.hasNext ?? data.has_next),
        nextOffset: Number.isFinite(nextOffset) ? nextOffset : null,
      });
    } catch (error) {
      console.error('[NovelPanel] novel window load failed:', error);
    } finally {
      setNovelWindowLoading(false);
    }
  }, [novelDocument, project?.id]);

  const saveNovelWindow = useCallback(async (payload: NovelPreviewWindowSavePayload) => {
    if (!project?.id) return;
    setNovelWindowSaving(true);
    try {
      const response = await api.updateProjectDocumentWindow(
        project.id,
        'novel',
        payload,
      );
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '正文窗口保存失败');
      }
      const data = response.data as Record<string, unknown>;
      const nextOffset = Number(data.nextOffset ?? data.next_offset);
      setNovelWindow({
        documentId: String(data.id || novelDocument?.id || ''),
        title: String(data.title || novelDocument?.title || '小说正文'),
        contentMarkdown: String(data.contentMarkdown ?? data.content_markdown ?? payload.content),
        offset: Number(data.offset ?? payload.offset),
        limit: Number(data.limit ?? 5000),
        version: Number.isFinite(Number(data.version)) ? Number(data.version) : undefined,
        totalLength: Number(
          data.totalLength
            ?? data.total_length
            ?? novelDocument?.contentLength
            ?? novelDocument?.content_length
            ?? 0,
        ),
        hasPrevious: Boolean(data.hasPrevious ?? data.has_previous),
        hasNext: Boolean(data.hasNext ?? data.has_next),
        nextOffset: Number.isFinite(nextOffset) ? nextOffset : null,
      });
    } catch (error) {
      console.error('[NovelPanel] novel window save failed:', error);
      throw error;
    } finally {
      setNovelWindowSaving(false);
    }
  }, [novelDocument, project?.id]);

  const requestNovelChapter = useCallback(async (filePath: string) => {
    if (!project?.id || !filePath) return;
    await loadProjectDocumentContent(project.id, { filePath });
  }, [loadProjectDocumentContent, project?.id]);

  const saveNovelChapter = useCallback(async (payload: NovelPreviewChapterFileSavePayload) => {
    if (!project?.id || !payload.filePath) return;
    const response = await api.updateProjectMarkdownFile(project.id, payload.filePath, {
      content: payload.content,
      expectedVersion: payload.expectedVersion,
    });
    if (response.code !== 0) {
      throw new Error(response.message || '章节 Markdown 保存失败');
    }
    await loadProjectDocumentContent(project.id, { filePath: payload.filePath });
  }, [loadProjectDocumentContent, project?.id]);

  useEffect(() => {
    setNovelWindow(null);
    if (!project?.id || !novelDocument?.id) return;
    void loadNovelWindow(0);
  }, [loadNovelWindow, novelDocument?.id, project?.id]);

  const hasPreviewContent = Boolean(
    project?.novel?.trim()
    || novelDocument?.hasContent
    || novelDocument?.contentMarkdown?.trim()
    || outline.trim()
    || documents.settings.length > 0
    || documents.detailedOutline.length > 0,
  );

  const updateProjectNovel = (novel: string) => {
    if (!project) return;
    setProject({ ...project, novel, updatedAt: Date.now() });
    setProjects(useProjectStore.getState().projects.map((item) => (
      item.id === project.id ? { ...item, novel, updatedAt: Date.now() } : item
    )));
  };

  const saveNovel = async (novel: string) => {
    if (!project || !novel.trim()) return;
    setBusyAction('novel');
    try {
      const response = await api.updateNovel(project.id, novel, { splitChapters: true });
      if (response.code !== 0) throw new Error(response.message || '小说正文保存失败');
      updateProjectNovel(novel);
    } catch (error) {
      console.error('[NovelPanel] novel save failed:', error);
    } finally {
      setBusyAction(null);
    }
  };

  const splitNovel = async () => {
    if (!project) return;
    setBusyAction('novel');
    try {
      const response = await api.splitNovel(project.id);
      if (response.code !== 0) {
        throw new Error(response.message || '章节拆分失败');
      }
      await fetchProject(project.id);
    } catch (error) {
      console.error('[NovelPanel] novel split failed:', error);
    } finally {
      setBusyAction(null);
    }
  };

  const requestAIEdit = async (request: Parameters<typeof editOutline>[1]) => {
    if (!project) throw new Error('当前没有打开项目');
    setBusyAction(request.kind === 'detailed_outline' ? 'detailed-outline' : 'outline');
    try {
      const filePath = request.filePath || '';
      const result = await editOutline(project.id, {
        ...request,
        kind: FOUNDATION_PATHS.has(filePath) ? 'foundation' : request.kind,
      });
      const current = useProjectStore.getState().project;
      if (result.path) {
        const savedFile = {
          id: result.path,
          projectId: project.id,
          filePath: result.path,
          kind: FOUNDATION_PATHS.has(result.path)
            ? 'foundation'
            : result.path.startsWith('settings/')
              ? 'settings'
              : result.path.startsWith('outline/')
                ? 'outline'
                : result.path.startsWith('detailed-outline/')
                  ? 'detailed_outline'
                  : 'generic',
          title: result.path,
          contentMarkdown: result.content,
          version: result.version,
          status: result.status,
        };
        const replaceSavedFile = (files: typeof project.markdownFiles) => [
          ...(files || []).filter((file) => (file.filePath || file.file_path) !== result.path),
          savedFile,
        ];
        if (current?.id === project.id) {
          useProjectStore.getState().setProject({
            ...current,
            markdownFiles: replaceSavedFile(current.markdownFiles),
            updatedAt: Date.now(),
          });
        }
        useProjectStore.getState().setProjects(
          useProjectStore.getState().projects.map((item) => (
            item.id === project.id
              ? { ...item, markdownFiles: replaceSavedFile(item.markdownFiles), updatedAt: Date.now() }
              : item
          )),
        );
      }
      return result;
    } finally {
      setBusyAction(null);
    }
  };

  const saveDetailedOutline = async (payload: {
    filePath: string;
    content: string;
    expectedVersion?: number;
  }) => {
    if (!project) return;
    setBusyAction('detailed-outline');
    try {
      const response = await updateDetailedOutlineFile(project.id, payload);
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || '文档保存失败');
      }
      const saved = response.data;
      const savedKind = FOUNDATION_PATHS.has(saved.path)
        ? 'foundation'
        : saved.path.startsWith('settings/')
          ? 'settings'
          : saved.path.startsWith('outline/')
            ? 'outline'
            : saved.path.startsWith('detailed-outline/')
              ? 'detailed_outline'
              : 'generic';
      const current = useProjectStore.getState().project;
      if (current?.id === project.id) {
        useProjectStore.getState().setProject({
          ...current,
          markdownFiles: [
            ...(current.markdownFiles || []).filter((file) => (file.filePath || file.file_path) !== saved.path),
            {
              id: saved.path,
              projectId: project.id,
              filePath: saved.path,
              kind: savedKind,
              title: saved.path,
              contentMarkdown: saved.content,
              version: saved.version,
              status: saved.status,
            },
          ],
          updatedAt: Date.now(),
        });
      }
      useProjectStore.getState().setProjects(
        useProjectStore.getState().projects.map((item) => (
          item.id === project.id
            ? {
                ...item,
                markdownFiles: [
                  ...(item.markdownFiles || []).filter((file) => (file.filePath || file.file_path) !== saved.path),
                  {
                    id: saved.path,
                    projectId: project.id,
                    filePath: saved.path,
                    kind: savedKind,
                    title: saved.path,
                    contentMarkdown: saved.content,
                    version: saved.version,
                    status: saved.status,
                  },
                ],
                updatedAt: Date.now(),
              }
            : item
        )),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const generateScript = async (chapter: NovelPreviewChapter) => {
    if (!project || !chapter.content.trim()) return;
    setBusyAction('script');
    try {
      const response = await api.generateScriptFromNovel(
        project.id,
        `## ${chapter.title || '当前章节'}\n\n${chapter.content}`,
      );
      if (response.code !== 0) throw new Error(response.message || '剧本生成失败');
      await fetchProject(project.id);
    } catch (error) {
      console.error('[NovelPanel] novel to script failed:', error);
    } finally {
      setBusyAction(null);
    }
  };

  if (!hasPreviewContent) {
    return (
      <div className="h-full overflow-auto p-4">
        <div className="flex flex-col items-center justify-center gap-3 px-8 py-12 text-center text-[var(--color-workspace-muted)]">
          <BookOpen size={24} className="opacity-35" />
          <div className="text-base text-[var(--color-workspace-secondary)]">还没有可预览的小说文档</div>
          <div className="max-w-[320px] text-xs leading-6 text-[var(--color-workspace-muted)]">
            总纲 · 设定 · 细纲 · 正文均可开始
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-4">
      <NovelPreviewPanel
        key={project?.id || 'novel-preview'}
        title={`${displayProjectTitle(project?.title, '小说正文')} - 小说`}
        novel={project?.novel}
        novelDocumentId={novelDocument?.id}
        novelDocumentLength={
          novelDocument?.contentLength
          ?? novelDocument?.content_length
        }
        novelWindow={novelWindow}
        novelWindowLoading={novelWindowLoading}
        novelWindowSaving={novelWindowSaving}
        onRequestNovelWindow={loadNovelWindow}
        onSaveNovelWindow={saveNovelWindow}
        novelChapterDocuments={documents.novelChapters}
        onRequestNovelChapter={requestNovelChapter}
        onSaveNovelChapter={saveNovelChapter}
        novelStatus={novelStatus}
        outline={outline}
        settingsDocuments={documents.settings}
        detailedOutlineDocuments={documents.detailedOutline}
        disabled={busyAction !== null}
        onAIEdit={requestAIEdit}
        onSaveSettingDocument={saveDetailedOutline}
        onSaveDetailedOutline={saveDetailedOutline}
        onSaveNovel={(novel) => void saveNovel(novel)}
        onSplitNovel={() => void splitNovel()}
        onGenerateScript={(chapter) => void generateScript(chapter)}
      />
    </div>
  );
}
