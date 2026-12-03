import { useState, useEffect } from 'react';
import { Clock, RotateCcw, Eye, X, Loader2, ChevronDown, FileText } from 'lucide-react';
import api from '../../api/client';

interface ScriptVersion {
  id: string;
  projectId: string;
  content: string;
  versionLabel: string;
  createdAt: string;
}

interface ScriptHistoryPanelProps {
  projectId: string;
  currentScript: string;
  onRestore?: (content: string) => void;
  onClose?: () => void;
}

export default function ScriptHistoryPanel({
  projectId,
  currentScript,
  onRestore,
  onClose,
}: ScriptHistoryPanelProps) {
  const [versions, setVersions] = useState<ScriptVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [previewVersion, setPreviewVersion] = useState<ScriptVersion | null>(null);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    loadVersions();
  }, [projectId]);

  const loadVersions = async () => {
    setLoading(true);
    try {
      const res = await api.request<{ items: ScriptVersion[]; total: number }>(
        `/comic/v2/projects/${projectId}/script/versions`
      );
      if (res.code === 0 && res.data) {
        setVersions(res.data.items);
      }
    } catch (err) {
      console.error('Failed to load script versions:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (versionId: string) => {
    setRestoring(versionId);
    try {
      const res = await api.request<ScriptVersion>(
        `/comic/v2/projects/${projectId}/script/versions/restore`,
        {
          method: 'POST',
          body: JSON.stringify({ versionId }),
        }
      );
      if (res.code === 0 && res.data) {
        onRestore?.(res.data.content);
        // Refresh the version list to include the auto-backup
        await loadVersions();
      }
    } catch (err) {
      console.error('Failed to restore version:', err);
    } finally {
      setRestoring(null);
    }
  };

  const handleSaveCurrent = async () => {
    if (!currentScript) return;
    setLoading(true);
    try {
      await api.request<ScriptVersion>(
        `/comic/v2/projects/${projectId}/script/versions`,
        {
          method: 'POST',
          body: JSON.stringify({ content: currentScript }),
        }
      );
      await loadVersions();
    } catch (err) {
      console.error('Failed to save version:', err);
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return '刚刚';
    if (diffMins < 60) return `${diffMins} 分钟前`;
    if (diffHours < 24) return `${diffHours} 小时前`;
    if (diffDays < 7) return `${diffDays} 天前`;

    return date.toLocaleDateString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const truncateContent = (content: string, maxLength = 200) => {
    if (content.length <= maxLength) return content;
    return content.slice(0, maxLength) + '...';
  };

  return (
    <div className="w-[280px] max-w-[calc(100vw-4rem)] bg-[var(--color-workspace-panel)] rounded-[var(--r-md)] flex flex-col shadow-lg z-20 shrink-0">
      {/* Header */}
      <div className="px-3 py-3 flex items-center justify-between border-b border-[var(--color-workspace-border)]">
        <div className="flex items-center gap-2 text-base font-medium text-[var(--color-workspace-secondary)]">
          <Clock size={14} />
          <span>脚本历史</span>
          {versions.length > 0 && (
            <span className="text-xs text-[var(--color-workspace-muted)]">
              ({versions.length})
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="w-6 h-6 flex items-center justify-center rounded-[var(--r-sm)] text-[var(--color-workspace-muted)] hover:text-[var(--color-accent)] hover:bg-[var(--color-workspace-hover)] cursor-pointer transition"
          aria-label="关闭历史面板"
        >
          <X size={14} />
        </button>
      </div>

      {/* Save current button */}
      <div className="px-3 py-3 border-b border-[var(--color-workspace-border)]">
        <button
          onClick={handleSaveCurrent}
          disabled={loading || !currentScript}
          className="w-full py-2 px-3 text-xs bg-[var(--color-accent)] text-[var(--color-accent-contrast)] rounded-[var(--r-sm)] hover:bg-[var(--color-accent-hover)] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
        >
          {loading ? (
            <Loader2 size={12} className="animate-spin" />
          ) : (
            <FileText size={12} />
          )}
          保存当前版本
        </button>
      </div>

      {/* Version list */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading && versions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-[var(--color-workspace-muted)]">
            <Loader2 size={20} className="animate-spin text-[var(--color-accent)]" />
            <span className="text-xs">加载历史版本...</span>
          </div>
        ) : versions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-[var(--color-workspace-muted)]">
            <Clock size={24} className="opacity-40" />
            <span className="text-xs">暂无历史版本</span>
          </div>
        ) : (
          <div className="p-2 flex flex-col gap-1">
            {versions.map((version, index) => (
              <div
                key={version.id}
                className="group relative border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] overflow-hidden hover:border-[var(--color-border-strong)] transition"
              >
                {/* Version header */}
                <div
                  className="px-3 py-2.5 cursor-pointer flex items-start justify-between gap-2"
                  onClick={() => setExpanded(!expanded)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[var(--color-workspace-secondary)]">
                        {version.versionLabel || `v${versions.length - index}`}
                      </span>
                      <span className="text-xs text-[var(--color-workspace-muted)]">
                        {formatDate(version.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--color-workspace-muted)] mt-0.5 line-clamp-2">
                      {truncateContent(version.content, 80)}
                    </div>
                  </div>
                  <ChevronDown
                    size={12}
                    className={`text-[var(--color-workspace-muted)] shrink-0 transition-transform ${
                      expanded ? '' : '-rotate-90'
                    }`}
                  />
                </div>

                {/* Action buttons */}
                <div className="px-3 pb-2 flex gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewVersion(version);
                    }}
                    className="flex-1 py-1.5 text-xs bg-[var(--color-workspace-hover)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-bg-hover)] transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Eye size={12} /> 预览
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRestore(version.id);
                    }}
                    disabled={restoring === version.id}
                    className="flex-1 py-1.5 text-xs bg-[var(--color-accent-muted)] border border-[var(--color-accent-border)] rounded-[var(--r-sm)] text-[var(--color-accent)] hover:bg-[var(--color-bg-hover)] transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {restoring === version.id ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <RotateCcw size={12} />
                    )}
                    恢复
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview modal */}
      {previewVersion && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay-medium)] backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewVersion(null);
          }}
        >
          <div
            className="relative w-full max-w-2xl mx-4 max-h-[80vh] overflow-hidden bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)] rounded-[var(--r-md)] shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="px-5 py-4 border-b border-[var(--color-border-default)] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-semibold text-[var(--color-text-primary)]">
                  {previewVersion.versionLabel || '版本预览'}
                </h3>
                <p className="text-xs text-[var(--color-workspace-muted)] mt-0.5">
                  {formatDate(previewVersion.createdAt)}
                </p>
              </div>
              <button
                onClick={() => setPreviewVersion(null)}
                className="w-7 h-7 flex items-center justify-center rounded-[var(--r-full)] bg-[var(--color-overlay)]/70 text-[var(--color-accent-contrast)] hover:text-[var(--color-accent)] hover:bg-[var(--color-overlay)]/90 transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal content */}
            <div className="flex-1 overflow-y-auto p-5">
              <pre className="text-base text-[var(--color-text-primary)] whitespace-pre-wrap font-mono">
                {previewVersion.content}
              </pre>
            </div>

            {/* Modal footer */}
            <div className="px-5 py-4 border-t border-[var(--color-border-default)] shrink-0">
              <button
                onClick={() => {
                  handleRestore(previewVersion.id);
                  setPreviewVersion(null);
                }}
                disabled={restoring === previewVersion.id}
          className="w-full py-2.5 bg-[var(--color-accent)] text-[var(--color-accent-contrast)] rounded-[var(--r-sm)] hover:bg-[var(--color-accent-hover)] transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {restoring === previewVersion.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RotateCcw size={14} />
                )}
                恢复此版本
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
