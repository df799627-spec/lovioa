import { useState, useRef, useCallback } from 'react';
import { Loader2, CheckCircle, XCircle, Clock, ChevronRight, ChevronDown, Play } from 'lucide-react';
import api from '../../api/client';
import type { PipelineEvent, PipelineStageInfo } from '../../api/pipeline';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface PipelinePanelProps {
  projectId: string;
  projectTitle: string;
}

export default function PipelinePanel({ projectId, projectTitle }: PipelinePanelProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [stageStatuses, setStageStatuses] = useState<Record<string, 'pending' | 'running' | 'completed' | 'failed' | 'skipped'>>({});
  const [stageLogs, setStageLogs] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  // All stages in order
  const allStages: PipelineStageInfo[] = [
    { name: 'style_card', label: '画风参考卡' },
    { name: 'script', label: '剧本' },
    { name: 'storyboard', label: '分镜' },
    { name: 'character_refs', label: '角色参考' },
    { name: 'scene_cards', label: '场景参考' },
    { name: 'item_cards', label: '物品参考' },
    { name: 'scene_images', label: '提示词与故事图' },
    { name: 'narration_rewrite', label: '解说文案' },
    { name: 'video', label: '视频合成' },
  ];

  const handleStart = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true);
    setSummary(null);
    setStageStatuses({});
    setStageLogs({});

    // Mark all as pending
    const pending: Record<string, 'pending'> = {};
    allStages.forEach((s) => { pending[s.name] = 'pending'; });
    setStageStatuses(pending);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await api.runPipeline(
        projectId,
        { idea: projectTitle, tone: '热血' },
        (event: PipelineEvent) => {
          if (event.type === 'status' && event.stage && event.status) {
            setStageStatuses((prev) => ({
              ...prev,
              [event.stage!]: event.status as 'running' | 'completed' | 'failed',
            }));
            if (event.content) {
              setStageLogs((prev) => ({
                ...prev,
                [event.stage!]: event.content!,
              }));
            }
          }
          if (event.type === 'error' && event.stage) {
            setStageStatuses((prev) => ({
              ...prev,
              [event.stage!]: 'failed',
            }));
            if (event.content) {
              setStageLogs((prev) => ({
                ...prev,
                [event.stage!]: event.content!,
              }));
            }
          }
          if (event.type === 'done') {
            setSummary(event.content || '完成');
          }
        },
        controller.signal,
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setSummary(`生成失败: ${err?.message || '未知错误'}`);
      }
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  }, [projectId, projectTitle, isRunning]);

  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
    setIsRunning(false);
  }, []);

  const statusIcon = (status: string) => {
    switch (status) {
      case 'running':
        return <Loader2 size={14} className="animate-spin text-[var(--color-media-text-primary)]" />;
      case 'completed':
        return <CheckCircle size={14} className="text-[var(--color-success)]" />;
      case 'failed':
        return <XCircle size={14} className="text-[var(--color-danger)]" />;
      case 'skipped':
        return <Clock size={14} className="text-[var(--color-workspace-muted)]" />;
      default:
        return <Clock size={14} className="text-[var(--color-workspace-muted)] opacity-40" />;
    }
  };

  const completedCount = Object.values(stageStatuses).filter((s) => s === 'completed').length;
  const totalCount = allStages.length;
  const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2.5 bg-[var(--color-workspace-hover)] cursor-pointer select-none"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-workspace-secondary)]">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <StudioAICoreIcon size={14} className="text-[var(--color-media-text-primary)]" />
          AI 创作管线
        </div>
        {isRunning && (
          <span className="text-xs text-[var(--color-media-text-primary)]">
            {completedCount}/{totalCount}
          </span>
        )}
      </div>

      {expanded && (
        <div className="p-3 space-y-3">
          {/* Progress bar */}
          {isRunning && (
            <div className="w-full h-1.5 bg-[var(--color-workspace-hover)] rounded-[var(--r-full)] overflow-hidden">
              <div
                className="h-full bg-[var(--color-accent)] rounded-[var(--r-full)] transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {/* Stage list */}
          <div className="space-y-1">
            {allStages.map((stage) => {
              const status = stageStatuses[stage.name] || 'pending';
              return (
                <div
                  key={stage.name}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-[var(--r-sm)] text-xs transition ${
                    status === 'running'
                      ? 'bg-[var(--color-media-control-bg)]'
                      : status === 'completed'
                        ? 'bg-[var(--color-success-muted)]'
                        : status === 'failed'
                          ? 'bg-[var(--color-danger-muted)]'
                          : ''
                  }`}
                >
                  <span className="shrink-0">{statusIcon(status)}</span>
                  <span
                    className={`flex-1 ${
                      status === 'pending'
                        ? 'text-[var(--color-workspace-muted)]'
                        : 'text-[var(--color-workspace-secondary)]'
                    }`}
                  >
                    {stage.label}
                  </span>
                  {stageLogs[stage.name] && status === 'running' && (
                    <span className="text-xs text-[var(--color-workspace-muted)] truncate max-w-[120px]">
                      {stageLogs[stage.name]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Summary */}
          {summary && (
            <div className="flex items-start gap-2 p-2 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] text-xs text-[var(--color-workspace-secondary)]">
              <CheckCircle size={14} className="text-[var(--color-success)] shrink-0 mt-0.5" />
              <span>{summary}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex gap-2">
            <button
              onClick={isRunning ? handleCancel : handleStart}
              disabled={isRunning}
              className={`flex-1 py-2 text-xs rounded-[var(--r-sm)] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                isRunning
                  ? 'bg-[var(--color-danger-muted)] text-[var(--color-danger)] hover:bg-[var(--color-danger-muted)]'
                  : 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed'
              }`}
            >
              {isRunning ? (
                <>
                  <XCircle size={14} /> 停止
                </>
              ) : completedCount > 0 ? (
                <>
                  <Play size={14} /> 重新生成
                </>
              ) : (
                <>
                  <Play size={14} /> 一键生成
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
