import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowLeftRight,
  AlertTriangle,
  AudioLines,
  BookmarkPlus,
  Captions,
  Check,
  Copy,
  ClipboardPaste,
  ChevronDown,
  Download,
  Film,
  GripVertical,
  GripHorizontal,
  LoaderCircle,
  Lock,
  Layers,
  LocateFixed,
  Magnet,
  Maximize2,
  MoreHorizontal,
  MoveLeft,
  MoveRight,
  CopyPlus,
  ListPlus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Redo2,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Scissors,
  Settings2,
  Save,
  Trash2,
  Undo2,
  Unlock,
  Eye,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  FileDown,
  FolderOpen,
  MessageSquare,
  Palette,
  Share2,
  Type,
  Upload,
  Square,
  Move,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import SEO from '../../components/SEO/SEO';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import WorkflowNav from '../../components/WorkflowNav/WorkflowNav';
import MentionInput from '../../components/MentionInput/MentionInput';
import './VideoStudio.css';

const ASPECTS = {
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 960, height: 960 },
};
const EXPORT_FRAME_RATES = [24, 30, 60];
const EXPORT_BITRATES = {
  standard: 6000000,
  high: 12000000,
};
const CLIP_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const DEFAULT_TRANSITION_DURATION = 0.35;
const DEFAULT_TRANSITION_TYPE = 'cut';
const TIMELINE_TRACK_GUTTER_WIDTH = 44;
const TIMELINE_RULER_STEPS = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
const TIMELINE_GUTTER_WIDTH = 40;
const TIMELINE_TRACK_PADDING = 6;
const VIDEO_STUDIO_DRAFT_VERSION = 2;
const AUDIO_TRACK_TYPES = ['voice', 'music', 'sfx'];
const VIDEO_FILTERS = {
  none: 'none',
  soft: 'brightness(1.04) saturate(0.92)',
  mono: 'grayscale(1) contrast(1.08)',
  warm: 'sepia(0.22) saturate(1.15)',
  cool: 'saturate(0.86) hue-rotate(10deg)',
  blur: 'blur(1.4px)',
};
const EXPORT_PRESETS = {
  landscape: { aspectRatio: '16:9', frameRate: 30, quality: 'high' },
  portrait: { aspectRatio: '9:16', frameRate: 30, quality: 'high' },
  square: { aspectRatio: '1:1', frameRate: 30, quality: 'standard' },
  master: { aspectRatio: '16:9', frameRate: 60, quality: 'high' },
};
const ZOOM_PRESETS = [100, 115, 130, 150];
const SHAPE_TYPES = ['arrow', 'box', 'badge'];
const CAPTION_POSITIONS = ['top', 'center', 'bottom'];
const DEFAULT_CAPTION_STYLE = {
  fontSize: 28,
  color: '#ffffff',
  background: '#080a0e',
  backgroundOpacity: 78,
  position: 'bottom',
};
const CAPTION_PRESETS = {
  clean: {
    fontSize: 28,
    color: '#ffffff',
    background: '#080a0e',
    backgroundOpacity: 78,
    position: 'bottom',
  },
  social: {
    fontSize: 36,
    color: '#ffffff',
    background: '#080a0e',
    backgroundOpacity: 94,
    position: 'bottom',
  },
  minimal: {
    fontSize: 26,
    color: '#ffffff',
    background: '#000000',
    backgroundOpacity: 0,
    position: 'bottom',
  },
};

function formatTime(value) {
  const seconds = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function formatSrtTime(value) {
  const milliseconds = Math.max(0, Math.round((Number(value) || 0) * 1000));
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor((milliseconds % 3600000) / 60000);
  const seconds = Math.floor((milliseconds % 60000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(remainder).padStart(3, '0')}`;
}

function getTimelineRulerStep(zoom) {
  const minimumStep = 58 / Math.max(24, Number(zoom) || 24);
  return TIMELINE_RULER_STEPS.find(step => step >= minimumStep)
    || TIMELINE_RULER_STEPS[TIMELINE_RULER_STEPS.length - 1];
}

function getVideoSource(video) {
  return String(video?.src || video?.url || video?.videoUrl || '').trim();
}

function normalizeVideo(video, index, source) {
  const src = getVideoSource(video);
  if (!src) return null;
  return {
    id: String(video.id || `${source}-video-${index}`),
    src,
    poster: String(video.poster || video.thumbnail || video.thumbnailUrl || '').trim(),
    title: String(video.title || video.label || `Video ${String(index + 1).padStart(2, '0')}`).trim(),
    meta: String(video.meta || video.model || '').trim(),
    source,
    sourceDuration: Number(video.duration) > 0 ? Number(video.duration) : 0,
    shotId: String(
      video.shotId
      || video.storyboardShotId
      || video.generationOptions?.storyboardShotId
      || '',
    ).trim(),
    storyboardId: String(
      video.storyboardId
      || video.generationOptions?.storyboardId
      || '',
    ).trim(),
    batchId: String(
      video.batchId
      || video.generationBatchId
      || video.generationOptions?.batchId
      || '',
    ).trim(),
    prompt: String(video.prompt || '').trim(),
    createdAt: video.createdAt || '',
    local: Boolean(video.local),
  };
}

function collectConversationVideos(conversation) {
  const workspace = conversation?.workspace || {};
  const shotMap = new Map(
    (Array.isArray(workspace.shots) ? workspace.shots : [])
      .map(shot => [String(shot?.id || '').trim(), shot])
      .filter(([id]) => Boolean(id)),
  );
  const sources = [
    ...(Array.isArray(workspace.videos) ? workspace.videos : [])
      .map((video, index) => normalizeVideo(video, index, 'workspace')),
    ...(Array.isArray(workspace.agentOutputs) ? workspace.agentOutputs : [])
      .filter(output => output?.type === 'video' && output?.src)
      .map((video, index) => normalizeVideo(video, index, 'generated')),
  ].filter(Boolean);
  const seen = new Set();
  return sources.filter(video => {
    if (seen.has(video.src)) return false;
    seen.add(video.src);
    return true;
  }).map(video => {
    const shot = shotMap.get(video.shotId);
    const groupType = video.shotId
      ? 'shot'
      : video.storyboardId
        ? 'storyboard'
        : video.batchId
          ? 'batch'
          : '';
    const groupId = video.shotId || video.storyboardId || video.batchId || '';
    const groupKey = groupType ? `${groupType}:${groupId}` : '';
    const groupLabel = String(shot?.title || '').trim();
    const groupDisplayId = String(shot?.scene || groupId).trim();
    return {
      ...video,
      groupKey,
      groupType,
      groupId,
      groupDisplayId,
      groupLabel,
      groupMeta: String(shot?.description || shot?.prompt || '').trim(),
    };
  });
}

function getClipDuration(clip, fallback = 4) {
  const sourceDuration = Number(clip?.sourceDuration) || 0;
  const start = Math.max(0, Number(clip?.trimIn) || 0);
  const end = clip?.trimOut == null
    ? sourceDuration
    : Math.min(sourceDuration || Number(clip.trimOut), Number(clip.trimOut));
  const duration = end - start;
  return duration > 0 ? duration / getClipSpeed(clip) : fallback;
}

function getClipSpeed(clip) {
  const speed = Number(clip?.speed);
  return CLIP_SPEEDS.includes(speed) ? speed : 1;
}

function getClipFade(clip, field) {
  const value = Number(clip?.[field]);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function getClipVolumeAtTime(clip, sourceTime) {
  const baseVolume = getClipVolume(clip);
  if (!baseVolume) return 0;
  const trimIn = Number(clip?.trimIn) || 0;
  const trimOut = clip?.trimOut == null
    ? Number(clip?.sourceDuration) || trimIn + getClipDuration(clip) * getClipSpeed(clip)
    : Number(clip.trimOut);
  const sourceDuration = Math.max(0.01, trimOut - trimIn);
  const elapsed = Math.max(0, Math.min(sourceDuration, (Number(sourceTime) || trimIn) - trimIn));
  const fadeIn = Math.min(sourceDuration / 2, getClipFade(clip, 'fadeIn'));
  const fadeOut = Math.min(sourceDuration / 2, getClipFade(clip, 'fadeOut'));
  const fadeInGain = fadeIn > 0 ? Math.min(1, elapsed / fadeIn) : 1;
  const fadeOutGain = fadeOut > 0 ? Math.min(1, (sourceDuration - elapsed) / fadeOut) : 1;
  return baseVolume * Math.min(fadeInGain, fadeOutGain);
}

function getClipVolume(clip) {
  if (clip?.muted) return 0;
  const volume = Number(clip?.volume);
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
}

function normalizeCaptionStyle(value) {
  const next = value && typeof value === 'object' ? value : {};
  return {
    fontSize: Math.min(56, Math.max(18, Number(next.fontSize) || DEFAULT_CAPTION_STYLE.fontSize)),
    color: String(next.color || DEFAULT_CAPTION_STYLE.color),
    background: String(next.background || DEFAULT_CAPTION_STYLE.background),
    backgroundOpacity: Math.min(
      100,
      Math.max(0, Number.isFinite(Number(next.backgroundOpacity))
        ? Number(next.backgroundOpacity)
        : DEFAULT_CAPTION_STYLE.backgroundOpacity),
    ),
    position: CAPTION_POSITIONS.includes(next.position) ? next.position : DEFAULT_CAPTION_STYLE.position,
  };
}

function hexToRgba(value, opacity = 1) {
  const color = String(value || '').trim();
  const match = color.match(/^#([0-9a-f]{6})$/i);
  if (!match) return `rgba(8, 10, 14, ${Math.min(1, Math.max(0, opacity))})`;
  const hex = match[1];
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.min(1, Math.max(0, opacity))})`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getAudioTrackVolumeAtTime(track, sequenceTime) {
  if (track?.muted) return 0;
  const start = Math.max(0, Number(track?.start) || 0);
  const duration = Math.max(0.01, Number(track?.duration) || 0.01);
  const localTime = (Number(sequenceTime) || 0) - start;
  if (localTime < 0 || localTime > duration) return 0;
  const volume = Math.min(1, Math.max(0, Number(track?.volume) || 0));
  if (!volume) return 0;
  const fadeIn = Math.min(duration / 2, Math.max(0, Number(track?.fadeIn) || 0));
  const fadeOut = Math.min(duration / 2, Math.max(0, Number(track?.fadeOut) || 0));
  const fadeInGain = fadeIn > 0 ? Math.min(1, localTime / fadeIn) : 1;
  const fadeOutGain = fadeOut > 0 ? Math.min(1, (duration - localTime) / fadeOut) : 1;
  return volume * Math.min(fadeInGain, fadeOutGain);
}

function getTransitionType(timeline, index) {
  return timeline[index]?.transitionType || DEFAULT_TRANSITION_TYPE;
}

function getTransitionDuration(timeline, index) {
  const current = timeline[index];
  const next = timeline[index + 1];
  if (!current || !next) return 0;
  if (getTransitionType(timeline, index) === 'cut') return 0;
  const requestedDuration = Number(current.transitionDuration);
  return Math.min(
    Number.isFinite(requestedDuration) ? Math.max(0, requestedDuration) : DEFAULT_TRANSITION_DURATION,
    getClipDuration(current) / 2,
    getClipDuration(next) / 2,
  );
}

function getTimelineLayout(timeline) {
  let cursor = 0;
  return timeline.map((clip, index) => {
    const duration = getClipDuration(clip);
    const transitionDuration = getTransitionDuration(timeline, index);
    const start = cursor;
    const end = start + duration;
    cursor = end - transitionDuration;
    return {
      clip,
      index,
      duration,
      start,
      end,
      transitionDuration,
      transitionStart: end - transitionDuration,
    };
  });
}

function getTimelineDuration(timeline) {
  const layout = getTimelineLayout(timeline);
  return layout[layout.length - 1]?.end || 0;
}

function snapSequenceTime(timeline, value, threshold = 0.14) {
  const duration = getTimelineDuration(timeline);
  if (!duration) return 0;
  const candidates = [0, duration];
  getTimelineLayout(timeline).forEach(item => {
    candidates.push(item.start, item.end, item.transitionStart);
  });
  const closest = candidates.reduce((best, candidate) => (
    Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best
  ), candidates[0]);
  return Math.abs(closest - value) <= threshold ? closest : value;
}

function cloneTimeline(timeline) {
  return timeline.map(clip => ({ ...clip }));
}

function createTimelineClip(video) {
  return {
    ...video,
    trimIn: 0,
    trimOut: null,
    caption: '',
    volume: 1,
    muted: false,
    speed: 1,
    fadeIn: 0,
    fadeOut: 0,
    locked: false,
    transitionType: DEFAULT_TRANSITION_TYPE,
    transitionDuration: DEFAULT_TRANSITION_DURATION,
  };
}

function normalizeAudioTrack(track, index) {
  const src = String(track?.src || '').trim();
  if (!src) return null;
  const type = AUDIO_TRACK_TYPES.includes(track?.type) ? track.type : 'music';
  const duration = Math.max(0, Number(track?.duration) || 0);
  return {
    id: String(track.id || `audio-${index}`),
    src,
    title: String(track.title || `Audio ${index + 1}`).trim(),
    type,
    duration,
    start: Math.max(0, Number(track.start) || 0),
    volume: Number.isFinite(Number(track.volume))
      ? Math.min(1, Math.max(0, Number(track.volume)))
      : 1,
    muted: Boolean(track.muted),
    fadeIn: Math.max(0, Number(track.fadeIn) || 0),
    fadeOut: Math.max(0, Number(track.fadeOut) || 0),
    local: Boolean(track.local),
  };
}

function normalizeOverlayLayer(layer, index, totalDuration = 0) {
  const start = Math.max(0, Number(layer?.start) || 0);
  const end = Math.max(start + 0.1, Number(layer?.end) || Math.max(start + 2, totalDuration || start + 2));
  return {
    id: String(layer?.id || `overlay-${index}`),
    kind: layer?.kind === 'scene' ? 'scene' : layer?.kind === 'title' ? 'title' : 'text',
    title: String(layer?.title || '').trim(),
    body: String(layer?.body || '').trim(),
    start,
    end,
    position: ['top', 'center', 'bottom'].includes(layer?.position) ? layer.position : 'center',
    color: String(layer?.color || '#ffffff'),
    background: String(layer?.background || 'rgba(8,10,14,0.72)'),
  };
}

function normalizeZoomEffect(effect, index, totalDuration = 0) {
  const start = Math.max(0, Number(effect?.start) || 0);
  return {
    id: String(effect?.id || `zoom-${index}`),
    start,
    end: Math.max(start + 0.1, Number(effect?.end) || Math.max(start + 2, totalDuration || start + 2)),
    scale: ZOOM_PRESETS.includes(Number(effect?.scale)) ? Number(effect.scale) : 115,
    x: Number.isFinite(Number(effect?.x)) ? Number(effect.x) : 0,
    y: Number.isFinite(Number(effect?.y)) ? Number(effect.y) : 0,
  };
}

function normalizeShapeLayer(layer, index, totalDuration = 0) {
  const start = Math.max(0, Number(layer?.start) || 0);
  return {
    id: String(layer?.id || `shape-${index}`),
    kind: SHAPE_TYPES.includes(layer?.kind) ? layer.kind : 'box',
    start,
    end: Math.max(start + 0.1, Number(layer?.end) || Math.max(start + 2, totalDuration || start + 2)),
    label: String(layer?.label || '').trim(),
    color: String(layer?.color || '#ffcf5a'),
  };
}

function getActiveZoomEffect(effects, time) {
  return effects.find(effect => (
    time >= Number(effect.start) && time <= Number(effect.end)
  )) || null;
}

function normalizeVideoStudioDraft(value, library) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.timeline)) return null;
  const libraryBySource = new Map(
    (Array.isArray(library) ? library : []).map(video => [video.src, video]),
  );
  const timeline = value.timeline
    .map((savedClip, index) => {
      const source = libraryBySource.get(savedClip?.src) || {};
      const clip = {
        ...createTimelineClip({ ...source, ...savedClip }),
        ...savedClip,
        id: String(savedClip?.id || source.id || `saved-clip-${index}`),
        src: String(savedClip?.src || source.src || '').trim(),
        title: String(savedClip?.title || source.title || `Video ${index + 1}`).trim(),
        trimIn: Math.max(0, Number(savedClip?.trimIn) || 0),
        trimOut: savedClip?.trimOut == null ? null : Math.max(0, Number(savedClip.trimOut) || 0),
        volume: Number.isFinite(Number(savedClip?.volume))
          ? Math.min(1, Math.max(0, Number(savedClip.volume)))
          : 1,
        muted: Boolean(savedClip?.muted),
        speed: getClipSpeed(savedClip),
        fadeIn: getClipFade(savedClip, 'fadeIn'),
        fadeOut: getClipFade(savedClip, 'fadeOut'),
        locked: Boolean(savedClip?.locked),
        transitionType: savedClip?.transitionType === 'crossfade'
          ? 'crossfade'
          : DEFAULT_TRANSITION_TYPE,
        transitionDuration: Number.isFinite(Number(savedClip?.transitionDuration))
          ? Math.max(0, Number(savedClip.transitionDuration))
          : DEFAULT_TRANSITION_DURATION,
      };
      return clip.src ? clip : null;
    })
    .filter(Boolean);
  const normalizedTimelineDuration = getTimelineDuration(timeline);
  const audioTracks = Array.isArray(value.audioTracks)
    ? value.audioTracks.map(normalizeAudioTrack).filter(Boolean)
    : [];
  const overlayLayers = Array.isArray(value.overlayLayers)
    ? value.overlayLayers.map((layer, index) => normalizeOverlayLayer(layer, index, normalizedTimelineDuration))
    : [];
  const zoomEffects = Array.isArray(value.zoomEffects)
    ? value.zoomEffects.map((effect, index) => normalizeZoomEffect(effect, index, normalizedTimelineDuration))
    : [];
  const shapeLayers = Array.isArray(value.shapeLayers)
    ? value.shapeLayers.map((layer, index) => normalizeShapeLayer(layer, index, normalizedTimelineDuration))
    : [];
  return {
    version: Number(value.version) || VIDEO_STUDIO_DRAFT_VERSION,
    projectTitle: String(value.projectTitle || '').trim(),
    aspectRatio: ASPECTS[value.aspectRatio] ? value.aspectRatio : '16:9',
    stageFitMode: value.stageFitMode === 'cover' ? 'cover' : 'contain',
    exportFrameRate: EXPORT_FRAME_RATES.includes(Number(value.exportFrameRate))
      ? Number(value.exportFrameRate)
      : 30,
    exportQuality: value.exportQuality === 'standard' ? 'standard' : 'high',
    exportPreset: EXPORT_PRESETS[value.exportPreset] ? value.exportPreset : 'landscape',
    backgroundColor: String(value.backgroundColor || '#11110f'),
    videoFilter: VIDEO_FILTERS[value.videoFilter] ? value.videoFilter : 'none',
    videoScale: [100, 110, 125].includes(Number(value.videoScale)) ? Number(value.videoScale) : 100,
    captionStyle: normalizeCaptionStyle(value.captionStyle),
    audioTracks,
    overlayLayers,
    zoomEffects,
    shapeLayers,
    scriptText: String(value.scriptText || ''),
    reviewNotes: Array.isArray(value.reviewNotes)
      ? value.reviewNotes
        .filter(note => Number.isFinite(Number(note?.time)) && String(note?.text || '').trim())
        .map((note, index) => ({
          id: String(note.id || `review-${index}`),
          time: Math.max(0, Number(note.time)),
          text: String(note.text).trim(),
          author: String(note.author || '').trim(),
          resolved: Boolean(note.resolved),
        }))
      : [],
    timeline,
    activeClipId: timeline.some(clip => clip.id === value.activeClipId)
      ? value.activeClipId
      : timeline[0]?.id || '',
    markers: Array.isArray(value.markers)
      ? value.markers
        .filter(marker => Number.isFinite(Number(marker?.time)))
        .map((marker, index) => ({
          id: String(marker.id || `marker-${index}`),
          time: Math.max(0, Number(marker.time)),
          label: String(marker.label || `Scene ${index + 1}`).trim(),
        }))
        .sort((left, right) => left.time - right.time)
      : [],
  };
}

function locateSequenceTime(timeline, sequenceTime) {
  const layout = getTimelineLayout(timeline);
  for (const item of layout) {
    if (sequenceTime <= item.end || item.index === layout.length - 1) {
      const localTime = Math.max(0, Math.min(item.duration, sequenceTime - item.start));
      return {
        clip: item.clip,
        index: item.index,
        localTime,
        sourceTime: (Number(item.clip.trimIn) || 0) + localTime * getClipSpeed(item.clip),
        transitionProgress: item.transitionDuration > 0 && sequenceTime >= item.transitionStart
          ? Math.min(1, Math.max(0, (sequenceTime - item.transitionStart) / item.transitionDuration))
          : 0,
      };
    }
  }
  return null;
}

function updateClipTrimValue(timeline, clipId, field, value, fallbackDuration = 1) {
  return timeline.map(clip => {
    if (clip.id !== clipId) return clip;
    const max = Number(clip.sourceDuration) || fallbackDuration;
    const numeric = Math.min(max, Math.max(0, Number(value) || 0));
    if (field === 'trimIn') {
      const nextIn = Math.min(numeric, Math.max(0, max - 0.1));
      const currentOut = clip.trimOut == null ? max : Number(clip.trimOut);
      return {
        ...clip,
        trimIn: nextIn,
        trimOut: Math.min(max, Math.max(currentOut, nextIn + 0.1)),
      };
    }
    const currentIn = Number(clip.trimIn) || 0;
    return {
      ...clip,
      trimOut: Math.min(max, Math.max(numeric, currentIn + 0.1)),
    };
  });
}

