import React, { useState, useCallback, useEffect } from 'react';
import { Check } from 'lucide-react';
import CardShell from './CardShell';
import { ensureRequirementCustomOption } from './customOption';
import CustomOptionField from './CustomOptionField';

// ── Types ──────────────────────────────────────────────────────────
export interface RequirementOption {
  id: string;
  label: string;
  description?: string;
  allow_custom?: boolean;
  custom_placeholder?: string;
}

export interface RequirementQuestion {
  id: string;
  label: string;
  description?: string;
  required?: boolean;
  multi_select?: boolean;
  options: RequirementOption[];
}

export interface RequirementCardData {
  title: string;
  description?: string;
  questions: RequirementQuestion[];
  answers?: Record<string, { selected: string | string[]; custom?: string }>;
  submit_label?: string;
  status: 'ready' | 'submitted' | 'submitting';
}

interface RequirementCardProps {
  data: RequirementCardData;
  cardId?: string;
  onAction?: (
    action: string,
    payload: Record<string, unknown>,
    meta?: Record<string, unknown>,
  ) => void | Promise<void>;
}

// ── Styles ─────────────────────────────────────────────────────────
const QUESTION_STYLE: React.CSSProperties = {
  marginBottom: 'var(--spacing-4)',
  padding: 'var(--spacing-3)',
  borderRadius: 'var(--r-md)',
  background: 'var(--color-accent-muted)',
  border: '1px solid var(--color-border-subtle)',
};

const LABEL_STYLE: React.CSSProperties = {
  fontSize: 'var(--text-base)',
  fontWeight: 600,
  color: 'var(--color-text-primary)',
  marginBottom: 'var(--spacing-1)',
};

const DESC_STYLE: React.CSSProperties = {
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-tertiary)',
  marginBottom: 'var(--spacing-3)',
  lineHeight: 1.4,
};

const OPTION_BTN_BASE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--spacing-2)',
  width: '100%',
  padding: 'var(--spacing-2) var(--spacing-3)',
  marginBottom: 'var(--spacing-1)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'transparent',
  cursor: 'pointer',
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-secondary)',
  textAlign: 'left',
  transition: 'all 0.15s ease',
};

const SUBMIT_BTN_STYLE: React.CSSProperties = {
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
  marginTop: 'var(--spacing-1)',
};

type RequirementAnswers = NonNullable<RequirementCardData['answers']>;

function hydrateRequirementAnswers(
  answers: RequirementAnswers | undefined,
  questions: RequirementQuestion[],
): {
  selections: Record<string, string | string[]>;
  customValues: Record<string, string>;
} {
  const selections: Record<string, string | string[]> = {};
  const customValues: Record<string, string> = {};

  for (const [questionId, answer] of Object.entries(answers || {})) {
    selections[questionId] = answer.selected;
    if (!answer.custom) continue;

    const selected = Array.isArray(answer.selected) ? answer.selected : [answer.selected];
    const question = questions.find((item) => item.id === questionId);
    const customOption = selected.find((optionId) => (
      question?.options.some((option) => option.id === optionId && option.allow_custom)
    ));
    if (customOption) customValues[`${questionId}:${customOption}`] = answer.custom;
  }

  return { selections, customValues };
}

