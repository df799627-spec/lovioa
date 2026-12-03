import { useState, useCallback, useRef } from 'react';
import { X, Upload, Link, FileText, Loader2 } from 'lucide-react';
import { api } from '../../api/client';

interface ImportDialogProps {
  projectId: string;
  onClose: () => void;
  onSuccess: (result: ImportSuccess) => void | Promise<void>;
}

type ImportStatus = 'idle' | 'parsing' | 'success' | 'error';

export interface ImportSuccess {
  mode: 'asset' | 'project';
  projectId: string;
  source?: any;
}

const ACCEPTED_TYPES = [
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const ACCEPTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];

export function ImportDialog({ projectId, onClose, onSuccess }: ImportDialogProps) {
  const [activeTab, setActiveTab] = useState<'file' | 'url'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [importAsProject, setImportAsProject] = useState(false);
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const statusText: Record<ImportStatus, string> = {
    idle: '',
    parsing: '正在读取并保存原文...',
    success: '导入完成',
    error: '导入失败',
  };

  const handleFileSelect = useCallback((selectedFile: File) => {
    const ext = '.' + selectedFile.name.split('.').pop()?.toLowerCase();
    const isValidType = ACCEPTED_TYPES.includes(selectedFile.type) || ACCEPTED_EXTENSIONS.includes(ext);

    if (!isValidType) {
      setError('不支持的文件类型。请上传 TXT、Markdown 或 DOCX 文件。');
      return;
    }

    setFile(selectedFile);
    setError(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) {
      handleFileSelect(droppedFile);
    }
  }, [handleFileSelect]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      handleFileSelect(selectedFile);
    }
  }, [handleFileSelect]);

  const handleImportFile = async () => {
    if (!file) return;

    setStatus('parsing');
    setError(null);

    try {
      if (!importAsProject) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('project_id', projectId);
        formData.append('name', file.name || '小说原文.txt');
        formData.append('type', 'document');
        const result = await api.uploadAsset(formData);
        if (result.code !== 0) {
          throw new Error(result.message || '文件导入失败');
        }
        await onSuccess({
          mode: 'asset',
          projectId,
          source: result.data,
        });
      } else {
        const title = (file.name || '未命名小说')
          .replace(/\.[^.]+$/, '')
          .trim() || '未命名小说';
        const created = await api.createProject(title, undefined, undefined, 'novel');
        if (created.code !== 0 || !created.data?.id) {
          throw new Error(created.message || '新小说项目创建失败');
        }
        const newProjectId = String(created.data.id);
        try {
          const imported = await api.importNovelFile(newProjectId, file);
          if (imported.code !== 0) {
            throw new Error(imported.message || '原文导入失败');
          }
          const split = await api.splitNovel(newProjectId);
          if (split.code !== 0) {
            throw new Error(split.message || '章节拆分失败');
          }
          await onSuccess({
            mode: 'project',
            projectId: newProjectId,
            source: imported.data?.source,
          });
        } catch (cause) {
          await api.deleteProject(newProjectId).catch(() => undefined);
          throw cause;
        }
      }

      setStatus('success');
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : '导入失败，请重试');
    }
  };

  const handleImportUrl = async () => {
    if (!url.trim()) return;

    setStatus('parsing');
    setError(null);

    try {
      let targetProjectId = projectId;
      if (importAsProject) {
        const title = url.trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || '网页小说';
        const created = await api.createProject(title, undefined, undefined, 'novel');
        if (created.code !== 0 || !created.data?.id) {
          throw new Error(created.message || '新小说项目创建失败');
        }
        targetProjectId = String(created.data.id);
      }
      const result = await api.importNovelFromUrl(targetProjectId, url.trim());
      if (result.code !== 0) {
        throw new Error(result.message || '导入失败');
      }
      if (importAsProject) {
        const split = await api.splitNovel(targetProjectId);
        if (split.code !== 0) {
          throw new Error(split.message || '章节拆分失败');
        }
      }

      setStatus('success');
      await onSuccess({
        mode: importAsProject ? 'project' : 'asset',
        projectId: targetProjectId,
        source: result.data?.source,
      });

      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err) {
      setStatus('error');
      setError(err instanceof Error ? err.message : '导入失败，请重试');
    }
  };

  const isLoading = status !== 'idle' && status !== 'success' && status !== 'error';

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[var(--color-overlay)] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--color-workspace-border)]">
          <h2 className="text-lg font-medium text-[var(--color-workspace-text)]">导入小说原文</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-text)] transition"
            disabled={isLoading}
          >
            <X size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[var(--color-workspace-border)]">
          <button
            type="button"
            onClick={() => setActiveTab('file')}
            className={`flex-1 py-3 text-base font-medium transition ${
              activeTab === 'file'
                ? 'text-[var(--color-workspace-active)] border-b-2 border-[var(--color-workspace-active)]'
                : 'text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-secondary)]'
            }`}
            disabled={isLoading}
          >
            <div className="flex items-center justify-center gap-2">
              <Upload size={16} />
              文件上传
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('url')}
            className={`flex-1 py-3 text-base font-medium transition ${
              activeTab === 'url'
                ? 'text-[var(--color-workspace-active)] border-b-2 border-[var(--color-workspace-active)]'
                : 'text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-secondary)]'
            }`}
            disabled={isLoading}
          >
            <div className="flex items-center justify-center gap-2">
              <Link size={16} />
              URL 导入
            </div>
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {activeTab === 'file' ? (
            <div>
              {/* Drop zone */}
              <div
                className={`relative flex flex-col items-center justify-center h-48 rounded-[var(--r-md)] border-2 border-dashed transition ${
                  isDragging
                    ? 'border-[var(--color-workspace-active)] bg-[var(--color-workspace-active)]/10'
                    : 'border-[var(--color-workspace-border)] hover:border-[var(--color-workspace-secondary)]'
                }`}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS.join(',')}
                  onChange={handleInputChange}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  disabled={isLoading}
                />

                {file ? (
                  <div className="flex flex-col items-center gap-2">
                    <FileText size={24} className="text-[var(--color-workspace-active)]" />
                    <span className="text-base text-[var(--color-workspace-text)]">{file.name}</span>
                    <span className="text-xs text-[var(--color-workspace-muted)]">
                      {(file.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-center">
                    <Upload size={24} className="text-[var(--color-workspace-muted)]" />
                    <span className="text-base text-[var(--color-workspace-secondary)]">
                      拖拽文件到此处，或点击选择
                    </span>
                    <span className="text-xs text-[var(--color-workspace-muted)]">
                      支持 TXT、Markdown、DOCX；默认只保存原文，不修改当前小说
                    </span>
                  </div>
                )}
              </div>
              <label className="mt-4 flex items-start gap-3 text-sm text-[var(--color-workspace-secondary)]">
                <input
                  type="checkbox"
                  checked={importAsProject}
                  onChange={(event) => setImportAsProject(event.target.checked)}
                  disabled={isLoading}
                  className="mt-0.5 accent-[var(--color-workspace-active)]"
                />
                <span>
                  <strong className="font-medium text-[var(--color-workspace-text)]">导入为新小说项目</strong>
                  <span className="block mt-1 text-xs text-[var(--color-workspace-muted)]">
                    新建独立项目，并按章节生成正文文件
                  </span>
                </span>
              </label>
            </div>
          ) : (
            <div>
              <label className="block text-base text-[var(--color-workspace-secondary)] mb-2">
                网页 URL
              </label>
              <input
                type="url"
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder="https://example.com/script"
                className="w-full px-4 py-3 rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-canvas)] text-[var(--color-workspace-text)] placeholder:text-[var(--color-workspace-muted)] focus:outline-none focus:border-[var(--color-workspace-active)]"
                disabled={isLoading}
              />
              <p className="mt-2 text-xs text-[var(--color-workspace-muted)]">
                支持任意网页，只提取并保存正文内容；勾选上方选项可新建小说项目
              </p>
            </div>
          )}

          {/* Status */}
          {status !== 'idle' && (
            <div className="mt-4 flex items-center gap-2">
              {isLoading && <Loader2 size={16} className="animate-spin text-[var(--color-workspace-active)]" />}
              <span
                className={`text-base ${
                  status === 'error'
                    ? 'text-[var(--color-danger)]'
                    : status === 'success'
                    ? 'text-[var(--color-success)]'
                    : 'text-[var(--color-workspace-secondary)]'
                }`}
              >
                {statusText[status]}
              </span>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="mt-3 p-3 rounded-[var(--r-sm)] bg-[var(--color-danger-muted)] border border-[var(--color-danger-muted)]">
              <p className="text-base text-[var(--color-danger)]">{error}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--color-workspace-border)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] text-base text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] transition"
            disabled={isLoading}
          >
            取消
          </button>
          <button
            type="button"
            onClick={activeTab === 'file' ? handleImportFile : handleImportUrl}
            disabled={(activeTab === 'file' ? !file : !url.trim()) || isLoading}
            className="px-4 py-2 rounded-[var(--r-sm)] bg-[var(--color-workspace-active)] text-[var(--color-accent-contrast)] text-base font-medium hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isLoading ? '导入中...' : importAsProject ? '导入为新项目' : '导入文件'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ImportDialog;
