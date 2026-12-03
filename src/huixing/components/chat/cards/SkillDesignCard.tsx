import React, { useEffect, useState } from 'react';
import { Check, Eye, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import CardShell from './CardShell';
import { StudioAICoreIcon } from '../../icons/WorkspaceIcons';

// ── Types ──

export interface SkillDesignStep {
  id: string;
  label: string;
  done: boolean;
}

export interface SkillDesignResult {
  name: string;
  description: string;
  category: string;
  tags: string[];
  userGuide: string;
  behaviorGuide: string;
  promptOverrides: Record<string, string>;
}

export interface SkillDesignCardData {
  status: 'editing' | 'designing' | 'ready' | 'created';
  /** 当前设计步骤 */
  currentStep: '定位' | '引导' | '提示词' | '确认';
  /** 用户输入 */
  idea?: string;
  genre?: string;
  style?: string;
  targetUser?: string;
  /** 设计方案 */
  design?: SkillDesignResult;
  skillId?: string;
  skill_id?: string;
}

interface SkillDesignCardProps {
  cardId?: string;
  data: SkillDesignCardData;
  onGenerate: (idea: string, genre: string, style: string) => void;
  onCreate: (design: SkillDesignResult) => void;
  onRegenerate: () => void;
  onPreview: (skillId: string, title?: string) => void;
}

// ── Steps ──

const STEPS = ['定位', '引导', '提示词', '确认'];

// ── Component ──

const SkillDesignCard: React.FC<SkillDesignCardProps> = ({
  data, onGenerate, onCreate, onRegenerate, onPreview,
}) => {
  const [idea, setIdea] = useState(data.idea || '');
  const [genre, setGenre] = useState(data.genre || '');
  const [style, setStyle] = useState(data.style || '');
  const [currentStep, setCurrentStep] = useState(data.currentStep || '定位');
  const [design, setDesign] = useState<SkillDesignResult | null>(data.design || null);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState(data.status || 'editing');

  useEffect(() => {
    setIdea(data.idea || '');
    setGenre(data.genre || '');
    setStyle(data.style || '');
    setCurrentStep(data.currentStep || '定位');
    setDesign(data.design || null);
    setStatus(data.status || 'editing');
  }, [data]);

  // 题材选项
  const genreOptions = [
    '甜宠言情', '悬疑推理', '玄幻仙侠', '都市职场',
    '古风权谋', '科幻末世', '搞笑喜剧', '恐怖惊悚',
    '热血战斗', '文艺抒情', '校园青春', '民国谍战',
    '神话史诗', '萌宠治愈', '美食人文', '游戏实况',
    '知识科普', '情感治愈', '乡村田园', '西方奇幻',
    '其他',
  ];

  // 风格选项
  const styleOptions = [
    '专业严谨', '温暖治愈', '冷峻暗黑', '幽默风趣',
    '诗意文艺', '热血燃向', '悬疑烧脑', '轻松明快',
    '华丽精致', '简约写实',
  ];

  const handleGenerate = () => {
    if (!idea.trim()) return;
    setStatus('designing');
    onGenerate(idea, genre, style);
  };

  const handleCreate = () => {
    if (!design) return;
    setStatus('created');
    onCreate(design);
  };

  const toggleKey = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const getStatusBadge = () => {
    const base: React.CSSProperties = {
      fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)',
      fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0,
    };
    switch (status) {
      case 'designing':
        return <span style={{ ...base, background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}>设计中</span>;
      case 'ready':
        return <span style={{ ...base, background: 'var(--color-success-muted)', color: 'var(--color-success)' }}>方案就绪</span>;
      case 'created':
        return <span style={{ ...base, background: 'var(--color-success-muted)', color: 'var(--color-success)' }}>已创建</span>;
      default:
        return <span style={{ ...base, background: 'var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}>编辑中</span>;
    }
  };

  // ── Prompt key 中文名 ──
  const PROMPT_LABELS: Record<string, string> = {
    outline_gen_system: '细纲生成·系统提示',
    outline_gen_user: '细纲生成·用户提示',
    outline_to_novel_system: '细纲转小说·系统提示',
    outline_to_novel_user: '细纲转小说·用户提示',
    script_gen_system: '小说转剧本·系统提示',
    script_gen_user: '小说转剧本·用户提示',
    storyboard_plan_system: '分镜规划·系统提示',
    style_card: '风格卡生成',
    character_card: '角色卡生成',
    scene_card: '场景卡生成',
    item_card: '道具卡生成',
    image_gen: '画面生成提示词',
    narration_variant: '旁白风格',
    narration_user: '旁白改写提示',
  };

  const PROMPT_CATEGORIES: Record<string, string[]> = {
    '剧本阶段': ['outline_gen_system', 'outline_gen_user', 'outline_to_novel_system', 'outline_to_novel_user', 'script_gen_system', 'script_gen_user'],
    '分镜视觉': ['storyboard_plan_system', 'style_card', 'character_card', 'scene_card', 'item_card', 'image_gen'],
    '旁白配音': ['narration_variant', 'narration_user'],
  };

  return (
    <CardShell
      title="技能设计师"
      subtitle="设计你的专属AI创作技能"
      icon={<StudioAICoreIcon size={16} />}
      statusBadge={getStatusBadge()}
    >
      {/* 步骤指示器 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) 0 var(--spacing-3) 0' }}>
        {STEPS.map((s, i) => (
          <React.Fragment key={s}>
            <span style={{
              fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)',
              background: s === currentStep ? 'var(--color-accent)' : 'var(--color-border-subtle)',
              color: s === currentStep ? 'var(--color-bg-primary)' : 'var(--color-text-tertiary)',
              fontWeight: s === currentStep ? 600 : 400,
            }}>
              {s}
            </span>
            {i < STEPS.length - 1 && (
              <ArrowRight size={12} style={{ color: 'var(--color-text-tertiary)' }} />
            )}
          </React.Fragment>
        ))}
      </div>

      {/* 第一步：定位 */}
      {status === 'editing' && (
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-3)', lineHeight: 1.6 }}>
            模式定义 · 主题 · 风格 · 规则
          </div>

          <div style={{ marginBottom: 'var(--spacing-3)' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-1)' }}>想法/灵感描述 *</div>
            <textarea
              style={{
                width: '100%', minHeight: 70, boxSizing: 'border-box',
                background: 'var(--color-workspace-input)', border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--r-sm)', color: 'var(--color-text-primary)', fontSize: 'var(--text-base)',
                lineHeight: 1.5, padding: 'var(--spacing-2)', resize: 'vertical',
                fontFamily: 'inherit', outline: 'none',
              }}
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="题材 / 风格 / 规则"
            />
          </div>

          <div style={{ marginBottom: 'var(--spacing-3)' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-1)' }}>题材类型</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-1)' }}>
              {genreOptions.map((g) => (
                <button
                  key={g}
                  onClick={() => setGenre(g === genre ? '' : g)}
                  style={{
                    padding: '3px var(--spacing-3)', borderRadius: 'var(--r-lg)', border: '1px solid',
                    borderColor: g === genre ? 'var(--color-accent)' : 'var(--color-border-default)',
                    background: g === genre ? 'var(--color-accent)' : 'transparent',
                    color: g === genre ? 'var(--color-bg-primary)' : 'var(--color-text-secondary)',
                    fontSize: 'var(--text-xs)', cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s',
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 'var(--spacing-4)' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 'var(--spacing-1)' }}>风格调性</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-1)' }}>
              {styleOptions.map((s) => (
                <button
                  key={s}
                  onClick={() => setStyle(s === style ? '' : s)}
                  style={{
                    padding: '3px var(--spacing-3)', borderRadius: 'var(--r-lg)', border: '1px solid',
                    borderColor: s === style ? 'var(--color-accent)' : 'var(--color-border-default)',
                    background: s === style ? 'var(--color-accent)' : 'transparent',
                    color: s === style ? 'var(--color-bg-primary)' : 'var(--color-text-secondary)',
                    fontSize: 'var(--text-xs)', cursor: 'pointer', fontWeight: 500, transition: 'all 0.15s',
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleGenerate}
            disabled={!idea.trim()}
            style={{
              display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-4)',
              borderRadius: 'var(--r-sm)', border: 'none', width: '100%', justifyContent: 'center',
              background: idea.trim() ? 'var(--color-accent)' : 'var(--color-border-subtle)',
              color: idea.trim() ? 'var(--color-bg-primary)' : 'var(--color-text-tertiary)',
              fontSize: 'var(--text-base)', cursor: idea.trim() ? 'pointer' : 'default', fontWeight: 600,
            }}
          >
            <StudioAICoreIcon size={14} />
            开始设计技能方案
          </button>
        </div>
      )}

      {/* 设计师/方案就绪 */}
      {(status === 'designing' || status === 'ready') && design && (
        <div>
          <div style={{
            padding: 'var(--spacing-3)', borderRadius: 'var(--r-sm)', background: 'var(--color-accent-muted)',
            border: '1px solid var(--color-border-subtle)', marginBottom: 'var(--spacing-3)',
          }}>
            <div style={{ fontWeight: 600, fontSize: 'var(--text-base)', color: 'var(--color-text-primary)', marginBottom: 2 }}>
              {design.name}
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
              {design.description}
            </div>
            <div style={{ display: 'flex', gap: 'var(--spacing-1)', marginTop: 'var(--spacing-2)' }}>
              <span style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', color: 'var(--color-text-tertiary)' }}>
                {design.category}
              </span>
              {design.tags.map(t => (
                <span key={t} style={{ fontSize: 'var(--text-xs)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)', color: 'var(--color-text-tertiary)' }}>
                  {t}
                </span>
              ))}
            </div>
          </div>

          {/* user_guide 预览 */}
          <div style={{ marginBottom: 'var(--spacing-3)' }}>
            <div
              style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', cursor: 'pointer', fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', padding: 'var(--spacing-2) 0' }}
              onClick={() => toggleKey('userGuide')}
            >
              {expandedKeys.has('userGuide') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              创作引导（user_guide）
            </div>
            {expandedKeys.has('userGuide') && (
              <div style={{
                fontSize: 'var(--text-xs)', lineHeight: 1.6, color: 'var(--color-text-secondary)',
                whiteSpace: 'pre-wrap', padding: 'var(--spacing-2)', borderRadius: 'var(--r-sm)',
                background: 'var(--color-accent-muted)', maxHeight: 200, overflowY: 'auto',
              }}>
                {design.userGuide}
              </div>
            )}
          </div>

          {/* prompt_overrides 按分类展示 */}
          <div style={{ marginBottom: 'var(--spacing-3)' }}>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-2)' }}>
              全链路提示词覆盖方案（14个覆盖点）
            </div>
            {Object.entries(PROMPT_CATEGORIES).map(([catName, keys]) => (
              <div key={catName} style={{ marginBottom: 'var(--spacing-2)' }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', marginBottom: 3 }}>{catName}</div>
                {keys.map(k => {
                  const val = design.promptOverrides[k];
                  if (!val) return null;
                  return (
                    <div key={k} style={{ marginBottom: 2 }}>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)', cursor: 'pointer', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', padding: '3px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-border-subtle)' }}
                        onClick={() => toggleKey(k)}
                      >
                        {expandedKeys.has(k) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        {PROMPT_LABELS[k] || k}
                      </div>
                      {expandedKeys.has(k) && (
                        <div style={{
                          fontSize: 'var(--text-xs)', lineHeight: 1.5, color: 'var(--color-text-tertiary)',
                          whiteSpace: 'pre-wrap', padding: 'var(--spacing-1) var(--spacing-2)',
                        }}>
                          {val}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {status === 'ready' && (
            <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
              <button
                onClick={handleCreate}
                style={{
                  flex: 1, display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--r-sm)', border: 'none', justifyContent: 'center',
                  background: 'var(--color-accent)', color: 'var(--color-accent-contrast)',
                  fontSize: 'var(--text-base)', cursor: 'pointer', fontWeight: 600,
                }}
              >
                <Check size={14} />
                创建此技能
              </button>
              <button
                onClick={onRegenerate}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-4)', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
                  background: 'transparent', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', cursor: 'pointer', fontWeight: 500,
                }}
              >
                重新设计
              </button>
            </div>
          )}
        </div>
      )}

      {/* 设计中骨架 */}
      {status === 'designing' && !design && (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-6) 0', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)' }}>
          <div style={{ marginBottom: 'var(--spacing-2)' }}>模式设计中</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--spacing-1)' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-accent)', animation: 'bounce 0.6s infinite' }} />
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-accent)', animation: 'bounce 0.6s infinite 0.2s' }} />
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--color-accent)', animation: 'bounce 0.6s infinite 0.4s' }} />
          </div>
        </div>
      )}

      {/* 已创建 */}
      {status === 'created' && (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-4) 0', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)' }}>
          <div style={{ fontSize: 'var(--text-2xl)', marginBottom: 'var(--spacing-2)' }}>✅</div>
          <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 'var(--spacing-1)' }}>
            创作模式 · 已创建
          </div>
          <div style={{ fontSize: 'var(--text-xs)', lineHeight: 1.5 }}>
            {design?.name}
          </div>
          {(data.skillId || data.skill_id) && (
            <button
              type="button"
              onClick={() => onPreview(String(data.skillId || data.skill_id), design?.name)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 'var(--spacing-2)',
                marginTop: 'var(--spacing-3)',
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
          )}
        </div>
      )}
    </CardShell>
  );
};

export default SkillDesignCard;
