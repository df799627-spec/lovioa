/**
 * 设定抽卡（常驻功能，不绑定项目）
 *
 * 结构：九宫格类别入口 → 点进单类别 → 单卡抽取（背面卡背 → 翻牌 → 内容卡）
 * 喜欢 → 收藏（落库）；不喜欢 → 换一张。收藏夹页签回看。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Heart,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import api, { type GachaCard } from '../../api/client';
import { resolveMediaUrl } from '../../api/client';
import { useToast } from '../Toast';

interface GachaCategory {
  key: string;
  label: string;
  hint: string;
}

/** 每个类别一个主题色（hue，用于霓虹描边与徽章），按类别语义分配。 */
const CATEGORY_META: Record<string, { hue: number; icon: string; label: string; hint: string }> = {
  golden_finger: { hue: 45, icon: '金', label: '金手指', hint: '主角独有的成长外挂或奇遇机制，新颖、有代价、能驱动剧情' },
  title: { hue: 200, icon: '名', label: '书名', hint: '有记忆点的书名，能暗示题材和爽点' },
  cover: { hue: 320, icon: '封', label: '封面', hint: '封面视觉概念，可一键生成封面图' },
  character: { hue: 170, icon: '人', label: '人物设定', hint: '身份、性格、欲望、缺陷、成长弧线' },
  worldview: { hue: 260, icon: '界', label: '世界观', hint: '世界运行的核心规则，自洽且能制造冲突' },
  cultivation: { hue: 285, icon: '境', label: '境界体系', hint: '修炼等级体系，命名有韵味，升级有瓶颈' },
  technique: { hue: 15, icon: '功', label: '功法神通', hint: '有画面感的功法神通，含来历、威力、代价' },
  artifact: { hue: 100, icon: '物', label: '奇物', hint: '有来历和禁忌的奇物法宝，能推动剧情' },
  conflict: { hue: 0, icon: '冲', label: '核心冲突', hint: '跨书可复用的核心矛盾结构' },
};

const DEFAULT_CATEGORIES: GachaCategory[] = Object.entries(CATEGORY_META).map(([key, meta]) => ({
  key,
  label: meta.label,
  hint: meta.hint,
}));

type ViewMode = 'grid' | 'category' | 'favorites';

function hueColor(hue: number, alpha = 1): string {
  return alpha >= 1 ? `hsl(${hue} 90% 62%)` : `hsl(${hue} 90% 62% / ${alpha})`;
}

interface SettingGachaViewProps {
  /** 沉浸模式下传入：点击右上角关闭回到主界面 */
  onClose?: () => void;
}

export default function SettingGachaView({ onClose }: SettingGachaViewProps = {}) {
  const [mode, setMode] = useState<ViewMode>('grid');
  const [activeCategory, setActiveCategory] = useState<GachaCategory | null>(null);
  // 类别是固定九个，元数据前端持有；后端 categories 接口仅用于对齐 label/hint。
  const [categories, setCategories] = useState<GachaCategory[]>(DEFAULT_CATEGORIES);

  useEffect(() => {
    let cancelled = false;
    api.gachaCategories().then((res) => {
      if (cancelled || res.code !== 0 || !Array.isArray(res.data?.categories)) return;
      const remote = res.data.categories.filter((item) => CATEGORY_META[item.key]);
      if (remote.length > 0) setCategories(remote);
    }).catch(() => { /* 用前端默认类别，九宫格不空 */ });
    return () => { cancelled = true; };
  }, []);

  const meta = useCallback((key: string) => CATEGORY_META[key] || { hue: 220, icon: key.slice(0, 1), label: key, hint: '' }, []);

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', position: 'relative' }}>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="退出设定抽取"
          title="退出设定抽取"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 34,
            height: 34,
            display: 'grid',
            placeItems: 'center',
            border: '1px solid var(--color-border-default)',
            borderRadius: 'var(--r-full)',
            background: 'var(--color-bg-secondary)',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            zIndex: 10,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--color-text-primary)';
            e.currentTarget.style.borderColor = 'var(--color-border-strong)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--color-text-secondary)';
            e.currentTarget.style.borderColor = 'var(--color-border-default)';
          }}
        >
          <X size={18} />
        </button>
      )}
      {mode === 'grid' && (
        <GachaGrid
          categories={categories}
          meta={meta}
          onOpen={(category) => {
            setActiveCategory(category);
            setMode('category');
          }}
          onOpenFavorites={() => setMode('favorites')}
        />
      )}
      {mode === 'category' && activeCategory && (
        <GachaDrawStage
          category={activeCategory}
          meta={meta}
          onBack={() => {
            setMode('grid');
            setActiveCategory(null);
          }}
        />
      )}
      {mode === 'favorites' && (
        <GachaFavorites
          meta={meta}
          onBack={() => setMode('grid')}
        />
      )}
    </div>
  );
}

