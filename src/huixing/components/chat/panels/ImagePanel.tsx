import React, { useEffect, useMemo, useState } from 'react';
import { Image, RefreshCw, Check, X, Loader2, Palette, Search, FileText, Link2 } from 'lucide-react';
import api, { resolveMediaUrl } from '../../../api/client';
import { getStylePreviewUrl } from '../../../lib/stylePreview';
import type { StyleKnowledge } from '../../../types';
import PreviewHeaderPortal from './PreviewHeaderPortal';

export interface GalleryReference {
  id?: string;
  assetId?: string;
  resourceId?: string;
  name: string;
  url?: string;
  kind?: string;
  prompt?: string;
  status?: string;
}

export interface GalleryImage {
  id: string;
  shotNo: number;
  url: string;
  description?: string;
  prompt?: string;
  references?: GalleryReference[];
  duration?: string;
  status: 'generating' | 'ready' | 'confirmed';
  shotId?: string;
  chapterId?: string;
}

export interface ImagePanelProps {
  images: GalleryImage[];
  totalShots?: number;
  title?: string;
  previewHeaderTarget?: Element | null;
  disabled?: boolean;
  onRegenerateImage?: (imageId: string) => void;
  onRegenerateAll?: () => void;
  onConfirmImage?: (imageId: string) => void;
  onConfirmAll?: () => void;
  onGenerateMore?: () => void;
  activeStyle?: {
    id: string;
    name: string;
    previewImageUrl?: string;
  };
  onUseStyle?: (style: StyleKnowledge) => void | Promise<unknown>;
  onClearStyle?: () => void | Promise<unknown>;
}

