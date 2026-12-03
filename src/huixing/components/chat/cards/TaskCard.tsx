import React, { useState, useCallback } from 'react';
import { CheckCircle, Circle, Loader2, X } from 'lucide-react';
import CardShell from './CardShell';

// ── Types ──────────────────────────────────────────────────────────
export interface TaskItem {
  id: string;
  label: string;
  description?: string;
  status: 'pending' | 'running' | 'done' | 'skipped';
}

export interface TaskCardData {
  title: string;
  description?: string;
  tasks: TaskItem[];
  submit_label?: string;
  status: 'ready' | 'submitted';
}

interface TaskCardProps {
  data: TaskCardData;
  cardId?: string;
  onAction?: (action: string, payload: Record<string, unknown>, meta?: Record<string, unknown>) => void;
}

// ── Status icon mapping ────────────────────────────────────────────
const STATUS_ICONS: Record<string, React.ReactNode> = {
  done: <CheckCircle size={16} style={{ color: 'var(--color-success)' }} />,
  running: <Loader2 size={16} style={{ color: 'var(--color-text-secondary)', animation: 'spin 0.8s linear infinite' }} />,
  pending: <Circle size={16} style={{ color: 'var(--color-text-tertiary)' }} />,
  skipped: <X size={16} style={{ color: 'var(--color-text-tertiary)', opacity: 0.5 }} />,
};

// ── Status style mapping ───────────────────────────────────────────
const STATUS_STYLES: Record<string, { bg: string; border: string; text: string }> = {
  done: { bg: 'var(--color-status-success-muted)', border: 'var(--color-status-success-border)', text: 'var(--color-status-success)' },
  running: { bg: 'var(--color-accent-muted)', border: 'var(--color-border-subtle)', text: 'var(--color-text-secondary)' },
  pending: { bg: 'transparent', border: 'var(--color-border-subtle)', text: 'var(--color-text-tertiary)' },
  skipped: { bg: 'transparent', border: 'var(--color-border-subtle)', text: 'var(--color-text-tertiary)' },
};

// ── Component ───────────────────────────────────────────────────────
const TaskCard: React.FC<TaskCardProps> = ({ data, cardId, onAction }) => {
  const [taskStatuses, setTaskStatuses] = useState<Record<string, TaskItem['status']>>(() => {
    const init: Record<string, TaskItem['status']> = {};
    for (const t of data.tasks) {
      init[t.id] = t.status || 'pending';
    }
    return init;
  });

  const handleToggleStatus = useCallback(
    (taskId: string) => {
      setTaskStatuses((prev) => {
        const current = prev[taskId] || 'pending';
        const nextCycle: Record<string, TaskItem['status']> = {
          pending: 'running',
          running: 'done',
          done: 'pending',
          skipped: 'pending',
        };
        return { ...prev, [taskId]: nextCycle[current] };
      });
    },
    [],
  );

  const handleSkip = useCallback(
    (taskId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setTaskStatuses((prev) => ({
        ...prev,
        [taskId]: prev[taskId] === 'skipped' ? 'pending' : 'skipped',
      }));
    },
    [],
  );

  const handleSubmit = useCallback(() => {
    const result = data.tasks.map((t) => ({
      id: t.id,
      label: t.label,
      status: taskStatuses[t.id] || 'pending',
    }));
    onAction?.('task:submit', {
      cardId,
      tasks: result,
    });
  }, [data.tasks, taskStatuses, cardId, onAction]);

  const isSubmitted = data.status === 'submitted';
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const doneCount = Object.values(taskStatuses).filter((s) => s === 'done').length;
  const total = tasks.length;

  return (
    <CardShell
      title={data.title}
      statusBadge={
        total > 0 ? (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', background: 'var(--color-border-subtle)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-full)'}}>
            {doneCount}/{total}
          </span>
        ) : undefined
      }
      actions={undefined}
    >
      {data.description && (
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-3)', lineHeight: 1.5 }}>
          {data.description}
        </p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
            {tasks.map((task) => {
              const status = taskStatuses[task.id] || 'pending';
              const style = STATUS_STYLES[status];

              return (
                <div
                  key={task.id}
                  onClick={() => handleToggleStatus(task.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 'var(--spacing-3)',
                    padding: 'var(--spacing-3) var(--spacing-3)',
                    borderRadius: 'var(--r-md)',
                    background: style.bg,
                    border: `1px solid ${style.border}`,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    position: 'relative',
                  }}
                  onMouseEnter={(e) => {
                    if (status === 'pending' || status === 'skipped') {
                      (e.currentTarget as HTMLDivElement).style.background = 'var(--color-accent-muted)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (status === 'pending' || status === 'skipped') {
                      (e.currentTarget as HTMLDivElement).style.background = 'transparent';
                    }
                  }}
                >
                  {/* Status icon */}
                  <div style={{ flexShrink: 0, marginTop: 2 }}>
                    {STATUS_ICONS[status] || STATUS_ICONS.pending}
                  </div>

                  {/* Content */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 'var(--text-base)',
                        fontWeight: 500,
                        color: style.text,
                        lineHeight: 1.5,
                        textDecoration: status === 'done' ? 'line-through' : 'none',
                        opacity: status === 'skipped' ? 0.5 : 1,
                      }}
                    >
                      {task.label}
                    </div>
                    {task.description && (
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-text-tertiary)',
                          marginTop: 'var(--spacing-1)',
                          lineHeight: 1.4,
                          opacity: status === 'skipped' ? 0.5 : 1,
                        }}
                      >
                        {task.description}
                      </div>
                    )}
                  </div>

                  {/* Skip button */}
                  {status !== 'skipped' ? (
                    <button
                      onClick={(e) => handleSkip(task.id, e)}
                      title="跳过此任务"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--color-text-tertiary)',
                        cursor: 'pointer',
                        padding: 2,
                        opacity: 0.4,
                        transition: 'opacity 0.15s',
                        flexShrink: 0,
                      }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '1'; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '0.4'; }}
                    >
                      <X size={14} />
                    </button>
                  ) : (
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', flexShrink: 0 }}>
                      已跳过
                    </span>
                  )}
                </div>
              );
            })}
      </div>

      <button
            onClick={handleSubmit}
            style={{
              width: '100%',
              padding: 'var(--spacing-3) var(--spacing-4)',
              borderRadius: 'var(--r-md)',
              border: 'none',
              background: 'var(--color-accent)',
              color: 'var(--color-accent-contrast)',
              fontSize: 'var(--text-base)',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'opacity 0.15s',
              marginTop: 'var(--spacing-3)',
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '0.85'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.opacity = '1'; }}
          >
        {isSubmitted ? '重新提交' : data.submit_label || '全部完成'}
      </button>
    </CardShell>
  );
};

export default TaskCard;
