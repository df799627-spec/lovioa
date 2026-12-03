import { useState, useEffect } from 'react';
import { ArrowLeft, Edit3, Play, Download, Trash2, FileText, Target, CheckCircle2 } from 'lucide-react';
import type { Skill, SkillFile } from '../../types';
import { api } from '../../api/client';
import MarkdownContent from '../chat/MarkdownContent';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface SkillDetailViewProps {
  skill: Skill;
  onBack: () => void;
  onEdit: (skill: Skill) => void;
  onUse: (skill: Skill) => void;
  onExport: (skill: Skill) => void;
  onDelete: (id: string) => void;
  isOwn: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  custom: '自定义',
  style: '风格',
  genre: '题材',
  writing: '写作',
  director: '导演',
  default: '默认',
  workflow: '工作流',
};

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  } catch {
    return dateStr;
  }
}

function getSourceLabel(skill: Skill, isOwn: boolean): string {
  if (isOwn) return '我的';
  if (skill.is_builtin) return '官方';
  return '社区';
}

export default function SkillDetailView({
  skill,
  onBack,
  onEdit,
  onUse,
  onExport,
  onDelete,
  isOwn,
}: SkillDetailViewProps) {
  const [files, setFiles] = useState<SkillFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [showFiles, setShowFiles] = useState(false);

  useEffect(() => {
    const load = async () => {
      setFilesLoading(true);
      try {
        const res = await api.listSkillFiles(skill.id);
        if (res.data) setFiles(res.data as SkillFile[]);
      } catch (e) {
        console.error('Failed to load files', e);
      }
      setFilesLoading(false);
    };
    load();
  }, [skill.id]);

  return (
    <div className="home-skill-detail" style={{ animation: 'fadeIn 0.3s' }}>
      {/* 顶部导航栏 */}
      <div className="home-skill-detail__nav" style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 'var(--spacing-3)',
        marginBottom: 'var(--spacing-7)',
        paddingBottom: 'var(--spacing-5)',
        borderBottom: '1px solid var(--color-border-default)',
      }}>
        <button
          onClick={onBack}
          style={{
            display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
            background: 'none', border: 'none',
            color: 'var(--color-text-secondary)', cursor: 'pointer',
            fontSize: 'var(--text-base)', padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-md)',
          }}
          onMouseEnter={e => { e.currentTarget.style.background = 'var(--color-accent-muted)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
        >
          <ArrowLeft size={20} /> 返回列表
        </button>
        <div className="home-skill-detail__actions" style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}>
          {isOwn && (
            <button className="home-skill-detail__action" onClick={() => onEdit(skill)} style={actionBtn}>
              <Edit3 size={14} /> 编辑
            </button>
          )}
          <button className="home-skill-detail__action" onClick={() => onUse(skill)} style={{
            ...actionBtn, background: 'var(--color-accent)', color: 'var(--color-accent-contrast)', borderColor: 'transparent',
          }}>
            <Play size={14} /> 应用模式
          </button>
          <button className="home-skill-detail__action" onClick={() => onExport(skill)} style={actionBtn}>
            <Download size={14} /> 导出
          </button>
          {isOwn && (
            <button className="home-skill-detail__action" onClick={() => onDelete(skill.id)} style={{ ...actionBtn, color: 'var(--color-danger)' }}>
              <Trash2 size={14} /> 删除
            </button>
          )}
        </div>
      </div>

      {/* 基本信息 */}
      <div className="home-skill-detail__overview" style={{ marginBottom: 'var(--spacing-7)' }}>
        <h2 className="home-skill-detail__title" style={{ fontSize: 'var(--text-display)', fontWeight: 'bold', marginBottom: 'var(--spacing-3)', lineHeight: 1.3 }}>
          {skill.name}
        </h2>
        <p className="home-skill-detail__description" style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6, marginBottom: 'var(--spacing-4)' }}>
          {skill.description || '暂无描述'}
        </p>
        <div className="home-skill-detail__meta" style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap', alignItems: 'center', fontSize: 'var(--text-base)' }}>
          <span style={tagStyle}>{CATEGORY_LABELS[skill.category] || skill.category}</span>
          <span style={{ ...tagStyle, background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}>
            {getSourceLabel(skill, isOwn)}
          </span>
          {skill.is_builtin && <span style={{ ...tagStyle, background: 'var(--color-info-muted)', color: 'var(--color-info)' }}>内置</span>}
          {skill.is_public && !skill.is_builtin && <span style={{ ...tagStyle, background: 'var(--color-success-muted)', color: 'var(--color-success)' }}>公开</span>}
          <span style={{ color: 'var(--color-text-muted)' }}>创建于 {formatDate(skill.created_at)}</span>
          {skill.updated_at && skill.updated_at !== skill.created_at && (
            <span style={{ color: 'var(--color-text-muted)' }}>· 更新于 {formatDate(skill.updated_at)}</span>
          )}
        </div>
      </div>

      <div className="home-skill-detail__positioning" style={{
        marginBottom: 'var(--spacing-7)',
        padding: 'var(--spacing-5)',
        borderRadius: 'var(--r-xl)',
        background: 'var(--color-accent-muted)',
        border: '1px solid var(--color-border-default)',
      }}>
        <div className="home-skill-detail__positioning-title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-2)' }}>
          <Target size={20} style={{ color: 'var(--color-accent)' }} />
          <span style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>适用任务</span>
        </div>
        <p className="home-skill-detail__positioning-copy" style={{ margin: '0 0 var(--spacing-4)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)', lineHeight: 1.6 }}>
          {getPositioning(skill)}
        </p>
        {!!skill.tags?.length && (
          <div style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}>
            {skill.tags.map(tag => <span key={tag} style={tagStyle}>{tag}</span>)}
          </div>
        )}
        <div className="home-skill-detail__document" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 'var(--spacing-3)',
          marginTop: 'var(--spacing-4)',
        }}>
          <HumanOutcome title="适用" items={getSuitableFor(skill)} />
          <HumanOutcome
            title="AI 行为"
            items={getAiBehaviors(skill)}
          />
          <HumanOutcome
            title="影响环节"
            items={getStageCoverage(skill)}
          />
        </div>
      </div>

      {/* SKILL.md 主文档 */}
      <div className="home-skill-detail__markdown-section" style={{ marginBottom: 'var(--spacing-7)' }}>
        <div className="home-skill-detail__section-title" style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', fontSize: 'var(--text-lg)', fontWeight: 600, marginBottom: 'var(--spacing-2)' }}>
          <StudioAICoreIcon size={20} /> SKILL.md
        </div>
        <div className="home-skill-detail__markdown" style={{
          padding: 'var(--spacing-6)', background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-xl)',
          color: 'var(--color-text-primary)', lineHeight: 1.8,
          maxHeight: 700, overflow: 'auto',
          border: '1px solid var(--color-border-default)', minHeight: 160,
        }}>
          <MarkdownContent>{skill.content_markdown || skill.user_guide || '暂无 Skill 文档'}</MarkdownContent>
        </div>
      </div>

      {/* 关联文件 */}
      <div className="home-skill-detail__files">
        <button
          className="home-skill-detail__files-toggle"
          onClick={() => setShowFiles(!showFiles)}
          style={{
            display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
            background: 'none', border: 'none',
            color: 'var(--color-text-secondary)', cursor: 'pointer',
            fontSize: 'var(--text-base)', fontWeight: 600, padding: 'var(--spacing-1) 0',
          }}
        >
          <FileText size={20} />
          文件 · {files.length}
          <span style={{
            transform: showFiles ? 'rotate(90deg)' : 'none',
            transition: 'transform 0.2s', fontSize: 'var(--text-xs)',
          }}>▸</span>
        </button>
        {showFiles && (
          <div className="home-skill-detail__files-list" style={{ marginTop: 'var(--spacing-4)', marginLeft: 2 }}>
            {filesLoading ? (
              <div style={{ padding: 'var(--spacing-4)', color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>加载中</div>
            ) : files.length === 0 ? (
              <div style={{ padding: 'var(--spacing-4)', color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>暂无文件</div>
            ) : files.map(f => (
              <div className="home-skill-detail__file" key={f.id} style={{
                display: 'flex', alignItems: 'center',
                padding: 'var(--spacing-4) var(--spacing-5)', marginBottom: 'var(--spacing-2)', borderRadius: 'var(--r-lg)',
                background: 'var(--color-accent-muted)',
                border: '1px solid var(--color-border-subtle)',
              }}>
                <FileText size={20} style={{ color: 'var(--color-text-secondary)', flexShrink: 0, marginRight: 'var(--spacing-3)' }} />
                <span style={{ fontSize: 'var(--text-base)', fontWeight: 500 }}>{f.filename}</span>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginLeft: 'var(--spacing-3)' }}>
                  {f.content?.length || 0} 字
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const actionBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
  padding: 'var(--spacing-2) var(--spacing-5)', borderRadius: 'var(--r-lg)',
  border: '1px solid var(--color-border-default)',
  background: 'var(--color-bg-elevated)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-base)', cursor: 'pointer',
};

const tagStyle: React.CSSProperties = {
  padding: 'var(--spacing-1) var(--spacing-3)', borderRadius: 'var(--r-xl)', fontSize: 'var(--text-xs)',
  background: 'var(--color-accent-muted)',
  color: 'var(--color-text-secondary)',
};

function getPositioning(skill: Skill): string {
  if (skill.description?.trim()) return skill.description.trim();
  const coverage = getStageCoverage(skill).join('、');
  return `${coverage || '创作流程'} · 工作方式`;
}

function getSuitableFor(skill: Skill): string[] {
  const scenarios = skill.guidance?.scenarios;
  if (Array.isArray(scenarios)) {
    const values = scenarios
      .map((item: any) => typeof item === 'string' ? item : item?.name)
      .filter(Boolean)
      .slice(0, 3);
    if (values.length) return values;
  }
  if (skill.tags?.length) return skill.tags.slice(0, 3);
  return [CATEGORY_LABELS[skill.category] || '通用创作', '固定方法', '稳定复用'];
}

function getAiBehaviors(skill: Skill): string[] {
  const outcomes = skill.guidance?.outcomes;
  if (Array.isArray(outcomes)) {
    const values = outcomes
      .map((item: any) => typeof item === 'string' ? item : item?.name || item?.description)
      .filter(Boolean)
      .slice(0, 3);
    if (values.length) return values;
  }
  const workflow = skill.guidance?.workflow;
  if (Array.isArray(workflow) && workflow.length) {
    return workflow.map((item: any) => item?.goal || item?.stage).filter(Boolean).slice(0, 3);
  }
  return ['理解目标', '统一执行', '交付检查'];
}

function getStageCoverage(skill: Skill): string[] {
  const stages = skill.guidance?.stage_coverage;
  if (Array.isArray(stages)) {
    const values = stages
      .map((item: any) => typeof item === 'string' ? item : item?.name || item?.label)
      .filter(Boolean)
      .slice(0, 4);
    if (values.length) return values;
  }
  const workflow = skill.guidance?.workflow;
  if (Array.isArray(workflow) && workflow.length) {
    const values = workflow.map((item: any) => item?.stage).filter(Boolean).slice(0, 4);
    if (values.length) return values;
  }
  if (skill.category === 'style') return ['视觉风格', '角色与场景'];
  if (skill.category === 'writing' || skill.category === 'genre') return ['剧本', '旁白与节奏'];
  if (skill.category === 'workflow') return ['分镜', '连续性', '交付检查'];
  return ['相关创作环节'];
}

function HumanOutcome({ title, items }: { title: string; items: string[] }) {
  return (
    <div style={{ padding: 'var(--spacing-3)', borderRadius: 'var(--r-lg)', background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border-subtle)' }}>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)', marginBottom: 'var(--spacing-2)', fontWeight: 600 }}>{title}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-2)' }}>
        {items.map((item, index) => (
          <div key={`${item}-${index}`} style={{ display: 'flex', gap: 'var(--spacing-2)', alignItems: 'flex-start', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.45 }}>
            <CheckCircle2 size={14} style={{ color: 'var(--color-success)', flexShrink: 0, marginTop: 2 }} />
            <span>{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
