import React, { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText, Layout, Image, Mic, Play, Download, BookOpen, FolderOpen, Maximize2, Minimize2, X,
} from 'lucide-react';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';
import ContentPopover from './panels/ContentPopover';
import ScriptPanel from './panels/ScriptPanel';
import type { ScriptChapter } from './panels/ScriptPanel';
import StoryboardPanel from './panels/StoryboardPanel';
import type { StoryboardRow } from './panels/StoryboardPanel';
import ImagePanel from './panels/ImagePanel';
import type { GalleryImage } from './panels/ImagePanel';
import type { StyleKnowledge } from '../../types';
import VoiceoverPanel from './panels/VoiceoverPanel';
import type { VoiceoverItem } from './panels/VoiceoverPanel';
import CompositePanel from './panels/CompositePanel';
import type { PreviewComment, PreviewRenderOptions, TimelineShot } from './panels/CompositePanel';
import type { PreviewDraft } from '../../lib/projectMeta';
import ExportPanel from './panels/ExportPanel';
import NovelPreviewPanel from './panels/NovelPreviewPanel';
import type {
  NovelPreviewChapter,
  NovelPreviewChapterFileSavePayload,
  NovelPreviewDocument,
  NovelPreviewWindow,
  NovelPreviewWindowSavePayload,
} from './panels/NovelPreviewPanel';
import type {
  OutlineEditOptions,
  OutlineEditResult,
} from '../../api/detailedOutlineStream';
import SkillPreviewPanel from './panels/SkillPreviewPanel';
import FilePreviewPanel from './panels/FilePreviewPanel';
import type { FileAIIntent, PreviewFile } from './panels/FilePreviewPanel';
import type { NovelPreviewSnapshot } from '../../lib/projectMeta';
import ConfirmDialog from '../ConfirmDialog';

export type { NovelPreviewWindow } from './panels/NovelPreviewPanel';

// ── Action definitions ─────────────────────────────────────────────
const actions = [
  { key: 'script', label: '剧本', icon: FileText },
  { key: 'storyboard', label: '分镜', icon: Layout },
  { key: 'generate-image', label: '图库', icon: Image },
  { key: 'voiceover', label: '音轨', icon: Mic },
  { key: 'novel', label: '小说', icon: BookOpen },
  { key: 'skill', label: 'Skill', icon: StudioAICoreIcon },
  { key: 'files', label: '文件', icon: FolderOpen },
  { key: 'compose', label: '预览', icon: Play },
  { key: 'export', label: '导出', icon: Download },
] as const;

const previewPanelKeys = new Set([
  ...actions.map(({ key }) => key),
  'script-output',
]);

const previewPanelLabels: Record<string, string> = {
  ...Object.fromEntries(actions.map(({ key, label }) => [key, label])),
  'script-output': '剧本',
};

// ── Data for each panel ────────────────────────────────────────────
export interface DashboardData {
  script?: {
    chapters: ScriptChapter[];
  };
  storyboard?: {
    rows: StoryboardRow[];
    title?: string;
  };
  image?: {
    images: GalleryImage[];
    totalShots?: number;
    title?: string;
    activeStyle?: {
      id: string;
      name: string;
      previewImageUrl?: string;
    };
  };
  voiceover?: {
    items: VoiceoverItem[];
    title?: string;
  };
  novel?: {
    title?: string;
    novel?: string;
    novelDocumentId?: string;
    novelDocumentLength?: number;
    novelWindow?: NovelPreviewWindow | null;
    novelWindowLoading?: boolean;
    novelWindowSaving?: boolean;
    onRequestNovelWindow?: (offset: number) => void | Promise<void>;
    onSaveNovelWindow?: (payload: NovelPreviewWindowSavePayload) => void | Promise<void>;
    novelChapterDocuments?: NovelPreviewDocument[];
    novelChapterLoading?: boolean;
    novelChapterSaving?: boolean;
    onRequestNovelChapter?: (filePath: string) => void | Promise<void>;
    onSaveNovelChapter?: (payload: NovelPreviewChapterFileSavePayload) => void | Promise<void>;
    onSplitNovel?: () => void | Promise<void>;
    outline?: string;
    settingsDocuments?: NovelPreviewDocument[];
    detailedOutlineDocuments?: NovelPreviewDocument[];
    snapshots?: NovelPreviewSnapshot[];
  };
  skill?: {
    skillId?: string;
    title?: string;
  };
  files?: {
    files: PreviewFile[];
  };
  composite?: {
    videoUrl?: string;
    thumbnailUrl?: string;
    duration?: number;
    /** 时间线预览镜头数据 */
    timelineShots?: TimelineShot[];
    previewDraft?: PreviewDraft;
    previewAspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
    previewAudioMode?: 'all' | 'dialogue' | 'silent';
    previewSubtitleVisible?: boolean;
    previewBackgroundMusic?: string;
    comments?: PreviewComment[];
  };
  export?: {
    downloadUrl?: string;
    fileSize?: string;
    chapterCount?: number;
    shotCount?: number;
  };
}