const ImagePanel: React.FC<ImagePanelProps> = ({
  images,
  title,
  previewHeaderTarget,
  disabled = false,
  onRegenerateImage,
  onRegenerateAll,
  onConfirmImage,
  onConfirmAll,
  onGenerateMore,
  activeStyle,
  onUseStyle,
  onClearStyle,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'shots' | 'styles'>('shots');
  const [styles, setStyles] = useState<StyleKnowledge[]>([]);
  const [stylesLoading, setStylesLoading] = useState(false);
  const [stylesLoaded, setStylesLoaded] = useState(false);
  const [stylesError, setStylesError] = useState<string | null>(null);
  const [styleQuery, setStyleQuery] = useState('');
  const [styleCategory, setStyleCategory] = useState('all');
  const [applyingStyleId, setApplyingStyleId] = useState<string | null>(null);
  const safeImages = Array.isArray(images) ? images : [];
  const readyImages = safeImages.filter((i) => i.url);
  const hasContent = safeImages.length > 0;
  const styleCategories = useMemo(
    () => ['all', ...Array.from(new Set(styles.map((style) => style.category).filter(Boolean)))],
    [styles],
  );
  const filteredStyles = useMemo(() => {
    const query = styleQuery.trim().toLowerCase();
    return styles.filter((style) => {
      if (styleCategory !== 'all' && style.category !== styleCategory) return false;
      if (!query) return true;
      return [style.name, style.description, ...(Array.isArray(style.tags) ? style.tags : [])]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(query));
    });
  }, [styleCategory, styleQuery, styles]);

  useEffect(() => {
    if (activeTab !== 'styles' || stylesLoaded) return;
    let cancelled = false;
    const loadStyles = async () => {
      setStylesLoading(true);
      setStylesError(null);
      try {
        // 旧库（legacy）已下线，画风列表统一读手写风格库 manual。
        const response = await api.listStyleKnowledge({
          limit: 1000,
          libraryNamespace: 'manual',
        });
        if (cancelled) return;
        if (response.code !== 0 || !Array.isArray(response.data)) {
          setStylesError(response.message || '加载公开画风失败');
          return;
        }
        setStyles(response.data.filter((style) => style.is_public === true));
        setStylesLoaded(true);
      } catch (error) {
        if (!cancelled) {
          setStylesError(error instanceof Error ? error.message : '加载公开画风失败');
        }
      } finally {
        if (!cancelled) setStylesLoading(false);
      }
    };
    void loadStyles();
    return () => {
      cancelled = true;
    };
  }, [activeTab, stylesLoaded]);

  const handleUseStyle = async (style: StyleKnowledge) => {
    if (!onUseStyle || disabled || applyingStyleId) return;
    setApplyingStyleId(style.id);
    try {
      await onUseStyle(style);
    } finally {
      setApplyingStyleId(null);
    }
  };

  return (
    <div className="image-preview-panel">
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-panel-header-stack">
          <div className="preview-panel-inline-header">
            <span className="preview-panel-inline-title">
              {title || '图库'}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="图库分类"
            className="preview-panel-inline-tabs"
          >
            {[
              { key: 'shots' as const, label: '分镜图', icon: <Image size={14} /> },
              { key: 'styles' as const, label: '画风', icon: <Palette size={14} /> },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
          <div className="preview-panel-header-actions">
            {onRegenerateAll && hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={onRegenerateAll} disabled={disabled} aria-label="全部重新生成" title="全部重新生成">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />}
              </button>
            )}
            {onConfirmAll && hasContent && (
              <button type="button" className="preview-panel-header-icon" onClick={onConfirmAll} disabled={disabled} aria-label="全部确认" title="全部确认">
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Check size={14} />}
              </button>
            )}
            {onGenerateMore && (
              <button type="button" className="preview-panel-header-icon" onClick={onGenerateMore} disabled={disabled} aria-label="继续生成画面" title={readyImages.length === 0 ? '开始生成画面' : '继续生成'}>
                {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Image size={14} />}
              </button>
            )}
          </div>
        </div>
      </PreviewHeaderPortal>

      {activeTab === 'shots' && !hasContent && (
        <div className="image-preview-panel__empty">
          <p>暂无生成的画面</p>
          {onGenerateMore && (
            <button className="image-preview-panel__action image-preview-panel__action--primary" onClick={onGenerateMore} disabled={disabled}>
              {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Image size={14} />} 开始生成画面
            </button>
          )}
        </div>
      )}

      {activeTab === 'shots' && hasContent && (
        <div className="image-preview-panel__shot-list">
          {safeImages.map((img) => {
            const references = Array.isArray(img.references) ? img.references : [];
            const prompt = img.prompt?.trim() || img.description?.trim() || '当前镜头暂无提示词';
            const statusLabel = img.status === 'generating'
              ? '生成中'
              : img.status === 'confirmed'
                ? '已确认'
                : img.url
                  ? '待确认'
                  : prompt !== '当前镜头暂无提示词' || references.length > 0
                    ? '已准备'
                    : '待生成';

            return (
              <article key={img.id} className="image-preview-panel__shot">
                <button
                  type="button"
                  className="image-preview-panel__shot-media"
                  disabled={!img.url}
                  onClick={() => img.url && setPreviewUrl(img.url)}
                  aria-label={img.url ? `预览镜头 ${img.shotNo}` : `镜头 ${img.shotNo} 待生成`}
                >
                  {img.url ? (
                    <img src={img.url} alt={img.description || `镜头 ${img.shotNo}`} />
                  ) : (
                    <span className="image-preview-panel__shot-empty">
                      {img.status === 'generating' ? <Loader2 size={20} style={spinStyle(true)} /> : <Image size={20} />}
                      {img.status === 'generating' ? '生成中' : '待生成'}
                    </span>
                  )}
                  <span className="image-preview-panel__shot-number">#{img.shotNo}</span>
                  {img.status === 'confirmed' && (
                    <span className="image-preview-panel__shot-confirmed"><Check size={12} /> </span>
                  )}
                </button>

                <div className="image-preview-panel__shot-details">
                  <div className="image-preview-panel__shot-heading">
                    {img.duration && <span className="image-preview-panel__shot-duration">{img.duration}</span>}
                    <span className={`image-preview-panel__shot-status image-preview-panel__shot-status--${img.status}`}>
                      {statusLabel}
                    </span>
                  </div>

                  <div className="image-preview-panel__shot-section">
                    <div className="image-preview-panel__shot-label"><FileText size={12} />提示词</div>
                    <div className="image-preview-panel__shot-prompt" title={prompt}>{prompt}</div>
                  </div>

                  <div className="image-preview-panel__shot-section image-preview-panel__shot-section--references">
                    <div className="image-preview-panel__shot-label">
                      <Link2 size={12} />引用
                    </div>
                    {references.length > 0 ? (
                      <div className="image-preview-panel__shot-references">
                        {references.map((reference, index) => (
                          <span key={reference.id || reference.assetId || reference.url || `${reference.name}-${index}`} className="image-preview-panel__reference" title={reference.name}>
                            {reference.url ? (
                              <img src={reference.url} alt="" />
                            ) : (
                              <span><Image size={12} aria-label="引用素材未生成预览" /></span>
                            )}
                            <b>{reference.name || `引用 ${index + 1}`}</b>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="image-preview-panel__shot-no-reference">未添加引用</span>
                    )}
                  </div>

                  <div className="image-preview-panel__shot-actions">
                    {onRegenerateImage && img.status !== 'generating' && (
                      <button
                        type="button"
                        className="image-preview-panel__shot-action"
                        onClick={() => onRegenerateImage(img.id)}
                        disabled={disabled}
                      >
                        <RefreshCw size={12} />{img.url ? '重新生成' : (prompt !== '当前镜头暂无提示词' || references.length > 0 ? '物化图片' : '生成画面')}
                      </button>
                    )}
                    {onConfirmImage && img.status !== 'generating' && (
                      <button
                        type="button"
                        className="image-preview-panel__shot-action image-preview-panel__shot-action--primary"
                        onClick={() => onConfirmImage(img.id)}
                        disabled={disabled || !img.url}
                      >
                        <Check size={12} />确认
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeTab === 'styles' && (
        <div className="image-preview-panel__styles">
          {activeStyle && (
            <div className="image-preview-panel__active-style">
              {activeStyle.previewImageUrl ? (
                <img
                  src={resolveMediaUrl(activeStyle.previewImageUrl)}
                  alt=""
                />
              ) : (
                <Palette size={16} />
              )}
              <strong>{activeStyle.name}</strong>
              {onClearStyle && (
                <button
                  type="button"
                  onClick={() => void onClearStyle()}
                  disabled={disabled}
                >
                  清除
                </button>
              )}
            </div>
          )}
          <div className="image-preview-panel__style-filters">
            <div className="ui-search-field image-preview-panel__style-search">
              <Search
                size={14}
              />
              <input
                value={styleQuery}
                onChange={(event) => setStyleQuery(event.target.value)}
                placeholder="搜索公开画风"
                aria-label="搜索公开画风"
              />
            </div>
          </div>
          {styleCategories.length > 1 && (
            <div className="image-preview-panel__style-categories">
              {styleCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setStyleCategory(category)}
                  className={styleCategory === category ? 'is-selected' : undefined}
                >
                  {category === 'all' ? '全部' : category}
                </button>
              ))}
            </div>
          )}

          {stylesLoading && (
            <div className="image-preview-panel__state">
              <Loader2 size={14} style={spinStyle(true)} /> 正在加载公开画风
            </div>
          )}
          {!stylesLoading && stylesError && (
            <div className="image-preview-panel__state image-preview-panel__state--error">
              {stylesError}
            </div>
          )}
          {!stylesLoading && !stylesError && filteredStyles.length === 0 && (
            <div className="image-preview-panel__state">
              <Palette size={24} />
              <div>{styles.length === 0 ? '暂无公开画风' : '没有匹配的画风'}</div>
            </div>
          )}
          {!stylesLoading && !stylesError && filteredStyles.length > 0 && (
            <div className="image-preview-panel__styles-grid">
              {filteredStyles.map((style) => (
                <article key={style.id} className="image-preview-panel__style">
                  {getStylePreviewUrl(style) ? (
                    <img
                      src={resolveMediaUrl(getStylePreviewUrl(style))}
                      alt={style.name}
                    />
                  ) : (
                    <div className="image-preview-panel__style-placeholder">
                      <Palette size={20} />
                    </div>
                  )}
                  <div className="image-preview-panel__style-content">
                    <strong>{style.name}</strong>
                    <p>
                      {style.description || '统一画面语言与视觉气质'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleUseStyle(style)}
                      disabled={disabled || Boolean(applyingStyleId)}
                      className="image-preview-panel__style-action"
                    >
                      {applyingStyleId === style.id ? <Loader2 size={14} style={spinStyle(true)} /> : <Palette size={14} />}
                      {applyingStyleId === style.id
                        ? '正在应用'
                        : activeStyle?.id === style.id
                          ? '已选用'
                          : '使用此画风'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {previewUrl && (
        <div
          className="image-preview-panel__lightbox"
          onClick={() => setPreviewUrl(null)}
        >
          <button className="image-preview-panel__lightbox-close" onClick={() => setPreviewUrl(null)} aria-label="关闭图片预览">
            <X size={24} />
          </button>
          <img src={previewUrl} alt="" />
        </div>
      )}
    </div>
  );
};

// ── Helpers ──────────────────────────────────────────────────────────
function spinStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { animation: 'spin 1s linear infinite' };
}

export default ImagePanel;
