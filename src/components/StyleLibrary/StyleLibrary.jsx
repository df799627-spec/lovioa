import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Palette, Search, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { getStylePreviewUrl } from '../../huixing/lib/stylePreview';
import './StyleLibrary.css';

const PAGE_SIZE = 18;

const FILTERS = [
  { key: '', zh: '全部画风', en: 'All styles' },
  { key: 'animation', zh: '漫剧 / 动画', en: 'Animation' },
  { key: 'film', zh: '电影 / 影视', en: 'Film' },
  { key: 'brand', zh: '品牌 / 广告', en: 'Brand' },
  { key: 'manual', namespace: true, zh: '人工精选', en: 'Curated' },
  { key: 'source-catalog', namespace: true, zh: '来源目录', en: 'Source catalog' },
];

function labelFor(filter, language) {
  return language?.toLowerCase().startsWith('zh') ? filter.zh : filter.en;
}

function getStyleSummary(style) {
  return style.description || style.visual?.summary || style.promptBlocks?.manual_style_spec || '';
}

function getStyleTags(style) {
  const tags = [
    ...(Array.isArray(style.tags) ? style.tags : []),
    ...(Array.isArray(style.visual?.medium) ? style.visual.medium : []),
  ];
  return [...new Set(tags)].filter(Boolean).slice(0, 4);
}

function getPalette(style) {
  return Array.isArray(style.visual?.palette) ? style.visual.palette.slice(0, 4) : [];
}

function buildPrompt(style, language) {
  const lock = style.modelAdapters?.default?.style_lock
    || style.promptBlocks?.manual_style_spec
    || style.visual?.summary
    || style.description;
  const prefix = language?.toLowerCase().startsWith('zh')
    ? `请使用画风「${style.name}」。`
    : `Use the "${style.name}" visual style.`;
  return `${prefix} ${lock || ''}`.trim();
}

export default function StyleLibrary() {
  const { i18n } = useTranslation();
  const [activeFilter, setActiveFilter] = useState(FILTERS[0]);
  const [search, setSearch] = useState('');
  const [styles, setStyles] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadedQueryKey, setLoadedQueryKey] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const language = i18n.language;

  const queryParams = useMemo(() => ({
    ...(activeFilter.namespace
      ? { libraryNamespace: activeFilter.key }
      : activeFilter.key
        ? { category: activeFilter.key }
        : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  }), [activeFilter, search]);
  const queryKey = JSON.stringify(queryParams);
  const loading = loadedQueryKey !== queryKey;

  useEffect(() => {
    let cancelled = false;
    api.getStyles({ ...queryParams, limit: PAGE_SIZE, offset: 0 })
      .then(data => {
        if (cancelled) return;
        setStyles(Array.isArray(data?.styles) ? data.styles : []);
        setTotal(Number(data?.total) || 0);
        setHasMore(Boolean(data?.hasMore));
        setError('');
      })
      .catch(() => {
        if (cancelled) return;
        setStyles([]);
        setTotal(0);
        setHasMore(false);
        setError(language?.toLowerCase().startsWith('zh') ? '画风库暂时无法读取' : 'Style library is unavailable');
      })
      .finally(() => {
        if (!cancelled) setLoadedQueryKey(queryKey);
      });
    return () => { cancelled = true; };
  }, [language, queryKey, queryParams]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const data = await api.getStyles({ ...queryParams, limit: PAGE_SIZE, offset: styles.length });
      setStyles(current => [...current, ...(Array.isArray(data?.styles) ? data.styles : [])]);
      setHasMore(Boolean(data?.hasMore));
    } catch {
      setError(language?.toLowerCase().startsWith('zh') ? '更多画风加载失败' : 'Could not load more styles');
    } finally {
      setLoadingMore(false);
    }
  };

  const selectStyle = (style) => {
    window.dispatchEvent(new CustomEvent('__style_select__', {
      detail: { style, prompt: buildPrompt(style, language) },
    }));
  };

  const isZh = language?.toLowerCase().startsWith('zh');

  return (
    <section
      className="style-library"
      aria-label={isZh ? '视觉知识库' : 'Visual knowledge base'}
    >
      <div className="style-library__head">
        <div>
          <p className="style-library__eyebrow">
            <Palette size={14} />
            {isZh ? '视觉知识库' : 'Visual knowledge base'}
          </p>
        </div>
        <div className="style-library__count">
          <strong>{total.toLocaleString()}</strong>
          <span>{isZh ? '个可调用画风' : 'styles available'}</span>
        </div>
      </div>

      <div className="style-library__toolbar">
        <div className="style-library__filters" role="tablist" aria-label={isZh ? '画风分类' : 'Style categories'}>
          {FILTERS.map(filter => (
            <button
              key={`${filter.namespace ? 'namespace-' : 'category-'}${filter.key || 'all'}`}
              type="button"
              role="tab"
              aria-selected={activeFilter === filter}
              className={`style-library__filter ${activeFilter === filter ? 'is-active' : ''}`}
              onClick={() => setActiveFilter(filter)}
            >
              {labelFor(filter, language)}
            </button>
          ))}
        </div>
        <label className="style-library__search">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">{isZh ? '搜索画风' : 'Search styles'}</span>
          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={isZh ? '搜材质、色彩、镜头…' : 'Search material, color, camera...'}
          />
        </label>
      </div>

      {error && <p className="style-library__error" role="status">{error}</p>}

      {loading ? (
        <div className="style-library__grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => <div key={index} className="style-library__skeleton" />)}
        </div>
      ) : styles.length > 0 ? (
        <>
          <div className="style-library__grid">
            {styles.map((style, index) => {
              const palette = getPalette(style);
              const tags = getStyleTags(style);
              return (
                <motion.article
                  key={style.id || style.slug}
                  className="style-library__card"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(index, 8) * 0.025 }}
                >
                  <div className="style-library__card-top">
                    <span className={`style-library__source style-library__source--${style.libraryNamespace}`}>
                      {style.libraryNamespace === 'manual' ? (isZh ? '精选' : 'Curated') : (isZh ? '目录' : 'Catalog')}
                    </span>
                    <span className="style-library__category">{style.category}</span>
                  </div>
                  {getStylePreviewUrl(style) && (
                    <img
                      className="style-library__preview"
                      src={getStylePreviewUrl(style)}
                      alt={style.name}
                      loading="lazy"
                    />
                  )}
                  <h3>{style.name}</h3>
                  <p className="style-library__description">{getStyleSummary(style)}</p>
                  {palette.length > 0 && (
                    <div className="style-library__palette" aria-label={palette.join(', ')}>
                      {palette.map(color => <span key={color} title={color} />)}
                    </div>
                  )}
                  {tags.length > 0 && (
                    <div className="style-library__tags">
                      {tags.map(tag => <span key={tag}>{tag}</span>)}
                    </div>
                  )}
                  <button type="button" className="style-library__use" onClick={() => selectStyle(style)}>
                    <Sparkles size={15} />
                    {isZh ? '用这个画风' : 'Use this style'}
                  </button>
                </motion.article>
              );
            })}
          </div>
          {hasMore && (
            <button type="button" className="style-library__load-more" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? (isZh ? '正在加载…' : 'Loading...') : (isZh ? '加载更多画风' : 'Load more styles')}
              <ChevronDown size={15} />
            </button>
          )}
        </>
      ) : (
        <div className="style-library__empty">
          <Check size={18} />
          {isZh ? '这个分类暂时没有匹配的画风' : 'No styles match this filter'}
        </div>
      )}
    </section>
  );
}
