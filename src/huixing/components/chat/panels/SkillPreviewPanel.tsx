import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import api from '../../../api/client';
import type { Skill, SkillFile } from '../../../types';
import MarkdownContent from '../MarkdownContent';
import ConfirmDialog from '../../ConfirmDialog';
import PreviewHeaderPortal from './PreviewHeaderPortal';
import { StudioAICoreIcon } from '../../icons/WorkspaceIcons';
import { NovelManuscriptEditor } from '../../workspace/NovelManuscriptEditor';

interface SkillPreviewPanelProps {
  previewHeaderTarget?: Element | null;
  skillId?: string;
  activeSkillId?: string;
  immersive?: boolean;
  disabled?: boolean;
  onSaveSkill?: (skillId: string, updates: Record<string, unknown>) => void | Promise<unknown>;
  onSaveFile?: (skillId: string, filename: string, content: string) => void | Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
}

type SkillDocument = {
  id: string;
  filename: string;
  content: string;
  isRoot?: boolean;
};

type PendingDiscardAction =
  | { kind: 'skill'; skillId?: string }
  | { kind: 'document'; documentId: string }
  | { kind: 'cancel' };

type SkillLoadState = 'idle' | 'loading' | 'ready' | 'error';

const RECENT_SKILLS_STORAGE_KEY = 'fangxinjuhui:recent-skill-previews';
const MAX_RECENT_SKILLS = 6;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function normalizeSkill(value: unknown): Skill | null {
  const source = asRecord(value);
  if (!source.id || typeof source.name !== 'string') return null;
  return source as unknown as Skill;
}

function normalizeSkills(value: unknown): Skill[] {
  if (!Array.isArray(value)) return [];
  return value.map(normalizeSkill).filter((skill): skill is Skill => Boolean(skill));
}

function readRecentSkillIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = window.localStorage.getItem(RECENT_SKILLS_STORAGE_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string').slice(0, MAX_RECENT_SKILLS)
      : [];
  } catch {
    return [];
  }
}

