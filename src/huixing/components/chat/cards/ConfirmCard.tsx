import React, { useState } from 'react';
import { Check } from 'lucide-react';
import CardShell from './CardShell';
import { ensureConfirmCustomOption, FIXED_CUSTOM_OPTION_ID } from './customOption';
import CustomOptionField from './CustomOptionField';

// ── Types ──────────────────────────────────────────────────────────
export interface ConfirmCardOption {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  variant?: 'primary' | 'secondary' | 'danger';
}

export interface ConfirmCardData {
  title: string;
  description: string;
  options: ConfirmCardOption[];
  status: 'ready' | 'confirmed';
  selectedId?: string;
}

interface ConfirmCardProps {
  cardId?: string;
  data: ConfirmCardData;
  onSelect: (optionId: string, customValue?: string) => void;
}

// ── Variant Styles ──────────────────────────────────────────────────
const variantStyles: Record<string, { border: string; hoverBg: string; selectedBg: string; selectedBorder: string; text: string }> = {
  primary: {
    border: 'var(--color-border-subtle)',
    hoverBg: 'var(--color-bg-tertiary)',
    selectedBg: 'var(--color-border-subtle)',
    selectedBorder: 'var(--color-accent)',
    text: 'var(--color-text-secondary)',
  },
  secondary: {
    border: 'var(--color-border-subtle)',
    hoverBg: 'var(--color-bg-tertiary)',
    selectedBg: 'var(--color-border-subtle)',
    selectedBorder: 'var(--color-accent)',
    text: 'var(--color-text-secondary)',
  },
  danger: {
    border: 'var(--color-danger-border)',
    hoverBg: 'var(--color-danger-muted)',
    selectedBg: 'var(--color-danger-muted)',
    selectedBorder: 'var(--color-danger)',
    text: 'var(--color-danger)',
  },
};

// ── Component ───────────────────────────────────────────────────────
const ConfirmCard: React.FC<ConfirmCardProps> = ({ data, onSelect }) => {
  const [selectedId, setSelectedId] = useState<string | null>(data.selectedId || null);
  const [customValue, setCustomValue] = useState('');

  React.useEffect(() => {
    setSelectedId(data.selectedId || null);
  }, [data.selectedId]);

  const handleSelect = (optionId: string) => {
    setSelectedId(optionId);
    if (optionId !== FIXED_CUSTOM_OPTION_ID) {
      onSelect(optionId);
    }
  };

  const isConfirmed = data.status === 'confirmed';
  const options = ensureConfirmCustomOption(data.options);
  const isCustomSelected = selectedId === FIXED_CUSTOM_OPTION_ID
    || options.some((option) => (
      option.id === selectedId && option.label.trim() === '自定义'
    ));

  const handleCustomSubmit = () => {
    const value = customValue.trim();
    onSelect(selectedId || FIXED_CUSTOM_OPTION_ID, value || undefined);
  };

  return (
    <CardShell
      title={data.title}
      actions={
        isConfirmed && selectedId ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-xs)', color: 'var(--color-accent)', background: 'var(--color-border-subtle)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-2) var(--spacing-3)', width: 'fit-content' }}>
            <Check size={12} />
            <span>Confirmed</span>
          </div>
        ) : undefined
      }
    >
      {/* Body copy uses the shared secondary text and relaxed line-height tokens. */}
      <p
        style={{
          margin: '0 0 var(--spacing-3) 0',
          fontSize: 'var(--text-base)',
          color: 'var(--color-text-secondary)',
          lineHeight: 1.6,
        }}
      >
        {data.description}
      </p>

      {/* Options */}
      <div
        style={{
          display: 'flex',
          gap: 'var(--spacing-2)',
          flexWrap: 'wrap',
        }}
      >
        {options.map((option) => {
          const variant = option.variant || 'primary';
          const styles = variantStyles[variant];
          const isSelected = selectedId === option.id;

          return (
            <button
              key={option.id}
              onClick={() => handleSelect(option.id)}
              disabled={false}
              aria-label={option.label}
              aria-pressed={isSelected}
              style={{
                flex: '1 1 0',
                minWidth: '80px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 'var(--spacing-1)',
                padding: 'var(--spacing-3) var(--spacing-3)',
                backgroundColor: isSelected ? styles.selectedBg : 'transparent',
                border: `1px solid ${isSelected ? styles.selectedBorder : styles.border}`,
                borderRadius: 'var(--r-sm)',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                outline: 'none',
                position: 'relative',
              }}
              onMouseEnter={(e) => {
                if (!isSelected) {
                  (e.currentTarget as HTMLButtonElement).style.backgroundColor = styles.hoverBg;
                }
              }}
              onMouseLeave={(e) => {
                if (!isSelected) {
                  (e.currentTarget as HTMLButtonElement).style.backgroundColor = 'transparent';
                }
              }}
            >
              {/* Selected indicator */}
              {isSelected && (
                <div
                  style={{
                    position: 'absolute',
                    top: '4px',
                    right: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '16px',
                    height: '16px',
                    borderRadius: 'var(--r-sm)',
                    background: variant === 'danger' ? 'var(--color-danger-muted)' : 'var(--color-border-subtle)',
                  }}
                >
                  <Check size={12} color={variant === 'danger' ? 'var(--color-danger)' : 'var(--color-accent)'} strokeWidth={2} />
                </div>
              )}

              {/* Icon */}
              {option.icon && (
                <span style={{ fontSize: 'var(--text-lg)', lineHeight: 1 }}>{option.icon}</span>
              )}

              {/* Label */}
              <span
                style={{
                  fontSize: 'var(--text-base)',
                  fontWeight: 500,
                  color: isSelected
                    ? variant === 'danger'
                      ? 'var(--color-danger)'
                      : 'var(--color-accent)'
                    : styles.text,
                  textAlign: 'center',
                }}
              >
                {option.label}
              </span>

              {/* Helper */}
              {option.description && (
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-tertiary)',
                    textAlign: 'center',
                    lineHeight: 1.4,
                  }}
                >
                  {option.description}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isCustomSelected && (
        <CustomOptionField
          value={customValue}
          onChange={setCustomValue}
          placeholder="请输入你的想法、限制或期望结果..."
          multiline
          onSubmit={handleCustomSubmit}
          submitLabel="使用自定义（补充说明可选）"
        />
      )}
    </CardShell>
  );
};

export default ConfirmCard;
