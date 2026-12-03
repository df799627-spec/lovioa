import { X } from 'lucide-react';

/* ── Types ─────────────────────────────────────────────────── */

export interface OptionGroup {
  question: string;
  options: { label: string; value: string; description?: string }[];
  selected?: string;
}

export interface RequirementMenuProps {
  options: OptionGroup[];
  onSelect: (groupIndex: number, value: string) => void;
  onConfirm: () => void;
  visible: boolean;
  onClose: () => void;
}

/* ── Component ─────────────────────────────────────────────── */

export default function RequirementMenu({
  options,
  onSelect,
  onConfirm,
  visible,
  onClose,
}: RequirementMenuProps) {
  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ backgroundColor: 'var(--color-bg-elevated)' }}
      onClick={onClose}
    >
      {/* Card */}
      <div
        className="relative w-full max-w-lg mx-4 rounded-[var(--r-md)] p-6 shadow-2xl max-h-[80vh] overflow-y-auto"
        style={{
          backgroundColor: 'var(--color-workspace-bg)',
          border: '1px solid var(--color-brand-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-[var(--r-sm)] cursor-pointer transition hover:opacity-80"
          style={{ color: 'var(--color-brand-sub)' }}
        >
          <X size={20} />
        </button>

        {/* Title */}
        <h2
          className="text-lg font-bold mb-5"
          style={{ color: 'var(--color-workspace-active)' }}
        >
          请完善需求信息
        </h2>

        {/* Option groups */}
        <div className="space-y-5">
          {options.map((group, gi) => (
            <div key={gi}>
              <p
                className="text-base font-medium mb-2.5"
                style={{ color: 'var(--color-workspace-secondary)' }}
              >
                {group.question}
              </p>
              <div className="flex flex-wrap gap-2">
                {group.options.map((opt) => {
                  const isSelected = group.selected === opt.value;
                  return (
                    <button
                      key={opt.value}
                      onClick={() => onSelect(gi, opt.value)}
                      className="text-base px-4 py-2 rounded-[var(--r-md)] cursor-pointer transition-all"
                      style={
                        isSelected
                          ? {
                              background: 'var(--color-accent)',
                              color: 'var(--color-accent-contrast)',
                              border: 'none',
                            }
                          : {
                              backgroundColor: 'var(--color-bg-elevated)',
                              border: '1px solid var(--color-border-strong)',
                              color: 'var(--color-brand-sub)',
                            }
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {group.options.find((o) => o.value === group.selected)
                ?.description && (
                <p
                  className="text-xs mt-1.5"
                  style={{ color: 'var(--color-brand-sub)' }}
                >
                  {
                    group.options.find((o) => o.value === group.selected)
                      ?.description
                  }
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Confirm button */}
        <button
          onClick={onConfirm}
          disabled={options.some((g) => !g.selected)}
          className={`mt-6 w-full flex items-center justify-center gap-2 text-[var(--color-on-solid)] py-3 rounded-[var(--r-md)] text-base font-medium cursor-pointer transition ${
            options.some((g) => !g.selected)
              ? 'opacity-40 cursor-not-allowed'
              : 'hover:opacity-90'
          }`}
          style={{ background: 'var(--color-accent)' }}
        >
          确认
        </button>
      </div>
    </div>
  );
}
