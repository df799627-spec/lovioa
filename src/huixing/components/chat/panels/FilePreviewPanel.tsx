import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  AudioLines,
  BookOpen,
  Check,
  Copy,
  Download,
  File,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  MessageSquare,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import MarkdownContent from '../MarkdownContent';
import PreviewHeaderPortal from './PreviewHeaderPortal';

export type PreviewFileType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'other';

export interface PreviewFile {
  id: string;
  name: string;
  type: PreviewFileType;
  url?: string;
  content?: string;
  size?: number;
  updatedAt?: number;
  source?: string;
  category?: string;
  mimeType?: string;
  thumbnailUrl?: string;
}

export type FileAIIntent = 'analyze' | 'character' | 'scene' | 'storyboard';

export interface FilePreviewPanelProps {
  previewHeaderTarget?: Element | null;
  title?: string;
  files?: PreviewFile[];
  disabled?: boolean;
  onUpload?: (file: File) => void;
  onDelete?: (file: PreviewFile) => void;
  onRequestAI?: (file: PreviewFile, intent?: FileAIIntent) => void;
  onUseInChat?: (file: PreviewFile) => void;
  onImportNovel?: (file: PreviewFile) => void;
  onRename?: (file: PreviewFile, name: string) => void;
}

const TYPE_LABELS: Record<PreviewFileType | 'all', string> = {
  all: '全部',
  text: '文稿',
  image: '图片',
  video: '视频',
  audio: '音频',
  document: '文档',
  other: '其他',
};

