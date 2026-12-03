import { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  Palette,
  Search,
  Star,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { api as lovioaApi } from '../../../services/api';
import {
  loadFavoriteStyleIds,
  saveFavoriteStyleIds,
  toggleFavoriteStyleId,
} from '../../lib/styleFavorites';
import { getStylePreviewUrl } from '../../lib/stylePreview';
import type { StyleKnowledge } from '../../types';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface StyleLibraryProps {
  projectId?: string;
  scope?: 'project' | 'node';
  initialStyleId?: string;
  onApply?: (
    prompt: string,
    style?: {
      id: string;
      name: string;
      previewImageUrl?: string | null;
      styleLock?: string;
      styleLockHash?: string;
    },
  ) => void | Promise<void>;
  onClose?: () => void;
  title?: string;
}

// 收藏分类使用独立的哨兵值，避免与真实 category 字段冲突。
const FAVORITES_CATEGORY = '__favorites__';

const CATEGORY_LABELS: Record<string, string> = {
  animation: '动画',
  '3d': '三维',
  painting: '绘画',
  graphic: '平面',
  cinema: '电影',
  genre: '题材',
  material: '材质',
  digital: '数字',
  culture: '文化',
  mixed: '混合',
  film: '电影',
  brand: '品牌',
  custom: '自定义',
};

// 风格库命名空间：新库为纯人工手写风格，旧库（legacy/generated）已下线。
const STYLE_LIBRARY_NAMESPACE = 'manual' as const;

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('、');
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${asText(item)}`)
      .filter(Boolean)
      .join('；');
  }
  return '';
}

function buildStylePrompt(style: StyleKnowledge): string {
  const visual = style.visual || {};
  const parts = [
    style.name,
    asText(visual.summary),
    asText(visual.line),
    asText(visual.shape),
    asText(visual.texture),
    asText(visual.palette),
    asText(visual.motifs),
    asText(style.cinematography),
    asText(style.animation),
    style.negative_rules.length > 0 ? `负面约束：${style.negative_rules.join('、')}` : '',
  ];
  return parts.filter(Boolean).join('，');
}

function normalizeLovioaStyle(style: any): StyleKnowledge {
  return {
    ...style,
    business_types: style.business_types || style.businessTypes || [],
    negative_rules: style.negative_rules || style.negativeRules || [],
    prompt_blocks: style.prompt_blocks || style.promptBlocks || {},
    model_adapters: style.model_adapters || style.modelAdapters || {},
    quality_score: style.quality_score ?? style.qualityScore ?? null,
    is_public: style.is_public ?? style.isPublic ?? true,
    library_namespace: style.library_namespace || style.libraryNamespace || 'manual',
    preview_image_url: style.preview_image_url || style.previewImageUrl || null,
  } as StyleKnowledge;
}

export default function StyleLibrary({
  // projectId 仍保留在 props 契约中（Workspace 会传入），当前版本不再用于 AI 生成。
  projectId: _projectId,
  scope = 'project',
  initialStyleId,
  onApply,
  onClose,
  title = '风格库',
}: StyleLibraryProps) {
  const [styles, setStyles] = useState<StyleKnowledge[]>([]);
  const [selectedStyle, setSelectedStyle] = useState<StyleKnowledge | null>(null);
  const [loading, setLoading] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteStyleIds());

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const toggleFavorite = (styleId: string) => {
    setFavoriteIds((current) => {
      const next = toggleFavoriteStyleId(current, styleId);
      saveFavoriteStyleIds(next);
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    const loadStyles = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await lovioaApi.getStyles({
          limit: 60,
          libraryNamespace: STYLE_LIBRARY_NAMESPACE,
        });
        if (cancelled) return;
        if (!Array.isArray(response?.styles)) {
          setError('加载画风库失败：接口没有返回画风列表。');
          return;
        }
        const loadedStyles = Array.from(
          new Map(response.styles.map((style) => {
            const normalized = normalizeLovioaStyle(style);
            return [normalized.id, normalized];
          })).values(),
        );
        setStyles(loadedStyles);
        setSelectedStyle(
          loadedStyles.find((style) => style.id === initialStyleId)
            || loadedStyles[0]
            || null,
        );
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : '加载画风库失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadStyles();
    return () => {
      cancelled = true;
    };
  }, [initialStyleId]);

  const categories = useMemo(
    () => [
      'all',
      FAVORITES_CATEGORY,
      ...Array.from(new Set(styles.map((style) => style.category).filter(Boolean))),
    ],
    [styles],
  );

  const filteredStyles = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return styles.filter((style) => {
      if (category === FAVORITES_CATEGORY && !favoriteSet.has(style.id)) return false;
      if (category !== 'all' && category !== FAVORITES_CATEGORY && style.category !== category) {
        return false;
      }
      if (!normalizedQuery) return true;
      return [style.name, style.description, ...style.tags]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [category, favoriteSet, query, styles]);

  const prompt = selectedStyle ? buildStylePrompt(selectedStyle) : '';

  const handleApply = async () => {
    if (!selectedStyle) return;
    setCompiling(true);
    const previewImageUrl = getStylePreviewUrl(selectedStyle);
    try {
      const adapter = selectedStyle.model_adapters?.default
        || (selectedStyle as any).modelAdapters?.default
        || {};
      const styleLock = String(adapter.style_lock || adapter.styleLock || prompt).trim();
      const compiledPrompt = [
        selectedStyle.name,
        adapter.positive,
        prompt,
      ].filter(Boolean).join('，');
      await onApply?.(compiledPrompt || prompt, {
        id: selectedStyle.id,
        name: selectedStyle.name,
        previewImageUrl,
        styleLock,
        styleLockHash: '',
      });
      onClose?.();
    } finally {
      setCompiling(false);
    }
  };

  return (
    <div className="canvas-style-library h-full flex flex-col bg-[var(--color-bg-primary)]">
      <header className="canvas-style-library__header flex items-center justify-between border-b border-[var(--color-border-default)] px-5 py-4">
        <div className="canvas-style-library__header-copy flex items-center gap-3">
          <div className="canvas-style-library__header-icon flex h-9 w-9 items-center justify-center rounded-[var(--r-md)] bg-[var(--color-accent-muted)] text-[var(--color-accent)]">
            <Palette className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{title}</h2>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              {scope === 'node' ? '当前节点专属风格 · ' : '项目全局风格 · '}
              {styles.length} 条
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onClose && (
            <button type="button" onClick={onClose} className="canvas-style-library__close rounded-[var(--r-sm)] p-2 hover:bg-[var(--color-bg-hover)]" aria-label="关闭画风库">
              <X className="h-5 w-5 text-[var(--color-text-tertiary)]" />
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="canvas-style-library__error mx-5 mt-4 rounded-[var(--r-md)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-muted)] px-4 py-3 text-base text-[var(--color-danger)]">
          {error}
        </div>
      )}

      <div className="canvas-style-library__body flex min-h-0 flex-1">
        <section className="canvas-style-library__catalog flex min-w-0 flex-col border-r border-[var(--color-border-default)]">
          <div className="canvas-style-library__filters space-y-3 border-b border-[var(--color-border-default)] p-4">
            <div className="canvas-style-library__search ui-search-field">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-tertiary)]" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索画风名称、描述或标签"
                className="w-full py-2.5 pl-9 pr-3 text-base text-[var(--color-text-primary)] outline-none"
              />
            </div>
            <div className="canvas-style-library__categories flex gap-1.5 overflow-x-auto pb-0.5">
              {categories.map((item) => (
                <button
                  type="button"
                  key={item}
                  onClick={() => setCategory(item)}
                  className={`canvas-style-library__category whitespace-nowrap rounded-[var(--r-full)] px-3 py-1.5 text-xs font-medium transition ${
                    category === item ? 'is-active' : ''
                  }`}
                >
                  {item === 'all'
                    ? '全部'
                    : item === FAVORITES_CATEGORY
                      ? `收藏${favoriteIds.length > 0 ? ` ${favoriteIds.length}` : ''}`
                      : CATEGORY_LABELS[item] || item}
                </button>
              ))}
            </div>
          </div>

          <div className="canvas-style-library__list min-h-0 flex-1 overflow-y-auto p-3">
            {loading ? (
              <div className="flex h-40 items-center justify-center gap-2 text-base text-[var(--color-text-tertiary)]">
                <Loader2 className="h-4 w-4 animate-spin" /> 正在加载画风库...
              </div>
            ) : filteredStyles.length === 0 ? (
              <div className="flex h-40 flex-col items-center justify-center text-center text-base text-[var(--color-text-tertiary)]">
                <Palette className="mb-2 h-10 w-10 opacity-40" />
                <p>{styles.length === 0 ? '暂无已发布风格' : '暂无匹配画风'}</p>
                {styles.length === 0 && (
                  <p className="mt-1 text-xs">生成并发布风格后显示</p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredStyles.map((style) => (
                  <div
                    key={style.id}
                    className={`canvas-style-library__card group flex w-full items-start gap-2 rounded-[var(--r-md)] border p-2.5 transition ${
                      selectedStyle?.id === style.id ? 'is-selected' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStyle(style)}
                      className="canvas-style-library__card-select flex min-w-0 flex-1 gap-3 text-left"
                    >
                      {getStylePreviewUrl(style) ? (
                        <img
                          src={resolveMediaUrl(getStylePreviewUrl(style))}
                          alt=""
                          className="canvas-style-library__card-preview h-14 w-14 shrink-0 rounded-[var(--r-sm)] object-cover"
                        />
                      ) : (
                        <div className="canvas-style-library__card-preview flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-bg-secondary)] text-[var(--color-text-tertiary)]">
                          <ImageIcon className="h-5 w-5" />
                        </div>
                      )}
                      <span className="canvas-style-library__card-copy min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <strong className="truncate text-base text-[var(--color-text-primary)]">{style.name}</strong>
                          <span className="shrink-0 rounded-[var(--r-sm)] bg-[var(--color-bg-secondary)] px-1.5 py-0.5 text-xs text-[var(--color-text-tertiary)]">
                            {CATEGORY_LABELS[style.category] || style.category}
                          </span>
                        </span>
                        <span className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--color-text-tertiary)]">
                          {style.description || asText(style.visual) || '暂无描述'}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(style.id)}
                      aria-label={favoriteSet.has(style.id) ? `取消收藏 ${style.name}` : `收藏 ${style.name}`}
                      aria-pressed={favoriteSet.has(style.id)}
                      title={favoriteSet.has(style.id) ? '取消收藏' : '收藏'}
                      className={`canvas-style-library__favorite mt-0.5 shrink-0 rounded-[var(--r-sm)] p-1 transition ${
                        favoriteSet.has(style.id)
                          ? 'text-[var(--color-accent)]'
                          : 'text-[var(--color-text-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--color-bg-hover)]'
                      }`}
                    >
                      <Star
                        className="h-4 w-4"
                        fill={favoriteSet.has(style.id) ? 'currentColor' : 'none'}
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="canvas-style-library__detail min-w-0 flex-1 overflow-y-auto">
          {selectedStyle ? (
            <div className="canvas-style-library__detail-inner p-5">
              {getStylePreviewUrl(selectedStyle) && (
                <img
                  src={resolveMediaUrl(getStylePreviewUrl(selectedStyle))}
                  alt={selectedStyle.name}
                  className="canvas-style-library__detail-hero mb-5 w-full rounded-[var(--r-md)] object-cover"
                />
              )}
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <div className="mb-2 flex items-center gap-2 text-xs text-[var(--color-text-tertiary)]">
                    <span className="rounded-[var(--r-full)] bg-[var(--color-accent-muted)] px-2 py-1 text-[var(--color-accent)]">
                      {CATEGORY_LABELS[selectedStyle.category] || selectedStyle.category}
                    </span>
                    <span>{selectedStyle.status === 'approved' ? '已审核' : '候选'}</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[var(--color-text-primary)]">{selectedStyle.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFavorite(selectedStyle.id)}
                  aria-pressed={favoriteSet.has(selectedStyle.id)}
                  title={favoriteSet.has(selectedStyle.id) ? '取消收藏' : '收藏该风格'}
                  className={`flex shrink-0 items-center gap-1 rounded-[var(--r-sm)] px-2.5 py-1.5 text-xs transition ${
                    favoriteSet.has(selectedStyle.id)
                      ? 'bg-[var(--color-accent-muted)] text-[var(--color-accent)]'
                      : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
                  }`}
                >
                  <Star
                    className="h-3.5 w-3.5"
                    fill={favoriteSet.has(selectedStyle.id) ? 'currentColor' : 'none'}
                  />
                  {favoriteSet.has(selectedStyle.id) ? '已收藏' : '收藏'}
                </button>
              </div>
              <p className="mb-5 text-base leading-6 text-[var(--color-text-secondary)]">
                {selectedStyle.description || '这套风格来自手写风格库，可用于统一画面语言、镜头与连续性。'}
              </p>

              <div className="mb-5 flex flex-wrap gap-1.5">
                {selectedStyle.tags.length > 0 && (
                  <p className="text-xs leading-5 text-[var(--color-text-tertiary)]">
                    标签：{selectedStyle.tags.slice(0, 12).join(' · ')}
                  </p>
                )}
              </div>

              <div className="canvas-style-library__facts grid gap-3 sm:grid-cols-2">
                {[
                  ['视觉语言', asText(selectedStyle.visual)],
                  ['镜头语言', asText(selectedStyle.cinematography)],
                  ['动画规则', asText(selectedStyle.animation)],
                  ['连续性', asText(selectedStyle.continuity)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-[var(--r-md)] border border-[var(--color-border-default)] bg-[var(--color-bg-secondary)] p-3">
                    <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
                      <FileText className="h-3.5 w-3.5 text-[var(--color-accent)]" /> {label}
                    </div>
                    <p className="line-clamp-5 text-xs leading-5 text-[var(--color-text-tertiary)]">{value || '暂无结构化字段'}</p>
                  </div>
                ))}
              </div>

              <div className="canvas-style-library__prompt mt-4 rounded-[var(--r-md)] bg-[var(--color-bg-secondary)] p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-[var(--color-text-secondary)]">
                  <span className="flex items-center gap-1.5"><StudioAICoreIcon size={14} className="text-[var(--color-accent)]" /> 应用预览</span>
                  <span className="text-[var(--color-text-tertiary)]">{prompt.length} 字</span>
                </div>
                <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-[var(--color-text-tertiary)]">{prompt}</p>
              </div>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-base text-[var(--color-text-tertiary)]">选择一套画风查看详情</div>
          )}
        </section>
      </div>

      <footer className="canvas-style-library__footer flex items-center justify-end gap-2 border-t border-[var(--color-border-default)] p-4">
        <button type="button" onClick={onClose} className="canvas-style-library__cancel rounded-[var(--r-md)] px-4 py-2 text-base text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]">取消</button>
        <button
          type="button"
          onClick={() => void handleApply()}
          disabled={!selectedStyle || compiling}
          className="canvas-style-library__apply flex items-center gap-2 rounded-[var(--r-md)] bg-[var(--color-accent)] px-4 py-2 text-base font-medium text-[var(--color-accent-contrast)] transition hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {compiling ? <Loader2 className="h-4 w-4 animate-spin" /> : <StudioAICoreIcon size={16} />}
          {scope === 'node' ? '应用到当前节点' : '锁定到当前项目'}
        </button>
      </footer>
    </div>
  );
}
