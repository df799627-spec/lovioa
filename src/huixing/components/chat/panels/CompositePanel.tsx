import Select from '../../ui/Select.tsx';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Play, Pause, RefreshCw, Check, Download, Loader2, Square, List, Film, SkipBack, SkipForward, Repeat, Settings, Volume2, VolumeX, Maximize2, Eye, EyeOff, ChevronUp, ChevronDown, RotateCcw, Wand2, MessageSquare, SlidersHorizontal, Upload } from 'lucide-react';
import type { PreviewDraft, PreviewDraftShotStatus } from '../../../lib/projectMeta';
import PreviewHeaderPortal from './PreviewHeaderPortal';

// ── Types ──────────────────────────────────────────────────────────
export interface TimelineShot {
  id: string;
  shotNo: number;
  imageUrl?: string;
  description: string;
  audioUrl?: string;
  duration: number;          // 秒
  voiceType?: string;
  dialogue?: string;
  chapterId?: string;
  chapterTitle?: string;
  sceneId?: string;
  sceneTitle?: string;
  characterIds?: string[];
  prompt?: string;
  previewStatus?: PreviewDraftShotStatus;
}

export interface PreviewComment {
  id: string;
  shotId?: string | null;
  timeSeconds?: number | null;
  content: string;
  chapterTitle?: string;
  shotDescription?: string;
  dialogue?: string;
  userName?: string;
  createdAt?: string;
}

export interface PreviewRenderOptions {
  durationPerShot: number;
  transitionType: string;
  ttsEnabled: boolean;
  subtitleEnabled: boolean;
  subtitleStyle: string;
  fps: number;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
  audioMode?: 'all' | 'dialogue' | 'silent';
  backgroundMusic?: string;
  previewDraft?: PreviewDraft;
}

export interface CompositePanelProps {
  title?: string;
  previewHeaderTarget?: Element | null;
  videoUrl?: string;
  thumbnailUrl?: string;
  duration?: number;
  disabled?: boolean;
  /** 时间线预览的镜头列表 */
  timelineShots?: TimelineShot[];
  onGenerate?: (options: PreviewRenderOptions) => void;
  onRegenerate?: (options: PreviewRenderOptions) => void;
  onConfirm?: () => void;
  onDownload?: () => void;
  /** 播放时间线上的单个镜头配音 */
  onPlayShot?: (shotId: string) => void;
  previewDraft?: PreviewDraft;
  onDraftChange?: (draft: PreviewDraft) => void;
  onApplyDraft?: (draft: PreviewDraft) => void;
  onRequestEdit?: (shot: TimelineShot) => void;
  onRegenerateShot?: (shot: TimelineShot) => void;
  onReplaceShot?: (shot: TimelineShot, file: File) => void;
  comments?: PreviewComment[];
  onAddComment?: (comment: { shotId?: string; timeSeconds: number; content: string }) => void;
  onGenerateVariant?: (variant: { type: string; label: string; targetDuration?: number }) => void;
  previewAspectRatio?: PreviewRenderOptions['aspectRatio'];
  previewAudioMode?: PreviewRenderOptions['audioMode'];
  previewSubtitleVisible?: boolean;
  previewBackgroundMusic?: string;
  onDisplayOptionsChange?: (options: {
    aspectRatio?: PreviewRenderOptions['aspectRatio'];
    audioMode?: PreviewRenderOptions['audioMode'];
    subtitleVisible?: boolean;
    backgroundMusic?: string;
  }) => void;
}

