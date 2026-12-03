import { useState } from 'react';
import { X } from 'lucide-react';
import { toDisplayText } from '../../lib/textContent';
import api from '../../api/client';

interface RequirementCardProps {
  requirementCard: Record<string, unknown>;
  projectId: string;
  onClose: () => void;
}

export default function RequirementCard({
  requirementCard,
  projectId,
  onClose,
}: RequirementCardProps) {
  const [selectedRequirement, setSelectedRequirement] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!selectedRequirement || submitting) return;
    setSubmitting(true);
    try {
      await api.submitRequirementChoice(projectId, 'requirement', selectedRequirement);
    } catch (e) {
      console.error('保存需求失败:', e);
    }
    setSubmitting(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[var(--color-overlay)] px-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-bg-tertiary)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-4 top-4 text-[var(--color-workspace-muted)] hover:text-[var(--color-workspace-text)] transition"
          onClick={onClose}
          aria-label="关闭需求收集卡片"
        >
          <X size={16} />
        </button>
        <div className="text-base font-medium text-[var(--color-workspace-active)]">
          {toDisplayText(requirementCard.title)}
        </div>
        <div className="mt-2 text-xs leading-relaxed text-[var(--color-workspace-secondary)]">
          {toDisplayText(requirementCard.question)}
        </div>
        <div className="mt-4 space-y-2.5">
          {Array.isArray(requirementCard.options) && requirementCard.options.map((opt: any) => {
            const val = toDisplayText(opt.value) || toDisplayText(opt.label);
            return (
              <button
                key={val}
                type="button"
                className={`w-full rounded-[var(--r-md)] border px-4 py-3 text-left transition cursor-pointer ${
                  selectedRequirement === val
                    ? 'border-[var(--color-workspace-active)] bg-[var(--color-workspace-active)]/10'
                    : 'border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] hover:border-[var(--color-workspace-secondary)] hover:bg-[var(--color-bg-hover)]'
                }`}
                onClick={() => setSelectedRequirement(val)}
              >
                <div className="text-base text-[var(--color-workspace-secondary)]">{toDisplayText(opt.label)}</div>
                {opt.description ? (
                  <div className="mt-1 text-xs text-[var(--color-workspace-muted)]">{toDisplayText(opt.description)}</div>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            className="rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-3 py-1.5 text-xs text-[var(--color-workspace-secondary)]"
            onClick={onClose}
          >
            {toDisplayText(requirementCard.cancel_label) || '取消'}
          </button>
          <button
            type="button"
            disabled={!selectedRequirement || submitting}
            className="rounded-[var(--r-sm)] bg-[var(--color-workspace-active)] px-3 py-1.5 text-xs text-[var(--color-accent-contrast)] disabled:opacity-40"
            onClick={handleSubmit}
          >
            {submitting ? '提交中...' : toDisplayText(requirementCard.confirm_label) || '确认'}
          </button>
        </div>
      </div>
    </div>
  );
}