function formatSize(size?: number) {
  if (!size) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function isTextLikeFile(file?: PreviewFile) {
  if (!file) return false;
  if (file.type === 'text') return true;
  if (file.mimeType?.startsWith('text/')) return true;
  return /\.(md|markdown|txt|json|csv|yaml|yml|xml|srt|vtt)$/i.test(file.name);
}

function isMarkdownFile(file?: PreviewFile) {
  return Boolean(file && /\.(md|markdown)$/i.test(file.name));
}

function highlightContent(text: string, query: string) {
  if (!query.trim()) return text;
  const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return parts.map((part, index) => (
    part.toLowerCase() === query.trim().toLowerCase()
      ? <mark key={index} style={{ background: 'var(--color-accent-muted)', color: 'var(--color-text-primary)', borderRadius: 'var(--r-sm)', padding: '0 2px' }}>{part}</mark>
      : part
  ));
}

function iconForType(type: PreviewFileType, size = 18) {
  if (type === 'image') return <FileImage size={size} />;
  if (type === 'video') return <FileVideo size={size} />;
  if (type === 'audio') return <AudioLines size={size} />;
  if (type === 'text') return <FileText size={size} />;
  if (type === 'document') return <Archive size={size} />;
  return <File size={size} />;
}

function downloadFile(file: PreviewFile) {
  if (file.url) {
    const link = document.createElement('a');
    link.href = file.url;
    link.download = file.name;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.click();
    return;
  }
  if (file.content !== undefined) {
    const blob = new Blob([file.content], { type: file.mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
  }
}

const FilePreviewPanel: React.FC<FilePreviewPanelProps> = ({
  previewHeaderTarget,
  title,
  files = [],
  disabled = false,
  onUpload,
  onDelete,
  onRequestAI,
  onUseInChat,
  onImportNovel,
  onRename,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | PreviewFileType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sortMode, setSortMode] = useState<'updated' | 'name' | 'type'>('updated');
  const [isDragOver, setIsDragOver] = useState(false);
  const [remoteContent, setRemoteContent] = useState<string | undefined>();
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [contentError, setContentError] = useState('');
  const [contentQuery, setContentQuery] = useState('');
  const [pendingImportId, setPendingImportId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  const filteredFiles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matches = files.filter((file) => {
      const matchesType = typeFilter === 'all' || file.type === typeFilter;
      const matchesQuery = !query || `${file.name} ${file.source || ''} ${file.category || ''}`.toLowerCase().includes(query);
      return matchesType && matchesQuery;
    });
    return matches.slice().sort((a, b) => {
      if (sortMode === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      if (sortMode === 'type') return `${a.type}-${a.name}`.localeCompare(`${b.type}-${b.name}`, 'zh-CN');
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [files, searchQuery, sortMode, typeFilter]);

  useEffect(() => {
    if (filteredFiles.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredFiles.some((file) => file.id === selectedId)) {
      setSelectedId(filteredFiles[0].id);
    }
  }, [filteredFiles, selectedId]);

  const selectedFile = files.find((file) => file.id === selectedId) || filteredFiles[0];
  const previewContent = selectedFile?.content ?? remoteContent;
  const selectedFileWithContent = selectedFile && previewContent !== undefined
    ? { ...selectedFile, content: previewContent, type: 'text' as const }
    : selectedFile;
  const contentMatchCount = useMemo(() => {
    if (!previewContent || !contentQuery.trim()) return 0;
    return previewContent.match(new RegExp(contentQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'))?.length || 0;
  }, [contentQuery, previewContent]);

  useEffect(() => {
    let cancelled = false;
    setRemoteContent(undefined);
    setContentError('');
    setContentQuery('');
    setPendingImportId(null);
    setIsRenaming(false);
    setRenameValue(selectedFile?.name || '');
    if (!selectedFile || selectedFile.content !== undefined || !selectedFile.url || !isTextLikeFile(selectedFile)) {
      setIsLoadingContent(false);
      return () => {
        cancelled = true;
      };
    }
    setIsLoadingContent(true);
    void fetch(selectedFile.url)
      .then((response) => {
        if (!response.ok) throw new Error('文件读取失败');
        return response.text();
      })
      .then((content) => {
        if (!cancelled) setRemoteContent(content);
      })
      .catch(() => {
        if (!cancelled) setContentError('文本内容暂时无法读取，请下载文件查看。');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingContent(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile?.content, selectedFile?.id, selectedFile?.url]);

  const copyContent = async () => {
    if (!previewContent) return;
    try {
      await navigator.clipboard.writeText(previewContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Download is still available when clipboard permissions are blocked.
    }
  };

  const handleUploadFiles = (incoming: FileList | File[]) => {
    if (!onUpload) return;
    Array.from(incoming).forEach((file) => onUpload(file));
  };

  return (
    <div
      className={`file-preview-panel${isDragOver ? ' is-dragover' : ''}`}
      onDragOver={(event) => {
        if (!onUpload) return;
        event.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(event) => {
        if (!onUpload) return;
        event.preventDefault();
        setIsDragOver(false);
        handleUploadFiles(event.dataTransfer.files);
      }}
    >
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-reader-head preview-reader-head--files">
          <span className="preview-panel-inline-title">{title || '文件'}</span>
          <div className="preview-header-search">
            <Search size={14} aria-hidden="true" />
            <input
              aria-label="搜索文件"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索文件"
            />
          </div>
          <select className="preview-header-select" aria-label="文件类型" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)}>
            {(['all', 'text', 'image', 'video', 'audio', 'document'] as const).map((type) => (
              <option key={type} value={type}>{TYPE_LABELS[type]}</option>
            ))}
          </select>
          <select className="preview-header-select" aria-label="文件排序" value={sortMode} onChange={(event) => setSortMode(event.target.value as typeof sortMode)}>
            <option value="updated">最近更新</option>
            <option value="name">按名称</option>
            <option value="type">按类型</option>
          </select>
          {filteredFiles.length > 0 && (
            <select className="preview-header-select preview-header-select--document" aria-label="选择文件" value={selectedFile?.id || ''} onChange={(event) => setSelectedId(event.target.value)}>
              {filteredFiles.map((file) => (
                <option key={file.id} value={file.id}>{file.name}</option>
              ))}
            </select>
          )}
          <div className="preview-panel-header-actions">
            {onUpload && (
              <>
                <input
                  ref={inputRef}
                  type="file"
                  aria-label="选择上传文件"
                  className="hidden"
                  multiple
                  onChange={(event) => {
                    if (event.target.files) handleUploadFiles(event.target.files);
                    event.target.value = '';
                  }}
                />
                <button type="button" className="preview-panel-header-icon" aria-label="上传文件" title="上传文件" onClick={() => inputRef.current?.click()} disabled={disabled}>
                  <Upload size={14} />
                </button>
              </>
            )}
            {selectedFile && isRenaming ? (
              <>
                <input
                  className="preview-header-rename"
                  aria-label="重命名文件"
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && renameValue.trim()) {
                      onRename?.(selectedFile, renameValue.trim());
                      setIsRenaming(false);
                    }
                    if (event.key === 'Escape') setIsRenaming(false);
                  }}
                  autoFocus
                />
                <button type="button" className="preview-panel-header-icon" aria-label="保存文件名" title="保存文件名" onClick={() => {
                  if (!renameValue.trim()) return;
                  onRename?.(selectedFile, renameValue.trim());
                  setIsRenaming(false);
                }} disabled={disabled}>
                  <Check size={14} />
                </button>
                <button type="button" className="preview-panel-header-icon" aria-label="取消重命名" title="取消重命名" onClick={() => setIsRenaming(false)}>
                  <X size={14} />
                </button>
              </>
            ) : selectedFile ? (
              <>
                {onRename && (selectedFile.source === '项目素材' || selectedFile.source === '项目文稿') && (
                  <button type="button" className="preview-panel-header-icon" aria-label="重命名文件" title="重命名" onClick={() => {
                    setRenameValue(selectedFile.name);
                    setIsRenaming(true);
                  }} disabled={disabled}>
                    <Pencil size={14} />
                  </button>
                )}
                {previewContent && (
                  <button type="button" className="preview-panel-header-icon" aria-label="复制文件内容" title={copied ? '已复制' : '复制内容'} onClick={() => void copyContent()}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                )}
                <button type="button" className="preview-panel-header-icon" aria-label="下载文件" title="下载文件" onClick={() => downloadFile(selectedFile)}>
                  <Download size={14} />
                </button>
                {onRequestAI && (previewContent || selectedFile.url) && selectedFileWithContent && (
                  <select
                    className="preview-header-select preview-header-select--action"
                    aria-label="文件创作操作"
                    value=""
                    onChange={(event) => {
                      const intent = event.target.value as FileAIIntent;
                      if (intent) onRequestAI(selectedFileWithContent, intent);
                    }}
                  >
                    <option value="">创作</option>
                    <option value="analyze">分析文件</option>
                    <option value="character">提取角色</option>
                    <option value="scene">提取场景</option>
                    <option value="storyboard">拆分镜</option>
                  </select>
                )}
                {onUseInChat && (
                  <button type="button" className="preview-panel-header-icon" aria-label="引用到对话" title="引用到对话" onClick={() => onUseInChat(selectedFileWithContent || selectedFile)}>
                    <MessageSquare size={14} />
                  </button>
                )}
                {onImportNovel && isTextLikeFile(selectedFile) && previewContent !== undefined && (
                  pendingImportId === selectedFile.id ? (
                    <>
                      <button type="button" className="preview-panel-header-icon" aria-label="确认导入为新项目" title="确认导入为新项目" onClick={() => {
                        onImportNovel(selectedFileWithContent || selectedFile);
                        setPendingImportId(null);
                      }} disabled={disabled}>
                        <Check size={14} />
                      </button>
                      <button type="button" className="preview-panel-header-icon" aria-label="取消导入" title="取消导入" onClick={() => setPendingImportId(null)}>
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <button type="button" className="preview-panel-header-icon" aria-label="导入为新小说项目" title="导入为新小说项目" onClick={() => setPendingImportId(selectedFile.id)} disabled={disabled}>
                      <BookOpen size={14} />
                    </button>
                  )
                )}
                {onDelete && selectedFile.source === '项目素材' && (
                  <button type="button" className="preview-panel-header-icon" aria-label="删除文件" title="删除文件" onClick={() => onDelete(selectedFile)} style={{ color: 'var(--color-danger)' }}>
                    <Trash2 size={14} />
                  </button>
                )}
              </>
            ) : null}
          </div>
        </div>
      </PreviewHeaderPortal>

      <div className="file-preview-panel__reader">
        {!selectedFile ? (
          <div className="file-preview-panel__empty">
            <FolderOpen size={26} />
            <strong>{files.length === 0 ? '暂无文件' : '没有匹配的文件'}</strong>
            <span>{files.length === 0 ? '上传文件开始阅读' : '换个搜索词或筛选条件'}</span>
          </div>
        ) : (
          <article className="file-preview-panel__document">
            <div className="file-preview-panel__document-meta">
              {selectedFile.source || TYPE_LABELS[selectedFile.type]}
              {selectedFile.size ? ` · ${formatSize(selectedFile.size)}` : ''}
            </div>
            {previewContent !== undefined && (
              <div className="file-preview-panel__content-tools">
                <div className="preview-header-search">
                  <Search size={13} aria-hidden="true" />
                  <input
                    aria-label="搜索文件正文"
                    value={contentQuery}
                    onChange={(event) => setContentQuery(event.target.value)}
                    placeholder="在当前文件中查找"
                  />
                </div>
                {contentQuery.trim() && <span>{contentMatchCount} 处命中</span>}
              </div>
            )}

            <div className="file-preview-panel__canvas">
                {selectedFile.type === 'image' && selectedFile.url ? (
                  <img className="file-preview-panel__media" src={selectedFile.url} alt={selectedFile.name} />
                ) : selectedFile.type === 'video' && selectedFile.url ? (
                  <video className="file-preview-panel__media" src={selectedFile.url} controls />
                ) : selectedFile.type === 'audio' && selectedFile.url ? (
                  <div className="file-preview-panel__audio">
                    <AudioLines size={24} />
                    <audio src={selectedFile.url} controls />
                  </div>
                ) : previewContent !== undefined ? (
                  isMarkdownFile(selectedFile) && !contentQuery.trim() ? (
                    <div className="file-preview-panel__markdown-wrap">
                      <MarkdownContent className="file-preview-markdown">
                        {previewContent}
                      </MarkdownContent>
                    </div>
                  ) : (
                    <pre className="file-preview-panel__text">{highlightContent(previewContent, contentQuery)}</pre>
                  )
                ) : isLoadingContent ? (
                  <div className="file-preview-panel__state">正在读取文本内容...</div>
                ) : contentError ? (
                  <div className="file-preview-panel__state file-preview-panel__state--error">
                    <span>{contentError}</span>
                    <button type="button" className="file-preview-panel__action" onClick={() => downloadFile(selectedFile)}><Download size={14} /> 下载查看</button>
                  </div>
                ) : (
                  <div className="file-preview-panel__state">
                    {iconForType(selectedFile.type, 34)}
                    <span>该文件类型暂不支持内嵌预览</span>
                    <button type="button" className="file-preview-panel__action" onClick={() => downloadFile(selectedFile)}><Download size={14} /> 下载查看</button>
                  </div>
                )}
            </div>
          </article>
        )}
      </div>
    </div>
  );
};

export default FilePreviewPanel;