// ── 九宫格类别入口 ──────────────────────────────────────────────────

function GachaGrid({
  categories,
  meta,
  onOpen,
  onOpenFavorites,
}: {
  categories: GachaCategory[];
  meta: (key: string) => { hue: number; icon: string };
  onOpen: (category: GachaCategory) => void;
  onOpenFavorites: () => void;
}) {
  const [favoriteCounts, setFavoriteCounts] = useState<Record<string, number>>({});
  const [totalFavorites, setTotalFavorites] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.gachaListCards({ favoriteOnly: true, limit: 200 }).then((res) => {
      if (cancelled || res.code !== 0 || !Array.isArray(res.data)) return;
      const counts: Record<string, number> = {};
      for (const card of res.data) {
        counts[card.category] = (counts[card.category] || 0) + 1;
      }
      setFavoriteCounts(counts);
      setTotalFavorites(res.data.length);
    }).catch(() => { /* 收藏计数失败不阻塞九宫格 */ });
    return () => { cancelled = true; };
  }, []);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 'var(--spacing-6)' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
            <Sparkles size={22} style={{ color: 'var(--color-accent)' }} />
            灵感抽卡
          </h1>
          <p style={{ margin: 'var(--spacing-2) 0 0', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)' }}>
            九类设定，单类单抽。抽到喜欢的点收藏，攒成你自己的灵感库。
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenFavorites}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)',
            border: '1px solid var(--color-border-default)', borderRadius: 'var(--r-full)',
            background: 'var(--color-bg-secondary)', color: 'var(--color-text-primary)',
            padding: 'var(--spacing-2) var(--spacing-4)', cursor: 'pointer', font: 'inherit',
          }}
        >
          <Heart size={16} style={{ color: 'var(--color-danger)' }} />
          我的收藏{totalFavorites > 0 ? ` (${totalFavorites})` : ''}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 'var(--spacing-4)' }}>
        {categories.map((category) => {
          const { hue, icon } = meta(category.key);
          const favCount = favoriteCounts[category.key] || 0;
          return (
            <button
              key={category.key}
              type="button"
              onClick={() => onOpen(category)}
              style={{
                textAlign: 'left',
                position: 'relative',
                border: `1px solid ${hueColor(hue, 0.35)}`,
                borderRadius: 'var(--r-lg)',
                padding: 'var(--spacing-5)',
                background: 'var(--color-bg-secondary)',
                cursor: 'pointer',
                overflow: 'hidden',
                minHeight: 128,
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--spacing-2)',
                font: 'inherit',
                transition: 'transform var(--duration-fast) var(--ease-standard), border-color var(--duration-fast)',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = hueColor(hue, 0.8); e.currentTarget.style.transform = 'translateY(-2px)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = hueColor(hue, 0.35); e.currentTarget.style.transform = 'none'; }}
            >
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute', right: -6, bottom: -14,
                  fontSize: 72, fontWeight: 800, lineHeight: 1,
                  color: hueColor(hue, 0.08), pointerEvents: 'none', userSelect: 'none',
                }}
              >
                {icon}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
                <span
                  style={{
                    width: 34, height: 34, borderRadius: 'var(--r-md)',
                    display: 'grid', placeItems: 'center',
                    background: hueColor(hue, 0.16), border: `1px solid ${hueColor(hue, 0.45)}`,
                    color: hueColor(hue), fontWeight: 700, fontSize: 'var(--text-lg)',
                  }}
                >
                  {icon}
                </span>
                <strong style={{ fontSize: 'var(--text-lg)', color: 'var(--color-text-primary)' }}>
                  {category.label || category.key}
                </strong>
              </span>
              {category.hint && (
                <span style={{
                  color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', lineHeight: 1.55,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {category.hint}
                </span>
              )}
              {favCount > 0 && (
                <span style={{ marginTop: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4, color: hueColor(hue), fontSize: 'var(--text-xs)' }}>
                  <Heart size={12} fill="currentColor" /> 已收藏 {favCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── 单类别抽卡舞台 ──────────────────────────────────────────────────

type DrawPhase = 'idle' | 'drawing' | 'reveal' | 'error';

function GachaDrawStage({
  category,
  meta,
  onBack,
}: {
  category: GachaCategory;
  meta: (key: string) => { hue: number; icon: string };
  onBack: () => void;
}) {
  const { hue } = meta(category.key);
  const toast = useToast();
  const [phase, setPhase] = useState<DrawPhase>('idle');
  const [card, setCard] = useState<GachaCard | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const flipTimer = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => { if (flipTimer.current) window.clearTimeout(flipTimer.current); }, []);

  const draw = useCallback(async () => {
    if (phase === 'drawing') return;
    setPhase('drawing');
    setCard(null);
    setFlipped(false);
    try {
      const res = await api.gachaDraw(category.key);
      if (res.code !== 0 || !res.data) {
        throw new Error(res.message || '抽取失败');
      }
      setCard(res.data);
      // 先让卡背流光转一会儿，再翻牌，保证“抽”的仪式感。
      flipTimer.current = window.setTimeout(() => {
        setFlipped(true);
        setPhase('reveal');
      }, 700);
    } catch (error) {
      setPhase('error');
      toast.error(error instanceof Error ? error.message : '抽取失败，请重试');
    }
  }, [category.key, phase]);

  const toggleFavorite = useCallback(async () => {
    if (!card) return;
    const next = !card.favorite;
    setCard((current) => (current ? { ...current, favorite: next } : current));
    try {
      const res = await api.gachaFavorite(card.id, next);
      if (res.code !== 0 || !res.data) throw new Error(res.message || '操作失败');
      setCard(res.data);
      toast.success(next ? '已收藏' : '已取消收藏');
    } catch (error) {
      setCard((current) => (current ? { ...current, favorite: !next } : current));
      toast.error(error instanceof Error ? error.message : '操作失败');
    }
  }, [card]);

  const generateImage = useCallback(async () => {
    if (!card || imageLoading) return;
    setImageLoading(true);
    try {
      const res = await api.gachaCardImage(card.id);
      if (res.code !== 0 || !res.data) throw new Error(res.message || '生成失败');
      setCard(res.data);
      toast.success('封面已生成');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '封面生成失败');
    } finally {
      setImageLoading(false);
    }
  }, [card, imageLoading]);

  const reset = useCallback(() => {
    setCard(null);
    setFlipped(false);
    setPhase('idle');
  }, []);

  return (
    <div ref={stageRef}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-6)' }}>
        <button
          type="button"
          onClick={onBack}
          aria-label="返回类别"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            border: 'none', background: 'transparent', color: 'var(--color-text-secondary)',
            cursor: 'pointer', padding: 'var(--spacing-1)', font: 'inherit', borderRadius: 'var(--r-sm)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
        >
          <ChevronLeft size={18} /> 全部类别
        </button>
        <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          <span style={{ color: hueColor(hue) }}>{meta(category.key).icon}</span>
          {category.label || category.key}
        </h2>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--spacing-6)', padding: 'var(--spacing-8) 0' }}>
        {/* 卡片舞台：背面卡背 → 翻转 → 内容卡 */}
        <div style={{ perspective: 1200, width: 'min(420px, 90vw)', minHeight: 460 }}>
          <div
            style={{
              position: 'relative', width: '100%', minHeight: 460,
              transformStyle: 'preserve-3d',
              transform: flipped ? 'rotateY(0deg)' : 'rotateY(0deg)',
              transition: 'transform 600ms var(--ease-emphasized)',
            }}
          >
            {!flipped ? (
              /* 卡背 */
              <button
                type="button"
                onClick={phase === 'drawing' ? undefined : draw}
                disabled={phase === 'drawing'}
                aria-label={phase === 'drawing' ? '抽取中' : `抽取一张${category.label || ''}设定卡`}
                style={{
                  position: 'absolute', inset: 0,
                  borderRadius: 'var(--r-xl)',
                  border: `1px solid ${hueColor(hue, 0.5)}`,
                  background: 'var(--color-bg-secondary)',
                  cursor: phase === 'drawing' ? 'wait' : 'pointer',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 'var(--spacing-4)', font: 'inherit', overflow: 'hidden',
                  boxShadow: 'var(--shadow-md)',
                }}
              >
                {phase === 'drawing' && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute', inset: '-60%',
                      background: 'transparent',
                    }}
                  />
                )}
                <span
                  style={{
                    width: 72, height: 72, borderRadius: 'var(--r-full)',
                    display: 'grid', placeItems: 'center',
                    border: `1px solid ${hueColor(hue, 0.55)}`,
                    background: hueColor(hue, 0.12),
                    color: hueColor(hue), fontSize: 30, fontWeight: 800,
                    position: 'relative',
                  }}
                >
                  {meta(category.key).icon}
                </span>
                <strong style={{ fontSize: 'var(--text-lg)', color: 'var(--color-text-primary)', position: 'relative' }}>
                  {phase === 'drawing' ? '命运洗牌中…' : (phase === 'error' ? '抽取失败，点击重试' : `点击抽取「${category.label || category.key}」`)}
                </strong>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', position: 'relative' }}>
                  {phase === 'drawing' ? '正在构思一个全新的设定' : '每次都是独一无二的随机设定'}
                </span>
              </button>
            ) : (
              /* 内容卡 */
              <GachaFaceUpCard
                card={card}
                hue={hue}
                onFavorite={toggleFavorite}
                onGenerateImage={generateImage}
                imageLoading={imageLoading}
              />
            )}
          </div>
        </div>

        {phase === 'reveal' && card && (
          <button
            type="button"
            onClick={reset}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)',
              border: `1px solid ${hueColor(hue, 0.5)}`, borderRadius: 'var(--r-full)',
              background: 'transparent', color: hueColor(hue),
              padding: 'var(--spacing-3) var(--spacing-6)', cursor: 'pointer',
              font: 'inherit', fontSize: 'var(--text-base)', fontWeight: 600,
            }}
          >
            <RefreshCw size={15} /> 不满意？再抽一张
          </button>
        )}
      </div>
    </div>
  );
}

