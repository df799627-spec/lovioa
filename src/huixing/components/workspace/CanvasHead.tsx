import { useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useProjectStore } from '../../store/useProjectStore';
import { switchProject } from '../../lib/projectSwitch';
import ProjectSelector from '../chat/ProjectSelector';
import {
  StudioFilmIcon,
  StudioLensIcon,
  StudioShotIcon,
  WorkspaceBookIcon,
  WorkspaceFolderIcon,
  WorkspaceGridIcon,
  WorkspaceHomeIcon,
  WorkspaceMenuIcon,
  WorkspaceMessageIcon,
  WorkspaceSettingsIcon,
} from '../icons/WorkspaceIcons';

interface CanvasHeadProps {
  setShowAnimatic: (v: boolean) => void;
}

export default function CanvasHead({
  setShowAnimatic,
}: CanvasHeadProps) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const project = useProjectStore((s) => s.project);
  const projects = useProjectStore((s) => s.projects);
  const leftPanelCollapsed = useProjectStore((s) => s.leftPanelCollapsed);
  const setLeftPanelCollapsed = useProjectStore((s) => s.setLeftPanelCollapsed);
  const rightPanelCollapsed = useProjectStore((s) => s.rightPanelCollapsed);
  const setRightPanelCollapsed = useProjectStore((s) => s.setRightPanelCollapsed);
  const leftPanelTab = useProjectStore((s) => s.leftPanelTab);
  const setLeftPanelTab = useProjectStore((s) => s.setLeftPanelTab);
  const setRightPanel = useProjectStore((s) => s.setRightPanel);
  const canvasNodes = useProjectStore((s) => s.canvasNodes);
  const selectedCount = canvasNodes.filter((node) => node.selected).length;
  const projectOptions = projects.some((item) => item.id === id) || !project
    ? projects
    : [project, ...projects];

  const handleProjectSelect = useCallback((nextProjectId: string) => {
    if (!nextProjectId || nextProjectId === id) return;
    void switchProject(nextProjectId).finally(() => {
      navigate(`/workspace/${encodeURIComponent(nextProjectId)}`);
    });
  }, [id, navigate]);

  const openLeftPanelTab = (tab: '剧本' | '节点' | '项目素材' | '分镜列表') => {
    setLeftPanelTab(tab);
    setLeftPanelCollapsed(false);
  };

  const handleRightToggle = () => {
    if (rightPanelCollapsed) {
      setRightPanel('chat');
      setRightPanelCollapsed(false);
    } else {
      setRightPanelCollapsed(true);
    }
  };

  const handleOrganizeCanvas = () => {
    window.dispatchEvent(new CustomEvent('canvas:agentAction', {
      detail: { action: 'organize' },
    }));
  };

  const btnBase = 'canvas-head-button flex shrink-0 items-center justify-center rounded-[var(--r-sm)] transition-colors';
  const btnHover = 'hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-accent)]';
  const divider = <div className="canvas-head-divider" aria-hidden="true" />;
  const panelShortcuts = [
    { tab: '剧本' as const, label: '剧本', icon: WorkspaceBookIcon },
    { tab: '节点' as const, label: '节点', icon: WorkspaceGridIcon },
    { tab: '项目素材' as const, label: '素材', icon: WorkspaceFolderIcon },
    { tab: '分镜列表' as const, label: '分镜', icon: StudioShotIcon },
  ];

  return (
    <div className="canvas-head flex min-w-0 items-center text-[var(--color-workspace-secondary)]">
      <div className="canvas-head-commandbar" aria-label="画布工具">
        <button
          type="button"
          onClick={() => navigate('/')}
          className={`${btnBase} ${btnHover} canvas-head-button--icon canvas-head-home`}
          aria-label="返回项目首页"
          title="返回项目首页"
        >
          <WorkspaceHomeIcon size={14} />
        </button>
        {divider}
        <ProjectSelector
          projects={projectOptions.map((item) => ({
            id: item.id,
            title: item.title,
            updatedAt: item.updatedAt,
            shotCount: item.shotCount,
            status: item.status,
          }))}
          activeId={id || project?.id}
          onSelect={handleProjectSelect}
          onCreateNew={() => navigate('/projects')}
          compact
          createLabel="新建项目"
        />
        {divider}
        <div className="canvas-head-group" aria-label="工作区导航">
          <button
            type="button"
            onClick={() => {
              if (leftPanelCollapsed) {
                setLeftPanelTab('剧本');
                setLeftPanelCollapsed(false);
              } else {
                setLeftPanelCollapsed(true);
              }
            }}
            className={`${btnBase} ${btnHover} canvas-head-button--icon`}
            aria-label={leftPanelCollapsed ? '展开左侧面板' : '收起左侧面板'}
            title={leftPanelCollapsed ? '展开左侧面板' : '收起左侧面板'}
          >
            <WorkspaceMenuIcon size={14} />
          </button>
          {panelShortcuts.map(({ tab, label, icon: Icon }) => (
            <button
              key={tab}
              type="button"
              onClick={() => openLeftPanelTab(tab)}
              className={`${btnBase} ${btnHover} canvas-head-button--label ${
                !leftPanelCollapsed && leftPanelTab === tab ? 'is-active' : ''
              }`}
              aria-label={label}
              aria-pressed={!leftPanelCollapsed && leftPanelTab === tab}
              title={label}
            >
              <Icon size={13} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {divider}
        <div className="canvas-head-group" aria-label="画布操作">
          <button
            type="button"
            className={`${btnBase} ${btnHover} canvas-head-button--label`}
            aria-label="整理画布节点"
            title="整理节点 · Ctrl+Shift+L"
            onClick={handleOrganizeCanvas}
          >
            <StudioLensIcon size={13} />
            <span>整理</span>
          </button>
          <button
            className={`${btnBase} ${btnHover} canvas-head-button--label`}
            aria-label="生成动态故事板"
            title="生成动态故事板"
            onClick={() => setShowAnimatic(true)}
          >
            <StudioFilmIcon size={13} />
            <span>预览</span>
          </button>
          <button
            className={`${btnBase} ${btnHover} canvas-head-button--label`}
            aria-label="项目设置"
            title="项目设置"
            onClick={() => {
              if (id) navigate(`/workspace/${id}/settings`);
            }}
          >
            <WorkspaceSettingsIcon size={13} />
            <span>设置</span>
          </button>
        </div>
        {divider}
        <button
          type="button"
          onClick={handleRightToggle}
          className={`${btnBase} ${btnHover} canvas-head-button--label canvas-head-assistant-button`}
          aria-label={rightPanelCollapsed ? `展开助手${selectedCount ? `，已选 ${selectedCount}` : ''}` : '收起助手'}
          title={rightPanelCollapsed ? `展开助手${selectedCount ? ` · 已选 ${selectedCount}` : ''}` : '收起助手'}
        >
          <WorkspaceMessageIcon size={13} />
          <span>助手</span>
        </button>
      </div>
    </div>
  );
}
