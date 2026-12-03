import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { useViewport } from '@xyflow/react';
import { createPortal } from 'react-dom';
import {
  AtSign,
  Camera,
  Clapperboard,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Languages,
  MapPin,
  Music2,
  MoreHorizontal,
  Palette,
  Plus,
  Send,
  SlidersHorizontal,
  Upload,
  UsersRound,
  Video,
  Wand2,
  X,
  Star,
} from 'lucide-react';
import type {
  CanvasInputClip,
  CanvasStyleBinding,
  ProviderConfigData,
  ProviderSlotKey,
  ProviderTaskKey,
} from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { api } from '../../api/client';
import { api as workspaceApi } from '../../../services/api';
import { applyChatBusinessAction } from '../../lib/chatBusinessActions';
import { isLovioaCanvasRoute } from '../../lib/lovioaCanvasAgent';
import { getActiveStyleContext } from '../../lib/projectMeta';
import { mergeComposerSpec, parseComposerSpec } from './nodeData';
import { StudioLensIcon } from '../icons/WorkspaceIcons';
import MentionInput from '../../../components/MentionInput/MentionInput';
import { buildMentionReferences } from '../chat/MentionMenu';
import {
  readStoredArray,
  WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY,
} from '../../../utils/agentArtifacts';
import {
  getVideoModelDisplayName,
  isDoubaoVideoModel,
  VIDEO_MODEL_OPTIONS,
} from '../../../config/videoModels';

export type ComposerKind = 'text' | 'image' | 'video' | 'audio' | 'shot';
type ComposerMenuKind = 'model' | 'spec';
type ComposerMenuPlacement = 'above' | 'below';
type ComposerPlacement = 'above' | 'below' | 'overlay';
type ComposerReference = { name: string; url: string };

export interface ComposerQuickAction {
  label: string;
  icon: 'text' | 'video' | 'image' | 'audio' | 'sparkles';
  actionId?: string;
  prompt?: string;
}

export interface ComposerSettings {
  model: string;
  spec: string;
  marked: boolean;
  actionId?: string;
  toolValues: {
    camera?: string;
    effect?: string;
    role?: string;
    style?: string;
  };
}

interface NodeComposerProps {
  kind: ComposerKind;
  nodeId?: string;
  lastJobId?: string;
  visible?: boolean;
  initialPrompt?: string;
  placeholder?: string;
  modelLabel: string;
  modelOptions?: string[];
  initialModel?: string;
  specLabel: string;
  specOptions?: string[];
  initialSpec?: string;
  initialMarked?: boolean;
  initialToolValues?: ComposerSettings['toolValues'];
  actionId?: string;
  styleBinding?: CanvasStyleBinding;
  referenceName?: string;
  referenceUrl?: string;
  referenceAudioUrl?: string;
  onClearReference?: () => void;
  inputClips?: CanvasInputClip[];
  onInputClipsChange?: (clips: CanvasInputClip[]) => void;
  referenceLabel?: string;
  quickActions: ComposerQuickAction[];
  onSubmit: (prompt: string, settings?: ComposerSettings) => void;
  onCancel?: () => void;
  onOpenStyleLibrary?: () => void;
  onOpenReference?: () => void;
  onReferenceChange?: (reference: ComposerReference | null) => void;
  onOpenRoleLibrary?: () => void;
  onUpload?: () => void;
  onPromptChange?: (prompt: string) => void;
  onModelChange?: (model: string) => void;
  onSpecChange?: (spec: string) => void;
  onMarkedChange?: (marked: boolean) => void;
  onClearStyle?: () => void;
  onToolChange?: (tool: 'camera' | 'effect' | 'role' | 'style', value: string) => void;
  onQuickAction?: (action: ComposerQuickAction, settings?: ComposerSettings) => void;
}

const RATIO_OPTIONS = [
  '1:1', '1:2', '2:1', '9:16', '16:9',
  '3:4', '4:3', '3:2', '2:3', '5:4',
  '4:5', '21:9', '9:21',
] as const;
const QUALITY_OPTIONS = ['低画质', '标准画质', '高画质'] as const;
const RESOLUTION_OPTIONS = ['1K', '2K', '4K'] as const;
const COUNT_OPTIONS = ['1', '2', '4'] as const;
const DEFAULT_DURATION_OPTIONS = [
  '4s', '5s', '6s', '7s', '8s', '9s',
  '10s', '11s', '12s', '13s', '14s', '15s',
] as const;
type VideoCapabilityCombination = {
  resolution: string;
  aspectRatio: string;
  durations: number[];
  providers: string[];
  providerDurations: Record<string, number[]>;
};
type VideoProviderCapability = {
  provider: string;
  maxReferenceImages: number | null;
  maxReferenceVideos: number | null;
  maxReferenceAudios: number | null;
  maxReferenceTotal: number | null;
  referenceVideoRequiresImage: boolean;
  referenceAudioRequiresImage: boolean;
  supportsReferenceImages: boolean;
  supportsReferenceVideos: boolean;
  supportsReferenceAudio: boolean;
};
type VideoModelCapability = {
  value: string;
  durations: number[];
  resolutions: string[];
  aspectRatios: string[];
  combinations: VideoCapabilityCombination[];
  providers: VideoProviderCapability[];
};
type VideoReferenceCounts = {
  images: number;
  videos: number;
  audios: number;
};
let videoDurationCapabilitiesCache: {
  expiresAt: number;
  models: VideoModelCapability[];
} | null = null;
let videoDurationCapabilitiesRequest: Promise<VideoModelCapability[]> | null = null;
const EFFECT_OPTIONS: Record<ComposerKind, string[]> = {
  text: [],
  image: ['电影质感', '柔和光影', '高对比度'],
  video: ['电影质感', '镜头稳定', '动感镜头'],
  audio: ['降噪', '空间感', '电影质感'],
  shot: ['电影质感', '柔和光影', '高对比度'],
};

function modelDisplayValue(model: string | undefined, fallback: string): string {
  return String(model || fallback).trim() || fallback;
}

function modelOptionLabel(model: string): string {
  return getVideoModelDisplayName(model);
}

function videoCapabilityValueForModel(
  model: string,
): string {
  const normalized = String(model || '').trim().toLowerCase();
  const option = VIDEO_MODEL_OPTIONS.find((item) => (
    [item.value, item.label, item.shortLabel, item.displayName, ...(item.legacyLabels || [])]
      .some((value) => value.toLowerCase() === normalized)
  ));
  return option?.value || '';
}