// ── Component ──────────────────────────────────────────────────────
const CompositePanel: React.FC<CompositePanelProps> = ({
  title,
  previewHeaderTarget,
  videoUrl,
  thumbnailUrl,
  duration,
  disabled = false,
  timelineShots,
  onGenerate,
  onRegenerate,
  onConfirm,
  onDownload,
  onPlayShot,
  previewDraft,
  onDraftChange,
  onApplyDraft,
  onRequestEdit,
  onRegenerateShot,
  onReplaceShot,
  comments = [],
  onAddComment,
  onGenerateVariant,
  previewAspectRatio,
  previewAudioMode,
  previewSubtitleVisible,
  previewBackgroundMusic,
  onDisplayOptionsChange,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [showTimeline, setShowTimeline] = useState(true);
  const [playingShotId, setPlayingShotId] = useState<string | null>(null);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [activeShotId, setActiveShotId] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [loopShotId, setLoopShotId] = useState<string | null>(null);
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeStartShotId, setRangeStartShotId] = useState<string | null>(null);
  const [rangeEndShotId, setRangeEndShotId] = useState<string | null>(null);
  const [rangePlaying, setRangePlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [displayAspectRatio, setDisplayAspectRatio] = useState<NonNullable<PreviewRenderOptions['aspectRatio']>>('16:9');
  const [audioMode, setAudioMode] = useState<NonNullable<PreviewRenderOptions['audioMode']>>('all');
  const [subtitleVisible, setSubtitleVisible] = useState(true);
  const [showSafeArea, setShowSafeArea] = useState(false);
  const [showCommentComposer, setShowCommentComposer] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [draftShots, setDraftShots] = useState<TimelineShot[]>([]);
  const [draftDirty, setDraftDirty] = useState(false);
  const [filterChapter, setFilterChapter] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | PreviewDraftShotStatus>('all');
  const localDraftSignatureRef = useRef<string | null>(null);
  const [renderOptions, setRenderOptions] = useState<PreviewRenderOptions>({
    durationPerShot: 3,
    transitionType: 'fade',
    ttsEnabled: false,
    subtitleEnabled: true,
    subtitleStyle: 'bottom',
    fps: 30,
    aspectRatio: '16:9',
    audioMode: 'all',
    backgroundMusic: '',
  });
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const playerShellRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<TimelineShot | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dialogueShotRef = useRef<string | null>(null);
  const hasVideo = Boolean(videoUrl);
  const sourceShots = Array.isArray(timelineShots) ? timelineShots : [];
  const sourceSignature = sourceShots.map((shot) => `${shot.id}:${shot.duration}:${shot.imageUrl || ''}`).join('|');
  const draftSignature = (previewDraft?.shots ?? []).map((shot) => `${shot.id}:${shot.duration}:${shot.hidden}:${shot.status}`).join('|');

  useEffect(() => {
    const draftMap = new Map((previewDraft?.shots ?? []).map((shot) => [shot.id, shot]));
    setDraftShots(sourceShots.map((shot) => {
      const override = draftMap.get(shot.id);
      return {
        ...shot,
        duration: override?.duration ?? shot.duration ?? 3,
        previewStatus: override?.status ?? shot.previewStatus ?? 'keep',
        ...(override?.hidden ? { hidden: true } : {}),
      } as TimelineShot & { hidden?: boolean };
    }));
    const isLocalPersist = localDraftSignatureRef.current === draftSignature;
    if (isLocalPersist) {
      localDraftSignatureRef.current = null;
    } else {
      setDraftDirty(false);
    }
  }, [sourceSignature, draftSignature]);

  const safeShots = draftShots.length > 0 || sourceShots.length === 0 ? draftShots : sourceShots;
  const visibleShots = safeShots.filter((shot) => (
    !(shot as TimelineShot & { hidden?: boolean }).hidden
    && (shot.previewStatus || 'keep') !== 'discard'
  ));
  const chapters = Array.from(new Map(
    safeShots.map((shot) => [shot.chapterId || '未分章', shot.chapterTitle || '未分章']),
  ).entries());
  const filteredShots = safeShots.filter((shot) => {
    const hidden = Boolean((shot as TimelineShot & { hidden?: boolean }).hidden);
    const chapterMatch = filterChapter === 'all' || (shot.chapterId || '未分章') === filterChapter;
    const statusMatch = filterStatus === 'all' || (shot.previewStatus || 'keep') === filterStatus;
    return chapterMatch && statusMatch && (!hidden || filterStatus === 'all' || filterStatus === 'discard');
  });
  const hasShots = safeShots.length > 0;
  const missingImageCount = visibleShots.filter((shot) => !String(shot.imageUrl || '').trim()).length;
  const imageCount = visibleShots.length - missingImageCount;
  const canGenerate = imageCount > 0;
  const totalDuration = visibleShots.reduce((sum, s) => sum + (s.duration || 3), 0);
  const timepointComments = comments
    .filter((comment) => Number.isFinite(Number(comment.timeSeconds)))
    .sort((a, b) => Number(a.timeSeconds) - Number(b.timeSeconds));

  useEffect(() => {
    if (previewAspectRatio) {
      setDisplayAspectRatio(previewAspectRatio);
      setRenderOptions((current) => ({ ...current, aspectRatio: previewAspectRatio }));
    }
    if (previewAudioMode) {
      setAudioMode(previewAudioMode);
      setIsMuted(previewAudioMode !== 'all');
      setRenderOptions((current) => ({ ...current, audioMode: previewAudioMode }));
    }
    if (previewSubtitleVisible !== undefined) {
      setSubtitleVisible(previewSubtitleVisible);
      setRenderOptions((current) => ({ ...current, subtitleEnabled: previewSubtitleVisible }));
    }
    if (previewBackgroundMusic !== undefined) {
      setRenderOptions((current) => ({ ...current, backgroundMusic: previewBackgroundMusic }));
    }
  }, [previewAspectRatio, previewAudioMode, previewSubtitleVisible, previewBackgroundMusic]);

  const emitDraft = useCallback((nextShots: TimelineShot[]) => {
    setDraftShots(nextShots);
    setDraftDirty(true);
    const draft: PreviewDraft = {
      shots: nextShots.map((shot) => ({
        id: shot.id,
        duration: shot.duration,
        hidden: Boolean((shot as TimelineShot & { hidden?: boolean }).hidden),
        status: shot.previewStatus || 'keep',
      })),
      updatedAt: Date.now(),
    };
    localDraftSignatureRef.current = draft.shots
      .map((shot) => `${shot.id}:${shot.duration}:${shot.hidden}:${shot.status}`)
      .join('|');
    onDraftChange?.(draft);
  }, [onDraftChange]);

  const updateDraftShot = useCallback((shotId: string, updates: Partial<TimelineShot> & { hidden?: boolean }) => {
    emitDraft(safeShots.map((shot) => shot.id === shotId ? { ...shot, ...updates } : shot));
  }, [emitDraft, safeShots]);

  const moveDraftShot = useCallback((shotId: string, direction: -1 | 1) => {
    const index = safeShots.findIndex((shot) => shot.id === shotId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= safeShots.length) return;
    const next = [...safeShots];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    emitDraft(next);
  }, [emitDraft, safeShots]);

  useEffect(() => {
    if (safeShots.length === 0) {
      setSelectedShotId(null);
      setActiveShotId(null);
      setRangeStartShotId(null);
      setRangeEndShotId(null);
      setRangePlaying(false);
      return;
    }
    setSelectedShotId((current) => (
      current && safeShots.some((shot) => shot.id === current)
        ? current
        : safeShots[0].id
    ));
    setActiveShotId((current) => (
      current && safeShots.some((shot) => shot.id === current)
        ? current
        : safeShots[0].id
    ));
  }, [safeShots]);

  const getShotStart = useCallback((shotId: string) => {
    const index = visibleShots.findIndex((shot) => shot.id === shotId);
    if (index < 0) return 0;
    return visibleShots
      .slice(0, index)
      .reduce((sum, shot) => sum + (shot.duration || 3), 0);
  }, [visibleShots]);

  const getShotEnd = useCallback((shotId: string) => {
    const shot = visibleShots.find((item) => item.id === shotId);
    return getShotStart(shotId) + (shot?.duration || 3);
  }, [getShotStart, visibleShots]);

  const rangeStartIndex = rangeStartShotId
    ? visibleShots.findIndex((shot) => shot.id === rangeStartShotId)
    : -1;
  const rangeEndIndex = rangeEndShotId
    ? visibleShots.findIndex((shot) => shot.id === rangeEndShotId)
    : -1;
  const rangeFromIndex = rangeStartIndex >= 0 && rangeEndIndex >= 0
    ? Math.min(rangeStartIndex, rangeEndIndex)
    : -1;
  const rangeToIndex = rangeStartIndex >= 0 && rangeEndIndex >= 0
    ? Math.max(rangeStartIndex, rangeEndIndex)
    : -1;
  const selectedRangeShots = rangeFromIndex >= 0 && rangeToIndex >= 0
    ? visibleShots.slice(rangeFromIndex, rangeToIndex + 1)
    : [];
  const selectedRangeDuration = selectedRangeShots.reduce(
    (sum, shot) => sum + (shot.duration || 3),
    0,
  );
  const rangeStartTime = selectedRangeShots[0]
    ? getShotStart(selectedRangeShots[0].id)
    : 0;
  const rangeEndTime = selectedRangeShots.length > 0
    ? getShotEnd(selectedRangeShots[selectedRangeShots.length - 1].id)
    : 0;

  const handleRangeShotSelect = useCallback((shotId: string) => {
    const index = visibleShots.findIndex((shot) => shot.id === shotId);
    if (index < 0) return;
    setSelectedShotId(shotId);
    setActiveShotId(shotId);
    setRangePlaying(false);
    if (!rangeStartShotId || rangeEndShotId) {
      setRangeStartShotId(shotId);
      setRangeEndShotId(null);
      return;
    }
    if (index < rangeStartIndex) {
      setRangeStartShotId(shotId);
      setRangeEndShotId(rangeStartShotId);
    } else {
      setRangeEndShotId(shotId);
    }
  }, [rangeEndShotId, rangeStartIndex, rangeStartShotId, visibleShots]);

  const getShotAtTime = useCallback((time: number) => {
    let cursor = 0;
    for (const shot of visibleShots) {
      cursor += shot.duration || 3;
      if (time < cursor) return shot;
    }
    return visibleShots[visibleShots.length - 1];
  }, [visibleShots]);

  const jumpToShot = useCallback((shotId: string, shouldPlay?: boolean) => {
    const shot = visibleShots.find((item) => item.id === shotId);
    if (!shot) return;
    setSelectedShotId(shotId);
    setActiveShotId(shotId);
    const video = videoRef.current;
    if (!video || !hasVideo) return;

    video.currentTime = getShotStart(shotId);
    setCurrentTime(video.currentTime);
    if (shouldPlay ?? !video.paused) {
      void video.play().catch(() => {});
    }
  }, [getShotStart, hasVideo, visibleShots]);

  const handlePreviousShot = useCallback(() => {
    const currentId = activeShotId || selectedShotId || visibleShots[0]?.id;
    const currentIndex = visibleShots.findIndex((shot) => shot.id === currentId);
    if (currentIndex <= 0) {
      if (visibleShots[0]) jumpToShot(visibleShots[0].id, false);
      return;
    }
    jumpToShot(visibleShots[currentIndex - 1].id, false);
  }, [activeShotId, jumpToShot, selectedShotId, visibleShots]);

  const handleNextShot = useCallback(() => {
    const currentId = activeShotId || selectedShotId || visibleShots[0]?.id;
    const currentIndex = visibleShots.findIndex((shot) => shot.id === currentId);
    if (currentIndex < 0 || currentIndex >= visibleShots.length - 1) return;
    jumpToShot(visibleShots[currentIndex + 1].id, false);
  }, [activeShotId, jumpToShot, selectedShotId, visibleShots]);

  const handleVideoTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const time = video.currentTime;
    setCurrentTime(time);
    if (rangePlaying && selectedRangeShots.length > 0 && time >= rangeEndTime) {
      video.pause();
      video.currentTime = rangeStartTime;
      setCurrentTime(rangeStartTime);
      setRangePlaying(false);
      setActiveShotId(selectedRangeShots[0].id);
      setSelectedShotId(selectedRangeShots[0].id);
      return;
    }
    const activeShot = getShotAtTime(time);
    if (activeShot) {
      if (audioMode === 'dialogue' && activeShot.id !== dialogueShotRef.current) {
        dialogueShotRef.current = activeShot.id;
        audioRef.current?.pause();
        audioRef.current = null;
        if (activeShot.audioUrl) {
          const dialogueAudio = new Audio(activeShot.audioUrl);
          audioRef.current = dialogueAudio;
          void dialogueAudio.play().catch(() => {});
        }
      }
      setActiveShotId(activeShot.id);
      setSelectedShotId(activeShot.id);
      if (loopShotId && activeShot.id !== loopShotId && time >= getShotEnd(loopShotId)) {
        video.currentTime = getShotStart(loopShotId);
        void video.play().catch(() => {});
        setActiveShotId(loopShotId);
        setSelectedShotId(loopShotId);
      }
    }
  }, [
    audioMode,
    getShotAtTime,
    getShotEnd,
    getShotStart,
    loopShotId,
    rangeEndTime,
    rangePlaying,
    rangeStartTime,
    selectedRangeShots,
  ]);

  useEffect(() => {
    if (audioMode !== 'dialogue') {
      dialogueShotRef.current = null;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    }
  }, [audioMode]);

  const toggleLoop = useCallback(() => {
    const nextShotId = loopShotId ? null : (selectedShotId || activeShotId || visibleShots[0]?.id || null);
    setLoopShotId(nextShotId);
    if (nextShotId) jumpToShot(nextShotId, false);
  }, [activeShotId, jumpToShot, loopShotId, selectedShotId, visibleShots]);

  const handlePlaySelectedRange = useCallback(() => {
    const video = videoRef.current;
    if (!video || selectedRangeShots.length === 0) return;
    setLoopShotId(null);
    setRangePlaying(true);
    setSelectedShotId(selectedRangeShots[0].id);
    setActiveShotId(selectedRangeShots[0].id);
    video.currentTime = rangeStartTime;
    setCurrentTime(rangeStartTime);
    void video.play().catch(() => {
      setRangePlaying(false);
    });
  }, [rangeStartTime, selectedRangeShots]);

  const clearSelectedRange = useCallback(() => {
    setRangeStartShotId(null);
    setRangeEndShotId(null);
    setRangePlaying(false);
  }, []);

  const jumpToTime = useCallback((time: number) => {
    const video = videoRef.current;
    if (!video || !hasVideo) return;
    const nextTime = Math.max(0, Math.min(time, video.duration || duration || totalDuration));
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
    const activeShot = getShotAtTime(nextTime);
    if (activeShot) {
      setActiveShotId(activeShot.id);
      setSelectedShotId(activeShot.id);
    }
  }, [duration, getShotAtTime, hasVideo, totalDuration]);

  const submitTimepointComment = useCallback(() => {
    const content = commentText.trim();
    if (!content || !onAddComment) return;
    const activeShot = getShotAtTime(currentTime);
    onAddComment({
      shotId: activeShot?.id,
      timeSeconds: Math.max(0, currentTime),
      content,
    });
    setCommentText('');
    setShowCommentComposer(false);
  }, [commentText, currentTime, getShotAtTime, onAddComment]);

  const currentRenderOptions = useCallback((): PreviewRenderOptions => ({
    ...renderOptions,
    previewDraft: {
      shots: safeShots.map((shot) => ({
        id: shot.id,
        duration: shot.duration,
        hidden: Boolean((shot as TimelineShot & { hidden?: boolean }).hidden),
        status: shot.previewStatus || 'keep',
      })),
      updatedAt: Date.now(),
    },
  }), [renderOptions, safeShots]);

  const chooseReplacementImage = useCallback((shot: TimelineShot) => {
    if (disabled || !onReplaceShot) return;
    replaceTargetRef.current = shot;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  }, [disabled, onReplaceShot]);

  const handleReplacementImage = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Keep the hidden input usable from keyboard/test automation too: when
    // no button click established a target, use the active timeline shot.
    const shot = replaceTargetRef.current
      || safeShots.find((item) => item.id === activeShotId)
      || safeShots[0];
    replaceTargetRef.current = null;
    if (file && shot && onReplaceShot) onReplaceShot(shot, file);
  }, [activeShotId, onReplaceShot, safeShots]);

  const formatDuration = (s?: number) => {
    if (!s) return '';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const formatShortDuration = (s: number) => {
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m${Math.floor(s % 60)}s`;
  };

  const autoAdvanceRef = useRef(false);
  // 保持 autoAdvanceRef 与 state 同步
  const setAutoAdvanceWithRef = useCallback((val: boolean) => {
    autoAdvanceRef.current = val;
    setAutoAdvance(val);
  }, []);

  // 播放单个镜头音频
  const handlePlayShotAudio = useCallback((shot: TimelineShot) => {
    if (!shot.audioUrl) return;

    if (playingShotId === shot.id) {
      audioRef.current?.pause();
      setPlayingShotId(null);
      setAutoAdvanceWithRef(false);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }

    const audio = new Audio(shot.audioUrl);
    const currentShotId = shot.id;
    const currentShots = visibleShots;
    audio.onended = () => {
      setPlayingShotId(null);
      if (autoAdvanceRef.current) {
        const currentIdx = currentShots.findIndex(s => s.id === currentShotId);
        if (currentIdx >= 0 && currentIdx < currentShots.length - 1) {
          handlePlayShotAudio(currentShots[currentIdx + 1]);
        } else {
          setAutoAdvanceWithRef(false);
        }
      }
    };
    audio.play().catch(() => {});
    audioRef.current = audio;
    setPlayingShotId(shot.id);
    onPlayShot?.(shot.id);
  }, [playingShotId, visibleShots, onPlayShot, setAutoAdvanceWithRef]);

  // 连续播放全部
  const handlePlayAll = useCallback(() => {
    if (visibleShots.length === 0) return;
    setAutoAdvanceWithRef(true);
    handlePlayShotAudio(visibleShots[0]);
  }, [visibleShots, handlePlayShotAudio, setAutoAdvanceWithRef]);

  // 停止播放
  const handleStop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingShotId(null);
    setAutoAdvanceWithRef(false);
  }, [setAutoAdvanceWithRef]);

  // 清理
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = isMuted;
    }
  }, [isMuted, playbackRate]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) videoRef.current.muted = nextMuted;
  }, [isMuted]);

  const enterFullscreen = useCallback(() => {
    const element = playerShellRef.current;
    if (!element) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
      return;
    }
    void element.requestFullscreen?.();
  }, []);

  return (
    <div className="composite-preview-panel">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        aria-label="选择替换镜头图片"
        onChange={handleReplacementImage}
        style={{ display: 'none' }}
      />
      <PreviewHeaderPortal target={previewHeaderTarget}>
        <div className="preview-panel-inline-header">
          <span className="preview-panel-inline-title">
            {title || '视频合成'}
          </span>
          {hasShots && (
            <div className="preview-panel-header-actions">
              <button
                type="button"
                onClick={() => setShowSettings((current) => !current)}
                aria-label={showSettings ? '收起预览设置' : '打开预览设置'}
                title={showSettings ? '收起预览设置' : '打开预览设置'}
                className="preview-panel-header-icon"
                data-active={showSettings ? 'true' : undefined}
              >
                <Settings size={14} />
              </button>
            </div>
          )}
        </div>
      </PreviewHeaderPortal>

      {showSettings && hasShots && (
        <div className="composite-preview-panel__settings">
          <label style={settingLabelStyle}>
            每镜时长
            <Select
              aria-label="每镜时长"
              value={renderOptions.durationPerShot}
              onChange={(event) => setRenderOptions((current) => ({ ...current, durationPerShot: Number(event.target.value) }))}
              style={settingSelectStyle}
            >
              <option value={2}>2 秒</option>
              <option value={3}>3 秒</option>
              <option value={4}>4 秒</option>
              <option value={5}>5 秒</option>
            </Select>
          </label>
          <label style={settingLabelStyle}>
            转场
            <Select
              aria-label="转场效果"
              value={renderOptions.transitionType}
              onChange={(event) => setRenderOptions((current) => ({ ...current, transitionType: event.target.value }))}
              style={settingSelectStyle}
            >
              <option value="fade">淡入淡出</option>
              <option value="dissolve">溶解</option>
              <option value="wipe">擦除</option>
              <option value="slide">滑动</option>
              <option value="none">无转场</option>
            </Select>
          </label>
          <label style={settingLabelStyle}>
            字幕样式
            <Select
              aria-label="字幕样式"
              value={renderOptions.subtitleEnabled ? renderOptions.subtitleStyle : 'none'}
              onChange={(event) => setRenderOptions((current) => ({
                ...current,
                subtitleEnabled: event.target.value !== 'none',
                subtitleStyle: event.target.value === 'none' ? current.subtitleStyle : event.target.value,
              }))}
              style={settingSelectStyle}
            >
              <option value="bottom">底部居中</option>
              <option value="bottom-left">左下角</option>
              <option value="top">顶部居中</option>
              <option value="none">关闭字幕</option>
            </Select>
          </label>
          <label style={settingLabelStyle}>
            帧率
            <Select
              aria-label="帧率"
              value={renderOptions.fps}
              onChange={(event) => setRenderOptions((current) => ({ ...current, fps: Number(event.target.value) }))}
              style={settingSelectStyle}
            >
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </Select>
          </label>
          <label style={{ ...settingLabelStyle, gridColumn: '1 / -1' }}>
            背景音乐地址
            <input
              aria-label="背景音乐地址"
              value={renderOptions.backgroundMusic || ''}
              onChange={(event) => {
                const value = event.target.value.trim();
                setRenderOptions((current) => ({ ...current, backgroundMusic: value }));
                onDisplayOptionsChange?.({ backgroundMusic: value });
              }}
              placeholder="可选，填写可访问的音频 URL"
              style={settingInputStyle}
            />
          </label>
          <label style={settingLabelStyle}>
            预览画幅
            <Select
              aria-label="预览画幅"
              value={displayAspectRatio}
              onChange={(event) => {
                const value = event.target.value as NonNullable<PreviewRenderOptions['aspectRatio']>;
                setDisplayAspectRatio(value);
                setRenderOptions((current) => ({ ...current, aspectRatio: value }));
                onDisplayOptionsChange?.({ aspectRatio: value });
              }}
              style={settingSelectStyle}
            >
              <option value="16:9">横屏 16:9</option>
              <option value="9:16">竖屏 9:16</option>
              <option value="1:1">方屏 1:1</option>
              <option value="4:5">社媒 4:5</option>
            </Select>
          </label>
          <label style={settingLabelStyle}>
            声音试听
            <Select
              aria-label="声音试听模式"
              value={audioMode}
              onChange={(event) => {
                const value = event.target.value as NonNullable<PreviewRenderOptions['audioMode']>;
                setAudioMode(value);
                setIsMuted(value !== 'all');
                setRenderOptions((current) => ({ ...current, audioMode: value }));
                onDisplayOptionsChange?.({ audioMode: value });
              }}
              style={settingSelectStyle}
            >
              <option value="all">画面 + 全部声音</option>
              <option value="dialogue">只听对白</option>
              <option value="silent">静音看画面</option>
            </Select>
          </label>
          <label style={{ ...settingLabelStyle, gridColumn: '1 / -1', flexDirection: 'row', alignItems: 'center', gap: 'var(--spacing-2)' }}>
            <input
              type="checkbox"
              aria-label="启用配音"
              checked={renderOptions.ttsEnabled}
              onChange={(event) => setRenderOptions((current) => ({ ...current, ttsEnabled: event.target.checked }))}
            />
            合成时启用配音
          </label>
          <label style={{ ...settingLabelStyle, gridColumn: '1 / -1', flexDirection: 'row', alignItems: 'center', gap: 'var(--spacing-2)' }}>
            <input
              type="checkbox"
              aria-label="显示字幕"
              checked={subtitleVisible}
              onChange={(event) => {
                setSubtitleVisible(event.target.checked);
                setRenderOptions((current) => ({ ...current, subtitleEnabled: event.target.checked }));
                onDisplayOptionsChange?.({ subtitleVisible: event.target.checked });
              }}
            />
            预览时显示字幕
          </label>
          <div style={{ gridColumn: '1 / -1', fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
            画幅、声音和字幕是预览显示控制；其他参数影响下一次生成。
          </div>
        </div>
      )}

      {/* 镜头导航时间线 */}
      {hasShots && (
        <div className="composite-preview-panel__timeline-section">
          {/* 工具栏 */}
          <div className="composite-preview-panel__timeline-toolbar">
            <button
              onClick={() => setShowTimeline(!showTimeline)}
              className={`composite-preview-panel__tool-button${showTimeline ? ' is-active' : ''}`}
            >
              <List size={12} />
              {showTimeline ? '收起时间线' : '展开时间线'}
            </button>
            {showTimeline && safeShots.length > 0 && !hasVideo && (
              <>
                <button
                  onClick={autoAdvance ? handleStop : handlePlayAll}
                  className="composite-preview-panel__tool-button"
                >
                  {autoAdvance ? <Square size={12} /> : <Play size={12} />}
                  {autoAdvance ? '停止播放' : '连续播放'}
                </button>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', alignSelf: 'center' }}>
                  共 {safeShots.length} 镜 · 约 {formatShortDuration(totalDuration)}
                </span>
              </>
            )}
            {hasVideo && (
              <>
                <button
                  onClick={handlePreviousShot}
                  title="上一镜"
                  aria-label="上一镜"
                  style={iconButtonStyle}
                >
                  <SkipBack size={14} />
                </button>
                <button
                  onClick={handleNextShot}
                  title="下一镜"
                  aria-label="下一镜"
                  style={iconButtonStyle}
                >
                  <SkipForward size={14} />
                </button>
                <button
                  onClick={toggleLoop}
                  title={loopShotId ? '关闭单镜循环' : '循环当前镜头'}
                  aria-label={loopShotId ? '关闭单镜循环' : '循环当前镜头'}
                  style={{
                    ...iconButtonStyle,
                    color: loopShotId ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                    background: loopShotId ? 'var(--color-accent-muted)' : 'transparent',
                  }}
                >
                  <Repeat size={14} />
                </button>
                <button
                  onClick={() => {
                    setRangeMode((current) => !current);
                    setRangePlaying(false);
                  }}
                  title={rangeMode ? '退出区间选择' : '选择播放区间'}
                  aria-label={rangeMode ? '退出区间选择' : '选择播放区间'}
                  style={{
                    ...iconButtonStyle,
                    color: rangeMode ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                    background: rangeMode ? 'var(--color-accent-muted)' : 'transparent',
                  }}
                >
                  <SlidersHorizontal size={14} />
                </button>
                {selectedRangeShots.length > 0 && (
                  <button
                    onClick={rangePlaying ? () => setRangePlaying(false) : handlePlaySelectedRange}
                    title={rangePlaying ? '暂停选定区间' : '播放选定区间'}
                    aria-label={rangePlaying ? '暂停选定区间' : '播放选定区间'}
                    style={{
                      ...iconButtonStyle,
                      color: 'var(--color-accent)',
                      background: 'var(--color-accent-muted)',
                    }}
                  >
                    {rangePlaying ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                )}
                <Select
                  aria-label="播放速度"
                  value={playbackRate}
                  onChange={(event) => setPlaybackRate(Number(event.target.value))}
                  style={speedSelectStyle}
                >
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1x</option>
                  <option value={1.5}>1.5x</option>
                </Select>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)', alignSelf: 'center', marginLeft: 'auto' }}>
                  {formatDuration(currentTime)} / {formatDuration(duration || totalDuration)}
                </span>
              </>
            )}
          </div>

          {hasVideo && (rangeMode || selectedRangeShots.length > 0) && (
            <div role="status" className="composite-preview-panel__range-status">
              <span>
                {selectedRangeShots.length > 0
                  ? `已选第 ${selectedRangeShots[0].shotNo}-${selectedRangeShots[selectedRangeShots.length - 1].shotNo} 镜 · ${formatShortDuration(selectedRangeDuration)}`
                  : '选择起始镜头 · 选择结束镜头'}
              </span>
              {selectedRangeShots.length > 0 && (
                <button
                  onClick={clearSelectedRange}
                  aria-label="清除播放区间"
                  style={compactToolButtonStyle}
                >
                  清除
                </button>
              )}
            </div>
          )}

          <div className={`composite-preview-panel__draft-controls${draftDirty ? ' is-dirty' : ''}`}>
            <SlidersHorizontal size={14} style={{ color: draftDirty ? 'var(--color-accent)' : 'var(--color-text-tertiary)' }} />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginRight: 2 }}>
              {draftDirty ? '预览草稿已修改' : '预览草稿'}
            </span>
            <Select
              aria-label="按章节筛选"
              value={filterChapter}
              onChange={(event) => setFilterChapter(event.target.value)}
              style={compactSelectStyle}
            >
              <option value="all">全部章节</option>
              {chapters.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
            <Select
              aria-label="按状态筛选"
              value={filterStatus}
              onChange={(event) => setFilterStatus(event.target.value as 'all' | PreviewDraftShotStatus)}
              style={compactSelectStyle}
            >
              <option value="all">全部状态</option>
              <option value="keep">保留</option>
              <option value="revise">待改</option>
              <option value="discard">废弃</option>
            </Select>
            <button
              onClick={() => setShowSafeArea((value) => !value)}
              aria-label={showSafeArea ? '隐藏安全区域' : '显示安全区域'}
              title={showSafeArea ? '隐藏安全区域' : '显示安全区域'}
              style={{ ...compactToolButtonStyle, color: showSafeArea ? 'var(--color-accent)' : 'var(--color-text-tertiary)' }}
            >
              安全区
            </button>
            {draftDirty && (
              <>
                <button
                  onClick={() => {
                    setDraftShots(sourceShots);
                    setDraftDirty(false);
                    onDraftChange?.({ shots: [], updatedAt: Date.now() });
                  }}
                  aria-label="撤销预览草稿"
                  style={compactToolButtonStyle}
                >
                  <RotateCcw size={12} /> 撤销
                </button>
                <button
                  onClick={() => {
                    setDraftDirty(false);
                    onApplyDraft?.({
                      shots: safeShots.map((shot) => ({
                        id: shot.id,
                        duration: shot.duration,
                        hidden: Boolean((shot as TimelineShot & { hidden?: boolean }).hidden),
                        status: shot.previewStatus || 'keep',
                      })),
                      updatedAt: Date.now(),
                    });
                  }}
                  aria-label="应用预览草稿"
                  style={{ ...compactToolButtonStyle, background: 'var(--color-accent)', color: 'var(--color-accent-contrast)', borderColor: 'transparent' }}
                >
                  <Check size={12} /> 应用草稿
                </button>
              </>
            )}
          </div>

          {/* 时间线列表 */}
          {showTimeline && (
            <div className="composite-preview-panel__timeline-list">
              {filteredShots.map((shot) => {
                const isCurrentShot = activeShotId === shot.id;
                const isSelectedShot = selectedShotId === shot.id;
                const isHidden = Boolean((shot as TimelineShot & { hidden?: boolean }).hidden);
                const shotStatus = shot.previewStatus || 'keep';
                return (
                  <div
                    key={shot.id}
                    className={`composite-preview-panel__timeline-row${isCurrentShot ? ' is-current' : ''}${isSelectedShot ? ' is-selected' : ''}${rangeStartShotId === shot.id || rangeEndShotId === shot.id ? ' is-range-boundary' : ''}${isHidden ? ' is-hidden' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`第 ${shot.shotNo} 镜${isCurrentShot ? '，当前播放' : ''}`}
                    onClick={() => {
                      if (!isHidden && shotStatus !== 'discard') {
                        if (rangeMode) handleRangeShotSelect(shot.id);
                        else jumpToShot(shot.id);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (!isHidden && shotStatus !== 'discard') {
                          if (rangeMode) handleRangeShotSelect(shot.id);
                          else jumpToShot(shot.id);
                        }
                      }
                    }}
                  >
                    {/* 镜号 */}
                    <span className="composite-preview-panel__timeline-number">
                      {shot.shotNo}
                    </span>

                    {/* 缩略图 */}
                    <div className="composite-preview-panel__timeline-thumb">
                      {shot.imageUrl ? (
                        <img src={shot.imageUrl} alt="" />
                      ) : (
                        <Film size={14} />
                      )}
                    </div>

                    {/* 描述 */}
                    <div className="composite-preview-panel__timeline-copy">
                      <div className="composite-preview-panel__timeline-description">
                        {shot.description}
                      </div>
                      {shot.dialogue && (
                        <div className="composite-preview-panel__timeline-dialogue">
                          {shot.chapterTitle ? `${shot.chapterTitle} · ` : ''}{shot.dialogue}
                        </div>
                      )}
                    </div>

                    {/* 时长 */}
                    <Select
                      aria-label={`第 ${shot.shotNo} 镜时长`}
                      value={shot.duration || 3}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => updateDraftShot(shot.id, { duration: Number(event.target.value) })}
                      style={durationSelectStyle}
                    >
                      {[1, 2, 3, 4, 5, 6, 8].map((seconds) => (
                        <option key={seconds} value={seconds}>{seconds}s</option>
                      ))}
                    </Select>

                    <Select
                      aria-label={`第 ${shot.shotNo} 镜状态`}
                      value={shotStatus}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => updateDraftShot(shot.id, { previewStatus: event.target.value as PreviewDraftShotStatus })}
                      style={durationSelectStyle}
                    >
                      <option value="keep">保留</option>
                      <option value="revise">待改</option>
                      <option value="discard">废弃</option>
                    </Select>

                    <div className="composite-preview-panel__timeline-actions">
                      <button
                        onClick={(event) => { event.stopPropagation(); moveDraftShot(shot.id, -1); }}
                        aria-label={`第 ${shot.shotNo} 镜上移`}
                        title="上移"
                        className="composite-preview-panel__timeline-button"
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        onClick={(event) => { event.stopPropagation(); moveDraftShot(shot.id, 1); }}
                        aria-label={`第 ${shot.shotNo} 镜下移`}
                        title="下移"
                        className="composite-preview-panel__timeline-button"
                      >
                        <ChevronDown size={12} />
                      </button>
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          updateDraftShot(shot.id, { hidden: !isHidden });
                        }}
                        aria-label={isHidden ? `恢复第 ${shot.shotNo} 镜` : `隐藏第 ${shot.shotNo} 镜`}
                        title={isHidden ? '恢复镜头' : '隐藏镜头'}
                        className="composite-preview-panel__timeline-button"
                      >
                        {isHidden ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                      {onRequestEdit && (
                        <button
                          onClick={(event) => { event.stopPropagation(); onRequestEdit(shot); }}
                          aria-label={`让 AI 修改第 ${shot.shotNo} 镜`}
                          title="让 AI 修改"
                          className="composite-preview-panel__timeline-button"
                        >
                          <MessageSquare size={12} />
                        </button>
                      )}
                      {onRegenerateShot && (
                        <button
                          onClick={(event) => { event.stopPropagation(); onRegenerateShot(shot); }}
                          aria-label={`重新生成第 ${shot.shotNo} 镜`}
                          title="重新生成画面"
                          className="composite-preview-panel__timeline-button"
                          disabled={disabled}
                        >
                          <RefreshCw size={12} />
                        </button>
                      )}
                      {onReplaceShot && (
                        <button
                          onClick={(event) => { event.stopPropagation(); chooseReplacementImage(shot); }}
                          aria-label={`替换第 ${shot.shotNo} 镜图片`}
                          title="替换图片"
                          className="composite-preview-panel__timeline-button"
                          disabled={disabled}
                        >
                          <Upload size={12} />
                        </button>
                      )}
                    </div>

                    {/* 配音播放按钮 */}
                    {shot.audioUrl ? (
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          handlePlayShotAudio(shot);
                        }}
                        title={isCurrentShot ? '停止' : '播放配音'}
                        className={`composite-preview-panel__audio-button${isCurrentShot ? ' is-playing' : ''}`}
                      >
                        {isCurrentShot ? <Square size={12} /> : <Play size={12} />}
                      </button>
                    ) : (
                      <span className="composite-preview-panel__audio-button-placeholder" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 视频播放器（合成后） */}
      {hasVideo && (
        <>
          <div
            className="composite-preview-panel__player"
            ref={playerShellRef}
            onClick={() => {
              const video = videoRef.current;
              if (!video) return;
              if (video.paused) {
                void video.play().catch(() => {});
              } else {
                video.pause();
              }
            }}
          >
            <video
              ref={videoRef}
              src={videoUrl}
              poster={thumbnailUrl}
              muted={isMuted || audioMode !== 'all'}
              className={`composite-preview-panel__video composite-preview-panel__video--${displayAspectRatio.replace(':', '-')}`}
              onTimeUpdate={handleVideoTimeUpdate}
              onPlay={() => setIsPlaying(true)}
              onPause={() => {
                setIsPlaying(false);
                setRangePlaying(false);
              }}
              onEnded={() => {
                setIsPlaying(false);
                setRangePlaying(false);
                setActiveShotId(null);
              }}
            />
            {showSafeArea && (
              <div
                aria-label="安全区域参考线"
                style={{
                  position: 'absolute',
                  inset: displayAspectRatio === '9:16' ? '0 18%' : displayAspectRatio === '1:1' ? '0 16%' : '8%',
                  border: '1px dashed var(--color-text-primary)',
                  boxShadow: 'var(--shadow-media-safe-area)',
                  pointerEvents: 'none',
                }}
              />
            )}
            {!isPlaying && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-overlay-soft)' }}>
                <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--color-accent-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}>
                  <Play size={20} color="var(--color-media-text-primary)" style={{ marginLeft: 2 }} />
                </div>
              </div>
            )}
          </div>
          <div className="composite-preview-panel__player-controls">
            <button
              onClick={() => {
                const video = videoRef.current;
                if (!video) return;
                if (video.paused) void video.play().catch(() => {});
                else video.pause();
              }}
              aria-label={isPlaying ? '暂停视频' : '播放视频'}
              style={iconButtonStyle}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button
              onClick={toggleMute}
              aria-label={isMuted ? '打开声音' : '静音视频'}
              title={isMuted ? '打开声音' : '静音视频'}
              style={iconButtonStyle}
            >
              {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button
              onClick={enterFullscreen}
              aria-label="全屏预览"
              title="全屏预览"
              style={iconButtonStyle}
            >
              <Maximize2 size={14} />
            </button>
            <div style={{ flex: 1, height: 4, borderRadius: 'var(--r-full)', background: 'var(--color-border-subtle)', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: '100%',
                  transform: `scaleX(${Math.min(1, currentTime / Math.max(1, duration || totalDuration))})`,
                  transformOrigin: 'left center',
                  background: 'var(--color-accent)',
                  transition: 'transform 0.1s linear',
                }}
              />
            </div>
            {loopShotId && (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)', whiteSpace: 'nowrap' }}>
                循环第 {safeShots.find((shot) => shot.id === loopShotId)?.shotNo} 镜
              </span>
            )}
          </div>
          {hasVideo && onAddComment && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-2)', marginBottom: 'var(--spacing-2)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowCommentComposer((value) => !value)}
                aria-label="添加时间点评论"
                style={{
                  ...compactToolButtonStyle,
                  color: showCommentComposer ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                  background: showCommentComposer ? 'var(--color-accent-muted)' : 'transparent',
                }}
              >
                <MessageSquare size={12} /> 评论此处
              </button>
              {timepointComments.length > 0 && (
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
                  {timepointComments.length} 条时间点评论
                </span>
              )}
            </div>
          )}
          {showCommentComposer && onAddComment && (
            <div
              role="group"
              aria-label="时间点评论编辑"
              style={{
                display: 'flex',
                gap: 'var(--spacing-2)',
                alignItems: 'center',
                marginBottom: 'var(--spacing-2)',
                padding: 'var(--spacing-2)',
                borderRadius: 'var(--r-md)',
                background: 'var(--color-bg-tertiary)',
                border: '1px solid var(--color-border-subtle)',
              }}
            >
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)', whiteSpace: 'nowrap' }}>
                {formatDuration(currentTime)}
              </span>
              <input
                className="composite-inline-input"
                aria-label="时间点评论内容"
                value={commentText}
                onChange={(event) => setCommentText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    submitTimepointComment();
                  }
                }}
                placeholder="写下这个时间点的问题或修改意见"
                style={{ ...settingInputStyle, flex: 1 }}
              />
              <button
                type="button"
                aria-label="提交时间点评论"
                onClick={submitTimepointComment}
                disabled={!commentText.trim()}
                style={{ ...compactToolButtonStyle, ...disabledStyle(!commentText.trim()), background: 'var(--color-accent)', color: 'var(--color-accent-contrast)' }}
              >
                <Check size={12} />
              </button>
            </div>
          )}
          {timepointComments.length > 0 && (
            <div style={{ display: 'flex', gap: 'var(--spacing-1)', flexWrap: 'wrap', marginBottom: 'var(--spacing-2)' }}>
              {timepointComments.map((comment) => (
                <button
                  type="button"
                  key={comment.id}
                  onClick={() => jumpToTime(Number(comment.timeSeconds))}
                  title={[
                    comment.chapterTitle,
                    comment.shotDescription,
                    comment.dialogue ? `对白：${comment.dialogue}` : '',
                    comment.content,
                  ].filter(Boolean).join(' · ')}
                  style={{
                    maxWidth: 220,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    padding: '3px var(--spacing-2)',
                    borderRadius: 'var(--r-full)',
                    border: '1px solid var(--color-border-subtle)',
                    background: 'var(--color-bg-tertiary)',
                    color: 'var(--color-text-secondary)',
                    fontSize: 'var(--text-xs)',
                    cursor: 'pointer',
                  }}
                >
                  {formatDuration(Number(comment.timeSeconds))} · {comment.content}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* 空状态 */}
      {!hasVideo && !hasShots && (
        <div className="composite-preview-panel__empty">
          <strong>暂无可合成内容</strong>
          <span>需要分镜和画面</span>
        </div>
      )}

      {!hasVideo && hasShots && missingImageCount > 0 && (
        <div className="composite-preview-panel__notice">
          已有画面优先 · 跳过 {missingImageCount} 个镜头
        </div>
      )}

          {hasShots && onGenerateVariant && (
        <div className="composite-preview-panel__variants">
          <div className="composite-preview-panel__variants-heading">
            <Wand2 size={14} />
            一键做出可传播版本
          </div>
          {[
            { type: 'trailer', label: '15 秒预告', targetDuration: 15 },
            { type: 'trailer', label: '30 秒预告', targetDuration: 30 },
            { type: 'character-highlight', label: '角色高光' },
            { type: 'quote-card', label: '名台词卡' },
          ].map((variant) => (
            <button
              key={`${variant.type}-${variant.label}`}
              onClick={() => onGenerateVariant(variant)}
              className="composite-preview-panel__variant-button"
            >
              {variant.label}
            </button>
          ))}
        </div>
      )}

      {/* 操作按钮 */}
      <div className="composite-preview-panel__actions">
        {!hasVideo && onGenerate && (
          <button
            onClick={() => onGenerate(currentRenderOptions())}
            title={!canGenerate ? (hasShots ? '需要已生成画面' : '需要分镜') : undefined}
            className="composite-preview-panel__action composite-preview-panel__action--primary"
            disabled={disabled || !canGenerate}
          >
            {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Play size={14} />} {canGenerate ? '开始合成' : '暂无可合成画面'}
          </button>
        )}
        {hasVideo && onRegenerate && (
          <button onClick={() => onRegenerate(currentRenderOptions())} className="composite-preview-panel__action" disabled={disabled}>
            {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <RefreshCw size={14} />} 重新合成
          </button>
        )}
        {hasVideo && onConfirm && (
          <button onClick={onConfirm} className="composite-preview-panel__action composite-preview-panel__action--primary" disabled={disabled}>
            {disabled ? <Loader2 size={14} style={spinStyle(disabled)} /> : <Check size={14} />} 确认
          </button>
        )}
        {hasVideo && onDownload && (
          <button onClick={onDownload} className="composite-preview-panel__action composite-preview-panel__action--download" disabled={disabled}>
            <Download size={14} /> 下载视频
          </button>
        )}
      </div>
    </div>
  );
};

const iconButtonStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'transparent',
  color: 'var(--color-text-secondary)',
  cursor: 'pointer',
  flexShrink: 0,
};

const speedSelectStyle: React.CSSProperties = {
  height: 28,
  padding: '0 var(--spacing-1)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'var(--color-bg-primary)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
  cursor: 'pointer',
};

const compactSelectStyle: React.CSSProperties = {
  height: 26,
  maxWidth: 118,
  padding: '0 var(--spacing-1)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'var(--color-bg-primary)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
};

const compactToolButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  height: 26,
  padding: '0 var(--spacing-2)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'transparent',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const durationSelectStyle: React.CSSProperties = {
  height: 26,
  padding: '0 2px',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'var(--color-bg-primary)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
  flexShrink: 0,
};

const settingLabelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--spacing-1)',
  color: 'var(--color-text-secondary)',
  fontSize: 'var(--text-xs)',
};

const settingSelectStyle: React.CSSProperties = {
  width: '100%',
  height: 28,
  padding: '0 var(--spacing-2)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'var(--color-bg-primary)',
  color: 'var(--color-text-primary)',
  fontSize: 'var(--text-xs)',
};

const settingInputStyle: React.CSSProperties = {
  width: '100%',
  height: 28,
  padding: '0 var(--spacing-2)',
  borderRadius: 'var(--r-sm)',
  border: '1px solid var(--color-border-subtle)',
  background: 'var(--color-bg-primary)',
  color: 'var(--color-text-primary)',
  fontSize: 'var(--text-xs)',
  boxSizing: 'border-box',
};

// ── Helpers ──────────────────────────────────────────────────────────
function spinStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { animation: 'spin 1s linear infinite' };
}

function disabledStyle(disabled?: boolean): React.CSSProperties {
  if (!disabled) return {};
  return { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'none' };
}

export default CompositePanel;
