import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { BookOpen, Heart, Palette, Search, Filter, Check } from 'lucide-react';
import CardShell from './CardShell';
import { StudioAICoreIcon } from '../../icons/WorkspaceIcons';

// ── Types ──────────────────────────────────────────────────────────

export interface TemplateItem {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: string;
  popularity: number;
}

export interface TemplateSelectorData {
  title: string;
  templates: TemplateItem[];
  selectedId?: string;
}

interface TemplateSelectorCardProps {
  data: TemplateSelectorData;
  onSelect: (templateId: string) => void;
  onPreview?: (templateId: string) => void;
}

// ── Constants ───────────────────────────────────────────────────────

const CATEGORY_COLORS: Record<string, { bg: string; text: string }> = {
  '玄幻': { bg: 'var(--color-border-subtle)', text: 'var(--color-text-secondary)' },
  '言情': { bg: 'var(--color-danger-muted)', text: 'var(--color-text-secondary)' },
  '国风': { bg: 'var(--color-accent-muted)', text: 'var(--color-text-tertiary)' },
  '都市': { bg: 'var(--color-info-muted)', text: 'var(--color-text-secondary)' },
  '悬疑': { bg: 'var(--color-status-neutral-muted)', text: 'var(--color-status-neutral)' },
  '搞笑': { bg: 'var(--color-success-muted)', text: 'var(--color-success)' },
};

const DEFAULT_CATEGORY_STYLE = { bg: 'var(--color-border-subtle)', text: 'var(--color-text-secondary)' };

const ICON_MAP: Record<string, React.ReactNode> = {
  'sparkles': <StudioAICoreIcon size={20} />,
  'book': <BookOpen size={20} />,
  'heart': <Heart size={20} />,
  'palette': <Palette size={20} />,
};

// ── Popularity Bar ──────────────────────────────────────────────────

const PopularityBar: React.FC<{ value: number }> = ({ value }) => {
  const clamped = Math.min(100, Math.max(0, value));
  const segments = 5;
  const filled = Math.round((clamped / 100) * segments);

  return (
    <div style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
      {Array.from({ length: segments }).map((_, i) => (
        <div key={i} style={{ width: 10, height: 3, borderRadius: 'var(--r-sm)',
          background: i < filled ? 'var(--color-accent-border)' : 'var(--color-border-subtle)', transition: 'background 0.2s' }} />
      ))}
      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginLeft: 'var(--spacing-1)' }}>{clamped}%</span>
    </div>
  );
};

// ── Single Template Card ────────────────────────────────────────────

