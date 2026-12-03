import { useEffect, useState, useCallback, useRef } from 'react';
import { Search, Plus, Trash2, Edit3, Share2, Download, X, Check, Globe, Upload, FileText, Target, ArrowDownUp, Tag } from 'lucide-react';
import { api } from '../../api/client';
import type { Project, Skill, SkillCreate, SkillUpdate, SkillFile, SkillDomain } from '../../types';
import SkillDetailView from './SkillDetailView';
import { displayProjectTitle } from '../../lib/displayNames';
import ConfirmDialog from '../ConfirmDialog';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

type TabKey = 'my' | 'market';
type CommunitySort = 'featured' | 'latest';

interface SkillFormData {
  content_markdown: string;
  is_public: boolean;
}

const EMPTY_FORM: SkillFormData = {
  content_markdown: '',
  is_public: false,
};

const CATEGORY_LABELS: Record<string, string> = {
  custom: '自定义',
  style: '风格',
  genre: '题材',
  writing: '写作',
  director: '导演',
  default: '默认',
  workflow: '工作流',
};

const DOMAIN_LABELS: Record<SkillDomain, string> = {
  novel: '小说域',
  comic: '漫剧域',
  shared: '通用域',
};

const DOMAIN_FILTERS: Array<{ id: 'all' | SkillDomain; label: string }> = [
  { id: 'all', label: '全部域' },
  { id: 'novel', label: '小说' },
  { id: 'comic', label: '漫剧' },
  { id: 'shared', label: '通用' },
];

const COMMUNITY_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'writing', label: '写作' },
  { id: 'director', label: '导演' },
  { id: 'workflow', label: '工作流' },
  { id: 'style', label: '风格' },
  { id: 'genre', label: '题材' },
  { id: 'custom', label: '自定义' },
] as const;

const CREATION_PRESETS = [
  {
    name: '爆款解说',
    description: '冲突 · 节奏 · 悬念',
    user_guide: '冲突 · 节奏 · 转折 · 旁白',
    category: 'writing',
    tags: '解说,短视频,节奏',
  },
  {
    name: '连续分镜',
    description: '镜头 · 动作 · 连续',
    user_guide: '角色 · 场景 · 动作 · 连续',
    category: 'workflow',
    tags: '分镜,连续性,镜头',
  },
  {
    name: '视觉统一',
    description: '角色 · 场景 · 风格',
    user_guide: '锁定角色 · 统一场景 · 固定风格 · 保持画面一致',
    category: 'style',
    tags: '视觉,角色,风格',
  },
  {
    name: '严格审稿',
    description: '逻辑 · 格式 · 连续 · 完整',
    user_guide: '完整 · 检查 · 问题 · 修改',
    category: 'custom',
    tags: '审稿,质量,检查',
  },
] as const;

function quoteFrontmatter(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;
}

function buildSkillMarkdown(data: {
  name: string;
  description: string;
  category: string;
  domain: SkillDomain;
  tags: string;
  body?: string;
}): string {
  const body = data.body?.trim() || '## 工作方法\n\n在这里写清楚 Skill 的工作流程、判断规则和质量标准。';
  return [
    '---',
    `name: ${quoteFrontmatter(data.name)}`,
    `description: ${quoteFrontmatter(data.description)}`,
    `category: ${quoteFrontmatter(data.category || 'custom')}`,
    `domain: ${data.domain}`,
    `tags: ${data.tags}`,
    '---',
    '',
    body,
    '',
  ].join('\n');
}

