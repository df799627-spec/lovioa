import { useState, useCallback } from 'react';
import { Copy, RefreshCw, Trash2, ThumbsUp, ThumbsDown } from 'lucide-react';

export interface MessageActionsProps {
  messageId: string;
  onCopy?: () => void;
  onRegenerate?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onFeedback?: (positive: boolean) => void;
}

interface ActionButtonProps {
  icon: React.ReactNode;
  label: string;
  onClick?: () => void;
  active?: boolean;
}

function ActionButton({ icon, label, onClick, active }: ActionButtonProps) {
  const [showTooltip, setShowTooltip] = useState(false);

  return (
    <button
      type="button"
      className={`
        relative flex items-center justify-center
        w-7 h-7 rounded-[var(--r-sm)]
        text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]
        hover:bg-[var(--color-bg-hover)]
        active:bg-[var(--color-bg-active)]
        transition-colors duration-150
        ${active ? 'text-[var(--color-success)] hover:text-[var(--color-success)]' : ''}
      `}
      onClick={onClick}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
      aria-label={label}
    >
      {icon}
      {showTooltip && (
        <span
          className="
            absolute bottom-full left-1/2 -translate-x-1/2
            mb-1.5 px-2 py-0.5
            text-xs leading-tight text-[var(--color-text-primary)]
            bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)] rounded-[var(--r-sm)]
            whitespace-nowrap pointer-events-none
            shadow-[var(--shadow-lg)]
          "
        >
          {label}
        </span>
      )}
    </button>
  );
}

function MessageActions({
  messageId,
  onCopy,
  onRegenerate,
  onEdit,
  onDelete,
  onFeedback,
}: MessageActionsProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    onCopy?.();
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [onCopy]);

  const handlePositiveFeedback = useCallback(() => {
    onFeedback?.(true);
  }, [onFeedback]);

  const handleNegativeFeedback = useCallback(() => {
    onFeedback?.(false);
  }, [onFeedback]);

  return (
    <div
      className="
        group-hover:opacity-100 opacity-0
        transition-opacity duration-200 ease-in-out
        flex items-center gap-0.5
        bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)]
        rounded-[var(--r-sm)] px-1 py-0.5
        shadow-[var(--shadow-md)]
        backdrop-blur-sm
      "
      data-message-id={messageId}
    >
      <ActionButton
        icon={<Copy className="w-3.5 h-3.5" />}
        label={copied ? '已复制' : '复制'}
        onClick={handleCopy}
        active={copied}
      />

      <ActionButton
        icon={<RefreshCw className="w-3.5 h-3.5" />}
        label="重新生成"
        onClick={onRegenerate}
      />

      {onEdit && (
        <ActionButton
          icon={
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              <path d="m15 5 4 4" />
            </svg>
          }
          label="编辑"
          onClick={onEdit}
        />
      )}

      <ActionButton
        icon={<Trash2 className="w-3.5 h-3.5" />}
        label="删除"
        onClick={onDelete}
      />

      <span className="w-px h-4 bg-[var(--color-border-default)] mx-0.5" />

      <ActionButton
        icon={<ThumbsUp className="w-3.5 h-3.5" />}
        label="反馈"
        onClick={handlePositiveFeedback}
      />

      <ActionButton
        icon={<ThumbsDown className="w-3.5 h-3.5" />}
        label="反馈"
        onClick={handleNegativeFeedback}
      />
    </div>
  );
}

export default MessageActions;