const TemplateCard: React.FC<{
  template: TemplateItem; isSelected: boolean;
  onSelect: (id: string) => void; onPreview?: (id: string) => void;
}> = ({ template, isSelected, onSelect, onPreview }) => {
  const { id, name, description, icon, category, popularity } = template;
  const categoryStyle = CATEGORY_COLORS[category] || DEFAULT_CATEGORY_STYLE;
  const iconEl = ICON_MAP[icon] || <StudioAICoreIcon size={20} />;
  const [hovered, setHovered] = useState(false);

  const handleClick = useCallback(() => onSelect(id), [id, onSelect]);
  const handlePreview = useCallback((e: React.MouseEvent) => { e.stopPropagation(); onPreview?.(id); }, [id, onPreview]);

  return (
    <div onClick={handleClick}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      style={{
        background: isSelected ? 'var(--color-border-subtle)' : 'transparent',
        border: `1px solid ${isSelected ? 'var(--color-accent)' : hovered ? 'var(--color-border-default)' : 'var(--color-border-subtle)'}`,
        borderRadius: 'var(--r-lg)', padding: 'var(--spacing-3)', cursor: 'pointer', position: 'relative',
        transition: 'all 0.2s ease',
      }}>
      {isSelected && (
        <div style={{ position: 'absolute', top: 8, right: 8, width: 20, height: 20, borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Check size={12} color="var(--color-accent)" />
        </div>
      )}
      <div style={{ width: 40, height: 40, borderRadius: 'var(--r-md)', background: categoryStyle.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', color: categoryStyle.text, marginBottom: 'var(--spacing-2)' }}>
        {iconEl}
      </div>
      <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: isSelected ? 'var(--color-accent)' : 'var(--color-text-primary)', marginBottom: 'var(--spacing-1)', lineHeight: 1.4 }}>
        {name}
      </div>
      <div style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', lineHeight: 1.6, marginBottom: 'var(--spacing-2)',
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', textOverflow: 'ellipsis', minHeight: 32 }}>
        {description}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)', fontWeight: 500, background: categoryStyle.bg, color: categoryStyle.text }}>
          {category}
        </span>
        <PopularityBar value={popularity} />
      </div>
      {hovered && onPreview && !isSelected && (
        <div onClick={handlePreview} style={{ position: 'absolute', bottom: 8, right: 8, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
          预览 →
        </div>
      )}
      {isSelected && (
        <div style={{ position: 'absolute', bottom: 8, right: 8, fontSize: 'var(--text-xs)', color: 'var(--color-accent)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 3 }}>
          <Check size={12} />已选择
        </div>
      )}
    </div>
  );
};

// ── Main Component ──────────────────────────────────────────────────

const TemplateSelectorCard: React.FC<TemplateSelectorCardProps> = ({ data, onSelect, onPreview }) => {
  const { title, templates } = data;
  const safeTemplates = Array.isArray(templates) ? templates : [];
  const [selectedId, setSelectedId] = useState<string | null>(data.selectedId || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  useEffect(() => { setSelectedId(data.selectedId || null); }, [data.selectedId]);

  const categories = useMemo(() => Array.from(new Set(safeTemplates.map((t) => t.category))), [safeTemplates]);
  const filteredTemplates = useMemo(() => {
    let result = safeTemplates;
    if (activeCategory) result = result.filter((t) => t.category === activeCategory);
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q) || t.category.toLowerCase().includes(q));
    }
    return result;
  }, [safeTemplates, activeCategory, searchQuery]);

  const handleSelect = useCallback((templateId: string) => { setSelectedId(templateId); onSelect(templateId); }, [onSelect]);
  const handleCategoryFilter = useCallback((category: string | null) => {
    setActiveCategory(category);
  }, []);

  return (
    <CardShell
      title={title}
      subtitle="选择一个模板开始创作"
      actions={
        selectedId ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-base)', color: 'var(--color-accent)', background: 'var(--color-border-subtle)', borderRadius: 'var(--r-sm)', padding: 'var(--spacing-2) var(--spacing-3)', width: '100%' }}>
            <Check size={14} />已选择模板，可以开始创作了
          </div>
        ) : undefined
      }
    >
      {/* Search bar */}
        <div className="ui-search-field" style={{ marginBottom: 'var(--spacing-3)', padding: '0 var(--spacing-3)' }}>
        <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-tertiary)', pointerEvents: 'none' }} />
        <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="搜索模板..."
          style={{
            width: '100%', padding: 'var(--spacing-2) var(--spacing-3) var(--spacing-2) var(--spacing-6)',
            border: '0', background: 'transparent',
            color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', outline: 'none', transition: 'all 0.2s ease', boxSizing: 'border-box',
          }}
          onFocus={(e) => e.currentTarget.style.borderColor = 'var(--color-accent)'}
          onBlur={(e) => e.currentTarget.style.borderColor = 'var(--color-border-default)'}
        />
      </div>

      {/* Category filter pills */}
      <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-3)', flexWrap: 'wrap', alignItems: 'center' }}>
        <Filter size={12} color="var(--color-text-tertiary)" style={{ flexShrink: 0 }} />
        <button onClick={() => handleCategoryFilter(null)}
          style={{
            padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)',
            border: `1px solid ${activeCategory === null ? 'var(--color-accent)' : 'var(--color-border-subtle)'}`,
            background: activeCategory === null ? 'var(--color-border-subtle)' : 'transparent',
            color: activeCategory === null ? 'var(--color-accent)' : 'var(--color-text-secondary)', cursor: 'pointer', transition: 'all 0.2s ease',
            fontWeight: activeCategory === null ? 500 : 400,
          }}>
          全部
        </button>
        {categories.map((cat) => {
          const catStyle = CATEGORY_COLORS[cat] || DEFAULT_CATEGORY_STYLE;
          const isActive = activeCategory === cat;
          return (
            <button key={cat} onClick={() => setActiveCategory(isActive ? null : cat)}
              style={{
                padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)',
                border: `1px solid ${isActive ? catStyle.text : 'var(--color-border-subtle)'}`,
                background: isActive ? catStyle.bg : 'transparent',
                color: isActive ? catStyle.text : 'var(--color-text-secondary)', cursor: 'pointer', transition: 'all 0.2s ease',
                fontWeight: isActive ? 500 : 400,
              }}>
              {cat}
            </button>
          );
        })}
      </div>

      {filteredTemplates.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-6) 0', color: 'var(--color-text-tertiary)', fontSize: 'var(--text-base)' }}>
          没有找到匹配的模板
          <div style={{ marginTop: 'var(--spacing-2)' }}>
            <button onClick={() => { setSearchQuery(''); setActiveCategory(null); }}
              style={{ padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-sm)', fontSize: 'var(--text-xs)', border: '1px solid var(--color-border-default)', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              清除筛选
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 'var(--spacing-2)' }}>
          {filteredTemplates.map((template) => (
            <TemplateCard key={template.id} template={template} isSelected={selectedId === template.id}
              onSelect={handleSelect} onPreview={onPreview} />
          ))}
        </div>
      )}
    </CardShell>
  );
};

export default TemplateSelectorCard;