function extractSkillName(markdown: string): string {
  const match = markdown.match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/);
  if (!match) return '';
  const nameLine = match[1].split(/\r?\n/).find(line => line.trim().startsWith('name:'));
  if (!nameLine) return '';
  return nameLine.slice(nameLine.indexOf(':') + 1).trim().replace(/^["']|["']$/g, '');
}

function ensureApiSuccess(
  response: { code?: number; message?: string },
  fallback: string,
): void {
  if (response.code !== undefined && response.code !== 0) {
    throw new Error(response.message || fallback);
  }
}

interface SkillManageViewProps {
  onUseSkill?: (skill: Skill, options?: { createProjectIfMissing?: boolean }) => void | Promise<void>;
  currentProject?: Project | null;
}

export default function SkillManageView({ onUseSkill, currentProject }: SkillManageViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<TabKey>('market');
  const [mySkills, setMySkills] = useState<Skill[]>([]);
  const [marketSkills, setMarketSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<SkillFormData>(EMPTY_FORM);
  const [marketPage, setMarketPage] = useState(1);
  const [marketTotal, setMarketTotal] = useState(0);
  const [activeCategory, setActiveCategory] = useState('all');
  const [activeDomain, setActiveDomain] = useState<'all' | SkillDomain>('all');
  const [activeTag, setActiveTag] = useState('all');
  const [marketSort, setMarketSort] = useState<CommunitySort>('featured');
  const [detailViewSkill, setDetailViewSkill] = useState<Skill | null>(null);
  const [pendingApplySkill, setPendingApplySkill] = useState<Skill | null>(null);
  // Files tab state
  const [fileTabSkill, setFileTabSkill] = useState<Skill | null>(null);
  const [skillFiles, setSkillFiles] = useState<SkillFile[]>([]);
  const [fileLoading, setFileLoading] = useState(false);
  const [newFileContent, setNewFileContent] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [usingSkillId, setUsingSkillId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'skill'; id: string; name: string }
    | { kind: 'file'; id: string; name: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const loadMySkills = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSkills();
      if (res.data) {
        const all = res.data as Skill[];
        setMySkills(all);
      }
    } catch (e) {
      console.error('Failed to load skills', e);
    }
    setLoading(false);
  }, []);

  const loadMarket = useCallback(async (page: number, q?: string, category?: string, sort: CommunitySort = 'featured', domain?: SkillDomain) => {
    setLoading(true);
    try {
      const res = await api.listPublicSkills({ page, limit: 20, search: q, category, sort, domain });
      if (res.data) {
        setMarketSkills(res.data.items || []);
        setMarketTotal(res.data.total || 0);
      }
    } catch (e) {
      console.error('Failed to load market skills', e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (tab === 'my') {
      loadMySkills();
    }
  }, [tab, loadMySkills]);
  useEffect(() => {
    if (tab === 'market') {
      loadMarket(
        marketPage,
        search,
        activeCategory === 'all' ? undefined : activeCategory,
        marketSort,
        activeDomain === 'all' ? undefined : activeDomain,
      );
    }
  }, [tab, marketPage, search, activeCategory, activeDomain, marketSort, loadMarket]);

  const handleSearch = (val: string) => {
    setSearch(val);
    if (tab === 'market') {
      setMarketPage(1);
    }
  };

  const handleCategoryChange = (category: string) => {
    setActiveCategory(category);
    setActiveTag('all');
    setMarketPage(1);
  };

  const handleDomainChange = (domain: 'all' | SkillDomain) => {
    setActiveDomain(domain);
    setActiveCategory('all');
    setActiveTag('all');
    setMarketPage(1);
  };

  const handleSortChange = (sort: CommunitySort) => {
    setMarketSort(sort);
    setMarketPage(1);
  };

  // Skill 以 Markdown 文档导入；旧 JSON 仅由后端兼容层处理。
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();

      if (!file.name.toLowerCase().endsWith('.md')) {
        throw new Error('只支持导入 SKILL.md，旧 JSON 请先转换为 Markdown');
      }
      const response = await api.importSkillMd(text);
      ensureApiSuccess(response, '导入失败');
      loadMySkills();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '解析失败');
    }
    e.target.value = '';
  };

  // 导出为 MD 格式
  const handleExport = async (skill: Skill) => {
    try {
      const res = await api.exportSkillMd(skill.id);
      ensureApiSuccess(res, '导出失败');
      if (typeof res.data === 'string') {
        const blob = new Blob([res.data as string], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${skill.name}.md`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      throw new Error('内容为空');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '导出失败');
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    // 分类默认从当前 tab 推断
    setShowEditor(true);
  };

  const openEdit = async (skill: Skill) => {
    setEditingId(skill.id);
    setFormData({
      content_markdown: skill.content_markdown || buildSkillMarkdown({
        name: skill.name,
        description: skill.description || '',
        category: skill.category || 'custom',
        domain: skill.domain || 'comic',
        tags: (skill.tags || []).join(', '),
        body: skill.user_guide || undefined,
      }),
      is_public: skill.is_public || false,
    });
    setShowEditor(true);
  };

  const handleSave = async () => {
    setActionError('');

    const contentMarkdown = formData.content_markdown.trim();
    const name = extractSkillName(contentMarkdown);
    if (!name) {
      setActionError('SKILL.md 必须包含 frontmatter 的 name 字段');
      return;
    }
    const data: SkillCreate = {
      content_markdown: contentMarkdown,
      name,
      is_public: formData.is_public,
    };

    try {
      if (editingId) {
        const response = await api.updateSkill(editingId, data as SkillUpdate);
        ensureApiSuccess(response, '保存失败');
      } else {
        const response = await api.createSkill(data);
        ensureApiSuccess(response, '创建失败');
      }
      setShowEditor(false);
      loadMySkills();
      // 如果在详情页，刷新 skill 对象
      if (detailViewSkill && editingId === detailViewSkill.id) {
        const res = await api.getSkill(editingId!);
        if (res.data) setDetailViewSkill(res.data as Skill);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '保存失败');
    }
  };

  const requestDelete = (id: string) => {
    const skill = [...mySkills, ...marketSkills].find((item) => item.id === id);
    setDeleteTarget({ kind: 'skill', id, name: skill?.name || '未命名创作模式' });
  };

  const handleDelete = async () => {
    if (deleteTarget?.kind !== 'skill') return;
    setDeleting(true);
    setActionError('');
    try {
      const response = await api.deleteSkill(deleteTarget.id);
      ensureApiSuccess(response, '删除失败');
      loadMySkills();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handlePublish = async (id: string, pub: boolean) => {
    setActionError('');
    try {
      const response = pub ? await api.publishSkill(id) : await api.unpublishSkill(id);
      ensureApiSuccess(response, pub ? '发布失败' : '下架失败');
      loadMySkills();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '状态更新失败');
    }
  };

  const handleFork = async (id: string) => {
    if (usingSkillId) return;
    setUsingSkillId(id);
    setActionError('');
    try {
      const res = await api.forkSkill(id);
      if (!res.data || (typeof res.code === 'number' && res.code !== 0)) {
        throw new Error(res.message || '应用失败');
      }
      await loadMySkills();
      const forkedSkill = res.data as Skill;
      if (currentProject) {
        await onUseSkill?.(forkedSkill);
      } else {
        setPendingApplySkill(forkedSkill);
      }
    } catch (e) {
      console.error('Failed to fork', e);
      setActionError(e instanceof Error ? e.message : '应用失败');
    } finally {
      setUsingSkillId(null);
    }
  };

  const requestUse = (skill: Skill) => {
    if (!currentProject) {
      setPendingApplySkill(skill);
      return;
    }
    void onUseSkill?.(skill);
  };

  const confirmCreateAndApply = () => {
    if (!pendingApplySkill) return;
    const skill = pendingApplySkill;
    setPendingApplySkill(null);
    void onUseSkill?.(skill, { createProjectIfMissing: true });
  };

  const isOwn = (skill: Skill) => {
    return !skill.is_builtin && Boolean(skill.is_owner);
  };

  const isMe = (skill: Skill) => {
    return !skill.is_builtin && Boolean(skill.is_owner);
  };

  const marketTags = Array.from(new Set(marketSkills.flatMap(skill => skill.tags || [])))
    .filter(Boolean)
    .slice(0, 12);
  const visibleMarketSkills = marketSkills
    .filter(skill => activeTag === 'all' || Boolean(skill.tags?.includes(activeTag)))
    .sort((a, b) => {
      if (marketSort === 'featured') {
        if (a.is_builtin !== b.is_builtin) return a.is_builtin ? -1 : 1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  // ── 文件管理 ──────────────────────────────────────────────────────────────────

  const openFileTab = async (skill: Skill) => {
    setFileTabSkill(skill);
    setNewFileName('');
    setNewFileContent('');
    await loadSkillFiles(skill.id);
  };

  const loadSkillFiles = async (skillId: string) => {
    setFileLoading(true);
    try {
      const res = await api.listSkillFiles(skillId);
      ensureApiSuccess(res, '加载失败');
      if (res.data) {
        setSkillFiles(res.data as SkillFile[]);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '加载失败');
    }
    setFileLoading(false);
  };

  const handleAddFile = async () => {
    if (!fileTabSkill || !newFileName.trim()) return;
    setActionError('');
    try {
      const response = await api.createSkillFile(fileTabSkill.id, newFileName.trim(), newFileContent);
      ensureApiSuccess(response, '添加失败');
      setNewFileName('');
      setNewFileContent('');
      await loadSkillFiles(fileTabSkill.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '添加失败');
    }
  };

  const requestDeleteFile = (fileId: string) => {
    const file = skillFiles.find((item) => item.id === fileId);
    setDeleteTarget({ kind: 'file', id: fileId, name: file?.filename || '未命名文件' });
  };

  const handleDeleteFile = async () => {
    if (!fileTabSkill) return;
    if (deleteTarget?.kind !== 'file') return;
    setDeleting(true);
    setActionError('');
    try {
      const response = await api.deleteSkillFile(fileTabSkill.id, deleteTarget.id);
      ensureApiSuccess(response, '删除失败');
      await loadSkillFiles(fileTabSkill.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '删除失败');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="home-skills-view home-surface-page" style={{ animation: 'fade-in 0.3s', maxWidth: 1200, margin: '0 auto' }}>
      {detailViewSkill ? (
        <SkillDetailView
          skill={detailViewSkill}
          onBack={() => setDetailViewSkill(null)}
          onEdit={(skill) => {
            openEdit(skill);
          }}
          onUse={(skill) => {
            if (tab === 'market' && !isMe(skill)) {
              handleFork(skill.id);
            } else {
              requestUse(skill);
            }
            setDetailViewSkill(null);
          }}
          onExport={(skill) => handleExport(skill)}
          onDelete={(id) => {
            setDetailViewSkill(null);
            requestDelete(id);
          }}
          isOwn={isOwn(detailViewSkill)}
        />
      ) : (<>
      {/* Header */}
      <div className="home-skills-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--spacing-6)' }}>
        <div>
          <h2 style={{ fontSize: 'var(--text-2xl)', fontWeight: 'bold', marginBottom: 'var(--spacing-1)' }}>创作模式</h2>
          <p className="home-skills-header-subtitle" style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-base)' }}>AI 工作方式</p>
          <div className="home-skills-header-meta" style={{ display: 'flex', gap: 'var(--spacing-4)', flexWrap: 'wrap', marginTop: 'var(--spacing-3)', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
            <span><StudioAICoreIcon size={14} style={{ verticalAlign: 'text-bottom', marginRight: 'var(--spacing-1)' }} /> 单环节模式</span>
            <span><Target size={14} style={{ verticalAlign: 'text-bottom', marginRight: 'var(--spacing-1)' }} /> AI 专家 · 多模式</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
          <button className="home-skills-header-action" onClick={openCreate} aria-label="创建创作模式" style={{
            display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
            padding: 'var(--spacing-3) var(--spacing-5)', borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-default)',
            background: 'var(--color-bg-elevated)',
            color: 'var(--color-accent)', fontSize: 'var(--text-base)', cursor: 'pointer',
          }}>
            <Plus size={20} />
            <span className="home-skills-header-action__label home-skills-header-action__label--desktop">创建创作模式</span>
            <span className="home-skills-header-action__label home-skills-header-action__label--mobile">创建</span>
          </button>
          <button className="home-skills-header-action" onClick={() => fileInputRef.current?.click()} aria-label="导入创作模式" style={{
            display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)',
            padding: 'var(--spacing-3) var(--spacing-5)', borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-default)',
            background: 'var(--color-bg-elevated)',
            color: 'var(--color-accent)', fontSize: 'var(--text-base)', cursor: 'pointer',
          }}>
            <Upload size={20} />
            <span className="home-skills-header-action__label">导入</span>
          </button>
          <input ref={fileInputRef} type="file" accept=".md,text/markdown" style={{ display: 'none' }} onChange={handleFileUpload} />
        </div>
      </div>
      <div className="home-skills-project-status" style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--spacing-2)',
        marginBottom: 'var(--spacing-5)',
        padding: 'var(--spacing-3) var(--spacing-3)',
        borderRadius: 'var(--r-lg)',
        background: currentProject ? 'var(--color-accent-muted)' : 'var(--color-bg-tertiary)',
        border: '1px solid var(--color-border-subtle)',
        color: 'var(--color-text-secondary)',
        fontSize: 'var(--text-xs)',
      }}>
        <Target size={14} style={{ color: currentProject ? 'var(--color-accent)' : 'var(--color-text-muted)', flexShrink: 0 }} />
        {currentProject ? (
          <span>应用项目 · <strong style={{ color: 'var(--color-text-primary)' }}>{displayProjectTitle(currentProject.title)}</strong></span>
        ) : (
          <span>应用项目 · 未选择</span>
        )}
      </div>
      {actionError && (
        <div style={{
          marginBottom: 'var(--spacing-4)',
          padding: 'var(--spacing-3) var(--spacing-4)',
          borderRadius: 'var(--r-md)',
          border: '1px solid var(--color-danger-muted)',
          background: 'var(--color-danger-muted)',
          color: 'var(--color-danger)',
          fontSize: 'var(--text-base)',
        }}>
          {actionError}
        </div>
      )}

      {/* Search + Tabs */}
      <div className="home-skills-toolbar" style={{ display: 'flex', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-5)', alignItems: 'center' }}>
        <div className="ui-search-field" style={{ flex: 1, maxWidth: 400, padding: '0 var(--spacing-3)' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-secondary)' }} />
          <input
            value={search}
            onChange={e => handleSearch(e.target.value)}
            placeholder="搜索创作模式..."
            style={{
              width: '100%', padding: 'var(--spacing-3) var(--spacing-4) var(--spacing-3) var(--spacing-6)',
              border: '0', background: 'transparent',
              color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', outline: 'none',
            }}
          />
        </div>
        <div className="home-skills-tabs" style={{ display: 'flex', gap: 'var(--spacing-1)', background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-lg)', padding: 'var(--spacing-1)' }}>
          <button
            onClick={() => setTab('my')}
            style={{
              padding: 'var(--spacing-2) var(--spacing-5)', borderRadius: 'var(--r-md)', border: 'none',
              background: tab === 'my' ? 'var(--color-accent-muted)' : 'transparent',
              color: tab === 'my' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              cursor: 'pointer', fontSize: 'var(--text-base)',
            }}
          >我的</button>
          <button
            onClick={() => setTab('market')}
            style={{
              padding: 'var(--spacing-2) var(--spacing-5)', borderRadius: 'var(--r-md)', border: 'none',
              background: tab === 'market' ? 'var(--color-accent-muted)' : 'transparent',
              color: tab === 'market' ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
              cursor: 'pointer', fontSize: 'var(--text-base)',
            }}
          >社区</button>
        </div>
      </div>

      {tab === 'market' && (
        <div className="home-skills-market-filters" style={{ marginBottom: 'var(--spacing-5)' }}>
          <div className="home-skills-filter-row home-skills-filter-row--domain" style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
            overflowX: 'auto',
            paddingBottom: 'var(--spacing-2)',
            scrollbarWidth: 'none',
          }}>
            {DOMAIN_FILTERS.map(domain => (
              <button
                key={domain.id}
                onClick={() => handleDomainChange(domain.id)}
                style={{
                  flexShrink: 0,
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--r-full)',
                  border: `1px solid ${activeDomain === domain.id ? 'var(--color-accent)' : 'var(--color-border-default)'}`,
                  background: activeDomain === domain.id ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                  color: activeDomain === domain.id ? 'var(--color-accent-contrast)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontSize: 'var(--text-xs)',
                }}
              >
                {domain.label}
              </button>
            ))}
          </div>
          <div className="home-skills-filter-row home-skills-filter-row--categories" style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--spacing-2)',
            overflowX: 'auto',
            paddingBottom: 'var(--spacing-2)',
            scrollbarWidth: 'none',
          }}>
            {COMMUNITY_CATEGORIES.map(category => (
              <button
                key={category.id}
                onClick={() => handleCategoryChange(category.id)}
                style={{
                  flexShrink: 0,
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--r-full)',
                  border: `1px solid ${activeCategory === category.id ? 'var(--color-accent)' : 'var(--color-border-default)'}`,
                  background: activeCategory === category.id ? 'var(--color-accent)' : 'var(--color-bg-tertiary)',
                  color: activeCategory === category.id ? 'var(--color-accent-contrast)' : 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontSize: 'var(--text-xs)',
                }}
              >
                {category.label}
              </button>
            ))}
            <span style={{ flex: 1 }} />
            <div style={{ display: 'flex', gap: 'var(--spacing-1)', flexShrink: 0 }}>
              {([
                ['featured', '精选'],
                ['latest', '最新'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => handleSortChange(value)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--spacing-1)',
                    padding: 'var(--spacing-2) var(--spacing-3)',
                    borderRadius: 'var(--r-md)',
                    border: '1px solid var(--color-border-default)',
                    background: marketSort === value ? 'var(--color-accent-muted)' : 'transparent',
                    color: marketSort === value ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                    cursor: 'pointer',
                    fontSize: 'var(--text-xs)',
                  }}
                >
                  {value === 'featured' && <StudioAICoreIcon size={12} />}
                  {value === 'latest' && <ArrowDownUp size={12} />}
                  {label}
                </button>
              ))}
            </div>
          </div>
          {marketTags.length > 0 && (
            <div className="home-skills-filter-row home-skills-filter-row--tags" style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
              overflowX: 'auto',
              paddingTop: 2,
              scrollbarWidth: 'none',
            }}>
              <Tag size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
              {['all', ...marketTags].map(tag => (
                <button
                  key={tag}
                  onClick={() => setActiveTag(tag)}
                  style={{
                    flexShrink: 0,
                    border: 'none',
                    background: activeTag === tag ? 'var(--color-accent-muted)' : 'transparent',
                    color: activeTag === tag ? 'var(--color-accent)' : 'var(--color-text-muted)',
                    borderRadius: 'var(--r-sm)',
                    padding: 'var(--spacing-1) var(--spacing-2)',
                    cursor: 'pointer',
                    fontSize: 'var(--text-xs)',
                  }}
                >
                  {tag === 'all' ? '全部标签' : `#${tag}`}
                </button>
              ))}
            </div>
          )}
          <div style={{ marginTop: 'var(--spacing-2)', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>
            {activeTag === 'all' ? marketTotal : visibleMarketSkills.length} 个结果
          </div>
        </div>
      )}

      {/* Skill Cards */}
      {loading && <div style={{ textAlign: 'center', padding: 'var(--spacing-10)', color: 'var(--color-text-secondary)' }}>加载中</div>}

      {!loading && tab === 'my' && (
        <div className="home-skills-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 'var(--spacing-4)' }}>
          {mySkills
            .filter(s => (!search || s.name.includes(search)) && (activeDomain === 'all' || skillDomain(s) === activeDomain))
            .map(skill => (
            <SkillCard
              key={skill.id}
              skill={skill}
              actions={
                <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
                  {skill.is_builtin ? (
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', padding: 'var(--spacing-1) var(--spacing-2)' }}>内置</span>
                  ) : (
                    <>
                      <button onClick={() => openEdit(skill)} title="编辑" style={iconBtn}><Edit3 size={14} /></button>
                      <button onClick={() => handleExport(skill)} title="导出" style={iconBtn}><Download size={14} /></button>
                      <button onClick={() => openFileTab(skill)} title="文件管理" style={iconBtn}><FileText size={14} /></button>
                      <button onClick={() => handlePublish(skill.id, !skill.is_public)} title={skill.is_public ? '下架' : '发布到市场'} style={iconBtn}>
                        {skill.is_public ? <Globe size={14} color="var(--color-text-secondary)" /> : <Share2 size={14} />}
                      </button>
                      <button onClick={() => requestDelete(skill.id)} title="删除" style={iconBtn}><Trash2 size={14} color="var(--color-text-tertiary)" /></button>
                    </>
                  )}
                </div>
              }
              onDetail={() => setDetailViewSkill(skill)}
            />
          ))}
          {mySkills.length === 0 && <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 'var(--spacing-10)', color: 'var(--color-text-secondary)' }}>暂无创作模式</div>}
        </div>
      )}

      {!loading && tab === 'market' && (
        <div>
          <div className="home-skills-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 'var(--spacing-4)' }}>
            {visibleMarketSkills.map(skill => (
              <SkillCard
                key={skill.id}
                skill={skill}
                actions={
                  <div style={{ display: 'flex', gap: 'var(--spacing-2)' }}>
                    {isMe(skill) ? (
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-success)', padding: 'var(--spacing-1) var(--spacing-2)' }}>已拥有</span>
                    ) : (
                      <button
                        onClick={() => handleFork(skill.id)}
                        title="复制到我的创作模式"
                        disabled={usingSkillId === skill.id}
                        style={{
                          ...iconBtn,
                          opacity: usingSkillId === skill.id ? 0.55 : 1,
                          cursor: usingSkillId === skill.id ? 'wait' : 'pointer',
                        }}
                      >
                        <Download size={14} />
                        <span style={{ marginLeft: 'var(--spacing-1)' }}>
                          {usingSkillId === skill.id ? '处理中...' : '添加并应用'}
                        </span>
                      </button>
                    )}
                  </div>
                }
                onDetail={() => setDetailViewSkill(skill)}
              />
            ))}
            {visibleMarketSkills.length === 0 && <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 'var(--spacing-10)', color: 'var(--color-text-secondary)' }}>暂无结果</div>}
          </div>
          {marketTotal > 20 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-6)' }}>
              {Array.from({ length: Math.ceil(marketTotal / 20) }, (_, i) => (
                <button
                  key={i}
                  onClick={() => setMarketPage(i + 1)}
                  style={{
                    padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-sm)', border: '1px solid var(--color-border-default)',
                    background: marketPage === i + 1 ? 'var(--color-accent-muted)' : 'transparent',
                    color: marketPage === i + 1 ? 'var(--color-text-primary)' : 'var(--color-text-secondary)', cursor: 'pointer', fontSize: 'var(--text-base)',
                  }}
                >{i + 1}</button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create/Edit Modal */}
      {showEditor && (
        <div className="home-skills-modal-overlay" style={modalOverlay} onClick={() => setShowEditor(false)}>
          <div className="home-skills-modal" style={{ ...modalContent, maxWidth: 700, maxHeight: '80vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <div className="home-skills-modal__header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--spacing-4)' }}>
              <div>
                <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>{editingId ? '编辑创作模式' : '创建创作模式'}</h3>
                <p style={{ margin: 'var(--spacing-1) 0 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>自然语言配置</p>
              </div>
              <button onClick={() => setShowEditor(false)} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>

            <div className="home-skills-modal__body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-3)' }}>
              <div style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>模板</span>
                {CREATION_PRESETS.map(preset => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => setFormData({
                      ...formData,
                      content_markdown: buildSkillMarkdown({
                        name: preset.name,
                        description: preset.description,
                        category: preset.category,
                        domain: 'comic',
                        tags: preset.tags,
                        body: preset.user_guide,
                      }),
                    })}
                    style={{ ...presetBtn, color: formData.content_markdown.includes(`name: "${preset.name}"`) ? 'var(--color-accent)' : 'var(--color-text-secondary)' }}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>

              <label style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)' }}>SKILL.md <span style={{ color: 'var(--color-muted)', fontWeight: 400 }}>（唯一编辑源）</span></label>
              <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', margin: '0 0 var(--spacing-1) 0' }}>
                普通 Markdown 写工作方法；用特殊区块配置需要注入子任务的 Prompt：
                <code style={{ marginLeft: 'var(--spacing-1)' }}>{'<!-- skill:prompt key="..." -->'}</code>
              </p>
              <textarea
                value={formData.content_markdown}
                onChange={e => setFormData({ ...formData, content_markdown: e.target.value })}
                style={{
                  ...inputStyle,
                  minHeight: 360,
                  resize: 'vertical',
                  fontSize: 'var(--text-base)',
                  lineHeight: 1.6,
                  fontFamily: 'var(--font-mono)',
                }}
                placeholder={'---\nname: "我的 Skill"\ndescription: "用途"\ncategory: "custom"\ndomain: comic\ntags: 节奏, 镜头\n---\n\n## 工作方法\n\n...'}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-1)' }}>
                <input
                  type="checkbox"
                  id="isPublic"
                  checked={formData.is_public}
                  onChange={e => setFormData({ ...formData, is_public: e.target.checked })}
                  style={{ cursor: 'pointer' }}
                />
              <label htmlFor="isPublic" style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>发布到市场</label>
              </div>
            </div>

            <div className="home-skills-modal__footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-5)' }}>
              <button onClick={() => setShowEditor(false)} style={{ padding: 'var(--spacing-3) var(--spacing-5)', borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-default)', background: 'transparent', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>取消</button>
              <button onClick={handleSave} style={{ padding: 'var(--spacing-3) var(--spacing-6)', borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-default)', background: 'var(--color-bg-elevated)', color: 'var(--color-accent)', cursor: 'pointer' }}>
                <Check size={16} style={{ marginRight: 'var(--spacing-1)' }} /> {editingId ? '保存' : '创建'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* File Manager Modal */}
      {fileTabSkill && (
        <div className="home-skills-modal-overlay" style={modalOverlay} onClick={() => setFileTabSkill(null)}>
          <div className="home-skills-modal" style={{ ...modalContent, maxWidth: 700, maxHeight: '80vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <div className="home-skills-modal__header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--spacing-4)' }}>
              <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>文件 · {fileTabSkill.name}</h3>
              <button onClick={() => setFileTabSkill(null)} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>

            <div className="home-skills-modal__body" style={{ display: 'flex', flexDirection: 'column' }}>
            {/* Add file form */}
            <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-4)', flexWrap: 'wrap' }}>
              <input
                value={newFileName}
                onChange={e => setNewFileName(e.target.value)}
                placeholder="文件名"
                style={{ ...inputStyle, flex: 1, minWidth: 200 }}
              />
              <button onClick={() => {
                setNewFileName('');
                setNewFileContent('');
              }} style={{ ...iconBtn, padding: 'var(--spacing-3) var(--spacing-4)' }}>清空</button>
            </div>
            <textarea
              value={newFileContent}
              onChange={e => setNewFileContent(e.target.value)}
              style={{ ...inputStyle, minHeight: 120, resize: 'vertical', marginBottom: 'var(--spacing-3)' }}
              placeholder="Markdown 内容"
            />
            <button
              onClick={handleAddFile}
              disabled={!newFileName.trim()}
              style={{
                padding: 'var(--spacing-2) var(--spacing-5)', borderRadius: 'var(--r-lg)', border: '1px solid var(--color-border-default)',
                background: newFileName.trim() ? 'var(--color-bg-elevated)' : 'var(--color-bg-secondary)',
                color: newFileName.trim() ? 'var(--color-accent)' : 'var(--color-text-muted)',
                cursor: newFileName.trim() ? 'pointer' : 'not-allowed', fontSize: 'var(--text-base)', marginBottom: 'var(--spacing-5)',
              }}
            >
              <Plus size={14} style={{ marginRight: 'var(--spacing-1)' }} /> 添加文件
            </button>

            {/* File list */}
            <div style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', marginBottom: 'var(--spacing-2)' }}>
              {fileLoading ? '加载中' : `${skillFiles.length} 个文件`}
            </div>
            {skillFiles.map(f => (
              <div key={f.id} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: 'var(--spacing-3) var(--spacing-3)', marginBottom: 'var(--spacing-2)', borderRadius: 'var(--r-md)',
                background: 'var(--color-accent-muted)', border: '1px solid var(--color-border-subtle)',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', flex: 1, minWidth: 0 }}>
                  <FileText size={16} style={{ color: 'var(--color-text-secondary)', flexShrink: 0 }} />
                  <span style={{ fontSize: 'var(--text-base)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</span>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{f.content?.length || 0} 字</span>
                </div>
                <button onClick={() => requestDeleteFile(f.id)} style={{ ...iconBtn, flexShrink: 0 }}>
                  <Trash2 size={12} color="var(--color-text-tertiary)" />
                </button>
              </div>
            ))}
            {skillFiles.length === 0 && (
              <div style={{ textAlign: 'center', padding: 'var(--spacing-5)', color: 'var(--color-text-muted)', fontSize: 'var(--text-base)' }}>暂无文件</div>
            )}
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'file' ? '删除 Skill 文件' : '删除创作模式'}
        message={
          deleteTarget?.kind === 'file'
            ? `确定删除文件“${deleteTarget.name}”吗？删除后无法恢复。`
            : deleteTarget?.kind === 'skill'
              ? `确定删除创作模式“${deleteTarget.name}”吗？删除后无法恢复。`
              : ''
        }
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => {
          if (deleteTarget?.kind === 'file') void handleDeleteFile();
          else if (deleteTarget?.kind === 'skill') void handleDelete();
        }}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
      {pendingApplySkill && (
        <div className="home-skills-modal-overlay" style={modalOverlay} onClick={() => setPendingApplySkill(null)}>
          <div className="home-skills-modal" style={{ ...modalContent, maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div className="home-skills-modal__header" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-3)', marginBottom: 'var(--spacing-4)' }}>
              <div style={{ width: 38, height: 38, borderRadius: 'var(--r-lg)', display: 'grid', placeItems: 'center', background: 'var(--color-accent-muted)', color: 'var(--color-accent)', flexShrink: 0 }}>
                <Target size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 600, margin: 0 }}>选择项目</h3>
                <p style={{ margin: 'var(--spacing-2) 0 0', fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                  {pendingApplySkill.name} · 未选择项目
                </p>
              </div>
            </div>
            <div style={{ padding: 'var(--spacing-4)', borderRadius: 'var(--r-lg)', background: 'var(--color-bg-secondary)', border: '1px solid var(--color-border-subtle)', fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
              新建项目 · 自动应用
            </div>
            <div className="home-skills-modal__footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-5)' }}>
      <button onClick={() => setPendingApplySkill(null)} style={{ ...secondaryBtn, padding: 'var(--spacing-3) var(--spacing-4)' }}>暂不应用</button>
              <button onClick={confirmCreateAndApply} style={{ ...primaryBtn, padding: 'var(--spacing-3) var(--spacing-5)' }}>新建并应用</button>
            </div>
          </div>
        </div>
      )}
      </>)}
    </div>
  );
}

// ── Skill Card ───────────────────────────────────────────────────────────────

function SkillCard({ skill, actions, onDetail }: { skill: Skill; actions: React.ReactNode; onDetail: () => void }) {
  const covers = [
    'var(--color-skill-cover-1)',
    'var(--color-skill-cover-2)',
    'var(--color-skill-cover-3)',
    'var(--color-skill-cover-4)',
    'var(--color-skill-cover-5)',
    'var(--color-skill-cover-6)',
  ];
  const cover = covers[skill.name.length % covers.length];

  return (
    <div
      className="home-skill-card"
      style={{
        background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-xl)', overflow: 'hidden',
        cursor: 'pointer', transition: 'all 0.3s', border: '1px solid transparent',
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--color-border-default)'; e.currentTarget.style.transform = 'translateY(-4px)'; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.transform = 'none'; }}
    >
      <div className="home-skill-card__cover" style={{ height: 100, background: cover, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-accent-contrast)', position: 'relative' }}>
        <div style={{ width: 56, height: 56, borderRadius: 'var(--r-xl)', background: 'var(--color-accent-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <StudioAICoreIcon size={24} />
        </div>
        {skill.is_builtin && <span style={{ position: 'absolute', top: 8, right: 8, padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-overlay-soft)', fontSize: 'var(--text-xs)', color: 'var(--color-accent-contrast)' }}>内置</span>}
        {skill.is_public && !skill.is_builtin && <span style={{ position: 'absolute', top: 8, right: 8, padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)', background: 'var(--color-success-muted)', fontSize: 'var(--text-xs)', color: 'var(--color-success)' }}>公开</span>}
      </div>
      <div className="home-skill-card__body" style={{ padding: 'var(--spacing-4)' }} onClick={onDetail}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--spacing-2)' }}>
          <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 600 }}>{skill.name}</h3>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', background: 'var(--color-bg-secondary)', padding: '2px var(--spacing-2)', borderRadius: 'var(--r-sm)'}}>
            {DOMAIN_LABELS[skillDomain(skill)]}
          </span>
        </div>
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.5, marginBottom: 'var(--spacing-2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {skill.description || '暂无描述'}
        </p>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: 'var(--spacing-2)' }}>
          <strong style={{ color: 'var(--color-text-secondary)' }}>适合：</strong>{getScenarioLabel(skill)}
        </div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: 'var(--spacing-2)' }}>
          <strong style={{ color: 'var(--color-text-secondary)' }}>会影响：</strong>{getStageCoverage(skill)}
        </div>
        {!!skill.tags?.length && (
          <div style={{ display: 'flex', gap: 'var(--spacing-1)', flexWrap: 'wrap', marginBottom: 'var(--spacing-2)' }}>
            {skill.tags.slice(0, 4).map(tag => <span key={tag} style={smallTag}>{tag}</span>)}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-1)' }}>
            <span style={{ padding: '2px var(--spacing-2)', background: 'var(--color-accent-muted)', borderRadius: 'var(--r-sm)'}}>
              {CATEGORY_LABELS[skill.category] || skill.category}
            </span>
            <span style={{
              padding: '2px var(--spacing-2)',
              borderRadius: 'var(--r-sm)',
              background: skill.is_builtin ? 'var(--color-info-muted)' : 'var(--color-bg-secondary)',
              color: skill.is_builtin ? 'var(--color-info)' : 'var(--color-text-muted)',
            }}>
              {getSkillSourceLabel(skill)}
            </span>
          </div>
          {skill.user_guide && <span style={{ opacity: 0.6 }}>有规则</span>}
        </div>
      </div>
      <div className="home-skill-card__actions" style={{ padding: 'var(--spacing-2) var(--spacing-4) var(--spacing-3)', borderTop: '1px solid var(--color-border-subtle)' }}>
        {actions}
      </div>
    </div>
  );
}

// ── Shared styles ───────────────────────────────────────────────────────────

const iconBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center',
  padding: 'var(--spacing-2) var(--spacing-3)', borderRadius: 'var(--r-md)', border: 'none',
  background: 'var(--color-accent-muted)', color: 'var(--color-text-secondary)',
  cursor: 'pointer', fontSize: 'var(--text-xs)',
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: 'var(--spacing-3) var(--spacing-4)', borderRadius: 'var(--r-lg)',
  border: '1px solid var(--color-border-default)', background: 'var(--color-bg-tertiary)',
  color: 'var(--color-text-primary)', fontSize: 'var(--text-base)', outline: 'none', boxSizing: 'border-box',
};

const presetBtn: React.CSSProperties = {
  padding: 'var(--spacing-1) var(--spacing-2)',
  borderRadius: 'var(--r-md)',
  border: '1px solid var(--color-border-default)',
  background: 'var(--color-bg-secondary)',
  cursor: 'pointer',
  fontSize: 'var(--text-xs)',
};

const smallTag: React.CSSProperties = {
  padding: '2px var(--spacing-2)',
  borderRadius: 'var(--r-sm)',
  background: 'var(--color-accent-muted)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
};

const primaryBtn: React.CSSProperties = {
  border: '1px solid transparent',
  borderRadius: 'var(--r-lg)',
  background: 'var(--color-accent)',
  color: 'var(--color-accent-contrast)',
  cursor: 'pointer',
  fontSize: 'var(--text-base)',
};

const secondaryBtn: React.CSSProperties = {
  border: '1px solid var(--color-border-default)',
  borderRadius: 'var(--r-lg)',
  background: 'transparent',
  color: 'var(--color-text-secondary)',
  cursor: 'pointer',
  fontSize: 'var(--text-base)',
};

const modalOverlay: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 1000,
  background: 'var(--color-overlay-medium)', backdropFilter: 'blur(4px)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
};

const modalContent: React.CSSProperties = {
  background: 'var(--color-bg-tertiary)', borderRadius: 'var(--r-xl)', padding: 'var(--spacing-6)',
  maxWidth: 500, width: '90%', maxHeight: '70vh', overflow: 'auto',
  border: '1px solid var(--color-border-default)',
};

function getScenarioLabel(skill: Skill): string {
  const scenarios = skill.guidance?.scenarios;
  if (Array.isArray(scenarios)) {
    const names = scenarios
      .map((item: any) => typeof item === 'string' ? item : item?.name)
      .filter(Boolean)
      .slice(0, 2);
    if (names.length) return names.join('、');
  }
  if (skill.tags?.length) return skill.tags.slice(0, 2).join('、');
  return CATEGORY_LABELS[skill.category] || '通用创作';
}

function getStageCoverage(skill: Skill): string {
  const stages = skill.guidance?.stage_coverage;
  if (Array.isArray(stages) && stages.length) {
    return stages.map((item: any) => typeof item === 'string' ? item : item?.name || item?.label).filter(Boolean).slice(0, 3).join('、');
  }
  const workflow = skill.guidance?.workflow;
  if (Array.isArray(workflow) && workflow.length) {
    return workflow.map((item: any) => item?.stage).filter(Boolean).slice(0, 3).join('、');
  }
  const category = skill.category;
  if (category === 'style') return '视觉风格、角色与场景';
  if (category === 'genre' || category === 'writing') return '剧本、旁白与节奏';
  if (category === 'workflow') return '分镜、连续性与交付检查';
  return '相关创作环节';
}

function getSkillSourceLabel(skill: Skill): string {
  if (skill.is_builtin) return '官方';
  if (skill.is_owner) return '我的';
  return '社区';
}

function skillDomain(skill: Skill): SkillDomain {
  return skill.domain === 'novel' || skill.domain === 'shared' ? skill.domain : 'comic';
}
