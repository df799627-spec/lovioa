import { Check, Eye, FileText, KeyRound } from 'lucide-react';
import CardShell from './CardShell';
import { StudioAICoreIcon } from '../../icons/WorkspaceIcons';

interface SkillInfoCardProps {
  type: string;
  data: Record<string, any>;
  onPreview?: (skillId: string, title?: string) => void;
}

function PreviewText({ value }: { value: unknown }) {
  const text = String(value ?? '');
  return (
    <div style={{
      whiteSpace: 'pre-wrap',
      color: 'var(--color-text-secondary)',
      fontSize: 'var(--text-xs)',
      lineHeight: 1.5,
      maxHeight: 180,
      overflow: 'auto',
    }}>
      {text || '暂无内容'}
    </div>
  );
}

export default function SkillInfoCard({ type, data, onPreview }: SkillInfoCardProps) {
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const keys = Array.isArray(data.keys) ? data.keys : [];
  const defaults = data.defaults && typeof data.defaults === 'object' ? data.defaults : {};
  const comparisons = data.comparisons && typeof data.comparisons === 'object' ? data.comparisons : {};
  const skillId = String(data.skill_id || data.skillId || '').trim();
  const previewAction = skillId && onPreview
    ? (
      <button
        type="button"
        onClick={() => onPreview(skillId, data.title || data.skill_name)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--spacing-2)',
          width: '100%',
          padding: 'var(--spacing-2) var(--spacing-3)',
          border: '1px solid var(--color-border-default)',
          borderRadius: 'var(--r-sm)',
          background: 'transparent',
          color: 'var(--color-text-secondary)',
          fontSize: 'var(--text-xs)',
          cursor: 'pointer',
        }}
      >
        <Eye size={14} />
        打开 Skill 预览
      </button>
    )
    : undefined;

  if (type === 'skill_created') {
    return (
      <CardShell
        title={data.title || 'Skill 已创建'}
        subtitle={data.subtitle}
        icon={<Check size={16} />}
        actions={previewAction}
      >
        <div style={{ color: 'var(--color-success)', fontSize: 'var(--text-base)', lineHeight: 1.6 }}>
          已保存 · 技能管理可查看和启用
        </div>
        {data.skill_id && (
          <div style={{ marginTop: 'var(--spacing-2)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
            ID: {String(data.skill_id)}
          </div>
        )}
      </CardShell>
    );
  }

  if (type === 'skill_categories') {
    return (
      <CardShell title={data.title || '可覆盖的提示词分类'} subtitle={data.subtitle} icon={<StudioAICoreIcon size={16} />}>
        <div style={{ display: 'grid', gap: 'var(--spacing-2)' }}>
          {categories.map((category: any) => (
            <div key={String(category.id)} style={{
              padding: 'var(--spacing-2) var(--spacing-3)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--r-md)',
              background: 'var(--color-bg-tertiary)',
            }}>
              <div style={{ color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                {category.label || category.id}
              </div>
              <div style={{ marginTop: 'var(--spacing-1)', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>
                {category.key_count ?? category.keys?.length ?? 0} 个可覆盖键
              </div>
              {Array.isArray(category.keys) && (
                <div style={{ marginTop: 'var(--spacing-2)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
                  {category.keys.join('、')}
                </div>
              )}
            </div>
          ))}
          {categories.length === 0 && <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>暂无分类</div>}
        </div>
      </CardShell>
    );
  }

  if (type === 'prompt_defaults') {
    return (
      <CardShell title={data.title || '默认提示词'} subtitle={data.subtitle} icon={<FileText size={16} />}>
        <div style={{ display: 'grid', gap: 'var(--spacing-2)' }}>
          {(keys.length ? keys : Object.keys(defaults)).map((key) => (
            <details key={String(key)} style={{
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--r-md)',
              padding: 'var(--spacing-2) var(--spacing-3)',
              background: 'var(--color-bg-tertiary)',
            }}>
              <summary style={{ cursor: 'pointer', color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)' }}>
                {String(key)}
              </summary>
              {defaults[String(key)] && (
                <div style={{ marginTop: 'var(--spacing-2)' }}>
                  <PreviewText value={defaults[String(key)]} />
                </div>
              )}
            </details>
          ))}
          {keys.length === 0 && Object.keys(defaults).length === 0 && (
            <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>暂无默认提示词</div>
          )}
        </div>
      </CardShell>
    );
  }

  if (type === 'skill_preview') {
    return (
      <CardShell
        title={data.title || 'Skill 预览'}
        subtitle={data.subtitle}
        icon={<KeyRound size={16} />}
        actions={previewAction}
      >
        {data.user_guide && (
          <div style={{ marginBottom: 'var(--spacing-3)' }}>
            <div style={{ marginBottom: 'var(--spacing-1)', color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}>创作引导</div>
            <PreviewText value={data.user_guide} />
          </div>
        )}
        <div style={{ display: 'grid', gap: 'var(--spacing-2)' }}>
          {Object.entries(comparisons).map(([key, value]: [string, any]) => (
            <details key={key} style={{
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--r-md)',
              padding: 'var(--spacing-2) var(--spacing-3)',
              background: 'var(--color-bg-tertiary)',
            }}>
              <summary style={{ cursor: 'pointer', color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)' }}>{key}</summary>
              <div style={{ display: 'grid', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-2)' }}>
                <div>
                  <div style={{ marginBottom: 3, color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>默认</div>
                  <PreviewText value={value?.default_preview} />
                </div>
                <div>
                  <div style={{ marginBottom: 3, color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>覆盖</div>
                  <PreviewText value={value?.override_preview} />
                </div>
              </div>
            </details>
          ))}
          {Object.keys(comparisons).length === 0 && (
            <div style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)' }}>该 Skill 没有提示词覆盖</div>
          )}
        </div>
      </CardShell>
    );
  }

  return (
        <CardShell title={data.title || 'Skill 信息'} subtitle={data.subtitle} icon={<StudioAICoreIcon size={16} />}>
      <PreviewText value={data.description || data.message || data.content} />
    </CardShell>
  );
}