function rememberSkill(skillId: string) {
  if (typeof window === 'undefined' || !skillId) return;
  const next = [skillId, ...readRecentSkillIds().filter((id) => id !== skillId)].slice(0, MAX_RECENT_SKILLS);
  try {
    window.localStorage.setItem(RECENT_SKILLS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Recent navigation is an enhancement; private browsing may deny storage.
  }
}

function buildSkillMarkdown(skill: Skill) {
  if (skill.content_markdown?.trim()) {
    return skill.content_markdown.trim();
  }
  const lines = [
    '---',
    `name: ${skill.name || ''}`,
    `description: ${skill.description || ''}`,
    `category: ${skill.category || 'custom'}`,
    `domain: ${skill.domain || 'comic'}`,
    `tags: ${(skill.tags || []).join(', ')}`,
    '---',
    '',
  ];

  if (skill.user_guide?.trim()) {
    lines.push(skill.user_guide.trim(), '');
  }
  for (const [key, value] of Object.entries(skill.prompt_overrides || {})) {
    if (value?.trim()) {
      lines.push(
        `<!-- skill:prompt key="${key}" -->`,
        value.trim(),
        '<!-- /skill:prompt -->',
        '',
      );
    }
  }

  return lines.join('\n').trim();
}

function parseSkillMarkdown(markdown: string) {
  const frontmatter: Record<string, string> = {};
  const frontmatterMatch = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    for (const line of frontmatterMatch[1].split(/\r?\n/)) {
      const separator = line.indexOf(':');
      if (separator <= 0) continue;
      frontmatter[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
    }
  }

  if (!frontmatter.name?.trim()) {
    throw new Error('SKILL.md 必须包含 name 字段');
  }
  return { content_markdown: markdown.trim() };
}

function getSkillPreviewMarkdown(markdown: string): string {
  return markdown.replace(/^\uFEFF?\s*---\s*\r?\n[\s\S]*?\r?\n---\s*/u, '').trim();
}

function byIdSkill(skillId: string, skills: Skill[]): Skill | undefined {
  return skills.find((skill) => skill.id === skillId);
}

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function responseData<T>(response: { code?: number; message?: string; data?: T | null }, fallback: string): T | undefined {
  if (response.code !== undefined && response.code !== 0) {
    throw new Error(response.message || fallback);
  }
  return response.data ?? undefined;
}

function normalizeSkillFile(value: unknown): SkillFile | null {
  const source = asRecord(value);
  if (!source.id || typeof source.filename !== 'string' || typeof source.content !== 'string') return null;
  return source as unknown as SkillFile;
}

const SkillPreviewPanel: React.FC<SkillPreviewPanelProps> = ({
  skillId,
  activeSkillId,
  immersive = false,
  previewHeaderTarget,
  disabled = false,
  onSaveSkill,
  onSaveFile,
  onDirtyChange,
}) => {
  const [loadedSkillId, setLoadedSkillId] = useState(skillId);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [recentSkillIds, setRecentSkillIds] = useState<string[]>(readRecentSkillIds);
  const [libraryState, setLibraryState] = useState<SkillLoadState>('loading');
  const [libraryError, setLibraryError] = useState('');
  const [skill, setSkill] = useState<Skill | null>(null);
  const [files, setFiles] = useState<SkillFile[]>([]);
  const [loadState, setLoadState] = useState<SkillLoadState>('idle');
  const [selectedId, setSelectedId] = useState('skill-root');
  const [editing, setEditing] = useState(immersive);
  const [editorText, setEditorText] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscardAction | null>(null);
  const loadRequestRef = useRef(0);
  const skillIdPropRef = useRef(skillId);

  const loadSkillLibrary = useCallback(async () => {
    setLibraryState('loading');
    setLibraryError('');
    try {
      const response = await api.listSkills();
      const nextSkills = normalizeSkills(responseData(response, 'Skill 列表加载失败'));
      setSkills(nextSkills);
      setLibraryState('ready');
    } catch (loadError) {
      setLibraryState('error');
      setLibraryError(loadError instanceof Error ? loadError.message : 'Skill 列表加载失败');
    }
  }, []);

  const loadSkill = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    if (!loadedSkillId) {
      setSkill(null);
      setFiles([]);
      setLoadState('idle');
      return;
    }
    setLoadState('loading');
    setError('');
    try {
      const [skillResponse, filesResponse] = await Promise.all([
        api.getSkill(loadedSkillId),
        api.listSkillFiles(loadedSkillId),
      ]);
      if (requestId !== loadRequestRef.current) return;
      const nextSkill = normalizeSkill(responseData(skillResponse, 'Skill 加载失败'));
      if (!nextSkill) throw new Error('Skill 数据格式无效');
      setSkill(nextSkill);
      setFiles((responseData(filesResponse, 'Skill 文件加载失败') || []) as SkillFile[]);
      setLoadState('ready');
    } catch (loadError) {
      if (requestId !== loadRequestRef.current) return;
      setSkill(null);
      setFiles([]);
      setLoadState('error');
      setError(loadError instanceof Error ? loadError.message : 'Skill 加载失败');
    }
  }, [loadedSkillId]);

  useEffect(() => {
    void loadSkillLibrary();
  }, [loadSkillLibrary]);

  useEffect(() => {
    setSelectedId('skill-root');
    setEditing(immersive);
    void loadSkill();
    return () => {
      loadRequestRef.current += 1;
    };
  }, [immersive, loadSkill]);

  useEffect(() => {
    if (loadedSkillId) {
      rememberSkill(loadedSkillId);
      setRecentSkillIds(readRecentSkillIds());
    }
  }, [loadedSkillId]);

  const documents = useMemo<SkillDocument[]>(() => {
    if (!skill) return [];
    return [
      {
        id: 'skill-root',
        filename: 'SKILL.md',
        content: buildSkillMarkdown(skill),
        isRoot: true,
      },
      ...files.map((file) => ({
        id: file.id,
        filename: file.filename,
        content: file.content || '',
      })),
    ];
  }, [files, skill]);

  useEffect(() => {
    if (!documents.some((document) => document.id === selectedId)) setSelectedId(documents[0]?.id || 'skill-root');
  }, [documents, selectedId]);

  const selectedDocument = documents.find((document) => document.id === selectedId) || documents[0];
  const selectedDocumentContent = selectedDocument?.content || '';
  const selectedDocumentPreview = getSkillPreviewMarkdown(selectedDocumentContent);
  const hasPreviewFrontmatter = selectedDocumentPreview !== selectedDocumentContent.trim();
  const canEdit = Boolean(skill && skill.is_owner && !skill.is_builtin);
  const rootDocument = selectedDocument?.isRoot;
  const isDirty = editing && editorText !== (selectedDocument?.content || '');
  const skillOptions = useMemo(() => {
    const byId = new Map(skills.map((item) => [item.id, item]));
    const recent = recentSkillIds
      .map((id) => byId.get(id))
      .filter((item): item is Skill => Boolean(item));
    const recentIds = new Set(recent.map((item) => item.id));
    return [...recent, ...skills.filter((item) => !recentIds.has(item.id))];
  }, [recentSkillIds, skills]);

  const applySkillSelection = (nextSkillId?: string) => {
    skillIdPropRef.current = nextSkillId;
    setEditing(immersive);
    setError('');
    setLoadedSkillId(nextSkillId);
  };

  const applyDocumentSelection = (documentId: string) => {
    setEditing(immersive);
    setError('');
    setSelectedId(documentId);
  };

  const selectDocument = (documentId: string) => {
    if (documentId === selectedDocument?.id) return;
    if (isDirty) {
      setPendingDiscard({ kind: 'document', documentId });
      return;
    }
    applyDocumentSelection(documentId);
  };

  const selectSkill = (nextSkillId?: string) => {
    if (nextSkillId === loadedSkillId) return;
    if (isDirty) {
      setPendingDiscard({ kind: 'skill', skillId: nextSkillId });
      return;
    }
    applySkillSelection(nextSkillId);
  };

  useEffect(() => {
    // The toolbar prop is an external selection. Ignore internal list
    // navigation so browsing the library is not immediately overwritten.
    if (skillIdPropRef.current === skillId) return;
    if (isDirty) {
      setPendingDiscard({ kind: 'skill', skillId });
      return;
    }
    applySkillSelection(skillId);
  }, [isDirty, skillId]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!editing || immersive) {
      setEditorText(selectedDocument?.content || '');
    }
  }, [editing, immersive, selectedDocument]);

  const beginEditing = () => {
    setError('');
    setEditorText(selectedDocument?.content || '');
    setEditing(true);
  };

  const discardPendingChanges = () => {
    const pendingAction = pendingDiscard;
    setPendingDiscard(null);
    if (!pendingAction) return;
    if (pendingAction.kind === 'skill') {
      applySkillSelection(pendingAction.skillId);
      return;
    }
    if (pendingAction.kind === 'document') {
      applyDocumentSelection(pendingAction.documentId);
      return;
    }
    setEditorText(selectedDocument?.content || '');
    setEditing(immersive);
    setError('');
  };

  const cancelEditing = () => {
    if (isDirty) {
      setPendingDiscard({ kind: 'cancel' });
      return;
    }
    setEditing(immersive);
    setError('');
  };

  const saveEditing = async () => {
    if (!skill || !selectedDocument) return;
    if (rootDocument && !editorText.trim()) {
      setError('SKILL.md 不能为空，至少需要保留 name 字段');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (rootDocument) {
        const updates = parseSkillMarkdown(editorText);
        const savedSkill = normalizeSkill(await onSaveSkill?.(skill.id, updates));
        setSkill((current) => savedSkill || (current
          ? { ...current, content_markdown: editorText.trim() }
          : current));
      } else {
        const savedFile = normalizeSkillFile(
          await onSaveFile?.(skill.id, selectedDocument.filename, editorText),
        );
        setFiles((current) => current.map((file) => (
          file.id === selectedDocument.id ? savedFile || { ...file, content: editorText } : file
        )));
      }
      setEditing(immersive);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const copySelected = async () => {
    if (!selectedDocument?.content) return;
    try {
      await navigator.clipboard.writeText(selectedDocument.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setError('复制失败，请检查浏览器权限');
    }
  };

  return (
    <div className="skill-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className={`preview-reader-head${immersive ? ' preview-reader-head--immersive' : ''}`}>
          {!immersive && (
            <>
              <span className="preview-panel-inline-title">Skill</span>
              <select
                className="preview-header-select"
                aria-label="选择 Skill"
                value={loadedSkillId || ''}
                onChange={(event) => selectSkill(event.target.value || undefined)}
              >
                <option value="">选择 Skill</option>
                {activeSkillId && byIdSkill(activeSkillId, skillOptions) && (
                  <optgroup label="当前项目">
                    {skillOptions
                      .filter((item) => item.id === activeSkillId)
                      .map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                  </optgroup>
                )}
                <optgroup label="全部 Skill">
                  {skillOptions
                    .filter((item) => item.id !== activeSkillId)
                    .map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                </optgroup>
              </select>
            </>
          )}
          {documents.length > 0 && (
            <select
              className="preview-header-select preview-header-select--document"
              aria-label="选择 Skill 文件"
              value={selectedDocument?.id || ''}
              onChange={(event) => selectDocument(event.target.value)}
            >
              {documents.map((document) => (
                <option key={document.id} value={document.id}>{document.filename}</option>
              ))}
            </select>
          )}
          {immersive && selectedDocument && (
            <span className={`imm-save-state${saving ? ' is-saving' : ''}${error ? ' is-error' : ''}`}>
              {saving ? '保存中…' : error ? '保存失败' : isDirty ? '未保存' : '已保存'}
            </span>
          )}
          {!immersive && selectedDocument && (
            <div className="preview-panel-header-actions">
              <button
                type="button"
                className="preview-panel-header-icon"
                aria-label="刷新 Skill"
                title="刷新"
                onClick={() => void loadSkill()}
                disabled={loadState === 'loading'}
              >
                <RefreshCw size={14} className={loadState === 'loading' ? 'is-spinning' : undefined} />
              </button>
              <button type="button" className="preview-panel-header-icon" aria-label={copied ? '已复制' : '复制 Markdown'} title={copied ? '已复制' : '复制 Markdown'} onClick={() => void copySelected()}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
              <button type="button" className="preview-panel-header-icon" aria-label="下载 Markdown" title="下载 Markdown" onClick={() => downloadMarkdown(selectedDocument.filename, selectedDocument.content)}>
                <Download size={14} />
              </button>
              {canEdit && (
                editing ? (
                  <>
                    <button type="button" className="preview-panel-header-icon" aria-label="取消编辑" title="取消编辑" onClick={cancelEditing}>
                      <X size={14} />
                    </button>
                    <button type="button" className="preview-panel-header-icon" aria-label="保存修改" title={saving ? '保存中' : '保存'} onClick={() => void saveEditing()} disabled={disabled || saving}>
                      {saving ? <RefreshCw size={14} className="is-spinning" /> : <Save size={14} />}
                    </button>
                  </>
                ) : (
                  <button type="button" className="preview-panel-header-icon" aria-label="编辑文档" title="编辑" onClick={beginEditing} disabled={disabled}>
                    <Edit3 size={14} />
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </PreviewHeaderPortal>

      <div className="skill-preview-panel__reader">
        {libraryState === 'error' && (
          <div className="skill-preview-panel__error" role="alert">
            <span>{libraryError || 'Skill 列表加载失败'}</span>
            <button type="button" className="skill-preview-panel__button" onClick={() => void loadSkillLibrary()}>重试</button>
          </div>
        )}
        {!loadedSkillId ? (
          <div className="skill-preview-panel__empty">
            <StudioAICoreIcon size={24} />
            <strong>选择 Skill 预览</strong>
            <span>选择 Skill 查看内容</span>
          </div>
        ) : loadState === 'loading' ? (
          <div className="skill-preview-panel__empty">
            <StudioAICoreIcon size={24} />
            <span>正在载入 Skill 文件...</span>
          </div>
        ) : loadState === 'error' || !skill ? (
          <div className="skill-preview-panel__empty">
            <X size={24} />
            <strong>Skill 加载失败</strong>
            <span>{error || '请稍后重试'}</span>
            <button type="button" className="skill-preview-panel__button skill-preview-panel__button--primary" onClick={() => void loadSkill()}>
              重试
            </button>
          </div>
        ) : (
          <article className="skill-preview-panel__document">
              {error && <div className="skill-preview-panel__error" role="alert">{error}</div>}
              {editing && canEdit ? (
                immersive ? (
                  <NovelManuscriptEditor
                    value={editorText}
                    onChange={setEditorText}
                    placeholder={`从这里开始写${selectedDocument?.filename || 'Skill 文档'}…`}
                    ariaLabel={`编辑 ${selectedDocument?.filename || 'Skill 文档'}`}
                    disabled={disabled || saving}
                    onBlur={() => void saveEditing()}
                    onRequestSave={() => void saveEditing()}
                  />
                ) : (
                  <textarea
                    aria-label={`编辑 ${selectedDocument?.filename || 'Skill 文档'}`}
                    className="skill-preview-panel__editor"
                    value={editorText}
                    onChange={(event) => setEditorText(event.target.value)}
                    spellCheck={false}
                  />
                )
              ) : (
                <>
                  {(selectedDocument?.isRoot || hasPreviewFrontmatter) && skill && (
                    <header className="skill-preview-panel__document-heading">
                      <h1>{skill.name}</h1>
                    </header>
                  )}
                  <MarkdownContent className="skill-preview-panel__markdown">
                    {selectedDocumentPreview}
                  </MarkdownContent>
                </>
              )}
          </article>
        )}
      </div>
      <ConfirmDialog
        open={pendingDiscard !== null}
        title="放弃未保存修改？"
        message={
          pendingDiscard?.kind === 'cancel'
            ? '当前文件有未保存修改，确定放弃编辑吗？'
            : '当前 Skill 有未保存修改，继续操作后这些修改将丢失。'
        }
        confirmLabel="放弃修改"
        onConfirm={discardPendingChanges}
        onCancel={() => setPendingDiscard(null)}
      />
    </div>
  );
};

export default SkillPreviewPanel;