// ── Props ──────────────────────────────────────────────────────────
interface QuickToolbarProps {
  onAction: (action: string) => void;
  disabled?: boolean;
  /** 首页模式下，把当前预览内容挂载到右侧 dock，而不是覆盖聊天区 */
  panelContainerRef?: React.RefObject<HTMLElement | null>;
  /** 项目变化时，关闭上一个项目的预览。 */
  contextKey?: string;
  onPanelChange?: (panel: string | null) => void;
  /** Data to display in each panel */
  dashboardData?: DashboardData;
  /** Callbacks for panel actions */
  onPanelAction?: (action: string, subAction: string, payload?: unknown) => void | Promise<unknown>;
  /** When true, panel action buttons show disabled + spinner state */
  panelDisabled?: boolean;
  /** Project ID for direct API calls from panels */
  projectId?: string;
}

// ── Component ──────────────────────────────────────────────────────
const QuickToolbar: React.FC<QuickToolbarProps> = ({
  onAction,
  disabled = false,
  panelContainerRef,
  contextKey,
  onPanelChange,
  dashboardData = {},
  onPanelAction,
  panelDisabled = false,
  projectId,
}) => {
  const [activePanel, setActivePanel] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [skillHasUnsavedChanges, setSkillHasUnsavedChanges] = useState(false);
  const [skillPreviewOverride, setSkillPreviewOverride] = useState<DashboardData['skill']>();
  const [pendingPanel, setPendingPanel] = useState<{ panel: string | null } | null>(null);
  const [previewHeaderHost, setPreviewHeaderHost] = useState<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const toolbarRef = useRef<HTMLDivElement>(null);
  const contextKeyRef = useRef(contextKey);
  const pendingPanelActionRef = useRef<(() => void) | null>(null);

  const commitPanel = useCallback((panel: string | null) => {
    setActivePanel(panel);
    if (!panel) setIsFullscreen(false);
    if (panel !== 'skill') setSkillHasUnsavedChanges(false);
    onPanelChange?.(panel);
  }, [onPanelChange]);

  const setPanel = useCallback((panel: string | null, afterConfirm?: () => void) => {
    const leavingSkill = activePanel === 'skill' && panel !== 'skill';
    if (leavingSkill && skillHasUnsavedChanges) {
      pendingPanelActionRef.current = afterConfirm || null;
      setPendingPanel({ panel });
      return false;
    }
    commitPanel(panel);
    afterConfirm?.();
    return true;
  }, [activePanel, commitPanel, skillHasUnsavedChanges]);

  const confirmPendingPanel = useCallback(() => {
    const panel = pendingPanel?.panel ?? null;
    const afterConfirm = pendingPanelActionRef.current;
    pendingPanelActionRef.current = null;
    setPendingPanel(null);
    commitPanel(panel);
    afterConfirm?.();
  }, [commitPanel, pendingPanel]);

  const cancelPendingPanel = useCallback(() => {
    pendingPanelActionRef.current = null;
    setPendingPanel(null);
  }, []);

  useEffect(() => {
    const handleExternalPreview = (event: Event) => {
      const detail = (event as CustomEvent<{
        panel?: string;
        projectId?: string;
        messageId?: string;
        skillId?: string;
        title?: string;
      }>).detail;
      const panel = detail?.panel;
      if (!panel || !previewPanelKeys.has(panel)) return;
      if (!projectId || detail?.projectId !== projectId) return;
      setPanel(panel, () => {
        if (panel === 'skill' && detail.skillId) {
          setSkillPreviewOverride({
            skillId: detail.skillId,
            title: detail.title || 'Skill 规则与参考',
          });
        }
        setIsFullscreen(false);
        onAction(panel);
      });
    };
    window.addEventListener('comic:open-preview', handleExternalPreview);
    return () => window.removeEventListener('comic:open-preview', handleExternalPreview);
  }, [onAction, projectId, setPanel]);

  useEffect(() => {
    if (contextKeyRef.current === contextKey) return;
    contextKeyRef.current = contextKey;
    setSkillPreviewOverride(undefined);
    setPanel(null);
    setIsFullscreen(false);
  }, [contextKey, setPanel]);

  useEffect(() => {
    if (!panelContainerRef || !activePanel) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (isFullscreen) {
        setIsFullscreen(false);
      } else {
        setPanel(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activePanel, isFullscreen, panelContainerRef, setPanel]);

  const handleCapsuleClick = useCallback(
    (key: string) => {
      if (disabled) return;
      if (activePanel === key) {
        setPanel(null);
        return;
      }
      if (key === 'skill') setSkillPreviewOverride(undefined);
      if (!setPanel(key, () => onAction(key))) return;
    },
    [activePanel, disabled, onAction, setPanel],
  );

  const handleClose = useCallback(() => {
    setPanel(null);
  }, [setPanel]);

  // ── Render panel content based on active key ────────────────────
  const renderPanel = () => {
    switch (activePanel) {
      case 'script': {
        const scriptD = dashboardData.script;
        return (
          <ScriptPanel
            previewHeaderTarget={previewHeaderHost}
            chapters={scriptD?.chapters ?? []}
            title="剧本内容"
            disabled={panelDisabled}
            onAddChapter={() => onPanelAction?.('script', 'addChapter')}
            onRegenerate={() => onPanelAction?.('script', 'regenerate')}
            onEditChapter={(id, content) => onPanelAction?.('script', 'editChapter', { id, content })}
            onConfirmChapter={(id) => onPanelAction?.('script', 'confirmChapter', { id })}
            onConfirmAll={() => onPanelAction?.('script', 'confirmAll')}
          />
        );
      }
      case 'script-output': {
        const d = dashboardData.script;
        return (
          <ScriptPanel
            previewHeaderTarget={previewHeaderHost}
            chapters={d?.chapters ?? []}
            title="短剧剧本"
            disabled={panelDisabled}
            onAddChapter={() => onPanelAction?.('script', 'addChapter')}
            onRegenerate={() => onPanelAction?.('script', 'regenerate')}
            onEditChapter={(id, content) => onPanelAction?.('script', 'editChapter', { id, content })}
            onConfirmChapter={(id) => onPanelAction?.('script', 'confirmChapter', { id })}
            onConfirmAll={() => onPanelAction?.('script', 'confirmAll')}
          />
        );
      }
      case 'storyboard': {
        const d = dashboardData.storyboard;
        return (
          <StoryboardPanel
            previewHeaderTarget={previewHeaderHost}
            rows={d?.rows ?? []}
            title={d?.title}
            disabled={panelDisabled}
            onAdd={() => onPanelAction?.('storyboard', 'add')}
            onRegenerate={() => onPanelAction?.('storyboard', 'regenerate')}
            onConfirm={() => onPanelAction?.('storyboard', 'confirm')}
            onExportCSV={() => onPanelAction?.('storyboard', 'exportCSV')}
            onGenerateImages={(ids) => onPanelAction?.('storyboard', 'generateImages', { ids })}
          />
        );
      }
      case 'generate-image': {
        const d = dashboardData.image;
        return (
          <ImagePanel
            previewHeaderTarget={previewHeaderHost}
            images={d?.images ?? []}
            totalShots={d?.totalShots}
            title={d?.title}
            disabled={panelDisabled}
            onRegenerateImage={(id) => onPanelAction?.('image', 'regenerateImage', { id })}
            onRegenerateAll={() => onPanelAction?.('image', 'regenerateAll')}
            onConfirmImage={(id) => onPanelAction?.('image', 'confirmImage', { id })}
            onConfirmAll={() => onPanelAction?.('image', 'confirmAll')}
            onGenerateMore={() => onPanelAction?.('image', 'generateMore')}
            activeStyle={d?.activeStyle}
            onUseStyle={(style: StyleKnowledge) => onPanelAction?.('image', 'useStyle', { style })}
            onClearStyle={() => onPanelAction?.('image', 'clearStyle')}
          />
        );
      }
      case 'voiceover': {
        const d = dashboardData.voiceover;
        return (
          <VoiceoverPanel
            previewHeaderTarget={previewHeaderHost}
            items={d?.items ?? []}
            title={d?.title}
            disabled={panelDisabled}
            onPlay={(id) => onPanelAction?.('voiceover', 'play', { id })}
            onRegenerate={() => onPanelAction?.('voiceover', 'regenerate')}
            onConfirmAll={() => onPanelAction?.('voiceover', 'confirmAll')}
            onStartVoiceover={() => onPanelAction?.('voiceover', 'start')}
          />
        );
      }
      case 'novel': {
        const d = dashboardData.novel;
        return (
          <NovelPreviewPanel
            key={projectId || 'novel-preview'}
            headerPortalTarget={previewHeaderHost}
            title={d?.title}
            novel={d?.novel}
            novelDocumentId={d?.novelDocumentId}
            novelDocumentLength={d?.novelDocumentLength}
            novelWindow={d?.novelWindow}
            novelWindowLoading={d?.novelWindowLoading}
            novelWindowSaving={d?.novelWindowSaving}
            onRequestNovelWindow={d?.onRequestNovelWindow}
            onSaveNovelWindow={d?.onSaveNovelWindow}
            novelChapterDocuments={d?.novelChapterDocuments}
            novelChapterLoading={d?.novelChapterLoading}
            novelChapterSaving={d?.novelChapterSaving}
            onRequestNovelChapter={d?.onRequestNovelChapter}
            onSaveNovelChapter={d?.onSaveNovelChapter}
            onSplitNovel={d?.onSplitNovel}
            outline={d?.outline}
            settingsDocuments={d?.settingsDocuments}
            detailedOutlineDocuments={d?.detailedOutlineDocuments}
            snapshots={d?.snapshots}
            disabled={panelDisabled}
            onAIEdit={async (request: OutlineEditOptions) => {
              const result = await onPanelAction?.('novel', 'aiEdit', request);
              if (result && typeof result === 'object' && 'content' in result) {
                return result as OutlineEditResult;
              }
              throw new Error('AI 编辑失败');
            }}
            onSaveDetailedOutline={async (payload) => {
              await onPanelAction?.('novel', 'saveDetailedOutline', payload);
            }}
            onSaveNovel={(novel) => onPanelAction?.('novel', 'save', { novel })}
            onRequestAI={(request) => onPanelAction?.('novel', 'requestAI', request)}
            onGenerateScript={(chapter: NovelPreviewChapter) => onPanelAction?.('novel', 'generateScript', chapter)}
            onSaveSnapshot={(snapshot) => onPanelAction?.('novel', 'saveSnapshot', snapshot)}
            onRestoreSnapshot={(snapshot) => onPanelAction?.('novel', 'restoreSnapshot', snapshot)}
          />
        );
      }
      case 'skill': {
        const d = skillPreviewOverride ?? dashboardData.skill;
        return (
          <SkillPreviewPanel
            previewHeaderTarget={previewHeaderHost}
            skillId={d?.skillId}
            activeSkillId={dashboardData.skill?.skillId}
            disabled={panelDisabled}
            onDirtyChange={setSkillHasUnsavedChanges}
            onSaveSkill={(skillId, updates) => onPanelAction?.('skill', 'save', { skillId, updates })}
            onSaveFile={(skillId, filename, content) => onPanelAction?.('skill', 'saveFile', { skillId, filename, content })}
          />
        );
      }
      case 'files': {
        const d = dashboardData.files;
        return (
          <FilePreviewPanel
            previewHeaderTarget={previewHeaderHost}
            files={d?.files ?? []}
            disabled={panelDisabled}
            onUpload={(file) => onPanelAction?.('files', 'upload', file)}
            onDelete={(file: PreviewFile) => onPanelAction?.('files', 'delete', file)}
            onRequestAI={(file: PreviewFile, intent?: FileAIIntent) => onPanelAction?.('files', 'requestAI', { file, intent })}
            onUseInChat={(file: PreviewFile) => onPanelAction?.('files', 'useInChat', file)}
            onImportNovel={(file: PreviewFile) => onPanelAction?.('files', 'importNovel', file)}
            onRename={(file: PreviewFile, name: string) => onPanelAction?.('files', 'rename', { file, name })}
          />
        );
      }
      case 'compose': {
        const d = dashboardData.composite;
        return (
          <CompositePanel
            previewHeaderTarget={previewHeaderHost}
            title="视频合成"
            videoUrl={d?.videoUrl}
            thumbnailUrl={d?.thumbnailUrl}
            duration={d?.duration}
            timelineShots={d?.timelineShots}
            previewDraft={d?.previewDraft}
            previewAspectRatio={d?.previewAspectRatio}
            previewAudioMode={d?.previewAudioMode}
            previewSubtitleVisible={d?.previewSubtitleVisible}
            previewBackgroundMusic={d?.previewBackgroundMusic}
            comments={d?.comments}
            disabled={panelDisabled}
            onGenerate={(options: PreviewRenderOptions) => onPanelAction?.('compose', 'generate', options)}
            onRegenerate={(options: PreviewRenderOptions) => onPanelAction?.('compose', 'regenerate', options)}
            onConfirm={() => onPanelAction?.('compose', 'confirm')}
            onDownload={() => onPanelAction?.('compose', 'download')}
            onDraftChange={(draft) => onPanelAction?.('compose', 'draftChange', draft)}
            onApplyDraft={(draft) => onPanelAction?.('compose', 'applyDraft', draft)}
            onRequestEdit={(shot) => onPanelAction?.('compose', 'requestEdit', {
              shotId: shot.id,
              shotNo: shot.shotNo,
              description: shot.description,
              dialogue: shot.dialogue,
            })}
            onRegenerateShot={(shot) => onPanelAction?.('image', 'regenerateImage', { id: shot.id })}
            onReplaceShot={(shot, file) => onPanelAction?.('image', 'replaceImage', { id: shot.id, file })}
            onAddComment={(comment) => onPanelAction?.('compose', 'addComment', comment)}
            onGenerateVariant={(variant) => onPanelAction?.('compose', 'generateVariant', variant)}
            onDisplayOptionsChange={(options) => onPanelAction?.('compose', 'displayChange', options)}
          />
        );
      }
      case 'export': {
        const d = dashboardData.export;
        return (
          <ExportPanel
            previewHeaderTarget={previewHeaderHost}
            projectId={projectId}
            downloadUrl={d?.downloadUrl}
            fileSize={d?.fileSize}
            chapterCount={d?.chapterCount}
            shotCount={d?.shotCount}
            onDownload={() => onPanelAction?.('export', 'download')}
            onShare={() => onPanelAction?.('export', 'share')}
          />
        );
      }
      default:
        return null;
    }
  };

  const activeLabel = (activePanel && previewPanelLabels[activePanel]) || '预览';
  const panelContent = activePanel ? renderPanel() : null;
  const sidePanel = panelContainerRef?.current && activePanel
    ? createPortal(
      <div
        className={`home-chat-preview-dock__inner${isFullscreen ? ' is-fullscreen' : ''}`}
        role="region"
        aria-label={`${activeLabel}预览`}
      >
        <div className="home-chat-preview-dock__header">
          <div ref={setPreviewHeaderHost} className="home-chat-preview-dock__header-content" />
          <div className="home-chat-preview-dock__actions">
            {panelContainerRef && (
              <button
                type="button"
                className="home-chat-preview-dock__close"
                onClick={() => setIsFullscreen((fullscreen) => !fullscreen)}
                aria-label={isFullscreen ? '退出全屏预览' : '全屏预览'}
                title={isFullscreen ? '退出全屏预览' : '全屏预览'}
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            )}
            <button
              type="button"
              className="home-chat-preview-dock__close"
              onClick={handleClose}
              aria-label={`关闭${activeLabel}预览`}
              title={`关闭${activeLabel}预览`}
            >
              <X size={14} />
            </button>
          </div>
        </div>
        <div
          className="home-chat-preview-dock__body"
          data-preview-panel={activePanel}
        >
          {panelContent}
        </div>
      </div>,
      panelContainerRef.current,
    )
    : null;

  return (
    <div ref={toolbarRef} className="home-chat-quick-toolbar" style={{ position: 'relative' }}>
      <div
        className="home-chat-quick-toolbar-scroller"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--spacing-2)',
          padding: 'var(--spacing-2) var(--spacing-1) var(--spacing-2)',
        }}
      >
        {actions.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            ref={(el) => { triggerRefs.current[key] = el; }}
            onClick={() => handleCapsuleClick(key)}
            disabled={disabled}
            title={label}
            className={`home-chat-quick-toolbar-button${activePanel === key ? ' is-active' : ''}`}
            style={{
              opacity: disabled ? 0.4 : 1,
            }}
          >
            <Icon size={14} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {sidePanel}
      {!panelContainerRef && (
        <ContentPopover
          open={activePanel !== null}
          onClose={handleClose}
          triggerRef={triggerRefs.current[activePanel ?? ''] ? { current: triggerRefs.current[activePanel ?? ''] } : undefined}
          containerRef={toolbarRef}
        >
          {panelContent}
        </ContentPopover>
      )}
      <ConfirmDialog
        open={pendingPanel !== null}
        title="放弃未保存修改？"
        message="当前 Skill 有未保存修改，切换预览后这些修改将丢失。"
        confirmLabel="放弃并切换"
        onConfirm={confirmPendingPanel}
        onCancel={cancelPendingPanel}
      />
    </div>
  );
};

export default QuickToolbar;