function loadVideoDurationCapabilities(): Promise<VideoModelCapability[]> {
  if (videoDurationCapabilitiesCache && videoDurationCapabilitiesCache.expiresAt > Date.now()) {
    return Promise.resolve(videoDurationCapabilitiesCache.models);
  }
  if (videoDurationCapabilitiesRequest) return videoDurationCapabilitiesRequest;
  videoDurationCapabilitiesRequest = workspaceApi.getCreativeVideoCapabilities()
    .then((response) => {
      const models = response?.capabilities?.models;
      if (!Array.isArray(models)) throw new Error('视频模型能力响应格式无效');
      const normalized = models
        .filter((model: VideoModelCapability) => (
          model
          && typeof model.value === 'string'
          && Array.isArray(model.durations)
          && Array.isArray(model.resolutions)
          && Array.isArray(model.aspectRatios)
          && Array.isArray(model.combinations)
          && Array.isArray(model.providers)
        ))
        .map((model: VideoModelCapability) => ({
          value: model.value,
          durations: model.durations.map(Number).filter(Number.isInteger),
          resolutions: model.resolutions.map(String),
          aspectRatios: model.aspectRatios.map(String),
          combinations: model.combinations
            .filter((item) => (
              item
              && typeof item.resolution === 'string'
              && typeof item.aspectRatio === 'string'
              && Array.isArray(item.durations)
            ))
            .map((item) => ({
              resolution: item.resolution,
              aspectRatio: item.aspectRatio,
              durations: item.durations.map(Number)
                .filter((duration) => [5, 10, 15, 30].includes(duration)),
              providers: Array.isArray(item.providers)
                ? item.providers.map(String)
                : [],
              providerDurations: item.providerDurations
                && typeof item.providerDurations === 'object'
                && !Array.isArray(item.providerDurations)
                ? Object.fromEntries(
                  Object.entries(item.providerDurations).map(([provider, durations]) => [
                    provider,
                    Array.isArray(durations)
                      ? durations.map(Number)
                        .filter((duration) => [5, 10, 15, 30].includes(duration))
                      : [],
                  ]),
                )
                : {},
            }))
            .filter((item) => (
              item.durations.length > 0
              && item.providers.some((provider) => item.providerDurations[provider]?.length > 0)
            )),
          providers: model.providers
            .filter((provider: VideoProviderCapability) => (
              provider && typeof provider.provider === 'string'
            ))
            .map((provider: VideoProviderCapability) => ({
              ...provider,
              maxReferenceImages: provider.maxReferenceImages === null
                ? null
                : Number(provider.maxReferenceImages),
              maxReferenceVideos: provider.maxReferenceVideos === null
                ? null
                : Number(provider.maxReferenceVideos),
              maxReferenceAudios: provider.maxReferenceAudios === null
                ? null
                : Number(provider.maxReferenceAudios),
              maxReferenceTotal: provider.maxReferenceTotal === null
                ? null
                : Number(provider.maxReferenceTotal),
            })),
        }));
      videoDurationCapabilitiesCache = {
        models: normalized,
        expiresAt: Date.now() + 5 * 60 * 1000,
      };
      return normalized;
    })
    .finally(() => {
      videoDurationCapabilitiesRequest = null;
    });
  return videoDurationCapabilitiesRequest;
}

function capabilityForVideoModel(
  model: string,
  capabilities?: VideoModelCapability[] | null,
  referenceCounts?: VideoReferenceCounts,
): VideoModelCapability | null {
  const value = videoCapabilityValueForModel(model);
  const capability = capabilities?.find((item) => item.value === value);
  if (!capability || !referenceCounts) return capability || null;
  const providers = new Map(capability.providers.map((provider) => [provider.provider, provider]));
  const eligibleCombinations = capability.combinations.flatMap((combination) => {
    const eligibleProviders = combination.providers.filter((providerId) => {
      const provider = providers.get(providerId);
      if (!provider) return false;
      const supportsCount = (
        count: number,
        supported: boolean,
        maximum: number | null,
      ) => count === 0 || (
        supported
        && (maximum === null ? count === 1 : count <= maximum)
      );
      if (!supportsCount(
        referenceCounts.images,
        provider.supportsReferenceImages,
        provider.maxReferenceImages,
      )) return false;
      if (!supportsCount(
        referenceCounts.videos,
        provider.supportsReferenceVideos,
        provider.maxReferenceVideos,
      )) return false;
      if (!supportsCount(
        referenceCounts.audios,
        provider.supportsReferenceAudio,
        provider.maxReferenceAudios,
      )) return false;
      const total = referenceCounts.images + referenceCounts.videos + referenceCounts.audios;
      if (provider.maxReferenceTotal !== null && total > provider.maxReferenceTotal) return false;
      if (referenceCounts.videos > 0 && referenceCounts.images === 0 && provider.referenceVideoRequiresImage) return false;
      if (referenceCounts.audios > 0 && referenceCounts.images === 0 && provider.referenceAudioRequiresImage) return false;
      return true;
    });
    const durations = [...new Set(eligibleProviders.flatMap((provider) => (
      combination.providerDurations[provider] || []
    )))].sort((left, right) => left - right);
    return eligibleProviders.length > 0 && durations.length > 0
      ? [{ ...combination, providers: eligibleProviders, durations }]
      : [];
  });
  return {
    ...capability,
    combinations: eligibleCombinations,
    resolutions: [...new Set(eligibleCombinations.map((item) => item.resolution))],
    aspectRatios: [...new Set(eligibleCombinations.map((item) => item.aspectRatio))],
    durations: [...new Set(eligibleCombinations.flatMap((item) => item.durations))],
  };
}

function configuredVideoDurationsForModel(model: string): string[] {
  const value = videoCapabilityValueForModel(model);
  const option = VIDEO_MODEL_OPTIONS.find((item) => item.value === value) || VIDEO_MODEL_OPTIONS[0];
  return option.durations.map((duration) => `${duration}s`);
}

function durationsForCombination(
  capability: VideoModelCapability | null,
  resolution: string,
  aspectRatio: string,
): string[] {
  return (capability?.combinations.find((item) => (
    item.resolution === resolution && item.aspectRatio === aspectRatio
  ))?.durations || [])
    .filter((duration) => [5, 10, 15, 30].includes(duration))
    .map((duration) => `${duration}s`);
}

function reconcileVideoCapabilitySpec(
  spec: string,
  model: string,
  capabilities: VideoModelCapability[] | null,
  referenceCounts: VideoReferenceCounts,
  requested: Partial<Record<'ratio' | 'resolution' | 'duration', string>> = {},
): string {
  const capability = capabilityForVideoModel(model, capabilities, referenceCounts);
  if (!capability) return spec;
  const current = parseComposerSpec(spec);
  const ratioOptions = capability.aspectRatios;
  const ratioValue = requested.ratio ?? current.ratio ?? '';
  const ratio = ratioOptions.includes(ratioValue) ? ratioValue : ratioOptions[0] || '';
  const resolutionOptions = [...new Set(
    capability.combinations
      .filter((item) => item.aspectRatio === ratio)
      .map((item) => item.resolution),
  )];
  const resolutionValue = requested.resolution ?? current.resolution ?? '';
  const resolution = resolutionOptions.find((value) => (
    value.toLowerCase() === resolutionValue.toLowerCase()
  )) || (
    resolutionOptions.includes('720p')
      ? '720p'
      : resolutionOptions[0] || ''
  );
  const durationOptions = durationsForCombination(capability, resolution, ratio);
  const durationValue = requested.duration ?? current.duration ?? '';
  const duration = durationOptions.includes(durationValue)
    ? durationValue
    : durationOptions.includes('5s')
      ? '5s'
      : durationOptions[0] || '';
  return mergeComposerSpec(spec, { ratio, resolution, duration });
}

function providerSlotForKind(kind: ComposerKind): ProviderSlotKey | null {
  if (kind === 'text') return 'text';
  if (kind === 'image' || kind === 'shot') return 'image';
  if (kind === 'video') return 'video';
  return null;
}

function providerTaskForSlot(slot: ProviderSlotKey): ProviderTaskKey {
  if (slot === 'image') return 'image_generation';
  if (slot === 'video') return 'video_generation';
  return 'visual_prompt_generation';
}

function uniqueModels(values: unknown[]): string[] {
  return values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter((value, index, list) => value.length > 0 && list.indexOf(value) === index);
}

function getSourceModelsForSlot(
  config: ProviderConfigData | null,
  slot: ProviderSlotKey,
): string[] {
  if (!config?.sources) return [];

  return config.sources.flatMap((source) => {
    const supportsSlot = source.capability === slot
      || source.slot === slot
      || source.slots?.includes(slot);
    if (!supportsSlot || source.enabled === false) return [];

    const disabledModels = new Set(source.disabled_models || []);
    return [
      ...(source.model_options || []),
      ...(source.manual_models || []),
    ].filter((model) => !disabledModels.has(model));
  });
}

function ratioGlyph(ratio: string): string {
  if (ratio === 'adaptive') return '▭';
  const [width, height] = ratio.split(':').map(Number);
  if (!width || !height) return '▭';
  return width >= height ? '▭' : '▯';
}

function getDefaultSpec(kind: ComposerKind, label: string): string {
  if (label.trim()) return label;
  if (kind === 'video') return '16:9 · 720P · 5s · 1个';
  if (kind === 'image' || kind === 'shot') return '16:9 · 标准画质 · 2K · 1张';
  return '';
}

