import { useState, useEffect } from 'react';
import { X, Palette, Camera, Users, Sun, Copy, Check, Search } from 'lucide-react';
import api from '../../api/client';
import type { PromptTemplate } from '../../types';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface PromptLibraryProps {
  onApply?: (prompt: string, template?: PromptTemplate) => void;
  onClose?: () => void;
  title?: string;
  initialCategory?: CategoryKey | 'all';
}

const CATEGORY_CONFIG = {
  style: { label: '风格', icon: Palette, color: 'bg-[var(--color-accent)]' },
  camera: { label: '镜头', icon: Camera, color: 'bg-[var(--color-info)]' },
  character: { label: '角色', icon: Users, color: 'bg-[var(--color-success)]' },
  scene: { label: '场景', icon: StudioAICoreIcon, color: 'bg-[var(--color-canvas-accent)]' },
  lighting: { label: '光影', icon: Sun, color: 'bg-[var(--color-canvas-accent)]' },
};

type CategoryKey = keyof typeof CATEGORY_CONFIG;

export function PromptLibrary({
  onApply,
  onClose,
  title = '提示词模板库',
  initialCategory = 'all',
}: PromptLibraryProps) {
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryKey | 'all'>(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<PromptTemplate | null>(null);
  const [previewPrompt, setPreviewPrompt] = useState('');
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    loadTemplates();
  }, []);

  const loadTemplates = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPromptTemplates();
      if (res.code === 0 && Array.isArray(res.data)) {
        const normalized = res.data.map((t: any) => ({
          id: t.id,
          name: t.name || '',
          description: t.description || '',
          category: t.category || 'style',
          template: t.template || '',
          tags: Array.isArray(t.tags) ? t.tags : [],
          isPublic: t.isPublic || false,
          isBuiltin: t.isBuiltin || false,
          userId: t.userId || undefined,
          createdAt: t.createdAt ? new Date(t.createdAt).getTime() : Date.now(),
        }));
        setTemplates(normalized);
      } else {
        setError(res.message || '加载模板列表失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载模板列表失败');
    } finally {
      setLoading(false);
    }
  };

  // 从模板中提取变量名
  const extractVariables = (template: string): string[] => {
    const matches = template.match(/\{([^}]+)\}/g) || [];
    return [...new Set(matches.map(m => m.slice(1, -1)))];
  };

  // 当选择模板时，初始化变量
  useEffect(() => {
    if (selectedTemplate) {
      const vars = extractVariables(selectedTemplate.template);
      const initialVars: Record<string, string> = {};
      vars.forEach(v => {
        initialVars[v] = '';
      });
      setVariables(initialVars);
      updatePreview(selectedTemplate.template, initialVars);
    }
  }, [selectedTemplate]);

  // 更新预览 prompt
  const updatePreview = (template: string, vars: Record<string, string>) => {
    let preview = template;
    Object.entries(vars).forEach(([key, value]) => {
      preview = preview.replace(new RegExp(`\\{${key}\\}`, 'g'), value || `{${key}}`);
    });
    setPreviewPrompt(preview);
  };

  const handleVariableChange = (key: string, value: string) => {
    const newVars = { ...variables, [key]: value };
    setVariables(newVars);
    if (selectedTemplate) {
      updatePreview(selectedTemplate.template, newVars);
    }
  };

  const handleApply = () => {
    if (previewPrompt) {
      onApply?.(previewPrompt, selectedTemplate ?? undefined);
      onClose?.();
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(previewPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 过滤模板
  const filteredTemplates = templates.filter(t => {
    const matchesCategory = activeCategory === 'all' || t.category === activeCategory;
    const matchesSearch = !searchQuery ||
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.tags.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="h-full flex flex-col bg-[var(--color-bg-primary)]">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-[var(--color-border-default)]">
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
          <StudioAICoreIcon size={20} className="text-[var(--color-accent)]" />
          {title}
        </h2>
        {onClose && (
          <button
            onClick={onClose}
            className="p-1 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]"
          >
            <X className="w-5 h-5 text-[var(--color-text-tertiary)]" />
          </button>
        )}
      </div>

      {error && (
        <div className="mx-4 mt-4 rounded-[var(--r-sm)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-muted)] p-3 text-[var(--color-danger)]">
          {error}
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Template List */}
        <div className="w-1/2 border-r border-[var(--color-border-default)] flex flex-col">
          {/* Search */}
          <div className="p-3 border-b border-[var(--color-border-default)]">
            <div className="ui-search-field">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--color-text-tertiary)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="搜索模板..."
                className="w-full pl-9 pr-3 py-2 text-[var(--color-text-primary)] text-base"
              />
            </div>
          </div>

          {/* Category Tabs */}
          <div className="flex gap-1 p-2 border-b border-[var(--color-border-default)] overflow-x-auto">
            <button
              onClick={() => setActiveCategory('all')}
              className={`px-3 py-1.5 rounded-[var(--r-sm)] text-base font-medium whitespace-nowrap ${
                activeCategory === 'all'
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                  : 'bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
              }`}
            >
              全部
            </button>
            {Object.entries(CATEGORY_CONFIG).map(([key, config]) => {
              const Icon = config.icon;
              return (
                <button
                  key={key}
                  onClick={() => setActiveCategory(key as CategoryKey)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-base font-medium whitespace-nowrap ${
                    activeCategory === key
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'
                      : 'bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {config.label}
                </button>
              );
            })}
          </div>

          {/* Template List */}
          <div className="flex-1 overflow-y-auto p-3">
            {loading && templates.length === 0 ? (
              <div className="flex items-center justify-center h-32 text-[var(--color-text-tertiary)]">
                加载中...
              </div>
            ) : filteredTemplates.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-[var(--color-text-tertiary)]">
                <StudioAICoreIcon size={48} className="mb-2 opacity-50" />
                <p>暂无模板</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredTemplates.map(template => (
                  <div
                    key={template.id}
                    onClick={() => setSelectedTemplate(template)}
                    className={`p-3 rounded-[var(--r-sm)] border cursor-pointer transition-all ${
                      selectedTemplate?.id === template.id
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent-muted)]'
                        : 'border-[var(--color-border-default)] hover:border-[var(--color-accent)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-medium text-[var(--color-text-primary)] truncate">
                            {template.name}
                          </h3>
                          {template.isBuiltin && (
                            <span className="px-1.5 py-0.5 text-xs bg-[var(--color-accent-muted)] text-[var(--color-text-secondary)] rounded-[var(--r-sm)]">
                              内置
                            </span>
                          )}
                        </div>
                        {template.description && (
                          <p className="text-base text-[var(--color-text-tertiary)] mt-0.5 line-clamp-2">
                            {template.description}
                          </p>
                        )}
                      </div>
                      {CATEGORY_CONFIG[template.category as CategoryKey] && (
                        <span className={`shrink-0 px-2 py-0.5 text-xs text-[var(--color-on-solid)] rounded-[var(--r-sm)] ${CATEGORY_CONFIG[template.category as CategoryKey].color}`}>
                          {CATEGORY_CONFIG[template.category as CategoryKey].label}
                        </span>
                      )}
                    </div>
                    {template.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {template.tags.slice(0, 4).map((tag, idx) => (
                          <span
                            key={idx}
                            className="text-xs px-1.5 py-0.5 bg-[var(--color-bg-secondary)] text-[var(--color-text-tertiary)] rounded-[var(--r-sm)]"
                          >
                            {tag}
                          </span>
                        ))}
                        {template.tags.length > 4 && (
                          <span className="text-xs text-[var(--color-text-tertiary)]">+{template.tags.length - 4}</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Panel - Preview & Variables */}
        <div className="w-1/2 flex flex-col">
          {selectedTemplate ? (
            <>
              {/* Template Info */}
              <div className="p-4 border-b border-[var(--color-border-default)]">
                <h3 className="font-semibold text-[var(--color-text-primary)] text-lg">
                  {selectedTemplate.name}
                </h3>
                {selectedTemplate.description && (
                  <p className="text-base text-[var(--color-text-tertiary)] mt-1">
                    {selectedTemplate.description}
                  </p>
                )}
              </div>

              {/* Variables Input */}
              {Object.keys(variables).length > 0 && (
                <div className="p-4 border-b border-[var(--color-border-default)]">
                  <h4 className="text-base font-medium text-[var(--color-text-secondary)] mb-3">
                    填写变量
                  </h4>
                  <div className="space-y-3">
                    {Object.keys(variables).map(varName => (
                      <div key={varName}>
                        <label className="block text-base text-[var(--color-text-tertiary)] mb-1">
                          {varName}
                        </label>
                        <input
                          type="text"
                          value={variables[varName]}
                          onChange={e => handleVariableChange(varName, e.target.value)}
                          placeholder={`输入${varName}`}
                          className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)] text-base"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview */}
              <div className="flex-1 p-4 overflow-y-auto">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-base font-medium text-[var(--color-text-secondary)]">
                    预览 Prompt
                  </h4>
                  <button
                    onClick={handleCopy}
                    className="flex items-center gap-1 px-2 py-1 text-base text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]"
                  >
                    {copied ? (
                      <>
                        <Check className="w-4 h-4 text-[var(--color-success)]" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        复制
                      </>
                    )}
                  </button>
                </div>
                <div className="p-4 bg-[var(--color-bg-secondary)] rounded-[var(--r-sm)] min-h-[120px]">
                  <p className="text-base text-[var(--color-text-secondary)] whitespace-pre-wrap">
                    {previewPrompt || selectedTemplate.template}
                  </p>
                </div>
              </div>

              {/* Apply Button */}
              <div className="p-4 border-t border-[var(--color-border-default)]">
                <button
                  onClick={handleApply}
                  className="w-full px-4 py-2.5 bg-[var(--color-accent)] text-[var(--color-accent-contrast)] rounded-[var(--r-sm)] hover:bg-[var(--color-accent-hover)] font-medium flex items-center justify-center gap-2"
                >
                  <StudioAICoreIcon size={16} />
                  应用到输入框
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-[var(--color-text-tertiary)]">
              <div className="text-center">
                <StudioAICoreIcon size={48} className="mx-auto mb-3 opacity-50" />
                <p>选择一个模板开始</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default PromptLibrary;
