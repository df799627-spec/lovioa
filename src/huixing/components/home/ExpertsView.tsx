import { useEffect, useState, useCallback } from 'react';
import { Bot, X } from 'lucide-react';
import api from '../../api/client';
import type { Expert, ExpertSkill } from '../../types';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface ExpertsViewProps {
  onExpertSelect?: (expertId: string, skillIds?: string[]) => void;
}

export default function ExpertsView({ onExpertSelect }: ExpertsViewProps) {
  const [experts, setExperts] = useState<Expert[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTag, setActiveTag] = useState('全部');
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [detailExpert, setDetailExpert] = useState<Expert | null>(null);
  const [expertSkills, setExpertSkills] = useState<ExpertSkill[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);

  const loadExperts = useCallback(async (specialty?: string) => {
    setLoading(true);
    try {
      const res = await api.listExperts(specialty);
      if (res.data) {
        setExperts(res.data as Expert[]);
      }
    } catch (e) {
      console.error('Failed to load experts', e);
    }
    setLoading(false);
  }, []);

  const loadSpecialties = useCallback(async () => {
    try {
      const res = await api.listExpertSpecialties();
      if (res.data) {
        setSpecialties(res.data as string[]);
      }
    } catch (e) {
      console.error('Failed to load specialties', e);
    }
  }, []);

  useEffect(() => {
    loadExperts();
    loadSpecialties();
  }, [loadExperts, loadSpecialties]);

  const handleTagClick = (tag: string) => {
    setActiveTag(tag);
    if (tag === '全部') {
      loadExperts();
    } else {
      loadExperts(tag);
    }
  };

  const handleExpertClick = async (expert: Expert) => {
    setDetailExpert(expert);
    setSkillsLoading(true);
    try {
      const res = await api.listExpertSkills(expert.id);
      if (res.data) {
        setExpertSkills(res.data as ExpertSkill[]);
      } else {
        setExpertSkills([]);
      }
    } catch {
      setExpertSkills([]);
    }
    setSkillsLoading(false);
  };

  const handleActivate = (expert: Expert) => {
    const skillIds = expertSkills.map((s) => s.id);
    onExpertSelect?.(expert.id, skillIds);
    setDetailExpert(null);
  };

  const allTags = ['全部', ...specialties];

  return (
    <div className="home-experts-view home-surface-page" style={{ animation: 'fadeIn 0.3s' }}>
      {/* 标题区域 */}
      <div className="home-experts-header" style={{ marginBottom: 'var(--spacing-6)' }}>
        <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'bold', marginBottom: 'var(--spacing-2)' }}>
          AI 专家系统
        </h2>
      </div>

      <div
        className="home-experts-intro"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 'var(--spacing-3)',
          padding: 'var(--spacing-3) var(--spacing-4)',
          marginBottom: 'var(--spacing-6)',
          borderRadius: 'var(--r-lg)',
          background: 'var(--color-accent-muted)',
          border: '1px solid var(--color-accent-border)',
          color: 'var(--color-text-secondary)',
          fontSize: 'var(--text-base)',
          lineHeight: 1.6,
        }}
      >
        <Bot size={20} color="var(--color-accent)" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          专家是会参与当前项目对话与创作的 AI 配置。
        </span>
      </div>

      {/* 分类标签 */}
      <div
        className="home-experts-tags"
        style={{
          display: 'flex',
          gap: 'var(--spacing-2)',
          marginBottom: 'var(--spacing-6)',
          flexWrap: 'wrap',
        }}
      >
        {allTags.map((tag) => (
          <span
            key={tag}
            onClick={() => handleTagClick(tag)}
            style={{
              padding: 'var(--spacing-2) var(--spacing-4)',
              borderRadius: 'var(--r-xl)',
              fontSize: 'var(--text-base)',
              cursor: 'pointer',
              transition: 'all 0.2s',
              background:
                activeTag === tag
                  ? 'var(--color-accent-muted)'
                  : 'var(--color-accent-muted)',
              color: activeTag === tag ? 'var(--color-accent)' : 'var(--color-text-secondary)',
              border: `1px solid ${
                activeTag === tag ? 'var(--color-border-strong)' : 'var(--color-accent-muted)'
              }`,
            }}
          >
            {tag}
          </span>
        ))}
      </div>

      {/* AI 专家卡片网格 */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 'var(--spacing-16)', color: 'var(--color-text-secondary)' }}>
          加载中...
        </div>
      ) : (
        <div
          className="home-experts-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
            gap: 'var(--spacing-5)',
          }}
        >
          {experts.map((expert) => (
            <div
              className="home-expert-card"
              key={expert.id}
              onClick={() => handleExpertClick(expert)}
              style={{
                background: 'var(--color-bg-tertiary)',
                borderRadius: 'var(--r-xl)',
                overflow: 'hidden',
                cursor: 'pointer',
                transition: 'all 0.3s',
                border: '1px solid transparent',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--color-border-default)';
                e.currentTarget.style.transform = 'translateY(-4px)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'transparent';
                e.currentTarget.style.transform = 'none';
              }}
            >
              {/* 头部区域 */}
              <div
                className="home-expert-card__cover"
                style={{
                  height: 100,
                  background: 'var(--color-bg-tertiary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: '50%',
                    background: 'var(--color-accent-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 'var(--text-display)',
                    backdropFilter: 'blur(10px)',
                    border: '2px solid var(--color-accent-border)',
                  }}
                >
                  {expert.avatar}
                </div>
              </div>

              {/* 内容区域 */}
              <div className="home-expert-card__body" style={{ padding: 'var(--spacing-4)' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 'var(--spacing-2)',
                  }}
                >
                  <div>
                    <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 2 }}>
                      {expert.name}
                    </h3>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)' }}>
                      {expert.specialty}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      padding: 'var(--spacing-1) var(--spacing-2)',
                      borderRadius: 'var(--r-md)',
                      background: expert.available
                        ? 'var(--color-success-muted)'
                        : 'var(--color-danger-muted)',
                      color: expert.available ? 'var(--color-success)' : 'var(--color-danger)',
                    }}
                  >
                    {expert.available ? '可激活' : '暂不可用'}
                  </span>
                </div>

                <p
                  style={{
                    fontSize: 'var(--text-base)',
                    color: 'var(--color-text-secondary)',
                    lineHeight: 1.5,
                    marginBottom: 'var(--spacing-3)',
                  }}
                >
                  {expert.bio}
                </p>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-4)',
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                    <Bot size={14} />
                    {expert.is_builtin ? '内置 AI' : '自定义 AI'}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                    <StudioAICoreIcon size={14} />
                    {expert.project_count > 0 ? `${expert.project_count} 个项目已应用` : '可应用到项目'}
                  </span>
                </div>
              </div>
            </div>
          ))}

          {experts.length === 0 && (
            <div
              style={{
                gridColumn: '1/-1',
                textAlign: 'center',
                padding: 'var(--spacing-16)',
                color: 'var(--color-text-secondary)',
              }}
            >
              暂无专家数据
            </div>
          )}
        </div>
      )}

      {/* 详情弹窗 */}
      {detailExpert && (
        <div
          className="home-experts-modal-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'var(--color-bg-elevated)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onClick={() => setDetailExpert(null)}
        >
          <div
            className="home-experts-modal"
            style={{
              background: 'var(--color-bg-tertiary)',
              borderRadius: 'var(--r-xl)',
              padding: 'var(--spacing-6)',
              maxWidth: 500,
              width: '90%',
              maxHeight: '80vh',
              overflow: 'auto',
              border: '1px solid var(--color-accent-muted)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* AI 专家头部 */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 'var(--spacing-4)',
                marginBottom: 'var(--spacing-5)',
              }}
            >
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: '50%',
                  background: 'var(--color-bg-tertiary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 'var(--text-display)',
                  flexShrink: 0,
                }}
              >
                {detailExpert.avatar}
              </div>
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                  }}
                >
                  <div>
                    <h3 style={{ fontSize: 'var(--text-xl)', fontWeight: 700, marginBottom: 'var(--spacing-1)' }}>
                      {detailExpert.name}
                    </h3>
                    <span
                      style={{
                        fontSize: 'var(--text-base)',
                        color: 'var(--color-accent)',
                        background: 'var(--color-accent-muted)',
                        padding: '2px var(--spacing-3)',
                        borderRadius: 'var(--r-lg)',
                      }}
                    >
                      {detailExpert.specialty}
                    </span>
                  </div>
                  <button
                    onClick={() => setDetailExpert(null)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-text-secondary)',
                      cursor: 'pointer',
                      padding: 'var(--spacing-1)',
                    }}
                  >
                    <X size={20} />
                  </button>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-4)',
                    marginTop: 'var(--spacing-3)',
                    fontSize: 'var(--text-base)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
                    <Bot size={14} />
                    {detailExpert.is_builtin ? '内置 AI 配置' : '自定义 AI 配置'}
                  </span>
                  <span>
                    {detailExpert.project_count > 0 ? `${detailExpert.project_count} 个项目已应用` : '尚未应用到项目'}
                  </span>
                </div>
              </div>
            </div>

            {/* AI 专家说明 */}
            <p
              style={{
                fontSize: 'var(--text-base)',
                color: 'var(--color-text-secondary)',
                lineHeight: 1.6,
                marginBottom: 'var(--spacing-5)',
                padding: 'var(--spacing-3)',
                background: 'var(--color-accent-muted)',
                borderRadius: 'var(--r-md)',
              }}
            >
              {detailExpert.bio}
            </p>

            {/* AI 专家工作方法 */}
            {detailExpert.guidance && (
              <div style={{ marginBottom: 'var(--spacing-5)' }}>
                <div style={{
                  fontSize: 'var(--text-base)',
                  fontWeight: 600,
                  color: 'var(--color-text-primary)',
                  marginBottom: 'var(--spacing-2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                }}>
                  <StudioAICoreIcon size={14} />
                  AI 专家工作方法
                </div>
                <div style={{
                  padding: 'var(--spacing-3)',
                  borderRadius: 'var(--r-md)',
                  background: 'var(--color-accent-muted)',
                  border: '1px solid var(--color-accent-muted)',
                }}>
                  <div style={{ fontSize: 'var(--text-xs)', lineHeight: 1.6, color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-3)' }}>
                    {detailExpert.guidance.mission}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
                    {(detailExpert.guidance.workflow || []).slice(0, 5).map((stage: any, index: number) => (
                      <div key={`${stage.stage}-${index}`} style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
                        <span style={{ color: 'var(--color-accent)', fontWeight: 700 }}>{index + 1}.</span>
                        <div>
                          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>{stage.stage}</div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                            {stage.deliverable} · {stage.exit_criteria}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 关联 Skill */}
            <div style={{ marginBottom: 'var(--spacing-5)' }}>
              <div
                style={{
                  fontSize: 'var(--text-base)',
                  fontWeight: 500,
                  color: 'var(--color-text-primary)',
                  marginBottom: 'var(--spacing-2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-2)',
                }}
              >
                <StudioAICoreIcon size={14} />
                推荐技能
              </div>
              {skillsLoading ? (
                <div style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', padding: 'var(--spacing-2)' }}>
                  加载中...
                </div>
              ) : expertSkills.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                    共 {expertSkills.length} 个 Skill，将按以下优先级联合激活
                  </div>
                  {expertSkills.map((skill) => (
                    <div
                      key={skill.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 'var(--spacing-3) var(--spacing-3)',
                        borderRadius: 'var(--r-md)',
                        background: 'var(--color-accent-muted)',
                        border: '1px solid var(--color-accent-muted)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 'var(--text-base)', fontWeight: 500 }}>
                          <span style={{ color: 'var(--color-accent)', marginRight: 'var(--spacing-2)' }}>
                            {expertSkills.indexOf(skill) + 1}.
                          </span>
                          {skill.name}
                        </div>
                        <div
                          style={{
                            fontSize: 'var(--text-xs)',
                            color: 'var(--color-text-secondary)',
                            marginTop: 2,
                          }}
                        >
                          {skill.description}
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          padding: '2px var(--spacing-2)',
                          borderRadius: 'var(--r-sm)',
                          background: 'var(--color-accent-muted)',
                          color: 'var(--color-accent)',
                        }}
                      >
                        {skill.override_count} 项覆盖
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-base)', padding: 'var(--spacing-2)' }}>
                  暂无关联技能
                </div>
              )}
            </div>

            {/* 激活按钮 */}
            <button
              onClick={() => handleActivate(detailExpert)}
              disabled={!detailExpert.available}
              style={{
                width: '100%',
                padding: 'var(--spacing-3) 0',
                borderRadius: 'var(--r-lg)',
                border: 'none',
                background: detailExpert.available
                  ? 'var(--color-accent)'
                  : 'var(--color-accent-muted)',
                color: detailExpert.available ? 'var(--color-accent)' : 'var(--color-text-muted)',
                fontSize: 'var(--text-base)',
                fontWeight: 500,
                cursor: detailExpert.available ? 'pointer' : 'not-allowed',
                transition: 'opacity 0.2s',
              }}
            >
              {detailExpert.available ? '激活到当前项目' : '暂不可用'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