function InputClipIcon({ kind }: { kind: CanvasInputClip['kind'] }) {
  if (kind === 'image') return <ImageIcon size={14} />;
  if (kind === 'video') return <Video size={14} />;
  if (kind === 'audio') return <Music2 size={14} />;
  if (kind === 'shot') return <Clapperboard size={14} />;
  if (kind === 'table') return <MoreHorizontal size={14} />;
  return <FileText size={14} />;
}

const INPUT_CLIP_KIND_LABELS: Record<CanvasInputClip['kind'], string> = {
  image: '图片',
  video: '视频',
  audio: '音频',
  text: '文本',
  shot: '分镜',
  table: '分镜表',
};

function NodeComposer({
  kind,
  nodeId,
  lastJobId,
  visible = true,
  initialPrompt = '',
  placeholder = '输入提示词，描述你想生成的内容...',
  modelLabel,
  modelOptions = [],
  initialModel,
  specLabel,
  initialSpec,
  initialMarked = false,
  initialToolValues,
  actionId,
  styleBinding,
  referenceName,
  referenceUrl,
  referenceAudioUrl,
  onClearReference,
  inputClips = [],
  onInputClipsChange,
  onSubmit,
  onCancel,
  onOpenStyleLibrary,
  onOpenReference,
  onReferenceChange,
  onOpenRoleLibrary,
  onUpload,
  onPromptChange,
  onModelChange,
  onSpecChange,
  onMarkedChange,
  onClearStyle,
  onToolChange,
}: NodeComposerProps) {
  const composerRef = useRef<HTMLDivElement>(null);
  const modelAnchorRef = useRef<HTMLDivElement>(null);
  const specAnchorRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const specMenuRef = useRef<HTMLDivElement>(null);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [model, setModel] = useState(modelDisplayValue(initialModel, modelLabel));
  const [spec, setSpec] = useState(getDefaultSpec(kind, initialSpec || specLabel));
  const [videoDurationCapabilities, setVideoDurationCapabilities] = useState<VideoModelCapability[] | null>(null);
  const [videoDurationCapabilityStatus, setVideoDurationCapabilityStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [marked, setMarked] = useState(initialMarked);
  const [placement, setPlacement] = useState<ComposerPlacement>('below');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [specMenuOpen, setSpecMenuOpen] = useState(false);
  const [toolPopoverOpen, setToolPopoverOpen] = useState(false);
  const [menuPlacement, setMenuPlacement] = useState<ComposerMenuPlacement>('above');
  const [referenceUploading, setReferenceUploading] = useState(false);
  const [referenceUploadError, setReferenceUploadError] = useState('');
  const previousInitialModelRef = useRef(initialModel);
  const [portalPosition, setPortalPosition] = useState<{ left: number; top: number } | null>(null);
  const {
    x: viewportX,
    y: viewportY,
    zoom,
  } = useViewport();
  const providerConfig = useProjectStore((state) => state.providerConfig);
  const providerConfigStatus = useProjectStore((state) => state.providerConfigStatus);
  const providerConfigError = useProjectStore((state) => state.providerConfigError);
  const projectRequirementData = useProjectStore((state) => state.project?.requirementData);
  const referenceAssets = useMemo(
    () => readStoredArray(WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY),
    [nodeId, projectRequirementData],
  );
  const mentionReferences = useMemo(
    () => buildMentionReferences({
      canvasNodes: [],
      assets: referenceAssets,
      project: null,
    }),
    [referenceAssets],
  );
  const runtimeStatus = useProjectStore((state) => (
    nodeId ? state.nodeStatusMap[nodeId] : undefined
  ));
  const activeCanvasNodeId = useProjectStore((state) => state.activeCanvasNodeId);
  const projectStyle = getActiveStyleContext(projectRequirementData);

  const normalizedRuntimeStatus = String(runtimeStatus ?? '').split(':', 1)[0].trim().toLowerCase();
  const isGenerating = ['generating', 'running', 'queued', 'storyboard-generating'].includes(normalizedRuntimeStatus);
  // CanvasView already resolves the active node. Avoid subscribing every
  // composer to the full canvas graph just to find the selected owner.
  // When the owner is not known yet, keep all composers hidden for that render.
  // Showing every selected composer during the selection handoff can mount
  // multiple layout effects and make the placement state oscillate.
  const isCurrentComposer = !nodeId || activeCanvasNodeId === nodeId;
  const composerVisible = Boolean(visible && isCurrentComposer);
  const hasVideoControls = kind === 'video';
  const requiresDynamicVideoDurations = hasVideoControls && isLovioaCanvasRoute();
  useEffect(() => {
    if (!requiresDynamicVideoDurations || !composerVisible) return undefined;
    let cancelled = false;
    setVideoDurationCapabilityStatus('loading');
    loadVideoDurationCapabilities()
      .then((models) => {
        if (cancelled) return;
        setVideoDurationCapabilities(models);
        setVideoDurationCapabilityStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setVideoDurationCapabilities([]);
        setVideoDurationCapabilityStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [composerVisible, requiresDynamicVideoDurations]);
  const providerSlot = providerSlotForKind(kind);
  const configuredSlot = providerSlot ? providerConfig?.[providerSlot] : null;
  const configuredTask = providerSlot
    ? providerConfig?.tasks?.[providerTaskForSlot(providerSlot)]
    : null;
  const sourceModelOptions = providerSlot
    ? getSourceModelsForSlot(providerConfig, providerSlot)
    : [];
  const configuredModelOptions = uniqueModels([
    ...(configuredSlot?.model_options || []),
    ...(configuredSlot?.selected_models || []),
    configuredSlot?.model_name,
    ...(configuredTask?.model_options || []),
    ...(configuredTask?.selected_models || []),
    configuredTask?.model_name,
    ...sourceModelOptions,
  ]);
  const effectiveModelOptions = configuredModelOptions.length > 0
    ? uniqueModels([...configuredModelOptions, ...modelOptions])
    : modelOptions;
  const selectableModelOptions = requiresDynamicVideoDurations
    ? videoDurationCapabilityStatus === 'ready'
      ? effectiveModelOptions.filter((option) => (
        capabilityForVideoModel(option, videoDurationCapabilities) !== null
      ))
      : effectiveModelOptions
    : effectiveModelOptions;
  const effectiveModelLabel = configuredTask?.model_name?.trim()
    || configuredSlot?.model_name?.trim()
    || selectableModelOptions[0]
    || modelLabel;
  const defaultModel = configuredTask?.model_name?.trim()
    || configuredSlot?.model_name?.trim()
    || selectableModelOptions[0]
    || effectiveModelLabel;
  const providerConfigured = providerSlot
    ? Boolean(
        (configuredSlot || configuredTask)
        && (configuredTask?.model_name?.trim()
          || configuredSlot?.model_name?.trim()
          || configuredModelOptions.length > 0),
      )
    : true;
  const providerModelLabel = providerSlot && providerConfigStatus === 'loading'
    ? '加载模型配置中'
    : providerSlot && providerConfigStatus === 'error'
      ? (providerConfigError || '模型配置不可用')
      : providerConfigured
        ? modelOptionLabel(model)
        : '未配置模型';
  const shouldPortal = Boolean(
    composerVisible
    && nodeId
    && isLovioaCanvasRoute()
    && typeof document !== 'undefined',
  );
  const portalTarget = shouldPortal
    ? document.querySelector<HTMLElement>('.canvas-workspace-page')
    : null;
  const submittedModel = providerSlot && configuredModelOptions.length === 0
    ? ''
    : model === defaultModel
      ? ''
      : model;
  const resolveInitialModel = () => {
    const candidate = modelDisplayValue(initialModel, effectiveModelLabel);
    return selectableModelOptions.includes(candidate)
      ? candidate
      : selectableModelOptions[0] || candidate;
  };
  const selectedOptions = parseComposerSpec(spec);
  const hasImageControls = kind === 'image' || kind === 'shot';
  const videoReferenceCounts: VideoReferenceCounts = {
    images: new Set([
      referenceUrl,
      ...(inputClips || [])
        .filter((clip) => (clip.kind === 'image' || clip.kind === 'shot') && clip.url)
        .map((clip) => clip.url),
    ].map((value) => String(value || '').trim()).filter(Boolean)).size,
    videos: new Set(
      (inputClips || [])
        .filter((clip) => clip.kind === 'video' && clip.url)
        .map((clip) => String(clip.url || '').trim())
        .filter(Boolean),
    ).size,
    audios: new Set([
      referenceAudioUrl,
      ...(inputClips || [])
        .filter((clip) => clip.kind === 'audio' && clip.url)
        .map((clip) => clip.url),
    ].map((value) => String(value || '').trim()).filter(Boolean)).size,
  };
  const selectedVideoCapability = requiresDynamicVideoDurations
    ? capabilityForVideoModel(model, videoDurationCapabilities, videoReferenceCounts)
    : null;
  const ratioOptions = hasVideoControls && requiresDynamicVideoDurations
    ? selectedVideoCapability?.aspectRatios || []
    : RATIO_OPTIONS;
  const selectedRatio = ratioOptions.includes(selectedOptions.ratio || '')
    ? selectedOptions.ratio || ''
    : ratioOptions[0] || '';
  const resolutionOptions = hasVideoControls && requiresDynamicVideoDurations
    ? [...new Set(
      (selectedVideoCapability?.combinations || [])
        .filter((item) => item.aspectRatio === selectedRatio)
        .map((item) => item.resolution),
    )]
    : RESOLUTION_OPTIONS;
  const selectedResolution = resolutionOptions.find((value) => (
    value.toLowerCase() === (selectedOptions.resolution || '').toLowerCase()
  )) || (
    resolutionOptions.includes('720p')
      ? '720p'
      : resolutionOptions[0] || ''
  );
  const durationOptions = hasVideoControls
    ? requiresDynamicVideoDurations
      ? durationsForCombination(selectedVideoCapability, selectedResolution, selectedRatio)
      : configuredVideoDurationsForModel(model)
    : DEFAULT_DURATION_OPTIONS;
  useEffect(() => {
    if (!hasVideoControls) return;
    if (requiresDynamicVideoDurations && videoDurationCapabilityStatus !== 'ready') return;
    if (requiresDynamicVideoDurations && !selectedVideoCapability) return;
    const current = parseComposerSpec(spec);
    const nextRatio = ratioOptions.includes(current.ratio || '')
      ? current.ratio || ''
      : ratioOptions[0] || '';
    const nextResolutionOptions = requiresDynamicVideoDurations
      ? [...new Set(
        (selectedVideoCapability?.combinations || [])
          .filter((item) => item.aspectRatio === nextRatio)
          .map((item) => item.resolution),
      )]
      : RESOLUTION_OPTIONS;
    const nextResolution = nextResolutionOptions.find((value) => (
      value.toLowerCase() === (current.resolution || '').toLowerCase()
    )) || (
      nextResolutionOptions.includes('720p')
        ? '720p'
        : nextResolutionOptions[0] || ''
    );
    const nextDurationOptions = requiresDynamicVideoDurations
      ? durationsForCombination(selectedVideoCapability, nextResolution, nextRatio)
      : configuredVideoDurationsForModel(model);
    const nextDuration = nextDurationOptions.includes(current.duration || '')
      ? current.duration || ''
      : nextDurationOptions.includes('5s')
        ? '5s'
        : nextDurationOptions[0] || '';
    if (
      nextRatio === (current.ratio || '')
      && nextResolution === (current.resolution || '')
      && nextDuration === (current.duration || '')
    ) return;
    const nextSpec = mergeComposerSpec(spec, {
      ratio: nextRatio,
      resolution: nextResolution,
      duration: nextDuration,
    });
    setSpec(nextSpec);
    onSpecChange?.(nextSpec);
  }, [
    hasVideoControls,
    model,
    onSpecChange,
    ratioOptions,
    requiresDynamicVideoDurations,
    selectedVideoCapability,
    spec,
    videoDurationCapabilityStatus,
  ]);
  const selectedDuration = selectedOptions.duration || '';
  const ratioIsSupported = !requiresDynamicVideoDurations
    || Boolean(selectedOptions.ratio && selectedVideoCapability?.aspectRatios.includes(selectedOptions.ratio));
  const resolutionIsSupported = !requiresDynamicVideoDurations
    || Boolean(selectedOptions.resolution && resolutionOptions.some((value) => (
      value.toLowerCase() === selectedOptions.resolution?.toLowerCase()
    )));
  const durationIsSupported = !hasVideoControls || durationOptions.includes(selectedDuration);
  const canGenerate = Boolean(prompt.trim())
    && providerConfigured
    && durationIsSupported
    && ratioIsSupported
    && resolutionIsSupported
    && (!requiresDynamicVideoDurations
      || (
        videoDurationCapabilityStatus === 'ready'
        && Boolean(selectedVideoCapability)
        && durationOptions.length > 0
      ));
  const composerHint = providerSlot && providerConfigStatus === 'loading'
    ? '正在加载模型配置'
    : providerSlot && providerConfigStatus === 'error'
      ? '模型配置不可用'
      : requiresDynamicVideoDurations && videoDurationCapabilityStatus === 'loading'
        ? '正在读取型号和参数支持'
        : requiresDynamicVideoDurations && videoDurationCapabilityStatus === 'error'
          ? '型号能力读取失败，请刷新后重试'
          : hasVideoControls && durationOptions.length === 0
            ? '当前型号没有可用的参数组合'
            : hasVideoControls && (!durationIsSupported || !ratioIsSupported || !resolutionIsSupported)
              ? '请选择当前型号支持的参数'
              : providerConfigured
                ? 'Ctrl/Cmd Enter 生成'
                : '配置模型服务';
  const hasVisualControls = (
    hasImageControls
    || hasVideoControls
    || Boolean(styleBinding)
    || Boolean(onOpenStyleLibrary)
  );
  const showSpecControl = hasImageControls || hasVideoControls;
  const stylePrompt = styleBinding?.stylePrompt || initialToolValues?.style || '';
  const styleName = styleBinding?.styleName || '';
  const hasNodeStyle = Boolean(
    stylePrompt.trim()
    && styleBinding?.styleScope !== 'project'
    && styleBinding?.styleScope !== 'inherit',
  );
  const effectActive = Boolean(initialToolValues?.effect?.trim());
  const textStyleActive = Boolean(initialToolValues?.style?.trim());
  const effectOptions = EFFECT_OPTIONS[kind];
  const selectedEffect = String(initialToolValues?.effect || '').trim();
  const billingActionId = actionId || ({
    text: 'polish',
    image: 'gen_scene',
    video: 'gen_video',
    audio: 'gen_audio',
    shot: 'gen_shot_image',
  } as Record<ComposerKind, string>)[kind];
  const [actionCost, setActionCost] = useState<number | null>(null);
  const [actionCostLoading, setActionCostLoading] = useState(true);
  const [actionCostError, setActionCostError] = useState('');

  useEffect(() => {
    let active = true;
    setActionCost(null);
    setActionCostLoading(true);
    setActionCostError('');

    void api.listActions()
      .then((response) => {
        if (!active) return;
        const payload = response.data;
        const actions = Array.isArray(payload)
          ? payload
          : payload && typeof payload === 'object' && Array.isArray((payload as { actions?: unknown[] }).actions)
            ? (payload as { actions: unknown[] }).actions
            : [];
        const matched = actions.find((item) => {
          if (!item || typeof item !== 'object') return false;
          const record = item as Record<string, unknown>;
          return String(record.id || record.actionId || record.action_id || '') === billingActionId;
        });
        if (!matched || typeof matched !== 'object') {
          setActionCostError('费用接口未返回当前动作');
          return;
        }
        const record = matched as Record<string, unknown>;
        const rawCost = record.credits
          ?? record.creditCost
          ?? record.credit_cost
          ?? record.cost;
        const parsedCost = Number(rawCost);
        if (!Number.isFinite(parsedCost) || parsedCost < 0) {
          setActionCostError('费用接口未返回有效价格');
          return;
        }
        setActionCost(parsedCost);
      })
      .catch((error) => {
        if (active) {
          setActionCostError(error instanceof Error ? error.message : '费用接口请求失败');
        }
      })
      .finally(() => {
        if (active) setActionCostLoading(false);
      });

    return () => {
      active = false;
    };
  }, [billingActionId]);

  useEffect(() => {
    setPrompt((current) => current === initialPrompt ? current : initialPrompt);
  }, [initialPrompt]);

  useEffect(() => {
    const nextModel = resolveInitialModel();
    const initialModelChanged = previousInitialModelRef.current !== initialModel;
    previousInitialModelRef.current = initialModel;
    setModel((current) => {
      if (initialModelChanged) return current === nextModel ? current : nextModel;
      if (!current || (selectableModelOptions.length > 0 && !selectableModelOptions.includes(current))) {
        return current === nextModel ? current : nextModel;
      }
      return current;
    });
  }, [initialModel, effectiveModelLabel, selectableModelOptions.join('|')]);

  useEffect(() => {
    const nextSpec = getDefaultSpec(kind, initialSpec || specLabel);
    setSpec((current) => current === nextSpec ? current : nextSpec);
  }, [initialSpec, kind, specLabel]);

  useEffect(() => {
    setMarked((current) => current === initialMarked ? current : initialMarked);
  }, [initialMarked]);

  useEffect(() => {
    if (!toolPopoverOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (!composerRef.current?.contains(event.target as Node)) {
        setToolPopoverOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setToolPopoverOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [toolPopoverOpen]);

  useEffect(() => {
    if (!nodeId || !lastJobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let appliedTerminalJob = false;

    const applyResult = (
      job: NonNullable<Awaited<ReturnType<typeof api.getActionJob>>['data']>,
    ) => {
      const store = useProjectStore.getState();
      const result = job.result || {};
      const updates: Record<string, unknown> = {};

      if (typeof result.imageUrl === 'string') {
        updates.imageUrl = result.imageUrl;
        updates.src = result.imageUrl;
      }
      if (typeof result.videoUrl === 'string') {
        updates.videoUrl = result.videoUrl;
        updates.src = result.videoUrl;
      }
      if (typeof result.audioUrl === 'string') {
        updates.audioUrl = result.audioUrl;
        updates.src = result.audioUrl;
      }

      const nodeUpdates = Array.isArray(result.nodeUpdates) ? result.nodeUpdates : [];
      for (const rawUpdate of nodeUpdates) {
        if (!rawUpdate || typeof rawUpdate !== 'object') continue;
        const nodeUpdate = rawUpdate as Record<string, unknown>;
        const targetId = String(nodeUpdate.node_id ?? nodeUpdate.nodeId ?? '');
        if (targetId && targetId !== nodeId) continue;
        for (const [key, value] of Object.entries(nodeUpdate)) {
          if (key !== 'node_id' && key !== 'nodeId') updates[key] = value;
        }
      }

      if (Object.keys(updates).length > 0) {
        store.updateCanvasNodeData(nodeId, {
          ...updates,
          ...(updates.imageUrl ? { src: updates.imageUrl } : {}),
          ...(updates.videoUrl ? { src: updates.videoUrl } : {}),
          ...(updates.audioUrl ? { src: updates.audioUrl } : {}),
        });
      }

      const businessActions = Array.isArray(result.businessActions)
        ? result.businessActions
        : [];
      for (const rawAction of businessActions) {
        if (!rawAction || typeof rawAction !== 'object') continue;
        const action = rawAction as Record<string, unknown>;
        if (typeof action.action === 'string') {
          applyChatBusinessAction(
            action.action,
            action.payload && typeof action.payload === 'object'
              ? action.payload as Record<string, unknown>
              : {},
          );
        }
      }
    };

    const poll = async () => {
      if (!active) return;
      try {
        const response = isLovioaCanvasRoute()
          ? kind === 'video'
            ? await api.getCanvasVideoTask(lastJobId)
            : await api.getCanvasGenerationJob(lastJobId)
          : await api.getActionJob(lastJobId);
        if (!active || !response.data) return;
        const job = response.data;
        if (job.status === 'queued' || job.status === 'processing') {
          useProjectStore.getState().setNodeStatus(nodeId, 'generating', job.message || '生成中...');
          timer = setTimeout(() => void poll(), 2000);
          return;
        }
        if (job.status === 'failed' || job.status === 'cancelled') {
          useProjectStore.getState().setNodeStatus(nodeId, 'failed', job.error || job.message || '生成失败');
          return;
        }
        if (!appliedTerminalJob) {
          appliedTerminalJob = true;
          applyResult(job);
        }
        useProjectStore.getState().setNodeStatus(nodeId, 'completed', job.message || '生成完成');
      } catch {
        // A transient read failure should not erase the node; retry while active.
        if (active) timer = setTimeout(() => void poll(), 4000);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [kind, lastJobId, nodeId]);

  useEffect(() => {
    if (!modelMenuOpen && !specMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!composerRef.current?.contains(event.target as Node)) {
        setModelMenuOpen(false);
        setSpecMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [modelMenuOpen, specMenuOpen]);

  const openMenu = (kind: ComposerMenuKind) => {
    // Set a sensible direction immediately, then refine it after the menu
    // has rendered and its real height is available.
    setMenuPlacement(placement === 'above' ? 'below' : 'above');
    if (kind === 'model') {
      setModelMenuOpen((open) => !open);
      setSpecMenuOpen(false);
    } else {
      setSpecMenuOpen((open) => !open);
      setModelMenuOpen(false);
    }
  };

  const updateMenuPlacement = useCallback(() => {
    const kind: ComposerMenuKind | null = modelMenuOpen
      ? 'model'
      : specMenuOpen
        ? 'spec'
        : null;
    if (!kind) return;

    const anchor = kind === 'model' ? modelAnchorRef.current : specAnchorRef.current;
    const menu = kind === 'model' ? modelMenuRef.current : specMenuRef.current;
    if (!anchor || !menu) return;

    const anchorRect = anchor.getBoundingClientRect();
    const menuHeight = menu.getBoundingClientRect().height;
    const gap = 9;
    const spaceAbove = Math.max(0, anchorRect.top - gap);
    const spaceBelow = Math.max(0, window.innerHeight - anchorRect.bottom - gap);
    // If neither side can fit the full menu, keep it inside the composer
    // below the anchor and let its max-height provide the scroll area.
    const shouldPlaceAbove = menuHeight <= spaceAbove;
    const availableHeight = shouldPlaceAbove ? spaceAbove : spaceBelow;
    menu.style.maxHeight = `${Math.max(180, availableHeight)}px`;
    const isPortalMenu = composerRef.current?.classList.contains('is-portal') ?? false;
    if (isPortalMenu) {
      const menuWidth = menu.getBoundingClientRect().width;
      const left = kind === 'model'
        ? anchorRect.left
        : Math.min(
            anchorRect.right - menuWidth,
            window.innerWidth - menuWidth - 16,
          );
      const finalHeight = menu.getBoundingClientRect().height;
      const top = shouldPlaceAbove
        ? anchorRect.top - gap - finalHeight
        : anchorRect.bottom + gap;
      menu.style.position = 'fixed';
      menu.style.left = `${Math.max(16, left)}px`;
      menu.style.right = 'auto';
      menu.style.top = `${Math.max(16, Math.min(top, window.innerHeight - finalHeight - 16))}px`;
      menu.style.bottom = 'auto';
      menu.style.zIndex = '120';
    }
    setMenuPlacement(shouldPlaceAbove ? 'above' : 'below');
  }, [modelMenuOpen, specMenuOpen]);

  useLayoutEffect(() => {
    if (!modelMenuOpen && !specMenuOpen) return;

    const frame = window.requestAnimationFrame(updateMenuPlacement);
    const handleViewportChange = () => {
      window.requestAnimationFrame(updateMenuPlacement);
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [modelMenuOpen, specMenuOpen, updateMenuPlacement]);

  useLayoutEffect(() => {
    // Portal composers are positioned against their actual React Flow node
    // below. Using parentElement here would measure the whole workspace and
    // overwrite the node-aware placement during the same render.
    if (!composerVisible || shouldPortal) return;
    const updatePlacement = () => {
      const element = composerRef.current;
      const nodeRect = element?.parentElement?.getBoundingClientRect();
      const composerRect = element?.getBoundingClientRect();
      if (!nodeRect || !composerRect) return;
      const gap = 18 * Math.max(zoom, 1);
      const spaceAbove = Math.max(0, nodeRect.top - gap);
      const spaceBelow = Math.max(0, window.innerHeight - nodeRect.bottom - gap);
      const nextPlacement: ComposerPlacement = composerRect.height <= spaceAbove
        ? 'above'
        : composerRect.height <= spaceBelow
          ? 'below'
          : 'overlay';
      setPlacement((currentPlacement) =>
        currentPlacement === nextPlacement ? currentPlacement : nextPlacement,
      );
    };
    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    window.addEventListener('scroll', updatePlacement, true);
    return () => {
      window.removeEventListener('resize', updatePlacement);
      window.removeEventListener('scroll', updatePlacement, true);
    };
  }, [composerVisible, shouldPortal, zoom]);

  useLayoutEffect(() => {
    if (!shouldPortal || !portalTarget || !nodeId) {
      setPortalPosition(null);
      return;
    }

    const initialElement = composerRef.current;
    const initialNodeElement = Array.from(
      document.querySelectorAll<HTMLElement>('.react-flow__node'),
    ).find((candidate) => candidate.dataset.id === nodeId);
    const main = portalTarget.querySelector('.canvas-workspace-page__main');
    if (!initialElement || !initialNodeElement || !main) return;

    const updatePortalPosition = () => {
      const element = composerRef.current;
      const nodeElement = Array.from(
        document.querySelectorAll<HTMLElement>('.react-flow__node'),
      ).find((candidate) => candidate.dataset.id === nodeId);
      if (!element || !nodeElement) return;

      const nodeRect = nodeElement.getBoundingClientRect();
      const composerRect = element.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      const gap = 18;
      const height = composerRect.height;
      const width = composerRect.width;
      const spaceAbove = Math.max(0, nodeRect.top - gap);
      const spaceBelow = Math.max(0, window.innerHeight - nodeRect.bottom - gap);
      const nextPlacement: ComposerPlacement = height <= spaceAbove
        ? 'above'
        : height <= spaceBelow
          ? 'below'
          : 'overlay';
      const top = nextPlacement === 'above'
        ? nodeRect.top - gap - height
        : nextPlacement === 'below'
          ? nodeRect.bottom + gap
          : nodeRect.top + (nodeRect.height - height) / 2;

      let left = nodeRect.left + (nodeRect.width - width) / 2;
      const obstacles = [
        portalTarget.querySelector('.canvas-workspace-page__chat'),
        portalTarget.querySelector('.canvas-workspace-page__left-panel'),
      ]
        .filter((candidate): candidate is Element => Boolean(candidate))
        .map((candidate) => candidate.getBoundingClientRect())
        .filter((obstacle) => obstacle.width > 0 && obstacle.height > 0);

      for (const obstacle of obstacles) {
        const overlapsHorizontally = left < obstacle.right && left + width > obstacle.left;
        const overlapsVertically = top < obstacle.bottom && top + height > obstacle.top;
        if (!overlapsHorizontally || !overlapsVertically) continue;
        left = obstacle.left > mainRect.left + mainRect.width / 2
          ? obstacle.left - gap - width
          : obstacle.right + gap;
      }

      left = Math.max(mainRect.left + gap, Math.min(left, mainRect.right - width - gap));
      setPlacement((currentPlacement) =>
        currentPlacement === nextPlacement ? currentPlacement : nextPlacement,
      );
      setPortalPosition((currentPosition) => (
        currentPosition
        && Math.abs(currentPosition.left - left) < 0.5
        && Math.abs(currentPosition.top - top) < 0.5
          ? currentPosition
          : { left, top }
      ));
    };

    let positionFrame: number | null = null;
    const schedulePositionUpdate = () => {
      if (positionFrame !== null) {
        window.cancelAnimationFrame(positionFrame);
      }
      positionFrame = window.requestAnimationFrame(() => {
        positionFrame = null;
        updatePortalPosition();
      });
    };
    const handleNodeGeometryChange = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeIds?: string[] }>).detail;
      const changedNodeIds = Array.isArray(detail?.nodeIds)
        ? detail.nodeIds.map(String)
        : [];
      if (changedNodeIds.includes(nodeId)) {
        schedulePositionUpdate();
      }
    };

    const frame = window.requestAnimationFrame(updatePortalPosition);
    window.addEventListener('resize', updatePortalPosition);
    window.addEventListener('scroll', updatePortalPosition, true);
    window.addEventListener('canvas:nodeGeometryChanged', handleNodeGeometryChange);
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updatePortalPosition);
    resizeObserver?.observe(initialNodeElement);
    resizeObserver?.observe(initialElement);
    resizeObserver?.observe(portalTarget);

    return () => {
      window.cancelAnimationFrame(frame);
      if (positionFrame !== null) {
        window.cancelAnimationFrame(positionFrame);
      }
      window.removeEventListener('resize', updatePortalPosition);
      window.removeEventListener('scroll', updatePortalPosition, true);
      window.removeEventListener('canvas:nodeGeometryChanged', handleNodeGeometryChange);
      resizeObserver?.disconnect();
    };
  }, [nodeId, portalTarget, shouldPortal, viewportX, viewportY, zoom]);

  useEffect(() => {
    if (!composerVisible || !nodeId) return;
    window.dispatchEvent(new CustomEvent('canvas:composerPlacementChanged', {
      detail: { nodeId, placement },
    }));
  }, [composerVisible, nodeId, placement]);

  // Keep the lightweight job/status effects alive, but do not create the
  // large prompt editor DOM for every unselected node.
  if (!composerVisible) return null;

  const commitPrompt = () => onPromptChange?.(prompt);

  const submitPrompt = () => {
    const trimmed = prompt.trim();
    if (!trimmed || !canGenerate || isGenerating) return;
    commitPrompt();
    onSubmit(trimmed, {
      model: submittedModel,
      spec,
      marked,
      toolValues: initialToolValues ?? {},
    });
  };

  const updateSpecPart = (key: 'ratio' | 'quality' | 'resolution' | 'count' | 'duration', value: string) => {
    const nextSpec = hasVideoControls && requiresDynamicVideoDurations
      && (key === 'ratio' || key === 'resolution' || key === 'duration')
          ? reconcileVideoCapabilitySpec(
            spec,
            model,
            videoDurationCapabilities,
            videoReferenceCounts,
            { [key]: value },
          )
      : mergeComposerSpec(spec, { [key]: value });
    setSpec(nextSpec);
    onSpecChange?.(nextSpec);
  };

  const selectModel = (nextModel: string) => {
    setModel(nextModel);
    onModelChange?.(nextModel);
    if (hasVideoControls) {
      if (requiresDynamicVideoDurations) {
        const nextSpec = reconcileVideoCapabilitySpec(
          spec,
          nextModel,
          videoDurationCapabilities,
          videoReferenceCounts,
        );
        setSpec(nextSpec);
        onSpecChange?.(nextSpec);
      } else {
        const nextDurationOptions = configuredVideoDurationsForModel(nextModel);
        const currentDuration = parseComposerSpec(spec).duration || '';
        if (!nextDurationOptions.includes(currentDuration)) {
          const preferredDuration = nextDurationOptions.includes('5s')
            ? '5s'
            : nextDurationOptions[0];
          const nextSpec = mergeComposerSpec(spec, { duration: preferredDuration });
          setSpec(nextSpec);
          onSpecChange?.(nextSpec);
        }
      }
    }
    setModelMenuOpen(false);
  };

  const toggleMarked = () => {
    const next = !marked;
    setMarked(next);
    onMarkedChange?.(next);
  };

  const handleReferenceFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setReferenceUploadError('请选择图片文件作为参考素材');
      return;
    }
    if (!onReferenceChange) {
      setReferenceUploadError('当前节点不支持参考素材');
      return;
    }

    setReferenceUploading(true);
    setReferenceUploadError('');
    try {
      let url = '';
      if (isLovioaCanvasRoute()) {
        url = (await api.uploadCanvasAsset(file)).url;
      } else {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('type', 'image');
        const response = await api.uploadAsset(formData);
        if (response.code !== 0 || !response.data?.url) {
          throw new Error(response.message || '上传参考素材失败');
        }
        url = response.data.url;
      }
      onReferenceChange({ name: file.name, url });
    } catch (error) {
      setReferenceUploadError(error instanceof Error ? error.message : '上传参考素材失败');
    } finally {
      setReferenceUploading(false);
    }
  };

  const openReferencePicker = () => {
    if (referenceUploading) return;
    if (onOpenReference) {
      onOpenReference();
      return;
    }
    referenceInputRef.current?.click();
  };

  const referenceText = referenceName ? `参考 · ${referenceName}` : '参考';
  const selectEffect = (effect: string) => {
    onToolChange?.('effect', selectedEffect === effect ? '' : effect);
    setToolPopoverOpen(false);
  };
  const removeInputClip = (clipId: string) => {
    onInputClipsChange?.(inputClips.filter((clip) => clip.id !== clipId));
  };

  const composer = (
    <div
      ref={composerRef}
      className={`canvas-node-composer canvas-node-composer-${kind} ${
        composerVisible ? 'is-visible' : ''
      } ${placement === 'above' ? 'is-above' : ''} ${
        placement === 'overlay' ? 'is-overlay' : ''
      } ${shouldPortal ? 'is-portal' : ''} ${isGenerating ? 'is-generating' : ''} nodrag nopan`}
      data-node-id={nodeId || undefined}
      aria-busy={isGenerating}
      aria-hidden={!composerVisible}
      style={{
        '--canvas-node-composer-scale': shouldPortal
          ? '1'
          : String(1 / Math.max(zoom, 0.1)),
        ...(shouldPortal && portalPosition
          ? {
              left: `${portalPosition.left}px`,
              top: `${portalPosition.top}px`,
            }
          : {}),
      } as CSSProperties}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <input
        ref={referenceInputRef}
        type="file"
        accept="image/*"
        onChange={handleReferenceFileChange}
        hidden
      />
      <div className="canvas-node-composer-field">
        <div className="canvas-node-composer-topline">
          <div className="canvas-node-composer-chip-row">
            <button
              type="button"
              className={`canvas-composer-chip ${referenceName ? 'is-active' : ''}`}
              onClick={(event) => {
                event.stopPropagation();
                if (referenceName) {
                  if (onClearReference) onClearReference();
                  else onReferenceChange?.(null);
                } else {
                  openReferencePicker();
                }
              }}
              disabled={referenceUploading}
              title={referenceUploading ? '正在上传参考素材' : referenceName ? '清除当前参考' : '添加参考素材'}
            >
              {referenceUploading ? <Upload size={14} className="canvas-composer-uploading-icon" /> : referenceName ? <AtSign size={14} /> : <Plus size={14} />}
              <span>{referenceUploading ? '上传中…' : referenceText}</span>
              {referenceUrl && <span className="canvas-composer-reference-dot" />}
            </button>
            {onMarkedChange && (
              <button
                type="button"
                className={`canvas-composer-chip ${marked ? 'is-active' : ''}`}
                onClick={(event) => { event.stopPropagation(); toggleMarked(); }}
                title="标记重点"
              >
                <MapPin size={12} />
                标记
              </button>
            )}
            {hasVisualControls && onOpenStyleLibrary && (
              <div className="canvas-composer-style-control">
                <button
                  type="button"
                  className={`canvas-composer-chip ${hasNodeStyle || projectStyle ? 'is-active' : ''}`}
                  onClick={(event) => { event.stopPropagation(); onOpenStyleLibrary(); }}
                  aria-label={hasNodeStyle ? `节点风格 ${styleName || '已设置'}` : '节点风格'}
                  title={hasNodeStyle ? `当前节点使用「${styleName || '自定义风格'}」` : projectStyle ? `跟随项目风格「${projectStyle.name}」` : '为当前节点设置单独风格'}
                >
                  <Palette size={12} />
                  <span>
                    {hasNodeStyle
                      ? `风格 · ${styleName || '节点专属'}`
                      : projectStyle
                        ? '风格 · 跟随项目'
                        : '风格'}
                  </span>
                </button>
                {hasNodeStyle && onClearStyle && (
                  <button
                    type="button"
                    className="canvas-composer-style-clear"
                    onClick={(event) => {
                      event.stopPropagation();
                      onClearStyle();
                    }}
                    aria-label="恢复项目风格"
                    title="恢复项目风格"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
            {hasVideoControls && onOpenRoleLibrary && (
              <button
                type="button"
                className="canvas-composer-chip"
                onClick={(event) => { event.stopPropagation(); onOpenRoleLibrary(); }}
              >
                <UsersRound size={12} />
                角色库
              </button>
            )}
            {hasVideoControls && (
              <button
                type="button"
                className={`canvas-composer-chip ${initialToolValues?.camera ? 'is-active' : ''}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onToolChange?.('camera', initialToolValues?.camera ? '' : '跟镜头');
                }}
              >
                <Camera size={12} />
                运镜
              </button>
            )}
            {kind === 'image' && onUpload && (
              <button
                type="button"
                className="canvas-composer-chip"
                onClick={(event) => { event.stopPropagation(); onUpload(); }}
              >
                <Upload size={12} />
                上传
              </button>
            )}
          </div>
        </div>
        {referenceUploadError && (
          <div className="canvas-composer-upload-error" role="status">
            {referenceUploadError}
          </div>
        )}

        {inputClips.length > 0 && (
          <div className="canvas-node-composer-input-clips" aria-label="上游引用">
            {inputClips.map((clip) => {
              const previewUrl = clip.kind === 'image' || clip.kind === 'shot'
                ? clip.thumbnailUrl || clip.url
                : clip.thumbnailUrl;
              return (
                <div
                  className={`canvas-composer-input-clip is-${clip.kind}`}
                  key={clip.id}
                  title={clip.text ? `${clip.label} · ${clip.text}` : clip.label}
                >
                  <div className="canvas-composer-input-clip-preview">
                    {previewUrl ? (
                      <img src={previewUrl} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <InputClipIcon kind={clip.kind} />
                    )}
                  </div>
                  <div className="canvas-composer-input-clip-copy">
                    <strong>{clip.label}</strong>
                    <span>{INPUT_CLIP_KIND_LABELS[clip.kind]}{clip.text ? ` · ${clip.text}` : ''}</span>
                  </div>
                  {onInputClipsChange && (
                    <button
                      type="button"
                      className="canvas-composer-input-clip-remove"
                      aria-label={`移除引用 ${clip.label}`}
                      title="移除引用"
                      onClick={(event) => {
                        event.stopPropagation();
                        removeInputClip(clip.id);
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <MentionInput
          className="canvas-node-composer-input"
          mode="editor"
          value={prompt}
          onChange={(nextPrompt) => setPrompt(nextPrompt)}
          onBlur={commitPrompt}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              submitPrompt();
            }
          }}
          placeholder={placeholder}
          aria-label="节点提示词"
          disabled={isGenerating}
          references={mentionReferences}
          referenceAssets={referenceAssets}
        />

        <div className="canvas-node-composer-bottom">
          <div className="canvas-node-composer-selectors">
            {selectableModelOptions.length > 0 ? (
              <div ref={modelAnchorRef} className="canvas-composer-menu-anchor">
                <button
                  type="button"
                  className="canvas-composer-select"
                  onClick={(event) => {
                    event.stopPropagation();
                    openMenu('model');
                  }}
                  aria-expanded={modelMenuOpen}
                >
                  <Wand2 size={14} />
                  <span className="canvas-composer-model-label">
                    {isDoubaoVideoModel(model) && (
                      <Star className="canvas-composer-model-source" size={12} fill="currentColor" aria-hidden="true" />
                    )}
                    {providerModelLabel}
                  </span>
                  <ChevronDown size={12} />
                </button>
                {modelMenuOpen && (
                  <div
                    ref={modelMenuRef}
                    className={`canvas-composer-model-menu ${
                      menuPlacement === 'below' ? 'is-below' : 'is-above'
                    }`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {selectableModelOptions.map((option) => (
                      <button
                        type="button"
                        key={option}
                        className={option === model ? 'is-active' : ''}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          selectModel(option);
                        }}
                      >
                        <span className="canvas-composer-model-label">
                          {isDoubaoVideoModel(option) && (
                            <Star className="canvas-composer-model-source" size={12} fill="currentColor" aria-hidden="true" />
                          )}
                          {modelOptionLabel(option)}
                        </span>
                        {option === model && <span className="canvas-composer-check">✓</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="canvas-composer-select" aria-label="模型配置状态">
                <Wand2 size={14} />
                <span>
                  {providerSlot && providerConfigStatus === 'loading'
                    ? '加载模型配置中'
                    : providerSlot && providerConfigStatus === 'error'
                      ? (providerConfigError || '模型配置不可用')
                      : providerConfigured
                        ? '平台默认模型'
                        : '未配置模型'}
                </span>
              </div>
            )}
            {showSpecControl && spec && (
              <>
                <span className="canvas-composer-divider" />
                <div ref={specAnchorRef} className="canvas-composer-menu-anchor">
                  <button
                    type="button"
                    className="canvas-composer-select canvas-composer-spec-select"
                    onClick={(event) => {
                      event.stopPropagation();
                      openMenu('spec');
                    }}
                    aria-expanded={specMenuOpen}
                  >
                    <span className="canvas-composer-ratio-glyph">{ratioGlyph(selectedRatio)}</span>
                    <span>{spec}</span>
                    <ChevronDown size={12} />
                  </button>
                  {specMenuOpen && (
                    <div
                      ref={specMenuRef}
                      className={`canvas-composer-spec-menu ${
                        menuPlacement === 'below' ? 'is-below' : 'is-above'
                      }`}
                    >
                      {hasImageControls && (
                        <div className="canvas-composer-spec-section">
                          <div className="canvas-composer-spec-label">画质</div>
                          <div className="canvas-composer-spec-grid canvas-composer-spec-grid-3">
                            {QUALITY_OPTIONS.map((option) => (
                              <button
                                type="button"
                                key={option}
                                className={selectedOptions.quality === option ? 'is-active' : ''}
                                onClick={() => updateSpecPart('quality', option)}
                              >
                                {option}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {(hasImageControls || hasVideoControls) && (
                        <div className="canvas-composer-spec-section">
                          <div className="canvas-composer-spec-label">比例</div>
                          <div className="canvas-composer-ratio-grid">
                            {ratioOptions.map((option) => (
                              <button
                                type="button"
                                key={option}
                                className={selectedRatio === option ? 'is-active' : ''}
                                onClick={() => updateSpecPart('ratio', option)}
                              >
                                <span className="canvas-composer-ratio-icon">{ratioGlyph(option)}</span>
                                <span>{option}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="canvas-composer-spec-section">
                        <div className="canvas-composer-spec-label">{hasVideoControls ? '清晰度' : '分辨率'}</div>
                        <div className="canvas-composer-spec-grid canvas-composer-spec-grid-3">
                          {resolutionOptions.map((option) => (
                            <button
                              type="button"
                              key={option}
                                className={selectedOptions.resolution?.toLowerCase() === option.toLowerCase() ? 'is-active' : ''}
                              onClick={() => updateSpecPart('resolution', option)}
                            >
                              {option}
                            </button>
                          ))}
                        </div>
                      </div>
                      {hasVideoControls && (
                        <div className="canvas-composer-spec-section">
                          <div className="canvas-composer-spec-label">时长</div>
                          <div className="canvas-composer-spec-grid canvas-composer-spec-grid-3">
                            {durationOptions.map((option) => (
                              <button
                                type="button"
                                key={option}
                                className={selectedOptions.duration === option ? 'is-active' : ''}
                                onClick={() => updateSpecPart('duration', option)}
                              >
                                {option}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="canvas-composer-spec-section canvas-composer-spec-section-last">
                        <div className="canvas-composer-spec-label">生成数量</div>
                        <div className="canvas-composer-spec-grid canvas-composer-spec-grid-3">
                          {COUNT_OPTIONS.map((option) => (
                            <button
                              type="button"
                              key={option}
                              className={selectedOptions.count === option ? 'is-active' : ''}
                              onClick={() => updateSpecPart('count', option)}
                            >
                              {option}{hasVideoControls ? '个' : '张'}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="canvas-node-composer-actions">
            {nodeId && (
              <button
                type="button"
                className="canvas-composer-icon-button canvas-composer-actions-button"
                onClick={(event) => {
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  window.dispatchEvent(new CustomEvent('canvas:openNodeActions', {
                    detail: {
                      nodeId,
                      screenPos: {
                        x: rect.left + rect.width / 2,
                        y: rect.bottom,
                      },
                    },
                  }));
                }}
                aria-label="更多节点操作"
                title="更多节点操作"
              >
                <MoreHorizontal size={14} />
              </button>
            )}
            {kind !== 'text' && (
              <>
                <button
                  type="button"
                  className={`canvas-composer-icon-button ${effectActive || toolPopoverOpen ? 'is-active' : ''}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setToolPopoverOpen((open) => !open);
                  }}
                  aria-label="打开效果选择"
                  aria-expanded={toolPopoverOpen}
                  title={selectedEffect ? `当前效果：${selectedEffect}` : '选择效果'}
                >
                  {kind === 'video' ? <SlidersHorizontal size={14} /> : <ImageIcon size={15} />}
                </button>
                {toolPopoverOpen && (
                  <div
                    className="canvas-composer-tool-popover"
                    role="dialog"
                    aria-label="效果选择"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="canvas-composer-tool-title">
                      <span>选择效果</span>
                      <small>{selectedEffect || '未选择'}</small>
                    </div>
                    <div className="canvas-composer-tool-options">
                      {effectOptions.map((effect) => (
                        <button
                          key={effect}
                          type="button"
                          className={selectedEffect === effect ? 'is-active' : ''}
                          aria-pressed={selectedEffect === effect}
                          onClick={() => selectEffect(effect)}
                        >
                          {effect}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            {kind === 'text' && (
              <button
                type="button"
                className={`canvas-composer-icon-button ${textStyleActive ? 'is-active' : ''}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onToolChange?.('style', textStyleActive ? '' : '中文');
                }}
                aria-label={textStyleActive ? '关闭中文语言风格' : '开启中文语言风格'}
                title={textStyleActive ? '关闭中文语言风格' : '语言与风格'}
              >
                <Languages size={14} />
              </button>
            )}
            <span
              className="canvas-composer-cost"
              title={
                actionCostLoading
                  ? '正在读取费用'
                  : actionCostError
                    ? actionCostError
                    : `预计消耗 ${actionCost} 积分`
              }
            >
              <StudioLensIcon size={13} />
              {actionCostLoading ? '…' : actionCostError ? '--' : actionCost}
            </span>
            {isGenerating && onCancel ? (
              <button
                type="button"
                className="canvas-node-composer-send"
                aria-label="取消生成"
                onClick={(event) => {
                  event.stopPropagation();
                  onCancel();
                }}
                title="取消生成"
              >
                <X size={14} />
              </button>
            ) : (
              <button
                type="button"
                className={`canvas-node-composer-send ${canGenerate && !isGenerating ? '' : 'is-disabled'}`}
                disabled={!canGenerate || isGenerating}
                aria-label={isGenerating ? '生成中' : '提交节点提示词'}
                onClick={(event) => {
                  event.stopPropagation();
                  submitPrompt();
                }}
                title={
                  isGenerating
                    ? '生成中'
                    : !prompt.trim()
                      ? '请先输入提示词'
                      : providerConfigured
                        ? '提交提示词'
                        : '配置模型服务'
                }
              >
                <Send size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="canvas-node-composer-hint">
        {composerHint}
      </div>
    </div>
  );

  return shouldPortal && portalTarget
    ? createPortal(composer, portalTarget)
    : composer;
}

export default NodeComposer;