// ── 翻开后的卡面 ────────────────────────────────────────────────────

function GachaFaceUpCard({
  card,
  hue,
  onFavorite,
  onGenerateImage,
  imageLoading,
}: {
  card: GachaCard | null;
  hue: number;
  onFavorite: () => void;
  onGenerateImage: () => void;
  imageLoading: boolean;
}) {
  if (!card) {
    return (
      <div style={{
        position: 'absolute', inset: 0, borderRadius: 'var(--r-xl)',
        border: '1px solid var(--color-border-subtle)', background: 'var(--color-bg-secondary)',
        display: 'grid', placeItems: 'center', color: 'var(--color-text-tertiary)',
      }}>
        正在翻开…
      </div>
    );
  }
  const contentEntries = Object.entries(card.content || {}).filter(([, v]) => String(v || '').trim());
  const isCover = card.category === 'cover';
  return (
    <div
      style={{
        position: 'absolute', inset: 0,
        borderRadius: 'var(--r-xl)',
        border: `1px solid ${hueColor(hue, 0.55)}`,
        background: 'var(--color-bg-primary)',
        boxShadow: 'var(--shadow-md)',
        padding: 'var(--spacing-6)',
        display: 'flex', flexDirection: 'column', gap: 'var(--spacing-3)',
        overflow: 'hidden',
      }}
    >
      {/* 类别徽章 + 收藏 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span
          style={{
            fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em',
            color: hueColor(hue), border: `1px solid ${hueColor(hue, 0.4)}`,
            borderRadius: 'var(--r-full)', padding: '2px 10px',
            background: hueColor(hue, 0.1),
          }}
        >
          {card.categoryLabel || card.category}
        </span>
        <button
          type="button"
          onClick={onFavorite}
          aria-label={card.favorite ? '取消收藏' : '收藏这张卡'}
          aria-pressed={card.favorite}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            border: 'none', background: 'transparent', cursor: 'pointer',
            color: card.favorite ? 'var(--color-danger)' : 'var(--color-text-tertiary)',
            padding: 'var(--spacing-1)', borderRadius: 'var(--r-sm)', font: 'inherit',
          }}
        >
          <Heart size={18} fill={card.favorite ? 'currentColor' : 'none'} />
          {card.favorite ? '已收藏' : '收藏'}
        </button>
      </div>

      {/* 名称 + 概括 */}
      <div>
        <h3 style={{ margin: 0, fontSize: 'var(--text-2xl)', lineHeight: 'var(--line-height-tight)', color: 'var(--color-text-primary)' }}>
          {card.name}
        </h3>
        {card.summary && (
          <p style={{ margin: 'var(--spacing-2) 0 0', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6 }}>
            {card.summary}
          </p>
        )}
      </div>

      {/* 封面图（仅封面卡） */}
      {isCover && (
        <div style={{ borderRadius: 'var(--r-md)', overflow: 'hidden', border: '1px solid var(--color-border-subtle)', background: 'var(--color-bg-secondary)', minHeight: 120, display: 'grid', placeItems: 'center' }}>
          {card.imageUrl ? (
            <img
              src={resolveMediaUrl(card.imageUrl)}
              alt={`${card.name} 封面图`}
              style={{ width: '100%', display: 'block' }}
            />
          ) : (
            <button
              type="button"
              onClick={onGenerateImage}
              disabled={imageLoading}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 'var(--spacing-2)',
                border: `1px dashed ${hueColor(hue, 0.5)}`, borderRadius: 'var(--r-md)',
                background: 'transparent', color: hueColor(hue), cursor: imageLoading ? 'wait' : 'pointer',
                padding: 'var(--spacing-4) var(--spacing-6)', font: 'inherit',
              }}
            >
              <ImageIcon size={16} />
              {imageLoading ? '正在绘制封面…（约 1-2 分钟）' : '用这张概念生成封面图'}
            </button>
          )}
        </div>
      )}

      {/* 维度化内容 */}
      {contentEntries.length > 0 && (
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
          {contentEntries.map(([key, value]) => (
            <div key={key} style={{ paddingLeft: 'var(--spacing-3)', borderLeft: `2px solid ${hueColor(hue, 0.45)}` }}>
              <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: hueColor(hue), fontWeight: 600 }}>{key}</span>
              <span style={{ display: 'block', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {String(value)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 标签 */}
      {(card.tags?.length ?? 0) > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-1)' }}>
          {card.tags.map((tag) => (
            <span key={tag} style={{
              fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)',
              background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-full)',
              padding: '2px 8px',
            }}>
              #{tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ── 收藏夹 ──────────────────────────────────────────────────────────

function GachaFavorites({
  meta,
  onBack,
}: {
  meta: (key: string) => { hue: number; icon: string };
  onBack: () => void;
}) {
  const toast = useToast();
  const [cards, setCards] = useState<GachaCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.gachaListCards({ favoriteOnly: true, limit: 200 });
      if (res.code === 0 && Array.isArray(res.data)) setCards(res.data);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const unfavorite = useCallback(async (card: GachaCard) => {
    setCards((current) => current.filter((item) => item.id !== card.id));
    try {
      await api.gachaFavorite(card.id, false);
    } catch {
      toast.error('取消收藏失败');
      void load();
    }
  }, [load]);

  const remove = useCallback(async (card: GachaCard) => {
    setCards((current) => current.filter((item) => item.id !== card.id));
    try {
      await api.gachaDeleteCard(card.id);
    } catch {
      toast.error('删除失败');
      void load();
    }
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<string, GachaCard[]>();
    for (const card of cards) {
      const list = map.get(card.category) || [];
      list.push(card);
      map.set(card.category, list);
    }
    return map;
  }, [cards]);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-6)' }}>
        <button
          type="button"
          onClick={onBack}
          aria-label="返回类别"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            border: 'none', background: 'transparent', color: 'var(--color-text-secondary)',
            cursor: 'pointer', padding: 'var(--spacing-1)', font: 'inherit', borderRadius: 'var(--r-sm)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--color-text-primary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
        >
          <ChevronLeft size={18} /> 全部类别
        </button>
        <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', color: 'var(--color-text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)' }}>
          <Heart size={20} fill="currentColor" style={{ color: 'var(--color-danger)' }} />
          我的收藏
        </h2>
      </div>

      {loading && <p style={{ color: 'var(--color-text-tertiary)' }}>加载中…</p>}

      {loaded && cards.length === 0 && (
        <div style={{
          textAlign: 'center', padding: 'var(--spacing-16) 0',
          color: 'var(--color-text-tertiary)',
        }}>
          <Heart size={32} style={{ margin: '0 auto var(--spacing-4)', opacity: 0.4 }} />
          <p style={{ margin: 0 }}>还没有收藏的设定卡。</p>
          <button
            type="button"
            onClick={onBack}
            style={{
              marginTop: 'var(--spacing-4)', border: 'none', borderRadius: 'var(--r-full)',
              background: 'var(--color-accent)', color: 'var(--color-accent-contrast)',
              padding: 'var(--spacing-2) var(--spacing-5)', cursor: 'pointer', font: 'inherit', fontWeight: 600,
            }}
          >
            去抽一张
          </button>
        </div>
      )}

      {[...grouped.entries()].map(([categoryKey, list]) => {
        const { hue } = meta(categoryKey);
        return (
          <section key={categoryKey} style={{ marginBottom: 'var(--spacing-8)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-lg)', color: hueColor(hue), marginBottom: 'var(--spacing-3)' }}>
              {meta(categoryKey).icon} {list[0]?.categoryLabel || categoryKey}
              <span style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-xs)', fontWeight: 400 }}>{list.length} 张</span>
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 'var(--spacing-3)' }}>
              {list.map((card) => (
                <div
                  key={card.id}
                  style={{
                    border: `1px solid ${hueColor(hue, 0.35)}`,
                    borderRadius: 'var(--r-lg)',
                    padding: 'var(--spacing-4)',
                    background: 'var(--color-bg-secondary)',
                    display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--spacing-2)' }}>
                    <strong style={{ color: 'var(--color-text-primary)', fontSize: 'var(--text-base)' }}>{card.name}</strong>
                    <span style={{ display: 'inline-flex', gap: 2, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => unfavorite(card)}
                        aria-label={`取消收藏「${card.name}」`}
                        title="取消收藏"
                        style={iconBtnStyle}
                      >
                        <Heart size={14} fill="currentColor" style={{ color: 'var(--color-danger)' }} />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(card)}
                        aria-label={`删除「${card.name}」`}
                        title="删除"
                        style={iconBtnStyle}
                      >
                        <Trash2 size={14} style={{ color: 'var(--color-text-tertiary)' }} />
                      </button>
                    </span>
                  </div>
                  {card.summary && (
                    <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', lineHeight: 1.55 }}>
                      {card.summary}
                    </p>
                  )}
                  {(card.tags?.length ?? 0) > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 'auto' }}>
                      {card.tags.slice(0, 4).map((tag) => (
                        <span key={tag} style={{ fontSize: 11, color: hueColor(hue), background: hueColor(hue, 0.1), borderRadius: 'var(--r-full)', padding: '1px 7px' }}>
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const iconBtnStyle: React.CSSProperties = {
  border: 'none', background: 'transparent', cursor: 'pointer',
  padding: 4, borderRadius: 'var(--r-sm)', display: 'inline-flex',
};
