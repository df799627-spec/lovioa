import React, { useEffect, useState } from 'react';
import { Check, Clock3, MapPin, Send, Users } from 'lucide-react';
import CardShell from './CardShell';

export interface SettingPointOption {
  option_id?: string;
  id?: string;
  type?: string;
  name: string;
  summary?: string;
  tags?: string[];
  participants?: Array<Record<string, unknown> | string>;
  elements?: Array<Record<string, unknown> | string>;
  chapter_binding?: {
    chapter_start?: number | null;
    chapter_end?: number | null;
    position?: string;
    anchor?: string;
  };
}

export interface SettingPointCardData {
  title: string;
  description?: string;
  batch_id: string;
  options: SettingPointOption[];
  status?: 'ready' | 'submitting' | 'confirmed';
  selected_ids?: string[];
  submit_label?: string;
}

interface SettingPointCardProps {
  data: SettingPointCardData;
  onSubmit: (selectedIds: string[]) => void;
}

function refLabel(value: Record<string, unknown> | string): string {
  if (typeof value === 'string') return value;
  return String(value.name ?? value.label ?? '').trim();
}

function optionId(option: SettingPointOption): string {
  return String(option.option_id ?? option.id ?? '').trim();
}

const POSITION_ORDER: Record<string, number> = {
  opening: 1,
  middle: 2,
  turning_point: 3,
  climax: 4,
  ending: 5,
};

const POSITION_LABELS: Record<string, string> = {
  opening: '开场建立',
  middle: '中段升级',
  turning_point: '关键转折',
  climax: '阶段高潮',
  ending: '章末钩子',
};

function chapterLabel(option: SettingPointOption): string {
  const binding = option.chapter_binding;
  if (!binding) return '待绑定章节';
  const start = binding.chapter_start;
  const end = binding.chapter_end ?? start;
  if (!start) return '待绑定章节';
  const range = start === end ? `第${start}章` : `第${start}-${end}章`;
  return binding.position
    ? `${range} · ${POSITION_LABELS[binding.position] || binding.position}`
    : range;
}

function sortOptions(options: SettingPointOption[]): SettingPointOption[] {
  return [...options].sort((a, b) => {
    const aBinding = a.chapter_binding;
    const bBinding = b.chapter_binding;
    const startDiff = (aBinding?.chapter_start ?? Number.MAX_SAFE_INTEGER)
      - (bBinding?.chapter_start ?? Number.MAX_SAFE_INTEGER);
    if (startDiff) return startDiff;
    const endDiff = (aBinding?.chapter_end ?? aBinding?.chapter_start ?? Number.MAX_SAFE_INTEGER)
      - (bBinding?.chapter_end ?? bBinding?.chapter_start ?? Number.MAX_SAFE_INTEGER);
    if (endDiff) return endDiff;
    const positionDiff = (POSITION_ORDER[aBinding?.position || ''] ?? 99)
      - (POSITION_ORDER[bBinding?.position || ''] ?? 99);
    if (positionDiff) return positionDiff;
    return String(aBinding?.anchor || a.name).localeCompare(
      String(bBinding?.anchor || b.name),
      'zh-CN',
    );
  });
}

const SettingPointCard: React.FC<SettingPointCardProps> = ({ data, onSubmit }) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set((data.selected_ids ?? []).map(String)),
  );
  const isSubmitting = data.status === 'submitting';

  useEffect(() => {
    setSelectedIds(new Set((data.selected_ids ?? []).map(String)));
  }, [data.selected_ids]);

  const toggle = (id: string) => {
    if (!id || isSubmitting) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = () => {
    const ids = [...selectedIds];
    if (ids.length > 0 && !isSubmitting) onSubmit(ids);
  };

  return (
    <CardShell
      title={data.title || '剧情点候选'}
      subtitle={`${data.options.length} 个候选 · 可多选`}
      actions={data.status === 'confirmed' ? (
        <span style={{ color: 'var(--color-accent)', fontSize: 'var(--text-xs)', display: 'inline-flex', gap: 'var(--spacing-1)', alignItems: 'center' }}>
          <Check size={14} /> 已加入设定集
        </span>
      ) : undefined}
    >
      <p style={{ margin: '0 0 var(--spacing-4)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6 }}>
        {data.description || '人物 · 物品 · 地点 · 势力 · 关系 · 状态'}
      </p>
      <div style={{ display: 'grid', gap: 'var(--spacing-2)' }}>
        {sortOptions(data.options).map((option, index) => {
          const id = optionId(option) || `option_${index + 1}`;
          const selected = selectedIds.has(id);
          const participants = (option.participants ?? []).map(refLabel).filter(Boolean);
          const elements = (option.elements ?? []).map(refLabel).filter(Boolean);
          return (
            <button
              type="button"
              key={id}
              onClick={() => toggle(id)}
              aria-pressed={selected}
              disabled={isSubmitting}
              style={{
                textAlign: 'left',
                padding: 'var(--spacing-3) var(--spacing-3)',
                borderRadius: 'var(--r-md)',
                border: `1px solid ${selected ? 'var(--color-accent)' : 'var(--color-border-subtle)'}`,
                background: selected ? 'var(--color-accent-muted)' : 'transparent',
                color: 'var(--color-text-primary)',
                cursor: isSubmitting ? 'default' : 'pointer',
                opacity: 1,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-2)' }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 17,
                    height: 17,
                    flex: '0 0 17px',
                    marginTop: 1,
                    borderRadius: 'var(--r-sm)',
                    border: `1px solid ${selected ? 'var(--color-accent)' : 'var(--color-border-subtle)'}`,
                    background: selected ? 'var(--color-accent)' : 'transparent',
                    color: 'var(--color-accent-contrast)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  {selected && <Check size={12} strokeWidth={2} />}
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block', fontSize: 'var(--text-base)', lineHeight: 1.45 }}>{option.name}</strong>
                  {option.summary && (
                    <span style={{ display: 'block', marginTop: 'var(--spacing-1)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.55 }}>
                      {option.summary}
                    </span>
                  )}
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-2)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock3 size={12} /> {chapterLabel(option)}
                    </span>
                    {participants.length > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Users size={12} /> {participants.join('、')}
                      </span>
                    )}
                    {elements.length > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <MapPin size={12} /> {elements.join('、')}
                      </span>
                    )}
                  </span>
                  {option.chapter_binding?.anchor && (
                    <span style={{ display: 'block', marginTop: 'var(--spacing-2)', paddingLeft: 'var(--spacing-2)', borderLeft: '2px solid var(--color-accent)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
                      <span style={{ color: 'var(--color-accent)', marginRight: 'var(--spacing-1)' }}>剧情锚点</span>
                      {option.chapter_binding.anchor}
                    </span>
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
      <button
          type="button"
          onClick={submit}
          disabled={selectedIds.size === 0 || isSubmitting}
          style={{
            width: '100%',
            marginTop: 'var(--spacing-3)',
            border: 0,
            borderRadius: 'var(--r-md)',
            padding: 'var(--spacing-3) var(--spacing-3)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--spacing-2)',
            background: selectedIds.size > 0 ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
            color: selectedIds.size > 0 ? 'var(--color-accent-contrast)' : 'var(--color-text-tertiary)',
            cursor: selectedIds.size > 0 && !isSubmitting ? 'pointer' : 'default',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
          }}
        >
          <Send size={14} />
          {isSubmitting ? '正在写入设定集…' : (data.submit_label || '写入设定集')}
        </button>
    </CardShell>
  );
};

export default SettingPointCard;
