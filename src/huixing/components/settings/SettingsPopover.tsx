import Select from '../ui/Select.tsx';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CircleUserRound,
  Coins,
  Download,
  Keyboard,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';
import { useProjectStore } from '../../store/useProjectStore';
import { useAuthStore } from '../../store/useAuthStore';
import { displayProjectTitle } from '../../lib/displayNames';
import { isLocalRuntime } from '../../lib/runtime';
import type { ProfileSection } from '../../pages/Profile';
import type { ModelConfigScope } from './ModelConfigPanel';
import {
  SettingsAboutPanel,
  SettingsMembershipPanel,
  SettingsPreferencesPanel,
  SettingsShortcutsPanel,
} from './SettingsExtraPanels';

const Profile = lazy(() => import('../../pages/Profile'));
const ModelConfigPanel = lazy(() => import('./ModelConfigPanel'));

export type SettingsSection =
  | 'profile'
  | 'security'
  | 'models'
  | 'preferences'
  | 'shortcuts'
  | 'membership'
  | 'about';

interface SettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  initialSection?: SettingsSection;
}

function PanelLoader() {
  return (
    <div className="settings-popover-loader">
      <Loader2 size={20} className="animate-spin" />
      <span>加载中...</span>
    </div>
  );
}

export default function SettingsPopover({
  open,
  onClose,
  initialSection = 'profile',
}: SettingsPopoverProps) {
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [modelScope, setModelScope] = useState<ModelConfigScope>('global');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const projects = useProjectStore((state) => state.projects);
  const user = useAuthStore((state) => state.user);
  const activeProject = useProjectStore((state) => state.project);
  const projectsLoading = useProjectStore((state) => state.loading);
  const projectsError = useProjectStore((state) => state.error);
  const loadProjects = useProjectStore((state) => state.loadProjects);

  useEffect(() => {
    if (open) setSection(initialSection);
  }, [initialSection, open]);

  useEffect(() => {
    if (open && !isLocalRuntime && section === 'models') {
      setSection('profile');
    }
  }, [open, section]);

  useEffect(() => {
    if (!isLocalRuntime || !open || section !== 'models' || projects.length > 0 || projectsLoading) return;
    void loadProjects();
  }, [loadProjects, open, projects.length, projectsLoading, section]);

  useEffect(() => {
    if (!isLocalRuntime || !open || section !== 'models') return;
    setSelectedProjectId((current) => {
      if (current && projects.some((project) => project.id === current)) return current;
      return activeProject?.id || projects[0]?.id || null;
    });
  }, [activeProject?.id, open, projects, section]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    document.body.classList.add('settings-popover-open');
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.classList.remove('settings-popover-open');
    };
  }, [onClose, open]);

  if (!open) return null;

  const profileSection: ProfileSection = section === 'security' ? 'security' : 'profile';
  const preferenceScope = user?.id ? String(user.id) : 'global';
  const activeProjectTitle = projects.find((project) => project.id === selectedProjectId)?.title
    || activeProject?.title
    || '未选择项目';

  const content = (
    <div
      className="settings-popover-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="settings-popover-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-popover-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <aside className="settings-popover-sidebar">
          <div className="settings-popover-brand">
            <div className="settings-popover-brand-mark">
              <Settings2 size={16} />
            </div>
            <div>
              <h2 id="settings-popover-title">设置</h2>
              <p>管理账号与创作能力</p>
            </div>
          </div>

          <nav className="settings-popover-nav" aria-label="设置分类">
            <button
              type="button"
              className={section === 'profile' ? 'is-active' : ''}
              onClick={() => setSection('profile')}
            >
              <CircleUserRound size={16} />
              <span>个人资料</span>
            </button>
            <button
              type="button"
              className={section === 'security' ? 'is-active' : ''}
              onClick={() => setSection('security')}
            >
              <KeyRound size={16} />
              <span>密码与安全</span>
            </button>
            {isLocalRuntime && (
              <button
                type="button"
                className={section === 'models' ? 'is-active' : ''}
                onClick={() => setSection('models')}
              >
                <SlidersHorizontal size={16} />
                <span>模型配置</span>
                <span className="settings-popover-nav-dot" aria-hidden="true" />
              </button>
            )}
            <div className="settings-popover-nav-label">偏好</div>
            <button
              type="button"
              className={section === 'preferences' ? 'is-active' : ''}
              onClick={() => setSection('preferences')}
            >
              <StudioAICoreIcon size={16} />
              <span>创作偏好</span>
            </button>
            <button
              type="button"
              className={section === 'shortcuts' ? 'is-active' : ''}
              onClick={() => setSection('shortcuts')}
            >
              <Keyboard size={16} />
              <span>快捷键</span>
            </button>
            <div className="settings-popover-nav-label">账户</div>
            <button
              type="button"
              className={section === 'membership' ? 'is-active' : ''}
              onClick={() => setSection('membership')}
            >
              <Coins size={16} />
              <span>会员与额度</span>
            </button>
            <button
              type="button"
              className={section === 'about' ? 'is-active' : ''}
              onClick={() => setSection('about')}
            >
              <Download size={16} />
              <span>关于与更新</span>
            </button>
          </nav>

          <div className="settings-popover-sidebar-note">
            <span className="settings-popover-sidebar-note-dot" />
            <span>
              {isLocalRuntime
                ? '全局默认应用于你的所有项目，项目配置可以单独覆盖'
                : '线上使用平台订阅模型，模型由平台统一维护'}
            </span>
          </div>
        </aside>

        <div className="settings-popover-main">
          <header className="settings-popover-header">
            <div>
              <h3>
                {{
                  profile: '个人资料',
                  security: '密码与安全',
                  models: '模型配置',
                  preferences: '创作偏好',
                  shortcuts: '键盘快捷键',
                  membership: '会员与额度',
                  about: '关于与更新',
                }[section]}
              </h3>
            </div>
            <button type="button" className="settings-popover-close" onClick={onClose} aria-label="关闭设置">
              <X size={20} />
            </button>
          </header>

          <div className={`settings-popover-content${section === 'models' ? ' is-models' : ''}`}>
            {section === 'models' ? (
              <>
                <div className="settings-model-scope-tabs" role="tablist" aria-label="模型配置作用域">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={modelScope === 'global'}
                    className={modelScope === 'global' ? 'is-active' : ''}
                    onClick={() => setModelScope('global')}
                  >
                    全局默认
                    <span>所有项目</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={modelScope === 'project'}
                    className={modelScope === 'project' ? 'is-active' : ''}
                    onClick={() => setModelScope('project')}
                  >
                    项目覆盖
                    <span>单个项目</span>
                  </button>
                </div>
                {modelScope === 'global' ? (
                  <Suspense fallback={<PanelLoader />}>
                    <ModelConfigPanel scope="global" />
                  </Suspense>
                ) : projectsLoading && projects.length === 0 ? (
                  <PanelLoader />
                ) : projects.length === 0 ? (
                  <div className="settings-popover-empty">
                    <SlidersHorizontal size={20} />
                    <strong>还没有可配置的项目</strong>
                    <p>{projectsError || '暂无可配置项目'}</p>
                    {projectsError && (
                      <button type="button" className="settings-popover-empty-action" onClick={() => void loadProjects()}>
                        <RefreshCw size={14} /> 重试加载
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="settings-project-picker">
                      <div>
                        <span className="settings-project-picker-label">配置所属项目</span>
                        <strong>{displayProjectTitle(activeProjectTitle)}</strong>
                      </div>
                      <Select
                        aria-label="选择配置项目"
                        value={selectedProjectId || ''}
                        onValueChange={(value) => setSelectedProjectId(value || null)}
                      >
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {displayProjectTitle(project.title)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Suspense fallback={<PanelLoader />}>
                      <ModelConfigPanel scope="project" projectId={selectedProjectId} />
                    </Suspense>
                  </>
                )}
              </>
            ) : section === 'preferences' ? (
              <SettingsPreferencesPanel scope={preferenceScope} onNavigate={setSection} />
            ) : section === 'shortcuts' ? (
              <SettingsShortcutsPanel scope={preferenceScope} onNavigate={setSection} />
            ) : section === 'membership' ? (
              <SettingsMembershipPanel scope={preferenceScope} onNavigate={setSection} />
            ) : section === 'about' ? (
              <SettingsAboutPanel scope={preferenceScope} onNavigate={setSection} />
            ) : (
              <Suspense fallback={<PanelLoader />}>
                <Profile embedded section={profileSection} />
              </Suspense>
            )}
          </div>
        </div>
      </section>
    </div>
  );

  return createPortal(content, document.body);
}
