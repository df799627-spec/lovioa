import { useState, useEffect } from 'react';
import { X, Layout, BookOpen, Film, MessageCircle, Loader2 } from 'lucide-react';
import api from '../../api/client';

interface TemplateItem {
  id: string;
  name: string;
  description?: string;
  category: string;
  thumbnailUrl?: string;
  isBuiltin: boolean;
  sortOrder: number;
}

interface TemplatePickerProps {
  onSelect: (templateId: string) => void;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  manga: '条漫',
  webtoon: 'Webtoon',
  '4koma': '四格漫画',
  commentary: '解说视频',
};

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  manga: <BookOpen size={24} />,
  webtoon: <Film size={24} />,
  '4koma': <Layout size={24} />,
  commentary: <MessageCircle size={24} />,
};

export default function ProjectTemplatePicker({ onSelect, onClose }: TemplatePickerProps) {
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  useEffect(() => {
    api.getProjectTemplates().then((res: any) => {
      if (res.code === 0 && Array.isArray(res.data)) {
        setTemplates(res.data);
      }
    }).finally(() => setLoading(false));
  }, []);

  const categories = [...new Set(templates.map((t) => t.category))];
  const filtered = selectedCategory
    ? templates.filter((t) => t.category === selectedCategory)
    : templates;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-[var(--color-bg-elevated)] border border-[var(--color-border-default)] rounded-[var(--r-md)] p-6 max-w-2xl w-full mx-4 max-h-[80vh] flex flex-col text-[var(--color-text-primary)]">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[var(--color-text-primary)]">从模板创建</h2>
          <button onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-accent-muted)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition cursor-pointer">
            <X size={20} />
          </button>
        </div>

        {/* Category filters */}
        {categories.length > 0 && (
          <div className="flex gap-2 mb-4 flex-wrap">
            <button onClick={() => setSelectedCategory(null)}
              style={{
                padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-xl)', fontSize: 'var(--text-xs)', border: '1px solid',
                background: selectedCategory === null ? 'var(--color-accent-muted)' : 'transparent',
                borderColor: selectedCategory === null ? 'var(--color-accent)' : 'var(--color-border-default)',
                color: selectedCategory === null ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                cursor: 'pointer',
              }}>
              全部
            </button>
            {categories.map((cat) => (
              <button key={cat} onClick={() => setSelectedCategory(cat)}
                style={{
                  padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-xl)', fontSize: 'var(--text-xs)', border: '1px solid',
                  background: selectedCategory === cat ? 'var(--color-accent-muted)' : 'transparent',
                  borderColor: selectedCategory === cat ? 'var(--color-accent)' : 'var(--color-border-default)',
                  color: selectedCategory === cat ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                }}>
                {CATEGORY_LABELS[cat] || cat}
              </button>
            ))}
          </div>
        )}

        {/* Template grid */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={24} className="animate-spin text-[var(--color-accent)]" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 text-[var(--color-text-secondary)] text-base">暂无模板</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filtered.map((t) => (
                <button key={t.id} onClick={() => onSelect(t.id)}
                  className="flex items-start gap-4 p-4 rounded-[var(--r-md)] bg-[var(--color-bg-tertiary)] border border-[var(--color-border-default)] hover:border-[var(--color-accent)] hover:bg-[var(--color-bg-hover)] transition text-left cursor-pointer"
                >
                  <div className="w-14 h-14 rounded-[var(--r-sm)] bg-[var(--color-bg-elevated)] flex items-center justify-center shrink-0" style={{ color: 'var(--color-accent)' }}>
                    {CATEGORY_ICONS[t.category] || <Layout size={24} />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-medium text-[var(--color-text-primary)] mb-0.5">{t.name}</div>
                    {t.description && (
                      <div className="text-xs text-[var(--color-text-secondary)] line-clamp-2">{t.description}</div>
                    )}
                    <div className="text-xs text-[var(--color-accent)] mt-1">
                      {CATEGORY_LABELS[t.category] || t.category}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
