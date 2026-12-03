import { useState, useEffect, useMemo } from 'react';
import api from '../../api/client';
import './ScriptHistoryPanel.css';

interface ScriptVersion {
  id: string;
  projectId: string;
  content: string;
  diffSummary?: string;
  note?: string;
  versionLabel: string;
  createdAt: string;
}

interface ScriptHistoryPanelProps {
  projectId: string;
  currentScript: string;
  onRestore?: (content: string) => void;
  onClose?: () => void;
}

export function ScriptHistoryPanel({
  projectId,
  currentScript,
  onRestore,
  onClose,
}: ScriptHistoryPanelProps) {
  const [versions, setVersions] = useState<ScriptVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<ScriptVersion | null>(null);
  const [diffView, setDiffView] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    loadVersions();
  }, [projectId]);

  const loadVersions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listScriptVersions(projectId);
      if (res.code === 0 && res.data) {
        setVersions(res.data.items);
      } else {
        setError(res.message || '加载版本历史失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载版本历史失败');
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async (versionId: string) => {
    setRestoring(true);
    try {
      const res = await api.restoreScriptVersion(projectId, versionId);
      if (res.code === 0 && res.data) {
        onRestore?.(res.data.content);
        await loadVersions();
      } else {
        setError(res.message || '恢复版本失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复版本失败');
    } finally {
      setRestoring(false);
    }
  };

  const handleSaveVersion = async () => {
    setLoading(true);
    try {
      const res = await api.saveScriptVersion(projectId, {
        content: currentScript,
        note: '手动保存',
      });
      if (res.code === 0) {
        await loadVersions();
      } else {
        setError(res.message || '保存版本失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存版本失败');
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Simple diff computation (lines added/removed)
  const diffResult = useMemo(() => {
    if (!selectedVersion || !diffView) return null;

    const oldLines = selectedVersion.content.split('\n');
    const newLines = currentScript.split('\n');

    const result: Array<{
      type: 'add' | 'remove' | 'same';
      oldLine?: number;
      newLine?: number;
      content: string;
    }> = [];

    let oldIdx = 0;
    let newIdx = 0;

    while (oldIdx < oldLines.length || newIdx < newLines.length) {
      if (oldIdx >= oldLines.length) {
        result.push({ type: 'add', newLine: newIdx + 1, content: newLines[newIdx] });
        newIdx++;
      } else if (newIdx >= newLines.length) {
        result.push({ type: 'remove', oldLine: oldIdx + 1, content: oldLines[oldIdx] });
        oldIdx++;
      } else if (oldLines[oldIdx] === newLines[newIdx]) {
        result.push({ type: 'same', oldLine: oldIdx + 1, newLine: newIdx + 1, content: oldLines[oldIdx] });
        oldIdx++;
        newIdx++;
      } else {
        result.push({ type: 'remove', oldLine: oldIdx + 1, content: oldLines[oldIdx] });
        result.push({ type: 'add', newLine: newIdx + 1, content: newLines[newIdx] });
        oldIdx++;
        newIdx++;
      }
    }

    return result;
  }, [selectedVersion, currentScript, diffView]);

  return (
    <div className="script-history-panel">
      <div className="script-history-header">
        <h3>脚本版本历史</h3>
        <div className="script-history-actions">
          <button
            className="btn btn-primary"
            onClick={handleSaveVersion}
            disabled={loading || restoring}
          >
            保存当前版本
          </button>
          {onClose && (
            <button className="btn btn-secondary" onClick={onClose}>
              关闭
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="script-history-error">
          {error}
          <button onClick={() => setError(null)}>×</button>
        </div>
      )}

      <div className="script-history-content">
        <div className="script-version-list">
          {loading && versions.length === 0 ? (
            <div className="script-history-loading">加载中...</div>
          ) : versions.length === 0 ? (
            <div className="script-history-empty">暂无版本历史</div>
          ) : (
            versions.map((v, idx) => (
              <div
                key={v.id}
                className={`script-version-item ${selectedVersion?.id === v.id ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedVersion(v);
                  setDiffView(false);
                }}
              >
                <div className="version-timeline">
                  <div className="version-dot" />
                  {idx < versions.length - 1 && <div className="version-line" />}
                </div>
                <div className="version-info">
                  <div className="version-label">{v.versionLabel}</div>
                  <div className="version-time">{formatDate(v.createdAt)}</div>
                  {v.note && <div className="version-note">{v.note}</div>}
                  {v.diffSummary && (
                    <div className="version-diff">{v.diffSummary}</div>
                  )}
                </div>
                <div className="version-actions">
                  <button
                    className="btn btn-sm btn-secondary"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRestore(v.id);
                    }}
                    disabled={restoring}
                  >
                    恢复
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {selectedVersion && (
          <div className="script-version-preview">
            <div className="preview-header">
              <h4>版本内容预览</h4>
              <div className="preview-actions">
                <button
                  className={`btn btn-sm ${diffView ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setDiffView(!diffView)}
                >
                  {diffView ? '查看原文' : '对比当前'}
                </button>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => handleRestore(selectedVersion.id)}
                  disabled={restoring}
                >
                  恢复此版本
                </button>
              </div>
            </div>

            {diffView && diffResult ? (
              <div className="script-diff-view">
                {diffResult.map((line, idx) => (
                  <div
                    key={idx}
                    className={`diff-line diff-${line.type}`}
                  >
                    <span className="diff-line-num">
                      {line.type === 'add' && `+${line.newLine}`}
                      {line.type === 'remove' && `-${line.oldLine}`}
                      {line.type === 'same' && ` ${line.oldLine}`}
                    </span>
                    <span className="diff-content">{line.content}</span>
                  </div>
                ))}
              </div>
            ) : (
              <pre className="script-content-preview">
                {selectedVersion.content}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default ScriptHistoryPanel;