// ── Component ───────────────────────────────────────────────────────
const RequirementCard: React.FC<RequirementCardProps> = ({ data, cardId, onAction }) => {
  const [selections, setSelections] = useState<Record<string, string | string[]>>(
    () => hydrateRequirementAnswers(data.answers, data.questions).selections,
  );
  const [customValues, setCustomValues] = useState<Record<string, string>>(
    () => hydrateRequirementAnswers(data.answers, data.questions).customValues,
  );
  const [validationMessage, setValidationMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!data.answers) return;
    const hydrated = hydrateRequirementAnswers(data.answers, data.questions);
    setSelections(hydrated.selections);
    setCustomValues(hydrated.customValues);
  }, [data.answers, data.questions]);

  const handleSelect = useCallback(
    (questionId: string, optionId: string, multiSelect?: boolean) => {
      setSelections((prev) => {
        if (multiSelect) {
          const current = (prev[questionId] as string[]) || [];
          const next = current.includes(optionId)
            ? current.filter((id) => id !== optionId)
            : [...current, optionId];
          return { ...prev, [questionId]: next };
        }
        return { ...prev, [questionId]: optionId };
      });
      setValidationMessage('');
    },
    [],
  );

  const handleCustomChange = useCallback(
    (questionId: string, optionId: string, value: string) => {
      setCustomValues((prev) => ({
        ...prev,
        [`${questionId}:${optionId}`]: value,
      }));
      setValidationMessage('');
    },
    [],
  );

  const handleSubmit = useCallback(async () => {
    if (submitting) return;

    const result: Record<string, { selected: string | string[]; custom?: string }> = {};
    for (const q of data.questions) {
      const selected = selections[q.id];
      const selectedValues = Array.isArray(selected) ? selected : selected ? [selected] : [];
      if ((q.required ?? true) && selectedValues.length === 0) {
        setValidationMessage(`请完成「${q.label}」`);
        return;
      }
      if (selectedValues.length === 0) continue;

      const entry: { selected: string | string[]; custom?: string } = {
        selected: selectedValues.length === 1 ? selectedValues[0] : selectedValues,
      };
      for (const optId of selectedValues) {
        const opt = ensureRequirementCustomOption(q.options)
          .find((candidate) => candidate.id === optId);
        if (!opt?.allow_custom) continue;
        const customVal = customValues[`${q.id}:${opt.id}`]?.trim() || '';
        if (customVal) entry.custom = customVal;
      }
      result[q.id] = entry;
    }

    setValidationMessage('');
    setSubmitting(true);
    try {
      await onAction?.('requirement:submit', {
        cardId,
        answers: result,
        title: data.title,
      });
    } finally {
      setSubmitting(false);
    }
  }, [data.questions, data.title, selections, customValues, cardId, onAction, submitting]);

  const isSubmitted = data.status === 'submitted';

  return (
    <CardShell
      title={data.title}
      actions={isSubmitted ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', color: 'var(--color-accent)', fontSize: 'var(--text-xs)' }}>
          <Check size={14} />
          <span>已提交 · 可修改</span>
        </div>
      ) : undefined}
    >
      {data.description && (
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-4)', lineHeight: 1.5 }}>
          {data.description}
        </p>
      )}

      {data.questions.map((q) => {
        const selected = selections[q.id];
        const isMulti = q.multi_select ?? false;
        const selectedArray = isMulti ? (selected as string[]) || [] : [];
        const options = ensureRequirementCustomOption(q.options);

        return (
          <div key={q.id} style={QUESTION_STYLE}>
            <div style={LABEL_STYLE}>{q.label}</div>
            {q.description && <div style={DESC_STYLE}>{q.description}</div>}

            <div>
              {options.map((opt) => {
                const isSelected = isMulti
                  ? selectedArray.includes(opt.id)
                  : selected === opt.id;

                return (
                  <React.Fragment key={opt.id}>
                    <button
                      onClick={() => handleSelect(q.id, opt.id, isMulti)}
                      aria-label={opt.label}
                      style={{
                        ...OPTION_BTN_BASE,
                        borderColor: isSelected
                          ? 'var(--color-accent)'
                          : 'var(--color-border-subtle)',
                        background: isSelected
                          ? 'var(--color-accent-muted)'
                          : 'transparent',
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) {
                          (e.currentTarget as HTMLButtonElement).style.background = 'var(--color-accent-muted)';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) {
                          (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
                        }
                      }}
                    >
                      {/* checkbox / radio indicator */}
                      <span
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 'var(--r-sm)',
                          border: `2px solid ${isSelected ? 'var(--color-accent)' : 'var(--color-border-default)'}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          background: isSelected ? 'var(--color-accent)' : 'transparent',
                        }}
                      >
                        {isSelected && <Check size={12} color="var(--color-accent)" strokeWidth={2} />}
                      </span>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>{opt.label}</div>
                        {opt.description && (
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginTop: 2 }}>
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </button>

                    {opt.allow_custom && isSelected && (
                      <CustomOptionField
                        value={customValues[`${q.id}:${opt.id}`] || ''}
                        onChange={(value) => handleCustomChange(q.id, opt.id, value)}
                        placeholder={opt.custom_placeholder || '请输入你的想法...'}
                        embedded
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        );
      })}

      {validationMessage && (
        <div
          role="alert"
          style={{
            color: 'var(--color-danger)',
            fontSize: 'var(--text-xs)',
            marginBottom: 'var(--spacing-2)',
          }}
        >
          {validationMessage}
        </div>
      )}

      <button
        type="button"
        disabled={submitting}
        onClick={handleSubmit}
        style={SUBMIT_BTN_STYLE}
        onMouseEnter={(e) => {
          if (!submitting) (e.currentTarget as HTMLButtonElement).style.opacity = '0.85';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.opacity = '1';
        }}
      >
        {submitting ? '提交中...' : isSubmitted ? '重新提交' : data.submit_label || '提交'}
      </button>
    </CardShell>
  );
};

export default RequirementCard;