function waitForMediaEvent(video, eventName, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let timeoutId;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      video.removeEventListener(eventName, onEvent);
      video.removeEventListener('error', onError);
    };
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('The video could not be read by the browser'));
    };
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('The video took too long to load'));
    }, timeoutMs);
    video.addEventListener(eventName, onEvent, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

function drawVideoCover(context, video, width, height, alpha = 1, clear = true, options = {}) {
  if (!video.videoWidth || !video.videoHeight) return;
  const fitMode = options.fitMode === 'contain' ? 'contain' : 'cover';
  const scale = (fitMode === 'contain'
    ? Math.min(width / video.videoWidth, height / video.videoHeight)
    : Math.max(width / video.videoWidth, height / video.videoHeight))
    * (Number(options.scale) || 1);
  const drawWidth = video.videoWidth * scale;
  const drawHeight = video.videoHeight * scale;
  if (clear) {
    context.fillStyle = options.backgroundColor || '#11110f';
    context.fillRect(0, 0, width, height);
  }
  context.save();
  context.filter = VIDEO_FILTERS[options.filter] || VIDEO_FILTERS.none;
  context.globalAlpha = alpha;
  context.drawImage(
    video,
    (width - drawWidth) / 2 + (Number(options.positionX) || 0) * width / 100,
    (height - drawHeight) / 2 + (Number(options.positionY) || 0) * height / 100,
    drawWidth,
    drawHeight,
  );
  context.restore();
}

function drawCaption(context, value, width, height, alpha = 1, style = DEFAULT_CAPTION_STYLE) {
  const text = String(value || '').trim();
  if (!text) return;
  const captionStyle = normalizeCaptionStyle(style);
  const fontSize = Math.max(20, Math.round(width * captionStyle.fontSize / 1000));
  const lineHeight = Math.round(fontSize * 1.3);
  const paddingX = Math.round(fontSize * 0.75);
  const paddingY = Math.round(fontSize * 0.48);
  const maxWidth = width * 0.84;
  context.save();
  context.font = `600 ${fontSize}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  const lines = [];
  text.split(/\r?\n/).forEach(paragraph => {
    let line = '';
    Array.from(paragraph).forEach(character => {
      const nextLine = `${line}${character}`;
      if (line && context.measureText(nextLine).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line = nextLine;
      }
    });
    lines.push(line || ' ');
  });

  const widestLine = Math.min(
    maxWidth,
    Math.max(...lines.map(line => context.measureText(line).width)),
  );
  const boxWidth = widestLine + paddingX * 2;
  const boxHeight = lines.length * lineHeight + paddingY * 2;
  const boxX = (width - boxWidth) / 2;
  const boxY = captionStyle.position === 'top'
    ? Math.max(24, height * 0.075)
    : captionStyle.position === 'center'
      ? (height - boxHeight) / 2
      : height - boxHeight - Math.max(28, height * 0.075);

  context.globalAlpha = alpha;
  context.fillStyle = hexToRgba(captionStyle.background, captionStyle.backgroundOpacity / 100);
  if (typeof context.roundRect === 'function') {
    context.beginPath();
    context.roundRect(boxX, boxY, boxWidth, boxHeight, Math.min(16, paddingY));
    context.fill();
  } else {
    context.fillRect(boxX, boxY, boxWidth, boxHeight);
  }
  context.fillStyle = captionStyle.color;
  lines.forEach((line, index) => {
    context.fillText(
      line,
      width / 2,
      boxY + paddingY + lineHeight * index + lineHeight / 2,
    );
  });
  context.restore();
}

function drawOverlayLayer(context, layer, width, height, alpha = 1) {
  const title = String(layer?.title || '').trim();
  const body = String(layer?.body || '').trim();
  if (!title && !body) return;
  const primary = title || body;
  const secondary = title && body ? body : '';
  const fontSize = Math.max(24, Math.round(width * (layer.kind === 'title' ? 0.06 : 0.038)));
  const lineHeight = Math.round(fontSize * 1.22);
  const paddingX = Math.round(fontSize * 0.7);
  const paddingY = Math.round(fontSize * 0.48);
  const maxWidth = width * 0.8;
  context.save();
  context.globalAlpha = alpha;
  context.font = `700 ${fontSize}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const lines = [];
  [primary, secondary].filter(Boolean).forEach(text => {
    let line = '';
    Array.from(text).forEach(character => {
      const nextLine = `${line}${character}`;
      if (line && context.measureText(nextLine).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line = nextLine;
      }
    });
    lines.push(line || ' ');
  });
  const boxWidth = Math.min(
    maxWidth + paddingX * 2,
    Math.max(...lines.map(line => context.measureText(line).width)) + paddingX * 2,
  );
  const boxHeight = lines.length * lineHeight + paddingY * 2;
  const boxX = (width - boxWidth) / 2;
  const positionY = layer.position === 'top'
    ? height * 0.2
    : layer.position === 'bottom'
      ? height * 0.78
      : height * 0.5;
  const boxY = Math.max(8, Math.min(height - boxHeight - 8, positionY - boxHeight / 2));
  context.fillStyle = layer.background || 'rgba(8,10,14,0.72)';
  if (typeof context.roundRect === 'function') {
    context.beginPath();
    context.roundRect(boxX, boxY, boxWidth, boxHeight, Math.min(18, paddingY));
    context.fill();
  } else {
    context.fillRect(boxX, boxY, boxWidth, boxHeight);
  }
  context.fillStyle = layer.color || '#ffffff';
  lines.forEach((line, index) => {
    context.fillText(
      line,
      width / 2,
      boxY + paddingY + lineHeight * index + lineHeight / 2,
    );
  });
  context.restore();
}

function drawShapeLayer(context, layer, width, height, alpha = 1) {
  const color = layer?.color || '#ffcf5a';
  const x = width * 0.72;
  const y = height * 0.32;
  const boxWidth = width * 0.2;
  const boxHeight = height * 0.2;
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = Math.max(5, Math.round(width * 0.006));
  if (layer.kind === 'arrow') {
    context.beginPath();
    context.moveTo(x - boxWidth * 0.7, y + boxHeight * 0.75);
    context.lineTo(x + boxWidth * 0.45, y - boxHeight * 0.35);
    context.stroke();
    context.beginPath();
    context.moveTo(x + boxWidth * 0.45, y - boxHeight * 0.35);
    context.lineTo(x + boxWidth * 0.12, y - boxHeight * 0.32);
    context.moveTo(x + boxWidth * 0.45, y - boxHeight * 0.35);
    context.lineTo(x + boxWidth * 0.42, y - boxHeight * 0.02);
    context.stroke();
  } else if (layer.kind === 'badge') {
    context.beginPath();
    context.arc(x, y, Math.min(width, height) * 0.055, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#151515';
    context.font = `700 ${Math.max(18, Math.round(width * 0.028))}px sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(layer.label || '1', x, y);
  } else {
    context.strokeRect(x - boxWidth / 2, y - boxHeight / 2, boxWidth, boxHeight);
  }
  context.restore();
}

export default function VideoStudio() {
  const { t } = useTranslation();
  const { currentUser, authReady } = useApp();
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const transitionVideoRef = useRef(null);
  const previewARef = useRef(null);
  const previewBRef = useRef(null);
  const pendingSeekRef = useRef(null);
  const pendingTransitionSeekRef = useRef(null);
  const audioRefsRef = useRef(new Map());
  const transitionStartedClipRef = useRef('');
  const previewSlotIdsRef = useRef({ a: '', b: '' });
  const previewFrontSlotRef = useRef('a');
  const renderedPreviewSlotIdsRef = useRef({ a: '', b: '' });
  const renderedPreviewSourcesRef = useRef({ a: '', b: '' });
  const timelineRef = useRef(null);
  const timelineTrackRef = useRef(null);
  const importInputRef = useRef(null);
  const audioImportInputRef = useRef(null);
  const timelineHistoryRef = useRef([]);
  const timelineFutureRef = useRef([]);
  const selectionAnchorRef = useRef('');
  const contextMenuRef = useRef(null);
  const currentTimeRef = useRef(0);
  const transitionProgressRef = useRef(0);
  const hoveredTimelineFrameRef = useRef(null);
  const stageTimeRef = useRef(null);
  const transportTimeRef = useRef(null);
  const playheadRef = useRef(null);
  const minimapPlayheadRef = useRef(null);
  const [library, setLibrary] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [activeClipId, setActiveClipId] = useState('');
  const [selectedClipIds, setSelectedClipIds] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [stageFitMode, setStageFitMode] = useState('contain');
  const [exportFrameRate, setExportFrameRate] = useState(30);
  const [exportQuality, setExportQuality] = useState('high');
  const [exportPreset, setExportPreset] = useState('landscape');
  const [backgroundColor, setBackgroundColor] = useState('#11110f');
  const [videoFilter, setVideoFilter] = useState('none');
  const [videoScale, setVideoScale] = useState(100);
  const [captionStyle, setCaptionStyle] = useState(DEFAULT_CAPTION_STYLE);
  const [audioTracks, setAudioTracks] = useState([]);
  const [selectedAudioTrackId, setSelectedAudioTrackId] = useState('');
  const [overlayLayers, setOverlayLayers] = useState([]);
  const [selectedOverlayLayerId, setSelectedOverlayLayerId] = useState('');
  const [zoomEffects, setZoomEffects] = useState([]);
  const [selectedZoomEffectId, setSelectedZoomEffectId] = useState('');
  const [shapeLayers, setShapeLayers] = useState([]);
  const [selectedShapeLayerId, setSelectedShapeLayerId] = useState('');
  const [scriptText, setScriptText] = useState('');
  const [reviewNotes, setReviewNotes] = useState([]);
  const [reviewText, setReviewText] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const [timelineHeight, setTimelineHeight] = useState(320);
  const [timelineZoom, setTimelineZoom] = useState(76);
  const [timelineViewportWidth, setTimelineViewportWidth] = useState(0);
  const [timelineScrollLeft, setTimelineScrollLeft] = useState(0);
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [hoveredTimelineTime, setHoveredTimelineTime] = useState(null);
  const [draggingClipId, setDraggingClipId] = useState('');
  const [draggingLibraryVideoId, setDraggingLibraryVideoId] = useState('');
  const [dragOverClipId, setDragOverClipId] = useState('');
  const [dropPosition, setDropPosition] = useState('');
  const [trimDrag, setTrimDrag] = useState(null);
  const [followPlayback, setFollowPlayback] = useState(true);
  const [isSnapEnabled, setIsSnapEnabled] = useState(true);
  const [contextMenu, setContextMenu] = useState(null);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [transitionProgress, setTransitionProgress] = useState(0);
  const [previewSlotIds, setPreviewSlotIds] = useState({ a: '', b: '' });
  const [previewFrontSlot, setPreviewFrontSlot] = useState('a');
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const [mobilePanel, setMobilePanel] = useState('edit');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState('all');
  const [librarySort, setLibrarySort] = useState('default');
  const [libraryPreviewId, setLibraryPreviewId] = useState('');
  const [captionQuery, setCaptionQuery] = useState('');
  const [captionReplacement, setCaptionReplacement] = useState('');
  const [markers, setMarkers] = useState([]);
  const [copiedClipSettings, setCopiedClipSettings] = useState(null);
  const [draftStatus, setDraftStatus] = useState('loading');
  const [lastSavedAt, setLastSavedAt] = useState('');
  const activeConversationRef = useRef(null);
  const draftReadyRef = useRef(false);
  const draftBaselineRef = useRef('');
  const draftSaveTimerRef = useRef(null);
  const draftSavePromiseRef = useRef(null);
  const draftSaveQueuedRef = useRef(false);
  const draftSaveFingerprintRef = useRef('');
  const saveDraftRef = useRef(null);

  const draftSnapshot = useMemo(() => ({
    version: VIDEO_STUDIO_DRAFT_VERSION,
    projectTitle: projectTitle.trim(),
    aspectRatio,
    stageFitMode,
    exportFrameRate,
    exportQuality,
    exportPreset,
    backgroundColor,
    videoFilter,
    videoScale,
    captionStyle: { ...captionStyle },
    audioTracks: audioTracks.map(track => ({ ...track })),
    overlayLayers: overlayLayers.map(layer => ({ ...layer })),
    zoomEffects: zoomEffects.map(effect => ({ ...effect })),
    shapeLayers: shapeLayers.map(layer => ({ ...layer })),
    scriptText,
    reviewNotes: reviewNotes.map(note => ({ ...note })),
    timeline: cloneTimeline(timeline),
    activeClipId,
    markers: markers.map(marker => ({ ...marker })),
  }), [
    activeClipId,
    aspectRatio,
    exportFrameRate,
    exportQuality,
    exportPreset,
    backgroundColor,
    videoFilter,
    videoScale,
    captionStyle,
    audioTracks,
    overlayLayers,
    shapeLayers,
    zoomEffects,
    reviewNotes,
    scriptText,
    markers,
    projectTitle,
    stageFitMode,
    timeline,
  ]);
  const draftFingerprint = useMemo(
    () => JSON.stringify(draftSnapshot),
    [draftSnapshot],
  );

  const activeIndex = timeline.findIndex(clip => clip.id === activeClipId);
  const activeClip = activeIndex >= 0 ? timeline[activeIndex] : null;
  const nextClip = activeIndex >= 0 ? timeline[activeIndex + 1] || null : null;
  const totalDuration = useMemo(
    () => getTimelineDuration(timeline),
    [timeline],
  );
  const selectedDuration = useMemo(() => {
    const selectedIds = new Set(selectedClipIds);
    return timeline
      .filter(clip => selectedIds.has(clip.id))
      .reduce((sum, clip) => sum + getClipDuration(clip), 0);
  }, [selectedClipIds, timeline]);
  const timelineLayout = useMemo(
    () => getTimelineLayout(timeline),
    [timeline],
  );
  const timelineRulerStep = useMemo(
    () => getTimelineRulerStep(timelineZoom),
    [timelineZoom],
  );
  const activeSequenceTime = useMemo(() => {
    if (!activeClip || activeIndex < 0) return 0;
    const layout = getTimelineLayout(timeline);
    const activeLayout = layout[activeIndex];
    const localTime = Math.max(
      0,
      Math.min(
        getClipDuration(activeClip),
        (currentTime - (Number(activeClip.trimIn) || 0)) / getClipSpeed(activeClip),
      ),
    );
    return (activeLayout?.start || 0) + localTime;
  }, [activeClip, activeIndex, currentTime, timeline]);
  const playheadPercent = totalDuration > 0
    ? Math.min(100, Math.max(0, (activeSequenceTime / totalDuration) * 100))
    : 0;
  const playheadPixel = activeSequenceTime * timelineZoom;
  const activeZoomEffect = getActiveZoomEffect(zoomEffects, activeSequenceTime);
  const estimatedExportSize = Math.max(
    0,
    Math.round(((EXPORT_BITRATES[exportQuality] || EXPORT_BITRATES.standard) * totalDuration) / 8 / 1024 / 1024),
  );
  const timelineTrackViewportWidth = Math.max(
    0,
    timelineViewportWidth - TIMELINE_TRACK_GUTTER_WIDTH,
  );
  const timelineViewportDuration = timelineTrackViewportWidth
    ? timelineTrackViewportWidth / Math.max(24, timelineZoom)
    : totalDuration;
  const minimapViewportPercent = totalDuration > 0
    ? Math.min(100, Math.max(0, (timelineViewportDuration / totalDuration) * 100))
    : 100;
  const minimapScrollPercent = totalDuration > 0
    ? Math.min(
      Math.max(0, 100 - minimapViewportPercent),
      Math.max(0, (timelineScrollLeft / Math.max(24, timelineZoom) / totalDuration) * 100),
    )
    : 0;
  const previewClipA = timeline.find(clip => clip.id === previewSlotIds.a) || null;
  const previewClipB = timeline.find(clip => clip.id === previewSlotIds.b) || null;
  const filteredLibrary = useMemo(() => {
    const query = libraryQuery.trim().toLowerCase();
    const nextLibrary = library.filter(video => {
      const inTimeline = timeline.some(clip => clip.src === video.src);
      const matchesFilter = libraryFilter === 'all'
        || (libraryFilter === 'used' && inTimeline)
        || (libraryFilter === 'available' && !inTimeline);
      const matchesQuery = !query
        || `${video.title} ${video.meta}`.toLowerCase().includes(query);
      return matchesFilter && matchesQuery;
    });
    if (librarySort === 'name') {
      return [...nextLibrary].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (librarySort === 'duration') {
      return [...nextLibrary].sort((a, b) => (
        (Number(b.sourceDuration) || 0) - (Number(a.sourceDuration) || 0)
      ));
    }
    return nextLibrary;
  }, [library, libraryFilter, libraryQuery, librarySort, timeline]);
  const availableLibraryVideos = filteredLibrary.filter(video => (
    !timeline.some(clip => clip.src === video.src)
  ));
  const usedLibraryCount = library.filter(video => (
    timeline.some(clip => clip.src === video.src)
  )).length;
  const libraryPreviewAsset = library.find(video => video.id === libraryPreviewId) || null;
  const filteredLibraryGroups = useMemo(() => {
    const groups = [];
    const groupMap = new Map();
    filteredLibrary.forEach(video => {
      const key = video.groupKey || 'ungrouped';
      let group = groupMap.get(key);
      if (!group) {
        group = {
          key,
          label: video.groupLabel || (
            video.groupType === 'shot'
              ? t('videoStudio.shotGroup', { id: video.groupDisplayId })
              : video.groupType === 'storyboard'
                ? t('videoStudio.storyboardGroup', { id: video.groupDisplayId })
                : video.groupType === 'batch'
                  ? t('videoStudio.batchGroup', { id: video.groupDisplayId })
                  : t('videoStudio.ungrouped')
          ),
          meta: video.groupMeta || '',
          videos: [],
          isGrouped: Boolean(video.groupKey),
        };
        groupMap.set(key, group);
        groups.push(group);
      }
      group.videos.push(video);
    });
    return groups;
  }, [filteredLibrary, t]);

  const captionMatches = useMemo(() => {
    const query = captionQuery.trim().toLowerCase();
    if (!query) return timeline;
    return timeline.filter(clip => String(clip.caption || '').toLowerCase().includes(query));
  }, [captionQuery, timeline]);
  const unresolvedReviewCount = reviewNotes.filter(note => !note.resolved).length;
  const captionStylePresetKey = useMemo(() => (
    Object.entries(CAPTION_PRESETS).find(([, preset]) => (
      preset.fontSize === captionStyle.fontSize
      && preset.color === captionStyle.color
      && preset.background === captionStyle.background
      && preset.backgroundOpacity === captionStyle.backgroundOpacity
      && preset.position === captionStyle.position
    ))?.[0] || ''
  ), [captionStyle]);

  const exportIssueItems = useMemo(() => {
    const issues = [];
    timeline.forEach((clip, index) => {
      if (!String(clip.src || '').trim()) {
        issues.push({
          message: t('videoStudio.exportIssueMissingSource', { index: index + 1 }),
          targetType: 'clip',
          targetId: clip.id,
          time: timelineLayout[index]?.start || 0,
        });
      }
      const hasKnownDuration = Number(clip.sourceDuration) > 0 || clip.trimOut != null;
      const duration = getClipDuration(clip, 0);
      if (hasKnownDuration && (!duration || duration < 0.1)) {
        issues.push({
          message: t('videoStudio.exportIssueShortClip', { index: index + 1 }),
          targetType: 'clip',
          targetId: clip.id,
          time: timelineLayout[index]?.start || 0,
        });
      }
      if (
        clip.trimOut != null
        && Number(clip.trimOut) <= Number(clip.trimIn || 0)
      ) {
        issues.push({
          message: t('videoStudio.exportIssueInvalidTrim', { index: index + 1 }),
          targetType: 'clip',
          targetId: clip.id,
          time: timelineLayout[index]?.start || 0,
        });
      }
    });
    [...overlayLayers, ...zoomEffects, ...shapeLayers].forEach(layer => {
      if (Number(layer.end) <= Number(layer.start)) {
        issues.push({
          message: t('videoStudio.exportIssueInvalidLayerRange'),
          targetType: overlayLayers.includes(layer)
            ? 'overlay'
            : zoomEffects.includes(layer)
              ? 'zoom'
              : 'shape',
          targetId: layer.id,
          time: Number(layer.start) || 0,
        });
      }
    });
    return issues;
  }, [overlayLayers, shapeLayers, t, timeline, timelineLayout, zoomEffects]);
  const exportIssues = exportIssueItems.map(item => item.message);

  const exportWarningItems = useMemo(() => {
    const warnings = [];
    audioTracks.forEach(track => {
      const start = Math.max(0, Number(track.start) || 0);
      const duration = Math.max(0, Number(track.duration) || 0);
      if (duration && start >= totalDuration) {
        warnings.push({
          message: t('videoStudio.exportWarningAudioOutside', { name: track.title }),
          targetType: 'audio',
          targetId: track.id,
          time: Math.min(start, totalDuration),
        });
      } else if (duration && start + duration > totalDuration + 0.05) {
        warnings.push({
          message: t('videoStudio.exportWarningAudioClipped', { name: track.title }),
          targetType: 'audio',
          targetId: track.id,
          time: Math.min(start, totalDuration),
        });
      }
    });
    const emptyCaptions = timeline.filter(clip => !String(clip.caption || '').trim()).length;
    if (emptyCaptions > 0 && emptyCaptions < timeline.length) {
      const firstEmptyCaption = timeline.findIndex(clip => !String(clip.caption || '').trim());
      warnings.push({
        message: t('videoStudio.exportWarningEmptyCaptions', { count: emptyCaptions }),
        targetType: 'clip',
        targetId: timeline[firstEmptyCaption]?.id || '',
        time: timelineLayout[firstEmptyCaption]?.start || 0,
      });
    }
    const emptyLayers = overlayLayers.filter(layer => (
      !String(layer.title || '').trim() && !String(layer.body || '').trim()
    )).length;
    if (emptyLayers > 0) {
      const firstEmptyLayer = overlayLayers.find(layer => (
        !String(layer.title || '').trim() && !String(layer.body || '').trim()
      ));
      warnings.push({
        message: t('videoStudio.exportWarningEmptyLayers', { count: emptyLayers }),
        targetType: 'overlay',
        targetId: firstEmptyLayer?.id || '',
        time: Number(firstEmptyLayer?.start) || 0,
      });
    }
    return warnings;
  }, [audioTracks, overlayLayers, t, timeline, timelineLayout, totalDuration]);
  const exportWarnings = exportWarningItems.map(item => item.message);

  const getActiveSequenceTime = useCallback((sourceTime = currentTimeRef.current) => {
    if (!activeClip || activeIndex < 0) return 0;
    const activeLayout = timelineLayout[activeIndex];
    const localTime = Math.max(
      0,
      Math.min(
        getClipDuration(activeClip),
        (sourceTime - (Number(activeClip.trimIn) || 0)) / getClipSpeed(activeClip),
      ),
    );
    return (activeLayout?.start || 0) + localTime;
  }, [activeClip, activeIndex, timelineLayout]);

  const syncAudioTracksAtSequenceTime = useCallback((sequenceTime, shouldPlay = isPlayingRef.current) => {
    audioTracks.forEach(track => {
      const audio = audioRefsRef.current.get(track.id);
      if (!audio) return;
      const start = Math.max(0, Number(track.start) || 0);
      const duration = Math.max(0, Number(track.duration) || 0);
      const localTime = (Number(sequenceTime) || 0) - start;
      const isActive = localTime >= 0 && localTime <= duration;
      audio.volume = getAudioTrackVolumeAtTime(track, sequenceTime);
      if (!isActive || !shouldPlay) {
        audio.pause();
        return;
      }
      if (Math.abs((Number(audio.currentTime) || 0) - localTime) > 0.18) {
        audio.currentTime = Math.min(localTime, Math.max(0, duration - 0.02));
      }
      audio.play().catch(() => {});
    });
  }, [audioTracks]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const updatePlaybackUi = useCallback((sourceTime = currentTimeRef.current) => {
    const sequenceTime = getActiveSequenceTime(sourceTime);
    syncAudioTracksAtSequenceTime(sequenceTime);
    const formattedTime = `${formatTime(sequenceTime)} / ${formatTime(totalDuration)}`;
    if (stageTimeRef.current) stageTimeRef.current.textContent = formattedTime;
    if (transportTimeRef.current) transportTimeRef.current.textContent = formattedTime;

    const percent = totalDuration > 0
      ? Math.min(100, Math.max(0, (sequenceTime / totalDuration) * 100))
      : 0;
    const percentText = `${percent}%`;
    const pixelText = `${sequenceTime * timelineZoom}px`;
    if (playheadRef.current) playheadRef.current.style.left = pixelText;
    if (minimapPlayheadRef.current) minimapPlayheadRef.current.style.left = percentText;

    if (followPlayback && isPlayingRef.current && timelineRef.current && totalDuration) {
      const wrap = timelineRef.current;
      const playheadX = TIMELINE_GUTTER_WIDTH + TIMELINE_TRACK_PADDING + sequenceTime * timelineZoom;
      const targetScroll = Math.max(
        0,
        Math.min(
          Math.max(0, wrap.scrollWidth - wrap.clientWidth),
          playheadX - wrap.clientWidth * 0.42,
        ),
      );
      if (Math.abs(wrap.scrollLeft - targetScroll) > 8) {
        wrap.scrollLeft = targetScroll;
      }
    }
  }, [followPlayback, getActiveSequenceTime, syncAudioTracksAtSequenceTime, timelineZoom, totalDuration]);

  const updateCurrentTime = useCallback((value, render = true) => {
    const nextTime = Math.max(0, Number(value) || 0);
    currentTimeRef.current = nextTime;
    updatePlaybackUi(nextTime);
    if (render) setCurrentTime(nextTime);
  }, [updatePlaybackUi]);

  const updateTransitionProgress = (value, render = true) => {
    const nextProgress = Math.min(1, Math.max(0, Number(value) || 0));
    transitionProgressRef.current = nextProgress;
    const frontSlot = previewFrontSlotRef.current;
    const frontVideo = frontSlot === 'a' ? previewARef.current : previewBRef.current;
    const transitionVideo = frontSlot === 'a' ? previewBRef.current : previewARef.current;
    if (nextClip) {
      if (frontVideo) frontVideo.style.opacity = String(1 - nextProgress);
      if (transitionVideo) transitionVideo.style.opacity = String(nextProgress);
    }
    if (render) setTransitionProgress(nextProgress);
  };

  const saveDraft = useCallback(() => saveDraftRef.current?.(), []);

  useEffect(() => {
    saveDraftRef.current = async () => {
      const conversation = activeConversationRef.current;
      if (!draftReadyRef.current || !conversation?.id) return;
      if (draftSavePromiseRef.current) {
        draftSaveQueuedRef.current = true;
        return draftSavePromiseRef.current;
      }

      const snapshot = {
        id: conversation.id,
        title: conversation.title,
        messages: Array.isArray(conversation.messages) ? conversation.messages : [],
        workspace: {
          ...(conversation.workspace || {}),
          videoStudio: draftSnapshot,
        },
        createdAt: conversation.createdAt,
        version: Number(conversation.version) > 0 ? Number(conversation.version) : undefined,
      };
      const fingerprintAtRequest = draftFingerprint;
      draftSaveFingerprintRef.current = fingerprintAtRequest;
      setDraftStatus('saving');
      const promise = (async () => {
        try {
          const result = await api.saveWorkspaceConversation(conversation.id, snapshot);
          const saved = result?.conversation;
          if (!saved?.id) throw new Error(t('videoStudio.saveFailed'));
          activeConversationRef.current = saved;
          draftBaselineRef.current = fingerprintAtRequest;
          setDraftStatus('saved');
          setLastSavedAt(new Date().toISOString());
        } catch (error) {
          setDraftStatus('error');
          setNotice(t('videoStudio.saveFailedWithMessage', {
            message: error?.message || t('videoStudio.saveFailed'),
          }));
        } finally {
          draftSavePromiseRef.current = null;
          if (draftSaveQueuedRef.current) {
            draftSaveQueuedRef.current = false;
            window.setTimeout(() => {
              saveDraft();
            }, 50);
          }
        }
      })();
      draftSavePromiseRef.current = promise;
      return promise;
    };
  }, [draftFingerprint, draftSnapshot, saveDraft, t]);

  useEffect(() => {
    if (!authReady) return undefined;
    if (!currentUser) {
      navigate('/auth', { state: { from: '/video-studio' }, replace: true });
      return undefined;
    }

    let cancelled = false;
    Promise.all([api.getWorkspaceState(), api.getWorkspaceConversations()])
      .then(([stateResult, conversationResult]) => {
        if (cancelled) return;
        const conversations = Array.isArray(conversationResult?.conversations)
          ? conversationResult.conversations
          : [];
        const activeConversationId = String(stateResult?.state?.activeConversationId || '');
        const activeConversation = conversations.find(item => item.id === activeConversationId)
          || conversations.find(item => collectConversationVideos(item).length > 0)
          || conversations[0];
        const videos = collectConversationVideos(activeConversation);
        const restoredDraft = normalizeVideoStudioDraft(
          activeConversation?.workspace?.videoStudio,
          videos,
        );
        const nextTimeline = restoredDraft
          ? restoredDraft.timeline
          : videos.map(createTimelineClip);
        setLibrary(videos);
        setTimeline(nextTimeline);
        const nextActiveClipId = restoredDraft?.activeClipId || nextTimeline[0]?.id || '';
        setActiveClipId(nextActiveClipId);
        setSelectedClipIds(nextActiveClipId ? [nextActiveClipId] : []);
        setMarkers(restoredDraft?.markers || []);
        setAspectRatio(restoredDraft?.aspectRatio || '16:9');
        setStageFitMode(restoredDraft?.stageFitMode || 'contain');
        setExportFrameRate(restoredDraft?.exportFrameRate || 30);
        setExportQuality(restoredDraft?.exportQuality || 'high');
        setExportPreset(restoredDraft?.exportPreset || 'landscape');
        setBackgroundColor(restoredDraft?.backgroundColor || '#11110f');
        setVideoFilter(restoredDraft?.videoFilter || 'none');
        setVideoScale(restoredDraft?.videoScale || 100);
        setCaptionStyle(restoredDraft?.captionStyle || DEFAULT_CAPTION_STYLE);
        setAudioTracks(restoredDraft?.audioTracks || []);
        setOverlayLayers(restoredDraft?.overlayLayers || []);
        setZoomEffects(restoredDraft?.zoomEffects || []);
        setShapeLayers(restoredDraft?.shapeLayers || []);
        setScriptText(restoredDraft?.scriptText || '');
        setReviewNotes(restoredDraft?.reviewNotes || []);
        setProjectTitle(restoredDraft?.projectTitle || activeConversation?.title || t('videoStudio.projectUntitled'));
        setActiveConversationId(String(activeConversation?.id || ''));
        activeConversationRef.current = activeConversation || null;
        draftBaselineRef.current = JSON.stringify(restoredDraft || {
          version: VIDEO_STUDIO_DRAFT_VERSION,
          projectTitle: activeConversation?.title || t('videoStudio.projectUntitled'),
          aspectRatio: '16:9',
          stageFitMode: 'contain',
          exportFrameRate: 30,
          exportQuality: 'high',
          exportPreset: 'landscape',
          backgroundColor: '#11110f',
          videoFilter: 'none',
          videoScale: 100,
          captionStyle: DEFAULT_CAPTION_STYLE,
          audioTracks: [],
          overlayLayers: [],
          zoomEffects: [],
          shapeLayers: [],
          scriptText: '',
          reviewNotes: [],
          timeline: nextTimeline,
          activeClipId: nextTimeline[0]?.id || '',
          markers: [],
        });
        draftReadyRef.current = true;
        setDraftStatus('saved');
      })
      .catch(error => {
        if (cancelled) return;
        if (error?.status === 401) {
          navigate('/auth', { state: { from: '/video-studio' }, replace: true });
          return;
        }
        setLoadError(error?.message || t('videoStudio.loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser, navigate, t]);

  useEffect(() => {
    if (!draftReadyRef.current || !activeConversationId) return undefined;
    if (draftFingerprint === draftBaselineRef.current) {
      setDraftStatus(current => (current === 'error' ? current : 'saved'));
      return undefined;
    }
    if (draftSavePromiseRef.current) {
      if (draftFingerprint !== draftSaveFingerprintRef.current) {
        draftSaveQueuedRef.current = true;
      }
      return undefined;
    }
    setDraftStatus('dirty');
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      saveDraft();
    }, 700);
    return () => {
      if (draftSaveTimerRef.current) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
    };
  }, [activeConversationId, draftFingerprint, saveDraft]);

  useEffect(() => () => {
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
  }, []);

  useEffect(() => {
    const wrap = timelineRef.current;
    if (!wrap) return undefined;
    const updateWidth = () => setTimelineViewportWidth(wrap.clientWidth);
    updateWidth();
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateWidth);
    observer?.observe(wrap);
    window.addEventListener('resize', updateWidth);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, []);

  useEffect(() => {
    if (!followPlayback || !isPlayingRef.current || !timelineRef.current || !totalDuration) return;
    const wrap = timelineRef.current;
    const playheadX = TIMELINE_GUTTER_WIDTH + TIMELINE_TRACK_PADDING + activeSequenceTime * timelineZoom;
    const targetScroll = Math.max(
      0,
      Math.min(
        Math.max(0, wrap.scrollWidth - wrap.clientWidth),
        playheadX - wrap.clientWidth * 0.42,
      ),
    );
    if (Math.abs(wrap.scrollLeft - targetScroll) > 8) {
      wrap.scrollLeft = targetScroll;
    }
  }, [activeSequenceTime, followPlayback, timelineZoom, totalDuration]);

  useEffect(() => {
    if (!contextMenu) return undefined;
    const firstItem = contextMenuRef.current?.querySelector('button:not(:disabled)');
    firstItem?.focus();
    const handlePointerDown = event => {
      if (!event.target.closest?.('.video-studio__context-menu')) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const syncPreviewSlots = (clipId, { seek = null, preserveFront = true } = {}) => {
    const selectedIndex = timeline.findIndex(clip => clip.id === clipId);
    if (selectedIndex < 0) return;
    const frontSlot = preserveFront ? previewFrontSlotRef.current : 'a';
    const backSlot = frontSlot === 'a' ? 'b' : 'a';
    const nextSlots = { a: '', b: '' };
    nextSlots[frontSlot] = clipId;
    nextSlots[backSlot] = timeline[selectedIndex + 1]?.id || '';
    previewSlotIdsRef.current = nextSlots;
    previewFrontSlotRef.current = frontSlot;
    setPreviewSlotIds(nextSlots);
    setPreviewFrontSlot(frontSlot);
    pendingSeekRef.current = seek;
  };

  useEffect(() => {
    if (!activeClipId || !timeline.length) {
      renderedPreviewSlotIdsRef.current = { a: '', b: '' };
      renderedPreviewSourcesRef.current = { a: '', b: '' };
      if (previewSlotIdsRef.current.a || previewSlotIdsRef.current.b) {
        const emptySlots = { a: '', b: '' };
        previewSlotIdsRef.current = emptySlots;
        setPreviewSlotIds(emptySlots);
      }
      return;
    }
    const selectedIndex = timeline.findIndex(clip => clip.id === activeClipId);
    if (selectedIndex < 0) return;
    const frontSlot = previewFrontSlotRef.current;
    const backSlot = frontSlot === 'a' ? 'b' : 'a';
    const expectedBackId = timeline[selectedIndex + 1]?.id || '';
    const currentSlots = previewSlotIdsRef.current;
    if (
      currentSlots[frontSlot] === activeClipId
      && currentSlots[backSlot] === expectedBackId
    ) return;
    const nextSlots = { a: '', b: '' };
    nextSlots[frontSlot] = activeClipId;
    nextSlots[backSlot] = expectedBackId;
    previewSlotIdsRef.current = nextSlots;
    setPreviewSlotIds(nextSlots);
    setPreviewFrontSlot(frontSlot);
    pendingSeekRef.current = Number(timeline[selectedIndex].trimIn) || 0;
    transitionStartedClipRef.current = '';
  }, [activeClipId, timeline]);

  useEffect(() => {
    const elements = {
      a: previewARef.current,
      b: previewBRef.current,
    };
    const frontSlot = previewFrontSlotRef.current;
    const backSlot = frontSlot === 'a' ? 'b' : 'a';
    videoRef.current = elements[frontSlot];
    transitionVideoRef.current = elements[backSlot];

    ['a', 'b'].forEach(slot => {
      const video = elements[slot];
      const clipId = previewSlotIdsRef.current[slot];
      const clip = timeline.find(item => item.id === clipId);
      const clipSource = clip?.src || '';
      if (
        !video
        || (
          renderedPreviewSlotIdsRef.current[slot] === clipId
          && renderedPreviewSourcesRef.current[slot] === clipSource
        )
      ) return;
      video.pause();
      video.playbackRate = getClipSpeed(clip);
      video.volume = slot === frontSlot
        ? getClipVolumeAtTime(clip, Number(clip?.trimIn) || 0)
        : 0;
      if (!clipId) {
        renderedPreviewSlotIdsRef.current[slot] = '';
        renderedPreviewSourcesRef.current[slot] = '';
        video.removeAttribute('src');
        video.load();
        return;
      }
      if (!clip?.src) return;
      renderedPreviewSlotIdsRef.current[slot] = clipId;
      renderedPreviewSourcesRef.current[slot] = clip.src;
      video.src = clip.src;
      if (slot === backSlot) {
        pendingTransitionSeekRef.current = Number(clip?.trimIn) || 0;
      }
      video.load();
    });
  }, [previewSlotIds, previewFrontSlot, timeline]);

  const commitTimeline = nextTimeline => {
    timelineHistoryRef.current = [
      ...timelineHistoryRef.current.slice(-39),
      cloneTimeline(timeline),
    ];
    timelineFutureRef.current = [];
    setCanUndo(timelineHistoryRef.current.length > 0);
    setCanRedo(false);
    setTimeline(nextTimeline);
  };

  const selectClip = (clipId, {
    keepPlaying = false,
    seek = null,
    extend = false,
    range = false,
    toggle = false,
    preserveSelectionAnchor = false,
    transitionProgress: nextTransitionProgress = 0,
  } = {}) => {
    const selectedClip = timeline.find(clip => clip.id === clipId);
    if (!selectedClip) return;
    syncPreviewSlots(clipId, { seek });
    let nextCurrentTime = seek == null
      ? Number(selectedClip.trimIn) || 0
      : Number(seek) || 0;
    const frontSlot = previewFrontSlotRef.current;
    const frontVideo = frontSlot === 'a' ? previewARef.current : previewBRef.current;
    if (
      frontVideo
      && renderedPreviewSlotIdsRef.current[frontSlot] === clipId
      && frontVideo.readyState >= 1
    ) {
      const duration = Number(frontVideo.duration);
      nextCurrentTime = Number.isFinite(duration) && duration > 0
        ? Math.min(nextCurrentTime, Math.max(0, duration - 0.05))
        : nextCurrentTime;
      frontVideo.currentTime = nextCurrentTime;
      pendingSeekRef.current = null;
    }
    setActiveClipId(clipId);
    setSelectedClipIds(current => {
      if (range || extend) {
        const anchorId = selectionAnchorRef.current || activeClipId || clipId;
        const anchorIndex = timeline.findIndex(clip => clip.id === anchorId);
        const targetIndex = timeline.findIndex(clip => clip.id === clipId);
        if (anchorIndex < 0 || targetIndex < 0) return [clipId];
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        return timeline.slice(start, end + 1).map(clip => clip.id);
      }
      if (toggle) {
        return current.includes(clipId)
          ? current.filter(id => id !== clipId)
          : [...current, clipId];
      }
      return [clipId];
    });
    if (!preserveSelectionAnchor) selectionAnchorRef.current = clipId;
    updateCurrentTime(nextCurrentTime);
    updateTransitionProgress(nextTransitionProgress);
    transitionStartedClipRef.current = '';
    if (!keepPlaying) {
      videoRef.current?.pause();
      setIsPlaying(false);
      transitionVideoRef.current?.pause();
      transitionVideoRef.current && (transitionVideoRef.current.volume = 0);
    }
  };

  const selectTimelineTime = (sequenceTime, { panel = 'inspector' } = {}) => {
    const location = locateSequenceTime(timeline, Number(sequenceTime) || 0);
    if (!location) return false;
    selectClip(location.clip.id, {
      seek: location.sourceTime,
      transitionProgress: location.transitionProgress,
    });
    if (panel) setMobilePanel(panel);
    return true;
  };

  const focusAudioTrack = track => {
    if (!track) return;
    setSelectedAudioTrackId(track.id);
    selectTimelineTime(track.start);
  };

  const applyCaptionStylePreset = presetKey => {
    const preset = CAPTION_PRESETS[presetKey];
    if (!preset) return;
    setCaptionStyle({ ...preset });
  };

  const handleExportCheckClick = item => {
    if (!item) return;
    if (item.targetType === 'audio') {
      const track = audioTracks.find(candidate => candidate.id === item.targetId);
      if (track) setSelectedAudioTrackId(track.id);
    } else if (item.targetType === 'overlay') {
      setSelectedOverlayLayerId(item.targetId);
    } else if (item.targetType === 'zoom') {
      setSelectedZoomEffectId(item.targetId);
    } else if (item.targetType === 'shape') {
      setSelectedShapeLayerId(item.targetId);
    }
    selectTimelineTime(item.time);
  };

  useEffect(() => {
    const targetId = selectedAudioTrackId
      || selectedOverlayLayerId
      || selectedZoomEffectId
      || selectedShapeLayerId;
    if (!targetId) return;
    const target = Array.from(
      document.querySelectorAll('[data-video-studio-editor-id]'),
    ).find(element => element.dataset.videoStudioEditorId === targetId);
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [
    selectedAudioTrackId,
    selectedOverlayLayerId,
    selectedShapeLayerId,
    selectedZoomEffectId,
  ]);

  const advanceClip = shouldPlay => {
    if (activeIndex < 0 || activeIndex >= timeline.length - 1) {
      videoRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    const nextClip = timeline[activeIndex + 1];
    const followingClip = timeline[activeIndex + 2] || null;
    const currentFrontSlot = previewFrontSlotRef.current;
    const nextFrontSlot = currentFrontSlot === 'a' ? 'b' : 'a';
    const oldFrontVideo = videoRef.current;
    const nextFrontVideo = transitionVideoRef.current;
    const transitionSeek = transitionStartedClipRef.current === activeClip?.id
      ? nextFrontVideo?.currentTime
      : null;
    const nextSlots = {
      a: previewSlotIdsRef.current.a,
      b: previewSlotIdsRef.current.b,
    };
    nextSlots[nextFrontSlot] = nextClip.id;
    nextSlots[currentFrontSlot] = followingClip?.id || '';
    previewSlotIdsRef.current = nextSlots;
    previewFrontSlotRef.current = nextFrontSlot;
    videoRef.current = nextFrontVideo;
    transitionVideoRef.current = oldFrontVideo;
    pendingSeekRef.current = null;
    transitionStartedClipRef.current = '';
    setPreviewSlotIds(nextSlots);
    setPreviewFrontSlot(nextFrontSlot);
    setActiveClipId(nextClip.id);
    setSelectedClipIds([nextClip.id]);
    updateTransitionProgress(0);
    updateCurrentTime(
      Number.isFinite(transitionSeek)
        ? transitionSeek
        : Number(nextClip.trimIn) || 0,
    );
    nextFrontVideo && (nextFrontVideo.playbackRate = getClipSpeed(nextClip));
    nextFrontVideo && (nextFrontVideo.volume = getClipVolumeAtTime(nextClip, Number(nextClip.trimIn) || 0));
    oldFrontVideo && (oldFrontVideo.volume = 0);
    oldFrontVideo?.pause();
    if (shouldPlay && nextFrontVideo) {
      setIsPlaying(true);
      nextFrontVideo.play().catch(() => {
        setIsPlaying(false);
        setNotice(t('videoStudio.mediaError'));
      });
    } else {
      setIsPlaying(false);
    }
  };

  const handleLoadedMetadata = event => {
    const video = event.currentTarget;
    const slot = video === previewARef.current ? 'a' : 'b';
    const clipId = previewSlotIdsRef.current[slot];
    const clip = timeline.find(item => item.id === clipId) || activeClip;
    if (!clip || slot !== previewFrontSlotRef.current) return;
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) return;
    setTimeline(current => current.map(item => (
      item.id === clip.id
        ? {
          ...item,
          sourceDuration: duration,
          trimOut: item.trimOut == null ? duration : Math.min(item.trimOut, duration),
        }
        : item
    )));
    const target = pendingSeekRef.current == null
      ? Number(clip.trimIn) || 0
      : pendingSeekRef.current;
    pendingSeekRef.current = null;
    video.playbackRate = getClipSpeed(clip);
    video.volume = getClipVolumeAtTime(clip, video.currentTime);
      video.currentTime = Math.min(Math.max(0, target), Math.max(0, duration - 0.05));
      video.playbackRate = getClipSpeed(clip);
    updateCurrentTime(video.currentTime);
    if (isPlaying) {
      video.play().catch(() => {
        setIsPlaying(false);
        setNotice(t('videoStudio.mediaError'));
      });
    }
  };

  const handleTransitionLoadedMetadata = event => {
    const video = event.currentTarget;
    const slot = video === previewARef.current ? 'a' : 'b';
    const clipId = previewSlotIdsRef.current[slot];
    const clip = timeline.find(item => item.id === clipId);
    if (!clip || slot === previewFrontSlotRef.current) return;
    const duration = Number(video.duration);
    if (Number.isFinite(duration) && duration > 0) {
      setTimeline(current => current.map(item => (
        item.id === clip.id
          ? {
            ...item,
            sourceDuration: duration,
            trimOut: item.trimOut == null ? duration : Math.min(item.trimOut, duration),
          }
          : item
      )));
    }
    const target = pendingTransitionSeekRef.current == null
      ? Number(clip.trimIn) || 0
      : pendingTransitionSeekRef.current;
    if (target != null && Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = Math.min(Math.max(0, target), Math.max(0, video.duration - 0.05));
      pendingTransitionSeekRef.current = null;
    }
    if (isPlaying && transitionProgressRef.current > 0) {
      video.play().catch(() => {});
    }
  };

  const handlePreviewLoadedMetadata = event => {
    const slot = event.currentTarget === previewARef.current ? 'a' : 'b';
    if (slot === previewFrontSlotRef.current) {
      handleLoadedMetadata(event);
    } else {
      handleTransitionLoadedMetadata(event);
    }
  };

  const handleTimeUpdate = event => {
    const video = event.currentTarget;
    if (video !== videoRef.current) return;
    const time = Number(video.currentTime) || 0;
    updateCurrentTime(time, false);
    if (!activeClip || activeIndex < 0) return;
    const trimIn = Number(activeClip.trimIn) || 0;
    const trimOut = activeClip.trimOut == null
      ? Number(video.duration)
        || Number(activeClip.sourceDuration)
        || trimIn + getClipDuration(activeClip) * getClipSpeed(activeClip)
      : Number(activeClip.trimOut);
    const transitionDuration = getTransitionDuration(timeline, activeIndex);
    const localSequenceTime = Math.max(
      0,
      (time - trimIn) / getClipSpeed(activeClip),
    );
    const transitionStart = getClipDuration(activeClip) - transitionDuration;
    const inTransition = Boolean(nextClip)
      && transitionDuration > 0
      && localSequenceTime >= transitionStart
      && localSequenceTime < getClipDuration(activeClip) - 0.02;

    if (inTransition) {
      const progress = Math.min(1, Math.max(0, (localSequenceTime - transitionStart) / transitionDuration));
      const incoming = transitionVideoRef.current;
      const outgoing = videoRef.current;
      const incomingReady = Boolean(incoming && incoming.readyState >= 1);
      updateTransitionProgress(incomingReady ? progress : 0, false);
      if (incoming) {
        const effectiveProgress = incomingReady ? progress : 0;
        incoming.volume = getClipVolumeAtTime(nextClip, incoming.currentTime) * Math.sin(effectiveProgress * Math.PI / 2);
        if (incomingReady) {
          const expectedTime = (Number(nextClip.trimIn) || 0)
            + (localSequenceTime - transitionStart) * getClipSpeed(nextClip);
          if (!isPlaying || Math.abs(incoming.currentTime - expectedTime) > 0.12) {
            incoming.currentTime = Math.min(
              Math.max(0, expectedTime),
              Math.max(0, Number(incoming.duration) - 0.05),
            );
          }
          if (isPlaying && transitionStartedClipRef.current !== activeClip.id) {
            transitionStartedClipRef.current = activeClip.id;
            incoming.play().catch(() => {});
          }
        }
      }
      if (outgoing) {
        outgoing.volume = getClipVolumeAtTime(activeClip, time) * Math.cos((incomingReady ? progress : 0) * Math.PI / 2);
      }
    } else if (
      transitionStartedClipRef.current === activeClip.id
      && localSequenceTime < transitionStart
    ) {
      transitionStartedClipRef.current = '';
      updateTransitionProgress(0);
      transitionVideoRef.current?.pause();
      transitionVideoRef.current && (transitionVideoRef.current.volume = 0);
      video.volume = getClipVolumeAtTime(activeClip, time);
    }

    if (time >= trimOut - 0.05) {
      advanceClip(isPlaying);
    }
  };

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    if (isPlaying) {
      video.pause();
      transitionVideoRef.current?.pause();
      syncAudioTracksAtSequenceTime(getActiveSequenceTime(), false);
      setIsPlaying(false);
      return;
    }
    if (getActiveSequenceTime() >= totalDuration - 0.05) {
      const firstClip = timeline[0];
      if (!firstClip) return;
      selectClip(firstClip.id, {
        seek: Number(firstClip.trimIn) || 0,
        keepPlaying: true,
      });
      setIsPlaying(true);
      window.requestAnimationFrame(() => {
        videoRef.current?.play().catch(() => {
          setIsPlaying(false);
          setNotice(t('videoStudio.mediaError'));
        });
      });
      return;
    }
    if (activeClip.trimOut != null && video.currentTime >= activeClip.trimOut - 0.05) {
      if (activeIndex < timeline.length - 1) {
        advanceClip(true);
        return;
      }
      pendingSeekRef.current = Number(activeClip.trimIn) || 0;
      video.currentTime = pendingSeekRef.current;
    }
    setIsPlaying(true);
    syncAudioTracksAtSequenceTime(getActiveSequenceTime(), true);
    video.play().catch(() => {
      setIsPlaying(false);
      setNotice(t('videoStudio.mediaError'));
    });
    if (transitionProgressRef.current > 0) {
      transitionVideoRef.current?.play().catch(() => {});
    }
  };

  const resetPreview = () => {
    if (!activeClip) return;
    selectClip(activeClip.id, { seek: Number(activeClip.trimIn) || 0 });
    setNotice('');
  };

  const seekToProjectEdge = edge => {
    if (!timeline.length || !totalDuration) return;
    const targetSequenceTime = edge === 'end'
      ? Math.max(0, totalDuration - 0.05)
      : 0;
    const location = locateSequenceTime(timeline, targetSequenceTime);
    if (!location) return;
    const clipEnd = location.clip.trimOut == null
      ? Number(location.clip.sourceDuration) || location.sourceTime + 0.05
      : Number(location.clip.trimOut);
    const targetSourceTime = edge === 'end'
      ? Math.min(
        Math.max(Number(location.clip.trimIn) || 0, clipEnd - 0.05),
        location.sourceTime,
      )
      : Number(location.clip.trimIn) || 0;
    selectClip(location.clip.id, {
      seek: targetSourceTime,
      transitionProgress: location.transitionProgress,
    });
  };

  const handleTimelineClick = event => {
    if (!timelineTrackRef.current || !timeline.length || event.target.closest('button')) return;
    const targetTime = getSequenceTimeFromClientX(event.clientX);
    if (isSplitMode) {
      splitAtSequenceTime(targetTime);
      return;
    }
    const location = locateSequenceTime(timeline, targetTime);
    if (location) {
      selectClip(location.clip.id, {
        seek: location.sourceTime,
        transitionProgress: location.transitionProgress,
      });
    }
  };

  const handleMinimapClick = event => {
    if (!timeline.length || !totalDuration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const sequenceTime = Math.min(
      totalDuration,
      Math.max(0, ((event.clientX - rect.left) / Math.max(1, rect.width)) * totalDuration),
    );
    const location = locateSequenceTime(timeline, sequenceTime);
    if (!location) return;
    selectClip(location.clip.id, {
      seek: location.sourceTime,
      transitionProgress: location.transitionProgress,
    });
  };

  const addToTimeline = video => {
    if (timeline.some(clip => clip.src === video.src)) {
      setNotice(t('videoStudio.alreadyAdded'));
      return;
    }
    const nextClip = createTimelineClip(video);
    commitTimeline([...timeline, nextClip]);
    setActiveClipId(nextClip.id);
    setSelectedClipIds([nextClip.id]);
    setNotice(t('videoStudio.addedToTimeline'));
  };

  const insertLibraryVideoAtPlayhead = video => {
    if (!video) return;
    if (timeline.some(clip => clip.src === video.src)) {
      setNotice(t('videoStudio.alreadyAdded'));
      return;
    }

    const nextClip = createTimelineClip(video);
    const sequenceTime = timeline.length
      ? Math.min(totalDuration, Math.max(0, getActiveSequenceTime()))
      : 0;
    const location = timeline.length
      ? locateSequenceTime(timeline, sequenceTime)
      : null;
    const insertIndex = !location || sequenceTime >= totalDuration - 0.05
      ? timeline.length
      : location.index;
    const nextTimeline = [...timeline];
    nextTimeline.splice(insertIndex, 0, nextClip);
    commitTimeline(nextTimeline);
    setActiveClipId(nextClip.id);
    setSelectedClipIds([nextClip.id]);
    setNotice(t('videoStudio.insertedAtPlayhead'));
  };

  const addAvailableLibraryVideos = () => {
    if (!availableLibraryVideos.length) {
      setNotice(t('videoStudio.allAssetsAdded'));
      return;
    }
    const nextClips = availableLibraryVideos.map(createTimelineClip);
    const nextTimeline = [...timeline, ...nextClips];
    commitTimeline(nextTimeline);
    const firstAdded = nextClips[0];
    setActiveClipId(firstAdded?.id || '');
    setSelectedClipIds(firstAdded?.id ? [firstAdded.id] : []);
    setNotice(t('videoStudio.addedToTimeline'));
  };

  const replaceActiveClip = video => {
    if (!video || !activeClip) return;
    if (activeClip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    renderedPreviewSlotIdsRef.current = { a: '', b: '' };
    renderedPreviewSourcesRef.current = { a: '', b: '' };
    const nextSourceDuration = Number(video.sourceDuration) || 0;
    const previousTrimIn = Math.max(0, Number(activeClip.trimIn) || 0);
    const previousTrimOut = activeClip.trimOut == null
      ? null
      : Math.max(0, Number(activeClip.trimOut) || 0);
    const nextTrimIn = nextSourceDuration
      ? Math.min(previousTrimIn, Math.max(0, nextSourceDuration - 0.1))
      : previousTrimIn;
    const nextTrimOut = previousTrimOut == null || !nextSourceDuration
      ? previousTrimOut
      : Math.min(
        nextSourceDuration,
        Math.max(nextTrimIn + 0.1, previousTrimOut),
      );
    const nextTimeline = timeline.map(clip => (
      clip.id === activeClip.id
        ? {
          ...clip,
          src: video.src,
          poster: video.poster,
          title: video.title,
          meta: video.meta,
          source: video.source,
          sourceDuration: video.sourceDuration,
          shotId: video.shotId,
          storyboardId: video.storyboardId,
          batchId: video.batchId,
          groupKey: video.groupKey,
          groupLabel: video.groupLabel,
          groupMeta: video.groupMeta,
          groupType: video.groupType,
          groupId: video.groupId,
          groupDisplayId: video.groupDisplayId,
          prompt: video.prompt,
          createdAt: video.createdAt,
          trimIn: nextTrimIn,
          trimOut: nextTrimOut,
        }
        : clip
    ));
    commitTimeline(nextTimeline);
    setActiveClipId(activeClip.id);
    setSelectedClipIds([activeClip.id]);
    setLibraryPreviewId(video.id);
    pendingSeekRef.current = nextTrimIn;
    updateCurrentTime(nextTrimIn);
    setNotice(t('videoStudio.replacedClip'));
  };

  const resetLibraryDrag = () => {
    setDraggingLibraryVideoId('');
    setDragOverClipId('');
    setDropPosition('');
  };

  const insertLibraryVideo = (video, targetClipId = '', position = 'after') => {
    if (!video) return;
    if (timeline.some(clip => clip.src === video.src)) {
      setNotice(t('videoStudio.alreadyAdded'));
      resetLibraryDrag();
      return;
    }

    const nextClip = createTimelineClip(video);
    const nextTimeline = [...timeline];
    const targetIndex = targetClipId
      ? nextTimeline.findIndex(clip => clip.id === targetClipId)
      : -1;
    const insertIndex = targetIndex < 0
      ? nextTimeline.length
      : position === 'before'
        ? targetIndex
        : targetIndex + 1;
    nextTimeline.splice(insertIndex, 0, nextClip);
    commitTimeline(nextTimeline);
    setActiveClipId(nextClip.id);
    setSelectedClipIds([nextClip.id]);
    setNotice(t('videoStudio.addedToTimeline'));
    resetLibraryDrag();
  };

  const handleLibraryDrop = (event, targetClipId = '', position = 'after') => {
    event.preventDefault();
    event.stopPropagation();
    const video = library.find(item => item.id === draggingLibraryVideoId);
    insertLibraryVideo(video, targetClipId, position);
  };

  const removeSelectedClips = idsToRemove => {
    const ids = new Set(idsToRemove?.length ? idsToRemove : selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const removableIds = new Set(
      timeline.filter(clip => ids.has(clip.id) && !clip.locked).map(clip => clip.id),
    );
    if (!removableIds.size) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const firstRemovedIndex = timeline.findIndex(clip => removableIds.has(clip.id));
    if (firstRemovedIndex < 0) return;
    const nextTimeline = timeline.filter(clip => !removableIds.has(clip.id));
    commitTimeline(nextTimeline);
    const replacement = nextTimeline[Math.min(firstRemovedIndex, nextTimeline.length - 1)];
    setActiveClipId(replacement?.id || '');
    setSelectedClipIds(replacement?.id ? [replacement.id] : []);
    updateCurrentTime(Number(replacement?.trimIn) || 0);
    setIsPlaying(false);
    setNotice(t('videoStudio.deletedClips', { count: removableIds.size }));
  };

  const removeClip = clipId => removeSelectedClips([clipId]);

  const moveClip = (clipId, direction) => {
    const index = timeline.findIndex(clip => clip.id === clipId);
    const nextIndex = index + direction;
    if (
      index < 0
      || nextIndex < 0
      || nextIndex >= timeline.length
      || timeline[index]?.locked
      || timeline[nextIndex]?.locked
    ) {
      if (timeline[index]?.locked || timeline[nextIndex]?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const next = [...timeline];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    commitTimeline(next);
  };

  const moveSelectedClips = direction => {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const selected = timeline.filter(clip => ids.has(clip.id));
    if (selected.length < 2) {
      if (selected[0]) moveClip(selected[0].id, direction);
      return;
    }
    if (selected.some(clip => clip.locked)) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const next = [...timeline];
    if (direction < 0) {
      for (let index = 1; index < next.length; index += 1) {
        if (ids.has(next[index].id) && !ids.has(next[index - 1].id)) {
          if (next[index - 1].locked) {
            setNotice(t('videoStudio.lockedSelection'));
            return;
          }
          [next[index - 1], next[index]] = [next[index], next[index - 1]];
        }
      }
    } else {
      for (let index = next.length - 2; index >= 0; index -= 1) {
        if (ids.has(next[index].id) && !ids.has(next[index + 1].id)) {
          if (next[index + 1].locked) {
            setNotice(t('videoStudio.lockedSelection'));
            return;
          }
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
        }
      }
    }
    if (next.every((clip, index) => clip.id === timeline[index]?.id)) return;
    commitTimeline(next);
    setNotice(t('videoStudio.selectedClipsMoved'));
  };

  const duplicateSelectedClips = () => {
    const selected = timeline.filter(clip => selectedClipIds.includes(clip.id));
    if (!selected.length) {
      if (activeClipId) duplicateClip(activeClipId);
      return;
    }
    if (selected.some(clip => clip.locked)) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const usedIds = new Set(timeline.map(clip => clip.id));
    const copies = selected.map(clip => {
      let suffix = 1;
      let id = `${clip.id}-group-copy-${suffix}`;
      while (usedIds.has(id)) {
        suffix += 1;
        id = `${clip.id}-group-copy-${suffix}`;
      }
      usedIds.add(id);
      return {
        ...clip,
        id,
        title: `${clip.title} ${t('videoStudio.copySuffix')}`,
      };
    });
    const lastSelectedIndex = Math.max(...selected.map(clip => timeline.findIndex(item => item.id === clip.id)));
    const next = [...timeline];
    next.splice(lastSelectedIndex + 1, 0, ...copies);
    commitTimeline(next);
    setActiveClipId(copies[0].id);
    setSelectedClipIds(copies.map(clip => clip.id));
    updateCurrentTime(Number(copies[0].trimIn) || 0);
    setNotice(t('videoStudio.selectedClipsDuplicated', { count: copies.length }));
  };

  const duplicateClip = clipId => {
    const index = timeline.findIndex(clip => clip.id === clipId);
    if (index < 0) return;
    const clip = timeline[index];
    if (clip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    let copyIndex = 1;
    while (timeline.some(item => item.id === `${clip.id}-copy-${copyIndex}`)) {
      copyIndex += 1;
    }
    const copy = {
      ...clip,
      id: `${clip.id}-copy-${copyIndex}`,
      title: `${clip.title} ${t('videoStudio.copySuffix')}`,
    };
    const nextTimeline = [...timeline];
    nextTimeline.splice(index + 1, 0, copy);
    commitTimeline(nextTimeline);
    setActiveClipId(copy.id);
    setSelectedClipIds([copy.id]);
    updateCurrentTime(Number(copy.trimIn) || 0);
    setNotice(t('videoStudio.duplicatedClip'));
  };

  const resetClipTrim = clipId => {
    const clip = timeline.find(item => item.id === clipId);
    if (!clip) return;
    if (clip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(item => (
      item.id === clipId
        ? { ...item, trimIn: 0, trimOut: null }
        : item
    )));
    if (clipId === activeClipId) {
      pendingSeekRef.current = 0;
      updateCurrentTime(0);
      if (videoRef.current) videoRef.current.currentTime = 0;
    }
    setNotice(t('videoStudio.trimReset'));
  };

  const toggleClipMute = clipId => {
    const clip = timeline.find(item => item.id === clipId);
    if (!clip) return;
    if (clip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const muted = !clip.muted;
    commitTimeline(timeline.map(item => (
      item.id === clipId ? { ...item, muted } : item
    )));
    if (clipId === activeClipId && videoRef.current) {
      videoRef.current.volume = getClipVolumeAtTime(
        { ...clip, muted },
        Number(videoRef.current.currentTime) || 0,
      );
    }
  };

  const updateClipVolume = value => {
    if (!activeClip || activeClip.locked) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const volume = Math.min(1, Math.max(0, Number(value) || 0));
    commitTimeline(timeline.map(item => (
      item.id === activeClip.id
        ? { ...item, volume, muted: volume === 0 }
        : item
    )));
    if (videoRef.current) {
      videoRef.current.volume = getClipVolumeAtTime(
        { ...activeClip, volume, muted: volume === 0 },
        Number(videoRef.current.currentTime) || 0,
      );
    }
  };

  const updateClipSpeed = value => {
    if (!activeClip || activeClip.locked) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const speed = getClipSpeed({ speed: value });
    commitTimeline(timeline.map(item => (
      item.id === activeClip.id ? { ...item, speed } : item
    )));
    if (videoRef.current) videoRef.current.playbackRate = speed;
    updateCurrentTime(Number(activeClip.trimIn) || 0);
  };

  const updateClipFade = (field, value) => {
    if (!activeClip || activeClip.locked) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const maxFade = Math.max(0, (Number(activeClip.sourceDuration) || getClipDuration(activeClip)) / 2);
    const fade = Math.min(maxFade, Math.max(0, Number(value) || 0));
    commitTimeline(timeline.map(item => (
      item.id === activeClip.id ? { ...item, [field]: fade } : item
    )));
  };

  const applyTransitionToSelected = type => {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    if (!ids.size || !timeline.length) return;
    commitTimeline(timeline.map((clip, index) => (
      ids.has(clip.id) && !clip.locked && index < timeline.length - 1
        ? { ...clip, transitionType: type }
        : clip
    )));
    setNotice(t('videoStudio.batchTransitionApplied'));
  };

  const applyTransitionDurationToSelected = value => {
    const duration = Math.min(1.5, Math.max(0, Number(value) || 0));
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked
        ? { ...clip, transitionDuration: duration }
        : clip
    )));
    setNotice(t('videoStudio.batchTransitionDurationApplied'));
  };

  const copyClipSettings = () => {
    if (!activeClip) return;
    setCopiedClipSettings({
      volume: Number.isFinite(Number(activeClip.volume))
        ? Math.min(1, Math.max(0, Number(activeClip.volume)))
        : 1,
      muted: Boolean(activeClip.muted),
      speed: getClipSpeed(activeClip),
      fadeIn: getClipFade(activeClip, 'fadeIn'),
      fadeOut: getClipFade(activeClip, 'fadeOut'),
      transitionType: getTransitionType(timeline, activeIndex),
      transitionDuration: Number(activeClip.transitionDuration) || DEFAULT_TRANSITION_DURATION,
    });
    setNotice(t('videoStudio.clipSettingsCopied'));
  };

  const pasteClipSettings = () => {
    if (!copiedClipSettings) return;
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map((clip, index) => (
      ids.has(clip.id) && !clip.locked
        ? {
          ...clip,
          volume: copiedClipSettings.volume,
          muted: copiedClipSettings.muted,
          speed: copiedClipSettings.speed,
          fadeIn: copiedClipSettings.fadeIn,
          fadeOut: copiedClipSettings.fadeOut,
          transitionType: index < timeline.length - 1
            ? copiedClipSettings.transitionType
            : clip.transitionType,
          transitionDuration: copiedClipSettings.transitionDuration,
        }
        : clip
    )));
    setNotice(t('videoStudio.clipSettingsPasted'));
  };

  const applyMuteToSelected = muted => {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked ? { ...clip, muted } : clip
    )));
    setNotice(t('videoStudio.batchAudioApplied'));
  };

  const applyVolumeToSelected = value => {
    const volume = Math.min(1, Math.max(0, Number(value) || 0));
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked
        ? { ...clip, volume, muted: volume === 0 }
        : clip
    )));
    setNotice(t('videoStudio.batchAudioApplied'));
  };

  const applySpeedToSelected = value => {
    const speed = getClipSpeed({ speed: value });
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked ? { ...clip, speed } : clip
    )));
    if (activeClip && ids.has(activeClip.id) && !activeClip.locked && videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    setNotice(t('videoStudio.batchSpeedApplied'));
  };

  const applyFadeToSelected = value => {
    const [field, rawFade] = String(value || '').split(':');
    if (!['fadeIn', 'fadeOut'].includes(field)) return;
    const fade = Math.max(0, Number(rawFade) || 0);
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const editableCount = timeline.filter(clip => ids.has(clip.id) && !clip.locked).length;
    if (!editableCount) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(clip => {
      if (!ids.has(clip.id) || clip.locked) return clip;
      const maxFade = Math.max(0, (Number(clip.sourceDuration) || getClipDuration(clip)) / 2);
      return { ...clip, [field]: Math.min(maxFade, fade) };
    }));
    setNotice(t('videoStudio.batchFadeApplied'));
  };

  const selectAllClips = () => {
    if (!timeline.length) return;
    setSelectedClipIds(timeline.map(clip => clip.id));
    setActiveClipId(activeClipId || timeline[0].id);
  };

  const clearClipSelection = () => {
    setSelectedClipIds([]);
  };

  const invertClipSelection = () => {
    const selected = new Set(selectedClipIds);
    const next = timeline.filter(clip => !selected.has(clip.id)).map(clip => clip.id);
    setSelectedClipIds(next);
    if (next.length && !next.includes(activeClipId)) setActiveClipId(next[0]);
  };

  const copyCaptionToSelected = () => {
    if (!activeClip?.caption) {
      setNotice(t('videoStudio.captionEmpty'));
      return;
    }
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked ? { ...clip, caption: activeClip.caption } : clip
    )));
    setNotice(t('videoStudio.batchCaptionApplied'));
  };

  const clearCaptionForSelected = () => {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) && !clip.locked ? { ...clip, caption: '' } : clip
    )));
    setNotice(t('videoStudio.batchCaptionCleared'));
  };

  const toggleLockSelected = () => {
    const ids = new Set(selectedClipIds.length ? selectedClipIds : [activeClipId]);
    const selected = timeline.filter(clip => ids.has(clip.id));
    if (!selected.length) return;
    const nextLocked = selected.some(clip => !clip.locked);
    commitTimeline(timeline.map(clip => (
      ids.has(clip.id) ? { ...clip, locked: nextLocked } : clip
    )));
    setNotice(nextLocked ? t('videoStudio.clipsLocked') : t('videoStudio.clipsUnlocked'));
  };

  const addMarker = () => {
    if (!timeline.length) return;
    const time = isSnapEnabled ? snapSequenceTime(timeline, getActiveSequenceTime()) : getActiveSequenceTime();
    if (markers.some(marker => Math.abs(marker.time - time) < 0.12)) {
      setNotice(t('videoStudio.markerExists'));
      return;
    }
    const marker = {
      id: `marker-${Date.now()}-${markers.length}`,
      time,
      label: activeClip?.title || t('videoStudio.chapterDefault', { index: markers.length + 1 }),
    };
    setMarkers(current => [...current, marker].sort((left, right) => left.time - right.time));
    setNotice(t('videoStudio.markerAdded'));
  };

  const removeMarker = markerId => {
    setMarkers(current => current.filter(marker => marker.id !== markerId));
  };

  const updateMarkerLabel = (markerId, value) => {
    const label = String(value || '').trim();
    setMarkers(current => current.map(marker => (
      marker.id === markerId
        ? { ...marker, label: label || t('videoStudio.chapterDefault', { index: current.findIndex(item => item.id === markerId) + 1 }) }
        : marker
    )));
  };

  const importLocalVideos = event => {
    const files = Array.from(event.currentTarget.files || [])
      .filter(file => file.type.startsWith('video/'));
    if (!files.length) {
      event.currentTarget.value = '';
      setNotice(t('videoStudio.noVideoFiles'));
      return;
    }
    const imported = files.map((file, index) => normalizeVideo({
      id: `local-${Date.now()}-${index}`,
      src: URL.createObjectURL(file),
      title: file.name.replace(/\.[^/.]+$/, '') || file.name,
      meta: t('videoStudio.localAsset'),
      sourceDuration: 0,
      local: true,
    }, index, 'local'));
    setLibrary(current => [...current, ...imported.filter(Boolean)]);
    setNotice(t('videoStudio.importedVideos', { count: imported.length }));
    event.currentTarget.value = '';
  };

  const importLocalAudio = event => {
    const files = Array.from(event.currentTarget.files || [])
      .filter(file => file.type.startsWith('audio/'));
    if (!files.length) {
      event.currentTarget.value = '';
      setNotice(t('videoStudio.noAudioFiles'));
      return;
    }
    const imported = files.map((file, index) => {
      const src = URL.createObjectURL(file);
      const track = normalizeAudioTrack({
        id: `audio-${Date.now()}-${index}`,
        src,
        title: file.name.replace(/\.[^/.]+$/, '') || file.name,
        type: file.type.includes('voice') ? 'voice' : 'music',
        local: true,
      }, index);
      if (track) {
        const probe = document.createElement('audio');
        probe.preload = 'metadata';
        probe.src = src;
        probe.addEventListener('loadedmetadata', () => {
          if (Number.isFinite(probe.duration) && probe.duration > 0) {
            setAudioTracks(current => current.map(item => (
              item.id === track.id ? { ...item, duration: probe.duration } : item
            )));
          }
          probe.removeAttribute('src');
          probe.load();
        }, { once: true });
        probe.addEventListener('error', () => {
          setNotice(t('videoStudio.audioReadFailed', { name: file.name }));
        }, { once: true });
        probe.load();
      }
      return track;
    }).filter(Boolean);
    setAudioTracks(current => [
      ...current,
      ...imported.map(track => ({
        ...track,
        start: 0,
      })),
    ]);
    setNotice(t('videoStudio.importedAudio', { count: imported.length }));
    event.currentTarget.value = '';
  };

  const updateAudioTrack = (trackId, patch) => {
    setAudioTracks(current => current.map(track => (
      track.id === trackId ? { ...track, ...patch } : track
    )));
  };

  const setAudioTrackStartAtPlayhead = trackId => {
    const start = Math.max(0, Math.min(totalDuration, getActiveSequenceTime()));
    updateAudioTrack(trackId, { start });
    setSelectedAudioTrackId(trackId);
    setNotice(t('videoStudio.audioStartSet'));
  };

  const updateAudioFade = (trackId, field, value) => {
    setAudioTracks(current => current.map(track => {
      if (track.id !== trackId) return track;
      const maxFade = Math.max(0, (Number(track.duration) || 10) / 2);
      return { ...track, [field]: Math.min(maxFade, Math.max(0, Number(value) || 0)) };
    }));
  };

  const removeAudioTrack = trackId => {
    const audio = audioRefsRef.current.get(trackId);
    audio?.pause();
    if (selectedAudioTrackId === trackId) setSelectedAudioTrackId('');
    setAudioTracks(current => current.filter(track => track.id !== trackId));
  };

  const applyExportPreset = preset => {
    const config = EXPORT_PRESETS[preset];
    if (!config) return;
    setExportPreset(preset);
    setAspectRatio(config.aspectRatio);
    setExportFrameRate(config.frameRate);
    setExportQuality(config.quality);
  };

  const addOverlayLayer = kind => {
    const nextIndex = overlayLayers.length + 1;
    const layer = normalizeOverlayLayer({
      id: `overlay-${Date.now()}-${nextIndex}`,
      kind,
      title: kind === 'scene'
        ? t('videoStudio.sceneCardDefault', { index: nextIndex })
        : kind === 'title'
          ? t('videoStudio.titleCardDefault')
          : t('videoStudio.textLayerDefault'),
      body: kind === 'scene' ? t('videoStudio.sceneCardBody') : '',
      start: getActiveSequenceTime(),
      end: Math.min(totalDuration || getActiveSequenceTime() + 3, getActiveSequenceTime() + 3),
      position: kind === 'scene' ? 'top' : 'center',
    }, nextIndex, totalDuration);
    setOverlayLayers(current => [...current, layer]);
    setSelectedOverlayLayerId(layer.id);
    setNotice(t('videoStudio.overlayAdded'));
  };

  const updateOverlayLayer = (layerId, patch) => {
    setOverlayLayers(current => current.map(layer => (
      layer.id === layerId ? { ...layer, ...patch } : layer
    )));
  };

  const removeOverlayLayer = layerId => {
    if (selectedOverlayLayerId === layerId) setSelectedOverlayLayerId('');
    setOverlayLayers(current => current.filter(layer => layer.id !== layerId));
  };

  const addZoomEffect = () => {
    const start = getActiveSequenceTime();
    const effect = normalizeZoomEffect({
      id: `zoom-${Date.now()}`,
      start,
      end: Math.min(totalDuration || start + 2, start + 2),
      scale: 115,
    }, zoomEffects.length, totalDuration);
    setZoomEffects(current => [...current, effect]);
    setSelectedZoomEffectId(effect.id);
    setNotice(t('videoStudio.zoomEffectAdded'));
  };

  const updateZoomEffect = (effectId, patch) => {
    setZoomEffects(current => current.map(effect => (
      effect.id === effectId ? { ...effect, ...patch } : effect
    )));
  };

  const removeZoomEffect = effectId => {
    if (selectedZoomEffectId === effectId) setSelectedZoomEffectId('');
    setZoomEffects(current => current.filter(effect => effect.id !== effectId));
  };

  const addShapeLayer = kind => {
    const start = getActiveSequenceTime();
    const layer = normalizeShapeLayer({
      id: `shape-${Date.now()}`,
      kind,
      start,
      end: Math.min(totalDuration || start + 2, start + 2),
      label: kind === 'badge' ? String(shapeLayers.length + 1) : '',
    }, shapeLayers.length, totalDuration);
    setShapeLayers(current => [...current, layer]);
    setSelectedShapeLayerId(layer.id);
    setNotice(t('videoStudio.shapeAdded'));
  };

  const updateShapeLayer = (layerId, patch) => {
    setShapeLayers(current => current.map(layer => (
      layer.id === layerId ? { ...layer, ...patch } : layer
    )));
  };

  const removeShapeLayer = layerId => {
    if (selectedShapeLayerId === layerId) setSelectedShapeLayerId('');
    setShapeLayers(current => current.filter(layer => layer.id !== layerId));
  };

  const applyScriptToCaptions = () => {
    const lines = scriptText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length || !timeline.length) {
      setNotice(t('videoStudio.scriptNeedsLines'));
      return;
    }
    commitTimeline(timeline.map((clip, index) => (
      lines[index] ? { ...clip, caption: lines[index] } : clip
    )));
    setNotice(t('videoStudio.scriptApplied'));
  };

  const replaceCaptions = () => {
    const query = captionQuery.trim();
    if (!query) {
      setNotice(t('videoStudio.captionSearchNeedsQuery'));
      return;
    }
    const matcher = new RegExp(escapeRegExp(query), 'gi');
    let changedCount = 0;
    const nextTimeline = timeline.map(clip => {
      if (
        clip.locked
        || !String(clip.caption || '').toLowerCase().includes(query.toLowerCase())
      ) return clip;
      changedCount += 1;
      return {
        ...clip,
        caption: String(clip.caption).replace(new RegExp(matcher.source, 'gi'), captionReplacement),
      };
    });
    if (!changedCount) {
      setNotice(t('videoStudio.captionReplaceNoMatch'));
      return;
    }
    commitTimeline(nextTimeline);
    setNotice(t('videoStudio.captionReplaced', { count: changedCount }));
  };

  const addReviewNote = () => {
    const text = reviewText.trim();
    if (!text || !timeline.length) return;
    const time = isSnapEnabled ? snapSequenceTime(timeline, getActiveSequenceTime()) : getActiveSequenceTime();
    setReviewNotes(current => [
      ...current,
      { id: `review-${Date.now()}`, time, text, author: currentUser?.name || '', resolved: false },
    ].sort((left, right) => left.time - right.time));
    setReviewText('');
    setReviewOpen(true);
    setNotice(t('videoStudio.reviewNoteAdded'));
  };

  const toggleReviewNote = noteId => {
    setReviewNotes(current => current.map(note => (
      note.id === noteId ? { ...note, resolved: !note.resolved } : note
    )));
  };

  const removeReviewNote = noteId => {
    setReviewNotes(current => current.filter(note => note.id !== noteId));
  };

  const jumpToNextReviewNote = () => {
    const pendingNotes = reviewNotes
      .filter(note => !note.resolved)
      .sort((left, right) => left.time - right.time);
    const cursorTime = getActiveSequenceTime();
    const nextNote = pendingNotes.find(note => note.time > cursorTime + 0.05)
      || pendingNotes[0];
    if (!nextNote) {
      setNotice(t('videoStudio.noPendingReview'));
      return;
    }
    const location = locateSequenceTime(timeline, nextNote.time);
    if (location) {
      selectClip(location.clip.id, {
        seek: location.sourceTime,
        transitionProgress: location.transitionProgress,
      });
      setReviewOpen(true);
      setMobilePanel('inspector');
    }
  };

  const copyReviewSummary = async () => {
    const content = [
      projectTitle || t('videoStudio.projectUntitled'),
      ...reviewNotes.map(note => `[${formatTime(note.time)}] ${note.resolved ? '[已处理] ' : ''}${note.text}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(content);
      setNotice(t('videoStudio.reviewCopied'));
    } catch {
      setNotice(t('videoStudio.reviewCopyFailed'));
    }
  };

  const updateClipCaption = value => {
    if (!activeClip || activeClip.locked) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    commitTimeline(timeline.map(item => (
      item.id === activeClip.id ? { ...item, caption: value } : item
    )));
  };

  const updateCaptionForClip = (clipId, value) => {
    const clip = timeline.find(item => item.id === clipId);
    if (!clip || clip.locked) return;
    commitTimeline(timeline.map(item => (
      item.id === clipId ? { ...item, caption: value } : item
    )));
  };

  const updateCaptionStyle = patch => {
    setCaptionStyle(current => normalizeCaptionStyle({ ...current, ...patch }));
  };

  const exportSubtitles = () => {
    const entries = timelineLayout
      .filter(item => String(item.clip.caption || '').trim())
      .map((item, index) => ({
        index: index + 1,
        start: item.start,
        end: Math.max(item.start + 0.1, item.end),
        text: String(item.clip.caption).trim(),
      }));
    if (!entries.length) {
      setNotice(t('videoStudio.noCaptionsToExport'));
      return;
    }
    const content = `${entries.map(entry => (
      `${entry.index}\n${formatSrtTime(entry.start)} --> ${formatSrtTime(entry.end)}\n${entry.text}\n`
    )).join('\n')}`;
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${projectTitle || 'lovioa-cut'}.srt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(t('videoStudio.subtitlesExported'));
  };

  const updateTransitionSettings = (field, value) => {
    if (
      activeIndex < 0
      || activeIndex >= timeline.length - 1
      || activeClip?.locked
    ) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const nextValue = field === 'transitionDuration'
      ? Math.min(1.5, Math.max(0, Number(value) || 0))
      : value;
    commitTimeline(timeline.map((clip, index) => (
      index === activeIndex ? { ...clip, [field]: nextValue } : clip
    )));
  };

  const handleClipContextMenu = (event, clip) => {
    event.preventDefault();
    event.stopPropagation();
    if (clip.id !== activeClipId) {
      selectClip(clip.id, { seek: Number(clip.trimIn) || 0 });
    }
    setContextMenu({
      clipId: clip.id,
      x: Math.min(event.clientX, Math.max(12, window.innerWidth - 222)),
      y: Math.min(event.clientY, Math.max(12, window.innerHeight - 286)),
    });
  };

  const handleContextMenuAction = action => {
    const clipId = contextMenu?.clipId;
    const clip = timeline.find(item => item.id === clipId);
    if (!clip) {
      setContextMenu(null);
      return;
    }
    setContextMenu(null);
    if (action === 'select') {
      selectClip(clip.id, { seek: Number(clip.trimIn) || 0 });
    } else if (action === 'split' && clip.id === activeClipId) {
      splitAtSequenceTime(getActiveSequenceTime());
    } else if (action === 'duplicate') {
      duplicateClip(clip.id);
    } else if (action === 'moveUp') {
      moveClip(clip.id, -1);
    } else if (action === 'moveDown') {
      moveClip(clip.id, 1);
    } else if (action === 'remove') {
      removeClip(clip.id);
    }
  };

  const updateTrim = (field, value) => {
    if (!activeClip || activeClip.locked) {
      if (activeClip?.locked) setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const max = Number(activeClip.sourceDuration) || Number(videoRef.current?.duration) || 1;
    commitTimeline(updateClipTrimValue(timeline, activeClip.id, field, value, max));
    if (field === 'trimIn' && videoRef.current) {
      const numeric = Math.min(max, Math.max(0, Number(value) || 0));
      videoRef.current.currentTime = numeric;
    updateCurrentTime(numeric);
    }
  };

  const getSequenceTimeFromClientX = clientX => {
    const track = timelineTrackRef.current;
    if (!track || !totalDuration) return 0;
    const rect = track.getBoundingClientRect();
    const sequenceTime = Math.min(
      totalDuration,
      Math.max(0, (clientX - rect.left - TIMELINE_TRACK_PADDING) / Math.max(24, timelineZoom)),
    );
    return isSnapEnabled ? snapSequenceTime(timeline, sequenceTime) : sequenceTime;
  };

  const splitAtSequenceTime = sequenceTime => {
    const snappedSequenceTime = isSnapEnabled
      ? snapSequenceTime(timeline, sequenceTime)
      : sequenceTime;
    const location = locateSequenceTime(timeline, snappedSequenceTime);
    if (!location) return;
    const clip = location.clip;
    if (clip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const duration = getClipDuration(clip);
    if (location.localTime < 0.1 || location.localTime > duration - 0.1) {
      setNotice(t('videoStudio.splitUnavailable'));
      return;
    }
    const sourceDuration = Number(clip.sourceDuration)
      || Number(videoRef.current?.duration)
      || Math.max(Number(clip.trimOut) || 0, getClipDuration(clip));
    const splitSourceTime = Math.min(
      sourceDuration - 0.05,
      Math.max((Number(clip.trimIn) || 0) + 0.05, location.sourceTime),
    );
    const splitId = `${clip.id}-split-${Math.round(snappedSequenceTime * 1000)}-${timeline.length}`;
    const firstClip = {
      ...clip,
      id: `${splitId}-a`,
      sourceDuration,
      trimOut: splitSourceTime,
    };
    const secondClip = {
      ...clip,
      id: `${splitId}-b`,
      sourceDuration,
      trimIn: splitSourceTime,
    };
    const nextTimeline = timeline.flatMap(item => (
      item.id === clip.id ? [firstClip, secondClip] : [item]
    ));
    commitTimeline(nextTimeline);
    setActiveClipId(secondClip.id);
    setSelectedClipIds([secondClip.id]);
    pendingSeekRef.current = splitSourceTime;
    updateCurrentTime(splitSourceTime);
    setNotice(t('videoStudio.splitSuccess'));
  };

  const handleTimelinePointerMove = event => {
    if (!timeline.length || draggingClipId || trimDrag) return;
    const sequenceTime = getSequenceTimeFromClientX(event.clientX);
    if (hoveredTimelineFrameRef.current === null) {
      hoveredTimelineFrameRef.current = window.requestAnimationFrame(() => {
        hoveredTimelineFrameRef.current = null;
        setHoveredTimelineTime(sequenceTime);
      });
    }
    if (isPlaying) return;
    const location = locateSequenceTime(timeline, sequenceTime);
    if (!location) return;
    if (location.clip.id !== activeClipId) {
      selectClip(location.clip.id, {
        seek: location.sourceTime,
        preserveSelectionAnchor: true,
      });
      return;
    }
    if (!videoRef.current) return;
    const target = Math.max(
      Number(location.clip.trimIn) || 0,
      Math.min(
        Number(location.clip.trimOut) || Number(videoRef.current.duration) || location.sourceTime,
        location.sourceTime,
      ),
    );
    if (Math.abs(videoRef.current.currentTime - target) < 0.06) return;
    videoRef.current.currentTime = target;
    updateCurrentTime(target);
  };

  const handleTimelinePointerLeave = () => {
    if (hoveredTimelineFrameRef.current !== null) {
      window.cancelAnimationFrame(hoveredTimelineFrameRef.current);
      hoveredTimelineFrameRef.current = null;
    }
    setHoveredTimelineTime(null);
  };

  const handleClipClick = (event, clip) => {
    event.stopPropagation();
    if (trimDrag) return;
    if (isSplitMode) {
      splitAtSequenceTime(getSequenceTimeFromClientX(event.clientX));
      return;
    }
    const layout = timelineLayout.find(item => item.clip.id === clip.id);
    const sequenceTime = getSequenceTimeFromClientX(event.clientX);
    const localTime = layout
      ? Math.max(0, Math.min(layout.duration, sequenceTime - layout.start))
      : 0;
    selectClip(clip.id, {
      seek: (Number(clip.trimIn) || 0) + localTime * getClipSpeed(clip),
      range: event.shiftKey,
      toggle: event.metaKey || event.ctrlKey,
    });
  };

  const handleClipDrop = (targetClipId, position = dropPosition || 'before') => {
    if (!draggingClipId || draggingClipId === targetClipId) return;
    const nextTimeline = [...timeline];
    const fromIndex = nextTimeline.findIndex(clip => clip.id === draggingClipId);
    const targetIndexBeforeMove = nextTimeline.findIndex(clip => clip.id === targetClipId);
    if (
      fromIndex < 0
      || targetIndexBeforeMove < 0
      || nextTimeline[fromIndex]?.locked
      || nextTimeline[targetIndexBeforeMove]?.locked
    ) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    const [movedClip] = nextTimeline.splice(fromIndex, 1);
    const targetIndex = nextTimeline.findIndex(clip => clip.id === targetClipId);
    if (targetIndex < 0) return;
    nextTimeline.splice(position === 'after' ? targetIndex + 1 : targetIndex, 0, movedClip);
    commitTimeline(nextTimeline);
    setDraggingClipId('');
    setDragOverClipId('');
    setDropPosition('');
  };

  const beginTimelineTrim = (event, clipId, field) => {
    event.preventDefault();
    event.stopPropagation();
    const clip = timeline.find(item => item.id === clipId);
    if (!clip) return;
    if (clip.locked) {
      setNotice(t('videoStudio.lockedSelection'));
      return;
    }
    setActiveClipId(clipId);
    setSelectedClipIds([clipId]);
    const initialTimeline = cloneTimeline(timeline);
    const startValue = field === 'trimIn'
      ? Number(clip.trimIn) || 0
      : clip.trimOut == null
        ? Number(clip.sourceDuration) || Number(videoRef.current?.duration) || getClipDuration(clip)
        : Number(clip.trimOut);
    const fallbackDuration = Number(clip.sourceDuration)
      || Number(videoRef.current?.duration)
      || getClipDuration(clip);
    const startX = event.clientX;
    let changed = false;
    setTrimDrag({ clipId, field, value: startValue });

    const handleMove = moveEvent => {
      const rawValue = startValue + ((moveEvent.clientX - startX) / Math.max(24, timelineZoom));
      const nextValue = isSnapEnabled ? Math.round(rawValue * 10) / 10 : rawValue;
      const nextTimeline = updateClipTrimValue(timeline, clipId, field, nextValue, fallbackDuration);
      setTimeline(current => updateClipTrimValue(current, clipId, field, nextValue, fallbackDuration));
      const nextClip = nextTimeline.find(item => item.id === clipId);
      const effectiveValue = field === 'trimIn' ? nextClip?.trimIn : nextClip?.trimOut;
      setTrimDrag({ clipId, field, value: Number(effectiveValue) || 0 });
      if (nextClip && videoRef.current && clipId === activeClipId) {
        const nextTrimIn = Number(nextClip.trimIn) || 0;
        const nextTrimOut = nextClip.trimOut == null
          ? fallbackDuration
          : Number(nextClip.trimOut);
        const currentVideoTime = Number(videoRef.current.currentTime) || nextTrimIn;
        if (field === 'trimIn' || currentVideoTime > nextTrimOut) {
          const nextTime = Math.max(nextTrimIn, Math.min(nextTrimOut - 0.05, currentVideoTime));
          videoRef.current.currentTime = nextTime;
          updateCurrentTime(nextTime);
        }
      }
      changed = nextTimeline.some((item, index) => (
        item.trimIn !== timeline[index]?.trimIn || item.trimOut !== timeline[index]?.trimOut
      ));
    };

    const handleUp = () => {
      if (changed) {
        timelineHistoryRef.current = [
          ...timelineHistoryRef.current.slice(-39),
          initialTimeline,
        ];
        timelineFutureRef.current = [];
        setCanUndo(timelineHistoryRef.current.length > 0);
        setCanRedo(false);
      }
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setTrimDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const startTimelineResize = event => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = timelineHeight;
    const handleMove = moveEvent => {
      const nextHeight = startHeight - (moveEvent.clientY - startY);
      setTimelineHeight(Math.min(420, Math.max(170, nextHeight)));
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const undoTimeline = () => {
    const previous = timelineHistoryRef.current.pop();
    if (!previous) return;
    timelineFutureRef.current.push(cloneTimeline(timeline));
    setTimeline(previous);
    setCanUndo(timelineHistoryRef.current.length > 0);
    setCanRedo(timelineFutureRef.current.length > 0);
    const nextActive = previous.find(clip => clip.id === activeClipId) || previous[0];
    setActiveClipId(nextActive?.id || '');
    setSelectedClipIds(nextActive?.id ? [nextActive.id] : []);
    setNotice(t('videoStudio.undo'));
  };

  const redoTimeline = () => {
    const next = timelineFutureRef.current.pop();
    if (!next) return;
    timelineHistoryRef.current.push(cloneTimeline(timeline));
    setTimeline(next);
    setCanUndo(timelineHistoryRef.current.length > 0);
    setCanRedo(timelineFutureRef.current.length > 0);
    const nextActive = next.find(clip => clip.id === activeClipId) || next[0];
    setActiveClipId(nextActive?.id || '');
    setSelectedClipIds(nextActive?.id ? [nextActive.id] : []);
    setNotice(t('videoStudio.redo'));
  };

  const fitTimeline = () => {
    const width = Math.max(
      240,
      (timelineRef.current?.clientWidth || 720) - TIMELINE_TRACK_GUTTER_WIDTH,
    );
    if (!totalDuration) return;
    setTimelineZoom(Math.min(180, Math.max(28, (width - TIMELINE_TRACK_PADDING * 2 - 4) / totalDuration)));
    if (timelineRef.current) timelineRef.current.scrollLeft = 0;
    setTimelineScrollLeft(0);
  };

  const zoomTimelineTo = (nextZoom, anchorClientX = null) => {
    const wrap = timelineRef.current;
    const clampedZoom = Math.min(180, Math.max(24, Number(nextZoom) || 24));
    if (!wrap || !totalDuration) {
      setTimelineZoom(clampedZoom);
      return;
    }

    const rect = wrap.getBoundingClientRect();
    const viewportX = anchorClientX == null
      ? rect.left + rect.width / 2
      : anchorClientX;
    const currentOffset = wrap.scrollLeft + viewportX - rect.left - TIMELINE_GUTTER_WIDTH - TIMELINE_TRACK_PADDING;
    const anchorTime = Math.min(
      totalDuration,
      Math.max(0, currentOffset / Math.max(24, timelineZoom)),
    );

    setTimelineZoom(clampedZoom);
    window.requestAnimationFrame(() => {
      if (!timelineRef.current) return;
      const nextOffset = TIMELINE_GUTTER_WIDTH + TIMELINE_TRACK_PADDING + anchorTime * clampedZoom;
      timelineRef.current.scrollLeft = Math.max(
        0,
        nextOffset - (viewportX - rect.left),
      );
    });
  };

  const zoomTimelineBy = (delta, anchorClientX = null) => {
    zoomTimelineTo(timelineZoom + delta, anchorClientX);
  };

  const handleTimelineWheel = event => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomTimelineBy(-event.deltaY * 0.08, event.clientX);
      return;
    }

    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) * 0.5
      ? event.deltaX
      : event.deltaY;
    if (!delta || !timelineRef.current) return;
    event.preventDefault();
    timelineRef.current.scrollLeft += delta;
  };

  useEffect(() => {
    const handleKeyDown = event => {
      if (
        event.target instanceof HTMLInputElement
        || event.target instanceof HTMLSelectElement
        || event.target instanceof HTMLTextAreaElement
        || event.target?.isContentEditable
      ) return;
      const hasModifier = event.metaKey || event.ctrlKey;
      if (hasModifier && event.code === 'KeyA') {
        event.preventDefault();
        selectAllClips();
        return;
      }
      if (hasModifier && event.code === 'KeyS') {
        event.preventDefault();
        saveDraft();
        return;
      }
      if (hasModifier && event.code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) redoTimeline();
        else undoTimeline();
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        togglePlayback();
        return;
      }
      if (hasModifier && (event.code === 'Equal' || event.code === 'NumpadAdd')) {
        event.preventDefault();
        setTimelineZoom(current => Math.min(180, current + 12));
        return;
      }
      if (hasModifier && (event.code === 'Minus' || event.code === 'NumpadSubtract')) {
        event.preventDefault();
        setTimelineZoom(current => Math.max(24, current - 12));
        return;
      }
      if (event.code === 'Delete' || event.code === 'Backspace') {
        event.preventDefault();
        removeSelectedClips();
        return;
      }
      if ((event.code === 'KeyC' || event.code === 'KeyS') && !hasModifier && !event.altKey) {
        event.preventDefault();
        splitAtSequenceTime(getActiveSequenceTime());
        return;
      }
      if (event.code === 'Escape') {
        setSelectedClipIds([]);
        setIsSplitMode(false);
        return;
      }
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        if (!activeClip || !videoRef.current) return;
        event.preventDefault();
        const step = event.shiftKey ? 1 : 0.1;
        const direction = event.code === 'ArrowLeft' ? -1 : 1;
        const min = Number(activeClip.trimIn) || 0;
        const max = activeClip.trimOut == null
          ? Number(activeClip.sourceDuration) || Number(videoRef.current.duration) || Infinity
          : Number(activeClip.trimOut);
        const nextTime = Math.min(max, Math.max(min, videoRef.current.currentTime + direction * step));
        videoRef.current.currentTime = nextTime;
        updateCurrentTime(nextTime);
        return;
      }
      if (event.code === 'KeyI' || event.code === 'KeyO') {
        if (!activeClip || !videoRef.current) return;
        event.preventDefault();
        updateTrim(event.code === 'KeyI' ? 'trimIn' : 'trimOut', videoRef.current.currentTime);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeClip,
    activeSequenceTime,
    getActiveSequenceTime,
    isPlaying,
    redoTimeline,
    removeSelectedClips,
    saveDraft,
    selectAllClips,
    selectedClipIds,
    splitAtSequenceTime,
    timeline,
    timelineZoom,
    t,
    togglePlayback,
    updateCurrentTime,
    undoTimeline,
    updateTrim,
  ]);

  const handleExport = async () => {
    if (!timeline.length || isExporting) return;
    if (exportIssues.length) {
      setNotice(`${t('videoStudio.exportCheckFailed')}: ${exportIssues.join(' · ')}`);
      return;
    }
    await saveDraft();
    const canvasStreamSupported = HTMLCanvasElement.prototype.captureStream;
    if (!canvasStreamSupported || typeof MediaRecorder === 'undefined') {
      setNotice(t('videoStudio.exportUnsupported'));
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      setNotice(t('videoStudio.exportUnsupported'));
      return;
    }

    setIsExporting(true);
    setNotice('');
    let exportVideos = [];
    let exportAudios = [];
    let canvas;
    let canvasStream;
    let audioContext;
    let recorder;
    let recording;
    let animationFrame;
    try {
      const dimensions = ASPECTS[aspectRatio];
      canvas = document.createElement('canvas');
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(t('videoStudio.exportUnsupported'));

      exportVideos = [0, 1].map(() => {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.playsInline = true;
        video.preload = 'auto';
        video.muted = false;
        video.setAttribute('aria-hidden', 'true');
        video.style.position = 'fixed';
        video.style.left = '-9999px';
        video.style.top = '0';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0';
        document.body.appendChild(video);
        return video;
      });
      exportAudios = audioTracks.map(track => {
        const audio = document.createElement('audio');
        audio.crossOrigin = 'anonymous';
        audio.preload = 'auto';
        audio.muted = false;
        audio.setAttribute('aria-hidden', 'true');
        audio.style.position = 'fixed';
        audio.style.left = '-9999px';
        audio.style.top = '0';
        audio.style.width = '1px';
        audio.style.height = '1px';
        audio.style.opacity = '0';
        document.body.appendChild(audio);
        return { track: { ...track }, audio };
      });
      const loadVideoSource = async (video, src) => {
        if (video.getAttribute('src') === src && video.readyState >= 1) return;
        video.pause();
        const metadata = waitForMediaEvent(video, 'loadedmetadata');
        video.src = src;
        video.load();
        await metadata;
      };
      const seekVideo = async (video, time) => {
        const target = Math.min(
          Math.max(0, time),
          Math.max(0, Number(video.duration) - 0.05),
        );
        const seeked = waitForMediaEvent(video, 'seeked');
        video.currentTime = target;
        await seeked;
      };
      const prepareClip = async (video, clip) => {
        await loadVideoSource(video, clip.src);
        await seekVideo(video, Number(clip.trimIn) || 0);
        video.playbackRate = getClipSpeed(clip);
      };
      const prepareAudio = async item => {
        const { audio, track } = item;
        const metadata = waitForMediaEvent(audio, 'loadedmetadata');
        audio.src = track.src;
        audio.load();
        await metadata;
        const duration = Number(audio.duration);
        item.track = {
          ...track,
          duration: Number.isFinite(duration) && duration > 0 ? duration : track.duration,
        };
        audio.currentTime = 0;
      };
      for (const item of exportAudios) await prepareAudio(item);

      // Read actual durations first so short clips get a smaller, safe overlap.
      const exportTimeline = [];
      for (const clip of timeline) {
        await loadVideoSource(exportVideos[0], clip.src);
        const sourceDuration = Number(exportVideos[0].duration);
        const trimIn = Math.min(sourceDuration, Math.max(0, Number(clip.trimIn) || 0));
        const trimOut = Math.min(
          sourceDuration,
          clip.trimOut == null ? sourceDuration : Number(clip.trimOut),
        );
        if (trimOut > trimIn) {
          exportTimeline.push({ ...clip, sourceDuration, trimIn, trimOut });
        }
      }
      if (!exportTimeline.length) throw new Error(t('videoStudio.exportFailedGeneric'));

      audioContext = new AudioContextClass();
      await audioContext.resume();
      const audioDestination = audioContext.createMediaStreamDestination();
      const audioGains = new Map();
      exportVideos.forEach(video => {
        const audioSource = audioContext.createMediaElementSource(video);
        const gain = audioContext.createGain();
        gain.gain.value = 0;
        audioSource.connect(gain).connect(audioDestination);
        audioGains.set(video, gain);
      });
      exportAudios.forEach(({ audio }) => {
        const audioSource = audioContext.createMediaElementSource(audio);
        const gain = audioContext.createGain();
        gain.gain.value = 0;
        audioSource.connect(gain).connect(audioDestination);
        audioGains.set(audio, gain);
      });

      canvasStream = canvas.captureStream(exportFrameRate);
      const stream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioDestination.stream.getAudioTracks(),
      ]);
      const mimeType = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ].find(type => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: EXPORT_BITRATES[exportQuality] || EXPORT_BITRATES.standard,
        audioBitsPerSecond: 128000,
      });
      const chunks = [];
      recording = new Promise((resolve, reject) => {
        recorder.ondataavailable = event => {
          if (event.data?.size) chunks.push(event.data);
        };
        recorder.onerror = () => reject(new Error(t('videoStudio.exportFailedGeneric')));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
      });

      const setGain = (video, value) => {
        const gain = audioGains.get(video);
        if (gain) gain.gain.value = value;
      };
      const syncExportAudio = (sequenceTime, shouldPlay) => {
        exportAudios.forEach(({ audio, track }) => {
          const volume = getAudioTrackVolumeAtTime(track, sequenceTime);
          const isActive = volume > 0 || (
            sequenceTime >= (Number(track.start) || 0)
            && sequenceTime <= (Number(track.start) || 0) + (Number(track.duration) || 0)
          );
          setGain(audio, volume);
          if (!isActive || !shouldPlay) {
            audio.pause();
            return;
          }
          const localTime = Math.max(0, sequenceTime - (Number(track.start) || 0));
          if (Math.abs((Number(audio.currentTime) || 0) - localTime) > 0.22) {
            audio.currentTime = Math.min(localTime, Math.max(0, Number(track.duration) - 0.02));
          }
          audio.play().catch(() => {});
        });
      };
      const drawExportLayers = (context, sequenceTime, alpha = 1) => {
        overlayLayers
          .filter(layer => sequenceTime >= Number(layer.start) && sequenceTime <= Number(layer.end))
          .forEach(layer => drawOverlayLayer(context, layer, canvas.width, canvas.height, alpha));
        shapeLayers
          .filter(layer => sequenceTime >= Number(layer.start) && sequenceTime <= Number(layer.end))
          .forEach(layer => drawShapeLayer(context, layer, canvas.width, canvas.height, alpha));
      };
      const renderExportFrame = (context, video, clip, sequenceTime, alpha = 1, clear = true) => {
        const zoom = getActiveZoomEffect(zoomEffects, sequenceTime);
        drawVideoCover(context, video, canvas.width, canvas.height, alpha, clear, {
          fitMode: stageFitMode,
          scale: (videoScale / 100) * ((zoom?.scale || 100) / 100),
          positionX: zoom?.x || 0,
          positionY: zoom?.y || 0,
          filter: videoFilter,
          backgroundColor,
        });
        drawCaption(context, clip?.caption, canvas.width, canvas.height, alpha, captionStyle);
        drawExportLayers(context, sequenceTime, alpha);
      };
      const drawUntil = (video, clip, endTime, sequenceStart) => new Promise(resolve => {
        const drawFrame = () => {
          setGain(video, getClipVolumeAtTime(clip, video.currentTime));
          const sequenceTime = sequenceStart + Math.max(
            0,
            (video.currentTime - (Number(clip.trimIn) || 0)) / getClipSpeed(clip),
          );
          syncExportAudio(sequenceTime, true);
          renderExportFrame(context, video, clip, sequenceTime);
          if (video.currentTime >= endTime - 0.04 || video.ended) {
            resolve();
            return;
          }
          animationFrame = window.requestAnimationFrame(drawFrame);
        };
        drawFrame();
      });

      let currentVideo = exportVideos[0];
      let incomingVideo = exportVideos[1];
      const firstClip = exportTimeline[0];
      const exportLayout = getTimelineLayout(exportTimeline);
      await prepareClip(currentVideo, firstClip);
      if (exportTimeline[1]) await prepareClip(incomingVideo, exportTimeline[1]);

      recorder.start(250);
      setGain(currentVideo, getClipVolumeAtTime(firstClip, currentVideo.currentTime));
      await currentVideo.play();

      for (let index = 0; index < exportTimeline.length; index += 1) {
        const clip = exportTimeline[index];
        const next = exportTimeline[index + 1];
        const transitionDuration = getTransitionDuration(exportTimeline, index);
        const transitionStart = Number(clip.trimOut) - transitionDuration * getClipSpeed(clip);

        if (!next) {
          await drawUntil(currentVideo, clip, Number(clip.trimOut), exportLayout[index]?.start || 0);
          currentVideo.pause();
          continue;
        }

        if (transitionDuration <= 0) {
          await drawUntil(currentVideo, clip, Number(clip.trimOut), exportLayout[index]?.start || 0);
          currentVideo.pause();
          setGain(currentVideo, 0);
          [currentVideo, incomingVideo] = [incomingVideo, currentVideo];
          setGain(currentVideo, getClipVolumeAtTime(next, currentVideo.currentTime));
          await currentVideo.play();
          const following = exportTimeline[index + 2];
          if (following) await prepareClip(incomingVideo, following);
          continue;
        }

        await drawUntil(
          currentVideo,
          clip,
          transitionStart,
          exportLayout[index]?.start || 0,
        );
        setGain(currentVideo, getClipVolumeAtTime(clip, currentVideo.currentTime));
        setGain(incomingVideo, 0);
        await incomingVideo.play();

        await new Promise(resolve => {
          const drawFrame = () => {
            const progress = Math.min(
              1,
              Math.max(
                0,
                ((currentVideo.currentTime - transitionStart) / getClipSpeed(clip)) / transitionDuration,
              ),
            );
            const outgoingAlpha = Math.cos(progress * Math.PI / 2);
            const incomingAlpha = Math.sin(progress * Math.PI / 2);
            setGain(currentVideo, getClipVolumeAtTime(clip, currentVideo.currentTime) * outgoingAlpha);
            setGain(incomingVideo, getClipVolumeAtTime(next, incomingVideo.currentTime) * incomingAlpha);
            const sequenceTime = (exportLayout[index]?.start || 0) + Math.max(
              0,
              (currentVideo.currentTime - (Number(clip.trimIn) || 0)) / getClipSpeed(clip),
            );
            syncExportAudio(sequenceTime, true);
            renderExportFrame(context, currentVideo, clip, sequenceTime, outgoingAlpha, true);
            renderExportFrame(context, incomingVideo, next, sequenceTime, incomingAlpha, false);
            if (progress >= 1 || currentVideo.ended || incomingVideo.ended) {
              resolve();
              return;
            }
            animationFrame = window.requestAnimationFrame(drawFrame);
          };
          drawFrame();
        });

        currentVideo.pause();
        setGain(currentVideo, 0);
        [currentVideo, incomingVideo] = [incomingVideo, currentVideo];
        setGain(currentVideo, getClipVolumeAtTime(next, currentVideo.currentTime));
        const following = exportTimeline[index + 2];
        if (following) await prepareClip(incomingVideo, following);
      }

      if (recorder.state !== 'inactive') recorder.stop();
      const blob = await recording;
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${projectTitle || 'lovioa-cut'}.webm`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setNotice(t('videoStudio.exported'));
    } catch (error) {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      setNotice(t('videoStudio.exportFailed', {
        message: error?.message || t('videoStudio.exportFailedGeneric'),
      }));
    } finally {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      exportVideos.forEach(video => {
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
      });
      exportAudios.forEach(({ audio }) => {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        audio.remove();
      });
      canvasStream?.getTracks().forEach(track => track.stop());
      audioContext?.close().catch(() => {});
      setIsExporting(false);
    }
  };

  const rangeMax = Number(activeClip?.sourceDuration) || 1;
  const trimIn = Number(activeClip?.trimIn) || 0;
  const trimOut = activeClip?.trimOut == null ? rangeMax : Number(activeClip.trimOut);
  const contextClip = contextMenu
    ? timeline.find(clip => clip.id === contextMenu.clipId)
    : null;
  const contextClipIndex = contextClip
    ? timeline.findIndex(clip => clip.id === contextClip.id)
    : -1;
  const handleLibraryPreviewClick = event => {
    setLibraryPreviewId(event.currentTarget.dataset.assetId || '');
  };
  const handleLibraryAddClick = event => {
    const video = library.find(item => item.id === event.currentTarget.dataset.assetId);
    if (video) addToTimeline(video);
  };
  const handleLibraryReplaceClick = event => {
    const video = library.find(item => item.id === event.currentTarget.dataset.assetId);
    if (video) replaceActiveClip(video);
  };
  const handlePreviewAdd = () => {
    if (libraryPreviewAsset) addToTimeline(libraryPreviewAsset);
  };
  const handlePreviewReplace = () => {
    if (libraryPreviewAsset) replaceActiveClip(libraryPreviewAsset);
  };

  return (
    <div className={`video-studio ${trimDrag ? 'is-trimming' : ''} video-studio--mobile-${mobilePanel}`}>
      <SEO title={t('videoStudio.metaTitle')} description={t('videoStudio.metaDescription')} />
      <header className="video-studio__topbar">
        <div className="video-studio__brand">
          <Link to="/workspace" className="video-studio__back" title={t('videoStudio.backWorkspace')} aria-label={t('videoStudio.backWorkspace')}>
            <ArrowLeft size={16} />
          </Link>
          <span className="video-studio__brand-mark"><Film size={16} /></span>
          <div>
            <strong>{t('videoStudio.brand')}</strong>
          </div>
          <WorkflowNav compact />
        </div>
        <div className="video-studio__project">
          <input
            value={projectTitle}
            onChange={event => setProjectTitle(event.target.value)}
            aria-label={t('videoStudio.projectTitle')}
          />
          <span className="video-studio__project-meta">
            {timeline.length} {t('videoStudio.clips')} · {formatTime(totalDuration)} · {aspectRatio}
          </span>
        </div>
        <div className="video-studio__top-actions">
          <div className={`video-studio__draft-status is-${draftStatus}`} title={lastSavedAt ? `${t('videoStudio.lastSaved')} ${new Date(lastSavedAt).toLocaleTimeString()}` : undefined}>
            <span className="video-studio__draft-dot" />
            <span>
              {draftStatus === 'saving'
                ? t('videoStudio.saving')
                : draftStatus === 'dirty'
                  ? t('videoStudio.unsaved')
                  : draftStatus === 'error'
                    ? t('videoStudio.saveError')
                    : t('videoStudio.saved')}
            </span>
          </div>
          <details className="video-studio__top-more">
            <summary title={t('videoStudio.moreActions')} aria-label={t('videoStudio.moreActions')}>
              <MoreHorizontal size={16} />
            </summary>
            <div className="video-studio__top-more-menu">
              <button
                type="button"
                className="video-studio__save-button"
                onClick={saveDraft}
                disabled={!activeConversationId || draftStatus === 'saving'}
                title={t('videoStudio.saveDraft')}
              >
                {draftStatus === 'saving' ? <LoaderCircle size={14} className="is-spinning" /> : <Save size={14} />}
                <span>{t('videoStudio.saveDraft')}</span>
              </button>
              <button
                type="button"
                className="video-studio__save-button"
                onClick={() => {
                  setReviewOpen(true);
                  setMobilePanel('inspector');
                }}
                title={t('videoStudio.reviewShare')}
              >
                <MessageSquare size={14} />
                <span>{t('videoStudio.reviewShare')}</span>
              </button>
            </div>
          </details>
          {(exportIssues.length > 0 || exportWarnings.length > 0) && (
            <span
              className="video-studio__export-warning"
              title={[...exportIssues, ...exportWarnings].join(' · ')}
            >
              <AlertTriangle size={14} />
              {exportIssues.length + exportWarnings.length}
            </span>
          )}
          <button type="button" className="video-studio__export-button" onClick={handleExport} disabled={!timeline.length || isExporting}>
            {isExporting ? <LoaderCircle size={15} className="is-spinning" /> : <Download size={15} />}
            {isExporting ? t('videoStudio.exporting') : t('videoStudio.export')}
          </button>
        </div>
      </header>

      <main className="video-studio__layout">
        <aside className="video-studio__library">
          <div className="video-studio__panel-heading">
            <div>
              <h2>{t('videoStudio.library')}</h2>
            </div>
            <span className="video-studio__count">{library.length}</span>
          </div>
          <input
            ref={importInputRef}
            className="video-studio__file-input"
            type="file"
            accept="video/*"
            multiple
            onChange={importLocalVideos}
            aria-label={t('videoStudio.importVideo')}
          />
          <div className="video-studio__library-toolbar">
            <label className="video-studio__library-search">
              <Search size={14} />
              <input
                value={libraryQuery}
                onChange={event => setLibraryQuery(event.target.value)}
                placeholder={t('videoStudio.searchLibrary')}
                aria-label={t('videoStudio.searchLibrary')}
              />
              {libraryQuery && (
                <button
                  type="button"
                  title={t('videoStudio.clearSearch')}
                  aria-label={t('videoStudio.clearSearch')}
                  onClick={() => setLibraryQuery('')}
                >
                  <X size={13} />
                </button>
              )}
            </label>
            <button
              type="button"
              className="video-studio__add-visible"
              onClick={addAvailableLibraryVideos}
              disabled={!availableLibraryVideos.length}
            >
              <Plus size={13} />
              <span>{t('videoStudio.addVisible')}</span>
              <strong>{availableLibraryVideos.length}</strong>
            </button>
            <button
              type="button"
              className="video-studio__import-button"
              onClick={() => importInputRef.current?.click()}
            >
              <FolderOpen size={13} />
              <span>{t('videoStudio.importVideo')}</span>
            </button>
          </div>
          <div className="video-studio__library-controls">
            <div className="video-studio__select-control">
              <select
                value={librarySort}
                onChange={event => setLibrarySort(event.target.value)}
                aria-label={t('videoStudio.librarySort')}
              >
                <option value="default">{t('videoStudio.librarySortDefault')}</option>
                <option value="name">{t('videoStudio.librarySortName')}</option>
                <option value="duration">{t('videoStudio.librarySortDuration')}</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </div>
          </div>
          <div className="video-studio__library-filters" role="group" aria-label={t('videoStudio.libraryFilter')}>
            {[
              { id: 'all', label: t('videoStudio.libraryFilterAll'), count: library.length },
              { id: 'used', label: t('videoStudio.libraryFilterUsed'), count: usedLibraryCount },
              { id: 'available', label: t('videoStudio.libraryFilterAvailable'), count: library.length - usedLibraryCount },
            ].map(filter => (
              <button
                type="button"
                className={libraryFilter === filter.id ? 'is-active' : ''}
                key={filter.id}
                aria-pressed={libraryFilter === filter.id}
                onClick={() => setLibraryFilter(filter.id)}
              >
                <span>{filter.label}</span>
                <strong>{filter.count}</strong>
              </button>
            ))}
          </div>
          {timeline.length > 0 && (
            <section className="video-studio__library-timeline" aria-label={t('videoStudio.timeline')}>
              <div className="video-studio__library-timeline-heading">
                <strong>{t('videoStudio.timeline')}</strong>
                <span>{timeline.length} {t('videoStudio.clips')}</span>
              </div>
              <div className="video-studio__library-timeline-list">
                {timeline.map((clip, index) => (
                  <button
                    type="button"
                    className={`video-studio__library-timeline-item ${clip.id === activeClipId ? 'is-active' : ''}`}
                    key={clip.id}
                    aria-pressed={clip.id === activeClipId}
                    onClick={() => {
                      setMobilePanel('edit');
                      selectClip(clip.id, { seek: Number(clip.trimIn) || 0 });
                    }}
                  >
                    <span className="video-studio__library-timeline-index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="video-studio__library-timeline-copy">
                      <strong title={clip.title}>{clip.title}</strong>
                      <span>{formatTime(getClipDuration(clip))}</span>
                    </span>
                    <LocateFixed size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="video-studio__library-audio" aria-label={t('videoStudio.audioTracks')}>
            <div className="video-studio__library-timeline-heading">
              <strong>{t('videoStudio.audioTracks')}</strong>
              <span>{audioTracks.length}</span>
            </div>
            {audioTracks.length > 0 ? (
              <div className="video-studio__library-audio-list">
                {audioTracks.map(track => (
                  <button
                    type="button"
                    className={`video-studio__library-audio-item ${selectedAudioTrackId === track.id ? 'is-active' : ''}`}
                    key={track.id}
                    aria-pressed={selectedAudioTrackId === track.id}
                    onClick={() => {
                      focusAudioTrack(track);
                      setMobilePanel('inspector');
                    }}
                  >
                    <AudioLines size={14} aria-hidden="true" />
                    <span>
                      <strong title={track.title}>{track.title}</strong>
                      <small>{t(`videoStudio.audioType${track.type === 'voice' ? 'Voice' : track.type === 'sfx' ? 'Sfx' : 'Music'}`)}</small>
                    </span>
                    <span className="video-studio__library-audio-duration">{formatTime(track.duration)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="video-studio__library-audio-empty">{t('videoStudio.audioTrackEmpty')}</p>
            )}
            <button
              type="button"
              className="video-studio__library-audio-import"
              onClick={() => audioImportInputRef.current?.click()}
            >
              <Upload size={13} />
              {t('videoStudio.importAudio')}
            </button>
          </section>
          {libraryPreviewAsset && (
            <section className="video-studio__asset-preview" aria-label={t('videoStudio.assetPreview')}>
              <div className="video-studio__asset-preview-heading">
                <div>
                  <span>{t('videoStudio.assetPreview')}</span>
                  <strong>{libraryPreviewAsset.title}</strong>
                </div>
                <button
                  type="button"
                  title={t('videoStudio.closePreview')}
                  aria-label={t('videoStudio.closePreview')}
                  onClick={() => setLibraryPreviewId('')}
                >
                  <X size={13} />
                </button>
              </div>
              <video
                key={libraryPreviewAsset.src}
                src={libraryPreviewAsset.src}
                poster={libraryPreviewAsset.poster || undefined}
                controls
                playsInline
                preload="metadata"
                onError={() => setNotice(t('videoStudio.mediaError'))}
              />
              <div className="video-studio__asset-preview-meta">
                <span>
                  {libraryPreviewAsset.groupLabel || t('videoStudio.ungrouped')}
                </span>
                <span>{formatTime(libraryPreviewAsset.sourceDuration)}</span>
              </div>
              <div className="video-studio__asset-preview-actions">
                <button
                  type="button"
                  onClick={handlePreviewAdd}
                  disabled={timeline.some(clip => clip.src === libraryPreviewAsset.src)}
                >
                  <Plus size={13} />
                  {t('videoStudio.addToTimeline')}
                </button>
                <button
                  type="button"
                  onClick={() => insertLibraryVideoAtPlayhead(libraryPreviewAsset)}
                  disabled={timeline.some(clip => clip.src === libraryPreviewAsset.src)}
                >
                  <ListPlus size={13} />
                  {t('videoStudio.insertAtPlayhead')}
                </button>
                <button
                  type="button"
                  onClick={handlePreviewReplace}
                  disabled={!activeClip || activeClip.src === libraryPreviewAsset.src}
                >
                  <ArrowLeftRight size={13} />
                  {t('videoStudio.replaceClip')}
                </button>
              </div>
            </section>
          )}
          <div className="video-studio__library-list">
            {isLoading && (
              <div className="video-studio__loading"><LoaderCircle size={18} className="is-spinning" /> {t('videoStudio.loading')}</div>
            )}
            {!isLoading && !loadError && library.length === 0 && (
              <div className="video-studio__empty">
                <Film size={22} />
                <strong>{t('videoStudio.emptyLibraryTitle')}</strong>
                <Link to="/workspace"><ArrowRight size={14} /> {t('videoStudio.openWorkspace')}</Link>
              </div>
            )}
            {!isLoading && !loadError && library.length > 0 && filteredLibrary.length === 0 && (
              <div className="video-studio__empty video-studio__empty--search">
                <Search size={20} />
                <strong>{t('videoStudio.noSearchResults')}</strong>
                <button type="button" onClick={() => setLibraryQuery('')}>{t('videoStudio.clearSearch')}</button>
              </div>
            )}
            {!isLoading && filteredLibraryGroups.map(group => (
              <section className="video-studio__library-group" key={group.key}>
                <div className="video-studio__library-group-heading">
                  <div>
                    <span className="video-studio__library-group-icon">
                      {group.isGrouped ? <Layers size={12} /> : <Film size={12} />}
                    </span>
                    <strong>{group.label}</strong>
                  </div>
                  <span>{t('videoStudio.versionCount', { count: group.videos.length })}</span>
                </div>
                <div className="video-studio__library-group-list">
                  {group.videos.map((video, videoIndex) => {
                    const inTimeline = timeline.some(clip => clip.src === video.src);
                    const isPreview = libraryPreviewId === video.id;
                    return (
                      <article
                        className={`video-studio__library-item ${inTimeline ? 'is-added' : ''} ${isPreview ? 'is-previewing' : ''} ${draggingLibraryVideoId === video.id ? 'is-dragging' : ''}`}
                        key={`${video.source}-${video.id}`}
                        draggable={!inTimeline}
                        onDragStart={event => {
                          if (inTimeline) return;
                          event.dataTransfer.effectAllowed = 'copy';
                          event.dataTransfer.setData('text/plain', video.id);
                          event.dataTransfer.setData('application/x-video-studio-asset', video.id);
                          setDraggingLibraryVideoId(video.id);
                          setDragOverClipId('');
                          setDropPosition('');
                        }}
                        onDragEnd={resetLibraryDrag}
                      >
                        <button
                          type="button"
                          className="video-studio__library-thumb"
                          title={t('videoStudio.previewAsset')}
                          aria-label={t('videoStudio.previewAsset')}
                          data-asset-id={video.id}
                          onClick={handleLibraryPreviewClick}
                        >
                          <video src={video.src} poster={video.poster || undefined} muted playsInline preload="none" />
                          <span><Eye size={12} /></span>
                        </button>
                        <button
                          type="button"
                          className="video-studio__library-copy"
                          data-asset-id={video.id}
                          onClick={handleLibraryPreviewClick}
                        >
                          <strong title={video.title}>{video.title}</strong>
                          <span>{video.meta || t('videoStudio.videoProduct')}</span>
                        </button>
                        <span className="video-studio__library-version">
                          {group.isGrouped ? `V${videoIndex + 1}` : t('videoStudio.unassigned')}
                        </span>
                        <button
                          type="button"
                          className="video-studio__add-button"
                          title={inTimeline ? t('videoStudio.inTimeline') : t('videoStudio.addToTimeline')}
                          aria-label={inTimeline ? t('videoStudio.inTimeline') : t('videoStudio.addToTimeline')}
                          data-asset-id={video.id}
                          onClick={handleLibraryAddClick}
                          disabled={inTimeline}
                        >
                          {inTimeline ? <Check size={15} /> : <Plus size={15} />}
                        </button>
                        <button
                          type="button"
                          className="video-studio__replace-button"
                          title={t('videoStudio.replaceClip')}
                          aria-label={t('videoStudio.replaceClip')}
                          data-asset-id={video.id}
                          onClick={handleLibraryReplaceClick}
                          disabled={!activeClip || activeClip.src === video.src}
                        >
                          <RefreshCw size={14} />
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          {loadError && (
            <div className="video-studio__error">
              <strong>{t('videoStudio.loadFailed')}</strong>
              <span>{loadError}</span>
              <button type="button" onClick={() => window.location.reload()}><RotateCcw size={14} /> {t('videoStudio.retry')}</button>
            </div>
          )}
        </aside>

        <section className="video-studio__main">
          <nav className="video-studio__mobile-nav" aria-label={t('videoStudio.timeline')}>
            <button
              type="button"
              className={mobilePanel === 'edit' ? 'is-active' : ''}
              onClick={() => setMobilePanel('edit')}
            >
              <Scissors size={14} />
              {t('videoStudio.timeline')}
            </button>
            <button
              type="button"
              className={mobilePanel === 'library' ? 'is-active' : ''}
              onClick={() => setMobilePanel('library')}
            >
              <Film size={14} />
              {t('videoStudio.library')}
            </button>
            <button
              type="button"
              className={mobilePanel === 'inspector' ? 'is-active' : ''}
              onClick={() => setMobilePanel('inspector')}
            >
              <Settings2 size={14} />
              {t('videoStudio.inspector')}
            </button>
          </nav>
            <div
            className={`video-studio__stage video-studio__stage--${aspectRatio.replace(':', '-')}`}
            style={{
              backgroundColor,
              '--caption-size': captionStyle.fontSize,
              '--caption-color': captionStyle.color,
              '--caption-background': hexToRgba(
                captionStyle.background,
                captionStyle.backgroundOpacity / 100,
              ),
            }}
          >
            {activeClip ? (
              <>
                <video
                  ref={previewARef}
                  className={`video-studio__player ${previewFrontSlot === 'a' ? '' : 'video-studio__player--transition'}`}
                  poster={previewClipA?.poster || undefined}
                  style={{
                    opacity: previewFrontSlot === 'a'
                      ? (nextClip ? 1 - transitionProgress : 1)
                      : transitionProgress,
                    objectFit: stageFitMode,
                    filter: VIDEO_FILTERS[videoFilter],
                    transform: `translate(${activeZoomEffect?.x || 0}%, ${activeZoomEffect?.y || 0}%) scale(${(videoScale / 100) * ((activeZoomEffect?.scale || 100) / 100)})`,
                  }}
                  playsInline
                  preload={previewFrontSlot === 'a' ? 'metadata' : 'auto'}
                  aria-hidden={previewFrontSlot !== 'a'}
                  onLoadedMetadata={handlePreviewLoadedMetadata}
                  onTimeUpdate={previewFrontSlot === 'a' ? handleTimeUpdate : undefined}
                  onPlay={previewFrontSlot === 'a' ? () => setIsPlaying(true) : undefined}
                  onPause={previewFrontSlot === 'a' ? () => setIsPlaying(false) : undefined}
                  onError={() => setNotice(t('videoStudio.mediaError'))}
                />
                <video
                  ref={previewBRef}
                  className={`video-studio__player ${previewFrontSlot === 'b' ? '' : 'video-studio__player--transition'}`}
                  poster={previewClipB?.poster || undefined}
                  style={{
                    opacity: previewFrontSlot === 'b'
                      ? 1
                      : (nextClip ? transitionProgress : 0),
                    objectFit: stageFitMode,
                    filter: VIDEO_FILTERS[videoFilter],
                    transform: `translate(${activeZoomEffect?.x || 0}%, ${activeZoomEffect?.y || 0}%) scale(${(videoScale / 100) * ((activeZoomEffect?.scale || 100) / 100)})`,
                  }}
                  playsInline
                  preload={previewFrontSlot === 'b' ? 'metadata' : 'auto'}
                  aria-hidden={previewFrontSlot !== 'b'}
                  onLoadedMetadata={handlePreviewLoadedMetadata}
                  onTimeUpdate={previewFrontSlot === 'b' ? handleTimeUpdate : undefined}
                  onPlay={previewFrontSlot === 'b' ? () => setIsPlaying(true) : undefined}
                  onPause={previewFrontSlot === 'b' ? () => setIsPlaying(false) : undefined}
                  onError={() => setNotice(t('videoStudio.mediaError'))}
                />
                {activeClip.caption && (
                  <div className={`video-studio__stage-caption video-studio__stage-caption--${captionStyle.position}`}>
                    {activeClip.caption}
                  </div>
                )}
                {overlayLayers
                  .filter(layer => activeSequenceTime >= Number(layer.start) && activeSequenceTime <= Number(layer.end))
                  .map(layer => (
                    <div
                      className={`video-studio__stage-card video-studio__stage-card--${layer.position}`}
                      key={layer.id}
                      style={{ color: layer.color, background: layer.background }}
                    >
                      {layer.title && <strong>{layer.title}</strong>}
                      {layer.body && <span>{layer.body}</span>}
                    </div>
                  ))}
                {shapeLayers
                  .filter(layer => activeSequenceTime >= Number(layer.start) && activeSequenceTime <= Number(layer.end))
                  .map(layer => (
                    <div
                      className={`video-studio__stage-shape video-studio__stage-shape--${layer.kind}`}
                      key={layer.id}
                      style={{ '--shape-color': layer.color }}
                    >
                      {layer.kind === 'badge' ? layer.label || '1' : ''}
                    </div>
                  ))}
                <div className="video-studio__stage-topline">
                  <div className="video-studio__stage-clip-context">
                    <strong>{activeClip.title}</strong>
                    <span>
                      {activeClip.groupLabel || t('videoStudio.ungrouped')}
                      {activeClip.meta ? ` · ${activeClip.meta}` : ''}
                    </span>
                  </div>
                  <div className="video-studio__stage-view-controls" role="group" aria-label={t('videoStudio.stageView')}>
                    <button
                      type="button"
                      className={stageFitMode === 'contain' ? 'is-active' : ''}
                      title={t('videoStudio.stageFitContain')}
                      aria-label={t('videoStudio.stageFitContain')}
                      aria-pressed={stageFitMode === 'contain'}
                      onClick={() => setStageFitMode('contain')}
                    >
                      {t('videoStudio.stageFitContainShort')}
                    </button>
                    <button
                      type="button"
                      className={stageFitMode === 'cover' ? 'is-active' : ''}
                      title={t('videoStudio.stageFitCover')}
                      aria-label={t('videoStudio.stageFitCover')}
                      aria-pressed={stageFitMode === 'cover'}
                      onClick={() => setStageFitMode('cover')}
                    >
                      {t('videoStudio.stageFitCoverShort')}
                    </button>
                  </div>
                </div>
                <div className="video-studio__stage-overlay">
                  <span ref={stageTimeRef}>{formatTime(activeSequenceTime)} / {formatTime(totalDuration)}</span>
                  <button type="button" title={t('videoStudio.fullscreen')} aria-label={t('videoStudio.fullscreen')} onClick={() => videoRef.current?.requestFullscreen?.()}>
                    <Maximize2 size={14} />
                  </button>
                </div>
              </>
            ) : (
              <div className="video-studio__stage-empty">
                <span><Scissors size={22} /></span>
                <strong>{t('videoStudio.emptyTimelineTitle')}</strong>
                {library.length > 0 && availableLibraryVideos.length > 0 ? (
                  <button
                    type="button"
                    className="video-studio__stage-empty-action"
                    onClick={addAvailableLibraryVideos}
                  >
                    <Plus size={14} />
                    {t('videoStudio.addAllToTimeline', { count: availableLibraryVideos.length })}
                  </button>
                ) : (
                  <Link className="video-studio__stage-empty-action" to="/workspace">
                    <ArrowRight size={14} />
                    {t('videoStudio.openWorkspace')}
                  </Link>
                )}
              </div>
            )}
          </div>
          <div className="video-studio__audio-preview" aria-hidden="true">
            {audioTracks.map(track => (
              <audio
                key={track.id}
                ref={element => {
                  if (element) audioRefsRef.current.set(track.id, element);
                  else audioRefsRef.current.delete(track.id);
                }}
                src={track.src}
                preload="metadata"
              />
            ))}
          </div>
          <div className="video-studio__transport">
            <div className="video-studio__transport-time"><span ref={transportTimeRef}>{formatTime(activeSequenceTime)} / {formatTime(totalDuration)}</span></div>
            <div className="video-studio__transport-center">
              <button type="button" className="video-studio__transport-button" title={t('videoStudio.jumpToStart')} aria-label={t('videoStudio.jumpToStart')} onClick={() => seekToProjectEdge('start')} disabled={!activeClip}>
                <SkipBack size={15} />
              </button>
              <button type="button" className="video-studio__play-button" title={isPlaying ? t('videoStudio.pause') : t('videoStudio.play')} aria-label={isPlaying ? t('videoStudio.pause') : t('videoStudio.play')} onClick={togglePlayback} disabled={!activeClip}>
                {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
              </button>
              <button type="button" className="video-studio__transport-button" title={t('videoStudio.jumpToEnd')} aria-label={t('videoStudio.jumpToEnd')} onClick={() => seekToProjectEdge('end')} disabled={!activeClip}>
                <SkipForward size={15} />
              </button>
              <button type="button" className="video-studio__transport-button" title={t('videoStudio.reset')} aria-label={t('videoStudio.reset')} onClick={resetPreview} disabled={!activeClip}>
                <RotateCcw size={14} />
              </button>
            </div>
            <div className="video-studio__transport-right">
              <button
                type="button"
                className={`video-studio__transport-button video-studio__transport-tool ${isSplitMode ? 'is-active' : ''}`}
                title={t('videoStudio.splitMode')}
                aria-label={t('videoStudio.splitMode')}
                aria-pressed={isSplitMode}
                onClick={() => setIsSplitMode(current => !current)}
              >
                <Scissors size={15} />
              </button>
              <button type="button" className="video-studio__transport-button" title={t('videoStudio.zoomOut')} aria-label={t('videoStudio.zoomOut')} onClick={() => zoomTimelineBy(-12)}>
                <ZoomOut size={15} />
              </button>
              <button type="button" className="video-studio__transport-button" title={t('videoStudio.zoomIn')} aria-label={t('videoStudio.zoomIn')} onClick={() => zoomTimelineBy(12)}>
                <ZoomIn size={15} />
              </button>
            </div>
          </div>

          <div className="video-studio__timeline-section" style={{ height: `${timelineHeight}px`, flex: '0 0 auto' }}>
            <div
              className="video-studio__timeline-resize"
              onPointerDown={startTimelineResize}
              role="separator"
              aria-orientation="horizontal"
              title={t('videoStudio.resizeTimeline')}
            >
              <GripHorizontal size={15} />
            </div>
            <div className="video-studio__timeline-header">
              <div className="video-studio__timeline-header-copy">
                <span>{t('videoStudio.timeline')}</span>
                <strong>{timeline.length} {t('videoStudio.clips')} · {formatTime(totalDuration)}</strong>
              </div>
            </div>
            <div className="video-studio__timeline-body">
              <div className="video-studio__timeline-tools">
                <button type="button" className="video-studio__timeline-tool" title={t('videoStudio.undo')} aria-label={t('videoStudio.undo')} onClick={undoTimeline} disabled={!canUndo}>
                  <Undo2 size={14} />
                </button>
                <button type="button" className="video-studio__timeline-tool" title={t('videoStudio.redo')} aria-label={t('videoStudio.redo')} onClick={redoTimeline} disabled={!canRedo}>
                  <Redo2 size={14} />
                </button>
                <button type="button" className="video-studio__timeline-tool" title={t('videoStudio.fitTimeline')} aria-label={t('videoStudio.fitTimeline')} onClick={fitTimeline}>
                  <Maximize2 size={14} />
                </button>
                <button
                  type="button"
                  className={`video-studio__timeline-tool ${isSnapEnabled ? 'is-active' : ''}`}
                  title={t('videoStudio.snap')}
                  aria-label={t('videoStudio.snap')}
                  aria-pressed={isSnapEnabled}
                  onClick={() => setIsSnapEnabled(current => !current)}
                >
                  <Magnet size={14} />
                </button>
                <button
                  type="button"
                  className={`video-studio__timeline-tool ${followPlayback ? 'is-active' : ''}`}
                  title={t('videoStudio.followPlayback')}
                  aria-label={t('videoStudio.followPlayback')}
                  aria-pressed={followPlayback}
                  onClick={() => setFollowPlayback(current => !current)}
                >
                  <LocateFixed size={14} />
                </button>
                <button
                  type="button"
                  className="video-studio__timeline-tool"
                  title={t('videoStudio.addMarker')}
                  aria-label={t('videoStudio.addMarker')}
                  onClick={addMarker}
                  disabled={!timeline.length}
                >
                  <Plus size={14} />
                </button>
                {timeline.length > 0 && (
                  <span className="video-studio__selection-count">
                    {t('videoStudio.selectedDurationSummary', {
                      count: selectedClipIds.length,
                      duration: formatTime(selectedDuration),
                    })}
                  </span>
                )}
                <details className="video-studio__timeline-more">
                  <summary title={t('videoStudio.moreActions')} aria-label={t('videoStudio.moreActions')}>
                    <MoreHorizontal size={15} />
                  </summary>
                  <div className="video-studio__timeline-more-menu">
                  {timeline.length > 0 && (
                    <>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.selectAll')}
                      aria-label={t('videoStudio.selectAll')}
                      onClick={selectAllClips}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.invertSelection')}
                      aria-label={t('videoStudio.invertSelection')}
                      onClick={invertClipSelection}
                    >
                      <ArrowLeftRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.clearSelection')}
                      aria-label={t('videoStudio.clearSelection')}
                      onClick={clearClipSelection}
                      disabled={!selectedClipIds.length}
                    >
                      <X size={14} />
                    </button>
                    </>
                  )}
                {selectedClipIds.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.moveSelectedLeft')}
                      aria-label={t('videoStudio.moveSelectedLeft')}
                      onClick={() => moveSelectedClips(-1)}
                    >
                      <MoveLeft size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.moveSelectedRight')}
                      aria-label={t('videoStudio.moveSelectedRight')}
                      onClick={() => moveSelectedClips(1)}
                    >
                      <MoveRight size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.duplicateSelected')}
                      aria-label={t('videoStudio.duplicateSelected')}
                      onClick={duplicateSelectedClips}
                    >
                      <CopyPlus size={14} />
                    </button>
                  </>
                )}
                {activeClip && (
                  <>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.copyClipSettings')}
                      aria-label={t('videoStudio.copyClipSettings')}
                      onClick={copyClipSettings}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.pasteClipSettings')}
                      aria-label={t('videoStudio.pasteClipSettings')}
                      onClick={pasteClipSettings}
                      disabled={!copiedClipSettings}
                    >
                      <ClipboardPaste size={14} />
                    </button>
                  </>
                )}
                {selectedClipIds.length > 1 && (
                  <div className="video-studio__select-control">
                    <select
                      className="video-studio__batch-transition"
                      defaultValue=""
                      aria-label={t('videoStudio.batchTransition')}
                      onChange={event => {
                        if (event.target.value) applyTransitionToSelected(event.target.value);
                        event.target.value = '';
                      }}
                    >
                      <option value="">{t('videoStudio.batchTransition')}</option>
                      <option value="crossfade">{t('videoStudio.crossfade')}</option>
                      <option value="cut">{t('videoStudio.cut')}</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                )}
                {selectedClipIds.length > 1 && (
                  <div className="video-studio__select-control">
                    <select
                      className="video-studio__batch-transition"
                      defaultValue=""
                      aria-label={t('videoStudio.batchTransitionDuration')}
                      onChange={event => {
                        if (event.target.value) applyTransitionDurationToSelected(event.target.value);
                        event.target.value = '';
                      }}
                    >
                      <option value="">{t('videoStudio.batchTransitionDuration')}</option>
                      <option value="0.2">0.2s</option>
                      <option value="0.35">0.35s</option>
                      <option value="0.5">0.5s</option>
                      <option value="0.8">0.8s</option>
                      <option value="1">1s</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                )}
                {selectedClipIds.length > 1 && (
                  <div className="video-studio__select-control">
                    <select
                      className="video-studio__batch-transition"
                      defaultValue=""
                      aria-label={t('videoStudio.batchVolume')}
                      onChange={event => {
                        if (event.target.value) applyVolumeToSelected(event.target.value);
                        event.target.value = '';
                      }}
                    >
                      <option value="">{t('videoStudio.batchVolume')}</option>
                      <option value="1">100%</option>
                      <option value="0.75">75%</option>
                      <option value="0.5">50%</option>
                      <option value="0.25">25%</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                )}
                {selectedClipIds.length > 1 && (
                  <div className="video-studio__select-control">
                    <select
                      className="video-studio__batch-transition"
                      defaultValue=""
                      aria-label={t('videoStudio.batchSpeed')}
                      onChange={event => {
                        if (event.target.value) applySpeedToSelected(event.target.value);
                        event.target.value = '';
                      }}
                    >
                      <option value="">{t('videoStudio.batchSpeed')}</option>
                      {CLIP_SPEEDS.map(speed => <option value={speed} key={speed}>{speed}x</option>)}
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                )}
                {selectedClipIds.length > 1 && (
                  <div className="video-studio__select-control">
                    <select
                      className="video-studio__batch-transition"
                      defaultValue=""
                      aria-label={t('videoStudio.batchFade')}
                      onChange={event => {
                        if (event.target.value) applyFadeToSelected(event.target.value);
                        event.target.value = '';
                      }}
                    >
                      <option value="">{t('videoStudio.batchFade')}</option>
                      <option value="fadeIn:0">{t('videoStudio.fadeInPreset', { value: '0s' })}</option>
                      <option value="fadeIn:0.3">{t('videoStudio.fadeInPreset', { value: '0.3s' })}</option>
                      <option value="fadeIn:0.6">{t('videoStudio.fadeInPreset', { value: '0.6s' })}</option>
                      <option value="fadeOut:0">{t('videoStudio.fadeOutPreset', { value: '0s' })}</option>
                      <option value="fadeOut:0.3">{t('videoStudio.fadeOutPreset', { value: '0.3s' })}</option>
                      <option value="fadeOut:0.6">{t('videoStudio.fadeOutPreset', { value: '0.6s' })}</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                )}
                {selectedClipIds.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.batchMute')}
                      aria-label={t('videoStudio.batchMute')}
                      onClick={() => applyMuteToSelected(true)}
                    >
                      <VolumeX size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.batchUnmute')}
                      aria-label={t('videoStudio.batchUnmute')}
                      onClick={() => applyMuteToSelected(false)}
                    >
                      <Volume2 size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.copyCaptionToSelected')}
                      aria-label={t('videoStudio.copyCaptionToSelected')}
                      onClick={copyCaptionToSelected}
                    >
                      <span className="video-studio__tool-letter">T</span>
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={t('videoStudio.clearCaptionSelected')}
                      aria-label={t('videoStudio.clearCaptionSelected')}
                      onClick={clearCaptionForSelected}
                    >
                      <X size={14} />
                    </button>
                    <button
                      type="button"
                      className="video-studio__timeline-tool"
                      title={selectedClipIds.every(id => timeline.find(clip => clip.id === id)?.locked) ? t('videoStudio.unlockSelected') : t('videoStudio.lockSelected')}
                      aria-label={selectedClipIds.every(id => timeline.find(clip => clip.id === id)?.locked) ? t('videoStudio.unlockSelected') : t('videoStudio.lockSelected')}
                      onClick={toggleLockSelected}
                    >
                      {selectedClipIds.every(id => timeline.find(clip => clip.id === id)?.locked) ? <Unlock size={14} /> : <Lock size={14} />}
                    </button>
                  </>
                )}
                {selectedClipIds.length > 1 && (
                  <button
                    type="button"
                    className="video-studio__timeline-tool is-danger"
                    title={t('videoStudio.removeSelected')}
                    aria-label={t('videoStudio.removeSelected')}
                    onClick={() => removeSelectedClips()}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                  </div>
                </details>
              </div>
              <div
                className={`video-studio__timeline-wrap ${draggingLibraryVideoId ? 'is-library-drop-active' : ''}`}
                ref={timelineRef}
                onClick={handleTimelineClick}
                onScroll={event => setTimelineScrollLeft(event.currentTarget.scrollLeft)}
                onPointerMove={handleTimelinePointerMove}
                onPointerLeave={handleTimelinePointerLeave}
                onWheel={handleTimelineWheel}
                onDragOver={event => {
                  if (!draggingLibraryVideoId) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                }}
                onDrop={event => {
                  if (!draggingLibraryVideoId) return;
                  handleLibraryDrop(event);
                }}
              >
                <div className="video-studio__timeline-canvas">
                  <div className="video-studio__timeline-track-stack">
                    <div className="video-studio__timeline-row">
                      <div className="video-studio__track-gutter" title={t('videoStudio.videoTrack')} aria-label={t('videoStudio.videoTrack')}>
                        <Film size={15} />
                      </div>
                      <div
                        className={`video-studio__track ${isSplitMode ? 'is-split-mode' : ''} ${trimDrag ? 'is-trimming' : ''}`}
                        ref={timelineTrackRef}
                        style={{ width: `${Math.max(100, totalDuration * timelineZoom)}px` }}
                      >
                <div className="video-studio__time-ruler">
                  {Array.from({ length: Math.max(2, Math.ceil(totalDuration / timelineRulerStep) + 1) }, (_, index) => (
                    <span key={index} style={{ left: `${Math.min(100, (index * timelineRulerStep / Math.max(0.01, totalDuration)) * 100)}%` }}>
                      {formatTime(index * timelineRulerStep)}
                    </span>
                  ))}
                </div>
                {markers.map(marker => (
                  <button
                    key={marker.id}
                    type="button"
                    className="video-studio__timeline-marker"
                    style={{ left: `${marker.time * timelineZoom}px` }}
                    title={`${marker.label || t('videoStudio.marker')} · ${formatTime(marker.time)}`}
                    aria-label={`${marker.label || t('videoStudio.marker')} · ${formatTime(marker.time)}`}
                    onClick={event => {
                      event.stopPropagation();
                      const location = locateSequenceTime(timeline, marker.time);
                      if (location) {
                        selectClip(location.clip.id, {
                          seek: location.sourceTime,
                          transitionProgress: location.transitionProgress,
                        });
                      }
                    }}
                    onDoubleClick={event => {
                      event.stopPropagation();
                      removeMarker(marker.id);
                    }}
                  >
                    <strong>{marker.label || t('videoStudio.marker')}</strong>
                    <span>{formatTime(marker.time)}</span>
                  </button>
                ))}
                {timelineLayout.map(item => item.transitionDuration > 0 && (
                  <span
                    key={`transition-${item.clip.id}`}
                    className="video-studio__transition-marker"
                    style={{
                      left: `${item.transitionStart * timelineZoom}px`,
                      width: `${item.transitionDuration * timelineZoom}px`,
                    }}
                    title={t('videoStudio.crossfadeDuration', { duration: item.transitionDuration.toFixed(1) })}
                    aria-label={t('videoStudio.crossfadeDuration', { duration: item.transitionDuration.toFixed(1) })}
                  />
                ))}
                {timeline.map((clip, index) => {
                  const layout = timelineLayout[index];
                  return (
                    <button
                      type="button"
                      draggable={!clip.locked}
                      className={`video-studio__clip ${clip.locked ? 'is-locked' : ''} ${clip.id === activeClipId ? 'is-active' : ''} ${selectedClipIds.includes(clip.id) ? 'is-selected' : ''} ${trimDrag?.clipId === clip.id ? 'is-trimming' : ''} ${draggingClipId === clip.id ? 'is-dragging' : ''} ${dragOverClipId === clip.id ? 'is-drag-over' : ''} ${dragOverClipId === clip.id && dropPosition === 'before' ? 'is-drop-before' : ''} ${dragOverClipId === clip.id && dropPosition === 'after' ? 'is-drop-after' : ''}`}
                      key={clip.id}
                      style={{
                        width: `${Math.max(92, layout.duration * timelineZoom)}px`,
                        left: `${layout.start * timelineZoom}px`,
                      }}
                      onClick={event => handleClipClick(event, clip)}
                      onContextMenu={event => handleClipContextMenu(event, clip)}
                      onDragStart={event => {
                        if (clip.locked) {
                          event.preventDefault();
                          setNotice(t('videoStudio.lockedSelection'));
                          return;
                        }
                        event.dataTransfer.effectAllowed = 'move';
                        setDraggingClipId(clip.id);
                        setDropPosition('');
                      }}
                      onDragOver={event => {
                        event.preventDefault();
                        if (draggingLibraryVideoId) {
                          event.dataTransfer.dropEffect = 'copy';
                          setDragOverClipId(clip.id);
                          const rect = event.currentTarget.getBoundingClientRect();
                          setDropPosition(event.clientX < rect.left + rect.width / 2 ? 'before' : 'after');
                          return;
                        }
                        if (draggingClipId === clip.id) return;
                        setDragOverClipId(clip.id);
                        const rect = event.currentTarget.getBoundingClientRect();
                        setDropPosition(event.clientX < rect.left + rect.width / 2 ? 'before' : 'after');
                      }}
                      onDrop={event => {
                        if (draggingLibraryVideoId) {
                          handleLibraryDrop(event, clip.id, dropPosition || 'after');
                          return;
                        }
                        event.preventDefault();
                        handleClipDrop(clip.id, dropPosition);
                      }}
                      onDragEnd={() => {
                        setDraggingClipId('');
                        setDragOverClipId('');
                        setDropPosition('');
                      }}
                    >
                      <video
                        className="video-studio__clip-preview"
                        src={`${clip.src}#t=0.1`}
                        poster={clip.poster || undefined}
                        muted
                        playsInline
                        preload="metadata"
                        draggable="false"
                        aria-hidden="true"
                      />
                      <span className="video-studio__clip-handle video-studio__clip-handle--in" onPointerDown={event => beginTimelineTrim(event, clip.id, 'trimIn')} />
                      <span className="video-studio__clip-grip"><GripVertical size={13} /></span>
                      <span className="video-studio__clip-lock" title={clip.locked ? t('videoStudio.locked') : t('videoStudio.editable')}>
                        {clip.locked ? <Lock size={11} /> : null}
                      </span>
                      <span className="video-studio__clip-index">{String(index + 1).padStart(2, '0')}</span>
                      <span className="video-studio__clip-name">{clip.title}</span>
                      <span className="video-studio__clip-duration">{formatTime(getClipDuration(clip))}</span>
                      {trimDrag?.clipId === clip.id && (
                        <span className="video-studio__trim-readout">
                          {trimDrag.field === 'trimIn' ? t('videoStudio.trimIn') : t('videoStudio.trimOut')} {formatTime(trimDrag.value)}
                        </span>
                      )}
                      <span className="video-studio__clip-handle video-studio__clip-handle--out" onPointerDown={event => beginTimelineTrim(event, clip.id, 'trimOut')} />
                    </button>
                  );
                })}
                {timeline.length > 0 && <span ref={playheadRef} className="video-studio__playhead" style={{ left: `${playheadPixel}px` }} />}
                {hoveredTimelineTime != null && timeline.length > 0 && (
                  <>
                    <span className="video-studio__timeline-hover-line" style={{ left: `${hoveredTimelineTime * timelineZoom}px` }} />
                    <span className="video-studio__timeline-hover" style={{ left: `${hoveredTimelineTime * timelineZoom}px` }}>
                      {formatTime(hoveredTimelineTime)}
                    </span>
                  </>
                )}
                      </div>
                    </div>
                    <div className="video-studio__timeline-row video-studio__timeline-row--captions">
                      <div className="video-studio__track-gutter" title={t('videoStudio.captionTrack')} aria-label={t('videoStudio.captionTrack')}>
                        <Captions size={15} />
                      </div>
                      <div
                        className="video-studio__track video-studio__track--captions"
                        style={{ width: `${Math.max(100, totalDuration * timelineZoom)}px` }}
                      >
                        {timeline.length === 0 && (
                          <div className="video-studio__track-empty">{t('videoStudio.captionTrackEmpty')}</div>
                        )}
                        {timeline.map((clip, index) => {
                          const layout = timelineLayout[index];
                          return (
                            <button
                              type="button"
                              className={`video-studio__caption-clip ${clip.id === activeClipId ? 'is-active' : ''} ${clip.caption ? 'has-caption' : ''}`}
                              key={`caption-track-${clip.id}`}
                              style={{
                                width: `${Math.max(92, layout.duration * timelineZoom)}px`,
                                left: `${layout.start * timelineZoom}px`,
                              }}
                              onClick={event => {
                                event.stopPropagation();
                                selectClip(clip.id, { seek: Number(clip.trimIn) || 0 });
                              }}
                              title={clip.caption || t('videoStudio.captionEmpty')}
                            >
                              <Captions size={12} />
                              <span>{clip.caption || t('videoStudio.captionEmpty')}</span>
                            </button>
                          );
                        })}
                        {timeline.length > 0 && (
                          <span
                            className="video-studio__playhead video-studio__playhead--caption"
                            style={{ left: `${playheadPixel}px` }}
                          />
                        )}
                      </div>
                    </div>
                    <div className="video-studio__timeline-row video-studio__timeline-row--audio">
                      <div className="video-studio__track-gutter" title={t('videoStudio.audioTrack')} aria-label={t('videoStudio.audioTrack')}>
                        <AudioLines size={15} />
                      </div>
                      <div
                        className="video-studio__track video-studio__track--audio"
                        style={{ width: `${Math.max(100, totalDuration * timelineZoom)}px` }}
                      >
                        {audioTracks.length === 0 && (
                          <div className="video-studio__track-empty">{t('videoStudio.audioTrackEmpty')}</div>
                        )}
                        {audioTracks.map(track => (
                          <div
                            className={`video-studio__audio-clip ${track.muted ? 'is-muted' : ''} ${selectedAudioTrackId === track.id ? 'is-active' : ''}`}
                            key={`audio-track-${track.id}`}
                            style={{
                              width: `${Math.max(116, (Number(track.duration) || 2) * timelineZoom)}px`,
                              left: `${(Number(track.start) || 0) * timelineZoom}px`,
                            }}
                            onClick={() => focusAudioTrack(track)}
                            title={`${track.title} · ${formatTime(track.start)} · ${formatTime(track.duration)}`}
                          >
                            <span
                              className="video-studio__audio-clip-fade video-studio__audio-clip-fade--in"
                              style={{ width: `${Math.min(50, ((Number(track.fadeIn) || 0) / Math.max(0.01, Number(track.duration) || 1)) * 100)}%` }}
                              aria-hidden="true"
                            />
                            <span
                              className="video-studio__audio-clip-fade video-studio__audio-clip-fade--out"
                              style={{ width: `${Math.min(50, ((Number(track.fadeOut) || 0) / Math.max(0.01, Number(track.duration) || 1)) * 100)}%` }}
                              aria-hidden="true"
                            />
                            <span className="video-studio__audio-clip-wave" aria-hidden="true">
                              <span /><span /><span /><span /><span /><span />
                            </span>
                            <strong>{track.title}</strong>
                            <small>{t(`videoStudio.audioType${track.type === 'voice' ? 'Voice' : track.type === 'sfx' ? 'Sfx' : 'Music'}`)}</small>
                            <button
                              type="button"
                              title={track.muted ? t('videoStudio.unmuteTrack') : t('videoStudio.muteTrack')}
                              aria-label={track.muted ? t('videoStudio.unmuteTrack') : t('videoStudio.muteTrack')}
                              onClick={event => {
                                event.stopPropagation();
                                updateAudioTrack(track.id, { muted: !track.muted });
                              }}
                            >
                              {track.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            </button>
                            <button
                              type="button"
                              title={t('videoStudio.removeAudio')}
                              aria-label={t('videoStudio.removeAudio')}
                              onClick={event => {
                                event.stopPropagation();
                                removeAudioTrack(track.id);
                              }}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                        {timeline.length > 0 && (
                          <span
                            className="video-studio__playhead video-studio__playhead--audio"
                            style={{ left: `${playheadPixel}px` }}
                          />
                        )}
                      </div>
                    </div>
                    <div className="video-studio__timeline-row video-studio__timeline-row--overlays">
                      <div className="video-studio__track-gutter" title={t('videoStudio.overlayTrack')} aria-label={t('videoStudio.overlayTrack')}>
                        <Type size={15} />
                      </div>
                      <div
                        className="video-studio__track video-studio__track--overlays"
                        style={{ width: `${Math.max(100, totalDuration * timelineZoom)}px` }}
                      >
                        {overlayLayers.length === 0 && (
                          <div className="video-studio__track-empty">{t('videoStudio.overlayTrackEmpty')}</div>
                        )}
                        {overlayLayers.map(layer => (
                          <button
                            type="button"
                            className={`video-studio__overlay-clip ${activeSequenceTime >= Number(layer.start) && activeSequenceTime <= Number(layer.end) ? 'is-active' : ''} ${selectedOverlayLayerId === layer.id ? 'is-selected' : ''}`}
                            key={`overlay-track-${layer.id}`}
                            style={{
                              width: `${Math.max(92, (Number(layer.end) - Number(layer.start)) * timelineZoom)}px`,
                              left: `${Number(layer.start) * timelineZoom}px`,
                            }}
                            onClick={event => {
                              event.stopPropagation();
                              setSelectedOverlayLayerId(layer.id);
                              const location = locateSequenceTime(timeline, Number(layer.start) || 0);
                              if (location) selectClip(location.clip.id, { seek: location.sourceTime });
                              setMobilePanel('inspector');
                            }}
                            title={layer.title || layer.body || t('videoStudio.textLayer')}
                          >
                            <Type size={12} />
                            <span>{layer.title || layer.body || t('videoStudio.textLayer')}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="video-studio__timeline-row video-studio__timeline-row--effects">
                      <div className="video-studio__track-gutter" title={t('videoStudio.effectTrack')} aria-label={t('videoStudio.effectTrack')}>
                        <Move size={15} />
                      </div>
                      <div
                        className="video-studio__track video-studio__track--effects"
                        style={{ width: `${Math.max(100, totalDuration * timelineZoom)}px` }}
                      >
                        {zoomEffects.map(effect => (
                          <button
                            type="button"
                            className={`video-studio__effect-clip ${selectedZoomEffectId === effect.id ? 'is-selected' : ''}`}
                            key={`zoom-track-${effect.id}`}
                            style={{
                              width: `${Math.max(92, (Number(effect.end) - Number(effect.start)) * timelineZoom)}px`,
                              left: `${Number(effect.start) * timelineZoom}px`,
                            }}
                            onClick={event => {
                              event.stopPropagation();
                              setSelectedZoomEffectId(effect.id);
                              const location = locateSequenceTime(timeline, Number(effect.start) || 0);
                              if (location) selectClip(location.clip.id, { seek: location.sourceTime });
                              setMobilePanel('inspector');
                            }}
                          >
                            <Move size={11} />
                            <span>{effect.scale}%</span>
                          </button>
                        ))}
                        {shapeLayers.map(layer => (
                          <button
                            type="button"
                            className={`video-studio__effect-clip video-studio__effect-clip--shape ${selectedShapeLayerId === layer.id ? 'is-selected' : ''}`}
                            key={`shape-track-${layer.id}`}
                            style={{
                              width: `${Math.max(92, (Number(layer.end) - Number(layer.start)) * timelineZoom)}px`,
                              left: `${Number(layer.start) * timelineZoom}px`,
                            }}
                            onClick={event => {
                              event.stopPropagation();
                              setSelectedShapeLayerId(layer.id);
                              const location = locateSequenceTime(timeline, Number(layer.start) || 0);
                              if (location) selectClip(location.clip.id, { seek: location.sourceTime });
                              setMobilePanel('inspector');
                            }}
                          >
                            <Square size={11} />
                            <span>{t(`videoStudio.shape${layer.kind[0].toUpperCase()}${layer.kind.slice(1)}`)}</span>
                          </button>
                        ))}
                        {!zoomEffects.length && !shapeLayers.length && (
                          <div className="video-studio__track-empty">{t('videoStudio.effectTrackEmpty')}</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            {timeline.length > 0 && (
              <button
                type="button"
                className="video-studio__timeline-minimap"
                title={t('videoStudio.timelineOverview')}
                aria-label={t('videoStudio.timelineOverview')}
                onClick={handleMinimapClick}
              >
                <span className="video-studio__timeline-minimap-track">
                  {timelineLayout.map(item => (
                    <span
                      key={item.clip.id}
                      className={`video-studio__timeline-minimap-clip ${item.clip.id === activeClipId ? 'is-active' : ''}`}
                      style={{
                        left: `${(item.start / Math.max(0.01, totalDuration)) * 100}%`,
                        width: `${((item.end - item.start) / Math.max(0.01, totalDuration)) * 100}%`,
                      }}
                    />
                  ))}
                  <span
                    className="video-studio__timeline-minimap-viewport"
                    style={{
                      left: `${minimapScrollPercent}%`,
                      width: `${minimapViewportPercent}%`,
                    }}
                  />
                  <span
                    ref={minimapPlayheadRef}
                    className="video-studio__timeline-minimap-playhead"
                    style={{ left: `${playheadPercent}%` }}
                  />
                </span>
              </button>
            )}
          </div>
        </section>

        <aside className="video-studio__inspector">
          <div className="video-studio__panel-heading">
            <div>
              <h2>{t('videoStudio.selectedClipTitle')}</h2>
            </div>
          </div>
          <input
            ref={audioImportInputRef}
            className="video-studio__file-input"
            type="file"
            accept="audio/*"
            multiple
            onChange={importLocalAudio}
            aria-label={t('videoStudio.importAudio')}
          />
          <div className="video-studio__feature-strip">
            <button type="button" onClick={() => audioImportInputRef.current?.click()}>
              <Upload size={14} />
              {t('videoStudio.importAudio')}
            </button>
            <button type="button" onClick={() => addOverlayLayer('title')}>
              <Type size={14} />
              {t('videoStudio.addTitleCard')}
            </button>
            <button type="button" onClick={() => addOverlayLayer('scene')}>
              <Palette size={14} />
              {t('videoStudio.addSceneCard')}
            </button>
            <button type="button" onClick={addZoomEffect}>
              <Move size={14} />
              {t('videoStudio.addZoomEffect')}
            </button>
            <button type="button" onClick={() => addShapeLayer('box')}>
              <Square size={14} />
              {t('videoStudio.addShape')}
            </button>
          </div>
          <div className="video-studio__inspector-block video-studio__script-block">
            <div className="video-studio__inspector-block-heading">
              <label><Type size={13} /> {t('videoStudio.scriptEdit')}</label>
            </div>
            <MentionInput
              value={scriptText}
              onChange={setScriptText}
              rows={3}
              placeholder={t('videoStudio.scriptPlaceholder')}
              aria-label={t('videoStudio.scriptEdit')}
            />
            <div className="video-studio__inline-actions">
              <button type="button" onClick={applyScriptToCaptions} disabled={!timeline.length || !scriptText.trim()}>
                <Captions size={13} />
                {t('videoStudio.applyScript')}
              </button>
            </div>
          </div>
          {activeClip ? (
            <>
              <div className="video-studio__selected-clip">
                <div className="video-studio__selected-thumb">
                  <video src={activeClip.src} poster={activeClip.poster || undefined} muted playsInline preload="none" />
                  <span>{String(activeIndex + 1).padStart(2, '0')}</span>
                </div>
                <div>
                  <strong>{activeClip.title}</strong>
                  <span>{activeClip.groupLabel || t('videoStudio.ungrouped')}</span>
                  <span>{activeClip.meta || t('videoStudio.videoProduct')}</span>
                  <span className="video-studio__clip-state">
                    {activeClip.locked ? <Lock size={11} /> : <Unlock size={11} />}
                    {activeClip.locked ? t('videoStudio.locked') : t('videoStudio.editable')}
                  </span>
                </div>
              </div>
              <div className="video-studio__inspector-block video-studio__caption-block">
                <div className="video-studio__inspector-block-heading">
                  <label>{t('videoStudio.caption')}</label>
                  <span>{activeClip.caption ? t('videoStudio.captionReady') : t('videoStudio.captionEmpty')}</span>
                </div>
                <MentionInput
                  key={`${activeClip.id}:${activeClip.caption || ''}`}
                  className="video-studio__caption-input"
                  value={activeClip.caption || ''}
                  onChange={updateClipCaption}
                  placeholder={t('videoStudio.captionPlaceholder')}
                  maxLength={180}
                  rows={3}
                  aria-label={t('videoStudio.caption')}
                  disabled={activeClip.locked}
                />
              </div>
              <div className="video-studio__inspector-block video-studio__caption-style-block">
                <div className="video-studio__inspector-block-heading">
                  <label><Palette size={13} /> {t('videoStudio.captionStyle')}</label>
                  <span>{t(`videoStudio.captionPosition${captionStyle.position[0].toUpperCase()}${captionStyle.position.slice(1)}`)}</span>
                </div>
                <div className="video-studio__caption-presets" role="group" aria-label={t('videoStudio.captionPreset')}>
                  {Object.keys(CAPTION_PRESETS).map(preset => (
                    <button
                      type="button"
                      key={preset}
                      className={captionStylePresetKey === preset ? 'is-active' : ''}
                      onClick={() => applyCaptionStylePreset(preset)}
                    >
                      {t(`videoStudio.captionPreset${preset[0].toUpperCase()}${preset.slice(1)}`)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="video-studio__caption-reset"
                    title={t('videoStudio.resetCaptionStyle')}
                    aria-label={t('videoStudio.resetCaptionStyle')}
                    onClick={() => applyCaptionStylePreset('clean')}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
                <div className="video-studio__caption-style-grid">
                  <label>
                    <span>{t('videoStudio.captionFontSize')}</span>
                    <input
                      className="video-studio__range"
                      type="range"
                      min="18"
                      max="56"
                      step="1"
                      value={captionStyle.fontSize}
                      onChange={event => updateCaptionStyle({ fontSize: Number(event.target.value) })}
                      aria-label={t('videoStudio.captionFontSize')}
                    />
                    <strong>{captionStyle.fontSize}</strong>
                  </label>
                  <label>
                    <span>{t('videoStudio.captionOpacity')}</span>
                    <input
                      className="video-studio__range"
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={captionStyle.backgroundOpacity}
                      onChange={event => updateCaptionStyle({ backgroundOpacity: Number(event.target.value) })}
                      aria-label={t('videoStudio.captionOpacity')}
                    />
                    <strong>{captionStyle.backgroundOpacity}%</strong>
                  </label>
                </div>
                <div className="video-studio__caption-style-fields">
                  <label className="video-studio__color-field">
                    <span>{t('videoStudio.captionColor')}</span>
                    <input type="color" value={captionStyle.color} onChange={event => updateCaptionStyle({ color: event.target.value })} aria-label={t('videoStudio.captionColor')} />
                  </label>
                  <label className="video-studio__color-field">
                    <span>{t('videoStudio.captionBackground')}</span>
                    <input type="color" value={captionStyle.background} onChange={event => updateCaptionStyle({ background: event.target.value })} aria-label={t('videoStudio.captionBackground')} />
                  </label>
                  <div className="video-studio__select-control">
                    <select
                      value={captionStyle.position}
                      onChange={event => updateCaptionStyle({ position: event.target.value })}
                      aria-label={t('videoStudio.captionPosition')}
                    >
                      {CAPTION_POSITIONS.map(position => (
                        <option value={position} key={position}>
                          {t(`videoStudio.captionPosition${position[0].toUpperCase()}${position.slice(1)}`)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                </div>
              </div>
              {timeline.length > 0 && (
                <div className="video-studio__inspector-block video-studio__caption-overview">
                  <div className="video-studio__inspector-block-heading">
                    <label>{t('videoStudio.captionOverview')}</label>
                    <div className="video-studio__caption-overview-actions">
                      <span>{timeline.filter(clip => clip.caption).length} / {timeline.length}</span>
                      <button
                        type="button"
                        className="video-studio__inspector-icon-button"
                        title={t('videoStudio.exportSubtitles')}
                        aria-label={t('videoStudio.exportSubtitles')}
                        onClick={exportSubtitles}
                      >
                        <FileDown size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="video-studio__caption-search">
                    <label>
                      <Search size={13} />
                      <input
                        value={captionQuery}
                        onChange={event => setCaptionQuery(event.target.value)}
                        placeholder={t('videoStudio.captionSearch')}
                        aria-label={t('videoStudio.captionSearch')}
                      />
                    </label>
                    <input
                      value={captionReplacement}
                      onChange={event => setCaptionReplacement(event.target.value)}
                      placeholder={t('videoStudio.captionReplacement')}
                      aria-label={t('videoStudio.captionReplacement')}
                    />
                    <button type="button" onClick={replaceCaptions} disabled={!captionQuery.trim()}>
                      <RefreshCw size={13} />
                      {t('videoStudio.replaceCaptions')}
                    </button>
                  </div>
                  {captionQuery.trim() && (
                    <div className="video-studio__caption-search-meta">
                      {t('videoStudio.captionMatchCount', { count: captionMatches.length })}
                    </div>
                  )}
                  <div className="video-studio__caption-list">
                    {captionMatches.map(clip => {
                      const index = timeline.findIndex(item => item.id === clip.id);
                      return (
                      <div className={`video-studio__caption-item ${clip.id === activeClip.id ? 'is-active' : ''}`} key={`caption-${clip.id}`}>
                        <button
                          type="button"
                          onClick={() => selectClip(clip.id, { seek: Number(clip.trimIn) || 0 })}
                          title={clip.title}
                        >
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          <strong>{clip.title}</strong>
                        </button>
                        <MentionInput
                          key={`${clip.id}:${clip.caption || ''}`}
                          value={clip.caption || ''}
                          rows={2}
                          maxLength={180}
                          placeholder={t('videoStudio.captionEmpty')}
                          aria-label={`${t('videoStudio.caption')} ${index + 1}`}
                          disabled={clip.locked}
                          onChange={value => updateCaptionForClip(clip.id, value)}
                        />
                      </div>
                      );
                    })}
                    {!captionMatches.length && (
                      <p className="video-studio__chapters-empty">{t('videoStudio.captionNoMatches')}</p>
                    )}
                  </div>
                </div>
              )}
              <div className="video-studio__inspector-block video-studio__audio-block">
                <div className="video-studio__inspector-block-heading">
                  <label>{t('videoStudio.audio')}</label>
                  <button
                    type="button"
                    className="video-studio__inspector-inline-button"
                    onClick={() => toggleClipMute(activeClip.id)}
                    disabled={activeClip.locked}
                  >
                    {activeClip.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    {activeClip.muted ? t('videoStudio.unmuteClip') : t('videoStudio.muteClip')}
                  </button>
                </div>
                <div className="video-studio__volume-row">
                  <Volume2 size={14} />
                  <input
                    className="video-studio__range"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={activeClip.muted ? 0 : getClipVolume(activeClip)}
                    onChange={event => updateClipVolume(event.target.value)}
                    aria-label={t('videoStudio.audioVolume')}
                    disabled={activeClip.locked}
                  />
                  <span>{Math.round(getClipVolume(activeClip) * 100)}%</span>
                </div>
                <div className="video-studio__fade-row">
                  <span>{t('videoStudio.fadeIn')}</span>
                  <input
                    className="video-studio__range"
                    type="range"
                    min="0"
                    max={Math.max(0.5, Math.min(5, (Number(activeClip.sourceDuration) || 5) / 2))}
                    step="0.1"
                    value={getClipFade(activeClip, 'fadeIn')}
                    onChange={event => updateClipFade('fadeIn', event.target.value)}
                    aria-label={t('videoStudio.fadeIn')}
                    disabled={activeClip.locked}
                  />
                  <strong>{getClipFade(activeClip, 'fadeIn').toFixed(1)}s</strong>
                </div>
                <div className="video-studio__fade-row">
                  <span>{t('videoStudio.fadeOut')}</span>
                  <input
                    className="video-studio__range"
                    type="range"
                    min="0"
                    max={Math.max(0.5, Math.min(5, (Number(activeClip.sourceDuration) || 5) / 2))}
                    step="0.1"
                    value={getClipFade(activeClip, 'fadeOut')}
                    onChange={event => updateClipFade('fadeOut', event.target.value)}
                    aria-label={t('videoStudio.fadeOut')}
                    disabled={activeClip.locked}
                  />
                  <strong>{getClipFade(activeClip, 'fadeOut').toFixed(1)}s</strong>
                </div>
              </div>
              <div className="video-studio__inspector-block video-studio__speed-block">
                <div className="video-studio__inspector-block-heading">
                  <label>{t('videoStudio.speed')}</label>
                  <span>{getClipSpeed(activeClip)}x</span>
                </div>
                <div className="video-studio__segmented-options video-studio__speed-options">
                  {CLIP_SPEEDS.map(speed => (
                    <button
                      key={speed}
                      type="button"
                      className={getClipSpeed(activeClip) === speed ? 'is-active' : ''}
                      onClick={() => updateClipSpeed(speed)}
                      disabled={activeClip.locked}
                    >
                      {speed}x
                    </button>
                  ))}
                </div>
              </div>
              <div className="video-studio__inspector-block">
                <div className="video-studio__inspector-block-heading">
                  <label>{t('videoStudio.trim')}</label>
                  <div className="video-studio__inspector-heading-actions">
                    <span>{formatTime(getClipDuration(activeClip))}</span>
                    <button
                      type="button"
                      className="video-studio__inspector-icon-button"
                      title={t('videoStudio.resetTrim')}
                      aria-label={t('videoStudio.resetTrim')}
                      onClick={() => resetClipTrim(activeClip.id)}
                      disabled={activeClip.locked}
                    >
                      <RotateCcw size={13} />
                    </button>
                  </div>
                </div>
                <div className="video-studio__trim-summary">
                  <span>{t('videoStudio.sourceDuration')}</span>
                  <strong>{formatTime(rangeMax)}</strong>
                  <span>{t('videoStudio.selectedDuration')}</span>
                  <strong>{formatTime(getClipDuration(activeClip))}</strong>
                </div>
                <div className="video-studio__trim-row">
                  <span>{t('videoStudio.trimIn')}</span>
                      <input type="number" min="0" max={rangeMax} step="0.1" value={trimIn.toFixed(1)} onChange={event => updateTrim('trimIn', event.target.value)} disabled={activeClip.locked} />
                </div>
                <input className="video-studio__range" type="range" min="0" max={rangeMax} step="0.1" value={trimIn} onChange={event => updateTrim('trimIn', event.target.value)} disabled={activeClip.locked} />
                <div className="video-studio__trim-row">
                  <span>{t('videoStudio.trimOut')}</span>
                      <input type="number" min="0" max={rangeMax} step="0.1" value={trimOut.toFixed(1)} onChange={event => updateTrim('trimOut', event.target.value)} disabled={activeClip.locked} />
                </div>
                <input className="video-studio__range" type="range" min="0" max={rangeMax} step="0.1" value={trimOut} onChange={event => updateTrim('trimOut', event.target.value)} disabled={activeClip.locked} />
              </div>
              <div className="video-studio__inspector-block">
                <div className="video-studio__inspector-block-heading">
                  <label>{t('videoStudio.order')}</label>
                  <span>{String(activeIndex + 1).padStart(2, '0')} / {String(timeline.length).padStart(2, '0')}</span>
                </div>
                <div className="video-studio__order-actions">
                  <button type="button" title={t('videoStudio.moveUp')} aria-label={t('videoStudio.moveUp')} onClick={() => moveClip(activeClip.id, -1)} disabled={activeClip.locked || activeIndex <= 0}><ArrowUp size={15} /></button>
                  <button type="button" title={t('videoStudio.moveDown')} aria-label={t('videoStudio.moveDown')} onClick={() => moveClip(activeClip.id, 1)} disabled={activeClip.locked || activeIndex < 0 || activeIndex >= timeline.length - 1}><ArrowDown size={15} /></button>
                  <button type="button" title={t('videoStudio.duplicateClip')} aria-label={t('videoStudio.duplicateClip')} onClick={() => duplicateClip(activeClip.id)} disabled={activeClip.locked}><Copy size={15} /></button>
                  <button type="button" title={activeClip.locked ? t('videoStudio.unlockSelected') : t('videoStudio.lockSelected')} aria-label={activeClip.locked ? t('videoStudio.unlockSelected') : t('videoStudio.lockSelected')} onClick={toggleLockSelected}>
                    {activeClip.locked ? <Unlock size={15} /> : <Lock size={15} />}
                  </button>
                  <button type="button" className="is-danger" title={t('videoStudio.remove')} aria-label={t('videoStudio.remove')} onClick={() => removeClip(activeClip.id)} disabled={activeClip.locked}><Trash2 size={15} /></button>
                </div>
              </div>
              {activeIndex < timeline.length - 1 && (
                <div className="video-studio__inspector-block">
                  <div className="video-studio__inspector-block-heading">
                    <label>{t('videoStudio.transition')}</label>
                    <span>{formatTime(getTransitionDuration(timeline, activeIndex))}</span>
                  </div>
                <div className="video-studio__select-control">
                  <select
                    className="video-studio__transition-select"
                    value={getTransitionType(timeline, activeIndex)}
                    onChange={event => updateTransitionSettings('transitionType', event.target.value)}
                    aria-label={t('videoStudio.transition')}
                    disabled={activeClip.locked}
                  >
                    <option value="crossfade">{t('videoStudio.crossfade')}</option>
                    <option value="cut">{t('videoStudio.cut')}</option>
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </div>
                  <div className="video-studio__transition-range">
                    <span>{t('videoStudio.transitionDuration')}</span>
                    <input
                      className="video-studio__range"
                      type="range"
                      min="0.1"
                      max="1.5"
                      step="0.05"
                      value={Number(activeClip.transitionDuration) || DEFAULT_TRANSITION_DURATION}
                      onChange={event => updateTransitionSettings('transitionDuration', event.target.value)}
                      disabled={activeClip.locked || getTransitionType(timeline, activeIndex) === 'cut'}
                      aria-label={t('videoStudio.transitionDuration')}
                    />
                    <strong>{Number(activeClip.transitionDuration || DEFAULT_TRANSITION_DURATION).toFixed(2)}s</strong>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="video-studio__inspector-empty">
              <Scissors size={20} />
              <span>{t('videoStudio.noClipSelected')}</span>
            </div>
          )}
          <details className="video-studio__inspector-group">
            <summary>
              <span><Layers size={13} /> {t('videoStudio.layersGroup')}</span>
              <strong>{audioTracks.length + overlayLayers.length + zoomEffects.length + shapeLayers.length}</strong>
            </summary>
          <div className="video-studio__inspector-block video-studio__audio-library-block">
            <div className="video-studio__inspector-block-heading">
              <label><AudioLines size={13} /> {t('videoStudio.audioTracks')}</label>
              <span>{audioTracks.length}</span>
            </div>
            {audioTracks.map(track => (
              <div
                className={`video-studio__audio-editor ${selectedAudioTrackId === track.id ? 'is-active' : ''}`}
                key={`audio-editor-${track.id}`}
                data-video-studio-editor-id={track.id}
                onClick={event => {
                  if (event.target.closest('button, input, select')) return;
                  focusAudioTrack(track);
                }}
              >
                <div className="video-studio__audio-editor-title">
                  <strong>{track.title}</strong>
                  <button type="button" title={t('videoStudio.removeAudio')} aria-label={t('videoStudio.removeAudio')} onClick={() => removeAudioTrack(track.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="video-studio__audio-editor-grid">
                  <label>
                    <span>{t('videoStudio.audioType')}</span>
                    <select value={track.type} onChange={event => updateAudioTrack(track.id, { type: event.target.value })}>
                      <option value="voice">{t('videoStudio.audioTypeVoice')}</option>
                      <option value="music">{t('videoStudio.audioTypeMusic')}</option>
                      <option value="sfx">{t('videoStudio.audioTypeSfx')}</option>
                    </select>
                  </label>
                  <label>
                    <span>{t('videoStudio.audioStart')}</span>
                    <input type="number" min="0" step="0.1" value={Number(track.start || 0).toFixed(1)} onChange={event => updateAudioTrack(track.id, { start: Math.max(0, Number(event.target.value) || 0) })} />
                  </label>
                </div>
                <button
                  type="button"
                  className="video-studio__audio-start-button"
                  onClick={() => setAudioTrackStartAtPlayhead(track.id)}
                >
                  <LocateFixed size={12} />
                  {t('videoStudio.audioStartAtPlayhead')}
                </button>
                <div className="video-studio__volume-row">
                  <Volume2 size={13} />
                  <input className="video-studio__range" type="range" min="0" max="1" step="0.05" value={track.muted ? 0 : track.volume} onChange={event => updateAudioTrack(track.id, { volume: Number(event.target.value), muted: Number(event.target.value) === 0 })} aria-label={t('videoStudio.audioVolume')} />
                  <span>{Math.round((track.muted ? 0 : track.volume) * 100)}%</span>
                </div>
                <div className="video-studio__fade-row">
                  <span>{t('videoStudio.fadeIn')}</span>
                  <input
                    className="video-studio__range"
                    type="range"
                    min="0"
                    max={Math.max(0.5, Math.min(10, (Number(track.duration) || 10) / 2))}
                    step="0.1"
                    value={Number(track.fadeIn || 0)}
                    onChange={event => updateAudioFade(track.id, 'fadeIn', event.target.value)}
                    aria-label={`${t('videoStudio.fadeIn')} ${track.title}`}
                  />
                  <strong>{Number(track.fadeIn || 0).toFixed(1)}s</strong>
                </div>
                <div className="video-studio__fade-row">
                  <span>{t('videoStudio.fadeOut')}</span>
                  <input
                    className="video-studio__range"
                    type="range"
                    min="0"
                    max={Math.max(0.5, Math.min(10, (Number(track.duration) || 10) / 2))}
                    step="0.1"
                    value={Number(track.fadeOut || 0)}
                    onChange={event => updateAudioFade(track.id, 'fadeOut', event.target.value)}
                    aria-label={`${t('videoStudio.fadeOut')} ${track.title}`}
                  />
                  <strong>{Number(track.fadeOut || 0).toFixed(1)}s</strong>
                </div>
              </div>
            ))}
            {!audioTracks.length && <p className="video-studio__chapters-empty">{t('videoStudio.audioTrackEmpty')}</p>}
          </div>
          <div className="video-studio__inspector-block video-studio__overlay-block">
            <div className="video-studio__inspector-block-heading">
              <label><Layers size={13} /> {t('videoStudio.textLayers')}</label>
              <button type="button" className="video-studio__inspector-inline-button" onClick={() => addOverlayLayer('text')}>
                <Plus size={13} />
                {t('videoStudio.addTextLayer')}
              </button>
            </div>
            {overlayLayers.map(layer => (
              <div
                className={`video-studio__overlay-editor ${selectedOverlayLayerId === layer.id ? 'is-active' : ''}`}
                key={`overlay-editor-${layer.id}`}
                data-video-studio-editor-id={layer.id}
                onClick={event => {
                  if (event.target.closest('button, input, select, textarea')) return;
                  setSelectedOverlayLayerId(layer.id);
                  selectTimelineTime(layer.start);
                }}
              >
                <div className="video-studio__overlay-editor-title">
                  <select value={layer.kind} onChange={event => updateOverlayLayer(layer.id, { kind: event.target.value })} aria-label={t('videoStudio.overlayType')}>
                    <option value="title">{t('videoStudio.titleCard')}</option>
                    <option value="scene">{t('videoStudio.sceneCard')}</option>
                    <option value="text">{t('videoStudio.textLayer')}</option>
                  </select>
                  <button type="button" title={t('videoStudio.removeOverlay')} aria-label={t('videoStudio.removeOverlay')} onClick={() => removeOverlayLayer(layer.id)}><X size={13} /></button>
                </div>
                <input value={layer.title} placeholder={t('videoStudio.overlayTitle')} onChange={event => updateOverlayLayer(layer.id, { title: event.target.value })} />
                <MentionInput value={layer.body} rows={2} placeholder={t('videoStudio.overlayBody')} onChange={value => updateOverlayLayer(layer.id, { body: value })} />
                <div className="video-studio__overlay-editor-grid">
                  <label><span>{t('videoStudio.overlayStart')}</span><input type="number" min="0" step="0.1" value={Number(layer.start).toFixed(1)} onChange={event => updateOverlayLayer(layer.id, { start: Math.max(0, Number(event.target.value) || 0) })} /></label>
                  <label><span>{t('videoStudio.overlayEnd')}</span><input type="number" min="0.1" step="0.1" value={Number(layer.end).toFixed(1)} onChange={event => updateOverlayLayer(layer.id, { end: Math.max(Number(layer.start) + 0.1, Number(event.target.value) || 0) })} /></label>
                  <label><span>{t('videoStudio.overlayPosition')}</span><select value={layer.position} onChange={event => updateOverlayLayer(layer.id, { position: event.target.value })}><option value="top">{t('videoStudio.overlayTop')}</option><option value="center">{t('videoStudio.overlayCenter')}</option><option value="bottom">{t('videoStudio.overlayBottom')}</option></select></label>
                </div>
              </div>
            ))}
            {!overlayLayers.length && <p className="video-studio__chapters-empty">{t('videoStudio.overlayTrackEmpty')}</p>}
          </div>
          <div className="video-studio__inspector-block video-studio__zoom-block">
            <div className="video-studio__inspector-block-heading">
              <label><Move size={13} /> {t('videoStudio.zoomEffects')}</label>
              <button type="button" className="video-studio__inspector-inline-button" onClick={addZoomEffect}><Plus size={13} /> {t('videoStudio.addZoomEffect')}</button>
            </div>
            {zoomEffects.map(effect => (
              <div
                className={`video-studio__zoom-editor ${selectedZoomEffectId === effect.id ? 'is-active' : ''}`}
                key={`zoom-editor-${effect.id}`}
                data-video-studio-editor-id={effect.id}
                onClick={event => {
                  if (event.target.closest('button, input, select')) return;
                  setSelectedZoomEffectId(effect.id);
                  selectTimelineTime(effect.start);
                }}
              >
                <div className="video-studio__overlay-editor-grid">
                  <label><span>{t('videoStudio.overlayStart')}</span><input type="number" min="0" step="0.1" value={Number(effect.start).toFixed(1)} onChange={event => updateZoomEffect(effect.id, { start: Math.max(0, Number(event.target.value) || 0) })} /></label>
                  <label><span>{t('videoStudio.overlayEnd')}</span><input type="number" min="0.1" step="0.1" value={Number(effect.end).toFixed(1)} onChange={event => updateZoomEffect(effect.id, { end: Math.max(Number(effect.start) + 0.1, Number(event.target.value) || 0) })} /></label>
                </div>
                <div className="video-studio__segmented-options">
                  {ZOOM_PRESETS.map(scale => <button key={scale} type="button" className={effect.scale === scale ? 'is-active' : ''} onClick={() => updateZoomEffect(effect.id, { scale })}>{scale}%</button>)}
                </div>
                <div className="video-studio__zoom-editor-actions">
                  <button type="button" onClick={() => updateZoomEffect(effect.id, { x: effect.x - 5 })}><ArrowLeft size={12} /></button>
                  <button type="button" onClick={() => updateZoomEffect(effect.id, { x: effect.x + 5 })}><ArrowRight size={12} /></button>
                  <button type="button" onClick={() => updateZoomEffect(effect.id, { y: effect.y - 5 })}><ArrowUp size={12} /></button>
                  <button type="button" onClick={() => updateZoomEffect(effect.id, { y: effect.y + 5 })}><ArrowDown size={12} /></button>
                  <button type="button" className="is-danger" title={t('videoStudio.removeZoomEffect')} aria-label={t('videoStudio.removeZoomEffect')} onClick={() => removeZoomEffect(effect.id)}><Trash2 size={12} /></button>
                </div>
              </div>
            ))}
            {!zoomEffects.length && <p className="video-studio__chapters-empty">{t('videoStudio.zoomEffectEmpty')}</p>}
          </div>
          <div className="video-studio__inspector-block video-studio__shape-block">
            <div className="video-studio__inspector-block-heading">
              <label><Square size={13} /> {t('videoStudio.shapeLayers')}</label>
              <span>{shapeLayers.length}</span>
            </div>
            <div className="video-studio__shape-actions">
              {SHAPE_TYPES.map(kind => <button type="button" key={kind} onClick={() => addShapeLayer(kind)}>{t(`videoStudio.shape${kind[0].toUpperCase()}${kind.slice(1)}`)}</button>)}
            </div>
            {shapeLayers.map(layer => (
              <div
                className={`video-studio__shape-editor ${selectedShapeLayerId === layer.id ? 'is-active' : ''}`}
                key={`shape-editor-${layer.id}`}
                data-video-studio-editor-id={layer.id}
                onClick={event => {
                  if (event.target.closest('button, input, select')) return;
                  setSelectedShapeLayerId(layer.id);
                  selectTimelineTime(layer.start);
                }}
              >
                <select value={layer.kind} onChange={event => updateShapeLayer(layer.id, { kind: event.target.value })} aria-label={t('videoStudio.shapeType')}>
                  {SHAPE_TYPES.map(kind => <option value={kind} key={kind}>{t(`videoStudio.shape${kind[0].toUpperCase()}${kind.slice(1)}`)}</option>)}
                </select>
                <input value={layer.label} placeholder={t('videoStudio.shapeLabel')} onChange={event => updateShapeLayer(layer.id, { label: event.target.value })} />
                <input type="color" value={layer.color} onChange={event => updateShapeLayer(layer.id, { color: event.target.value })} aria-label={t('videoStudio.shapeColor')} />
                <button type="button" title={t('videoStudio.removeShape')} aria-label={t('videoStudio.removeShape')} onClick={() => removeShapeLayer(layer.id)}><X size={12} /></button>
              </div>
            ))}
          </div>
          </details>
          <div className={`video-studio__inspector-block video-studio__review-block ${reviewOpen ? 'is-open' : ''}`}>
            <div className="video-studio__inspector-block-heading">
              <label>
                <MessageSquare size={13} /> {t('videoStudio.review')}
                {unresolvedReviewCount > 0 && <strong className="video-studio__review-count">{unresolvedReviewCount}</strong>}
              </label>
              <div className="video-studio__inspector-heading-actions">
                <button
                  type="button"
                  className="video-studio__inspector-icon-button"
                  title={t('videoStudio.nextPendingReview')}
                  aria-label={t('videoStudio.nextPendingReview')}
                  onClick={jumpToNextReviewNote}
                  disabled={!unresolvedReviewCount}
                >
                  <SkipForward size={13} />
                </button>
                <button type="button" className="video-studio__inspector-inline-button" onClick={() => setReviewOpen(current => !current)}>
                  <Share2 size={13} />
                  {t('videoStudio.reviewShare')}
                </button>
              </div>
            </div>
            {reviewOpen && (
              <>
                <div className="video-studio__review-compose">
                  <MentionInput
                    value={reviewText}
                    rows={2}
                    onChange={setReviewText}
                    placeholder={t('videoStudio.reviewPlaceholder')}
                    aria-label={t('videoStudio.reviewPlaceholder')}
                  />
                  <button type="button" onClick={addReviewNote} disabled={!reviewText.trim()}><Plus size={13} /> {t('videoStudio.addReviewNote')}</button>
                </div>
                {reviewNotes.map(note => (
                  <div className={`video-studio__review-item ${note.resolved ? 'is-resolved' : 'is-pending'}`} key={note.id}>
                    <button type="button" onClick={() => {
                      const location = locateSequenceTime(timeline, note.time);
                      if (location) selectClip(location.clip.id, { seek: location.sourceTime });
                      setReviewOpen(true);
                    }}><strong>{formatTime(note.time)}</strong><span>{note.text}</span></button>
                    <button type="button" title={t('videoStudio.resolveReview')} aria-label={t('videoStudio.resolveReview')} onClick={() => toggleReviewNote(note.id)}><Check size={13} /></button>
                    <button type="button" title={t('videoStudio.removeReview')} aria-label={t('videoStudio.removeReview')} onClick={() => removeReviewNote(note.id)}><X size={13} /></button>
                  </div>
                ))}
                <button type="button" className="video-studio__review-copy" onClick={copyReviewSummary} disabled={!reviewNotes.length}><Copy size={13} /> {t('videoStudio.copyReview')}</button>
              </>
            )}
          </div>
          <div className="video-studio__inspector-block video-studio__chapters-block">
            <div className="video-studio__inspector-block-heading">
              <label>{t('videoStudio.chapters')}</label>
              <button
                type="button"
                className="video-studio__inspector-inline-button"
                onClick={addMarker}
                disabled={!timeline.length}
              >
                <BookmarkPlus size={13} />
                {t('videoStudio.addChapter')}
              </button>
            </div>
            {markers.length > 0 ? (
              <div className="video-studio__chapter-list">
                {markers.map((marker, index) => (
                  <div className="video-studio__chapter-item" key={marker.id}>
                    <button
                      type="button"
                      className="video-studio__chapter-jump"
                      onClick={() => {
                        const location = locateSequenceTime(timeline, marker.time);
                        if (location) {
                          selectClip(location.clip.id, {
                            seek: location.sourceTime,
                            transitionProgress: location.transitionProgress,
                          });
                        }
                      }}
                      title={`${t('videoStudio.marker')} ${formatTime(marker.time)}`}
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <strong>{formatTime(marker.time)}</strong>
                    </button>
                    <input
                      value={marker.label || ''}
                      onChange={event => updateMarkerLabel(marker.id, event.target.value)}
                      aria-label={`${t('videoStudio.chapterName')} ${index + 1}`}
                    />
                    <button
                      type="button"
                      className="video-studio__chapter-remove"
                      onClick={() => removeMarker(marker.id)}
                      title={t('videoStudio.removeChapter')}
                      aria-label={t('videoStudio.removeChapter')}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="video-studio__chapters-empty">{t('videoStudio.chaptersEmpty')}</p>
            )}
          </div>
          <div className="video-studio__inspector-block video-studio__format-block">
            <div className="video-studio__inspector-block-heading">
              <label>{t('videoStudio.aspectRatio')}</label>
              <span>{aspectRatio}</span>
            </div>
            <div className="video-studio__aspect-options">
              {Object.keys(ASPECTS).map(ratio => (
                <button key={ratio} type="button" className={aspectRatio === ratio ? 'is-active' : ''} onClick={() => setAspectRatio(ratio)}>{ratio}</button>
              ))}
            </div>
            <div className="video-studio__export-control">
              <div className="video-studio__export-control-heading">
                <label>{t('videoStudio.exportPreset')}</label>
                <strong>{t(`videoStudio.preset${exportPreset[0].toUpperCase()}${exportPreset.slice(1)}`)}</strong>
              </div>
              <div className="video-studio__select-control">
                <select value={exportPreset} onChange={event => applyExportPreset(event.target.value)} aria-label={t('videoStudio.exportPreset')}>
                  {Object.keys(EXPORT_PRESETS).map(preset => (
                    <option value={preset} key={preset}>{t(`videoStudio.preset${preset[0].toUpperCase()}${preset.slice(1)}`)}</option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </div>
            </div>
            <div className="video-studio__visual-control">
              <div className="video-studio__export-control-heading"><label>{t('videoStudio.videoEffect')}</label><strong>{t(`videoStudio.filter${videoFilter[0].toUpperCase()}${videoFilter.slice(1)}`)}</strong></div>
              <div className="video-studio__select-control">
                <select value={videoFilter} onChange={event => setVideoFilter(event.target.value)} aria-label={t('videoStudio.videoEffect')}>
                  {Object.keys(VIDEO_FILTERS).map(filter => <option value={filter} key={filter}>{t(`videoStudio.filter${filter[0].toUpperCase()}${filter.slice(1)}`)}</option>)}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </div>
              <div className="video-studio__fade-row">
                <span>{t('videoStudio.videoScale')}</span>
                <input className="video-studio__range" type="range" min="100" max="125" step="5" value={videoScale} onChange={event => setVideoScale(Number(event.target.value))} aria-label={t('videoStudio.videoScale')} />
                <strong>{videoScale}%</strong>
              </div>
              <label className="video-studio__color-field">
                <span>{t('videoStudio.background')}</span>
                <input type="color" value={backgroundColor} onChange={event => setBackgroundColor(event.target.value)} aria-label={t('videoStudio.background')} />
              </label>
            </div>
            <div className="video-studio__export-spec">
              <div>
                <span>{t('videoStudio.resolution')}</span>
                <strong>{ASPECTS[aspectRatio].width} × {ASPECTS[aspectRatio].height}</strong>
              </div>
              <div>
                <span>{t('videoStudio.exportFormat')}</span>
                <strong>WebM</strong>
              </div>
              <div>
                <span>{t('videoStudio.exportEstimate')}</span>
                <strong>~{estimatedExportSize} MB</strong>
              </div>
            </div>
            <div className="video-studio__export-control">
              <div className="video-studio__export-control-heading">
                <label>{t('videoStudio.frameRate')}</label>
                <strong>{exportFrameRate} fps</strong>
              </div>
              <div className="video-studio__segmented-options">
                {EXPORT_FRAME_RATES.map(rate => (
                  <button
                    key={rate}
                    type="button"
                    className={exportFrameRate === rate ? 'is-active' : ''}
                    onClick={() => setExportFrameRate(rate)}
                  >
                    {rate}
                  </button>
                ))}
              </div>
            </div>
            <div className="video-studio__quality-select">
              <span>{t('videoStudio.exportQuality')}</span>
              <div className="video-studio__select-control">
                <select value={exportQuality} onChange={event => setExportQuality(event.target.value)} aria-label={t('videoStudio.exportQuality')}>
                  <option value="standard">{t('videoStudio.qualityStandard')}</option>
                  <option value="high">{t('videoStudio.qualityHigh')}</option>
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </div>
            </div>
              {(exportIssues.length > 0 || exportWarnings.length > 0) && (
                <div className="video-studio__export-check" role="status">
                  <div className="video-studio__export-check-heading">
                    <AlertTriangle size={13} />
                    <strong>{t('videoStudio.exportCheck')}</strong>
                  </div>
                  {exportIssueItems.map((issue, index) => (
                    <button
                      type="button"
                      className="video-studio__export-check-item is-error"
                      key={`export-issue-${index}`}
                      onClick={() => handleExportCheckClick(issue)}
                      title={t('videoStudio.locateExportCheck')}
                    >
                      <span>{issue.message}</span>
                      <LocateFixed size={12} />
                    </button>
                  ))}
                  {exportWarningItems.map((warning, index) => (
                    <button
                      type="button"
                      className="video-studio__export-check-item"
                      key={`export-warning-${index}`}
                      onClick={() => handleExportCheckClick(warning)}
                      title={t('videoStudio.locateExportCheck')}
                    >
                      <span>{warning.message}</span>
                      <LocateFixed size={12} />
                    </button>
                  ))}
                </div>
              )}
          </div>
        </aside>
      </main>

      {notice && (
        <div className="video-studio__notice" role="status">
          <span>{notice}</span>
          <button type="button" title={t('videoStudio.dismiss')} aria-label={t('videoStudio.dismiss')} onClick={() => setNotice('')}><X size={14} /></button>
        </div>
      )}
      {contextMenu && contextClip && (
        <div
          ref={contextMenuRef}
          className="video-studio__context-menu"
          role="menu"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            const items = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)'));
            if (!items.length) return;
            const currentIndex = items.indexOf(document.activeElement);
            const nextIndex = event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            event.preventDefault();
            event.stopPropagation();
            items[nextIndex]?.focus();
          }}
        >
          <button type="button" role="menuitem" onClick={() => handleContextMenuAction('select')}>
            <LocateFixed size={14} />
            {t('videoStudio.selectClip')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={contextClip.id !== activeClipId}
            onClick={() => handleContextMenuAction('split')}
          >
            <Scissors size={14} />
            {t('videoStudio.splitAtPlayhead')}
          </button>
          <span className="video-studio__context-menu-divider" />
          <button type="button" role="menuitem" onClick={() => handleContextMenuAction('duplicate')}>
            <Copy size={14} />
            {t('videoStudio.duplicateClip')}
          </button>
          <button type="button" role="menuitem" onClick={() => handleContextMenuAction('moveUp')} disabled={contextClipIndex <= 0}>
            <ArrowUp size={14} />
            {t('videoStudio.moveUp')}
          </button>
          <button type="button" role="menuitem" onClick={() => handleContextMenuAction('moveDown')} disabled={contextClipIndex < 0 || contextClipIndex >= timeline.length - 1}>
            <ArrowDown size={14} />
            {t('videoStudio.moveDown')}
          </button>
          <span className="video-studio__context-menu-divider" />
          <button type="button" role="menuitem" className="is-danger" onClick={() => handleContextMenuAction('remove')}>
            <Trash2 size={14} />
            {t('videoStudio.remove')}
          </button>
        </div>
      )}
    </div>
  );
}
