import { useEffect } from 'react';
import { useProjectStore } from '../../store/useProjectStore';
import { useChatStore } from '../../store/chatStore';
import { isLocalRuntime } from '../../lib/runtime';
import ModelConfigPanel from '../settings/ModelConfigPanel';
import ChatPanel from '../chat/ChatPanel';
import ShotDetail from './ShotDetail';
import RelationPanel from './RelationPanel';
import GalleryPanel from '../gallery/GalleryPanel';
import MoodBoard from '../moodboard/MoodBoard';
import CanvasNovelPanel from './CanvasNovelPanel';
import {
  ChatIcon,
  GalleryIcon,
  ModelConfigIcon,
  MoodBoardIcon,
  RelationIcon,
  ShotDetailIcon,
  WorkspaceArrowLeftIcon,
  WorkspaceArrowRightIcon,
  WorkspaceBookIcon,
  type WorkspaceIconComponent,
} from '../icons/WorkspaceIcons';

type RightPanelId = 'chat' | 'novel' | 'shotDetail' | 'gallery' | 'moodboard' | 'modelConfig' | 'relation';

type PanelTab = {
  id: RightPanelId;
  label: string;
  detail: string;
  icon: WorkspaceIconComponent;
};

export default function RightPanel() {
  const rightPanel = useProjectStore((s) => s.rightPanel);
  const setRightPanel = useProjectStore((s) => s.setRightPanel);
  const rightPanelCollapsed = useProjectStore((s) => s.rightPanelCollapsed);
  const setRightPanelCollapsed = useProjectStore((s) => s.setRightPanelCollapsed);

  const isChat = rightPanel === 'chat';
  const isNovel = rightPanel === 'novel';
  const isDetail = rightPanel === 'shotDetail';
  const isModelConfig = isLocalRuntime && rightPanel === 'modelConfig';
  const isRelation = rightPanel === 'relation';
  const isGallery = rightPanel === 'gallery';
  const isMoodboard = rightPanel === 'moodboard';

  useEffect(() => {
    if (!isLocalRuntime && rightPanel === 'modelConfig') {
      setRightPanel('chat');
    }
  }, [rightPanel, setRightPanel]);

  const chatRuntimeActive = useChatStore((s) => s.isStreaming || Boolean(s.activeRunId));
  const shouldKeepChatMounted = isChat || chatRuntimeActive;

  const panelTabs: PanelTab[] = [
    { id: 'chat', label: '对话', detail: '导演台', icon: ChatIcon },
    { id: 'novel', label: '小说', detail: '正文阅读', icon: WorkspaceBookIcon },
    { id: 'shotDetail', label: '镜头', detail: '镜头详情', icon: ShotDetailIcon },
    { id: 'gallery', label: '画廊', detail: '生成结果', icon: GalleryIcon },
    { id: 'moodboard', label: '灵感', detail: '参考板', icon: MoodBoardIcon },
    ...(isLocalRuntime
      ? [{ id: 'modelConfig' as const, label: '配置', detail: '模型参数', icon: ModelConfigIcon }]
      : []),
    { id: 'relation', label: '关联', detail: '关系图谱', icon: RelationIcon },
  ];

  const isActiveTab = (id: RightPanelId) =>
    (id === 'chat' && isChat)
    || (id === 'novel' && isNovel)
    || (id === 'shotDetail' && isDetail)
    || (id === 'gallery' && isGallery)
    || (id === 'moodboard' && isMoodboard)
    || (id === 'modelConfig' && isModelConfig)
    || (id === 'relation' && isRelation);

  return (
    <div
      className={`workspace-right-panel relative h-full w-full bg-[var(--color-workspace-panel)] flex flex-col transition-all duration-200 ease-out overflow-hidden ${
        rightPanelCollapsed ? 'is-collapsed' : ''
      }`}
    >
      <div
        className={`workspace-right-panel-header flex items-center min-w-0 overflow-hidden border-b border-[var(--color-workspace-border)] shrink-0 ${
          rightPanelCollapsed ? 'px-2 py-3 justify-center' : 'px-3 py-3 justify-start gap-1.5'
        }`}
      >
        {rightPanelCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setRightPanelCollapsed(false)}
              className="workspace-right-panel-collapse-button"
              aria-label="展开右侧面板"
            >
              <WorkspaceArrowLeftIcon size={16} />
            </button>
            <div className="workspace-right-panel-rail">
              {panelTabs.map((tab) => {
                const active = isActiveTab(tab.id);
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setRightPanel(tab.id);
                      setRightPanelCollapsed(false);
                    }}
                    className={`workspace-right-panel-rail-button ${active ? 'is-active' : ''}`}
                    aria-label={`切换到${tab.label}`}
                    title={tab.detail}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <div className="workspace-right-panel-tabs">
              {panelTabs.map((tab) => {
                const active = isActiveTab(tab.id);
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightPanel(tab.id)}
                    className={`workspace-right-panel-tab ${active ? 'is-active' : ''}`}
                    aria-label={tab.label}
                    aria-pressed={active}
                    title={tab.detail}
                  >
                    <Icon size={15} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setRightPanelCollapsed(true)}
              className="workspace-right-panel-collapse-button"
              aria-label="收起右侧面板"
            >
              <WorkspaceArrowRightIcon size={16} />
            </button>
          </>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden relative">
        <div
          className={`h-full min-h-0 ${rightPanelCollapsed || !isChat ? 'hidden' : ''}`}
          aria-hidden={!isChat || rightPanelCollapsed}
        >
          {shouldKeepChatMounted && <ChatPanel noHeader />}
        </div>
        {!rightPanelCollapsed && !isChat && (
          isNovel
            ? <CanvasNovelPanel />
            : isDetail
              ? <ShotDetail />
              : isGallery
                ? <GalleryPanel />
                : isMoodboard
                  ? <MoodBoard />
                  : isModelConfig
                    ? <ModelConfigPanel />
                    : <RelationPanel />
        )}
      </div>
    </div>
  );
}
