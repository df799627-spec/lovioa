import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Check,
  ChevronDown,
  Coins,
  Clock3,
  Command,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  FilePlus2,
  Film,
  Frame,
  BookOpen,
  Image,
  ImagePlus,
  ListTodo,
  Lock,
  LogOut,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  Pause,
  Paperclip,
  Palette,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Save,
  Search,
  Scissors,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Star,
  Sparkles,
  Sun,
  Square,
  Terminal,
  Trash2,
  Unlock,
  UserRound,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react';
import SEO from '../../components/SEO/SEO';
import MarkdownMessage from '../../components/MarkdownMessage/MarkdownMessage';
import { useApp } from '../../context/AppContext';
import { useTheme } from '../../context/ThemeContext';
import i18n from '../../i18n';
import { api } from '../../services/api';
import {
  DEFAULT_IMAGE_MODEL,
  getImageModelConfig,
  VISIBLE_IMAGE_MODEL_OPTIONS,
} from '../../config/imageModels';
import {
  DEFAULT_VIDEO_MODEL,
  isDoubaoVideoModel,
  isVideoModel,
  VIDEO_MODEL_OPTIONS,
} from '../../config/videoModels';
import { DEFAULT_AGENT_ID } from '../../config/agents';
import {
  WORKSPACE_AGENT_OUTPUTS_STORAGE_KEY,
  WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY,
  buildShotVideoPrompt,
  collectAgentStoryboardShots,
  collectAgentReferenceAssets,
  collectAgentVideoOutputs,
  getAgentSteps,
  isMissingVideoSource,
  mergeReferenceAssets,
  readStoredArray,
  sanitizeStoredWorkspaceValue,
  sanitizeVideoDisplayText,
} from '../../utils/agentArtifacts';
import {
  extractReferenceMentionTokens,
  formatReferenceMentionsForDisplay,
} from '../../utils/mentionTokens';
import {
  buildStoryboardTailFrameBinding,
  ensureStoryboardTailFrameMention,
  getStoryboardContinuityContext,
  getStoryboardContinuityMode,
  getStoryboardTailFrameAlias,
  removeStoryboardTailFrameMention,
} from '../../utils/storyboardContinuity';
import MentionEditor from '../../components/MentionEditor/MentionEditor';
import MentionInput from '../../components/MentionInput/MentionInput';
import MentionMenu, {
  buildMentionReferences,
  filterMentionReferences,
  getMentionCategories,
  getMentionTrigger,
} from '../../huixing/components/chat/MentionMenu';
import WorkflowNav from '../../components/WorkflowNav/WorkflowNav';
import { syncWorkspaceAgentToCanvas } from '../../huixing/lib/workspaceCanvasBridge';
import './Workspace.css';

const SHOTS_STORAGE_KEY = 'lovioa_workspace_shots';
const IMAGES_STORAGE_KEY = 'lovioa_workspace_images';
const REFERENCE_ASSETS_STORAGE_KEY = WORKSPACE_REFERENCE_ASSETS_STORAGE_KEY;

function normalizeWorkspaceModelKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s._·-]+/g, '');
}

function canonicalWorkspaceModelId(value) {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  const normalized = normalizeWorkspaceModelKey(candidate);
  const option = [...VIDEO_MODEL_OPTIONS, ...VISIBLE_IMAGE_MODEL_OPTIONS].find(item => (
    [item.value, item.label, item.displayName, item.shortLabel, ...(item.legacyLabels || [])]
      .filter(Boolean)
      .some(alias => normalizeWorkspaceModelKey(alias) === normalized)
  ));
  return option?.value || candidate;
}
const HIDDEN_IMAGES_STORAGE_KEY = 'lovioa_workspace_hidden_images';
const HIDDEN_IMAGE_IDS_STORAGE_KEY = 'lovioa_workspace_hidden_image_ids';
const VIDEOS_STORAGE_KEY = 'lovioa_workspace_videos';
const CONVERSATIONS_STORAGE_KEY = 'lovioa_workspace_conversations';
const WORKSPACE_STATE_STORAGE_KEY = 'lovioa_workspace_state';
const WORKSPACE_SETTINGS_STORAGE_KEY = 'lovioa_workspace_settings';
const IMAGE_PAGE_SIZE = 48;
const DEFAULT_WORKSPACE_ASPECT_RATIO = '16:9';
const OPENAI_ASPECT_RATIOS = ['1:1', '16:9', '9:16'];
const OPENAI_IMAGE_SIZES_BY_ASPECT_RATIO = {
  '1:1': '1024x1024',
  '16:9': '1792x1024',
  '9:16': '1024x1792',
};
const PLACEHOLDER_SHOT_TITLES = [
  '雨夜追凶女记者',
  '旧王朝的无名剑客',
  '失控实验室少女',
];
const DEFAULT_WORKSPACE_SETTINGS = {
  compactLayout: false,
  autoScrollChat: true,
  carryPreviousTailFrame: true,
};

function captureVideoPoster(source) {
  return new Promise((resolve, reject) => {
    const isBlobSource = typeof Blob !== 'undefined' && source instanceof Blob;
    const objectUrl = isBlobSource ? URL.createObjectURL(source) : '';
    const url = objectUrl || String(source || '').trim();
    if (!url || typeof document === 'undefined') {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('video source is empty'));
      return;
    }

    const video = document.createElement('video');
    let settled = false;
    let timeoutId = null;

    const cleanup = () => {
      if (timeoutId) window.clearTimeout(timeoutId);
      video.removeAttribute('src');
      video.load();
      video.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error instanceof Error ? error : new Error('video poster capture failed'));
    };

    const capture = () => {
      if (settled || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      try {
        const maxWidth = 640;
        const scale = Math.min(1, maxWidth / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('video poster canvas unavailable');
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const poster = canvas.toDataURL('image/jpeg', 0.82);
        settled = true;
        cleanup();
        resolve(poster);
      } catch (error) {
        fail(error);
      }
    };

    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    if (!isBlobSource && (/^(https?:)?\/\//i.test(url) || url.startsWith('/'))) {
      video.crossOrigin = 'anonymous';
    }
    video.addEventListener('error', () => {
      fail(new Error(`video poster source failed: ${url}`));
    }, { once: true });
    video.addEventListener('loadedmetadata', () => {
      const duration = Number(video.duration);
      const seekTime = Number.isFinite(duration) && duration > 0
        ? Math.min(Math.max(duration * 0.08, 0.05), 1)
        : 0;
      if (seekTime > 0) {
        video.addEventListener('seeked', capture, { once: true });
        video.currentTime = seekTime;
      } else {
        capture();
      }
    }, { once: true });
    video.addEventListener('loadeddata', capture, { once: true });
    timeoutId = window.setTimeout(() => {
      fail(new Error('video poster capture timed out'));
    }, 8000);
    video.src = url;
    video.load();
  });
}

function createUnknownVideoCapabilities(reasonCode = 'capability_unavailable') {
  const models = VIDEO_MODEL_OPTIONS.map(option => {
    const resolutions = Array.isArray(option.resolutions) ? option.resolutions : [];
    const aspectRatios = Array.isArray(option.aspectRatios) ? option.aspectRatios : [];
    const durations = Array.isArray(option.durations) ? option.durations : [];
    const fallbackProvider = `unknown_${option.value}`;
    const providerDurations = { [fallbackProvider]: durations };
    const combinations = resolutions.flatMap(resolution => aspectRatios.map(aspectRatio => ({
      resolution,
      aspectRatio,
      durations,
      providers: [fallbackProvider],
      providerDurations,
    })));
    const durationsByResolution = Object.fromEntries(
      resolutions.map(resolution => [resolution, durations]),
    );
    const durationsByResolutionAndAspectRatio = Object.fromEntries(
      resolutions.map(resolution => [
        resolution,
        Object.fromEntries(aspectRatios.map(aspectRatio => [aspectRatio, durations])),
      ]),
    );

    return {
      ...option,
      // Only an explicit false disables a model. Missing live data means
      // routing is unknown and the backend must decide at submit time.
      availabilityReasonCode: reasonCode,
      combinations,
      durations,
      durationsByResolution,
      durationsByResolutionAndAspectRatio,
      resolutions,
      aspectRatios,
      // This is only a UI capability envelope. The server never receives
      // this provider ID and still resolves real providers at submit time.
      providers: [{
        provider: fallbackProvider,
        resolutions,
        aspectRatios,
        durations,
        maxReferenceImages: option.maxReferenceImages ?? null,
        maxReferenceVideos: null,
        maxReferenceAudios: null,
        maxReferenceTotal: null,
        referenceVideoRequiresImage: false,
        referenceAudioRequiresImage: false,
        supportsReferenceImages: true,
        supportsReferenceVideos: true,
        supportsReferenceAudio: true,
      }],
    };
  });

  return {
    model: DEFAULT_VIDEO_MODEL,
    defaultModel: DEFAULT_VIDEO_MODEL,
    durations: VIDEO_MODEL_OPTIONS[0]?.durations || [],
    models,
  };
}

function mergeVideoCapabilities(capabilities) {
  const runtimeModels = Array.isArray(capabilities?.models)
    ? capabilities.models.filter(option => option?.value)
    : [];
  const runtimeByValue = new Map(runtimeModels.map(option => [option.value, option]));
  const staticValues = new Set(VIDEO_MODEL_OPTIONS.map(option => option.value));
  const models = VIDEO_MODEL_OPTIONS.map(option => {
    const runtimeModel = runtimeByValue.get(option.value);
    return {
      ...option,
      ...(runtimeModel || {}),
      available: runtimeModel ? runtimeModel.available !== false : false,
      ...(runtimeModel ? {} : {
        availabilityReasonCode: 'not_reported',
      }),
    };
  });

  runtimeModels.forEach(option => {
    if (!staticValues.has(option.value)) models.push(option);
  });

  return {
    ...capabilities,
    models,
  };
}

function normalizeWorkspaceSettings(value) {
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    ...DEFAULT_WORKSPACE_SETTINGS,
    compactLayout: stored.compactLayout === true,
    autoScrollChat: stored.autoScrollChat !== false,
    carryPreviousTailFrame: stored.carryPreviousTailFrame !== false,
  };
}

function getWorkspaceStateStorageKey(userId) {
  return `${WORKSPACE_STATE_STORAGE_KEY}:${String(userId || 'anonymous')}`;
}

function normalizeWorkspaceState(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    hiddenImageKeys: Array.isArray(source.hiddenImageKeys) ? source.hiddenImageKeys : [],
    hiddenImageIds: Array.isArray(source.hiddenImageIds) ? source.hiddenImageIds : [],
    settings: normalizeWorkspaceSettings(source.settings),
    activeConversationId: String(source.activeConversationId || ''),
    version: Number.isInteger(Number(source.version)) ? Number(source.version) : 0,
    createdAt: source.createdAt || null,
    updatedAt: source.updatedAt || null,
  };
}

function readWorkspaceStateCache(userId) {
  try {
    const stored = JSON.parse(localStorage.getItem(getWorkspaceStateStorageKey(userId)) || '{}');
    const legacySettings = JSON.parse(localStorage.getItem(WORKSPACE_SETTINGS_STORAGE_KEY) || '{}');
    return normalizeWorkspaceState({
      hiddenImageKeys: Array.isArray(stored.hiddenImageKeys) ? stored.hiddenImageKeys : readArray(HIDDEN_IMAGES_STORAGE_KEY),
      hiddenImageIds: Array.isArray(stored.hiddenImageIds) ? stored.hiddenImageIds : readArray(HIDDEN_IMAGE_IDS_STORAGE_KEY),
      settings: normalizeWorkspaceSettings(stored.settings || legacySettings),
      activeConversationId: String(stored.activeConversationId || ''),
      version: Number.isInteger(Number(stored.version)) ? Number(stored.version) : 0,
    });
  } catch {
    return normalizeWorkspaceState({
      hiddenImageKeys: [],
      hiddenImageIds: [],
      settings: { ...DEFAULT_WORKSPACE_SETTINGS },
      activeConversationId: '',
      version: 0,
    });
  }
}

function saveWorkspaceStateCache(userId, state) {
  try {
    localStorage.setItem(getWorkspaceStateStorageKey(userId), JSON.stringify({
      hiddenImageKeys: Array.isArray(state?.hiddenImageKeys) ? state.hiddenImageKeys : [],
      hiddenImageIds: Array.isArray(state?.hiddenImageIds) ? state.hiddenImageIds : [],
      settings: normalizeWorkspaceSettings(state?.settings),
      activeConversationId: String(state?.activeConversationId || ''),
      version: Number.isInteger(Number(state?.version)) ? Number(state.version) : 0,
    }));
    return true;
  } catch {
    return false;
  }
}

function getCachedUserId() {
  try {
    const user = JSON.parse(localStorage.getItem('pf_user') || 'null');
    return String(user?.id || 'anonymous');
  } catch {
    return 'anonymous';
  }
}

function readWorkspaceSettings(userId = getCachedUserId()) {
  return readWorkspaceStateCache(userId).settings;
}

function getWorkspaceImageSize(modelConfig, aspectRatio) {
  if (modelConfig.family === 'gemini') return '1024x1024';
  return OPENAI_IMAGE_SIZES_BY_ASPECT_RATIO[aspectRatio] || '1024x1024';
}

function readArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function createConversation(workspace = null) {
  const now = new Date().toISOString();
  return {
    id: `conversation-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: i18n.t('workspace.conversation.new'),
    messages: [],
    workspace: workspace ? buildConversationWorkspace(workspace) : null,
    createdAt: now,
    updatedAt: now,
    version: 0,
  };
}

function getConversationStorageKey(userId) {
  return `${CONVERSATIONS_STORAGE_KEY}:${String(userId || 'anonymous')}`;
}

function withWorkspaceTimeout(promise, timeoutMs, message) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const error = new Error(message);
      error.code = 'WORKSPACE_LOAD_TIMEOUT';
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) window.clearTimeout(timer);
  });
}

function normalizeStoredMessages(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter(message => message && (message.role === 'user' || message.role === 'assistant'))
    .map(message => sanitizeStoredWorkspaceValue(message))
    .map(message => {
      const normalizedEvents = Array.isArray(message.runEvents)
        ? message.runEvents
          .slice(-160)
          .map((event, index) => normalizeAgentRunEvent(event, index))
          .filter(Boolean)
        : null;
      const text = String(message.text || '').trim();
      const legacyInterrupted = message.status === 'failed'
        && (
          text === '页面刷新时这条任务被中断，请重新发送。'
          || text === 'This task was interrupted when the page refreshed. Please send it again.'
        );
      const transientAgentStatus = message.role === 'assistant'
        && ['running', 'loading', 'pending', 'queued', 'thinking', 'streaming']
          .includes(String(message.status || '').trim().toLowerCase());
      const storedEndedAt = message.endedAt === null || message.endedAt === undefined
        ? NaN
        : Number(message.endedAt);
      const nextMessage = normalizedEvents
        ? { ...message, runEvents: normalizedEvents }
        : message;
      return transientAgentStatus || legacyInterrupted
        ? {
          ...nextMessage,
          status: 'interrupted',
          interrupted: true,
          resumable: Boolean(nextMessage.runId),
          endedAt: Number.isFinite(storedEndedAt)
            ? storedEndedAt
            : Date.now(),
        }
        : nextMessage;
    });
}

function readConversations(userId) {
  try {
    const raw = JSON.parse(localStorage.getItem(getConversationStorageKey(userId)) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(conversation => conversation?.id)
      .map(conversation => ({
        ...conversation,
        title: String(conversation.title || i18n.t('workspace.conversation.new')).trim() || i18n.t('workspace.conversation.new'),
        messages: normalizeStoredMessages(conversation.messages),
        workspace: normalizeConversationWorkspace(conversation.workspace),
        createdAt: conversation.createdAt || new Date().toISOString(),
        updatedAt: conversation.updatedAt || conversation.createdAt || new Date().toISOString(),
        version: Number.isInteger(Number(conversation.version)) ? Number(conversation.version) : 0,
      }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  } catch {
    return [];
  }
}

function normalizeRemoteConversations(conversations) {
  return (Array.isArray(conversations) ? conversations : [])
    .filter(conversation => conversation?.id)
    .map(conversation => ({
      ...conversation,
      title: String(conversation.title || i18n.t('workspace.conversation.new')).trim() || i18n.t('workspace.conversation.new'),
      messages: normalizeStoredMessages(conversation.messages),
      workspace: normalizeConversationWorkspace(conversation.workspace),
      createdAt: conversation.createdAt || new Date().toISOString(),
      updatedAt: conversation.updatedAt || conversation.createdAt || new Date().toISOString(),
      version: Number.isInteger(Number(conversation.version)) ? Number(conversation.version) : 0,
    }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function mergeConversationSnapshots(remoteConversations, localConversations, forcedLocalIds = new Set()) {
  const localById = new Map(
    (Array.isArray(localConversations) ? localConversations : [])
      .filter(conversation => conversation?.id)
      .map(conversation => [conversation.id, conversation]),
  );
  const localWins = new Set();
  const merged = (Array.isArray(remoteConversations) ? remoteConversations : []).map(remote => {
    const local = localById.get(remote.id);
    if (!local) return remote;
    if (forcedLocalIds.has(local.id)) {
      localWins.add(local.id);
      return local;
    }
    const localTime = Date.parse(local.updatedAt || '');
    const remoteTime = Date.parse(remote.updatedAt || '');
    const localIsNewer = Number.isFinite(localTime)
      && (!Number.isFinite(remoteTime) || localTime > remoteTime);
    const sameTimestampWithNewerContent = localTime === remoteTime
      && Number(local.version || 0) >= Number(remote.version || 0)
      && conversationContentFingerprint(local) !== conversationContentFingerprint(remote);
    if (localIsNewer || sameTimestampWithNewerContent) {
      localWins.add(local.id);
      return local;
    }
    return remote;
  });
  return {
    conversations: merged,
    localWins,
  };
}

function saveConversationCache(userId, conversations) {
  try {
    localStorage.setItem(getConversationStorageKey(userId), JSON.stringify(conversations.slice(0, 200)));
    return true;
  } catch {
    return false;
  }
}

function getConversationTitle(messages, fallback = i18n.t('workspace.conversation.new')) {
  const firstUserMessage = messages.find(message => message.role === 'user' && String(message.text || '').trim());
  return firstUserMessage
    ? String(firstUserMessage.text).trim().slice(0, 32)
    : fallback;
}

// 运行中的 assistant 消息也要保存：刷新后要能还原最近一步，而不是伪装成失败。
function canonicalMessagesForSave(messages) {
  return (Array.isArray(messages) ? messages : []).map(message => ({ ...message }));
}

function conversationMessagesEqual(left, right) {
  try {
    return stableSerialize(canonicalMessagesForSave(left || []))
      === stableSerialize(canonicalMessagesForSave(right || []));
  } catch {
    return false;
  }
}

function stableSerialize(value) {
  if (Array.isArray(value)) {
    return `[${value.map(item => stableSerialize(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => (
      `${JSON.stringify(key)}:${stableSerialize(value[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

function conversationWorkspaceEqual(left, right) {
  try {
    return stableSerialize(normalizeConversationWorkspace(left))
      === stableSerialize(normalizeConversationWorkspace(right));
  } catch {
    return false;
  }
}

function conversationContentFingerprint(conversation) {
  return stableSerialize({
    title: conversation?.title || '',
    messages: canonicalMessagesForSave(conversation?.messages || []),
    workspace: normalizeConversationWorkspace(conversation?.workspace),
  });
}

// 工作区快照里的瞬态字段：视频/图片任务“生成中”的占位状态。这些字段每几秒被
// 轮询改一次，不参与“是否需要保存”的判断，否则任务运行期间会高频全量写库。
// 保留字段：id/type/shotId/title/label/model/duration/prompt/createdAt/videoJobId ——
// 这些在任务创建时就定了，是持久信息；瞬态的 meta/src/pending/status/error 去掉。
// 注：src 在任务完成时才写入，完成后 status 也不再是瞬态值，完成态会正常触发保存。
function stripTransientWorkspace(value) {
  const normalized = normalizeConversationWorkspace(value);
  return {
    ...normalized,
    agentOutputs: normalized.agentOutputs.map(output => (
      output?.type === 'video'
        && output.videoJobId
        && isMissingVideoSource(output.src)
        && output.status !== 'failed'
        ? {
          ...output,
          meta: '',
          pending: false,
          status: '',
          error: '',
        }
        : output
    )),
  };
}

// 对话级工作区资产快照：每个对话独享一套分镜/参考资产/图片/视频。
function mergeStoryboardShotLists(...lists) {
  const merged = new Map();
  lists.flatMap(list => (Array.isArray(list) ? list : [])).forEach(shot => {
    if (!shot || typeof shot !== 'object') return;
    const id = String(shot.id || '').trim();
    if (!id) return;
    if (!merged.has(id)) merged.set(id, shot);
  });
  return [...merged.values()];
}

function normalizeConversationWorkspace(value) {
  const source = sanitizeStoredWorkspaceValue(value);
  const workspace = source && typeof source === 'object' && !Array.isArray(source) ? source : {};
  const agentOutputs = Array.isArray(workspace.agentOutputs)
    ? workspace.agentOutputs.map(output => {
      if (output?.type !== 'video') return output;
      const missingSource = isMissingVideoSource(output.src);
      return {
        ...output,
        src: missingSource ? '' : output.src,
        pending: missingSource && output.videoJobId && output.status !== 'failed'
          ? true
          : output.pending,
        status: missingSource && output.videoJobId && output.status === 'completed'
          ? 'queued'
          : output.status,
        title: sanitizeVideoDisplayText(output.title),
        label: sanitizeVideoDisplayText(output.label),
        meta: sanitizeVideoDisplayText(output.meta),
        error: sanitizeVideoDisplayText(output.error),
      };
    })
    : [];
  const shots = mergeStoryboardShotLists(workspace.shots)
    .map((shot, index) => ({
      ...shot,
      scene: String(index + 1).padStart(2, '0'),
    }));
  return {
    shots,
    referenceAssets: Array.isArray(workspace.referenceAssets) ? workspace.referenceAssets : [],
    agentOutputs,
    images: Array.isArray(workspace.images) ? workspace.images : [],
    videos: Array.isArray(workspace.videos) ? workspace.videos : [],
    files: Array.isArray(workspace.files) ? workspace.files : [],
    agentFileIds: Array.isArray(workspace.agentFileIds) ? workspace.agentFileIds : [],
    videoStudio: workspace.videoStudio && typeof workspace.videoStudio === 'object'
      ? workspace.videoStudio
      : null,
  };
}

function buildConversationWorkspace({
  storyboardShots: shots,
  referenceAssets,
  agentOutputs,
  uploadedImages: images,
  uploadedVideos: videos,
  uploadedFiles: files,
  agentFileIds,
  videoStudio = null,
}) {
  const generatedVideos = (Array.isArray(agentOutputs) ? agentOutputs : [])
    .filter(output => output?.type === 'video' && !isMissingVideoSource(output.src))
    .map(output => ({
      id: output.id,
      title: output.title || output.label || 'Agent 视频',
      meta: output.meta || '',
      src: output.src,
      ...(output.poster ? { poster: output.poster } : {}),
      ...(output.thumbnail ? { thumbnail: output.thumbnail } : {}),
      ...(output.thumbnailUrl ? { thumbnailUrl: output.thumbnailUrl } : {}),
      shotId: output.shotId || '',
      storyboardId: output.storyboardId || '',
      videoJobId: output.videoJobId || '',
      model: output.model || '',
      duration: output.duration || '',
      prompt: output.prompt || '',
      createdAt: output.createdAt,
    }));
  return normalizeConversationWorkspace({
    shots,
    referenceAssets,
    agentOutputs,
    images,
    videos: [...(Array.isArray(videos) ? videos : []), ...generatedVideos],
    files,
    agentFileIds,
    videoStudio,
  });
}

// 旧版本数据存在全局 localStorage，读取一次作为迁移种子，避免用户升级后丢失已有工作区内容。
function readLegacyConversationWorkspace() {
  return normalizeConversationWorkspace({
    shots: readWorkspaceShots(),
    referenceAssets: readArray(REFERENCE_ASSETS_STORAGE_KEY),
    agentOutputs: readStoredArray(WORKSPACE_AGENT_OUTPUTS_STORAGE_KEY),
    images: readArray(IMAGES_STORAGE_KEY),
    videos: readArray(VIDEOS_STORAGE_KEY),
    files: [],
    agentFileIds: [],
  });
}

function clearLegacyWorkspaceStorage() {
  [
    SHOTS_STORAGE_KEY,
    IMAGES_STORAGE_KEY,
    REFERENCE_ASSETS_STORAGE_KEY,
    WORKSPACE_AGENT_OUTPUTS_STORAGE_KEY,
    VIDEOS_STORAGE_KEY,
    HIDDEN_IMAGES_STORAGE_KEY,
    HIDDEN_IMAGE_IDS_STORAGE_KEY,
    WORKSPACE_SETTINGS_STORAGE_KEY,
  ]
    .forEach(key => {
      try { localStorage.removeItem(key); } catch {}
    });
}

  // 只在接近模型上下文窗口时压缩历史，不把短对话人为截成几条。
const AGENT_HISTORY_MAX_CHARS = 50000;
function buildAgentHistory(messages) {
  const picked = [];
  let total = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    const text = String(message?.text || '').trim();
    if (!text) continue;
    if (picked.length >= 2 && total + text.length > AGENT_HISTORY_MAX_CHARS) break;
    picked.unshift({ role: message.role, text });
    total += text.length;
  }
  return picked;
}

function readWorkspaceShots() {
  return readArray(SHOTS_STORAGE_KEY).filter(shot => {
    const id = String(shot?.id || '');
    const title = String(shot?.title || '').trim();
    const isPlaceholder = PLACEHOLDER_SHOT_TITLES.some(item => title.includes(item));
    return !/^shot-(?:p|gen)/.test(id) && !isPlaceholder;
  });
}

function isPlaceholderShot(shot) {
  const title = String(shot?.title || '').trim();
  return PLACEHOLDER_SHOT_TITLES.some(item => title.includes(item));
}

function formatDate(value) {
  if (!value) return i18n.t('workspace.status.justNow');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return i18n.t('workspace.status.justNow');
  return date.toLocaleDateString(i18n.language || 'en', { month: 'numeric', day: 'numeric' });
}

function formatFileSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatQueueTime(value) {
  if (!value) return i18n.t('workspace.queue.justSubmitted');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return i18n.t('workspace.queue.justSubmitted');
  return date.toLocaleTimeString(i18n.language || 'en', { hour: '2-digit', minute: '2-digit' });
}

function getQueueStatusLabel(status) {
  return {
    queued: i18n.t('workspace.status.queued'),
    running: i18n.t('workspace.status.running'),
    fast_running: i18n.t('workspace.status.fastRunning'),
    submitting: i18n.t('workspace.status.submitting'),
  }[status] || i18n.t('workspace.status.processing');
}

function getReferenceAssetTypeLabel(type) {
  return {
    character: i18n.t('workspace.assetTypes.character'),
    prop: i18n.t('workspace.assetTypes.prop'),
    location: i18n.t('workspace.assetTypes.location'),
  }[type] || i18n.t('workspace.assetTypes.default');
}

function extractShotReferenceMentionTags(value) {
  return extractReferenceMentionTokens(value);
}

function normalizeReferenceMentionName(value) {
  return String(value || '')
    .replace(/^@/, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function normalizeReferenceAssetKey(value) {
  return String(value || '')
    .trim()
    .replace(/^@asset\[/i, '')
    .replace(/^@asset:/i, '')
    .replace(/^@/, '')
    .replace(/\]$/, '')
    .toLowerCase();
}

function getReferenceAssetAliases(asset) {
  return [
    asset?.name,
    asset?.title,
    String(asset?.key || '').split(':').pop(),
  ]
    .map(normalizeReferenceMentionName)
    .filter(Boolean);
}

function findReferenceAssetByMention(mentionName, referenceAssets) {
  const normalizedMentionName = normalizeReferenceMentionName(mentionName);
  const normalizedKey = normalizeReferenceAssetKey(mentionName);
  if (!normalizedMentionName) return null;
  const assets = Array.isArray(referenceAssets) ? referenceAssets : [];
  const keySyntax = /^@asset(?:\[|:)/i.test(String(mentionName || '').trim())
    || normalizedKey.includes(':');
  if (keySyntax) {
    return assets.find(asset => normalizeReferenceAssetKey(asset?.key) === normalizedKey) || null;
  }
  const exactMatch = assets.find(asset => getReferenceAssetAliases(asset)
    .some(alias => alias === normalizedMentionName));
  if (exactMatch) return exactMatch;
  return assets.find(asset => getReferenceAssetAliases(asset)
    .some(alias => alias.includes(normalizedMentionName) || normalizedMentionName.includes(alias))) || null;
}

function normalizeGenerationPromptForMatch(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

function getGenerationReferenceIds(item) {
  return [
    item?.referenceAssetId,
    ...(Array.isArray(item?.referenceAssetIds) ? item.referenceAssetIds : []),
    item?.generationOptions?.referenceAssetId,
    ...(Array.isArray(item?.generationOptions?.referenceAssetIds)
      ? item.generationOptions.referenceAssetIds
      : []),
  ]
    .map(value => String(value || '').trim())
    .filter(Boolean);
}

function findReferenceAssetForGeneration(item, referenceAssets) {
  const assets = Array.isArray(referenceAssets) ? referenceAssets : [];
  const referenceIds = new Set(getGenerationReferenceIds(item));
  const byId = assets.find(asset => referenceIds.has(String(asset?.id || '').trim()));
  if (byId) return byId;

  const prompt = normalizeGenerationPromptForMatch(item?.prompt);
  if (!prompt) return null;
  return assets.find(asset => (
    normalizeGenerationPromptForMatch(asset?.prompt) === prompt
  )) || null;
}

function isUnhelpfulGeneratedTitle(value) {
  const title = String(value || '').trim();
  return !title
    || /^\d{1,2}\s*[/-]\s*\d{1,2}$/.test(title)
    || /^(?:generate|generated|generated image|image|generated\s*\d+|图片|生成图片|图片\s*\d+|镜头\s*\d+)$/i.test(title)
    || /^(?:shot|scene)\s*\d+$/i.test(title);
}

function getGeneratedImageTitle(item, {
  referenceAssets,
  storyboardShots,
  fallback,
} = {}) {
  const referenceAsset = findReferenceAssetForGeneration(item, referenceAssets);
  if (referenceAsset?.name) return String(referenceAsset.name).trim();

  const shotId = String(
    item?.storyboardShotId
    || item?.generationOptions?.storyboardShotId
    || '',
  ).trim();
  const shot = (Array.isArray(storyboardShots) ? storyboardShots : [])
    .find(candidate => String(candidate?.id || '').trim() === shotId);
  if (shot?.title && !isPlaceholderShot(shot) && !isUnhelpfulGeneratedTitle(shot.title)) {
    return String(shot.title).trim();
  }

  const existingTitle = item?.title || item?.name;
  return isUnhelpfulGeneratedTitle(existingTitle)
    ? fallback
    : String(existingTitle).trim();
}

function getStoredImageSourceType(item) {
  const title = String(item?.title || '').trim();
  const meta = String(item?.meta || '').trim();
  if (/(?:·|-)\s*(?:裁剪|crop)$/i.test(title) || /(?:裁剪|cropped|crop)/i.test(meta)) {
    return 'cropped';
  }
  if (/(?:·|-)\s*(?:尾帧|tail\s*frame)$/i.test(title) || /(?:尾帧|tail\s*frame)/i.test(meta)) {
    return 'tailFrame';
  }
  return 'uploaded';
}

function getGeneratedImageVersionGroupKey(item) {
  const shotId = String(
    item?.storyboardShotId
      || item?.generationOptions?.storyboardShotId
      || '',
  ).trim();
  if (shotId) return `shot:${shotId}`;

  const referenceIds = getGenerationReferenceIds(item);
  if (referenceIds.length > 0) {
    return `reference:${[...new Set(referenceIds)].sort().join(',')}`;
  }

  return `history:${String(item?.id || item?.jobId || item?.imageUrl || 'unassigned')}`;
}

function stripImageSourceSuffix(value) {
  return String(value || '')
    .replace(/\s*(?:·|-)\s*(?:裁剪|crop|尾帧|tail\s*frame)$/i, '')
    .trim();
}

function findCompletedImageForReferenceAsset(asset, imageAssets, generationHistory) {
  const assetId = String(asset?.id || '').trim();
  const images = Array.isArray(imageAssets) ? imageAssets : [];
  const history = Array.isArray(generationHistory) ? generationHistory : [];
  const directImage = images.find(image => getGenerationReferenceIds(image).includes(assetId));
  if (directImage) return directImage;

  const imageByUrl = new Map(
    images
      .map(image => [image.src || image.imageUrl, image])
      .filter(([url]) => Boolean(url)),
  );
  const findImage = item => item?.imageUrl ? imageByUrl.get(item.imageUrl) || null : null;

  // New jobs carry the asset ID. Keep this as the authoritative match.
  const completedById = history.find(item => {
    if (!findImage(item)) return false;
    return Boolean(assetId && getGenerationReferenceIds(item).includes(assetId));
  });
  if (completedById) return findImage(completedById);

  // Older agent-created jobs may have the exact asset prompt but no asset ID.
  // This only falls back to an exact normalized prompt match in this workspace.
  const assetPrompt = normalizeGenerationPromptForMatch(asset?.prompt);
  if (!assetPrompt) return null;
  const completedByPrompt = history.find(item => (
    normalizeGenerationPromptForMatch(item?.prompt) === assetPrompt
    && Boolean(findImage(item))
  ));
  return completedByPrompt ? findImage(completedByPrompt) : null;
}

function findImageForReferenceMention(mentionName, {
  imageAssets,
  referenceAssets,
  generationHistory,
} = {}) {
  const normalizedMentionName = normalizeReferenceMentionName(mentionName);
  if (!normalizedMentionName) return null;
  const images = Array.isArray(imageAssets) ? imageAssets : [];
  const referenceAsset = findReferenceAssetByMention(mentionName, referenceAssets);
  if (referenceAsset) {
    // Structured asset mentions must resolve through the asset record first.
    // Do not let a similarly named image win by fuzzy title matching.
    return findCompletedImageForReferenceAsset(referenceAsset, images, generationHistory);
  }

  const getImageAliases = image => [
    image.title,
    image.name,
    image.mention,
    image.sourceType === 'tailFrame' && (image.sourceShotScene || image.sourceShotId)
      ? getStoryboardTailFrameAlias({
        scene: image.sourceShotScene,
        id: image.sourceShotId || image.storyboardShotId,
      })
      : '',
  ]
    .map(normalizeReferenceMentionName)
    .filter(Boolean);
  const exactImage = images.find(image => getImageAliases(image)
    .some(alias => alias === normalizedMentionName));
  if (exactImage) return exactImage;
  const fuzzyImage = images.find(image => getImageAliases(image)
    .some(alias => alias.includes(normalizedMentionName) || normalizedMentionName.includes(alias)));
  if (fuzzyImage) return fuzzyImage;
  return null;
}

function getShotReferenceMentionText(shot) {
  const storedText = String(shot?.referenceMentionText || '').trim();
  if (storedText) {
    return storedText;
  }
  if (Array.isArray(shot?.referenceMentions)) {
    const storedMentions = shot.referenceMentions
      .map(mention => String(mention?.tag || '').trim())
      .filter(Boolean);
    if (storedMentions.length > 0) return storedMentions.join(' ');
  }
  const legacyText = String(shot?.referenceImageTitle || '')
    .split('、')
    .map(title => title.trim())
    .filter(Boolean)
    .map(title => `@${title}`)
    .join(' ');
  if (legacyText) return legacyText;
  return extractShotReferenceMentionTags(shot?.prompt).join(' ');
}

function getToolLabel(tool) {
  return {
    agent: i18n.t('workspace.conversation.agent'),
    read_workspace: i18n.t('workspace.agentTools.readWorkspace'),
    read_image: i18n.t('workspace.agentTools.readImage'),
    read_storyboard: i18n.t('workspace.agentTools.readStoryboard'),
    create_image: i18n.t('workspace.agentTools.createImage'),
    create_video: i18n.t('workspace.agentTools.createVideo'),
    create_storyboard: i18n.t('workspace.agentTools.createStoryboard'),
    update_storyboard: i18n.t('workspace.agentTools.updateStoryboard'),
    delete_image: i18n.t('workspace.agentTools.deleteImage'),
    delete_storyboard: i18n.t('workspace.agentTools.deleteStoryboard'),
    search_skills: i18n.t('workspace.agentTools.searchSkills'),
    load_skill: i18n.t('workspace.agentTools.loadSkill'),
    search_styles: i18n.t('workspace.agentTools.searchStyles'),
    load_style: i18n.t('workspace.agentTools.loadStyle'),
  }[tool] || tool;
}

const RUNNING_AGENT_STEP_STATUSES = new Set([
  'running',
  'thinking',
  'retrying',
  'pending',
  'queued',
  'starting',
  'started',
  'executing',
  'in_progress',
  'tool_call',
  'tool_calling',
  'streaming',
]);

function getAgentStepState(status) {
  const normalized = String(status || '').trim().toLowerCase();
  if (RUNNING_AGENT_STEP_STATUSES.has(normalized)) return 'running';
  if (['cancelled', 'canceled', 'aborted', 'interrupted'].includes(normalized)) return 'cancelled';
  if (normalized === 'failed') return 'failed';
  if (normalized === 'unknown') return 'unknown';
  return 'completed';
}

function getAssistantDisplayStatus(message) {
  if (!message || message.role !== 'assistant') return message?.status || '';
  if (message.cancelled === true) return 'cancelled';
  if (message.interrupted === true && message.status === 'running') return 'interrupted';
  return message.status || '';
}

function getAgentStepStatusLabel(status, translate) {
  const normalized = String(status || '').trim().toLowerCase();
  const key = RUNNING_AGENT_STEP_STATUSES.has(normalized)
    ? 'running'
    : ['completed', 'failed', 'cancelled', 'unknown'].includes(normalized)
      ? normalized
      : 'completed';
  return translate(`conversation.stepStatus.${key}`);
}

function compactAgentUserText(value, maxLength = 84) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || /^[\[{]/.test(text)) return '';
  return text.length <= maxLength
    ? text
    : `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

function getAgentStepResultSummary(step) {
  if (getAgentStepState(step?.status) === 'running') return '';
  const result = step?.result;
  const resultMessage = typeof result === 'string'
    ? result
    : result && typeof result === 'object' && !Array.isArray(result)
      ? result.message || result.error
      : '';
  return compactAgentUserText(resultMessage || step?.message);
}

function getAgentStepSummary(step, translate) {
  const tool = String(step?.tool || 'agent').trim();
  const label = getToolLabel(tool);
  const groupCount = Number(step?.groupCount || 0);
  if (groupCount > 1) {
    return translate('conversation.activityBatchToolSummary', {
      count: groupCount,
      tool: label,
    });
  }
  const resultSummary = getAgentStepResultSummary(step);
  if (resultSummary) return resultSummary;
  const rawSummary = String(step?.summary || '').trim();
  if (rawSummary && rawSummary !== tool && rawSummary !== label) {
    return compactAgentUserText(rawSummary) || label;
  }
  const fallbackKey = {
    read_workspace: 'readWorkspace',
    read_image: 'readImage',
    read_storyboard: 'readStoryboard',
    create_image: 'createImage',
    create_video: 'createVideo',
    create_storyboard: 'createStoryboard',
    update_storyboard: 'updateStoryboard',
    delete_image: 'deleteImage',
    delete_storyboard: 'deleteStoryboard',
    search_skills: 'searchSkills',
    load_skill: 'loadSkill',
    search_styles: 'searchStyles',
    load_style: 'loadStyle',
  }[tool];
  return fallbackKey
    ? translate(`conversation.toolSummary.${fallbackKey}`)
    : label;
}

function normalizeAgentRunEvent(event, index = 0) {
  if (!event || typeof event !== 'object') return null;
  return {
    id: String(event.id || `event-${index}`),
    callId: String(
      event.callId
        || event.call_id
        || event.toolCallId
        || event.tool_call_id
        || '',
    ).trim(),
    step: Number.isFinite(Number(event.step)) ? Number(event.step) : 0,
    tool: String(event.tool || event.name || event.toolName || 'agent').trim(),
    status: String(event.status || 'completed').trim(),
    summary: String(event.summary || '').trim(),
    message: String(event.message || '').trim(),
    args: event.args || event.input || event.arguments || event.parameters,
    detail: event.detail && typeof event.detail === 'object' ? event.detail : undefined,
    result: event.result ?? event.output ?? event.content,
    recordedAt: Number.isFinite(Number(event.recordedAt))
      ? Number(event.recordedAt)
      : Date.now(),
  };
}

function getAgentStepIdentity(step) {
  const callId = String(
    step?.callId
      || step?.call_id
      || step?.toolCallId
      || step?.tool_call_id
      || '',
  ).trim();
  if (callId) return `call:${callId}`;
  return `step:${Number(step?.step || 0)}:${String(step?.tool || 'agent').trim()}`;
}

function appendAgentRunEvent(events, event) {
  const normalized = normalizeAgentRunEvent(event, events.length);
  if (!normalized) return Array.isArray(events) ? events : [];
  return [...(Array.isArray(events) ? events : []), normalized].slice(-160);
}

function projectAgentRunEvents(events) {
  const latest = new Map();
  (Array.isArray(events) ? events : []).forEach(event => {
    if (!event || typeof event !== 'object') return;
    const key = getAgentStepIdentity(event);
    latest.set(key, { ...(latest.get(key) || {}), ...event });
  });
  return [...latest.values()].sort((left, right) => (
    Number(left.recordedAt || left.step || 0) - Number(right.recordedAt || right.step || 0)
      || Number(left.step || 0) - Number(right.step || 0)
  ));
}

function settleAgentStepsForDisplay(steps, messageStatus) {
  if (messageStatus === 'running') return Array.isArray(steps) ? steps : [];
  const terminalStatus = messageStatus === 'failed'
    ? 'failed'
    : messageStatus === 'completed'
      ? 'completed'
      : 'cancelled';
  return (Array.isArray(steps) ? steps : []).map(step => (
    getAgentStepState(step?.status) === 'running'
      ? { ...step, status: terminalStatus }
      : step
  ));
}

function mergeAgentStepLists(...lists) {
  const merged = new Map();
  lists.flatMap(list => (Array.isArray(list) ? list : [])).forEach(step => {
    if (!step || typeof step !== 'object') return;
    const key = getAgentStepIdentity(step);
    merged.set(key, { ...(merged.get(key) || {}), ...step });
  });
  return [...merged.values()].sort((left, right) => (
    Number(left.recordedAt || left.step || 0) - Number(right.recordedAt || right.step || 0)
      || Number(left.step || 0) - Number(right.step || 0)
  ));
}

function collapseCompletedAgentSteps(steps) {
  const completedCounts = new Map();
  (Array.isArray(steps) ? steps : []).forEach(step => {
    if (getAgentStepState(step?.status) !== 'completed') return;
  const tool = String(step?.tool || step?.name || step?.toolName || 'agent').trim();
    completedCounts.set(tool, (completedCounts.get(tool) || 0) + 1);
  });
  const collapsed = [];
  const emitted = new Set();
  (Array.isArray(steps) ? steps : []).forEach(step => {
  const tool = String(step?.tool || step?.name || step?.toolName || 'agent').trim();
    const count = completedCounts.get(tool) || 0;
    if (getAgentStepState(step?.status) !== 'completed' || count < 3) {
      collapsed.push(step);
      return;
    }
    if (emitted.has(tool)) return;
    emitted.add(tool);
    collapsed.push({ ...step, groupCount: count });
  });
  return collapsed;
}

function getAgentStepCount(step) {
  const groupCount = Number(step?.groupCount || 0);
  return Number.isFinite(groupCount) && groupCount > 1 ? groupCount : 1;
}

function isRenderableAgentToolStep(step) {
  return Boolean(step && String(step.tool || 'agent').trim() !== 'agent');
}

function getAgentStepIcon(tool) {
  switch (tool) {
    case 'read_workspace':
      return <Frame size={13} />;
    case 'read_image':
      return <Image size={13} />;
    case 'create_image':
      return <ImagePlus size={13} />;
    case 'read_storyboard':
      return <ListTodo size={13} />;
    case 'create_storyboard':
      return <WandSparkles size={13} />;
    case 'create_video':
      return <Film size={13} />;
    case 'update_storyboard':
      return <Pencil size={13} />;
    case 'delete_image':
    case 'delete_storyboard':
      return <Trash2 size={13} />;
    case 'search_skills':
    case 'search_styles':
      return <Search size={13} />;
    case 'load_skill':
    case 'load_style':
      return <BookOpen size={13} />;
    default:
      return <Sparkles size={13} />;
  }
}

function AgentStepRow({ step, translate, activeStepIdentity = '' }) {
  const state = getAgentStepState(step?.status);
  const toolLabel = getToolLabel(step?.tool);
  const summary = getAgentStepSummary(step, translate);
  const hasDistinctSummary = Boolean(summary && summary !== toolLabel);
  const isReplayActive = Boolean(
    activeStepIdentity
      && activeStepIdentity === getAgentStepIdentity(step),
  );
  const [isCompleting, setIsCompleting] = useState(false);
  const previousStateRef = useRef(state);
  useEffect(() => {
    const previousState = previousStateRef.current;
    previousStateRef.current = state;
    if (state !== 'completed' || previousState !== 'running') return undefined;
    setIsCompleting(true);
    const timeoutId = window.setTimeout(() => setIsCompleting(false), 520);
    return () => window.clearTimeout(timeoutId);
  }, [state]);
  const icon = state === 'failed'
    ? <X size={13} />
    : state === 'cancelled'
      ? <Square size={12} />
      : <span className="chat-message__step-tool-icon">{getAgentStepIcon(step?.tool)}</span>;

  return (
    <div
      className="chat-message__step"
      data-chat-flow-kind="tool-call"
      data-state={state}
      data-completing={isCompleting || undefined}
      data-replay-active-step={isReplayActive || undefined}
      data-tool={String(step?.tool || 'agent')}
      role="listitem"
      aria-label={`${getToolLabel(step?.tool)}，${getAgentStepStatusLabel(step?.status, translate)}${summary ? `，${summary}` : ''}`}
    >
      <div
        className="chat-message__step-row"
        data-summary-only={hasDistinctSummary || undefined}
        data-title-only={!hasDistinctSummary || undefined}
        data-chat-anchor-key={`tool:${getAgentStepIdentity(step)}`}
      >
        <span className="chat-message__step-icon" aria-hidden="true">
          {state === 'running'
            ? <LoaderCircle size={14} className="chat-message__step-spinner" />
            : icon}
        </span>
        {!hasDistinctSummary && (
          <span className="chat-message__step-title">{toolLabel}</span>
        )}
        {hasDistinctSummary && (
          <span className="chat-message__step-summary">{summary}</span>
        )}
        <span className="chat-message__step-status">{getAgentStepStatusLabel(step?.status, translate)}</span>
      </div>
    </div>
  );
}

function AgentActivity({
  steps = [],
  events = [],
  messageStatus,
  preserveSteps = false,
  activeStepIdentity = '',
  translate,
}) {
  // Stream events keep the row live; final steps carry the stable tool state.
  const normalizedEvents = mergeAgentStepLists(events, steps);
  const normalizedSteps = projectAgentRunEvents(normalizedEvents)
    .filter(isRenderableAgentToolStep);
  const settledSteps = preserveSteps
    ? normalizedSteps
    : settleAgentStepsForDisplay(normalizedSteps, messageStatus);
  const displaySteps = preserveSteps
    ? settledSteps
    : collapseCompletedAgentSteps(settledSteps);
  if (displaySteps.length === 0) return null;
  const completedCount = displaySteps
    .filter(step => getAgentStepState(step?.status) === 'completed')
    .reduce((total, step) => total + getAgentStepCount(step), 0);
  const statusText = translate('conversation.activityCompletedSummary', {
    count: completedCount,
  });
  const isCompleted = messageStatus === 'completed' && !preserveSteps;
  return (
    <section
      className="chat-message__activity"
      data-chat-flow-kind="tool-call"
      data-run-status={messageStatus}
      data-state={messageStatus}
    >
      {isCompleted ? (
        <div
          className="chat-message__activity-status"
          aria-live="polite"
          role="status"
        >
          <Check size={13} aria-hidden="true" />
          {statusText}
        </div>
      ) : (
        <div
          className="chat-message__step-list"
          data-chat-flow-kind="tool-list"
          role="list"
          aria-label={translate('conversation.activity')}
        >
          {displaySteps.map(step => (
            <AgentStepRow
              key={getAgentStepIdentity(step)}
              step={step}
              activeStepIdentity={activeStepIdentity}
              translate={translate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function AgentRunStatus({ summary }) {
  const text = String(summary || '').trim();
  if (!text) return null;
  return (
    <div className="chat-message__run-status" role="status" aria-live="polite">
      <span className="chat-message__run-status-icon" aria-hidden="true">
        <LoaderCircle size={13} className="chat-message__step-spinner" />
      </span>
      <span>{text}</span>
    </div>
  );
}

function AgentOutcome({ message, translate }) {
  const cancelled = message?.cancelled === true;
  const hasTransientText = message?.textKind === 'agent_status';
  const text = !hasTransientText && String(message?.text || '').trim()
    || translate(cancelled ? 'conversation.cancelled' : 'conversation.stepStatus.failed');
  return (
    <div className="chat-message__outcome" data-state={cancelled ? 'cancelled' : 'failed'} role="status">
      <span className="chat-message__outcome-icon" aria-hidden="true">
        {cancelled ? <Square size={12} /> : <X size={13} />}
      </span>
      <div className="chat-message__outcome-copy">
        <strong>
          {translate(cancelled ? 'conversation.activityCancelled' : 'conversation.resultFailed')}
        </strong>
        <span>{text}</span>
      </div>
    </div>
  );
}

function AgentRecovery({
  translate,
  state = 'interrupted',
  detail = '',
  canResume = false,
  onRetry,
  onDiscard,
}) {
  const isFailed = state === 'failed';
  return (
    <div className="chat-message__recovery" data-state={state} role="status">
      <span className="chat-message__recovery-icon" aria-hidden="true">
        {isFailed ? <X size={13} /> : <Square size={12} />}
      </span>
      <div className="chat-message__recovery-copy">
        <strong>
          {translate(isFailed ? 'conversation.resumeFromFailure' : 'conversation.activityInterrupted')}
        </strong>
        <span>{detail || translate(isFailed ? 'conversation.stepStatus.failed' : 'conversation.interruptedDetail')}</span>
      </div>
      <div className="chat-message__recovery-actions">
        <button type="button" onClick={onRetry}>
          <Play size={12} />
          <span>{translate(`conversation.${canResume ? 'resumeRun' : 'retryRun'}`)}</span>
        </button>
        <button type="button" onClick={onDiscard}>
          <Trash2 size={12} />
          <span>{translate('conversation.discardRun')}</span>
        </button>
      </div>
    </div>
  );
}

function formatReplayDuration(startedAt, finishedAt) {
  if (!startedAt || !finishedAt) return '';
  const durationMs = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(durationMs) || durationMs < 0) return '';
  if (durationMs < 1000) return `${durationMs}ms`;
  return `${(durationMs / 1000).toFixed(durationMs >= 10000 ? 1 : 2)}s`;
}

function formatReplayStepDuration(value) {
  const durationMs = Number(value);
  if (!Number.isFinite(durationMs) || durationMs < 0) return '';
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(durationMs >= 10000 ? 1 : 2)}s`;
}

function getReplaySteps(replay) {
  if (Array.isArray(replay?.steps)) return replay.steps;
  const events = Array.isArray(replay?.events) ? replay.events : [];
  const artifacts = Array.isArray(replay?.artifacts) ? replay.artifacts : [];
  const steps = new Map();
  events.forEach(event => {
    if (!Number.isInteger(event?.step)) return;
    if (!steps.has(event.step)) steps.set(event.step, []);
    steps.get(event.step).push(event);
  });
  return [...steps.entries()]
    .sort(([left], [right]) => left - right)
    .map(([stepNumber, stepEvents]) => {
      const toolCall = stepEvents.find(event => event.type === 'tool_call');
      const toolResult = stepEvents.find(event => event.type === 'tool_result');
      const toolPayload = toolCall?.payload || {};
      const resultPayload = toolResult?.payload || {};
      return {
        id: `${replay?.run?.id || 'replay'}:step:${stepNumber}`,
        runId: replay?.run?.id || '',
        step: stepNumber,
        status: resultPayload.status || replay?.run?.status || 'completed',
        tool: toolPayload.tool || null,
        callId: toolPayload.callId || null,
        summary: toolPayload.summary
          || resultPayload.resultSummary?.message
          || `Step ${stepNumber}`,
        arguments: toolPayload.arguments || toolPayload.input || null,
        result: resultPayload.resultSummary || null,
        modelResponse: stepEvents.find(event => event.type === 'model_response')
          ?.payload?.contentPreview || null,
        durationMs: resultPayload.durationMs ?? null,
        events: stepEvents,
        artifacts: artifacts.filter(artifact => artifact.step === stepNumber),
      };
    });
}

function getPublicReplayTimeline(replay) {
  return Array.isArray(replay?.timeline) ? replay.timeline : [];
}

function getPublicReplayFrames(replay) {
  const timeline = getPublicReplayTimeline(replay);
  if (timeline.length === 0) {
    return Array.isArray(replay?.frames) ? replay.frames : [];
  }
  const stepsByNumber = new Map(
    getReplaySteps(replay).map(step => [Number(step?.step), step]),
  );
  const visibleEventTypes = new Set([
    'user_message',
    'step_started',
    'tool_call',
    'tool_result',
    'model_response',
    'run_completed',
    'run_failed',
    'run_cancelled',
  ]);
  return timeline
    .map((event, timelineIndex) => ({ event, timelineIndex }))
    .filter(({ event }) => visibleEventTypes.has(event?.eventType))
    .map(({ event, timelineIndex }, frameIndex) => {
      const step = stepsByNumber.get(Number(event?.step));
      const isToolCall = event.eventType === 'tool_call';
      const isToolResult = event.eventType === 'tool_result';
      const isToolEvent = isToolCall || isToolResult;
      return {
        frameIndex,
        timelineIndex,
        id: `${replay?.run?.id || 'replay'}:frame:${frameIndex}`,
        kind: event.eventType === 'user_message'
          ? 'goal'
          : event.eventType === 'step_started'
            ? 'thinking'
          : isToolEvent
            ? 'tool'
            : event.eventType === 'model_response'
              ? 'answer'
              : 'complete',
        eventType: event.eventType,
        ...(event.tool ? { tool: event.tool } : {}),
        ...(Number.isInteger(Number(event.step)) ? { step: Number(event.step) } : {}),
        offsetMs: event.offsetMs,
        title: event.eventType === 'step_started'
          ? event.text || event.title
          : event.title,
        text: isToolResult ? step?.summary || event.text : event.text,
        status: event.status,
        durationMs: event.durationMs,
      };
    });
}

function getPublicReplayIndexFromHash(hash, length) {
  const match = String(hash || '').match(/(?:^|#)step=(\d+)/);
  if (!match) return 0;
  return Math.max(0, Math.min(Number(match[1]) - 1, Math.max(length - 1, 0)));
}

function validatePublicReplayTimeline(replay) {
  const timeline = getPublicReplayTimeline(replay);
  const frames = getPublicReplayFrames(replay);
  const workspaceCollections = [
    'images',
    'videos',
    'storyboardShots',
    'referenceAssets',
    'files',
    'agentFileIds',
    'selectedImageIds',
  ];
  if (!workspaceCollections.every(key => Array.isArray(replay?.workspace?.[key]))) {
    throw new Error('公开任务记录缺少初始工作区快照');
  }
  const stepsByNumber = new Map(
    getReplaySteps(replay).map(step => [Number(step?.step), step]),
  );
  for (const step of stepsByNumber.values()) {
    if (
      !workspaceCollections.every(key => Array.isArray(step?.workspaceBefore?.[key]))
      || !workspaceCollections.every(key => Array.isArray(step?.workspaceAfter?.[key]))
    ) {
      throw new Error(`公开任务记录第 ${step?.step || '?'} 步缺少工作区快照`);
    }
  }
  const calledSteps = new Set();
  const completedSteps = new Set();
  const eventTypes = new Set([
    'user_message',
    'step_started',
    'tool_call',
    'tool_result',
    'model_response',
    'run_completed',
    'run_failed',
    'run_cancelled',
  ]);
  let previousOffset = -1;

  timeline.forEach((event, index) => {
    if (!eventTypes.has(event?.eventType)) {
      throw new Error(`公开任务记录第 ${index + 1} 个事件类型无效`);
    }
    const offsetMs = Number(event.offsetMs);
    if (!Number.isFinite(offsetMs) || offsetMs < previousOffset) {
      throw new Error(`公开任务记录第 ${index + 1} 个事件时间无效`);
    }
    previousOffset = offsetMs;

    if (!['tool_call', 'tool_result'].includes(event.eventType)) return;
    const stepNumber = Number(event.step);
    if (!Number.isInteger(stepNumber) || !stepsByNumber.has(stepNumber)) {
      throw new Error(`公开任务记录的工具事件缺少第 ${event.step || '?'} 步数据`);
    }
    if (event.eventType === 'tool_call') {
      if (calledSteps.has(stepNumber)) {
        throw new Error(`公开任务记录第 ${stepNumber} 步包含重复的工具调用`);
      }
      calledSteps.add(stepNumber);
      return;
    }
    if (!calledSteps.has(stepNumber)) {
      throw new Error(`公开任务记录第 ${stepNumber} 步的结果没有对应调用`);
    }
    if (!['completed', 'failed', 'unknown'].includes(event.status)) {
      throw new Error(`公开任务记录第 ${stepNumber} 步的结果状态无效`);
    }
    if (completedSteps.has(stepNumber)) {
      throw new Error(`公开任务记录第 ${stepNumber} 步包含重复结果`);
    }
    completedSteps.add(stepNumber);
  });

  let previousTimelineIndex = -1;
  frames.forEach((frame, index) => {
    const frameTimelineIndex = Number(frame?.timelineIndex);
    if (
      !Number.isInteger(frameTimelineIndex)
      || frameTimelineIndex < 0
      || frameTimelineIndex >= timeline.length
      || frameTimelineIndex < previousTimelineIndex
    ) {
      throw new Error(`公开任务记录第 ${index + 1} 个回放步骤位置无效`);
    }
    if (
      frame?.eventType !== timeline[frameTimelineIndex]?.eventType
      || ![
        'user_message',
        'step_started',
        'tool_call',
        'tool_result',
        'model_response',
        'run_completed',
        'run_failed',
        'run_cancelled',
      ].includes(frame?.eventType)
    ) {
      throw new Error(`公开任务记录第 ${index + 1} 个回放步骤类型无效`);
    }
    previousTimelineIndex = frameTimelineIndex;
  });

  return timeline;
}

function getPublicReplayStep(replay, event) {
  const stepNumber = Number(event?.step);
  if (!Number.isInteger(stepNumber)) return null;
  return getReplaySteps(replay).find(step => Number(step?.step) === stepNumber) || null;
}

function getPublicReplayWorkspaceSnapshot(replay, index) {
  const timeline = getPublicReplayTimeline(replay);
  if (timeline.length === 0) return replay?.workspace || null;
  const frames = getPublicReplayFrames(replay);
  const frameCursor = Math.max(0, Math.min(
    Number(index) || 0,
    Math.max(frames.length - 1, 0),
  ));
  const cursor = Math.max(
    0,
    Math.min(Number(frames[frameCursor]?.timelineIndex) || 0, timeline.length - 1),
  );
  const visibleEvents = timeline.slice(0, cursor + 1);
  const activeEvent = timeline[cursor];
  const activeStep = getPublicReplayStep(replay, activeEvent);

  if (['step_started', 'tool_call'].includes(activeEvent?.eventType)) {
    return activeStep?.workspaceBefore || replay?.workspace || null;
  }
  if (activeEvent?.eventType === 'tool_result') {
    return activeStep?.workspaceAfter || null;
  }

  const lastResultEvent = [...visibleEvents].reverse().find(event => event.eventType === 'tool_result');
  if (lastResultEvent) {
    const lastResultStep = getPublicReplayStep(replay, lastResultEvent);
    return lastResultStep?.workspaceAfter || null;
  }

  const lastCallEvent = [...visibleEvents].reverse().find(event => event.eventType === 'tool_call');
  if (lastCallEvent) {
    const lastCallStep = getPublicReplayStep(replay, lastCallEvent);
    return lastCallStep?.workspaceBefore || null;
  }

  return replay?.workspace || null;
}

function getPublicReplayMessages(replay, index) {
  const timeline = getPublicReplayTimeline(replay);
  if (timeline.length === 0) {
    const prompt = String(replay?.run?.prompt || '').trim();
    return prompt
      ? [{
          id: `${replay.run.id}:public-prompt`,
          role: 'user',
          text: prompt,
          status: 'completed',
        }]
      : [];
  }
  const steps = getReplaySteps(replay);
  const frames = getPublicReplayFrames(replay);
  const frameCursor = Math.max(0, Math.min(
    Number(index) || 0,
    Math.max(frames.length - 1, 0),
  ));
  const cursor = Math.max(
    0,
    Math.min(Number(frames[frameCursor]?.timelineIndex) || 0, timeline.length - 1),
  );
  const visibleEvents = timeline.slice(0, cursor + 1);
  const activeEvent = timeline[cursor];
  const terminalEvent = [...visibleEvents].reverse().find(event => (
    ['run_completed', 'run_failed', 'run_cancelled'].includes(event.eventType)
  )) || null;
  const frameIndexByTimelineIndex = new Map(
    frames.map((frame, frameIndex) => [
      Number(frame?.timelineIndex),
      Number.isInteger(Number(frame?.frameIndex)) ? Number(frame.frameIndex) : frameIndex,
    ]),
  );
  const messages = [];
  const userEvents = visibleEvents
    .map((event, timelineIndex) => ({ event, timelineIndex }))
    .filter(({ event }) => event.eventType === 'user_message');
  userEvents.forEach(({ event, timelineIndex }, eventIndex) => {
    const text = String(
      event.text || (eventIndex === 0 ? replay?.run?.prompt : '') || '',
    ).trim();
    if (!text) return;
    messages.push({
      id: event.id || `${replay.run.id}:public-prompt:${eventIndex}`,
      role: 'user',
      text,
      status: 'completed',
          replayFrameIndex: frameIndexByTimelineIndex.get(timelineIndex),
    });
  });
  if (userEvents.length === 0 && !timeline.some(event => event.eventType === 'user_message')) {
    const prompt = String(replay?.run?.prompt || '').trim();
    if (prompt) {
      messages.push({
        id: `${replay.run.id}:public-prompt`,
        role: 'user',
        text: prompt,
        status: 'completed',
      });
    }
  }

  const visibleCalls = visibleEvents
    .map((event, eventIndex) => ({ event, eventIndex }))
    .filter(({ event }) => event.eventType === 'tool_call');
  const replayedSteps = visibleCalls.map(({ event, eventIndex }) => {
    const step = steps.find(candidate => Number(candidate?.step) === Number(event.step));
    if (!step) return null;
    const resultEventIndex = timeline.findIndex((candidate, candidateIndex) => (
      candidateIndex > eventIndex
      && candidate.eventType === 'tool_result'
      && Number(candidate.step) === Number(event.step)
    ));
    const resultReached = resultEventIndex >= 0 && resultEventIndex <= cursor;
    const resultEvent = resultReached ? timeline[resultEventIndex] : null;
    return {
      ...step,
      status: resultReached
        ? (['completed', 'failed', 'unknown'].includes(resultEvent?.status)
          ? resultEvent.status
          : 'unknown')
        : terminalEvent?.eventType === 'run_cancelled'
          ? 'cancelled'
          : terminalEvent
            ? 'unknown'
            : 'running',
      result: resultReached ? step.result : null,
      recordedAt: Number.isFinite(Number(event.offsetMs)) ? Number(event.offsetMs) : eventIndex,
      replayFrameIndex: frameCursor,
    };
  });
  const activeStep = getPublicReplayStep(replay, activeEvent);
  const activeStepIdentity = ['tool_call', 'tool_result'].includes(activeEvent?.eventType)
    ? getAgentStepIdentity(activeStep)
    : '';
  let finalEvent = null;
  for (let eventIndex = visibleEvents.length - 1; eventIndex >= 0; eventIndex -= 1) {
    const event = visibleEvents[eventIndex];
    if (
      ['model_response', 'run_completed', 'run_failed', 'run_cancelled'].includes(event.eventType)
      && String(event.text || '').trim()
    ) {
      finalEvent = event;
      break;
    }
  }
  const assistantText = String(finalEvent?.text || '');
  const replayStatus = activeEvent?.eventType === 'step_started'
    ? String(activeEvent.text || activeEvent.title || '')
    : '';
  const hasAssistantContent = replayedSteps.length > 0
    || replayStatus
    || assistantText
    || terminalEvent;

  if (hasAssistantContent) {
    messages.push({
      id: `${replay.run.id}:public-tools`,
      role: 'assistant',
      status: terminalEvent?.eventType === 'run_failed'
        ? 'failed'
        : terminalEvent?.eventType === 'run_cancelled'
          ? 'cancelled'
          : terminalEvent?.eventType === 'run_completed'
            ? 'completed'
            : activeEvent?.eventType === 'model_response'
              ? 'completed'
              : 'running',
      runId: replay.run.id,
      publicReplayTool: true,
      publicReplayStatus: replayStatus,
      publicReplayActiveStepIdentity: activeStepIdentity,
      replayFrameIndex: frameCursor,
      runPhase: replayStatus ? 'thinking' : undefined,
      runStatusText: replayStatus,
      publicReplayActiveMessage: ['model_response', 'run_completed', 'run_failed', 'run_cancelled']
        .includes(activeEvent?.eventType),
      steps: replayedSteps,
      runEvents: [],
      text: assistantText,
      textKind: assistantText ? 'assistant_text' : 'agent_status',
      cancelled: terminalEvent?.eventType === 'run_cancelled',
    });
  }

  return messages;
}

function formatReplayElapsed(value) {
  const offsetMs = Number(value);
  if (!Number.isFinite(offsetMs) || offsetMs < 0) return '0:00';
  const totalSeconds = Math.floor(offsetMs / 1000);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function hasRecordedVideoOutput(steps) {
  return steps.some(step => {
    const beforeVideos = Array.isArray(step.workspaceBefore?.videos)
      ? step.workspaceBefore.videos
      : [];
    const beforeIds = new Set(beforeVideos.map(video => String(
      video?.id || video?.url || video?.name || '',
    )));
    const afterVideos = Array.isArray(step.workspaceAfter?.videos)
      ? step.workspaceAfter.videos
      : [];
    return afterVideos.some(video => (
      video?.url
      && !beforeIds.has(String(video?.id || video?.url || video?.name || ''))
    ));
  });
}

function getReplayStepTitle(step, translate) {
  if (step?.tool) return getToolLabel(step.tool) || step.tool;
  if (step?.modelResponse) return translate('conversation.replay.events.modelResponse');
  return translate('conversation.replay.events.stepStarted');
}

function getReplayStepSummary(step, translate) {
  return String(
    step?.summary
      || step?.modelResponse
      || translate('conversation.replay.events.stepStarted'),
  ).trim();
}

function getReplayWorkspacePanelSelector(tool) {
  if ([
    'create_storyboard',
    'update_storyboard',
    'delete_storyboard',
    'read_storyboard',
    'search_styles',
    'load_style',
  ].includes(tool)) return '.workspace-panel--storyboard';
  if (['create_image', 'delete_image', 'read_image'].includes(tool)) {
    return '.workspace-panel--images';
  }
  if (tool === 'create_video') return '.workspace-panel--videos';
  if (['read_file', 'write_file'].includes(tool)) return '.workspace-panel--chat';
  return '';
}

function AgentReplayPanel({
  replay,
  index,
  playing,
  speed,
  loading,
  error,
  onClose,
  onTogglePlaying,
  onStep,
  onSelectStep,
  onSpeedChange,
  canManageShowcase,
  workspaceSnapshotAvailable,
  translate,
}) {
  const [expanded, setExpanded] = useState(false);
  const [showcaseState, setShowcaseState] = useState({
    runId: '',
    published: false,
    loading: false,
    updating: false,
    error: '',
  });
  const steps = getReplaySteps(replay);
  const activeStep = steps[index] || null;
  const status = replay?.run?.status || 'running';
  const statusLabel = translate(`conversation.stepStatus.${status}`, {
    defaultValue: status,
  });
  const run = replay?.run || {};
  const duration = formatReplayDuration(run.startedAt, run.finishedAt);
  const activeItemRef = useRef(null);
  const hasVideoOutput = hasRecordedVideoOutput(steps);
  const showcaseStatusError = translate('conversation.replay.showcaseStatusError');
  const showcaseUpdateError = translate('conversation.replay.showcaseUpdateError');
  const canPublishVideo = canManageShowcase
    && run.id
    && status === 'completed'
    && hasVideoOutput;

  useEffect(() => {
    if (!canPublishVideo) {
      setShowcaseState({
        runId: run.id || '',
        published: false,
        loading: false,
        updating: false,
        error: '',
      });
      return undefined;
    }

    let active = true;
    setShowcaseState({
      runId: run.id,
      published: false,
      loading: true,
      updating: false,
      error: '',
    });
    api.getAgentRunShowcaseStatus(run.id)
      .then(payload => {
        if (active) {
          setShowcaseState({
            runId: run.id,
            published: Boolean(payload?.published),
            loading: false,
            updating: false,
            error: '',
          });
        }
      })
      .catch(error => {
        if (active) {
          setShowcaseState({
            runId: run.id,
            published: false,
            loading: false,
            updating: false,
            error: error?.message || showcaseStatusError,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [canPublishVideo, run.id, showcaseStatusError]);

  const toggleShowcase = async () => {
    if (
      !canPublishVideo
      || showcaseState.runId !== run.id
      || showcaseState.loading
      || showcaseState.updating
    ) return;

    setShowcaseState(current => ({ ...current, updating: true, error: '' }));
    try {
      const payload = await api.setAgentRunShowcase(run.id, !showcaseState.published);
      setShowcaseState({
        runId: run.id,
        published: Boolean(payload?.published),
        loading: false,
        updating: false,
        error: '',
      });
    } catch (error) {
      setShowcaseState(current => ({
        ...current,
        updating: false,
        error: error?.message || showcaseUpdateError,
      }));
    }
  };

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [index]);

  return (
    <div className="agent-replay">
      <aside
        className={`agent-replay__panel ${expanded ? 'is-expanded' : ''}`}
        role="region"
        aria-label={translate('conversation.replay.title')}
      >
        <header className="agent-replay__header">
          <div className="agent-replay__heading">
            <span className="agent-replay__eyebrow"><Clock3 size={13} /> {translate('conversation.replay.eyebrow')}</span>
            <strong>{translate('conversation.replay.title')}</strong>
            <span>{run.prompt || run.id || ''}</span>
          </div>
          <div className="agent-replay__header-actions">
            <button
              type="button"
              className="agent-replay__close"
              title={translate(expanded ? 'conversation.replay.minimize' : 'conversation.replay.expand')}
              aria-label={translate(expanded ? 'conversation.replay.minimize' : 'conversation.replay.expand')}
              aria-pressed={expanded}
              onClick={() => setExpanded(current => !current)}
            >
              {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <button
              type="button"
              className="agent-replay__close"
              title={translate('conversation.replay.close')}
              aria-label={translate('conversation.replay.close')}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {canPublishVideo && (
          <div className="agent-replay__showcase-bar">
            <div className="agent-replay__showcase-copy">
              <strong>
                {showcaseState.published
                  ? translate('conversation.replay.showcasePublished')
                  : translate('conversation.replay.showcaseReady')}
              </strong>
              {showcaseState.error && (
                <span role="alert">{showcaseState.error}</span>
              )}
            </div>
            <div className="agent-replay__showcase-actions">
              {showcaseState.published && (
                <Link
                  className="agent-replay__showcase-link"
                  to={`/showcase/video/${encodeURIComponent(run.id)}?replay=1#step=1`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {translate('conversation.replay.openShowcase')}
                </Link>
              )}
              <button
                type="button"
                className={`agent-replay__showcase-button ${showcaseState.published ? 'is-published' : ''}`}
                onClick={toggleShowcase}
                disabled={showcaseState.loading || showcaseState.updating || showcaseState.runId !== run.id}
                aria-pressed={showcaseState.published}
              >
                {showcaseState.published ? <EyeOff size={14} /> : <Eye size={14} />}
                {showcaseState.loading
                  ? translate('conversation.replay.showcaseChecking')
                  : showcaseState.updating
                    ? translate('conversation.replay.showcaseSaving')
                    : showcaseState.published
                      ? translate('conversation.replay.unpublishFromHome')
                      : translate('conversation.replay.publishToHome')}
              </button>
            </div>
          </div>
        )}

        <div className="agent-replay__body">
          {loading ? (
            <div className="agent-replay__empty">
              <LoaderCircle size={19} className="chat-message__step-spinner" />
              <span>{translate('conversation.replay.loading')}</span>
            </div>
          ) : error ? (
            <div className="agent-replay__empty agent-replay__empty--error">
              <X size={18} />
              <span>{error}</span>
            </div>
          ) : steps.length === 0 ? (
            <div className="agent-replay__empty">
              <Clock3 size={18} />
              <span>{translate('conversation.replay.empty')}</span>
            </div>
          ) : (
            <>
              {!workspaceSnapshotAvailable && (
                <div className="agent-replay__empty">
                  <Clock3 size={18} />
                  <span>{translate('conversation.replay.workspaceSnapshotUnavailable')}</span>
                </div>
              )}
              <div className="agent-replay__stage">
                <div className="agent-replay__stage-topline">
                  <span className={`agent-replay__status agent-replay__status--${status}`}>
                    {status === 'completed'
                      ? <CheckCircle2 size={13} />
                      : ['failed', 'cancelled'].includes(status)
                        ? <X size={13} />
                        : <Clock3 size={13} />}
                    {statusLabel}
                  </span>
                  <span>{translate('conversation.replay.step', { current: index + 1, total: steps.length })}</span>
                </div>
                <div className="agent-replay__stage-event">
                  <span className="agent-replay__stage-icon">
                    {activeStep?.tool
                      ? getAgentStepIcon(activeStep.tool)
                      : <Sparkles size={15} />}
                  </span>
                  <div>
                    <strong>{getReplayStepTitle(activeStep, translate)}</strong>
                    <p>{getReplayStepSummary(activeStep, translate)}</p>
                  </div>
                </div>
                <div className="agent-replay__scrubber">
                  <input
                    type="range"
                    min="0"
                    max={Math.max(steps.length - 1, 0)}
                    step="1"
                    value={Math.min(index, Math.max(steps.length - 1, 0))}
                    onChange={event => onSelectStep(Number(event.target.value))}
                    aria-label={translate('conversation.replay.timeline')}
                  />
                  <div className="agent-replay__scrubber-labels">
                    <span>{translate('conversation.replay.step', { current: index + 1, total: steps.length })}</span>
                    {duration && <span>{duration}</span>}
                  </div>
                </div>
                <div className="agent-replay__controls">
                  <button
                    type="button"
                    title={translate('conversation.replay.previous')}
                    aria-label={translate('conversation.replay.previous')}
                    onClick={() => onStep(-1)}
                    disabled={index <= 0}
                  >
                    <SkipBack size={15} />
                  </button>
                  <button
                    type="button"
                    className="agent-replay__play"
                    title={translate(playing ? 'conversation.replay.pause' : 'conversation.replay.play')}
                    aria-label={translate(playing ? 'conversation.replay.pause' : 'conversation.replay.play')}
                    onClick={onTogglePlaying}
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
                  </button>
                  <button
                    type="button"
                    title={translate('conversation.replay.next')}
                    aria-label={translate('conversation.replay.next')}
                    onClick={() => onStep(1)}
                    disabled={index >= steps.length - 1}
                  >
                    <SkipForward size={15} />
                  </button>
                  <div className="agent-replay__speeds" aria-label={translate('conversation.replay.speed')}>
                    {[0.5, 1, 2, 4].map(value => (
                      <button
                        type="button"
                        className={speed === value ? 'is-active' : ''}
                        key={value}
                        aria-pressed={speed === value}
                        onClick={() => onSpeedChange(value)}
                      >
                        {value}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="agent-replay__timeline" role="list" aria-label={translate('conversation.replay.timeline')}>
                {steps.map((step, stepIndex) => (
                  <button
                    type="button"
                    role="listitem"
                    className={`agent-replay__event ${stepIndex === index ? 'is-active' : ''} ${stepIndex < index ? 'is-past' : ''}`}
                    key={step.id || `${step.runId}-${step.step}`}
                    onClick={() => onSelectStep(stepIndex)}
                    ref={stepIndex === index ? activeItemRef : null}
                  >
                    <span className="agent-replay__event-index">{String(stepIndex + 1).padStart(2, '0')}</span>
                    <span className="agent-replay__event-copy">
                      <strong>{getReplayStepTitle(step, translate)}</strong>
                      <span>{getReplayStepSummary(step, translate)}</span>
                    </span>
                    <span className="agent-replay__event-status">{formatReplayStepDuration(step.durationMs)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function SharedReplayBar({
  run,
  frames,
  index,
  playing,
  speed,
  loading,
  error,
  onSelectStep,
  onStep,
  onTogglePlaying,
  onSpeedChange,
}) {
  const frameCount = frames.length;
  const activeFrame = frames[index] || null;
  const totalElapsed = frameCount
    ? formatReplayElapsed(frames[frameCount - 1]?.offsetMs)
    : '0:00';
  const currentElapsed = formatReplayElapsed(activeFrame?.offsetMs);

  return (
    <section className="workspace-share-replay" aria-label="公开任务回放">
      {loading ? (
        <div className="workspace-share-replay__message" role="status">
          <LoaderCircle size={15} className="chat-message__step-spinner" />
          <span>正在读取任务记录</span>
        </div>
      ) : error ? (
        <div className="workspace-share-replay__message is-error" role="alert">
          <X size={15} />
          <span>{error}</span>
        </div>
      ) : frameCount === 0 ? (
        <div className="workspace-share-replay__message" role="status">
          <Clock3 size={15} />
          <span>这条任务没有可回放的过程记录</span>
        </div>
      ) : (
        <>
          <div className="workspace-share-replay__identity">
            <span>任务回放</span>
            <strong>{run?.title || '分享的任务'}</strong>
          </div>
          <div className="workspace-share-replay__transport">
            <button
              type="button"
              onClick={() => onStep(-1)}
              disabled={index <= 0}
              aria-label="上一步"
            >
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              className="is-primary"
              onClick={onTogglePlaying}
              aria-label={playing ? '暂停回放' : '播放回放'}
            >
              {playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
            </button>
            <button
              type="button"
              onClick={() => onStep(1)}
              disabled={index >= frameCount - 1}
              aria-label="下一步"
            >
              <SkipForward size={16} />
            </button>
            <div className="agent-replay__speeds" aria-label="回放速度">
              {[0.5, 1, 2, 4].map(value => (
                <button
                  key={value}
                  type="button"
                  className={speed === value ? 'is-active' : ''}
                  onClick={() => onSpeedChange(value)}
                  aria-pressed={speed === value}
                >
                  {value}x
                </button>
              ))}
            </div>
          </div>
          <div className="workspace-share-replay__seek">
            <input
              type="range"
              min="0"
              max={frameCount - 1}
              step="1"
              value={Math.min(index, frameCount - 1)}
              onChange={event => onSelectStep(Number(event.target.value))}
              aria-label="任务回放进度"
            />
            <div className="workspace-share-replay__labels">
              <span>{activeFrame?.title || activeFrame?.text || '任务过程'}</span>
              <span>{index + 1} / {frameCount} · {currentElapsed} / {totalElapsed}</span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const WORKSPACE_ICON_NAMES = {
  mark: 'edit_square',
  chat: 'chat_bubble',
  image: 'image',
  storyboard: 'view_carousel',
  video: 'videocam',
  showcase: 'collections',
  spark: 'auto_awesome',
};

function SketchIcon({ name, size = 20 }) {
  return (
    <span className="workspace-material-icon" style={{ fontSize: `${size}px` }} aria-hidden="true">
      {WORKSPACE_ICON_NAMES[name] || WORKSPACE_ICON_NAMES.spark}
    </span>
  );
}

export default function Workspace({ chatOnly = false, sharedReplayToken = '' }) {
  const isPublicShareReplay = Boolean(String(sharedReplayToken || '').trim());
  const { i18n: currentI18n } = useTranslation();
  const w = (key, options) => currentI18n.t(`workspace.${key}`, options);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedConversationId = searchParams.get('conversation') || '';
  const requestedSkill = searchParams.get('skill') || '';
  const requestedReplayRunId = searchParams.get('replayRun') || '';
  const requestedReplayStep = Number(searchParams.get('replayStep'));
  const {
    currentUser,
    authReady,
    credits,
    generationHistory,
    generationJobs,
    logout,
    registerGenerationJob,
  } = useApp();
  const { theme, setTheme } = useTheme();

  const [uploadedImages, setUploadedImages] = useState(() => readLegacyConversationWorkspace().images);
  const [hiddenImageKeys, setHiddenImageKeys] = useState(
    () => readWorkspaceStateCache(getCachedUserId()).hiddenImageKeys,
  );
  const [hiddenImageIds, setHiddenImageIds] = useState(
    () => readWorkspaceStateCache(getCachedUserId()).hiddenImageIds,
  );
  const [uploadedVideos, setUploadedVideos] = useState(() => readLegacyConversationWorkspace().videos);
  const [uploadedFiles, setUploadedFiles] = useState(() => readLegacyConversationWorkspace().files);
  const [agentFileIds, setAgentFileIds] = useState(() => readLegacyConversationWorkspace().agentFileIds);
  const [storyboardShots, setStoryboardShots] = useState(() => readLegacyConversationWorkspace().shots);
  const [referenceAssets, setReferenceAssets] = useState(() => mergeReferenceAssets(readLegacyConversationWorkspace().referenceAssets));
  const [agentOutputs, setAgentOutputs] = useState(() => readLegacyConversationWorkspace().agentOutputs);
  const [selectedImages, setSelectedImages] = useState([]);
  const [locatedImageId, setLocatedImageId] = useState(null);
  // Show the known static model contract immediately. Live provider capability
  // data enriches it after the page has rendered.
  const [videoCapabilities, setVideoCapabilities] = useState(
    () => createUnknownVideoCapabilities('capability_loading'),
  );
  const [videoCapabilitiesError, setVideoCapabilitiesError] = useState(false);
  const [imageVisibleCount, setImageVisibleCount] = useState(IMAGE_PAGE_SIZE);
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [videoPosters, setVideoPosters] = useState({});
  const [editorSelection, setEditorSelection] = useState(null);
  const [editorDeskMode, setEditorDeskMode] = useState('editor');
  const [editorTool, setEditorTool] = useState(null);
  const [editorSelectionRect, setEditorSelectionRect] = useState(null);
  const [pendingImageEditRequest, setPendingImageEditRequest] = useState(null);
  const [editorGenerationKind, setEditorGenerationKind] = useState(null);
  const [isEditorBusy, setIsEditorBusy] = useState(false);
  const [activeShotId, setActiveShotId] = useState(null);
  const [prompt, setPromptState] = useState('');
  const [hasPrompt, setHasPrompt] = useState(false);
  const [generationPermission, setGenerationPermission] = useState(false);
  const [bashPermission, setBashPermission] = useState(false);
  const [editorPrompt, setEditorPromptState] = useState('');
  const [isEditorPromptOpen, setIsEditorPromptOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState(DEFAULT_VIDEO_MODEL);
  const [selectedAspectRatio, setSelectedAspectRatio] = useState(DEFAULT_WORKSPACE_ASPECT_RATIO);
  const [selectedVideoResolution, setSelectedVideoResolution] = useState('720p');
  const [selectedVideoDuration, setSelectedVideoDuration] = useState(5);
  const [messages, setMessages] = useState([]);
  const [replayOpen, setReplayOpen] = useState(isPublicShareReplay);
  const [replayLoading, setReplayLoading] = useState(isPublicShareReplay);
  const [replayError, setReplayError] = useState('');
  const [replayRun, setReplayRun] = useState(null);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const publicReplayFrames = useMemo(
    () => (isPublicShareReplay ? getPublicReplayFrames(replayRun) : []),
    [isPublicShareReplay, replayRun],
  );
  const replayStep = useMemo(
    () => (isPublicShareReplay
      ? getPublicReplayStep(replayRun, publicReplayFrames[replayIndex])
      : getReplaySteps(replayRun)[replayIndex] || null),
    [isPublicShareReplay, publicReplayFrames, replayRun, replayIndex],
  );
  const publicReplayMessages = useMemo(() => {
    if (!isPublicShareReplay || !replayRun?.run) return [];
    return getPublicReplayMessages(replayRun, replayIndex);
  }, [isPublicShareReplay, replayIndex, replayRun]);
  const replayWorkspaceSnapshot = replayOpen
    ? isPublicShareReplay
      ? getPublicReplayWorkspaceSnapshot(replayRun, replayIndex)
      : replayStep?.workspaceAfter || replayStep?.workspaceBefore || null
    : null;
  const displayedStoryboardShots = replayOpen
    ? replayWorkspaceSnapshot?.storyboardShots || []
    : storyboardShots;
  const displayedReferenceAssets = replayOpen
    ? replayWorkspaceSnapshot?.referenceAssets || []
    : referenceAssets;
  const displayedImageAssets = replayOpen
    ? (replayWorkspaceSnapshot?.images || []).map(image => ({
        ...image,
        src: image.url || '',
        imageUrl: image.url || '',
      }))
    : null;
  const displayedVideoAssets = replayOpen
    ? (replayWorkspaceSnapshot?.videos || []).map(video => ({
        ...video,
        src: video.url || '',
      }))
    : null;
  const displayedAgentFiles = replayOpen
    ? (replayWorkspaceSnapshot?.files || [])
      .filter(file => (replayWorkspaceSnapshot?.agentFileIds || []).includes(file.id))
      .map(file => ({ ...file, src: file.url || '' }))
    : null;
  const [notice, setNotice] = useState('');
  const [generationError, setGenerationError] = useState(null);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [showShotForm, setShowShotForm] = useState(false);
  const [shotDraft, setShotDraft] = useState({ title: '', prompt: '' });
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [showConversationList, setShowConversationList] = useState(false);
  const [editingConversationId, setEditingConversationId] = useState(null);
  const [conversationTitleDraft, setConversationTitleDraft] = useState('');
  const [conversationSyncState, setConversationSyncState] = useState('idle');
  const [conversationSyncError, setConversationSyncError] = useState('');
  const [showChatJumpToLatest, setShowChatJumpToLatest] = useState(false);
  const [generatingShotIds, setGeneratingShotIds] = useState([]);
  const [generatingReferenceAssetIds, setGeneratingReferenceAssetIds] = useState([]);
  const [continuityPreparingShotId, setContinuityPreparingShotId] = useState(null);
  const [pendingGenerationShotId, setPendingGenerationShotId] = useState(null);
  const [pendingReferenceAssetId, setPendingReferenceAssetId] = useState(null);
  const [openHeaderMenu, setOpenHeaderMenu] = useState(null);
  const [openComposerMenu, setOpenComposerMenu] = useState(null);
  const [workspaceSettings, setWorkspaceSettings] = useState(
    () => readWorkspaceSettings(getCachedUserId()),
  );
  const imageInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const agentFileInputRef = useRef(null);
  const editorPreviewRef = useRef(null);
  const editorImageRef = useRef(null);
  const editorVideoRef = useRef(null);
  const editorSelectionStartRef = useRef(null);
  const chatScrollRef = useRef(null);
  const chatShouldFollowRef = useRef(true);
  const promptInputRef = useRef(null);
  const editorPromptInputRef = useRef(null);
  const promptRef = useRef('');
  const editorPromptRef = useRef('');
  const imageLocateTimerRef = useRef(null);
  const conversationsReadyRef = useRef(false);
  const conversationsRef = useRef([]);
  const messagesRef = useRef([]);
  const replayRequestKeyRef = useRef('');
  const dirtyConversationIdsRef = useRef(new Set());
  const savedConversationFingerprintsRef = useRef(new Map());
  const conversationSaveTimersRef = useRef(new Map());
  const conversationSavePromisesRef = useRef(new Map());
  const persistConversationRef = useRef(null);
  const agentRunControllerRef = useRef(null);
  const currentUserIdRef = useRef('');
  const workspaceStateReadyRef = useRef(false);
  const workspaceStateDirtyRef = useRef(false);
  const workspaceStateVersionRef = useRef(0);
  const workspaceStateSaveTimerRef = useRef(null);
  const workspaceStateSavePromiseRef = useRef(null);
  const persistWorkspaceStateRef = useRef(null);
  const workspaceStateBaselineRef = useRef('');
  const workspaceStateRef = useRef({
    hiddenImageKeys,
    hiddenImageIds,
    settings: workspaceSettings,
    activeConversationId: null,
  });
  const topbarRef = useRef(null);
  const generationComposerRef = useRef(null);
  const handleSendRef = useRef(null);
  const activeShotPromptRef = useRef({ id: '', prompt: null });
  const registeredAgentFileWritesRef = useRef(new Set());
  const videoPosterRequestsRef = useRef(new Set());
  const {
    compactLayout,
    autoScrollChat,
    carryPreviousTailFrame,
  } = workspaceSettings;
  const currentUserId = String(currentUser?.id || '');

  const setPrompt = useCallback((value) => {
    const nextPrompt = String(value || '');
    promptRef.current = nextPrompt;
    setHasPrompt(Boolean(nextPrompt.trim()));
    setPromptState(nextPrompt);
  }, []);

  useEffect(() => {
    if (!requestedSkill || promptRef.current.trim()) return;
    setPrompt(w('skillHandoff', { name: requestedSkill }));
  }, [requestedSkill, setPrompt, currentI18n]);
  const setEditorPrompt = useCallback((value) => {
    const nextPrompt = String(value || '');
    editorPromptRef.current = nextPrompt;
    setEditorPromptState(nextPrompt);
  }, []);
  const selectedModelId = canonicalWorkspaceModelId(selectedModel);
  const selectedVideoModel = Boolean(selectedModelId) && (
    isVideoModel(selectedModelId)
    || selectedModelId === canonicalWorkspaceModelId(videoCapabilities?.model)
  );
  const selectedImageModel = selectedVideoModel ? DEFAULT_IMAGE_MODEL : selectedModelId;
  const selectedImageModelConfig = getImageModelConfig(selectedImageModel);
  const selectedVideoCapability = videoCapabilities?.models?.find(
    option => canonicalWorkspaceModelId(option.value) === selectedModelId,
  );
  const videoModelOptions = useMemo(() => {
    const capabilityModels = Array.isArray(videoCapabilities?.models)
      ? videoCapabilities.models.filter(option => option?.value)
      : [];
    const capabilityOptions = capabilityModels.map(option => {
      const value = canonicalWorkspaceModelId(option.value);
      return {
        ...option,
        value,
        label: option.label || option.displayName || value,
        shortLabel: option.shortLabel || option.label || option.displayName || value,
        displayName: option.displayName || option.label || value,
        family: option.family || 'video',
        aspectRatios: option.aspectRatios || [],
        available: option.available !== false,
      };
    });
    const seen = new Set();
    return capabilityOptions.filter(option => {
      const value = canonicalWorkspaceModelId(option.value);
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  }, [videoCapabilities]);
  const selectedModelOption = useMemo(
    () => [...videoModelOptions, ...VISIBLE_IMAGE_MODEL_OPTIONS]
      .find(option => canonicalWorkspaceModelId(option.value) === selectedModelId)
      || {
        value: selectedModelId,
        shortLabel: selectedModelId,
        label: selectedModelId,
        capability: '',
      },
    [selectedModelId, videoModelOptions],
  );
  const updateWorkspaceSetting = (key, value) => {
    setWorkspaceSettings(current => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    const handleDocumentPointerDown = (event) => {
      if (!topbarRef.current?.contains(event.target)) {
        setOpenHeaderMenu(null);
      }
      if (!generationComposerRef.current?.contains(event.target)) {
        setOpenComposerMenu(null);
      }
    };
    const handleDocumentKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpenHeaderMenu(null);
        setOpenComposerMenu(null);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === '/') {
        event.preventDefault();
        setOpenHeaderMenu(current => current === 'shortcuts' ? null : 'shortcuts');
        return;
      }
      if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        handleSendRef.current?.();
      }
    };

    document.addEventListener('pointerdown', handleDocumentPointerDown);
    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleDocumentPointerDown);
      document.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, []);

  const activeConversation = conversations.find(conversation => conversation.id === activeConversationId) || null;
  const activeAgentRun = useMemo(() => {
    const activeRun = agentRunControllerRef.current;
    return Boolean(
      activeRun?.controller
      && !activeRun.controller.signal.aborted
      && messages.some(message => (
        message.role === 'assistant'
        && message.id === activeRun.id
        && getAssistantDisplayStatus(message) === 'running'
      )),
    );
  }, [messages]);

  const closeAgentReplay = useCallback(() => {
    setReplayOpen(false);
    setReplayPlaying(false);
  }, []);

  const openAgentReplay = useCallback(async (runId, requestedStepNumber = null) => {
    const normalizedRunId = String(runId || '').trim();
    if (!normalizedRunId) return;
    setReplayOpen(true);
    setReplayLoading(true);
    setReplayError('');
    setReplayRun(null);
    setReplayIndex(0);
    setReplayPlaying(false);
    setReplaySpeed(1);
    try {
      const payload = await api.getAgentRunReplay(normalizedRunId);
      const replay = {
        run: payload?.run || null,
        steps: Array.isArray(payload?.steps) ? payload.steps : [],
        events: Array.isArray(payload?.events) ? payload.events : [],
        artifacts: Array.isArray(payload?.artifacts) ? payload.artifacts : [],
        stats: payload?.stats || null,
        checkpoint: payload?.checkpoint || null,
        workspace: payload?.workspace || null,
      };
      const requestedIndex = Number.isFinite(requestedStepNumber) && requestedStepNumber > 0
        ? replay.steps.findIndex(step => Number(step?.step) === requestedStepNumber)
        : -1;
      setReplayRun(replay);
      setReplayIndex(requestedIndex >= 0 ? requestedIndex : 0);
    } catch (error) {
      setReplayError(error?.message || w('conversation.replay.error'));
    } finally {
      setReplayLoading(false);
    }
  }, [w]);

  useEffect(() => {
    if (!authReady || !requestedReplayRunId) return;
    const replayRequestKey = `${requestedReplayRunId}:${requestedReplayStep}`;
    if (replayRequestKeyRef.current === replayRequestKey) return;
    replayRequestKeyRef.current = replayRequestKey;
    if (requestedReplayRunId === 'sample-replay') {
      try {
        const demoPayload = JSON.parse(localStorage.getItem('pf_agent_replay_demo') || 'null');
        if (!demoPayload || !Array.isArray(demoPayload.steps) || demoPayload.steps.length === 0) {
          setReplayOpen(true);
          setReplayError('示例回放数据不存在，请从 Replay Lab 重新打开');
          return;
        }
        const requestedIndex = Number.isFinite(requestedReplayStep) && requestedReplayStep > 0
          ? demoPayload.steps.findIndex(step => Number(step?.step) === requestedReplayStep)
          : -1;
        setReplayRun(demoPayload);
        setReplayIndex(requestedIndex >= 0 ? requestedIndex : 0);
        setReplayLoading(false);
        setReplayError('');
        setReplayOpen(true);
      } catch (error) {
        setReplayOpen(true);
        setReplayError(`示例回放数据读取失败：${error?.message || '格式错误'}`);
      }
      return;
    }
    openAgentReplay(requestedReplayRunId, requestedReplayStep);
  }, [authReady, openAgentReplay, requestedReplayRunId, requestedReplayStep]);

  useEffect(() => {
    if (!isPublicShareReplay) return undefined;
    let active = true;
    setReplayOpen(true);
    setReplayLoading(true);
    setReplayError('');
    setReplayRun(null);
    setReplayIndex(0);
    setReplayPlaying(false);

    api.getAgentSharedReplay(sharedReplayToken)
      .then(payload => {
        if (
          !payload?.run
          || !Array.isArray(payload.steps)
          || !Array.isArray(payload.timeline)
          || !Array.isArray(payload.frames)
          || !Array.isArray(payload.messages)
        ) {
          throw new Error('公开任务记录不完整，无法回放');
        }
        validatePublicReplayTimeline(payload);
        if (!active) return;
        setReplayIndex(getPublicReplayIndexFromHash(
          window.location.hash,
          getPublicReplayFrames(payload).length,
        ));
        setReplayRun(payload);
      })
      .catch(error => {
        if (!active) return;
        setReplayError(error?.message || '公开任务记录读取失败');
      })
      .finally(() => {
        if (active) setReplayLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isPublicShareReplay, sharedReplayToken]);

  const stepAgentReplay = useCallback((offset) => {
    setReplayIndex(current => {
      const itemCount = isPublicShareReplay
        ? publicReplayFrames.length
        : getReplaySteps(replayRun).length;
      if (itemCount === 0) return 0;
      return Math.min(itemCount - 1, Math.max(0, current + Number(offset || 0)));
    });
    setReplayPlaying(false);
  }, [isPublicShareReplay, publicReplayFrames, replayRun]);

  const selectAgentReplayStep = useCallback((index) => {
    const itemCount = isPublicShareReplay
      ? publicReplayFrames.length
      : getReplaySteps(replayRun).length;
    if (itemCount === 0) return;
    setReplayIndex(Math.min(itemCount - 1, Math.max(0, Number(index) || 0)));
    setReplayPlaying(false);
  }, [isPublicShareReplay, publicReplayFrames, replayRun]);

  const togglePublicReplayPlayback = useCallback(() => {
    if (publicReplayFrames.length === 0) return;
    setReplayIndex(current => (
      current >= publicReplayFrames.length - 1 ? 0 : current
    ));
    setReplayPlaying(current => !current);
  }, [publicReplayFrames.length]);

  useEffect(() => {
    if (!isPublicShareReplay || replayLoading || publicReplayFrames.length === 0) {
      return undefined;
    }
    const handleKeyDown = event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement
        && (
          target.isContentEditable
          || target.closest('input, textarea, select, button, a, [role="slider"]')
        )
      ) return;

      const key = event.key.toLowerCase();
      if (event.code === 'Space' || key === 'k') {
        event.preventDefault();
        togglePublicReplayPlayback();
      } else if (key === 'arrowleft' || key === 'j') {
        event.preventDefault();
        stepAgentReplay(event.shiftKey ? -10 : -1);
      } else if (key === 'arrowright' || key === 'l') {
        event.preventDefault();
        stepAgentReplay(event.shiftKey ? 10 : 1);
      } else if (key === 'home' || key === '0') {
        event.preventDefault();
        selectAgentReplayStep(0);
      } else if (key === 'end') {
        event.preventDefault();
        selectAgentReplayStep(publicReplayFrames.length - 1);
      } else if (['1', '2', '3', '4'].includes(key)) {
        event.preventDefault();
        setReplaySpeed([0, 0.5, 1, 2, 4][Number(key)]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isPublicShareReplay,
    publicReplayFrames.length,
    replayLoading,
    selectAgentReplayStep,
    stepAgentReplay,
    togglePublicReplayPlayback,
  ]);

  useEffect(() => {
    const itemCount = isPublicShareReplay
      ? publicReplayFrames.length
      : getReplaySteps(replayRun).length;
    if (!replayOpen || !replayPlaying || itemCount === 0) return undefined;
    const lastIndex = itemCount - 1;
    if (replayIndex >= lastIndex) return undefined;
    const currentOffset = Number(publicReplayFrames[replayIndex]?.offsetMs);
    const nextOffset = Number(publicReplayFrames[replayIndex + 1]?.offsetMs);
    const delay = isPublicShareReplay
      && Number.isFinite(currentOffset)
      && Number.isFinite(nextOffset)
      ? Math.max(50, (nextOffset - currentOffset) / replaySpeed)
      : Math.max(200, 820 / replaySpeed);
    const timerId = window.setTimeout(() => {
      const nextIndex = replayIndex + 1;
      setReplayIndex(nextIndex);
      if (nextIndex >= lastIndex) setReplayPlaying(false);
    }, delay);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    isPublicShareReplay,
    publicReplayFrames,
    replayIndex,
    replayOpen,
    replayPlaying,
    replayRun,
    replaySpeed,
  ]);

  useEffect(() => {
    if (
      !isPublicShareReplay
      || replayLoading
      || publicReplayFrames.length === 0
    ) return;
    const nextHash = `#step=${Math.min(replayIndex, publicReplayFrames.length - 1) + 1}`;
    if (window.location.hash === nextHash) return;
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}${nextHash}`,
    );
  }, [
    isPublicShareReplay,
    publicReplayFrames.length,
    replayIndex,
    replayLoading,
  ]);

  useEffect(() => {
    if (!isPublicShareReplay || publicReplayFrames.length === 0) return undefined;
    const syncReplayIndex = () => {
      setReplayPlaying(false);
      setReplayIndex(getPublicReplayIndexFromHash(
        window.location.hash,
        publicReplayFrames.length,
      ));
    };
    window.addEventListener('hashchange', syncReplayIndex);
    window.addEventListener('popstate', syncReplayIndex);
    return () => {
      window.removeEventListener('hashchange', syncReplayIndex);
      window.removeEventListener('popstate', syncReplayIndex);
    };
  }, [isPublicShareReplay, publicReplayFrames.length]);

  useEffect(() => {
    const runId = String(replayRun?.run?.id || '');
    if (!replayOpen || !runId) return;
    if (isPublicShareReplay) {
      const activeMessage = document.querySelector(
        '.chat-message[data-replay-active="true"]',
      );
      const activeToolStep = activeMessage?.querySelector(
        '.chat-message__step[data-replay-active-step="true"]',
      );
      (activeToolStep || activeMessage)?.scrollIntoView({
        behavior: replayPlaying ? 'smooth' : 'auto',
        block: 'nearest',
      });
      return;
    }
    const runMessage = Array.from(document.querySelectorAll('.chat-message[data-run-id]'))
      .find(message => message.dataset.runId === runId);
    runMessage?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [isPublicShareReplay, replayOpen, replayPlaying, replayRun?.run?.id, replayIndex]);

  useEffect(() => {
    if (!replayOpen) return;
    if (
      isPublicShareReplay
      && !['tool_call', 'tool_result'].includes(
        publicReplayFrames[replayIndex]?.eventType,
      )
    ) return;
    const selector = getReplayWorkspacePanelSelector(replayStep?.tool);
    if (!selector) return;
    document.querySelector(selector)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });
  }, [
    isPublicShareReplay,
    publicReplayFrames,
    replayOpen,
    replayStep?.tool,
    replayIndex,
  ]);

  const orderedConversations = useMemo(
    () => [...conversations].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
    [conversations],
  );
  const conversationSyncLabel = {
    idle: w('sync.idle'),
    loading: w('sync.loading'),
    saving: w('sync.saving'),
    saved: w('sync.saved'),
    error: w('sync.error'),
    conflict: w('sync.conflict'),
  }[conversationSyncState] || w('sync.idle');
  const conversationSyncTitle = conversationSyncError || conversationSyncLabel;
  const conversationSyncTone = conversationSyncState === 'error' || conversationSyncState === 'conflict'
    ? 'is-error'
    : conversationSyncState === 'saving' || conversationSyncState === 'loading'
      ? 'is-saving'
      : 'is-saved';

  // 工作区资产属于当前对话：切换对话时整组替换，不再写全局 localStorage。
  // 旧版本全局存储只在首次迁移时读一次，读取后即清掉，后续完全以对话快照为准。
  const legacyWorkspaceMigratedRef = useRef(false);

  const applyConversationWorkspace = useCallback((workspace) => {
    const normalized = normalizeConversationWorkspace(workspace);
    setStoryboardShots(normalized.shots);
    setReferenceAssets(mergeReferenceAssets(normalized.referenceAssets));
    setAgentOutputs(normalized.agentOutputs);
    setUploadedImages(normalized.images);
    setUploadedVideos(normalized.videos);
    setUploadedFiles(normalized.files);
    setAgentFileIds(
      normalized.agentFileIds.length > 0
        ? normalized.agentFileIds
        : normalized.files.map(file => file.id).filter(Boolean),
    );
    setHiddenImageKeys([]);
    setHiddenImageIds([]);
  }, []);

  const applyLegacyWorkspaceOnce = useCallback(() => {
    if (legacyWorkspaceMigratedRef.current) return;
    legacyWorkspaceMigratedRef.current = true;
    const legacy = readLegacyConversationWorkspace();
    const hasLegacyContent = ['shots', 'referenceAssets', 'agentOutputs', 'images', 'videos', 'files']
      .some(key => (legacy[key] || []).length > 0);
    if (!hasLegacyContent) {
      clearLegacyWorkspaceStorage();
      return;
    }
    applyConversationWorkspace(legacy);
    clearLegacyWorkspaceStorage();
  }, [applyConversationWorkspace]);

  const queueWorkspaceStateSave = useCallback((delay = 350) => {
    if (!currentUserId) return;
    if (workspaceStateSaveTimerRef.current) {
      window.clearTimeout(workspaceStateSaveTimerRef.current);
    }
    workspaceStateSaveTimerRef.current = window.setTimeout(() => {
      workspaceStateSaveTimerRef.current = null;
      if (!workspaceStateReadyRef.current || !workspaceStateDirtyRef.current) return;
      persistWorkspaceStateRef.current?.();
    }, delay);
  }, [currentUserId]);

  const persistWorkspaceState = useCallback(async () => {
    if (!currentUserId || !workspaceStateReadyRef.current || !workspaceStateDirtyRef.current) return;
    if (workspaceStateSavePromiseRef.current) return workspaceStateSavePromiseRef.current;

    const snapshot = normalizeWorkspaceState({
      ...workspaceStateRef.current,
      version: workspaceStateVersionRef.current,
    });
    const userIdAtRequest = currentUserId;
    let requestSucceeded = false;
    const promise = (async () => {
      try {
        const result = await api.saveWorkspaceState(snapshot);
        if (currentUserIdRef.current !== userIdAtRequest) return;
        const saved = normalizeWorkspaceState(result?.state);
        workspaceStateVersionRef.current = saved.version;
        workspaceStateDirtyRef.current = false;
        requestSucceeded = true;
        workspaceStateBaselineRef.current = JSON.stringify({
          hiddenImageKeys: saved.hiddenImageKeys,
          hiddenImageIds: saved.hiddenImageIds,
          settings: saved.settings,
          activeConversationId: saved.activeConversationId,
        });
        saveWorkspaceStateCache(userIdAtRequest, saved);
      } catch (error) {
        if (error?.status === 409) {
          setConversationSyncState('conflict');
          setConversationSyncError(w('sync.workspaceConflict'));
          setNotice(w('sync.workspaceConflictNotice'));
        } else {
          setConversationSyncState('error');
          setConversationSyncError(error?.message || w('sync.error'));
          setNotice(error?.message || w('sync.error'));
        }
      } finally {
        workspaceStateSavePromiseRef.current = null;
        if (requestSucceeded && workspaceStateDirtyRef.current) queueWorkspaceStateSave(50);
      }
    })();
    workspaceStateSavePromiseRef.current = promise;
    return promise;
  }, [currentUserId, queueWorkspaceStateSave]);

  const queueConversationSave = useCallback((conversationId, delay = 350) => {
    if (!conversationId) return;
    const timers = conversationSaveTimersRef.current;
    const previous = timers.get(conversationId);
    if (previous) window.clearTimeout(previous);
    const timer = window.setTimeout(() => {
      timers.delete(conversationId);
      if (!currentUserId || !conversationsReadyRef.current || !dirtyConversationIdsRef.current.has(conversationId)) return;
      const conversation = conversationsRef.current.find(item => item.id === conversationId);
      if (!conversation) return;
      const fingerprint = conversationContentFingerprint(conversation);
      if (savedConversationFingerprintsRef.current.get(conversationId) === fingerprint) {
        dirtyConversationIdsRef.current.delete(conversationId);
        if (dirtyConversationIdsRef.current.size === 0) {
          setConversationSyncState('saved');
        }
        return;
      }
      persistConversationRef.current?.(conversation);
    }, delay);
    timers.set(conversationId, timer);
  }, [currentUserId]);

  const persistConversation = useCallback(async (conversation) => {
    if (!currentUserId || !conversationsReadyRef.current || !conversation?.id) return;
    const existingPromise = conversationSavePromisesRef.current.get(conversation.id);
    if (existingPromise) return existingPromise;

    const snapshot = {
      id: conversation.id,
      title: conversation.title,
      messages: canonicalMessagesForSave(conversation.messages),
      workspace: normalizeConversationWorkspace(conversation.workspace),
      createdAt: conversation.createdAt,
      version: Number(conversation.version) > 0 ? Number(conversation.version) : undefined,
    };
    const snapshotFingerprint = conversationContentFingerprint(snapshot);
    const userIdAtRequest = currentUserId;
    setConversationSyncState('saving');
    setConversationSyncError('');

    const promise = (async () => {
      try {
        const result = await api.saveWorkspaceConversation(snapshot.id, snapshot);
        if (currentUserIdRef.current !== userIdAtRequest) return;
        const saved = result?.conversation;
        if (!saved?.id) throw new Error(w('sync.error'));

        const latest = conversationsRef.current.find(item => item.id === snapshot.id);
        const unchangedSinceRequest = latest
          && latest.title === snapshot.title
          && latest.version === snapshot.version
          && conversationMessagesEqual(latest.messages, snapshot.messages)
          && conversationWorkspaceEqual(latest.workspace, snapshot.workspace);
        if (unchangedSinceRequest) {
          dirtyConversationIdsRef.current.delete(snapshot.id);
          savedConversationFingerprintsRef.current.set(snapshot.id, snapshotFingerprint);
          setConversations(current => current.map(item => (
            item.id === snapshot.id ? { ...item, ...normalizeRemoteConversations([saved])[0] } : item
          )));
          setConversationSyncState(dirtyConversationIdsRef.current.size > 0 ? 'saving' : 'saved');
        } else {
          dirtyConversationIdsRef.current.add(snapshot.id);
          queueConversationSave(snapshot.id, 50);
        }
      } catch (error) {
        if (error?.status === 409) {
          setConversationSyncState('conflict');
          setConversationSyncError(w('sync.conversationConflict'));
          setNotice(w('notice.loadingConversation'));
        } else {
          setConversationSyncState('error');
          setConversationSyncError(error?.message || w('sync.error'));
          setNotice(error?.message || w('sync.error'));
        }
      } finally {
        if (conversationSavePromisesRef.current.get(snapshot.id) === promise) {
          conversationSavePromisesRef.current.delete(snapshot.id);
        }
      }
    })();
    conversationSavePromisesRef.current.set(conversation.id, promise);
    return promise;
  }, [currentUserId, queueConversationSave]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (!conversationsReadyRef.current || agentRunControllerRef.current?.controller) return;
    const normalized = normalizeStoredMessages(messages);
    if (!conversationMessagesEqual(normalized, messages)) {
      setMessages(normalized);
    }
  }, [messages]);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    persistConversationRef.current = persistConversation;
  }, [persistConversation]);

  useEffect(() => {
    persistWorkspaceStateRef.current = persistWorkspaceState;
  }, [persistWorkspaceState]);

  useEffect(() => {
    workspaceStateRef.current = {
      hiddenImageKeys,
      hiddenImageIds,
      settings: workspaceSettings,
      activeConversationId,
    };
    if (!currentUserId || !workspaceStateReadyRef.current) return;
    const comparable = JSON.stringify(workspaceStateRef.current);
    if (comparable === workspaceStateBaselineRef.current) return;
    workspaceStateDirtyRef.current = true;
    queueWorkspaceStateSave();
    saveWorkspaceStateCache(currentUserId, {
      ...workspaceStateRef.current,
      version: workspaceStateVersionRef.current,
    });
  }, [
    activeConversationId,
    currentUserId,
    hiddenImageIds,
    hiddenImageKeys,
    queueWorkspaceStateSave,
    workspaceSettings,
  ]);

  useEffect(() => {
    if (!autoScrollChat) return;
    const scrollElement = chatScrollRef.current;
    if (!scrollElement) return;
    if (!chatShouldFollowRef.current) {
      setShowChatJumpToLatest(true);
      return;
    }
    window.requestAnimationFrame(() => {
      scrollElement.scrollTo({ top: scrollElement.scrollHeight, behavior: 'auto' });
    });
  }, [messages, autoScrollChat]);

  useEffect(() => {
    chatShouldFollowRef.current = true;
  }, [activeConversationId]);

  const handleChatScroll = useCallback(() => {
    const scrollElement = chatScrollRef.current;
    if (!scrollElement) return;
    const distanceFromBottom = scrollElement.scrollHeight
      - scrollElement.scrollTop
      - scrollElement.clientHeight;
    const isNearBottom = distanceFromBottom <= 28;
    chatShouldFollowRef.current = isNearBottom;
    if (isNearBottom) setShowChatJumpToLatest(false);
  }, []);

  const jumpChatToLatest = useCallback(() => {
    const scrollElement = chatScrollRef.current;
    if (!scrollElement) return;
    chatShouldFollowRef.current = true;
    setShowChatJumpToLatest(false);
    scrollElement.scrollTo({ top: scrollElement.scrollHeight, behavior: 'smooth' });
  }, []);

  const resetChatScroll = useCallback(() => {
    chatShouldFollowRef.current = true;
    setShowChatJumpToLatest(false);
  }, []);

  useEffect(() => {
    if (!locatedImageId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const imageCard = [...document.querySelectorAll('[data-workspace-image-id]')]
        .find(node => node.dataset.workspaceImageId === String(locatedImageId));
      imageCard?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [locatedImageId]);

  useEffect(() => {
    let cancelled = false;
    conversationsReadyRef.current = false;
    workspaceStateReadyRef.current = false;
    workspaceStateDirtyRef.current = false;
    workspaceStateVersionRef.current = 0;
    workspaceStateBaselineRef.current = '';
    dirtyConversationIdsRef.current.clear();
    savedConversationFingerprintsRef.current.clear();
    conversationSaveTimersRef.current.forEach(timer => window.clearTimeout(timer));
    conversationSaveTimersRef.current.clear();
    if (workspaceStateSaveTimerRef.current) {
      window.clearTimeout(workspaceStateSaveTimerRef.current);
      workspaceStateSaveTimerRef.current = null;
    }
    setEditingConversationId(null);
    setConversationTitleDraft('');

    if (!authReady) {
      setConversationSyncState('idle');
      setConversationSyncError('');
      return () => { cancelled = true; };
    }

    if (!currentUserId) {
      setConversations([]);
      setActiveConversationId(null);
      setMessages([]);
      applyConversationWorkspace(null);
      setHiddenImageKeys([]);
      setHiddenImageIds([]);
      setWorkspaceSettings({ ...DEFAULT_WORKSPACE_SETTINGS });
      setConversationSyncState('idle');
      setConversationSyncError('');
      return () => { cancelled = true; };
    }

    const loadConversations = async () => {
      const local = readConversations(currentUserId);
      const localWorkspaceState = readWorkspaceStateCache(currentUserId);
      let nextWorkspaceState = localWorkspaceState;
      let workspaceStateError = null;
      let conversationsReadSuccessfully = false;
      const workspaceStateRequest = withWorkspaceTimeout(
        api.getWorkspaceState(),
        15000,
        w('sync.loadTimeout'),
      );
      const conversationsRequest = withWorkspaceTimeout(
        api.getWorkspaceConversations(),
        15000,
        w('sync.loadTimeout'),
      );
      setConversationSyncState('loading');
      setConversationSyncError('');

      try {
        const result = await workspaceStateRequest;
        if (cancelled) return;
        const remoteState = normalizeWorkspaceState(result?.state);
        nextWorkspaceState = remoteState.version === 0 && localWorkspaceState.version === 0
          ? {
            ...remoteState,
            hiddenImageKeys: localWorkspaceState.hiddenImageKeys,
            hiddenImageIds: localWorkspaceState.hiddenImageIds,
            settings: localWorkspaceState.settings,
            activeConversationId: remoteState.activeConversationId || localWorkspaceState.activeConversationId,
          }
          : remoteState;
      } catch (error) {
        workspaceStateError = error;
      }

      let nextConversations;
      try {
        const result = await conversationsRequest;
        if (cancelled) return;
        conversationsReadSuccessfully = true;
        nextConversations = normalizeRemoteConversations(result?.conversations);

        const remoteIds = new Set(nextConversations.map(conversation => conversation.id));
        const pendingLocal = local.filter(conversation => !remoteIds.has(conversation.id));
        const importedLocalIds = new Set(pendingLocal.map(conversation => conversation.id));
        if (pendingLocal.length > 0) {
          try {
            const imported = await api.importWorkspaceConversations(pendingLocal);
            nextConversations = normalizeRemoteConversations(imported?.conversations);
          } catch (error) {
            if (cancelled) return;
            nextConversations = [...nextConversations, ...pendingLocal]
              .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
              .slice(0, 200);
            pendingLocal.forEach(conversation => dirtyConversationIdsRef.current.add(conversation.id));
            setConversationSyncState('error');
            setConversationSyncError(error?.message || w('sync.error'));
            setNotice(error?.message || w('sync.error'));
          }
        }
        const mergedSnapshots = mergeConversationSnapshots(nextConversations, local, importedLocalIds);
        nextConversations = mergedSnapshots.conversations;
        mergedSnapshots.localWins.forEach(id => dirtyConversationIdsRef.current.add(id));
      } catch (error) {
        if (cancelled) return;
        nextConversations = local;
        setConversationSyncState('error');
        setConversationSyncError(error?.message || w('sync.error'));
        setNotice(error?.message || w('sync.error'));
      }

      if (cancelled) return;
      if (conversationsReadSuccessfully && (!nextConversations || nextConversations.length === 0)) {
        nextConversations = [createConversation()];
        dirtyConversationIdsRef.current.add(nextConversations[0].id);
      }
      const nextActive = nextConversations.find(conversation => (
        conversation.id === requestedConversationId
      )) || nextConversations.find(conversation => (
        conversation.id === nextWorkspaceState.activeConversationId
      )) || nextConversations[0] || null;
      workspaceStateVersionRef.current = nextWorkspaceState.version;
      workspaceStateDirtyRef.current = nextWorkspaceState.version === 0 && !workspaceStateError;
      workspaceStateRef.current = {
        hiddenImageKeys: nextWorkspaceState.hiddenImageKeys,
        hiddenImageIds: nextWorkspaceState.hiddenImageIds,
        settings: nextWorkspaceState.settings,
        activeConversationId: nextActive?.id || null,
      };
      workspaceStateBaselineRef.current = JSON.stringify(workspaceStateRef.current);
      setHiddenImageKeys(nextWorkspaceState.hiddenImageKeys);
      setHiddenImageIds(nextWorkspaceState.hiddenImageIds);
      setWorkspaceSettings(nextWorkspaceState.settings);
      setConversations(nextConversations);
      nextConversations.forEach(conversation => {
        if (!dirtyConversationIdsRef.current.has(conversation.id)) {
          savedConversationFingerprintsRef.current.set(
            conversation.id,
            conversationContentFingerprint(conversation),
          );
        }
      });
      setActiveConversationId(nextActive?.id || null);
      setMessages(nextActive?.messages || []);
      applyConversationWorkspace(nextActive?.workspace || null);
      applyLegacyWorkspaceOnce();
      conversationsReadyRef.current = true;
      workspaceStateReadyRef.current = true;
      saveWorkspaceStateCache(currentUserId, {
        ...nextWorkspaceState,
        activeConversationId: nextActive?.id || null,
      });
      if (workspaceStateError) {
        setConversationSyncState('error');
        setConversationSyncError(workspaceStateError?.message || w('sync.error'));
        setNotice(workspaceStateError?.message || w('sync.error'));
      } else if (!conversationsReadSuccessfully) {
        // Keep the load error visible instead of replacing a failed cloud read
        // with a new empty conversation that looks successfully persisted.
        setConversationSyncState('error');
      } else if (dirtyConversationIdsRef.current.size === 0 && !workspaceStateDirtyRef.current) {
        setConversationSyncState('saved');
      } else {
        dirtyConversationIdsRef.current.forEach(id => queueConversationSave(id, 50));
        if (workspaceStateDirtyRef.current) queueWorkspaceStateSave(50);
      }
    };

    loadConversations();
    return () => { cancelled = true; };
  }, [
    authReady,
    currentUserId,
    requestedConversationId,
    queueConversationSave,
    queueWorkspaceStateSave,
    applyConversationWorkspace,
    applyLegacyWorkspaceOnce,
  ]);

  useEffect(() => {
    if (!currentUserId || !conversationsReadyRef.current) return;
    if (!saveConversationCache(currentUserId, conversations)) {
      console.warn('[workspace] local conversation cache write failed; cloud storage remains authoritative');
    }
  }, [conversations, currentUserId]);

  useEffect(() => {
    if (!currentUserId || !conversationsReadyRef.current || !activeConversationId) return undefined;
    const persistCurrentWorkspaceToCache = () => {
      const activeConversation = conversationsRef.current.find(
        conversation => conversation.id === activeConversationId,
      );
      if (!activeConversation) return;
      const nextWorkspace = buildConversationWorkspace({
        storyboardShots,
        referenceAssets,
        agentOutputs,
        uploadedImages,
        uploadedVideos,
        uploadedFiles,
        agentFileIds,
        videoStudio: activeConversation.workspace?.videoStudio || null,
      });
      const nextConversations = conversationsRef.current.map(conversation => (
        conversation.id === activeConversationId
          ? {
            ...conversation,
            messages: canonicalMessagesForSave(messagesRef.current),
            workspace: nextWorkspace,
            updatedAt: new Date().toISOString(),
          }
          : conversation
      ));
      saveConversationCache(currentUserIdRef.current || currentUserId, nextConversations);
    };
    window.addEventListener('pagehide', persistCurrentWorkspaceToCache);
    return () => window.removeEventListener('pagehide', persistCurrentWorkspaceToCache);
  }, [
    activeConversationId,
    agentFileIds,
    agentOutputs,
    currentUserId,
    referenceAssets,
    storyboardShots,
    uploadedFiles,
    uploadedImages,
    uploadedVideos,
  ]);

  useEffect(() => {
    if (!currentUserId || !conversationsReadyRef.current || !activeConversationId) return;
    const activeConversation = conversationsRef.current.find(
      conversation => conversation.id === activeConversationId,
    );
    if (!activeConversation) return;
    const nextTitle = activeConversation.title === w('conversation.new')
      ? getConversationTitle(messages, activeConversation.title)
      : activeConversation.title;
    const sameMessages = conversationMessagesEqual(activeConversation.messages, messages);
    const nextWorkspace = buildConversationWorkspace({
      storyboardShots,
      referenceAssets,
      agentOutputs,
      uploadedImages,
      uploadedVideos,
      uploadedFiles,
      agentFileIds,
      videoStudio: activeConversation.workspace?.videoStudio || null,
    });
    const sameWorkspace = conversationWorkspaceEqual(activeConversation.workspace, nextWorkspace);
    if (sameMessages && sameWorkspace && nextTitle === activeConversation.title) return;

    // 工作区资产里同样存在瞬态：视频任务运行期间 pollVideoTasks 每 5s 更新一次
    // agentOutputs，如果任由它触发全量保存，长任务期间就会无意义地反复写库。
    // 规则：workspace 变化且“只有瞬态字段变了”时不标 dirty，瞬态照常更新到
    // 本地 conversations（UI 需要它），但不排队保存；任务终结时 pending →
    // completed/failed，meta/status 持久字段变化自然触发一次真实保存。
    const hasTransientOnlyChange = sameMessages
      && !sameWorkspace
      && conversationWorkspaceEqual(
        stripTransientWorkspace(activeConversation.workspace),
        stripTransientWorkspace(nextWorkspace),
      );
    if (hasTransientOnlyChange) {
      setConversations(current => current.map(conversation => (
        conversation.id === activeConversationId
          ? { ...conversation, workspace: nextWorkspace }
          : conversation
      )));
      return;
    }

    dirtyConversationIdsRef.current.add(activeConversationId);
    setConversations(current => current.map(conversation => (
      conversation.id === activeConversationId
        ? {
          ...conversation,
          title: nextTitle,
          messages,
          workspace: sameWorkspace ? conversation.workspace : nextWorkspace,
          updatedAt: new Date().toISOString(),
        }
        : conversation
    )));
    queueConversationSave(activeConversationId);
  }, [messages, storyboardShots, referenceAssets, agentOutputs, uploadedImages, uploadedVideos, uploadedFiles, agentFileIds, activeConversationId, currentUserId, queueConversationSave]);

  useEffect(() => {
    let cancelled = false;
    api.getCreativeVideoCapabilities()
      .then(result => {
        if (cancelled) return;
        const rawCapabilities = result?.capabilities;
        if (
          !Array.isArray(rawCapabilities?.models)
        ) {
          throw new Error(w('system.videoCapabilityError'));
        }
        const capabilities = mergeVideoCapabilities(rawCapabilities);
        setVideoCapabilities(capabilities);
        setVideoCapabilitiesError(false);
        setSelectedModel(current => {
          const currentModel = canonicalWorkspaceModelId(current);
          const currentIsAvailable = capabilities.models.some(option => (
            option.available !== false
            && canonicalWorkspaceModelId(option.value) === currentModel
          ));
          if (currentIsAvailable) return currentModel;
          const firstAvailableModel = capabilities.models.find(option => option.available !== false);
          return canonicalWorkspaceModelId(
            capabilities.defaultModel
              || capabilities.model
              || firstAvailableModel?.value
              || currentModel,
          );
        });
      })
      .catch(() => {
        if (cancelled) return;
        // A failed capability probe is not proof that every model is down.
        // Keep the static contract usable and let the backend perform
        // provider failover when the generation request is submitted.
        setVideoCapabilities(current => current || createUnknownVideoCapabilities());
        setVideoCapabilitiesError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 图片区 = 当前对话上传的图 + 当前对话产生的生成产物。
  // generationHistory 是用户级全局数据（含其他对话/功能页的产物），
  // 老数据没有 conversationId 时，只放行能和当前分镜/参考资产对上的条目。
  const conversationGenerationHistory = useMemo(() => {
    if (!activeConversationId) return [];
    const referenceAssetIds = new Set(
      referenceAssets
        .map(asset => String(asset?.id || '').trim())
        .filter(Boolean),
    );
    const storyboardShotIds = new Set(
      storyboardShots
        .map(shot => String(shot?.id || '').trim())
        .filter(Boolean),
    );
    return generationHistory.filter(item => {
      if (item?.conversationId) return item.conversationId === activeConversationId;
      const referenceAssetId = String(
        item?.referenceAssetId
        || item?.generationOptions?.referenceAssetId
        || '',
      ).trim();
      const storyboardShotId = String(
        item?.storyboardShotId
        || item?.generationOptions?.storyboardShotId
        || '',
      ).trim();
      return referenceAssetIds.has(referenceAssetId) || storyboardShotIds.has(storyboardShotId);
    });
  }, [generationHistory, activeConversationId, referenceAssets, storyboardShots]);

  const imageAssets = useMemo(() => {
    const sourceLabels = {
      generated: i18n.t('workspace.asset.sourceGenerated'),
      cropped: i18n.t('workspace.asset.sourceCropped'),
      tailFrame: i18n.t('workspace.asset.sourceTailFrame'),
      uploaded: i18n.t('workspace.asset.sourceUploaded'),
    };
    const uploaded = uploadedImages.map(image => {
      const sourceType = image?.sourceType || getStoredImageSourceType(image);
      const sourceShotId = image?.sourceShotId || image?.storyboardShotId || '';
      const sourceShot = sourceShotId
        ? storyboardShots.find(shot => String(shot?.id || '').trim() === String(sourceShotId).trim())
        : null;
      const sourceShotScene = image?.sourceShotScene || sourceShot?.scene || '';
      const tailFrameAlias = sourceType === 'tailFrame' && (sourceShotScene || sourceShotId)
        ? getStoryboardTailFrameAlias({
          scene: sourceShotScene,
          id: sourceShotId,
        })
        : '';
      return {
        ...image,
        title: stripImageSourceSuffix(image?.title) || i18n.t('workspace.asset.imageNameFallback'),
        meta: sourceLabels[sourceType] || sourceLabels.uploaded,
        sourceType,
        ...(sourceShotScene ? { sourceShotScene } : {}),
        ...(tailFrameAlias ? {
          name: image?.name || tailFrameAlias,
          mention: image?.mention || `@${tailFrameAlias}`,
        } : {}),
      };
    });
    const generatedItems = conversationGenerationHistory.filter(item => item?.imageUrl);
    const versionCounts = new Map();
    generatedItems.forEach(item => {
      const groupKey = getGeneratedImageVersionGroupKey(item);
      versionCounts.set(groupKey, (versionCounts.get(groupKey) || 0) + 1);
    });
    const versionIndexes = new Map();
    const generated = generatedItems.map(item => {
      const versionGroupKey = getGeneratedImageVersionGroupKey(item);
      const versionIndex = versionIndexes.get(versionGroupKey) || 0;
      versionIndexes.set(versionGroupKey, versionIndex + 1);
      const versionCount = versionCounts.get(versionGroupKey) || 1;
      return {
        id: `history-${item.id}`,
        title: getGeneratedImageTitle(item, {
          referenceAssets,
          storyboardShots,
          fallback: i18n.t('workspace.asset.imageNameFallback'),
        }),
        meta: sourceLabels.generated,
        src: item.imageUrl,
        imageUrl: item.imageUrl,
        sourceType: 'generated',
        prompt: item.prompt || item.generationPrompt || '',
        referenceAssetId: item.referenceAssetId || item.generationOptions?.referenceAssetId || '',
        referenceAssetIds: item.referenceAssetIds || item.generationOptions?.referenceAssetIds || [],
        storyboardShotId: item.storyboardShotId || item.generationOptions?.storyboardShotId || '',
        sourceChannel: item.sourceChannel || '',
        versionGroupKey,
        version: versionCount - versionIndex,
        versionCount,
      };
    });
    const hiddenKeys = new Set(hiddenImageKeys);
    const all = [...uploaded, ...generated];
    const seen = new Set();
    return all.filter(item => {
      const key = item.imageUrl || item.src;
      if (
        !key
        || hiddenImageIds.includes(item.id)
        || hiddenKeys.has(key)
        || seen.has(key)
      ) return false;
      seen.add(key);
      return true;
    });
  }, [
    conversationGenerationHistory,
    hiddenImageIds,
    hiddenImageKeys,
    referenceAssets,
    storyboardShots,
    uploadedImages,
    i18n.language,
  ]);

  const visibleImageAssets = useMemo(() => {
    const source = displayedImageAssets || imageAssets;
    return source.filter((image, index) => (
      index < imageVisibleCount
      || (replayOpen
        ? replayWorkspaceSnapshot?.selectedImageIds?.includes(image.id)
        : selectedImages.includes(image.id))
    ));
  }, [
    displayedImageAssets,
    imageAssets,
    imageVisibleCount,
    replayOpen,
    replayWorkspaceSnapshot,
    selectedImages,
  ]);
  const canLoadMoreImages = imageVisibleCount < (displayedImageAssets || imageAssets).length;
  const activeShot = storyboardShots.find(shot => shot.id === activeShotId) || storyboardShots[0] || null;
  const activeImageAssets = useMemo(
    () => imageAssets.filter(image => selectedImages.includes(image.id)),
    [imageAssets, selectedImages],
  );
  // clip 是本地工作区状态，不应因为能力接口暂时失败而无法装填。
  const getShotReferenceAssetRecords = useCallback((shot) => {
    const shotReferenceAssetIds = new Set(
      (Array.isArray(shot?.referenceAssetIds) ? shot.referenceAssetIds : [])
        .map(value => String(value || '').trim())
        .filter(Boolean),
    );
    const shotReferenceAssetKeys = new Set(
      (Array.isArray(shot?.referenceAssetKeys) ? shot.referenceAssetKeys : [])
        .map(normalizeReferenceAssetKey)
        .filter(Boolean),
    );
    const structuredReferences = referenceAssets.filter(asset => (
      shotReferenceAssetIds.has(String(asset?.id || '').trim())
      || shotReferenceAssetKeys.has(String(asset?.key || '').trim().toLowerCase())
    ));
    return structuredReferences;
  }, [referenceAssets]);
  const getShotReferenceAssets = useCallback((shot) => {
    const structuredReferences = getShotReferenceAssetRecords(shot);
    const hasStructuredReferenceAssets = (
      (Array.isArray(shot?.referenceAssetIds) && shot.referenceAssetIds.length > 0)
      || (Array.isArray(shot?.referenceAssetKeys) && shot.referenceAssetKeys.length > 0)
    );
    const references = Array.isArray(shot?.referenceImages) && shot.referenceImages.length > 0
      ? shot.referenceImages
      : shot?.referenceImageUrl
        ? [{ url: shot.referenceImageUrl, title: shot.referenceImageTitle || '' }]
        : [];
    const explicitReferences = references
      .map(reference => imageAssets.find(image => (
        (image.src || image.imageUrl) === reference?.url
      )))
      .filter(Boolean);
    const structuredImages = structuredReferences
      .map(asset => findCompletedImageForReferenceAsset(asset, imageAssets, generationHistory))
      .filter(Boolean);
    const legacyMentionImages = hasStructuredReferenceAssets
      ? []
      : extractShotReferenceMentionTags(
        `${shot?.prompt || ''}\n${shot?.referenceMentionText || ''}`,
      )
        .map(mentionName => findImageForReferenceMention(mentionName, {
          imageAssets,
          referenceAssets,
          generationHistory,
        }))
        .filter(Boolean);
    return [...structuredImages, ...explicitReferences, ...legacyMentionImages]
      .filter((image, index, list) => list.findIndex(item => item.id === image.id) === index);
  }, [generationHistory, getShotReferenceAssetRecords, imageAssets, referenceAssets]);
  const videoAssets = useMemo(() => {
    const generated = agentOutputs
      .filter(output => output?.type === 'video' && !isMissingVideoSource(output?.src))
      .map(output => ({
        ...output,
        title: output.title || output.label || w('asset.agentVideo'),
      }));
    const all = [...uploadedVideos, ...generated];
    const seen = new Set();
    return all.filter(video => {
      const key = video?.src;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [agentOutputs, uploadedVideos]);
  const getShotContinuity = useCallback((shot, enabled = carryPreviousTailFrame) => getStoryboardContinuityContext({
    shots: storyboardShots,
    shot,
    videos: videoAssets,
    outputs: agentOutputs,
    images: imageAssets,
    enabled,
    mode: getStoryboardContinuityMode(selectedVideoCapability),
  }), [
    agentOutputs,
    carryPreviousTailFrame,
    imageAssets,
    selectedVideoCapability,
    storyboardShots,
    videoAssets,
  ]);
  const getShotEditorPrompt = useCallback((shot, promptText, enabled = carryPreviousTailFrame) => {
    const text = String(promptText || '').trim();
    const continuity = getShotContinuity(shot, enabled);
    return continuity.enabled && continuity.available && continuity.tailFrameMention
      ? ensureStoryboardTailFrameMention(text, continuity.tailFrameMention)
      : text;
  }, [carryPreviousTailFrame, getShotContinuity]);

  useEffect(() => {
    const candidates = videoAssets.filter(video => {
      const source = String(video?.src || '').trim();
      const poster = video?.poster || video?.thumbnail || video?.thumbnailUrl;
      const key = `${video?.id || ''}:${source}`;
      return Boolean(source)
        && !poster
        && !videoPosters[key]
        && !videoPosterRequestsRef.current.has(key);
    });
    if (candidates.length === 0) return undefined;

    candidates.forEach(video => {
      const source = String(video.src || '').trim();
      const key = `${video.id || ''}:${source}`;
      videoPosterRequestsRef.current.add(key);
      captureVideoPoster(source)
        .then(poster => {
          if (!poster) return;
          setVideoPosters(current => (
            current[key] ? current : { ...current, [key]: poster }
          ));
          setUploadedVideos(current => current.map(item => (
            item.id === video.id ? { ...item, poster, thumbnailUrl: poster } : item
          )));
          setAgentOutputs(current => current.map(item => (
            item.id === video.id ? { ...item, poster, thumbnailUrl: poster } : item
          )));
        })
        .catch(error => {
          console.warn(`[workspace] video poster unavailable for ${key}: ${error.message}`);
        })
        .finally(() => {
          videoPosterRequestsRef.current.delete(key);
        });
    });

    return undefined;
  }, [videoAssets]);

  const workspaceVideoAssets = displayedVideoAssets || videoAssets;
  const activeVideo = videoAssets.find(video => video.id === selectedVideo) || null;
  const agentFiles = useMemo(
    () => uploadedFiles.filter(file => agentFileIds.includes(file.id)),
    [agentFileIds, uploadedFiles],
  );
  const workspaceAgentFiles = displayedAgentFiles || agentFiles;
  const activeVideoJobs = useMemo(() => agentOutputs
    .filter(output => (
      output?.type === 'video'
      && output.videoJobId
      && isMissingVideoSource(output.src)
      && output.status !== 'failed'
    ))
    .map(output => ({
      id: output.id || `video-${output.videoJobId}`,
      kind: 'video',
      status: output.status || 'queued',
      title: output.title || output.label || w('asset.videoTask'),
      prompt: output.prompt || w('asset.videoWaiting'),
      model: output.model || w('asset.videoModel'),
      createdAt: output.createdAt,
      jobId: output.videoJobId,
      meta: output.duration ? w('queue.videoMeta', { duration: output.duration }) : w('queue.video'),
    })), [agentOutputs]);
  const editorQueueItems = useMemo(() => [
    ...generationJobs.map(job => ({
      id: job.id,
      kind: 'image',
      status: job.status || 'queued',
      title: job.prompt?.trim() || w('asset.imageTask'),
      prompt: job.prompt?.trim() || w('asset.imageWaiting'),
      model: job.model || w('asset.imageModel'),
      createdAt: job.queuedAt || job.createdAt,
      jobId: job.id,
      meta: job.referenceImageUrl || job.mode === 'edit' ? w('queue.editMeta') : w('queue.imageMeta'),
    })),
    ...activeVideoJobs,
  ].sort((a, b) => {
    const first = new Date(a.createdAt || 0).getTime();
    const second = new Date(b.createdAt || 0).getTime();
    return second - first;
  }), [activeVideoJobs, generationJobs]);
  const visibleEditorQueueItems = replayOpen ? [] : editorQueueItems;
  const pendingShotRequests = useMemo(() => storyboardShots.map(shot => {
    const promptText = String(shot?.prompt || shot?.description || '').trim();
    const referenceAssetRecords = getShotReferenceAssetRecords(shot);
    const referenceAssets = getShotReferenceAssets(shot);
    const missingReferenceAssets = referenceAssetRecords.filter(asset => (
      !findCompletedImageForReferenceAsset(asset, imageAssets, generationHistory)
    ));
    const completedImages = promptText
      ? conversationGenerationHistory.filter(item => (
        item?.imageUrl
        && String(item.storyboardShotId || item.generationOptions?.storyboardShotId || '').trim() === shot.id
      ))
      : [];
    const completedImage = completedImages[0] || null;
    const completedVideo = agentOutputs.find(output => (
      output?.type === 'video'
      && output?.shotId === shot.id
      && !isMissingVideoSource(output.src)
    )) || null;
    const activeVideoJob = agentOutputs.find(output => (
      output?.type === 'video'
      && output?.shotId === shot.id
      && output.videoJobId
      && isMissingVideoSource(output.src)
      && output.status !== 'failed'
    )) || null;
    const activeJob = promptText
      ? generationJobs.find(job => (
        String(job?.generationOptions?.storyboardShotId || '').trim() === shot.id
      ))
      : null;
    const isGenerating = generatingShotIds.includes(shot.id) || Boolean(activeJob) || Boolean(activeVideoJob);
    return {
      id: `generation-request-${shot.id}`,
      shot,
      prompt: promptText,
      referenceAssetRecords,
      referenceAssets,
      missingReferenceAssets,
      completedImages,
      completedImage,
      completedVideo,
      activeJob,
      status: completedImage || completedVideo
        ? 'completed'
        : isGenerating
          ? 'generating'
          : 'ready',
    };
  }), [
    agentOutputs,
    conversationGenerationHistory,
    generationJobs,
    generatingShotIds,
    getShotReferenceAssetRecords,
    getShotReferenceAssets,
    imageAssets,
    storyboardShots,
  ]);
  const referenceImageRequests = useMemo(() => referenceAssets.map(asset => {
    const promptText = String(asset?.prompt || '').trim();
    const completedImage = findCompletedImageForReferenceAsset(
      asset,
      imageAssets,
      generationHistory,
    );
    const activeJob = promptText
      ? generationJobs.find(job => (
        String(job?.referenceAssetId || job?.generationOptions?.referenceAssetId || '').trim() === String(asset.id)
      ))
      : null;
    const isGenerating = generatingReferenceAssetIds.includes(asset.id) || Boolean(activeJob);
    return {
      id: `reference-request-${asset.id}`,
      asset,
      prompt: promptText,
      completedImage,
      activeJob,
      status: completedImage ? 'completed' : isGenerating ? 'generating' : 'ready',
    };
  }), [generationHistory, generationJobs, generatingReferenceAssetIds, imageAssets, referenceAssets]);
  const pendingGenerationRequest = useMemo(
    () => {
      if (pendingGenerationShotId == null) return null;
      const shot = storyboardShots.find(item => String(item.id) === String(pendingGenerationShotId));
      if (!shot) return null;
      const request = pendingShotRequests.find(
        item => String(item.shot.id) === String(pendingGenerationShotId),
      );
      return {
        ...request,
        id: request?.id || `generation-request-${shot.id}`,
        shot,
        prompt: request?.prompt || shot.videoPrompt || shot.prompt || shot.description || '',
        referenceAssets: request?.referenceAssets || getShotReferenceAssets(shot),
        status: 'ready',
      };
    },
    [getShotReferenceAssets, pendingGenerationShotId, pendingShotRequests, storyboardShots],
  );
  const pendingReferenceImageRequest = useMemo(
    () => referenceImageRequests.find(request => request.asset.id === pendingReferenceAssetId) || null,
    [pendingReferenceAssetId, referenceImageRequests],
  );
  const findReferenceAssetForMention = useCallback(
    mentionName => findReferenceAssetByMention(mentionName, referenceAssets),
    [referenceAssets],
  );
  const findImageForMention = useCallback((mentionName) => {
    return findImageForReferenceMention(mentionName, {
      imageAssets,
      referenceAssets,
      generationHistory,
    });
  }, [generationHistory, imageAssets, referenceAssets]);
  const findVideoForMention = useCallback((mentionName) => {
    const normalizedMentionName = normalizeReferenceMentionName(mentionName);
    if (!normalizedMentionName) return null;
    const exactMatch = videoAssets.find(video => [
      video?.title,
      video?.name,
      video?.label,
    ].map(normalizeReferenceMentionName).filter(Boolean).includes(normalizedMentionName));
    if (exactMatch) return exactMatch;
    return videoAssets.find(video => [
      video?.title,
      video?.name,
      video?.label,
    ].map(normalizeReferenceMentionName).filter(Boolean).some(alias => (
      alias.includes(normalizedMentionName) || normalizedMentionName.includes(alias)
    ))) || null;
  }, [videoAssets]);
  const resolvePromptMention = useCallback((mentionName) => ({
    asset: findReferenceAssetForMention(mentionName),
    image: findImageForMention(mentionName),
    video: findVideoForMention(mentionName),
  }), [findImageForMention, findReferenceAssetForMention, findVideoForMention]);
  const getPromptReferenceImages = useCallback((value) => {
    const resolved = extractReferenceMentionTokens(value)
      .map(mention => findImageForMention(mention))
      .filter(Boolean);
    return [...new Map(resolved.map(image => [image.id, image])).values()];
  }, [findImageForMention]);
  const getPromptReferenceVideos = useCallback((value) => {
    const resolved = extractReferenceMentionTokens(value)
      .map(mention => findVideoForMention(mention))
      .filter(Boolean);
    return [...new Map(resolved.map(video => [video.id, video])).values()];
  }, [findVideoForMention]);
  const capabilityPrompt = pendingGenerationRequest ? editorPrompt : prompt;
  const capabilityImageReferences = pendingGenerationRequest
    ? pendingGenerationRequest.referenceAssets || []
    : getPromptReferenceImages(capabilityPrompt);
  const capabilityVideoReferences = getPromptReferenceVideos(capabilityPrompt);
  const capabilityAudioReferences = [...new Map(
    extractReferenceMentionTokens(capabilityPrompt)
      .map(mention => findReferenceAssetForMention(mention))
      .filter(asset => String(asset?.type || '').toLowerCase() === 'audio')
      .map(asset => [asset.id || asset.key || asset.name, asset]),
  ).values()];
  const videoReferenceCounts = {
    images: new Set(capabilityImageReferences
      .map(asset => asset?.id || asset?.src || asset?.imageUrl || asset?.url)
      .filter(Boolean)).size,
    videos: new Set(capabilityVideoReferences
      .map(asset => asset?.id || asset?.src || asset?.videoUrl || asset?.url)
      .filter(Boolean)).size,
    audios: capabilityAudioReferences.length,
  };
  const videoProviderCapabilities = new Map(
    (selectedVideoCapability?.providers || [])
      .map(provider => [provider.provider, provider]),
  );
  const videoCombinations = (selectedVideoCapability?.combinations || []).flatMap(combination => {
    const providers = (combination.providers || []).filter(providerId => {
      const provider = videoProviderCapabilities.get(providerId);
      if (!provider) return false;
      const supportsCount = (count, supported, maximum) => count === 0 || (
        supported && (maximum === null ? count === 1 : count <= maximum)
      );
      if (!supportsCount(
        videoReferenceCounts.images,
        provider.supportsReferenceImages,
        provider.maxReferenceImages,
      )) return false;
      if (!supportsCount(
        videoReferenceCounts.videos,
        provider.supportsReferenceVideos,
        provider.maxReferenceVideos,
      )) return false;
      if (!supportsCount(
        videoReferenceCounts.audios,
        provider.supportsReferenceAudio,
        provider.maxReferenceAudios,
      )) return false;
      const totalReferences = videoReferenceCounts.images
        + videoReferenceCounts.videos
        + videoReferenceCounts.audios;
      if (provider.maxReferenceTotal !== null && totalReferences > provider.maxReferenceTotal) {
        return false;
      }
      if (videoReferenceCounts.videos > 0
        && videoReferenceCounts.images === 0
        && provider.referenceVideoRequiresImage) return false;
      if (videoReferenceCounts.audios > 0
        && videoReferenceCounts.images === 0
        && provider.referenceAudioRequiresImage) return false;
      return true;
    });
    const durations = [...new Set(providers.flatMap(providerId => (
      combination.providerDurations?.[providerId] || []
    )))].sort((left, right) => left - right);
    return providers.length > 0 && durations.length > 0
      ? [{ ...combination, providers, durations }]
      : [];
  });
  const availableAspectRatios = selectedVideoModel
    ? [...new Set(videoCombinations.map(item => item.aspectRatio))]
    : selectedImageModelConfig.aspectRatios || OPENAI_ASPECT_RATIOS;
  const activeAspectRatio = availableAspectRatios.includes(selectedAspectRatio)
    ? selectedAspectRatio
    : availableAspectRatios[0] || '';
  const availableVideoResolutions = selectedVideoModel
    ? Array.from(new Set(
      videoCombinations
        .filter(item => item.aspectRatio === activeAspectRatio)
        .map(item => String(item.resolution || '').trim())
        .filter(Boolean),
    ))
    : [];
  const activeVideoResolution = availableVideoResolutions.includes(selectedVideoResolution)
    ? selectedVideoResolution
    : availableVideoResolutions.includes('720p')
      ? '720p'
      : availableVideoResolutions[0] || '';
  const supportedVideoDurations = videoCombinations.find(item => (
    item.resolution === activeVideoResolution && item.aspectRatio === activeAspectRatio
  ))?.durations || [];
  const availableVideoDurations = selectedVideoModel
    ? Array.from(new Set(
      supportedVideoDurations
        .map(value => Number(value))
        .filter(value => [5, 10, 15, 30].includes(value)),
    )).sort((left, right) => left - right)
    : [];
  const activeVideoDuration = availableVideoDurations.includes(Number(selectedVideoDuration))
    ? Number(selectedVideoDuration)
    : availableVideoDurations.includes(5)
      ? 5
      : availableVideoDurations[0] || null;
  useEffect(() => {
    if (!selectedVideoModel || !selectedVideoCapability) return;
    if (
      availableAspectRatios.length > 0
      && !availableAspectRatios.includes(selectedAspectRatio)
    ) {
      setSelectedAspectRatio(availableAspectRatios[0]);
    }
    if (
      availableVideoResolutions.length > 0
      && !availableVideoResolutions.includes(selectedVideoResolution)
    ) {
      setSelectedVideoResolution(activeVideoResolution);
    }
    if (
      availableVideoDurations.length > 0
      && !availableVideoDurations.includes(Number(selectedVideoDuration))
    ) {
      setSelectedVideoDuration(activeVideoDuration);
    }
  }, [
    activeAspectRatio,
    activeVideoDuration,
    activeVideoResolution,
    availableAspectRatios,
    availableVideoDurations,
    availableVideoResolutions,
    selectedAspectRatio,
    selectedVideoCapability,
    selectedVideoDuration,
    selectedVideoModel,
    selectedVideoResolution,
  ]);
  const syncShotReferenceClips = useCallback((shot) => {
    const sourceImages = getShotReferenceAssets(shot);
    const sourceIds = [...new Set(sourceImages.map(image => image.id).filter(Boolean))];
    setSelectedImages(current => (
      current.length === sourceIds.length
        && current.every((id, index) => id === sourceIds[index])
        ? current
        : sourceIds
    ));
  }, [getShotReferenceAssets]);

  const locateImageForMention = useCallback((mentionName) => {
    const image = findImageForMention(mentionName);
    if (!image) {
      const referenceAsset = findReferenceAssetForMention(mentionName);
      setNotice(referenceAsset
        ? w('notice.imageNotReady', { name: referenceAsset.name })
        : w('notice.imageNotFound', { name: mentionName.replace(/^@/, '') }));
      return;
    }

    setEditorSelection({ type: 'image', id: image.id });
    setEditorDeskMode('editor');
    setEditorTool(null);
    setEditorSelectionRect(null);
    setEditorPrompt('');
    setPendingImageEditRequest({
      imageId: image.id,
      action: 'custom',
      label: w('editor.imageEdit'),
      promptPrefix: '',
    });
    setIsEditorPromptOpen(true);
    setSelectedImages(current => {
      if (current.includes(image.id)) {
        setNotice(w('notice.locatedInClip', { title: image.title }));
        return current;
      }
      setNotice(w('notice.addedToClip', { title: image.title }));
      return [...current, image.id];
    });
    setLocatedImageId(image.id);
    if (imageLocateTimerRef.current) window.clearTimeout(imageLocateTimerRef.current);
    imageLocateTimerRef.current = window.setTimeout(() => {
      setLocatedImageId(null);
      imageLocateTimerRef.current = null;
    }, 1400);
  }, [findImageForMention, findReferenceAssetForMention]);

  const handlePromptInputClick = useCallback((event) => {
    const mentionLink = event.target.closest?.('[data-mention]');
    if (!mentionLink) return;
    event.preventDefault();
    event.stopPropagation();
    locateImageForMention(mentionLink.dataset.mention);
  }, [locateImageForMention]);

  const handlePromptInputMouseDown = useCallback((event) => {
    if (event.target.closest?.('[data-mention]')) {
      event.preventDefault();
    }
  }, []);

  const clearComposer = useCallback(() => {
    promptInputRef.current?.focus();
    setPrompt('');
  }, []);

  const handlePromptKeyDown = useCallback((event) => {
    // 输入法组合中的按键（包括用于确认候选词的回车）不做任何拦截。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const mentionLink = event.target.closest?.('[data-mention]');
    if (mentionLink && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      event.stopPropagation();
      locateImageForMention(mentionLink.dataset.mention);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSendRef.current?.();
    }
  }, [locateImageForMention]);

  // 工作区资产属于当前对话：切换对话时整组替换，不再写全局 localStorage。

  useEffect(() => {
    setStoryboardShots(current => {
      const cleaned = current.filter(shot => !isPlaceholderShot(shot));
      return cleaned.length === current.length ? current : cleaned;
    });
  }, []);

  useEffect(() => {
    try { localStorage.removeItem(VIDEOS_STORAGE_KEY); } catch {}
  }, [uploadedVideos]);

  useEffect(() => {
    try { localStorage.removeItem(SHOTS_STORAGE_KEY); } catch {}
  }, [storyboardShots]);

  useEffect(() => {
    try { localStorage.removeItem(REFERENCE_ASSETS_STORAGE_KEY); } catch {}
  }, [referenceAssets]);

  useEffect(() => {
    try { localStorage.removeItem(WORKSPACE_AGENT_OUTPUTS_STORAGE_KEY); } catch {}
  }, [agentOutputs]);

  // 资产同步进当前对话对象，由下方的消息/标题同步 effect 统一保存到云端。

  useEffect(() => {
    const pendingVideoOutputs = agentOutputs.filter(output => (
      output?.type === 'video'
      && output.videoJobId
      && isMissingVideoSource(output.src)
      && output.status !== 'failed'
    ));
    if (pendingVideoOutputs.length === 0) return undefined;

    let cancelled = false;
    let polling = false;
    const pollVideoTasks = async () => {
      if (cancelled || polling) return;
      polling = true;
      try {
        const resolved = await Promise.all(pendingVideoOutputs.map(async output => {
          try {
            const result = await api.getAgentVideoTask(output.videoJobId);
            const continuityUpdate = result?.continuity
              ? {
                  continuity: {
                    ...(output.continuity || {}),
                    sourceShotId: result.continuity.sourceShotId
                      || output.continuity?.sourceShotId
                      || '',
                    tailFrameUrl: result.continuity.url
                      || output.continuity?.tailFrameUrl
                      || '',
                    mention: result.continuity.mention
                      || output.continuity?.mention
                      || '',
                    mode: result.continuity.mode
                      || output.continuity?.mode
                      || 'first_reference',
                    binding: result.continuity,
                  },
                }
              : {};
            if (result?.status === 'completed' && result.video?.url) {
              return {
                id: output.id,
                src: result.video.url,
                pending: false,
                status: 'completed',
                meta: w('asset.agentVideo'),
                error: '',
                ...continuityUpdate,
              };
            }
            if (result?.status === 'failed') {
              const error = result.error || w('notice.shotVideoFailed');
              return {
                id: output.id,
                src: '',
                pending: false,
                status: 'failed',
                meta: `${w('notice.shotVideoFailed')}: ${error}`,
                error,
                ...continuityUpdate,
              };
            }
            if (['queued', 'submitting', 'processing'].includes(result?.status)) {
              return {
                id: output.id,
                src: '',
                pending: true,
                status: result.status,
                meta: getQueueStatusLabel(result.status),
                error: '',
                ...continuityUpdate,
              };
            }
          } catch (error) {
            if (error?.status === 404) {
              return {
                id: output.id,
                src: '',
                pending: false,
                status: 'failed',
                meta: w('notice.shotVideoFailed'),
                error: error.message,
              };
            }
          }
          return null;
        }));
        if (cancelled) return;
        const updates = resolved.filter(Boolean);
        if (updates.length === 0) return;
        const updateMap = new Map(updates.map(update => [update.id, update]));
        const completedShotVideos = new Map();
        updates
          .filter(update => update.src)
          .forEach(update => {
            const output = pendingVideoOutputs.find(item => item.id === update.id);
            const shotId = String(output?.shotId || '').trim();
            if (shotId && !completedShotVideos.has(shotId)) {
              completedShotVideos.set(shotId, update.src);
            }
          });
        if (completedShotVideos.size > 0) {
          setStoryboardShots(current => {
            let changed = false;
            const next = current.map(shot => {
              const videoUrl = completedShotVideos.get(String(shot?.id || '').trim());
              if (!videoUrl || shot.videoUrl === videoUrl) return shot;
              changed = true;
              return { ...shot, videoUrl };
            });
            return changed ? next : current;
          });
        }
        setAgentOutputs(current => current.map(output => {
          const update = updateMap.get(output.id);
          return update ? { ...output, ...update } : output;
        }));
        if (updates.some(update => update.src) && activeConversationId) {
          dirtyConversationIdsRef.current.add(activeConversationId);
          queueConversationSave(activeConversationId, 50);
        }
      } finally {
        polling = false;
      }
    };

    pollVideoTasks();
    const timer = window.setInterval(pollVideoTasks, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [agentOutputs]);

  useEffect(() => {
    if (!activeShot && storyboardShots.length > 0) {
      setActiveShotId(storyboardShots[0].id);
      return;
    }
    if (!activeShot) {
      activeShotPromptRef.current = { id: '', prompt: null };
      return;
    }

    const nextPrompt = activeShot.prompt || '';
    const previous = activeShotPromptRef.current;
    const shouldSyncPrompt = previous.id !== activeShot.id || previous.prompt !== nextPrompt;
    if (shouldSyncPrompt && !isEditorPromptOpen) {
      setEditorPrompt(nextPrompt);
      syncShotReferenceClips(activeShot);
    }
    activeShotPromptRef.current = {
      id: activeShot.id,
      prompt: nextPrompt,
    };
  }, [activeShot, isEditorPromptOpen, setEditorPrompt, storyboardShots, syncShotReferenceClips]);

  const activeEditorImage = !replayOpen && editorSelection?.type === 'image'
    ? imageAssets.find(image => image.id === editorSelection.id) || null
    : null;
  const activeEditorVideo = !replayOpen && editorSelection?.type === 'video'
    ? videoAssets.find(video => video.id === editorSelection.id) || null
    : null;
  const activeEditorMedia = activeEditorImage || activeEditorVideo;
  const activeEditorShot = activeEditorMedia
    ? storyboardShots.find(shot => String(shot.id) === String(
      activeEditorMedia.storyboardShotId || activeEditorMedia.shotId || '',
    )) || null
    : activeShot;
  const editorModelKind = pendingImageEditRequest
    ? 'image'
    : activeEditorVideo
      ? 'video'
      : activeEditorImage
        ? 'image'
        : pendingGenerationRequest
          ? 'video'
          : pendingReferenceImageRequest
            ? 'image'
            : editorGenerationKind;
  const editorContinuity = pendingGenerationRequest && editorModelKind === 'video'
    ? getShotContinuity(pendingGenerationRequest.shot)
    : null;
  const handleToggleContinuity = () => {
    const nextEnabled = !carryPreviousTailFrame;
    updateWorkspaceSetting('carryPreviousTailFrame', nextEnabled);
    const shot = pendingGenerationRequest?.shot;
    if (!shot || editorModelKind !== 'video') return;
    const nextContinuity = getShotContinuity(shot, nextEnabled);
    const currentPrompt = editorPromptRef.current;
    setEditorPrompt(nextEnabled && nextContinuity.available
      ? ensureStoryboardTailFrameMention(currentPrompt, nextContinuity.tailFrameMention)
      : removeStoryboardTailFrameMention(currentPrompt, nextContinuity.tailFrameMention));
  };
  const editorVersionImages = useMemo(() => {
    const versionGroupKey = activeEditorImage?.versionGroupKey
      || (activeEditorShot?.id ? `shot:${activeEditorShot.id}` : '');
    if (!versionGroupKey) return [];
    return imageAssets.filter(image => image.versionGroupKey === versionGroupKey);
  }, [activeEditorImage, activeEditorShot, imageAssets]);

  const toggleImage = (image) => {
    switchToImageModel();
    setEditorSelection({ type: 'image', id: image.id });
    setEditorGenerationKind('image');
    setEditorDeskMode('editor');
    setEditorTool(null);
    setEditorSelectionRect(null);
    setEditorPrompt('');
    setPendingImageEditRequest(null);
    setIsEditorPromptOpen(false);
    setSelectedImages(current => {
      const isSelected = current.includes(image.id);
      const next = isSelected
        ? current.filter(id => id !== image.id)
        : [...current, image.id];
      setNotice(isSelected
        ? w('notice.removedFromClip', { title: image.title })
        : w('notice.addedToClipSimple', { title: image.title }));
      return next;
    });
  };

  const removeImageReference = (image) => {
    if (!image) return;
    setSelectedImages(current => current.filter(id => id !== image.id));
    setNotice(w('chat.removeImage', { title: image.title }));
  };

  const selectImageVersion = (image) => {
    if (!image) return;
    switchToImageModel();
    setEditorSelection({ type: 'image', id: image.id });
    setEditorGenerationKind('image');
    setEditorDeskMode('editor');
    setEditorTool(null);
    setEditorSelectionRect(null);
    setEditorPrompt('');
    setPendingImageEditRequest(null);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setIsEditorPromptOpen(false);
  };

  const removeImageFromWorkspace = (image) => {
    const title = image.title || w('asset.image');
    if (!window.confirm(w('confirm.removeImage', { title }))) return;
    const key = image.imageUrl || image.src;
    setHiddenImageIds(current => image.id && !current.includes(image.id)
      ? [...current, image.id]
      : current);
    setHiddenImageKeys(current => key && !current.includes(key) ? [...current, key] : current);
    setUploadedImages(current => current.filter(item => (item.imageUrl || item.src) !== key));
    setSelectedImages(current => current.filter(id => id !== image.id));
    if (editorSelection?.type === 'image' && editorSelection.id === image.id) {
      setEditorSelection(null);
      setEditorTool(null);
      setEditorSelectionRect(null);
      setPendingImageEditRequest(null);
    }
    setNotice(w('notice.removedImage', { title }));
  };

  const openEditorPromptForShot = (shot) => {
    if (!shot) return;
    setPendingImageEditRequest(null);
    setPendingReferenceAssetId(null);
    setPendingGenerationShotId(shot.id);
    if (!selectedVideoModel) switchToVideoModel();
    setEditorGenerationKind('video');
    setEditorPrompt(getShotEditorPrompt(
      shot,
      shot.videoPrompt || shot.prompt || shot.description || '',
    ));
    setIsEditorPromptOpen(true);
    setEditorDeskMode('editor');
  };

  const openEditorRegenerateImage = (image) => {
    if (!image) return;
    switchToImageModel();
    setEditorTool(null);
    setEditorSelectionRect(null);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setEditorGenerationKind('image');
    setPendingImageEditRequest({
      imageId: image.id,
      action: 'regenerate',
      label: w('editor.regenerateImage'),
      promptPrefix: '',
    });
    setEditorPrompt(image.prompt || activeEditorShot?.prompt || '');
    setIsEditorPromptOpen(true);
    setEditorDeskMode('editor');
  };

  const openEditorPromptForReference = (asset) => {
    if (!asset) return;
    switchToImageModel();
    setPendingImageEditRequest(null);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(asset.id);
    setEditorGenerationKind('image');
    setEditorPrompt(asset.prompt || '');
    setIsEditorPromptOpen(true);
    setEditorDeskMode('editor');
  };

  const selectShot = (shot, { prepareGeneration = false } = {}) => {
    setEditorDeskMode('editor');
    setActiveShotId(shot.id);
    setPendingImageEditRequest(null);
    setPendingReferenceAssetId(null);
    syncShotReferenceClips(shot);
    const referenceImages = getShotReferenceAssets(shot);
    const missingReferenceAssets = getShotReferenceAssetRecords(shot).filter(asset => (
      !findCompletedImageForReferenceAsset(asset, imageAssets, generationHistory)
    ));
    const completedImage = !prepareGeneration
      ? pendingShotRequests.find(request => request.shot.id === shot.id)?.completedImage
      : null;
    const completedImageAsset = completedImage
      ? imageAssets.find(image => (image.src || image.imageUrl) === completedImage.imageUrl)
      : null;
    const videoPrompt = [shot.videoPrompt, shot.prompt, shot.description]
      .find(value => String(value || '').trim()) || '';
    if (!completedImageAsset && !selectedVideoModel) switchToVideoModel();
    setPendingGenerationShotId(completedImageAsset ? null : shot.id);
    setEditorSelection(completedImageAsset ? { type: 'image', id: completedImageAsset.id } : null);
    setEditorGenerationKind(completedImageAsset ? 'image' : 'video');
    if (completedImageAsset) switchToImageModel();
    if (completedImageAsset) setEditorDeskMode('editor');
    setEditorTool(null);
    setEditorSelectionRect(null);
    setEditorPrompt(completedImageAsset ? '' : getShotEditorPrompt(shot, videoPrompt));
    setIsEditorPromptOpen(!completedImageAsset);
    if (prepareGeneration) {
      setIsEditorPromptOpen(true);
      setEditorDeskMode('editor');
      setNotice(missingReferenceAssets.length > 0
        ? w('notice.shotMissingReferencesSubmit', {
          scene: shot.scene,
          names: missingReferenceAssets.map(asset => `「${asset.name}」`).join('、'),
        })
        : w('notice.shotPromptReady', { scene: shot.scene }));
    } else if (!completedImageAsset) {
      setNotice(referenceImages.length > 0
        ? w('notice.shotReady', { scene: shot.scene })
        : missingReferenceAssets.length > 0
          ? w('notice.shotMissingReferences', {
            scene: shot.scene,
            names: missingReferenceAssets.map(asset => asset.name).join('、'),
          })
          : w('notice.shotPromptReady', { scene: shot.scene }));
    }
  };

  const selectReferenceAsset = (asset) => {
    setEditorDeskMode('editor');
    switchToImageModel();
    setEditorGenerationKind('image');
    setPendingImageEditRequest(null);
    setPendingGenerationShotId(null);
    setEditorPrompt(asset.prompt);
    const image = findCompletedImageForReferenceAsset(asset, imageAssets, generationHistory);
    if (image) {
      setEditorSelection({ type: 'image', id: image.id });
      setEditorDeskMode('editor');
      setEditorTool(null);
      setEditorSelectionRect(null);
      setPendingImageEditRequest(null);
      setPendingReferenceAssetId(null);
      setIsEditorPromptOpen(false);
      setEditorPrompt('');
    } else {
      setPendingReferenceAssetId(asset.id);
      setIsEditorPromptOpen(true);
    }
    if (!image) {
      setNotice(w('notice.assetSelected', {
        type: getReferenceAssetTypeLabel(asset.type),
        name: asset.name,
      }));
    }
  };

  const deleteShot = (shot) => {
    const title = shot.title || w('asset.shot', { scene: shot.scene });
    if (!window.confirm(w('confirm.deleteShot', { title }))) return;
    const remainingShots = storyboardShots.filter(item => item.id !== shot.id);
    setStoryboardShots(remainingShots);
    if (activeShotId === shot.id) {
      const nextShot = remainingShots[0] || null;
      setActiveShotId(nextShot?.id || null);
      setPendingGenerationShotId(null);
      setEditorPrompt(nextShot?.prompt || '');
    }
    setNotice(w('notice.shotDeleted', { scene: shot.scene }));
  };

  const applyAgentDeleteRequests = (steps) => {
    const requests = steps
      .map((step, index) => ({
        stepIndex: index,
        request: step?.result?.type === 'delete_request' ? step.result : null,
      }))
      .filter(item => item.request?.resourceId && (
        item.request.resourceType === 'image' || item.request.resourceType === 'storyboard'
      ));
    const uniqueRequests = [...new Map(
      requests.map(item => [
        `${item.request.resourceType}:${item.request.resourceId}`,
        item,
      ]),
    ).values()];
    const imageIds = new Set();
    const shotIds = new Set();
    const storyboardProjectIds = new Set();
    const referenceAssetIds = new Set();
    const applied = [];
    const errors = [];
    const messages = [];
    const resolutions = new Map();

    uniqueRequests.forEach(({ request }) => {
      if (request.resourceType === 'image') {
        const requestedImageIds = Array.isArray(request.imageIds)
          ? [...new Set(request.imageIds.map(id => String(id || '').trim()).filter(Boolean))]
          : [String(request.resourceId || '').trim()].filter(Boolean);
        const missingImageIds = requestedImageIds.filter(id => !imageAssets.some(image => image.id === id));
        if (missingImageIds.length > 0) {
          errors.push(w('agentResult.imageMissing', { id: missingImageIds.join('、') }));
          resolutions.set(`image:${request.resourceId}`, { ok: false, message: w('agentResult.workspaceMissing') });
          return;
        }
        requestedImageIds.forEach(id => imageIds.add(id));
        const imageTitles = imageAssets
          .filter(image => requestedImageIds.includes(image.id))
          .map(image => image.title || w('asset.image'));
        applied.push({
          resourceType: 'image',
          id: request.resourceId,
          title: imageTitles.length === 1
            ? imageTitles[0]
            : w('agentResult.deletedCount', { count: imageTitles.length }),
        });
        resolutions.set(`image:${request.resourceId}`, {
          ok: true,
          message: w('agentResult.deleted', { items: imageTitles.join('、') }),
        });
        return;
      }

      const requestedIds = Array.isArray(request.storyboardIds)
        ? [...new Set(request.storyboardIds.map(id => String(id || '').trim()).filter(Boolean))]
        : String(request.storyboardId || '').trim()
          ? [String(request.storyboardId).trim()]
          : [];
      const requestedShotIds = Array.isArray(request.shotIds)
        ? [...new Set(request.shotIds.map(id => String(id || '').trim()).filter(Boolean))]
        : [];
      const targetShots = requestedShotIds.length > 0
        ? storyboardShots.filter(shot => requestedShotIds.includes(shot.id))
        : storyboardShots.filter(shot => (
          requestedIds.includes(shot.id) || requestedIds.includes(shot.storyboardId)
        ));
      if (targetShots.length === 0) {
        errors.push(w('agentResult.storyboardMissing', { id: request.resourceId }));
        resolutions.set(`storyboard:${request.resourceId}`, { ok: false, message: w('agentResult.workspaceMissing') });
        return;
      }

      const targetShotIds = new Set(targetShots.map(shot => shot.id));
      targetShotIds.forEach(id => shotIds.add(id));
      targetShots
        .map(shot => String(shot.storyboardId || '').trim())
        .filter(Boolean)
        .forEach(id => storyboardProjectIds.add(id));
      const hasExplicitAssetIds = Object.prototype.hasOwnProperty.call(request, 'referenceAssetIds');
      const requestedAssetIds = hasExplicitAssetIds
        ? [...new Set(
          (Array.isArray(request.referenceAssetIds) ? request.referenceAssetIds : [])
            .map(id => String(id || '').trim())
            .filter(Boolean),
        )]
        : [];
      const targetAssets = hasExplicitAssetIds
        ? referenceAssets.filter(asset => requestedAssetIds.includes(asset.id))
        : referenceAssets.filter(asset => (
          (Array.isArray(asset.storyboardShotIds)
            && asset.storyboardShotIds.some(id => targetShotIds.has(id)))
          || storyboardProjectIds.has(String(asset.storyboardId || '').trim())
        ));
      targetAssets.forEach(asset => referenceAssetIds.add(asset.id));

      applied.push({
        resourceType: 'storyboard',
        id: request.resourceId,
        title: w('agentResult.storyboardBatch', {
          shots: targetShots.length,
          assets: targetAssets.length,
        }),
      });
      messages.push(w('agentResult.deletedStoryboard', {
        shots: targetShots.length,
        assets: targetAssets.length,
      }));
      resolutions.set(`storyboard:${request.resourceId}`, {
        ok: true,
        message: messages[messages.length - 1],
      });
    });

    if (imageIds.size > 0) {
      const imagesToRemove = imageAssets.filter(image => imageIds.has(image.id));
      const keysToHide = imagesToRemove
        .map(image => image.imageUrl || image.src)
        .filter(Boolean);
      setHiddenImageIds(current => [...new Set([...current, ...imageIds])]);
      setHiddenImageKeys(current => [...new Set([...current, ...keysToHide])]);
      setUploadedImages(current => current.filter(image => !imageIds.has(image.id)));
      setSelectedImages(current => current.filter(id => !imageIds.has(id)));
      if (editorSelection?.type === 'image' && imageIds.has(editorSelection.id)) {
        setEditorSelection(null);
        setEditorTool(null);
        setEditorSelectionRect(null);
        setPendingImageEditRequest(null);
      }
    }

    if (shotIds.size > 0) {
      const remainingShots = storyboardShots.filter(shot => !shotIds.has(shot.id));
      setStoryboardShots(remainingShots);
      if (activeShotId && shotIds.has(activeShotId)) {
        const nextShot = remainingShots[0] || null;
        setActiveShotId(nextShot?.id || null);
        setEditorPrompt(nextShot?.prompt || '');
        setPendingGenerationShotId(null);
        setSelectedImages([]);
      }
    }

    if (referenceAssetIds.size > 0) {
      setReferenceAssets(current => current.filter(asset => !referenceAssetIds.has(asset.id)));
    }

    if (shotIds.size > 0) {
      const shouldRemoveOutput = output => {
        if (output?.type !== 'video') return false;
        if (shotIds.has(output?.shotId)) return true;
        return storyboardProjectIds.has(output?.storyboardId);
      };
      const removedOutputs = agentOutputs.filter(shouldRemoveOutput);
      const removedOutputIds = new Set(removedOutputs.map(output => output.id).filter(Boolean));
      const removedOutputSources = new Set(removedOutputs.map(output => output.src).filter(Boolean));
      if (removedOutputs.length > 0) {
        setAgentOutputs(current => current.filter(output => !removedOutputIds.has(output.id)));
      }
      if (removedOutputIds.size > 0 || removedOutputSources.size > 0) {
        setUploadedVideos(current => current.filter(video => (
          !removedOutputIds.has(video.id) && !removedOutputSources.has(video.src)
        )));
      }
    }

    const resolvedSteps = steps.map(step => {
      const result = step?.result;
      if (result?.type !== 'delete_request') return step;
      const key = `${result.resourceType}:${result.resourceId}`;
      const resolution = resolutions.get(key);
      return resolution
        ? {
            ...step,
            status: resolution.ok ? 'completed' : 'failed',
            result: { ...result, applied: resolution.ok, executionMessage: resolution.message },
          }
        : step;
    });

    return {
      steps: resolvedSteps,
      applied,
      errors,
      messages,
      deletedCount: (
        shotIds.size
        + referenceAssetIds.size
        + imageIds.size
      ),
    };
  };

  const applyAgentUpdateRequests = (steps) => {
    const requests = steps
      .flatMap((step, index) => {
        const result = step?.result;
        if (result?.type !== 'update_request') return [];
        const nestedRequests = result.resourceType === 'batch' && Array.isArray(result.requests)
          ? result.requests
          : [result];
        return nestedRequests.map(request => ({
          stepIndex: index,
          batchResourceId: result.resourceType === 'batch' ? result.resourceId : '',
          request,
        }));
      })
      .filter(item => item.request?.resourceId && (
        item.request.resourceType === 'storyboard_shot'
        || item.request.resourceType === 'reference_asset'
        || item.request.resourceType === 'workspace_prompts'
      ));
    const uniqueRequests = [...new Map(
      requests.map(item => [
        `${item.request.resourceType}:${item.request.resourceId}`,
        item,
      ]),
    ).values()];
    const shotUpdates = new Map();
    const assetUpdates = new Map();
    const applied = [];
    const errors = [];
    const noOps = [];
    const resolutions = new Map();
    const batchRequestKeys = new Map();

    uniqueRequests.forEach(({ request, batchResourceId }) => {
      if (batchResourceId) {
        const key = `${request.resourceType}:${request.resourceId}`;
        const keys = batchRequestKeys.get(batchResourceId) || [];
        keys.push(key);
        batchRequestKeys.set(batchResourceId, keys);
      }
      const nextResource = request.resource || request.patch;
      if (!nextResource || typeof nextResource !== 'object') {
        errors.push(w('agentResult.updateMissingContent', { id: request.resourceId }));
        resolutions.set(`${request.resourceType}:${request.resourceId}`, { ok: false, message: w('agentResult.updateInvalid') });
        return;
      }
      if (request.resourceType === 'workspace_prompts') {
        const shotIds = [...new Set(
          (Array.isArray(nextResource.shotIds) ? nextResource.shotIds : [])
            .map(id => String(id || '').trim())
            .filter(Boolean),
        )];
        const assetIds = [...new Set(
          (Array.isArray(nextResource.referenceAssetIds) ? nextResource.referenceAssetIds : [])
            .map(id => String(id || '').trim())
            .filter(Boolean),
        )];
        const missingShotIds = shotIds.filter(id => !storyboardShots.some(shot => shot.id === id));
        const missingAssetIds = assetIds.filter(id => !referenceAssets.some(asset => asset.id === id));
        if (missingShotIds.length > 0 || missingAssetIds.length > 0) {
          const missing = [
            ...missingShotIds.map(id => w('asset.shot', { scene: id })),
            ...missingAssetIds.map(id => `${w('asset.referenceAsset')} ${id}`),
          ];
          errors.push(w('agentResult.clearMissing', { items: missing.join('、') }));
          resolutions.set(`workspace_prompts:${request.resourceId}`, {
            ok: false,
            message: w('agentResult.partialMissing'),
          });
          return;
        }

        if (shotIds.length === 0 && assetIds.length === 0) {
          noOps.push(w('agentResult.nothingToClear'));
          resolutions.set(`workspace_prompts:${request.resourceId}`, {
            ok: true,
            message: w('agentResult.noPromptToClear'),
          });
          return;
        }

        shotIds.forEach(id => {
          const currentShot = storyboardShots.find(shot => shot.id === id);
          shotUpdates.set(id, { ...currentShot, prompt: '' });
        });
        assetIds.forEach(id => {
          const currentAsset = referenceAssets.find(asset => asset.id === id);
          assetUpdates.set(id, {
            ...currentAsset,
            prompt: '',
            negativePrompt: '',
          });
        });
        applied.push({
          resourceType: 'workspace_prompts',
          id: request.resourceId,
          title: w('agentResult.clearTitle', { shots: shotIds.length, assets: assetIds.length }),
        });
        resolutions.set(`workspace_prompts:${request.resourceId}`, { ok: true, message: w('agentResult.cleared') });
        return;
      }
      if (request.resourceType === 'storyboard_shot') {
        const currentShot = storyboardShots.find(item => item.id === request.resourceId);
        if (!currentShot) {
          errors.push(w('agentResult.storyboardMissing', { id: request.resourceId }));
          resolutions.set(`storyboard_shot:${request.resourceId}`, { ok: false, message: w('agentResult.workspaceMissing') });
          return;
        }
        shotUpdates.set(currentShot.id, { ...currentShot, ...nextResource });
        applied.push({
          resourceType: 'storyboard_shot',
          id: currentShot.id,
          title: nextResource.title || currentShot.title || w('asset.shot', { scene: currentShot.scene || '' }).trim(),
        });
        resolutions.set(`storyboard_shot:${currentShot.id}`, { ok: true, message: w('agentResult.updated', { items: nextResource.title || currentShot.title || w('asset.shot', { scene: currentShot.scene || '' }).trim() }) });
        return;
      }
      const currentAsset = referenceAssets.find(item => item.id === request.resourceId);
      if (!currentAsset) {
        errors.push(w('agentResult.referenceAssetMissing', { id: request.resourceId }));
        resolutions.set(`reference_asset:${request.resourceId}`, { ok: false, message: w('agentResult.workspaceMissing') });
        return;
      }
      assetUpdates.set(currentAsset.id, { ...currentAsset, ...nextResource });
      applied.push({
        resourceType: 'reference_asset',
        id: currentAsset.id,
        title: nextResource.name || currentAsset.name || w('asset.referenceAsset'),
      });
      resolutions.set(`reference_asset:${currentAsset.id}`, { ok: true, message: w('agentResult.updated', { items: nextResource.name || currentAsset.name || w('asset.referenceAsset') }) });
    });

    batchRequestKeys.forEach((keys, batchResourceId) => {
      const failed = keys.some(key => resolutions.get(key)?.ok === false);
      resolutions.set(`batch:${batchResourceId}`, {
        ok: !failed,
        message: failed
          ? w('agentResult.updateInvalid')
          : w('agentResult.updatedCount', { count: keys.length }),
      });
    });

    if (shotUpdates.size > 0) {
      setStoryboardShots(current => current.map(shot => shotUpdates.get(shot.id) || shot));
      const activeUpdate = activeShotId ? shotUpdates.get(activeShotId) : null;
      if (activeUpdate) setEditorPrompt(activeUpdate.prompt || '');
    }
    if (assetUpdates.size > 0) {
      setReferenceAssets(current => current.map(asset => assetUpdates.get(asset.id) || asset));
    }

    const resolvedSteps = steps.map(step => {
      const result = step?.result;
      if (result?.type !== 'update_request') return step;
      const key = result.resourceType === 'batch'
        ? `batch:${result.resourceId}`
        : `${result.resourceType}:${result.resourceId}`;
      const resolution = resolutions.get(key);
      return resolution
        ? {
            ...step,
            status: resolution.ok ? 'completed' : 'failed',
            result: { ...result, applied: resolution.ok, executionMessage: resolution.message },
          }
        : step;
    });
    return { steps: resolvedSteps, applied, errors, noOps };
  };

  const savePromptToShot = () => {
    const currentPrompt = promptRef.current.trim();
    if (!activeShot || !currentPrompt) return;
    setStoryboardShots(current => current.map(shot => (
      shot.id === activeShot.id
        ? { ...shot, prompt: currentPrompt, description: currentPrompt.slice(0, 72) }
        : shot
    )));
    setNotice(w('notice.savedPrompt', { scene: activeShot.scene }));
  };

  const handleCopyReferencePrompt = async (request) => {
    if (!request.prompt) return;
    try {
      await navigator.clipboard.writeText(request.prompt);
      setNotice(w('notice.copiedPrompt', {
        type: getReferenceAssetTypeLabel(request.asset.type),
        name: request.asset.name,
      }));
    } catch {
      setNotice(w('notice.copyUnavailable'));
    }
  };

  const handleCopyAssistantMessage = async (message) => {
    const text = String(message?.text || '').trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setNotice(w('conversation.copiedMessage'));
    } catch {
      setNotice(w('conversation.copyUnavailable'));
    }
  };

  const switchToImageModel = () => {
    const modelConfig = getImageModelConfig(DEFAULT_IMAGE_MODEL);
    const aspectRatios = modelConfig.aspectRatios || OPENAI_ASPECT_RATIOS;
    setSelectedModel(DEFAULT_IMAGE_MODEL);
    setOpenComposerMenu(null);
    setSelectedAspectRatio(current => (
      aspectRatios.includes(current)
        ? current
        : aspectRatios.includes(DEFAULT_WORKSPACE_ASPECT_RATIO)
          ? DEFAULT_WORKSPACE_ASPECT_RATIO
          : aspectRatios[0]
    ));
  };

  const switchToVideoModel = () => {
    const preferredModel = canonicalWorkspaceModelId(videoCapabilities?.defaultModel
      || videoCapabilities?.model
      || '');
    const nextModel = videoModelOptions.some(option => (
      option.available !== false && option.value === preferredModel
    ))
      ? preferredModel
      : videoModelOptions.find(option => option.available !== false)?.value
        || preferredModel
        || DEFAULT_VIDEO_MODEL;
    const modelOption = videoModelOptions.find(option => option.value === nextModel);
    const aspectRatios = modelOption?.aspectRatios || [];
    setSelectedModel(nextModel);
    setOpenComposerMenu(null);
    setSelectedAspectRatio(current => aspectRatios.includes(current) ? current : aspectRatios[0] || '');
  };

  const handleImageModelChange = (model) => {
    const nextModel = canonicalWorkspaceModelId(model);
    const modelConfig = isVideoModel(nextModel)
      ? videoModelOptions.find(option => option.value === nextModel)
      : getImageModelConfig(nextModel);
    if (isVideoModel(nextModel) && modelConfig?.available === false) {
      setNotice(w('system.videoModelUnavailable'));
      return;
    }
    const aspectRatios = isVideoModel(nextModel)
      ? modelConfig?.aspectRatios || []
      : modelConfig?.aspectRatios || OPENAI_ASPECT_RATIOS;
    setSelectedModel(nextModel);
    setSelectedAspectRatio(current => aspectRatios.includes(current) ? current : aspectRatios[0] || '');
  };

  const reportGenerationError = (error, fallbackMessage) => {
    const message = String(error?.message || fallbackMessage);
    setGenerationError({
      message,
      insufficientCredits: error?.status === 402 || /积分不足|insufficient credits/i.test(message),
    });
  };

  const handleGenerateReferenceImage = async (request) => {
    if (!request.prompt || request.status !== 'ready') return;
    if (selectedVideoModel) {
      setNotice(w('notice.imageModelOnly'));
      return false;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return;
    }

    setGenerationError(null);
    setGeneratingReferenceAssetIds(current => [...new Set([...current, request.asset.id])]);
    setNotice(w('notice.submittedReference', {
      type: getReferenceAssetTypeLabel(request.asset.type),
      name: request.asset.name,
    }));
    try {
      const promptReference = getPromptReferenceImages(request.prompt)[0] || null;
      const referenceImageUrl = promptReference?.src || promptReference?.imageUrl || '';
      const response = await api.createGenJob({
        model: selectedModel,
        size: getWorkspaceImageSize(selectedImageModelConfig, request.asset.aspectRatio),
        quality: 'standard',
        generationOptions: {
          aspectRatio: request.asset.aspectRatio,
          referenceAssetId: request.asset.id,
          storyboardId: request.asset.storyboardId,
          storyboardShotIds: request.asset.storyboardShotIds,
          forceNew: true,
          ...(activeConversationId ? { conversationId: activeConversationId } : {}),
        },
        mode: referenceImageUrl ? 'edit' : 'text',
        prompt: request.prompt,
        negativePrompt: request.asset.negativePrompt,
        category: request.asset.type === 'character'
          ? 'Portrait'
          : request.asset.type === 'prop'
            ? 'Ecommerce'
            : 'Architecture',
        ...(referenceImageUrl ? {
          referenceImageUrl,
          editStrength: 0.6,
        } : {}),
        sourceChannel: 'workspace-reference',
      });
      const job = response?.job || response;
      if (!job?.id) throw new Error(w('notice.referenceJobIdMissing'));
      registerGenerationJob({
        ...job,
        prompt: request.prompt,
        referenceAssetId: request.asset.id,
        sourceChannel: 'workspace-reference',
      });
      setNotice(w('notice.queuedReference', {
        type: getReferenceAssetTypeLabel(request.asset.type),
        name: request.asset.name,
      }));
      return true;
    } catch (error) {
      if (error.status === 401) {
        navigate('/auth', { state: { from: '/workspace' } });
      } else {
        reportGenerationError(error, w('notice.referenceFailed', {
          type: getReferenceAssetTypeLabel(request.asset.type),
        }));
        setNotice(error.message || w('notice.referenceFailed', {
          type: getReferenceAssetTypeLabel(request.asset.type),
        }));
      }
      return false;
    } finally {
      setGeneratingReferenceAssetIds(current => current.filter(id => id !== request.asset.id));
    }
  };

  const handleGenerateShotVideo = async (request) => {
    if (!request.prompt || request.status !== 'ready') return false;
    if (!selectedVideoModel) {
      setNotice(w('notice.videoModelOnly'));
      return false;
    }
    if (!activeAspectRatio || !activeVideoResolution || !activeVideoDuration) {
      setNotice(videoCapabilitiesError
        ? w('system.videoCapabilityError')
        : w('system.videoDurationUnavailable'));
      return false;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return false;
    }
    setGenerationError(null);
    setGeneratingShotIds(current => [...new Set([...current, request.shot.id])]);
    setNotice(w('notice.submittingShotVideo', { scene: request.shot.scene }));
    const continuity = getShotContinuity(request.shot);
    try {
      let continuityTailFrameUrl = continuity.enabled ? continuity.tailFrameUrl : '';
      let continuityBinding = continuity.enabled ? continuity.tailFrameBinding : null;
      if (continuity.enabled && continuity.previousVideoUrl && !continuityTailFrameUrl) {
        setContinuityPreparingShotId(request.shot.id);
        setNotice(w('notice.extractingContinuityTail', {
          scene: continuity.previousShot?.scene || '',
        }));
        const result = await api.extractAgentVideoTailFrame(continuity.previousVideoUrl);
        if (!result?.url) throw new Error(w('notice.tailFrameUploadFailed'));
        continuityTailFrameUrl = result.url;
        continuityBinding = buildStoryboardTailFrameBinding({
          shot: continuity.previousShot,
          video: continuity.previousVideo,
          url: continuityTailFrameUrl,
          mode: continuity.mode,
        });
        const image = {
          id: `tail-frame-${Date.now()}`,
          name: continuityBinding?.mention?.replace(/^@/, '') || '',
          title: continuity.previousVideo?.title || w('asset.imageNameFallback'),
          meta: w('asset.sourceTailFrame'),
          sourceType: 'tailFrame',
          sourceShotId: continuity.previousShot?.id || '',
          sourceShotScene: continuity.previousShot?.scene || '',
          sourceVideoId: continuity.previousVideo?.id || '',
          sourceVideoUrl: continuity.previousVideoUrl,
          mention: continuityBinding?.mention || '',
          role: continuityBinding?.role || '',
          mode: continuityBinding?.mode || continuity.mode,
          src: result.url,
          imageUrl: result.url,
        };
        setUploadedImages(current => [
          image,
          ...current.filter(item => item.sourceVideoUrl !== continuity.previousVideoUrl),
        ]);
      }
      const continuityMention = continuityBinding?.mention || '';
      const generationPrompt = buildShotVideoPrompt(
        { ...request.shot, prompt: request.prompt },
        {
          style: request.shot.storyboardStyle,
          continuityMention,
          continuityMode: continuity.mode,
        },
      );
      const referenceImageUrls = [...new Set([
        continuityTailFrameUrl,
        ...request.referenceAssets
          .map(image => image.src || image.imageUrl || image.url)
          .filter(Boolean),
      ])].filter(Boolean);
      const response = await api.createAgentVideo({
        model: selectedModel,
        // 分镜表只保存剧情 prompt；真正生成时才装配顶层画风、动作和对白。
        prompt: generationPrompt,
        aspectRatio: activeAspectRatio,
        duration: activeVideoDuration,
        resolution: activeVideoResolution,
        referenceImageUrls,
        referenceImageBindings: continuityBinding ? [continuityBinding] : [],
        referenceVideoUrls: getPromptReferenceVideos(request.prompt)
          .map(video => video.src || video.videoUrl || video.url)
          .filter(Boolean),
      });
      const videoJob = response?.videoJob;
      if (!videoJob?.id) throw new Error(w('notice.shotVideoJobIdMissing'));
      setAgentOutputs(current => [
        {
          id: `workspace-video-${videoJob.id}`,
          type: 'video',
          shotId: request.shot.id,
          title: `${w('asset.shot', { scene: request.shot.scene })} · ${request.shot.title}`,
          label: `${w('asset.shot', { scene: request.shot.scene })} · ${request.shot.title}`,
          meta: getQueueStatusLabel(videoJob.status || 'queued'),
          src: '',
          pending: true,
          prompt: generationPrompt,
          status: videoJob.status || 'queued',
          videoJobId: videoJob.id,
          model: selectedModel,
          duration: activeVideoDuration,
          error: '',
          createdAt: new Date().toISOString(),
          ...(continuityTailFrameUrl && continuity.previousShot ? {
            continuity: {
              sourceShotId: continuity.previousShot.id,
              tailFrameUrl: continuityTailFrameUrl,
              mention: continuityMention,
              mode: continuityBinding?.mode || continuity.mode,
              binding: continuityBinding,
            },
          } : {}),
        },
        ...current.filter(output => output?.videoJobId !== videoJob.id),
      ]);
      if (continuityTailFrameUrl && continuity.previousShot) {
        setStoryboardShots(current => current.map(shot => (
          shot.id === request.shot.id
            ? {
              ...shot,
              continuitySourceShotId: continuity.previousShot.id,
              continuityTailFrameUrl,
              continuityTailFrameMention: continuityMention,
              continuityTailFrameMode: continuityBinding?.mode || continuity.mode,
            }
            : shot
        )));
      }
      setNotice(w('notice.queuedShotVideo', { scene: request.shot.scene }));
      return true;
    } catch (error) {
      if (error.status === 401) {
        navigate('/auth', { state: { from: '/workspace' } });
      } else {
        reportGenerationError(error, w('notice.shotVideoFailed', { scene: request.shot.scene }));
        setNotice(error.message || w('notice.shotVideoFailed', { scene: request.shot.scene }));
      }
      return false;
    } finally {
      setContinuityPreparingShotId(current => current === request.shot.id ? null : current);
      setGeneratingShotIds(current => current.filter(id => id !== request.shot.id));
    }
  };

  const selectVideo = (video) => {
    const isSelected = selectedVideo === video.id;
    switchToVideoModel();
    setEditorSelection({ type: 'video', id: video.id });
    setEditorGenerationKind('video');
    setEditorTool(null);
    setEditorSelectionRect(null);
    setPendingImageEditRequest(null);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setSelectedVideo(isSelected ? null : video.id);
    setNotice(isSelected
      ? w('notice.removedVideo', { title: video.title })
      : w('notice.addedVideo', { title: video.title }));
  };

  const removeVideoReference = (video) => {
    if (!video) return;
    setSelectedVideo(current => current === video.id ? null : current);
    setNotice(w('notice.removedVideo', { title: video.title }));
  };

  const handleNewConversation = () => {
    if (agentRunControllerRef.current?.controller && !agentRunControllerRef.current.controller.signal.aborted) {
      setNotice(w('conversation.alreadyRunning'));
      return;
    }
    if (!currentUserId) {
      navigate('/auth', { state: { from: '/workspace' } });
      return;
    }
    if (!conversationsReadyRef.current) {
      setNotice(w('notice.loadingConversation'));
      return;
    }
    // 彻底的对话隔离：新对话不携带任何工作区资产，图片区分镜区全部清空。
    const nextConversation = createConversation({
      storyboardShots: [],
      referenceAssets: [],
      agentOutputs: [],
      uploadedImages: [],
      uploadedVideos: [],
      uploadedFiles: [],
      agentFileIds: [],
    });
    dirtyConversationIdsRef.current.add(nextConversation.id);
    resetChatScroll();
    setConversations(current => [nextConversation, ...current]);
    setActiveConversationId(nextConversation.id);
    setMessages([]);
    applyConversationWorkspace(nextConversation.workspace);
    setSelectedImages([]);
    setActiveShotId(null);
    setSelectedVideo(null);
    queueConversationSave(nextConversation.id, 50);
    setPrompt('');
    setEditorPrompt('');
    setIsEditorPromptOpen(false);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setPendingImageEditRequest(null);
    setNotice(w('notice.newConversation'));
    setEditingConversationId(null);
    setShowConversationList(false);
  };

  const handleCancelAgentRun = () => {
    const activeRun = agentRunControllerRef.current;
    if (!activeRun?.controller) return;
    activeRun.controller.abort();
    setNotice(w('conversation.cancelRequested'));
  };

  const handleSelectConversation = (conversation) => {
    if (
      conversation.id !== activeConversationId
      && agentRunControllerRef.current?.controller
      && !agentRunControllerRef.current.controller.signal.aborted
    ) {
      setNotice(w('conversation.alreadyRunning'));
      return;
    }
    resetChatScroll();
    setActiveConversationId(conversation.id);
    setMessages(normalizeStoredMessages(conversation.messages));
    applyConversationWorkspace(conversation.workspace);
    setSelectedImages([]);
    setActiveShotId(null);
    setSelectedVideo(null);
    setPrompt('');
    setEditorPrompt('');
    setIsEditorPromptOpen(false);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setPendingImageEditRequest(null);
    setNotice(w('notice.switchedConversation', { title: conversation.title }));
    setEditingConversationId(null);
    setShowConversationList(false);
  };

  const startRenameConversation = (conversation, event) => {
    event.stopPropagation();
    setEditingConversationId(conversation.id);
    setConversationTitleDraft(conversation.title);
  };

  const saveConversationTitle = (event) => {
    event?.preventDefault();
    const title = conversationTitleDraft.trim();
    if (!editingConversationId || !title) return;
    dirtyConversationIdsRef.current.add(editingConversationId);
    setConversations(current => current.map(conversation => (
      conversation.id === editingConversationId
        ? { ...conversation, title: title.slice(0, 48), updatedAt: new Date().toISOString() }
        : conversation
    )));
    queueConversationSave(editingConversationId);
    setEditingConversationId(null);
    setConversationTitleDraft('');
  };

  const handleDeleteConversation = async (conversationId, event) => {
    event.stopPropagation();
    const remaining = conversations.filter(conversation => conversation.id !== conversationId);
    const nextConversations = remaining.length > 0 ? remaining : [createConversation()];
    const isActive = conversationId === activeConversationId;
    const deletedConversation = conversations.find(conversation => conversation.id === conversationId);
    const deletedTimer = conversationSaveTimersRef.current.get(conversationId);
    if (deletedTimer) window.clearTimeout(deletedTimer);
    conversationSaveTimersRef.current.delete(conversationId);
    dirtyConversationIdsRef.current.delete(conversationId);
    savedConversationFingerprintsRef.current.delete(conversationId);
    setConversations(nextConversations);
    if (nextConversations.length === 1 && remaining.length === 0) {
      dirtyConversationIdsRef.current.add(nextConversations[0].id);
      queueConversationSave(nextConversations[0].id, 50);
    }
    if (isActive) {
      const nextActive = nextConversations[0];
      resetChatScroll();
      setActiveConversationId(nextActive.id);
      setMessages(normalizeStoredMessages(nextActive.messages));
      applyConversationWorkspace(nextActive.workspace);
      setSelectedImages([]);
      setActiveShotId(null);
      setSelectedVideo(null);
      setPrompt('');
      setEditorPrompt('');
      setIsEditorPromptOpen(false);
      setPendingGenerationShotId(null);
      setPendingReferenceAssetId(null);
      setPendingImageEditRequest(null);
    }
    setEditingConversationId(null);
    setConversationTitleDraft('');
    setNotice(w('notice.deletedConversation'));
    if (deletedConversation?.version > 0) {
      try {
        await api.deleteWorkspaceConversation(conversationId);
        setConversationSyncState(dirtyConversationIdsRef.current.size > 0 ? 'saving' : 'saved');
      } catch (error) {
        if (error?.status !== 404) {
          setConversationSyncState('error');
          setConversationSyncError(error?.message || w('sync.deleteFailed'));
          setNotice(error?.message || w('sync.deleteFailedNotice'));
        }
      }
    }
  };

  const handleEnhancePrompt = async () => {
    const currentPrompt = promptRef.current.trim();
    if (!currentPrompt || isEnhancing) return;
    setIsEnhancing(true);
    try {
      const result = await api.refinePrompt({
        prompt: currentPrompt,
        mode: activeImageAssets.length > 0 ? 'retouch' : 'text',
      });
      const refinedPrompt = result?.refinedPrompt?.trim();
      if (!refinedPrompt) throw new Error(w('notice.promptUnavailable'));
      setPrompt(refinedPrompt);
      setNotice(w('notice.promptEnhanced'));
    } catch (error) {
      setNotice(error.message || w('notice.promptEnhanceFailed'));
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleEnhanceEditorPrompt = async () => {
    const currentPrompt = editorPromptRef.current.trim();
    if (!currentPrompt || isEnhancing) return;
    setIsEnhancing(true);
    try {
      const result = await api.refinePrompt({
        prompt: currentPrompt,
        mode: pendingImageEditRequest ? 'retouch' : 'text',
      });
      const refinedPrompt = result?.refinedPrompt?.trim();
      if (!refinedPrompt) throw new Error(w('notice.promptUnavailable'));
      setEditorPrompt(refinedPrompt);
      setNotice(w('notice.promptEnhanced'));
    } catch (error) {
      setNotice(error.message || w('notice.promptEnhanceFailed'));
    } finally {
      setIsEnhancing(false);
    }
  };

  const closeEditorPrompt = () => {
    const cancelledShot = pendingGenerationRequest?.shot?.scene;
    const wasImageEdit = Boolean(pendingImageEditRequest);
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setPendingImageEditRequest(null);
    setIsEditorPromptOpen(false);
    setEditorGenerationKind(activeEditorImage ? 'image' : activeEditorVideo ? 'video' : null);
    setEditorPrompt(
      activeEditorImage
        ? activeEditorShot?.imagePrompt || activeEditorShot?.prompt || ''
        : activeEditorVideo
          ? activeEditorShot?.videoPrompt || activeEditorShot?.prompt || ''
          : activeEditorShot?.prompt || '',
    );
    if (wasImageEdit) {
      setEditorTool(null);
      setEditorSelectionRect(null);
      setNotice(w('notice.cancelImageEdit'));
    } else if (cancelledShot) {
      setNotice(w('notice.cancelShot', { scene: cancelledShot }));
    }
  };

  const handleEditorPromptKeyDown = (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      handleEditorPromptSubmit();
    }
  };

  const handleEditorPromptSubmit = async () => {
    const text = editorPromptRef.current.trim();
    if (!text || !authReady) {
      if (!authReady) setNotice(w('notice.restoringAuth'));
      return;
    }
    if (pendingGenerationRequest && editorModelKind === 'video' && !activeVideoDuration) {
      setNotice(videoCapabilitiesError
        ? w('system.videoCapabilityError')
        : w('system.videoDurationUnavailable'));
      return;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return;
    }

    if (pendingImageEditRequest) {
      const submitted = await submitImageEdit(pendingImageEditRequest, text);
      if (submitted) {
        setEditorPrompt('');
        setPendingImageEditRequest(null);
        setIsEditorPromptOpen(false);
        setEditorTool(null);
        setEditorSelectionRect(null);
        setEditorDeskMode('queue');
      }
      return;
    }

    if (pendingGenerationRequest) {
      const generationRequest = {
        ...pendingGenerationRequest,
        prompt: text,
        status: 'ready',
      };
      const submitted = await handleGenerateShotVideo(generationRequest);
      if (submitted) {
        setStoryboardShots(current => current.map(shot => (
          shot.id === generationRequest.shot.id
            ? { ...shot, prompt: text, description: text.slice(0, 72) }
            : shot
        )));
        setEditorPrompt('');
        setPendingGenerationShotId(null);
        setIsEditorPromptOpen(false);
        setEditorDeskMode('queue');
      }
      return;
    }

    if (pendingReferenceImageRequest?.status === 'ready') {
      const request = {
        ...pendingReferenceImageRequest,
        prompt: text,
      };
      setReferenceAssets(current => current.map(asset => (
        asset.id === request.asset.id ? { ...asset, prompt: text } : asset
      )));
      const submitted = await handleGenerateReferenceImage(request);
      if (submitted) {
        setEditorPrompt('');
        setPendingReferenceAssetId(null);
        setIsEditorPromptOpen(false);
        setEditorDeskMode('queue');
      }
    }
  };

  const handleSend = async () => {
    if (isUploadingFile) {
      setNotice(w('notice.filesStillUploading'));
      return;
    }
    const text = promptRef.current.trim();
    if (!text) return;
    if (agentRunControllerRef.current?.controller && !agentRunControllerRef.current.controller.signal.aborted) {
      setNotice(w('conversation.alreadyRunning'));
      return;
    }
    if (!authReady) {
      setNotice(w('notice.restoringAuth'));
      return;
    }
    if (!conversationsReadyRef.current) {
      setNotice(w('notice.loadingConversation'));
      return;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return;
    }

    await runAgentConversation(text);
  };

  // 智能助手对话主路径：从 handleSend 抽出，供意图逃逸复用。
  const runAgentConversation = async (text, {
    historyOverride = null,
    resumeRunId = '',
    existingAssistantId = '',
    promptReferenceImageIds = null,
  } = {}) => {
    if (isUploadingFile) {
      setNotice(w('notice.filesStillUploading'));
      return;
    }
    if (agentRunControllerRef.current?.controller && !agentRunControllerRef.current.controller.signal.aborted) {
      setNotice(w('conversation.alreadyRunning'));
      return;
    }
    if (!authReady) {
      setNotice(w('notice.restoringAuth'));
      return;
    }
    if (!conversationsReadyRef.current) {
      setNotice(w('notice.loadingConversation'));
      return;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return;
    }
    const isResuming = Boolean(resumeRunId && existingAssistantId);
    const requestId = isResuming
      ? String(resumeRunId)
      : globalThis.crypto?.randomUUID?.()
        || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const userMessageId = `message-user-${requestId}`;
    const assistantMessageId = isResuming
      ? existingAssistantId
      : `message-agent-${requestId}`;
    const existingAssistantMessage = isResuming
      ? messages.find(message => message.id === existingAssistantId)
      : null;
    // 恢复执行是一次新的前端运行周期，不能把中断期间计入本次用时。
    const runStartedAt = Date.now();
    const previousSteps = Array.isArray(existingAssistantMessage?.steps)
      ? existingAssistantMessage.steps
      : [];
    let currentRunEvents = Array.isArray(existingAssistantMessage?.runEvents)
      ? existingAssistantMessage.runEvents
        .map((event, index) => normalizeAgentRunEvent(event, index))
        .filter(Boolean)
      : [];
    let currentRunId = isResuming ? String(resumeRunId) : '';
    const agentController = new AbortController();
    agentRunControllerRef.current = { id: assistantMessageId, controller: agentController };
    // 上下文自动 compact：按字符预算裁剪历史，只保留最近且总量受限的对话内容。
    const history = buildAgentHistory(Array.isArray(historyOverride) ? historyOverride : messages);
    const resolvedPromptReferenceImages = (
      Array.isArray(promptReferenceImageIds)
        ? promptReferenceImageIds
          .map(id => imageAssets.find(image => image.id === id))
          .filter(Boolean)
        : getPromptReferenceImages(text)
    ).filter((image, index, list) => list.findIndex(item => item.id === image.id) === index);
    const resolvedPromptReferenceImageIds = Array.isArray(promptReferenceImageIds)
      ? [...new Set(promptReferenceImageIds.map(value => String(value || '').trim()).filter(Boolean))]
      : resolvedPromptReferenceImages.map(image => image.id);
    const userMessage = {
      id: userMessageId,
      role: 'user',
      text,
      time: w('status.justNow'),
    };
    const runningSummary = text.length > 24
      ? w('chat.receiveLong', { text: text.slice(0, 20) })
      : w('chat.receiveShort', { text });
    const pendingMessage = {
      id: assistantMessageId,
      role: 'assistant',
      runId: currentRunId,
      taskSummary: String(existingAssistantMessage?.taskSummary || '').trim(),
      text: isResuming ? w('conversation.resumeStarting') : runningSummary,
      time: w('status.justNow'),
      status: 'running',
      startedAt: runStartedAt,
      endedAt: null,
      textKind: 'agent_status',
      runPhase: 'connecting',
      runStatusText: isResuming
        ? w('conversation.resumeStarting')
        : w('conversation.activityPreparing'),
      steps: previousSteps,
      runEvents: currentRunEvents,
    };

    // 先把消息画出来，再让智能助手开始跑，避免长任务期间聊天区像没反应。
    setMessages(current => (
      isResuming
        ? current.map(message => message.id === assistantMessageId
          ? { ...message, ...pendingMessage, interrupted: false }
          : message)
        : [...current, userMessage, pendingMessage]
    ));
    setPrompt('');
    setNotice(w(isResuming ? 'conversation.resumeStarting' : 'notice.sentToAgent'));

    await new Promise(resolve => window.requestAnimationFrame(resolve));

    try {
      const response = await api.runAgentStream(isResuming ? {
        context: {
          allowGeneration: generationPermission,
          allowBash: bashPermission,
        },
      } : {
        agentId: DEFAULT_AGENT_ID,
        prompt: text,
        maxSteps: 10000,
        history,
        context: {
          ...(activeConversationId ? { conversationId: activeConversationId } : {}),
          workspaceId: activeConversationId || 'default',
          taskId: requestId,
          imageModel: selectedImageModel,
          imageAspectRatio: selectedAspectRatio,
          videoModel: selectedVideoModel ? selectedModel : videoCapabilities?.model || DEFAULT_VIDEO_MODEL,
          videoAspectRatio: activeAspectRatio,
          videoResolution: activeVideoResolution,
          videoDuration: activeVideoDuration,
          allowGeneration: generationPermission,
          allowBash: bashPermission,
          activeShot,
          activeShotId,
          // Agent 只读取提示词里显式 @ 的图片；实际生成由编辑器负责。
          clipImageIds: resolvedPromptReferenceImageIds,
          promptReferenceImageIds: resolvedPromptReferenceImageIds,
          promptReferenceImages: resolvedPromptReferenceImages.map(image => ({
            id: image.id,
            title: image.title,
            mention: image.mention,
            role: image.role,
            mode: image.mode,
            sourceShotId: image.sourceShotId,
            sourceShotScene: image.sourceShotScene,
            sourceVideoId: image.sourceVideoId,
            sourceVideoUrl: image.sourceVideoUrl,
            url: image.src || image.imageUrl,
          })).filter(image => image.url),
          promptReferenceImageUrls: resolvedPromptReferenceImages
            .map(image => image.src || image.imageUrl)
            .filter(Boolean),
          promptReferenceVideos: getPromptReferenceVideos(text).map(video => ({
            id: video.id,
            title: video.title || video.name || video.label,
            url: video.src || video.videoUrl || video.url,
          })).filter(video => video.url),
          promptReferenceVideoIds: getPromptReferenceVideos(text)
            .map(video => video.id)
            .filter(Boolean),
          promptReferenceVideoUrls: getPromptReferenceVideos(text)
            .map(video => video.src || video.videoUrl || video.url)
            .filter(Boolean),
          images: imageAssets.map(image => ({
            id: image.id,
            title: image.title,
            meta: image.meta,
            category: image.category,
            src: image.src || image.imageUrl,
          })),
          referenceAssets: referenceAssets.map(asset => ({
            id: asset.id,
            taskId: asset.taskId,
            type: asset.type,
            name: asset.name,
            prompt: asset.prompt,
            negativePrompt: asset.negativePrompt,
            storyboardId: asset.storyboardId,
            storyboardIds: asset.storyboardIds,
            storyboardShotIds: asset.storyboardShotIds,
          })),
          videos: videoAssets.map(video => ({
            id: video.id,
            title: video.title,
            meta: video.meta,
            src: video.src,
          })),
          files: agentFiles.map(file => ({
            id: file.id,
            name: file.name || file.title,
            title: file.title || file.name,
            path: file.relativePath || file.path || file.name || file.title,
            relativePath: file.relativePath || file.path || file.name || file.title,
            directory: file.directory || '',
            workspaceId: file.workspaceId || activeConversationId || 'default',
            workspaceRoot: file.workspaceRoot || '',
            mimeType: file.mimeType || file.type,
            size: file.size,
            url: file.src || file.url,
            textContent: file.textContent || '',
            readStatus: file.readStatus,
            readError: file.readError,
            version: file.version,
            sourceFileId: file.sourceFileId,
          })),
          agentFileIds: agentFileIds.filter(id => agentFiles.some(file => file.id === id)),
          storyboardShots,
        },
      }, {
        onRunId: (runId) => {
          if (!runId) return;
          currentRunId = String(runId);
          setMessages(current => current.map(message => (
            message.id === assistantMessageId
              ? { ...message, runId: currentRunId }
              : message
          )));
        },
        onText: (event) => {
          const text = String(event?.text || '');
          if (!text) return;
          setMessages(current => current.map(message => (
            message.id === assistantMessageId && message.status === 'running'
              ? {
                ...message,
                text,
                textKind: 'assistant_text',
                runPhase: 'responding',
                ...(message.taskSummary || currentRunEvents.length > 0
                  ? {}
                  : { taskSummary: text }),
              }
              : message
          )));
        },
        onStep: (event) => {
          const tool = String(event?.tool || event?.name || event?.toolName || '').trim();
          if (!tool) return;
          const summary = String(
            event?.summary
              || event?.message
              || getToolLabel(tool),
          ).trim();
          if (tool === 'agent') {
            setMessages(current => current.map(message => (
              message.id === assistantMessageId && message.status === 'running'
                ? {
                  ...message,
                  text: summary,
                  textKind: 'agent_status',
                  runPhase: 'thinking',
                  runStatusText: summary || w('conversation.activityThinking'),
                }
                : message
            )));
            return;
          }
          currentRunEvents = appendAgentRunEvent(currentRunEvents, {
            ...event,
            tool,
            summary,
            recordedAt: Date.now(),
          });
          const updateMessages = () => setMessages(current => current.map(message => (
            message.id === assistantMessageId && message.status === 'running'
              ? {
                ...message,
                text: summary,
                textKind: 'agent_status',
                runPhase: 'tool',
                runStatusText: summary,
                runEvents: currentRunEvents,
                steps: (() => {
                  const nextSteps = [...(message.steps || [])];
                  const nextStep = {
                    ...event,
                    step: event.step,
                    tool,
                    callId: event.callId || event.call_id || event.toolCallId || event.tool_call_id || '',
                    status: event.status,
                    summary,
                    message: event.message,
                    recordedAt: Date.now(),
                  };
                  const existingIndex = nextSteps.findIndex(item => (
                    getAgentStepIdentity(item) === getAgentStepIdentity(nextStep)
                  ));
                  if (existingIndex >= 0) nextSteps[existingIndex] = { ...nextSteps[existingIndex], ...nextStep };
                  else nextSteps.push(nextStep);
                  return nextSteps;
                })(),
              }
              : message
          )));
          // A tool call and its result can arrive in the same streamed read.
          // Commit the running row before React batches the terminal update,
          // otherwise the shimmer is never painted.
          if (getAgentStepState(event?.status) === 'running') {
            flushSync(updateMessages);
          } else {
            updateMessages();
          }
          if (event?.result?.type === 'file_write') {
            registerAgentFileWrites([event]);
          }
        },
      }, {
        signal: agentController.signal,
        ...(isResuming ? { runId: String(resumeRunId) } : {}),
        ...(isResuming
          ? { endpoint: `/agent/runs/${encodeURIComponent(resumeRunId)}/resume` }
          : {}),
      });
      const deleteResult = applyAgentDeleteRequests(getAgentSteps(response));
      const updateResult = applyAgentUpdateRequests(deleteResult.steps);
      const steps = mergeAgentStepLists(previousSteps, updateResult.steps);
      const runKey = response?.runId || Date.now();
      const fileWriteSteps = getAgentSteps(response)
        .filter(step => step?.result?.type === 'file_write');
      const writtenFileCount = fileWriteSteps.length;
      registerAgentFileWrites(fileWriteSteps);
      // 智能助手直接提交的图片生成任务（create_image）注册进队列，
      // 由 AppContext 的轮询同步完成任务落库和历史展示。
      getAgentSteps(response).forEach(step => {
        const job = step?.result?.type === 'image_job' ? step.result.job : null;
        if (job?.id) {
          registerGenerationJob({
            ...job,
            sourceChannel: 'agent',
          });
        }
      });
      const newReferenceAssets = collectAgentReferenceAssets(response, {
        runId: runKey,
        taskId: runKey,
      });
      const newVideoOutputs = collectAgentVideoOutputs(response, {
        runId: runKey,
        taskId: runKey,
        activeShotId,
      });
      const knownReferenceAssets = mergeReferenceAssets(
        [...referenceAssets, ...newReferenceAssets],
      );
      const newShots = collectAgentStoryboardShots(response, {
        runId: runKey,
        taskId: runKey,
        startScene: storyboardShots.length + 1,
        referenceAssets: knownReferenceAssets,
        referenceImages: resolvedPromptReferenceImages.map(image => ({
          index: resolvedPromptReferenceImages.findIndex(item => item.id === image.id),
          title: image.title,
          meta: image.meta,
          category: image.category,
          url: image.src || image.imageUrl,
        })),
      });
      if (newShots.length > 0) {
        setStoryboardShots(current => mergeStoryboardShotLists(current, newShots));
      }
      if (newReferenceAssets.length > 0) {
        setReferenceAssets(current => mergeReferenceAssets(current, newReferenceAssets));
      }
      if (newVideoOutputs.length > 0) {
        setAgentOutputs(current => [
          ...newVideoOutputs,
          ...current.filter(output => !newVideoOutputs.some(item => item.id === output.id)),
        ]);
        if (newVideoOutputs.some(output => output.src) && activeConversationId) {
          dirtyConversationIdsRef.current.add(activeConversationId);
          queueConversationSave(activeConversationId, 50);
        }
      }
      try {
        await syncWorkspaceAgentToCanvas({
          shots: mergeStoryboardShotLists(storyboardShots, newShots),
          referenceAssets: knownReferenceAssets,
          agentOutputs: [
            ...newVideoOutputs,
            ...agentOutputs.filter(output => !newVideoOutputs.some(item => item.id === output.id)),
          ],
          projectId: searchParams.get('projectId') || '',
        });
      } catch (error) {
        console.error('[Workspace] Agent 结果同步到画布失败:', error);
      }

      const baseMessageRaw = String(response?.message || '');
      const hasAppliedMutations = deleteResult.applied.length > 0 || deleteResult.errors.length > 0
        || updateResult.applied.length > 0 || updateResult.errors.length > 0;
      // 步骤上限的兜底文案（如「智能助手在 N 步内没有完成任务」）在本轮实际操作已成功时没有意义，直接替换。
      const baseMessage = (!baseMessageRaw || (/没有完成任务/.test(baseMessageRaw) && hasAppliedMutations))
        ? ''
        : baseMessageRaw;
      const deletionSummary = deleteResult.messages.length > 0
        ? deleteResult.messages.join('\n')
        : w('agentResult.deleted', { items: deleteResult.applied.map(item => item.title).join('、') });
      const deletionMessage = deleteResult.applied.length > 0 || deleteResult.errors.length > 0
        ? deleteResult.errors.length === 0
          ? deletionSummary
          : w('agentResult.deletedWithErrors', {
            prefix: deleteResult.applied.length > 0
              ? `${deleteResult.messages.length > 0
                ? `${deleteResult.messages.join('；')}；`
                : `${w('agentResult.deletedPrefix')}${deleteResult.applied.map(item => item.title).join('、')}；`}`
              : '',
            errors: deleteResult.errors.join('；'),
          })
        : '';
      const updateMessage = updateResult.applied.length > 0 || updateResult.errors.length > 0
        ? updateResult.errors.length === 0
          ? w('agentResult.updated', { items: updateResult.applied.map(item => item.title).join('、') })
          : w('agentResult.updatedWithErrors', {
            prefix: updateResult.applied.length > 0
              ? `${w('agentResult.updatedPrefix')}${updateResult.applied.map(item => item.title).join('、')}；`
              : '',
            errors: updateResult.errors.join('；'),
          })
        : updateResult.noOps.length > 0
          ? updateResult.noOps.join('；')
        : '';
      const messageText = [baseMessage, deletionMessage, updateMessage].filter(Boolean).join('\n');
      const hasMutationFailure = deleteResult.errors.length > 0 || updateResult.errors.length > 0;
      setMessages(current => current.map(message => (
        message.id === assistantMessageId
          ? {
            ...message,
            agentLabel: w('conversation.agent'),
            runId: response?.runId || currentRunId || message.runId,
            text: messageText,
            textKind: 'assistant_text',
            status: response?.ok === false || hasMutationFailure ? 'failed' : 'completed',
            endedAt: Date.now(),
            resumable: response?.ok === false && !hasMutationFailure
              && Boolean(response?.runId || currentRunId || message.runId),
            interrupted: false,
            cancelled: false,
            steps,
            runEvents: currentRunEvents,
          }
          : message
      )));
      setNotice(response?.ok === false
        // 失败原因已经在助手回复气泡里，这里只给一句短提示，
        // 避免把整段正文塞进 toast 覆盖掉真实回答。
        ? w('agentResult.toolFailedShort')
        : hasMutationFailure
          ? [...deleteResult.errors, ...updateResult.errors].join('；')
          : deleteResult.applied.length > 0
            ? w('agentResult.deletedCount', {
              count: deleteResult.deletedCount || deleteResult.applied.length,
            })
            : updateResult.applied.length > 0
              ? w('agentResult.updatedCount', { count: updateResult.applied.length })
              : writtenFileCount > 0
                ? w('notice.filesWritten', { count: writtenFileCount })
              : updateResult.noOps.length > 0
                ? updateResult.noOps.join('；')
        : steps.length > 0
          ? w('agentResult.organized', { references: newReferenceAssets.length, shots: newShots.length })
          : w('agentResult.done'));
    } catch (error) {
      const cancelled = agentController.signal.aborted || error?.name === 'AbortError';
      const errorMessage = error.message || w('agentResult.submitFailed');
      const streamInterrupted = !cancelled
        && (error?.status >= 500 || /流式响应中断|stream/i.test(String(errorMessage)));
      const resumable = Boolean(currentRunId || (isResuming ? resumeRunId : ''));
      setMessages(current => current.map(message => (
        message.id === assistantMessageId
          ? {
            ...message,
            runId: currentRunId || message.runId,
            text: cancelled
              ? w('conversation.cancelled')
              : errorMessage,
            textKind: 'assistant_text',
            status: cancelled ? 'failed' : streamInterrupted && resumable ? 'interrupted' : 'failed',
            endedAt: Date.now(),
            resumable: streamInterrupted && resumable,
            interrupted: streamInterrupted && resumable,
            cancelled,
            runEvents: currentRunEvents,
          }
          : message
      )));
      if (cancelled) {
        setNotice(w('conversation.cancelled'));
      } else if (streamInterrupted && resumable) {
        setNotice(w('conversation.interruptedDetail'));
      } else if (error.status === 401) {
        navigate('/auth', { state: { from: '/workspace' } });
      } else {
        setNotice(errorMessage);
      }
    } finally {
      if (agentRunControllerRef.current?.id === assistantMessageId) {
        agentRunControllerRef.current = null;
      }
    }
  };
  const handleRetryInterruptedMessage = async (message) => {
    const messageIndex = messages.findIndex(item => item.id === message?.id);
    if (messageIndex < 0) return;
    const sourceUserMessage = [...messages.slice(0, messageIndex)]
      .reverse()
      .find(item => item.role === 'user' && String(item.text || '').trim());
    const text = String(sourceUserMessage?.text || '').trim();
    if (!text) return;
    if (
      message.runId
      && message.resumable === true
      && ['failed', 'interrupted'].includes(String(message.status || '').trim().toLowerCase())
    ) {
      runAgentConversation(text, {
        resumeRunId: message.runId,
        existingAssistantId: message.id,
      });
      return;
    }
    const nextMessages = messages.filter(item => (
      item.id !== message.id && item.id !== sourceUserMessage?.id
    ));
    setMessages(nextMessages);
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    runAgentConversation(text, { historyOverride: nextMessages });
  };

  const handleDiscardInterruptedMessage = (message) => {
    const messageIndex = messages.findIndex(item => item.id === message?.id);
    if (messageIndex < 0) return;
    const sourceUserMessage = [...messages.slice(0, messageIndex)]
      .reverse()
      .find(item => item.role === 'user' && String(item.text || '').trim());
    setMessages(current => current.filter(item => (
      item.id !== message.id && item.id !== sourceUserMessage?.id
    )));
  };

  handleSendRef.current = handleSend;

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsUploadingImage(true);
    try {
      const result = await api.uploadAsset(file);
      if (!result?.url) throw new Error(w('notice.imageUploadMissingUrl'));
      const image = {
        id: `upload-image-${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        meta: w('asset.sourceUploaded'),
        sourceType: 'uploaded',
        src: result.url,
        imageUrl: result.url,
      };
      setUploadedImages(current => [image, ...current]);
      setNotice(w('notice.imageUploaded', { title: image.title }));
    } catch (error) {
      setNotice(error.message || w('notice.imageUploadFailed'));
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleVideoUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsUploadingVideo(true);
    const localPosterPromise = captureVideoPoster(file).catch(error => {
      console.warn(`[workspace] uploaded video poster unavailable: ${error.message}`);
      return '';
    });
    try {
      const result = await api.uploadAsset(file);
      if (!result?.url) throw new Error(w('notice.videoUploadMissingUrl'));
      const video = {
        id: `upload-video-${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        meta: w('asset.uploadedVideoMeta'),
        duration: w('asset.videoReference'),
        src: result.url,
      };
      setUploadedVideos(current => [video, ...current]);
      localPosterPromise.then(poster => {
        if (!poster) return;
        setUploadedVideos(current => current.map(item => (
          item.id === video.id ? { ...item, poster, thumbnailUrl: poster } : item
        )));
      });
      switchToVideoModel();
      setSelectedVideo(video.id);
      setEditorSelection({ type: 'video', id: video.id });
      setEditorGenerationKind('video');
      setPendingImageEditRequest(null);
      setEditorTool(null);
      setEditorSelectionRect(null);
      setNotice(w('notice.videoUploaded', { title: video.title }));
    } catch (error) {
      setNotice(error.message || w('notice.videoUploadFailed'));
    } finally {
      setIsUploadingVideo(false);
    }
  };

  const handleAgentFileUpload = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (files.length === 0) return;
    setIsUploadingFile(true);
    try {
      const uploaded = [];
      const failures = [];
      for (const file of files) {
        try {
          const localPosterPromise = file.type.startsWith('video/')
            ? captureVideoPoster(file).catch(error => {
              console.warn(`[workspace] agent video poster unavailable: ${error.message}`);
              return '';
            })
            : null;
          const result = await api.uploadAsset(file);
          if (!result?.url) throw new Error(w('notice.fileUploadMissingUrl'));
          const record = {
            id: String(result.id || `agent-file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
            title: result.name || file.name,
            name: result.name || file.name,
            path: result.relativePath || result.path || result.name || file.name,
            relativePath: result.relativePath || result.path || result.name || file.name,
            directory: result.directory || '',
            workspaceId: result.workspaceId || activeConversationId || 'default',
            workspaceRoot: result.workspaceRoot || '',
            mimeType: result.mimeType || file.type || 'application/octet-stream',
            size: Number(result.size) || file.size || 0,
            src: result.url,
            url: result.url,
            textContent: typeof result.textContent === 'string' ? result.textContent : '',
            readable: result.readable === true,
            readStatus: result.readStatus || (result.readable ? 'readable' : 'unreadable'),
            readError: String(result.readError || ''),
            version: 1,
            sourceType: 'uploaded',
            createdAt: new Date().toISOString(),
          };
          uploaded.push(record);
          setUploadedFiles(current => [record, ...current.filter(item => item.id !== record.id)]);
          setAgentFileIds(current => [...new Set([record.id, ...current])]);
          if (record.mimeType.startsWith('image/')) {
            setUploadedImages(current => [{
              id: record.id,
              title: record.title.replace(/\.[^.]+$/, ''),
              meta: w('asset.sourceUploaded'),
              sourceType: 'uploaded',
              src: record.src,
              imageUrl: record.src,
            }, ...current]);
          } else if (record.mimeType.startsWith('video/')) {
            const video = {
              id: record.id,
              title: record.title.replace(/\.[^.]+$/, ''),
              meta: w('asset.uploadedVideoMeta'),
              duration: w('asset.videoReference'),
              src: record.src,
            };
            setUploadedVideos(current => [video, ...current]);
            localPosterPromise?.then(poster => {
              if (!poster) return;
              setUploadedVideos(current => current.map(item => (
                item.id === video.id ? { ...item, poster, thumbnailUrl: poster } : item
              )));
            });
          }
        } catch (error) {
          failures.push(`${file.name}: ${error.message || w('notice.fileUploadFailed')}`);
        }
      }
      if (failures.length > 0) {
        setNotice(uploaded.length > 0
          ? w('notice.filesUploadedPartial', {
            count: uploaded.length,
            failures: failures.join('；'),
          })
          : w('notice.filesUploadFailures', { failures: failures.join('；') }));
      } else {
        setNotice(w('notice.filesUploaded', { count: uploaded.length }));
      }
    } finally {
      setIsUploadingFile(false);
    }
  };

  const removeAgentFile = (file) => {
    if (!file?.id) return;
    setAgentFileIds(current => current.filter(id => id !== file.id));
    setNotice(w('notice.fileRemoved', { title: file.title || file.name }));
  };

  const registerAgentFileWrites = (steps) => {
    const writes = steps
      .map(step => step?.result)
      .filter(result => result?.type === 'file_write' && result.file)
      .map(result => result.file);
    if (writes.length === 0) return 0;

    let registeredCount = 0;
    for (const file of writes) {
      const id = String(file.id || '').trim();
      const url = String(file.url || file.src || '').trim();
      if (!id) throw new Error(w('notice.fileWriteMissingId'));
      if (!url) throw new Error(w('notice.fileUploadMissingUrl'));
      const record = {
        id,
        title: file.title || file.name || file.filename,
        name: file.name || file.filename || file.title,
        path: file.relativePath || file.path || file.name || file.filename,
        relativePath: file.relativePath || file.path || file.name || file.filename,
        directory: String(file.directory || ''),
        workspaceId: String(file.workspaceId || activeConversationId || 'default'),
        workspaceRoot: String(file.workspaceRoot || ''),
        mimeType: file.mimeType || 'text/plain',
        size: Number(file.size) || 0,
        src: url,
        url,
        textContent: typeof file.textContent === 'string' ? file.textContent : '',
        readable: file.readable === true || ['readable', 'partial'].includes(file.readStatus),
        readStatus: file.readStatus || 'readable',
        readError: String(file.readError || ''),
        sourceType: 'agent',
        sourceFileId: String(file.sourceFileId || ''),
        version: Math.max(1, Number(file.version) || 1),
        operation: String(file.operation || 'created'),
        createdAt: file.createdAt || new Date().toISOString(),
      };
      if (!registeredAgentFileWritesRef.current.has(id)) {
        registeredAgentFileWritesRef.current.add(id);
        registeredCount += 1;
      }
      setUploadedFiles(current => [
        record,
        ...current.filter(item => item.id !== record.id),
      ]);
      setAgentFileIds(current => [...new Set([record.id, ...current])]);
    }
    return registeredCount;
  };

  const addShot = () => {
    if (!shotDraft.prompt.trim()) return;
    const nextShot = {
      id: `shot-${Date.now()}`,
      scene: String(storyboardShots.length + 1).padStart(2, '0'),
      time: '--:--',
      title: shotDraft.title.trim() || w('asset.shot', { scene: String(storyboardShots.length + 1).padStart(2, '0') }),
      description: shotDraft.prompt.trim().slice(0, 72),
      prompt: shotDraft.prompt.trim(),
      src: activeImageAssets[0]?.src || '',
      referenceImageTitle: activeImageAssets[0]?.title || '',
      referenceImageUrl: activeImageAssets[0]?.src || '',
    };
    setStoryboardShots(current => mergeStoryboardShotLists(current, nextShot));
    setShotDraft({ title: '', prompt: '' });
    setShowShotForm(false);
    selectShot(nextShot);
    setNotice(w('notice.shotSaved', { scene: nextShot.scene }));
  };

  const handleEditorOpen = () => {
    if (!activeEditorMedia?.src) {
      setNotice(w('notice.noAssetToOpen'));
      return;
    }
    window.open(activeEditorMedia.src, '_blank', 'noopener,noreferrer');
  };

  const handleEditorDownload = () => {
    if (!activeEditorMedia?.src) {
      setNotice(w('notice.noAssetToDownload'));
      return;
    }
    const link = document.createElement('a');
    link.href = activeEditorMedia.src;
    link.download = activeEditorMedia.title || 'lovioa-media';
    link.target = '_blank';
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const getEditorMediaFrame = () => {
    const preview = editorPreviewRef.current;
    const media = activeEditorImage ? editorImageRef.current : editorVideoRef.current;
    if (!preview || !media) return null;

    const previewBounds = preview.getBoundingClientRect();
    const mediaBounds = media.getBoundingClientRect();
    const naturalWidth = activeEditorImage ? media.naturalWidth : media.videoWidth;
    const naturalHeight = activeEditorImage ? media.naturalHeight : media.videoHeight;
    if (!naturalWidth || !naturalHeight || !mediaBounds.width || !mediaBounds.height) {
      return {
        left: mediaBounds.left,
        top: mediaBounds.top,
        width: mediaBounds.width,
        height: mediaBounds.height,
        previewBounds,
      };
    }

    const aspectRatio = naturalWidth / naturalHeight;
    const boxAspectRatio = mediaBounds.width / mediaBounds.height;
    const width = boxAspectRatio > aspectRatio
      ? mediaBounds.height * aspectRatio
      : mediaBounds.width;
    const height = boxAspectRatio > aspectRatio
      ? mediaBounds.height
      : mediaBounds.width / aspectRatio;

    return {
      left: mediaBounds.left + (mediaBounds.width - width) / 2,
      top: mediaBounds.top + (mediaBounds.height - height) / 2,
      width,
      height,
      previewBounds,
    };
  };

  const getEditorPoint = (event) => {
    const frame = getEditorMediaFrame();
    if (!frame || !frame.width || !frame.height) return null;
    return {
      x: Math.min(100, Math.max(0, ((event.clientX - frame.left) / frame.width) * 100)),
      y: Math.min(100, Math.max(0, ((event.clientY - frame.top) / frame.height) * 100)),
    };
  };

  const getEditorSelectionStyle = (rect) => {
    const frame = getEditorMediaFrame();
    if (!frame?.previewBounds?.width || !frame.previewBounds.height) {
      return {
        left: `${rect.left}%`,
        top: `${rect.top}%`,
        width: `${rect.width}%`,
        height: `${rect.height}%`,
      };
    }
    const { previewBounds } = frame;
    return {
      left: `${((frame.left - previewBounds.left + frame.width * rect.left / 100) / previewBounds.width) * 100}%`,
      top: `${((frame.top - previewBounds.top + frame.height * rect.top / 100) / previewBounds.height) * 100}%`,
      width: `${(frame.width * rect.width / 100 / previewBounds.width) * 100}%`,
      height: `${(frame.height * rect.height / 100 / previewBounds.height) * 100}%`,
    };
  };

  const handleEditorPointerDown = (event) => {
    if (!activeEditorImage || !['selection', 'crop'].includes(editorTool)) return;
    const frame = getEditorMediaFrame();
    if (!frame
      || event.clientX < frame.left
      || event.clientX > frame.left + frame.width
      || event.clientY < frame.top
      || event.clientY > frame.top + frame.height) {
      return;
    }
    const point = getEditorPoint(event);
    if (!point) return;
    editorSelectionStartRef.current = point;
    setEditorSelectionRect({ left: point.x, top: point.y, width: 0, height: 0 });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handleEditorPointerMove = (event) => {
    const start = editorSelectionStartRef.current;
    if (!start || !activeEditorImage || !['selection', 'crop'].includes(editorTool)) return;
    const point = getEditorPoint(event);
    if (!point) return;
    setEditorSelectionRect({
      left: Math.min(start.x, point.x),
      top: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y),
    });
  };

  const handleEditorPointerUp = (event) => {
    const start = editorSelectionStartRef.current;
    if (!start) return;
    editorSelectionStartRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const point = getEditorPoint(event);
    if (!point) return;
    const rect = {
      left: Math.min(start.x, point.x),
      top: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y),
    };
    setEditorSelectionRect(rect);
    if (!rect || rect.width < 2 || rect.height < 2) {
      setEditorSelectionRect(null);
      setNotice(w('notice.invalidSelection'));
      return;
    }
    if (editorTool === 'selection') {
      switchToImageModel();
      const region = w('editor.selectionRegion', {
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
      const editPrompt = w('editor.promptSelection', { region });
      setPendingGenerationShotId(null);
      setPendingImageEditRequest(null);
      const request = {
        imageId: activeEditorImage.id,
        action: 'selection',
        label: w('editor.promptLabelSelection'),
        promptPrefix: editPrompt,
      };
      void submitImageEdit(request, editPrompt).then(submitted => {
        if (submitted) {
          setEditorTool(null);
          setEditorSelectionRect(null);
        }
      });
    } else {
      setNotice(w('notice.cropReady'));
    }
  };

  const prepareImageEdit = (action) => {
    if (!activeEditorImage) return;
    switchToImageModel();
    const actionPrompts = {
      removeBackground: w('editor.promptRemoveBackground'),
      enhance: w('editor.promptEnhanceImage'),
    };
    const editPrompt = actionPrompts[action];
    if (!editPrompt) return;
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setEditorTool(null);
    setEditorSelectionRect(null);
    setEditorPrompt(editPrompt);
    setPendingImageEditRequest({
      imageId: activeEditorImage.id,
      action,
      label: action === 'removeBackground'
        ? w('editor.promptLabelRemoveBackground')
        : w('editor.promptLabelEnhance'),
      promptPrefix: editPrompt,
    });
    setIsEditorPromptOpen(true);
    setEditorDeskMode('editor');
    setNotice(w('notice.editPromptReady', {
      label: action === 'removeBackground'
        ? w('editor.promptLabelRemoveBackground')
        : w('editor.promptLabelEnhance'),
    }));
  };

  const submitImageEdit = async (request, editPrompt) => {
    const image = imageAssets.find(item => item.id === request?.imageId);
    if (!image || !editPrompt?.trim()) return false;
    if (selectedVideoModel) {
      setNotice(w('notice.imageEditModelOnly'));
      return false;
    }
    if (!currentUser) {
      navigate('/auth', { state: { from: '/workspace' } });
      return false;
    }

    setGenerationError(null);
    setIsEditorBusy(true);
    setNotice(w('notice.submittingImageEdit', { label: request.label || w('editor.imageEdit') }));
    try {
      const promptReference = getPromptReferenceImages(editPrompt)[0] || null;
      const referenceImageUrl = promptReference?.src
        || promptReference?.imageUrl
        || image.src
        || image.imageUrl;
      const response = await api.createGenJob({
        model: selectedImageModel,
        size: getWorkspaceImageSize(selectedImageModelConfig, selectedAspectRatio),
        quality: 'standard',
        generationOptions: {
          aspectRatio: selectedAspectRatio,
          ...(activeEditorShot?.id ? {
            storyboardShotId: activeEditorShot.id,
            storyboardId: activeEditorShot.storyboardId || '',
          } : {}),
          ...(activeConversationId ? { conversationId: activeConversationId } : {}),
        },
        mode: 'edit',
        prompt: editPrompt.trim(),
        negativePrompt: '',
        category: 'Generated',
        referenceImageUrl,
        editStrength: 0.6,
        sourceChannel: `workspace-editor-${request.action || 'edit'}`,
      });
      const job = response?.job || response;
      if (!job?.id) throw new Error(w('notice.imageEditJobIdMissing'));
      registerGenerationJob({
        ...job,
        prompt: editPrompt.trim(),
        editorAction: request.action || 'edit',
        editorImageId: image.id,
        ...(activeEditorShot?.id ? {
          shotId: activeEditorShot.id,
          storyboardShotId: activeEditorShot.id,
        } : {}),
        sourceChannel: `workspace-editor-${request.action || 'edit'}`,
      });
      setNotice(w('notice.queuedImageEdit', { label: request.label || w('editor.imageEdit') }));
      setEditorDeskMode('queue');
      return true;
    } catch (error) {
      if (error.status === 401) {
        navigate('/auth', { state: { from: '/workspace' } });
      } else {
        reportGenerationError(error, w('notice.imageEditFailed', {
          label: request.label || w('editor.imageEdit'),
        }));
        setNotice(error.message || w('notice.imageEditFailed', { label: request.label || w('editor.imageEdit') }));
      }
      return false;
    } finally {
      setIsEditorBusy(false);
    }
  };

  const applyImageCrop = async () => {
    if (!activeEditorImage || !editorSelectionRect) return;
    setPendingGenerationShotId(null);
    setIsEditorBusy(true);
    setNotice(w('notice.cropping'));
    try {
      const source = await new Promise((resolve, reject) => {
        const image = new window.Image();
        image.crossOrigin = 'anonymous';
        const timeoutId = window.setTimeout(() => {
          image.onload = null;
          image.onerror = null;
          const error = new Error(w('notice.cropTimeout'));
          error.code = 'CROP_TIMEOUT';
          reject(error);
        }, 15000);
        image.onload = () => {
          window.clearTimeout(timeoutId);
          resolve(image);
        };
        image.onerror = () => {
          window.clearTimeout(timeoutId);
          reject(new Error(w('notice.cropSourceError')));
        };
        image.src = activeEditorImage.src;
      });
      if (!source.naturalWidth || !source.naturalHeight) {
        throw new Error(w('notice.cropSourceError'));
      }
      const sx = Math.round(source.naturalWidth * editorSelectionRect.left / 100);
      const sy = Math.round(source.naturalHeight * editorSelectionRect.top / 100);
      const sw = Math.max(1, Math.round(source.naturalWidth * editorSelectionRect.width / 100));
      const sh = Math.max(1, Math.round(source.naturalHeight * editorSelectionRect.height / 100));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(w('notice.cropCanvasError'));
      context.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
      const blob = await new Promise((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          const error = new Error(w('notice.cropTimeout'));
          error.code = 'CROP_TIMEOUT';
          reject(error);
        }, 15000);
        canvas.toBlob(value => {
          window.clearTimeout(timeoutId);
          value ? resolve(value) : reject(new Error(w('notice.emptyCrop')));
        }, 'image/png');
      });
      const result = await api.uploadAsset(new File([blob], `${activeEditorImage.title || 'image'}-crop.png`, { type: 'image/png' }));
      if (!result?.url) throw new Error(w('notice.cropUploadFailed'));
      const image = {
        id: `upload-image-${Date.now()}`,
        title: activeEditorImage.title || w('asset.imageNameFallback'),
        meta: w('asset.sourceCropped'),
        sourceType: 'cropped',
        src: result.url,
        imageUrl: result.url,
      };
      setUploadedImages(current => [image, ...current]);
      setEditorSelection({ type: 'image', id: image.id });
      setEditorTool(null);
      setEditorSelectionRect(null);
      setNotice(w('notice.cropAdded'));
    } catch (error) {
      const message = error?.code === 'REQUEST_TIMEOUT' || error?.code === 'CROP_TIMEOUT'
        ? w('notice.cropTimeout')
        : error.message || w('notice.cropFailed');
      setNotice(message);
    } finally {
      setIsEditorBusy(false);
    }
  };

  const extractVideoTailFrame = async () => {
    if (!activeEditorVideo) return;
    setIsEditorBusy(true);
    setNotice(w('notice.extractingTail'));
    try {
      const result = await api.extractAgentVideoTailFrame(activeEditorVideo.src);
      if (!result?.url) throw new Error(w('notice.tailFrameUploadFailed'));
      const tailFrameMention = activeEditorShot?.id
        ? `@${getStoryboardTailFrameAlias(activeEditorShot)}`
        : '';
      const image = {
        id: `upload-image-${Date.now()}`,
        ...(tailFrameMention ? { name: tailFrameMention.replace(/^@/, ''), mention: tailFrameMention } : {}),
        title: activeEditorVideo.title || w('asset.imageNameFallback'),
        meta: w('asset.sourceTailFrame'),
        sourceType: 'tailFrame',
        sourceShotId: activeEditorShot?.id || '',
        sourceShotScene: activeEditorShot?.scene || '',
        sourceVideoId: activeEditorVideo.id || '',
        sourceVideoUrl: activeEditorVideo.src,
        src: result.url,
        imageUrl: result.url,
      };
      setUploadedImages(current => [image, ...current]);
      setEditorSelection({ type: 'image', id: image.id });
      setNotice(w('notice.tailFrameAdded'));
    } catch (error) {
      setNotice(error.message || w('notice.tailFrameExtractFailed'));
    } finally {
      setIsEditorBusy(false);
    }
  };

  const prepareVideoEnhancement = () => {
    if (!activeEditorVideo) return;
    const videoPrompt = w('editor.promptEnhanceVideo', { title: activeEditorVideo.title });
    setPendingGenerationShotId(null);
    setPendingReferenceAssetId(null);
    setPendingImageEditRequest(null);
    setPrompt(videoPrompt);
    setNotice(w('notice.videoEnhanceReady'));
  };

  const editorPromptContext = pendingImageEditRequest
    ? {
        kind: 'imageEdit',
        label: pendingImageEditRequest.label,
        prompt: editorPrompt,
      }
    : pendingGenerationRequest
      ? {
          kind: 'shot',
          label: `${w('chat.shotMode', { scene: pendingGenerationRequest.shot.scene })} · ${editorModelKind === 'video' ? w('chat.videoGeneration') : w('chat.imageGeneration')}`,
          prompt: pendingGenerationRequest.prompt,
        }
      : pendingReferenceImageRequest
        ? {
            kind: 'reference',
            label: `${getReferenceAssetTypeLabel(pendingReferenceImageRequest.asset.type)} · ${pendingReferenceImageRequest.asset.name}`,
            prompt: pendingReferenceImageRequest.prompt,
          }
        : activeEditorShot?.prompt
          ? {
              kind: 'shot',
              label: `${w('chat.shotMode', { scene: activeEditorShot.scene })} · ${editorModelKind === 'video' ? w('chat.videoGeneration') : w('chat.imageGeneration')}`,
              prompt: editorModelKind === 'image'
                ? activeEditorShot.imagePrompt || activeEditorShot.prompt
                : activeEditorShot.videoPrompt || activeEditorShot.prompt,
            }
          : null;

  useEffect(() => {
    if (!isEditorPromptOpen) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const input = editorPromptInputRef.current;
      input?.focus();
      input?.select?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isEditorPromptOpen]);

  const generationSettingsProps = {
    translate: w,
    modelKind: editorModelKind,
    selectedVideoModel,
    selectedModelOption,
    selectedModelId,
    videoModelOptions,
    availableAspectRatios,
    selectedAspectRatio: activeAspectRatio,
    availableVideoResolutions,
    activeVideoResolution,
    selectedVideoDuration: activeVideoDuration,
    availableVideoDurations,
    videoDurationUnavailable: videoCapabilitiesError
      ? w('system.videoCapabilityError')
      : w('system.videoDurationUnavailable'),
    openComposerMenu,
    setOpenComposerMenu,
    handleImageModelChange,
    setSelectedAspectRatio,
    setSelectedVideoResolution,
    setSelectedVideoDuration,
  };
  const displayedMessages = isPublicShareReplay ? publicReplayMessages : messages;

  const editorMentionReferences = useMemo(() => {
    const shotNodes = storyboardShots.map((shot, index) => ({
      id: `workspace-shot-${shot.id || index}`,
      type: 'shotNode',
      data: {
        type: 'shotNode',
        shotId: shot.id || `shot-${index + 1}`,
          title: shot.title || `镜头 ${shot.scene || String(index + 1).padStart(2, '0')}`,
        label: shot.title || shot.scene || `镜头 ${index + 1}`,
        prompt: shot.prompt || shot.description || '',
        imageUrl: shot.imageUrl || shot.storyboardUrl || shot.referenceImageUrl || '',
        src: shot.imageUrl || shot.storyboardUrl || shot.referenceImageUrl || '',
      },
    }));
    const mentionAssets = [
      ...referenceAssets,
      ...imageAssets.map(asset => ({ ...asset, type: 'image' })),
      ...videoAssets.map(asset => ({ ...asset, type: 'video' })),
    ].map((asset, index) => ({
      ...asset,
      id: asset.id || `workspace-asset-${index + 1}`,
      type: asset.type || 'image',
      name: asset.name
        || (asset.mention ? asset.mention.replace(/^@/, '') : '')
        || asset.title
        || `素材 ${index + 1}`,
      url: asset.url || asset.src || asset.imageUrl || '',
    }));
    return buildMentionReferences({
      canvasNodes: shotNodes,
      assets: mentionAssets,
      project: null,
    });
  }, [imageAssets, referenceAssets, storyboardShots, videoAssets]);

  const resolveEditorPromptMention = useCallback((mentionName) => {
    const resolved = resolvePromptMention(mentionName);
    if (resolved.asset || resolved.image) return resolved;
    const reference = editorMentionReferences.find(candidate => (
      [candidate.token, ...(candidate.legacyTokens || []), `@${candidate.alias}`]
        .filter(Boolean)
        .some(token => token === mentionName)
    ));
    if (!reference) return {};
    return {
      asset: {
        id: reference.id,
        name: reference.alias,
        title: reference.label,
        src: reference.thumbnailUrl,
        url: reference.url,
        thumbnailUrl: reference.thumbnailUrl,
      },
    };
  }, [editorMentionReferences, resolvePromptMention]);

  const editorPromptPanel = !replayOpen && editorPromptContext && isEditorPromptOpen ? (
    <EditorGenerationPrompt
      composerRef={generationComposerRef}
      prompt={editorPrompt}
      activeImageAssets={activeImageAssets}
      activeVideo={activeVideo}
      referenceAssets={referenceAssets}
      imageAssets={imageAssets}
      mentionReferences={editorMentionReferences}
      resolveMention={resolveEditorPromptMention}
      inputRef={editorPromptInputRef}
      isEnhancing={isEnhancing}
      canSubmit={Boolean(editorPrompt.trim())
        && !continuityPreparingShotId
        && (!pendingGenerationRequest
          || editorModelKind !== 'video'
          || Boolean(activeAspectRatio && activeVideoResolution && activeVideoDuration))
        && (
          Boolean(pendingImageEditRequest)
          || Boolean(pendingGenerationRequest)
          || pendingReferenceImageRequest?.status === 'ready'
        )}
      onClose={closeEditorPrompt}
      onPromptChange={setEditorPrompt}
      onRemoveImage={removeImageReference}
      onRemoveVideo={removeVideoReference}
      onEnhance={handleEnhanceEditorPrompt}
      onSubmit={handleEditorPromptSubmit}
      onKeyDown={handleEditorPromptKeyDown}
      generationError={generationError}
      onDismissGenerationError={() => setGenerationError(null)}
      translateGlobal={key => currentI18n.t(key)}
      settingsProps={generationSettingsProps}
      continuity={editorContinuity ? {
        ...editorContinuity,
        isPreparing: continuityPreparingShotId === pendingGenerationRequest?.shot?.id,
      } : null}
      onToggleContinuity={handleToggleContinuity}
      translate={w}
    />
  ) : null;

  return (
    <div className={`workspace ${compactLayout ? 'workspace--compact' : ''}${chatOnly ? ' workspace--chat-only' : ''}${isPublicShareReplay ? ' workspace--share-replay' : ''}`}>
      <SEO title={w('meta.title')} description={w('meta.description')} />

      <header className="workspace__topbar">
        <div className="workspace__brand-lockup">
          <Link className="workspace__brand" to="/">
            <span className="workspace__brand-mark" aria-hidden="true"><SketchIcon name="mark" size={19} /></span>
            <span>Lovioa</span>
          </Link>
          <span className="workspace__divider" />
          <span className="workspace__workspace-name">{w('brand')}</span>
          <span className={`workspace__status-dot ${conversationSyncTone}`} title={conversationSyncTitle} />
        </div>
        <WorkflowNav />

        <div className="workspace__topbar-center">
          <span className={`workspace__save-state ${conversationSyncTone}`} title={conversationSyncTitle}>
            <Clock3 size={13} /> {conversationSyncLabel}
          </span>
        </div>

        <div className="workspace__topbar-actions" ref={topbarRef}>
          {currentUser && (
            <Link to="/balance" className="workspace__credits-pill" title={w('topbar.credits')}>
              <Coins size={14} />
              <span>{Number(credits ?? 0).toLocaleString()}</span>
            </Link>
          )}
          <button
            className={`workspace__icon-button ${openHeaderMenu === 'shortcuts' ? 'is-active' : ''}`}
            type="button"
            title={w('topbar.shortcuts')}
            aria-label={w('topbar.shortcuts')}
            aria-haspopup="dialog"
            aria-controls="workspace-shortcuts-popover"
            aria-expanded={openHeaderMenu === 'shortcuts'}
            onClick={() => setOpenHeaderMenu(current => current === 'shortcuts' ? null : 'shortcuts')}
          >
            <Command size={16} />
          </button>
          <button
            className={`workspace__icon-button ${openHeaderMenu === 'settings' ? 'is-active' : ''}`}
            type="button"
            title={w('topbar.settings')}
            aria-label={w('topbar.settings')}
            aria-haspopup="dialog"
            aria-controls="workspace-settings-popover"
            aria-expanded={openHeaderMenu === 'settings'}
            onClick={() => setOpenHeaderMenu(current => current === 'settings' ? null : 'settings')}
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            className="workspace__icon-button workspace__icon-button--theme"
            type="button"
            title={theme === 'studio' ? w('topbar.lightTheme') : w('topbar.darkTheme')}
            aria-label={theme === 'studio' ? w('topbar.lightTheme') : w('topbar.darkTheme')}
            aria-pressed={theme === 'studio'}
            onClick={() => setTheme(theme === 'studio' ? 'editorial' : 'studio')}
          >
            {theme === 'studio' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <Link className="workspace__studio-link" to="/video-studio" title={w('topbar.videoStudio')}>
            <Film size={14} /> {w('topbar.videoStudio')}
          </Link>
          <Link className="workspace__studio-link" to="/workspace/canvas" title="打开画布">
            <Frame size={14} /> 画布
          </Link>
          <Link className="workspace__back-link" to="/">{w('topbar.backToGallery')}</Link>
          <button
            className={`workspace__avatar ${openHeaderMenu === 'account' ? 'is-active' : ''}`}
            type="button"
            title={currentUser ? w('topbar.account') : w('topbar.signIn')}
            aria-label={currentUser ? w('topbar.account') : w('topbar.signIn')}
            aria-haspopup={currentUser ? 'menu' : undefined}
            aria-controls={currentUser ? 'workspace-account-popover' : undefined}
            aria-expanded={openHeaderMenu === 'account'}
            onClick={() => {
              if (!currentUser) {
                navigate('/auth', { state: { from: '/workspace' } });
                return;
              }
              setOpenHeaderMenu(current => current === 'account' ? null : 'account');
            }}
          >
            {currentUser?.username?.slice(0, 1).toUpperCase() || 'A'}
          </button>

          {openHeaderMenu === 'shortcuts' && (
            <div id="workspace-shortcuts-popover" className="workspace__header-popover workspace__header-popover--shortcuts" role="dialog" aria-label={w('shortcuts.title')}>
              <div className="workspace__header-popover-heading">
                <div>
                  <strong>{w('shortcuts.title')}</strong>
                  <span>{w('shortcuts.currentWorkspace')}</span>
                </div>
                <button type="button" aria-label={w('shortcuts.close')} onClick={() => setOpenHeaderMenu(null)}><X size={15} /></button>
              </div>
              <div className="workspace__shortcut-list">
                <div><span>{w('shortcuts.open')}</span><kbd>Ctrl / ⌘ /</kbd></div>
                <div><span>{w('shortcuts.sendPrompt')}</span><kbd>Ctrl / ⌘ Enter</kbd></div>
                <div><span>{w('shortcuts.closePopover')}</span><kbd>Esc</kbd></div>
              </div>
            </div>
          )}

          {openHeaderMenu === 'settings' && (
            <div id="workspace-settings-popover" className="workspace__header-popover workspace__header-popover--settings" role="dialog" aria-label={w('settings.title')}>
              <div className="workspace__header-popover-heading">
                <div>
                  <strong>{w('settings.title')}</strong>
                  <span>{w('settings.syncTheme')}</span>
                </div>
                <button type="button" aria-label={w('settings.close')} onClick={() => setOpenHeaderMenu(null)}><X size={15} /></button>
              </div>
              <div className="workspace__setting-row">
                <div className="workspace__setting-label">
                  <Palette size={15} />
                  <span>{w('settings.theme')}</span>
                </div>
                <div className="workspace__theme-switch" role="group" aria-label={w('settings.theme')}>
                  <button type="button" className={theme === 'editorial' ? 'is-active' : ''} aria-pressed={theme === 'editorial'} onClick={() => setTheme('editorial')}>{w('settings.light')}</button>
                  <button type="button" className={theme === 'studio' ? 'is-active' : ''} aria-pressed={theme === 'studio'} onClick={() => setTheme('studio')}>{w('settings.dark')}</button>
                </div>
              </div>
              <div className="workspace__setting-row">
                <div className="workspace__setting-label">
                  <SlidersHorizontal size={15} />
                  <span>{w('settings.compact')}</span>
                </div>
                <button
                  type="button"
                  className={`workspace__toggle ${compactLayout ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={compactLayout}
                  aria-label={w('settings.compact')}
                  onClick={() => updateWorkspaceSetting('compactLayout', !compactLayout)}
                >
                  <span aria-hidden="true" />
                </button>
              </div>
              <div className="workspace__setting-row">
                <div className="workspace__setting-label">
                  <Clock3 size={15} />
                  <span>{w('settings.autoScroll')}</span>
                </div>
                <button
                  type="button"
                  className={`workspace__toggle ${autoScrollChat ? 'is-on' : ''}`}
                  role="switch"
                  aria-checked={autoScrollChat}
                  aria-label={w('settings.autoScroll')}
                  onClick={() => updateWorkspaceSetting('autoScrollChat', !autoScrollChat)}
                >
                  <span aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {openHeaderMenu === 'account' && currentUser && (
            <div id="workspace-account-popover" className="workspace__header-popover workspace__header-popover--account" role="menu" aria-label={w('topbar.account')}>
              <div className="workspace__account-summary">
                <span className="workspace__account-avatar">{currentUser.username?.slice(0, 1).toUpperCase() || 'A'}</span>
                <div>
                  <strong>{currentUser.username || w('account.user')}</strong>
                  <span>{currentUser.email || w('account.signedIn')}</span>
                </div>
              </div>
              <div className="workspace__header-divider" />
              <Link to={`/profile/${currentUser.id}`} className="workspace__header-menu-item" onClick={() => setOpenHeaderMenu(null)}>
                <UserRound size={15} /> {w('account.profile')}
              </Link>
              <Link to="/history" className="workspace__header-menu-item" onClick={() => setOpenHeaderMenu(null)}>
                <Clock3 size={15} /> {w('account.history')}
              </Link>
              <button
                type="button"
                className="workspace__header-menu-item workspace__header-menu-item--danger"
                onClick={() => {
                  logout();
                  setOpenHeaderMenu(null);
                }}
              >
                <LogOut size={15} /> {w('account.signOut')}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="workspace__body" inert={replayOpen || undefined}>
        <section className="workspace-panel workspace-panel--chat">
          <PanelHeader
            icon={<SketchIcon name="chat" />}
            title={w('conversation.panel')}
            meta={activeConversation?.title || w('conversation.realEntry')}
            action={(
              <button
                className="workspace-panel__more"
                type="button"
                title={w('conversation.openHistory')}
                aria-label={w('conversation.openHistory')}
                aria-expanded={showConversationList}
                onClick={() => setShowConversationList(current => !current)}
              >
                <MoreHorizontal size={17} />
              </button>
            )}
          />
          <div className="workspace-panel__content workspace-panel__content--chat">
            {showConversationList && (
              <div className="chat__history-panel">
                <div className="chat__history-toolbar">
                  <div>
                    <strong>{w('conversation.history')}</strong>
                    <span>{w('conversation.count', { count: conversations.length })}</span>
                  </div>
                  <button type="button" title={w('conversation.create')} aria-label={w('conversation.create')} onClick={handleNewConversation}><Plus size={15} /></button>
                </div>
                <div className="chat__history-list">
                  {orderedConversations.map(conversation => (
                    <div className={`chat__history-item ${conversation.id === activeConversationId ? 'is-active' : ''}`} key={conversation.id}>
                      {editingConversationId === conversation.id ? (
                        <form className="chat__history-rename" onSubmit={saveConversationTitle}>
                        <input value={conversationTitleDraft} onChange={event => setConversationTitleDraft(event.target.value)} autoFocus aria-label={w('conversation.name')} />
                          <button type="submit" title={w('conversation.saveName')} aria-label={w('conversation.saveName')}><Check size={13} /></button>
                        </form>
                      ) : (
                        <>
                          <button className="chat__history-select" type="button" onClick={() => handleSelectConversation(conversation)}>
                            <strong>{conversation.title}</strong>
                            <small>{w('conversation.messages', { count: conversation.messages.length })} · {formatDate(conversation.updatedAt)}</small>
                          </button>
                          <div className="chat__history-actions">
                            <button type="button" title={w('conversation.rename')} aria-label={`${w('conversation.rename')}${conversation.title}`} onClick={event => startRenameConversation(conversation, event)}><Pencil size={13} /></button>
                            <button type="button" title={w('conversation.delete')} aria-label={`${w('conversation.delete')}${conversation.title}`} onClick={event => handleDeleteConversation(conversation.id, event)}><X size={13} /></button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="chat__scroll" ref={chatScrollRef} onScroll={handleChatScroll}>
                  <div className="chat__messages">
                {displayedMessages.length === 0 ? (
                  <div className="chat__empty">
                    <SketchIcon name="spark" size={19} />
                    <p>{w('conversation.empty')}</p>
                  </div>
                ) : displayedMessages.map(message => {
                  const isAssistant = message.role === 'assistant';
                  const displayStatus = getAssistantDisplayStatus(message);
                  const hasToolActivity = isAssistant && [
                    ...(Array.isArray(message.steps) ? message.steps : []),
                    ...(Array.isArray(message.runEvents) ? message.runEvents : []),
                  ].some(isRenderableAgentToolStep);
                  const hasLiveAgentStatus = isAssistant
                    && displayStatus === 'running'
                    && ['connecting', 'thinking'].includes(message.runPhase)
                    && String(message.runStatusText || '').trim();
                  const isStreamingAssistantText = isAssistant
                    && displayStatus === 'running'
                    && message.textKind === 'assistant_text';
                  const hasAssistantAnswer = isAssistant
                    && (
                      message.textKind === 'assistant_text'
                      || (!message.textKind && displayStatus === 'completed')
                    );
                  const displayMessageText = formatReferenceMentionsForDisplay(
                    message.text,
                    referenceAssets,
                  );
                  return (
                    <article
                      className={`chat-message ${isAssistant ? 'chat-message--assistant' : 'chat-message--user'} ${displayStatus === 'running' ? 'is-running' : ''} ${displayStatus === 'completed' ? 'is-completed' : ''} ${isStreamingAssistantText ? 'is-text-streaming' : ''} ${displayStatus === 'failed' ? 'is-failed' : ''} ${displayStatus === 'interrupted' ? 'is-interrupted' : ''} ${displayStatus === 'cancelled' ? 'is-cancelled' : ''}`}
                      data-chat-flow-kind={isAssistant ? 'assistant-turn' : 'user-message'}
                      data-run-status={isAssistant ? displayStatus : undefined}
                      data-run-id={isAssistant ? message.runId || undefined : undefined}
                      data-replay-active={
                        (
                          isPublicShareReplay
                            ? message.replayFrameIndex === replayIndex
                            : replayOpen
                              && isAssistant
                              && String(message.runId || '') === String(replayRun?.run?.id || '')
                        ) ? 'true' : undefined
                      }
                      key={message.id}
                    >
                      <div className="chat-message__body">
                        {hasLiveAgentStatus && !message.publicReplayTool && (
                          <AgentRunStatus summary={message.runStatusText} />
                        )}
                        {hasToolActivity && (
                          <div className="chat-message__tool-flow" data-chat-flow-kind="tool-stream">
                            <AgentActivity
                              steps={message.steps}
                              events={message.runEvents}
                              messageStatus={displayStatus}
                              preserveSteps={message.publicReplayTool === true}
                              activeStepIdentity={message.publicReplayActiveStepIdentity || ''}
                              translate={w}
                            />
                          </div>
                        )}
                        {hasLiveAgentStatus && message.publicReplayTool && (
                          <AgentRunStatus summary={message.runStatusText} />
                        )}
                        {isAssistant ? (
                          <div className="chat-message__answer-flow" data-chat-flow-kind="assistant-answer">
                            {displayStatus === 'failed' && message.resumable ? (
                              <AgentRecovery
                                translate={w}
                                state="failed"
                                detail={message.textKind === 'agent_status' ? '' : displayMessageText}
                                canResume
                                onRetry={() => handleRetryInterruptedMessage(message)}
                                onDiscard={() => handleDiscardInterruptedMessage(message)}
                              />
                            ) : message.cancelled ? (
                              message.publicReplayTool
                                ? <AgentOutcome message={message} translate={w} />
                                : null
                            ) : displayStatus === 'failed'
                              && !(
                                Array.isArray(message.steps)
                                && message.steps.some(step => getAgentStepState(step?.status) === 'failed')
                              ) ? (
                                <AgentOutcome message={message} translate={w} />
                              ) : displayStatus === 'interrupted' ? (
                                <AgentRecovery
                                  translate={w}
                                  detail={message.textKind === 'agent_status' ? '' : displayMessageText}
                                  canResume={Boolean(message.runId)}
                                  onRetry={() => handleRetryInterruptedMessage(message)}
                                  onDiscard={() => handleDiscardInterruptedMessage(message)}
                                />
                              ) : hasAssistantAnswer ? (
                                <MarkdownMessage className={isStreamingAssistantText ? 'is-streaming' : ''}>
                                  {displayMessageText}
                                </MarkdownMessage>
                              ) : null}
                          </div>
                        ) : (
                          <p className={displayStatus === 'running' ? 'chat-message__status' : 'chat-message__plain'}>
                            {displayStatus === 'running' ? <span className="chat-message__status-text">{displayMessageText}</span> : displayMessageText}
                          </p>
                        )}
                        {isAssistant && !message.publicReplayTool && (message.runId || (message.status === 'completed' && String(message.text || '').trim())) && (
                          <footer className="chat-message__footer">
                            <span>{message.time}</span>
                            <div className="chat-message__footer-actions">
                              {message.status === 'completed' && String(message.text || '').trim() && (
                                <button
                                  type="button"
                                  className="chat-message__copy"
                                  title={w('conversation.copyMessage')}
                                  aria-label={w('conversation.copyMessage')}
                                  onClick={() => handleCopyAssistantMessage(message)}
                                >
                                  <Copy size={12} />
                                  <span>{w('conversation.copyMessage')}</span>
                                </button>
                              )}
                              {message.runId && displayStatus !== 'running' && (
                                <button
                                  type="button"
                                  className="chat-message__replay"
                                  title={w('conversation.replay.open')}
                                  aria-label={w('conversation.replay.open')}
                                  onClick={() => openAgentReplay(message.runId)}
                                >
                                  <Play size={12} />
                                  <span>{w('conversation.replay.open')}</span>
                                </button>
                              )}
                            </div>
                          </footer>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              {showChatJumpToLatest && autoScrollChat && (
                <button
                  type="button"
                  className="chat__jump-latest"
                  onClick={jumpChatToLatest}
                  title={w('conversation.scrollToLatest')}
                  aria-label={w('conversation.scrollToLatest')}
                >
                  <ArrowDown size={13} aria-hidden="true" />
                  <span>{w('conversation.newMessages')}</span>
                </button>
              )}
            </div>

            <div className="chat__composer">
              {workspaceAgentFiles.length > 0 && (
                <div className="chat__composer-context chat__composer-context--files">
                  <div className="chat__working-set">
                    <div className="chat__clip-list">
                      {workspaceAgentFiles.map(file => {
                        const mimeType = String(file.mimeType || '').toLowerCase();
                        const isImageFile = mimeType.startsWith('image/');
                        const isVideoFile = mimeType.startsWith('video/');
                        const readStatus = file.readStatus
                          || (isImageFile || isVideoFile
                            ? 'media_only'
                            : file.textContent
                              ? 'readable'
                              : 'unreadable');
                        const readStatusLabel = {
                          readable: w('chat.fileStatusReadable'),
                          partial: w('chat.fileStatusPartial'),
                          media_only: w('chat.fileStatusMedia'),
                          unreadable: w('chat.fileStatusUnavailable'),
                        }[readStatus] || w('chat.fileStatusUnavailable');
                        const fileTitle = [file.title || file.name, file.readError].filter(Boolean).join(' · ');
                        return (
                          <div
                            className="chat-clip chat-clip--file"
                            key={file.id}
                            title={fileTitle}
                            data-read-status={readStatus}
                          >
                            {isImageFile ? (
                              <img src={file.src} alt={file.title || file.name} />
                            ) : isVideoFile ? (
                              <span className="chat-clip__video">
                                <video src={file.src} muted playsInline preload="none" />
                                <Play size={11} fill="currentColor" />
                              </span>
                            ) : (
                              <span className="chat-clip__file-icon"><FileText size={15} /></span>
                            )}
                            <a
                              className="chat-clip__file-name"
                              href={file.src || file.url}
                              target="_blank"
                              rel="noreferrer"
                              download={file.name || file.title}
                            >
                              {file.title || file.name}
                            </a>
                            {file.size > 0 && <small>{formatFileSize(file.size)}</small>}
                            {file.version > 1 && <small className="chat-clip__file-version">v{file.version}</small>}
                            <small className="chat-clip__file-status">{readStatusLabel}</small>
                            <button
                              type="button"
                              onClick={() => removeAgentFile(file)}
                              title={w('chat.removeFile', { title: file.title || file.name })}
                              aria-label={w('chat.removeFile', { title: file.title || file.name })}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              <div className="chat__prompt-editor">
                <MentionEditor
                  ref={promptInputRef}
                  className="chat__prompt-input"
                  aria-label={w('chat.creativePromptAria')}
                  placeholder={w('chat.creativePlaceholder')}
                  value={prompt}
                  referenceAssets={referenceAssets}
                  imageAssets={imageAssets}
                  resolveMention={resolvePromptMention}
                  onChange={setPrompt}
                  onMouseDown={handlePromptInputMouseDown}
                  onClick={handlePromptInputClick}
                  onKeyDown={handlePromptKeyDown}
                />
              </div>
              <div className="chat__composer-footer">
                <div className="chat__composer-toolbar">
                  <div className="chat__composer-tools chat__composer-tools--top">
                    <input
                      ref={agentFileInputRef}
                      className="workspace__hidden-input"
                      type="file"
                      accept="*/*"
                      multiple
                      onChange={handleAgentFileUpload}
                    />
                    <button
                      type="button"
                      title={isUploadingFile ? w('chat.uploadingFiles') : w('chat.addFile')}
                      aria-label={isUploadingFile ? w('chat.uploadingFiles') : w('chat.addFile')}
                      onClick={() => agentFileInputRef.current?.click()}
                      disabled={isUploadingFile}
                    >
                      <Paperclip size={15} />
                    </button>
                    <button type="button" title={w('chat.enhancePrompt')} onClick={handleEnhancePrompt} className={isEnhancing ? 'is-loading' : ''}><WandSparkles size={15} /></button>
                    <button type="button" title={w('chat.saveToShot')} onClick={savePromptToShot} disabled={!activeShot || !hasPrompt}><Save size={15} /></button>
                    <button
                      type="button"
                      className={`chat__generation-toggle ${generationPermission ? 'is-enabled' : ''}`}
                      role="switch"
                      aria-checked={generationPermission}
                      aria-label={w('chat.generationPermission')}
                      title={w(generationPermission ? 'chat.disableGenerationPermission' : 'chat.enableGenerationPermission')}
                      onClick={() => setGenerationPermission(current => !current)}
                    >
                      {generationPermission ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />}
                      <span>{w('chat.generationPermission')}</span>
                      <small>{w(generationPermission ? 'chat.generationPermissionOn' : 'chat.generationPermissionOff')}</small>
                    </button>
                    <button
                      type="button"
                      className={`chat__generation-toggle ${bashPermission ? 'is-enabled' : ''}`}
                      role="switch"
                      aria-checked={bashPermission}
                      aria-label={w('chat.commandPermission')}
                      title={w(bashPermission ? 'chat.disableCommandPermission' : 'chat.enableCommandPermission')}
                      onClick={() => setBashPermission(current => !current)}
                    >
                      {bashPermission ? <Terminal size={14} aria-hidden="true" /> : <Command size={14} aria-hidden="true" />}
                      <span>{w('chat.commandPermission')}</span>
                      <small>{w(bashPermission ? 'chat.commandPermissionOn' : 'chat.commandPermissionOff')}</small>
                    </button>
                    {hasPrompt && (
                      <button
                        className="chat__composer-clear"
                        type="button"
                        title={w('chat.clearComposer')}
                        aria-label={w('chat.clearComposer')}
                        onMouseDown={event => event.preventDefault()}
                        onClick={clearComposer}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                <button
                  className={`chat__send ${activeAgentRun ? 'is-running' : ''}`}
                  type="button"
                  onClick={activeAgentRun ? handleCancelAgentRun : handleSend}
                  disabled={!activeAgentRun && (!hasPrompt || isUploadingFile)}
                  title={activeAgentRun ? w('conversation.stopAgent') : w('chat.sendToAgent')}
                  aria-label={activeAgentRun ? w('conversation.stopAgent') : w('chat.sendToAgent')}
                >
                  {activeAgentRun
                    ? <Square size={14} fill="currentColor" aria-hidden="true" />
                    : <ArrowUp size={16} aria-hidden="true" />}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="workspace-panel workspace-panel--images">
          <PanelHeader
            icon={<SketchIcon name="image" />}
            title={w('image.panel')}
            meta={w('image.meta', {
              pending: replayOpen
                ? 0
                : referenceImageRequests.filter(item => item.status !== 'completed').length,
              count: (displayedImageAssets || imageAssets).length,
            })}
            action={!replayOpen && <button className="workspace-panel__more" type="button" title={w('image.add')} onClick={() => imageInputRef.current?.click()}><Plus size={17} /></button>}
          />
          <div className="workspace-panel__content">
            <input ref={imageInputRef} className="workspace__hidden-input" type="file" accept="image/*" onChange={handleImageUpload} />
            {replayOpen && displayedReferenceAssets.length > 0 && (
              <section className="image-queue" aria-label={w('image.listAria')}>
                <div className="image-queue__header">
                  <div><span className="image-queue__eyebrow">{w('image.referenceAssets')}</span></div>
                  <span className="image-queue__count">{displayedReferenceAssets.length}</span>
                </div>
                <div className="image-request-list">
                  {displayedReferenceAssets.map(asset => (
                    <article className="image-request image-request--ready" key={asset.id || asset.key}>
                      <div className="image-request__main">
                        <span className="image-request__media">
                          <ImagePlus size={18} />
                          <small>{getReferenceAssetTypeLabel(asset.type)}</small>
                          <span className="image-request__scene">{getReferenceAssetTypeLabel(asset.type)}</span>
                        </span>
                        <span className="image-request__body">
                          <span className="image-request__meta">
                            <strong>{asset.name}</strong>
                            <small>{asset.type}</small>
                          </span>
                          <span className="image-request__prompt">{asset.description || asset.prompt}</span>
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
            {!replayOpen && referenceImageRequests.length > 0 && (
              <section className="image-queue" aria-label={w('image.listAria')}>
                <div className="image-queue__header">
                  <div><span className="image-queue__eyebrow">{w('image.referenceAssets')}</span></div>
                  <span className="image-queue__count">{referenceImageRequests.length}</span>
                </div>
                <div className="image-request-list">
                  {referenceImageRequests.map(request => {
                    const { asset } = request;
                    return (
                      <article className={`image-request image-request--${request.status}`} key={request.id}>
                        <button className="image-request__main" type="button" onClick={() => selectReferenceAsset(asset)}>
                          <span className="image-request__media">
                            {request.completedImage?.imageUrl ? (
                              <img src={request.completedImage.imageUrl} alt={w('image.referenceGeneratedAlt', { name: asset.name })} />
                            ) : (
                              <>
                                <ImagePlus size={18} />
                                <small>{request.status === 'generating' ? w('image.generating') : w('image.pending')}</small>
                              </>
                            )}
                            <span className="image-request__scene">{getReferenceAssetTypeLabel(asset.type)}</span>
                          </span>
                          <span className="image-request__body">
                            <span className="image-request__meta">
                              <strong>{asset.name}</strong>
                              <small>{request.status === 'completed' ? w('image.completed') : request.status === 'generating' ? w('image.generating') : w('image.waiting')}</small>
                            </span>
                            <span className="image-request__prompt">{request.prompt || w('image.promptEmpty')}</span>
                          </span>
                        </button>
                        <div className="image-request__actions">
                          <button type="button" className="image-request__copy" title={w('image.copyPrompt')} aria-label={`${w('image.copyPrompt')}${asset.name}`} onClick={() => handleCopyReferencePrompt(request)}>
                            <Copy size={13} />
                          </button>
                          <button type="button" className="image-request__generate" onClick={() => { selectReferenceAsset(asset); openEditorPromptForReference(asset); }} disabled={request.status !== 'ready'} title={w('image.generateReference')}>
                            {request.status === 'generating' ? <LoaderCircle size={13} className="is-spinning" /> : request.status === 'completed' ? <Check size={13} /> : <Sparkles size={13} />}
                            <span>{request.status === 'generating' ? w('image.generating') : request.status === 'completed' ? w('image.completed') : selectedVideoModel ? w('image.needImageModel') : w('image.generateReference')}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
            {(displayedImageAssets || imageAssets).length > 0 ? (
              <div className="asset-grid asset-grid--images">
                {visibleImageAssets.map(image => {
                  const isSelected = replayOpen
                    ? replayWorkspaceSnapshot?.selectedImageIds?.includes(image.id)
                    : selectedImages.includes(image.id);
                  return (
                    <div
                      className={`asset-card ${isSelected ? 'is-selected' : ''} ${locatedImageId === image.id ? 'is-located' : ''}`}
                      data-workspace-image-id={image.id}
                      key={image.id}
                    >
                      <button className="asset-card__select" type="button" onClick={() => toggleImage(image)}>
                        <span className="asset-card__media"><img src={image.src} alt={image.title} loading="lazy" decoding="async" /><span className="asset-card__overlay">{isSelected ? <Check size={16} /> : <Plus size={16} />}</span>{isSelected && <span className="asset-card__selected">{w('asset.selected')}</span>}</span>
                        <span className="asset-card__copy">
                          <strong>{image.title}</strong>
                          <small>
                            {image.meta}
                            {image.versionCount > 1
                              ? ` · ${w('image.version', { version: image.version, count: image.versionCount })}`
                              : ''}
                          </small>
                        </span>
                      </button>
                      <button className="asset-card__delete" type="button" title={w('asset.removeImage', { title: image.title })} aria-label={w('asset.removeImage', { title: image.title })} onClick={() => removeImageFromWorkspace(image)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyPanel icon={<SketchIcon name="image" size={22} />} text={w('image.empty')} action={replayOpen ? '' : isUploadingImage ? w('image.uploading') : w('image.upload')} onClick={() => imageInputRef.current?.click()} />
            )}
            {!replayOpen && canLoadMoreImages && (
              <button className="asset-pagination" type="button" onClick={() => setImageVisibleCount(current => Math.min(current + IMAGE_PAGE_SIZE, imageAssets.length))}>
                <span>{w('image.loadMore')}</span>
                <ChevronDown size={14} />
              </button>
            )}
            {!replayOpen && <button className="panel-add-button" type="button" onClick={() => imageInputRef.current?.click()} disabled={isUploadingImage}><Upload size={14} />{isUploadingImage ? w('image.uploading') : w('image.uploadLocal')}</button>}
          </div>
        </section>

        <section className="workspace-panel workspace-panel--storyboard">
          <PanelHeader icon={<SketchIcon name="storyboard" />} title={w('storyboard.panel')} meta={w('storyboard.meta', { count: displayedStoryboardShots.length })} action={!replayOpen && <button className="workspace-panel__more" type="button" title={w('storyboard.add')} onClick={() => setShowShotForm(current => !current)}><Plus size={17} /></button>} />
          <div className="workspace-panel__content">
            <div className="panel-intro"><span>{w('storyboard.selectHint')}</span><span className="panel-intro__hotkey">{w('storyboard.localSaved')}</span></div>
            {displayedStoryboardShots.length > 0 ? (
              <div className="storyboard-list">
                {displayedStoryboardShots.map(shot => {
                  const isActive = replayOpen
                    ? (replayWorkspaceSnapshot?.activeShotId || displayedStoryboardShots[0]?.id) === shot.id
                    : activeShotId === shot.id;
                  const referenceRecords = replayOpen
                    ? displayedReferenceAssets.filter(asset => (
                        (shot.referenceAssetIds || []).includes(asset.id)
                        || (shot.referenceAssetKeys || []).includes(asset.key)
                      ))
                    : getShotReferenceAssetRecords(shot);
                  const latestShotImage = (displayedImageAssets || imageAssets).find(image => (
                    image.versionGroupKey === `shot:${shot.id}`
                  ));
                  const generatedVideoUrl = replayOpen
                    ? (displayedVideoAssets || []).find(video => video.shotId === shot.id)?.src || ''
                    : shot.videoUrl || agentOutputs.find(output => (
                        output?.type === 'video'
                        && output?.shotId === shot.id
                        && output?.src
                      ))?.src || '';
                  return (
                    <div className={`storyboard-card ${isActive ? 'is-active' : ''}`} key={shot.id}>
                      <button className="storyboard-card__select" type="button" onClick={() => selectShot(shot)}>
                        <span className="storyboard-card__media">{generatedVideoUrl ? <video src={generatedVideoUrl} muted playsInline preload="metadata" /> : latestShotImage?.src ? <img src={latestShotImage.src} alt="" /> : <span className="storyboard-card__blank"><SketchIcon name="storyboard" size={21} /></span>}<span className="storyboard-card__number">{shot.scene}</span></span>
                        <span className="storyboard-card__copy">
                          <strong>{shot.title}</strong>
                          <small>{shot.description}</small>
                          {referenceRecords.length > 0 && (
                            <span className="storyboard-card__references" aria-label={w('storyboard.referenceAria')}>
                              {referenceRecords.slice(0, 3).map(reference => {
                                const image = replayOpen
                                  ? null
                                  : findCompletedImageForReferenceAsset(reference, imageAssets, generationHistory);
                                return (
                                <span
                                  className={`storyboard-card__reference-thumb ${image ? '' : 'is-pending'}`}
                                  key={`${shot.id}-${reference.id || reference.key}`}
                                  title={image ? `${reference.name} ${w('storyboard.generated')}` : `${reference.name} ${w('storyboard.waiting')}`}
                                >
                                  {image ? <img src={image.src} alt="" /> : <ImagePlus size={14} />}
                                </span>
                                );
                              })}
                            </span>
                          )}
                        </span>
                        {isActive && <span className="storyboard-card__check"><Check size={13} /></span>}
                      </button>
                      <button className="storyboard-card__generate" type="button" title={w('storyboard.regenerateTitle', { type: w('video.panel') })} aria-label={w('storyboard.regenerateAria', { title: shot.title, type: w('video.panel') })} onClick={() => selectShot(shot, { prepareGeneration: true })}>
                        <RotateCw size={13} />
                      </button>
                      <button className="storyboard-card__delete" type="button" title={w('storyboard.deleteTitle', { title: shot.title })} aria-label={w('storyboard.deleteTitle', { title: shot.title })} onClick={() => deleteShot(shot)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : <EmptyPanel icon={<SketchIcon name="storyboard" size={22} />} text={w('storyboard.empty')} action={replayOpen ? '' : w('storyboard.add')} onClick={() => setShowShotForm(true)} />}
            {!replayOpen && showShotForm && (
              <div className="shot-form">
                <input value={shotDraft.title} onChange={event => setShotDraft(current => ({ ...current, title: event.target.value }))} placeholder={w('storyboard.draftTitle')} />
                <MentionInput
                  value={shotDraft.prompt}
                  onChange={value => setShotDraft(current => ({ ...current, prompt: value }))}
                  placeholder={w('storyboard.draftPrompt')}
                  rows={4}
                  references={editorMentionReferences}
                />
                <div className="shot-form__actions"><button type="button" onClick={() => setShowShotForm(false)}>{w('storyboard.cancel')}</button><button type="button" onClick={addShot} disabled={!shotDraft.prompt.trim()}><Check size={13} /> {w('storyboard.save')}</button></div>
              </div>
            )}
            {!replayOpen && <button className="panel-add-button" type="button" onClick={() => setShowShotForm(true)}><FilePlus2 size={14} /> {w('storyboard.add')}</button>}
          </div>
        </section>

        <section className="workspace-panel workspace-panel--videos">
          <PanelHeader icon={<SketchIcon name="video" />} title={w('video.panel')} meta={w('video.meta', { count: workspaceVideoAssets.length })} action={!replayOpen && <button className="workspace-panel__more" type="button" title={w('video.uploadTitle')} onClick={() => videoInputRef.current?.click()}><Plus size={17} /></button>} />
          <div className="workspace-panel__content">
            <div className="panel-intro"><span>{w('video.referenceHint')}</span><span className="panel-intro__hotkey">{w('video.realFile')}</span></div>
            <input ref={videoInputRef} className="workspace__hidden-input" type="file" accept="video/*" onChange={handleVideoUpload} />
            {workspaceVideoAssets.length > 0 ? (
              <div className="video-list">
                {workspaceVideoAssets.map(video => {
                  const isActive = selectedVideo === video.id;
                  const videoPosterKey = `${video?.id || ''}:${video?.src || ''}`;
                  const poster = video.poster || video.thumbnail || video.thumbnailUrl || videoPosters[videoPosterKey];
                  return (
                    <button className={`video-card ${isActive ? 'is-selected' : ''}`} type="button" key={video.id} onClick={() => selectVideo(video)}>
                      <span className="video-card__media">
                        <video src={video.src} poster={poster || undefined} muted playsInline preload="metadata" />
                        <span className="video-card__media-shade" aria-hidden="true" />
                        <span className="video-card__play" aria-hidden="true"><Play size={14} fill="currentColor" /></span>
                        {isActive && <span className="video-card__selected"><Check size={11} /> {w('asset.added')}</span>}
                      </span>
                      <span className="video-card__copy">
                        <strong title={video.title}>{video.title}</strong>
                        {video.meta && <small title={video.meta}>{video.meta}</small>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : <EmptyPanel icon={<SketchIcon name="video" size={22} />} text={w('video.empty')} action={replayOpen ? '' : isUploadingVideo ? w('video.uploading') : w('video.upload')} onClick={() => videoInputRef.current?.click()} />}
            {!replayOpen && <button className="panel-add-button" type="button" onClick={() => videoInputRef.current?.click()} disabled={isUploadingVideo}><Upload size={14} />{isUploadingVideo ? w('video.uploading') : w('video.upload')}</button>}
          </div>
        </section>

        <section className="workspace-panel workspace-panel--showcase workspace-panel--editor">
          <PanelHeader
            icon={<SketchIcon name="showcase" />}
            title={w('editor.panel')}
            meta={editorDeskMode === 'queue'
              ? w('editor.activeCount', { count: visibleEditorQueueItems.length })
              : activeEditorImage
                ? w('editor.imageEdit')
                : activeEditorVideo
                  ? w('editor.videoEdit')
                  : w('editor.selectAsset')}
            action={(
              <div className="editor-desk__header-actions">
                <div className="editor-desk__mode-switch" role="tablist" aria-label={w('editor.modeAria')}>
                  <button
                    className={editorDeskMode === 'editor' ? 'is-active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={editorDeskMode === 'editor'}
                    onClick={() => setEditorDeskMode('editor')}
                  >
                    <Frame size={13} />
                    <span>{w('editor.editMode')}</span>
                  </button>
                  <button
                    className={editorDeskMode === 'queue' ? 'is-active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={editorDeskMode === 'queue'}
                    onClick={() => setEditorDeskMode('queue')}
                  >
                    <ListTodo size={13} />
                    <span>{w('editor.queueMode')}</span>
                    {visibleEditorQueueItems.length > 0 && <strong>{visibleEditorQueueItems.length}</strong>}
                  </button>
                </div>
                <button
                  className="workspace-panel__more"
                  type="button"
                  title={w('editor.openAsset')}
                  aria-label={w('editor.openAsset')}
                  onClick={handleEditorOpen}
                  disabled={!activeEditorMedia || editorDeskMode === 'queue'}
                >
                  <Maximize2 size={16} />
                </button>
              </div>
            )}
          />
          <div className="workspace-panel__content workspace-panel__content--editor">
            {editorDeskMode === 'queue' ? (
              <GenerationQueue items={visibleEditorQueueItems} />
            ) : activeEditorMedia ? (
              <div className={`editor-workbench editor-workbench--${activeEditorImage ? 'image' : 'video'}`}>
                <div className="editor-workbench__identity">
                  <div>
                    <strong>{activeEditorMedia.title}</strong>
                    <span>{activeEditorMedia.meta || (activeEditorImage ? w('editor.imageAsset') : w('editor.videoAsset'))}</span>
                  </div>
                  <span className="editor-workbench__type">{activeEditorImage ? w('image.panel') : w('video.panel')}</span>
                </div>

                <div
                  ref={editorPreviewRef}
                  className={`editor-preview ${editorTool ? 'is-interactive' : ''}`}
                  onPointerDown={handleEditorPointerDown}
                  onPointerMove={handleEditorPointerMove}
                  onPointerUp={handleEditorPointerUp}
                  role={editorTool ? 'application' : undefined}
                  aria-label={editorTool === 'crop' ? w('editor.dragCrop') : editorTool === 'selection' ? w('editor.dragSelection') : undefined}
                >
                  {activeEditorImage ? (
                    <img ref={editorImageRef} src={activeEditorImage.src} alt={activeEditorImage.title} draggable="false" />
                  ) : (
                    <video ref={editorVideoRef} src={activeEditorVideo.src} controls playsInline preload="metadata" aria-label={activeEditorVideo.title} />
                  )}
                  {editorSelectionRect && (
                    <span
                      className={`editor-preview__selection editor-preview__selection--${editorTool || 'selection'}`}
                      style={getEditorSelectionStyle(editorSelectionRect)}
                    />
                  )}
                  {!editorSelectionRect && editorTool && (
                    <span className="editor-preview__hint">
                      {editorTool === 'crop' ? w('editor.dragCrop') : w('editor.dragSelection')}
                    </span>
                  )}
                </div>

                <EditorVersionStrip
                  images={editorVersionImages}
                  activeImageId={activeEditorImage?.id}
                  onSelect={selectImageVersion}
                  translate={w}
                />

                {editorPromptPanel}

                <div className="editor-workbench__tools" aria-label={w('editor.tools')}>
                  {activeEditorImage ? (
                    <>
                      <EditorToolButton icon={<RotateCw size={15} />} label={w('editor.regenerateImage')} disabled={isEditorBusy} onClick={() => openEditorRegenerateImage(activeEditorImage)} />
                      {activeEditorShot && (
                        <EditorToolButton icon={<RotateCw size={15} />} label={w('editor.regenerateStoryboard')} disabled={isEditorBusy} onClick={() => selectShot(activeEditorShot, { prepareGeneration: true })} />
                      )}
                      <EditorToolButton icon={<WandSparkles size={15} />} label={w('editor.selectionEdit')} active={editorTool === 'selection'} disabled={isEditorBusy} onClick={() => {
                        setPendingImageEditRequest(null);
                        setPendingGenerationShotId(null);
                        setPendingReferenceAssetId(null);
                        setIsEditorPromptOpen(false);
                        setEditorSelectionRect(null);
                        setEditorTool(current => current === 'selection' ? null : 'selection');
                      }} />
                      <EditorToolButton icon={<Eraser size={15} />} label={w('editor.removeBackground')} disabled={isEditorBusy} onClick={() => prepareImageEdit('removeBackground')} />
                      <EditorToolButton icon={<Crop size={15} />} label={w('editor.crop')} active={editorTool === 'crop'} disabled={isEditorBusy} onClick={() => {
                        setPendingImageEditRequest(null);
                        setPendingGenerationShotId(null);
                        setPendingReferenceAssetId(null);
                        setIsEditorPromptOpen(false);
                        setEditorSelectionRect(null);
                        setEditorTool(current => current === 'crop' ? null : 'crop');
                      }} />
                      <EditorToolButton icon={<Sparkles size={15} />} label={w('editor.enhance')} disabled={isEditorBusy} onClick={() => prepareImageEdit('enhance')} />
                    </>
                  ) : (
                    <>
                      {activeEditorShot && (
                        <EditorToolButton icon={<RotateCw size={15} />} label={w('editor.regenerateStoryboard')} disabled={isEditorBusy} onClick={() => selectShot(activeEditorShot, { prepareGeneration: true })} />
                      )}
                      <EditorToolButton icon={<Scissors size={15} />} label={w('editor.tailFrame')} disabled={isEditorBusy} onClick={extractVideoTailFrame} />
                      <EditorToolButton icon={<Sparkles size={15} />} label={w('editor.enhance')} disabled={isEditorBusy} onClick={prepareVideoEnhancement} />
                      <Link
                        className="editor-tool-button editor-tool-button--link"
                        to="/video-studio"
                        title={w('editor.openVideoStudio')}
                        aria-label={w('editor.openVideoStudio')}
                      >
                        <Film size={15} />
                        <span>{w('editor.openVideoStudio')}</span>
                      </Link>
                    </>
                  )}
                  <span className="editor-workbench__tools-spacer" />
                  <EditorToolButton icon={<Download size={15} />} label={w('editor.download')} disabled={isEditorBusy} onClick={handleEditorDownload} />
                </div>

                {activeEditorImage && editorTool === 'crop' && editorSelectionRect && (
                  <div className="editor-workbench__tool-state">
                    <span><Crop size={14} /> {w('editor.selectedCrop')}</span>
                    <div>
                      <button type="button" onClick={() => { setEditorTool(null); setEditorSelectionRect(null); }}>{w('storyboard.cancel')}</button>
                      <button type="button" onClick={applyImageCrop} disabled={isEditorBusy}><Check size={13} /> {w('editor.applyCrop')}</button>
                    </div>
                  </div>
                )}

                {activeEditorImage && pendingImageEditRequest && (
                  <div className="editor-workbench__status">
                    <Sparkles size={14} />
                    <span>{w('editor.editReady', { label: pendingImageEditRequest.label })}</span>
                  </div>
                )}

                {activeEditorVideo && (
                  <div className="editor-workbench__status editor-workbench__status--video">
                    <Film size={14} />
                    <span>{w('editor.videoHint')}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="editor-empty">
                {!isEditorPromptOpen && (
                  <>
                    <span className="editor-empty__icon"><Frame size={20} /></span>
                    <strong>{w('editor.emptyTitle')}</strong>
                    <span>{w('editor.emptyHint')}</span>
                    {activeShot && (
                      <EditorToolButton icon={<RotateCw size={15} />} label={w('editor.regenerateStoryboard')} onClick={() => selectShot(activeShot, { prepareGeneration: true })} />
                    )}
                  </>
                )}
                <EditorVersionStrip
                  images={editorVersionImages}
                  activeImageId={activeEditorImage?.id}
                  onSelect={selectImageVersion}
                  translate={w}
                />
                {editorPromptPanel}
              </div>
            )}
          </div>
        </section>
      </main>
      {isPublicShareReplay ? (
        <SharedReplayBar
          run={replayRun?.run}
          frames={publicReplayFrames}
          index={replayIndex}
          playing={replayPlaying}
          speed={replaySpeed}
          loading={replayLoading}
          error={replayError}
          onSelectStep={selectAgentReplayStep}
          onStep={stepAgentReplay}
          onSpeedChange={setReplaySpeed}
          onTogglePlaying={togglePublicReplayPlayback}
        />
      ) : replayOpen && (
        <AgentReplayPanel
          replay={replayRun}
          index={replayIndex}
          playing={replayPlaying}
          speed={replaySpeed}
          loading={replayLoading}
          error={replayError}
          onClose={closeAgentReplay}
          onTogglePlaying={() => {
            const replaySteps = getReplaySteps(replayRun);
            if (!replaySteps.length) return;
            if (replayIndex >= replaySteps.length - 1) {
              setReplayIndex(0);
            }
            setReplayPlaying(current => !current);
          }}
          onStep={stepAgentReplay}
          onSelectStep={selectAgentReplayStep}
          onSpeedChange={setReplaySpeed}
          canManageShowcase={Boolean(currentUser)}
          workspaceSnapshotAvailable={Boolean(
            replayStep?.workspaceAfter || replayStep?.workspaceBefore,
          )}
          translate={w}
        />
      )}
    </div>
  );
}

function PanelHeader({ icon, title, meta, action }) {
  return (
    <header className="workspace-panel__header">
      <span className="workspace-panel__icon">{icon}</span>
      <div className="workspace-panel__title"><strong>{title}</strong><span>{meta}</span></div>
      {action}
    </header>
  );
}

function GenerationQueue({ items }) {
  return (
    <div className="editor-queue">
      <div className="editor-queue__intro">
        <div>
          <span className="editor-queue__eyebrow">{i18n.t('workspace.queue.eyebrow')}</span>
          <strong>{i18n.t('workspace.queue.title')}</strong>
        </div>
        <span className="editor-queue__pulse" aria-label={i18n.t('workspace.queue.syncAria')}>
          <span />
          {i18n.t('workspace.queue.sync')}
        </span>
      </div>

      {items.length > 0 ? (
        <div className="editor-queue__list">
          {items.map(item => (
            <article className={`editor-queue-item editor-queue-item--${item.kind}`} key={item.id}>
              <span className="editor-queue-item__icon">
                {item.kind === 'video' ? <Film size={17} /> : <ImagePlus size={17} />}
              </span>
              <div className="editor-queue-item__body">
                <div className="editor-queue-item__heading">
                  <strong>{item.kind === 'video' ? i18n.t('workspace.queue.video') : i18n.t('workspace.queue.image')}</strong>
                  <span className="editor-queue-item__status">
                    <span />
                    {getQueueStatusLabel(item.status)}
                  </span>
                </div>
                <p title={item.title}>{item.title}</p>
                <div className="editor-queue-item__meta">
                  <span>{item.meta}</span>
                  <span>{item.model}</span>
                  <span>{formatQueueTime(item.createdAt)}</span>
                </div>
              </div>
              <LoaderCircle size={16} className="editor-queue-item__loader is-spinning" aria-hidden="true" />
            </article>
          ))}
        </div>
      ) : (
        <div className="editor-queue__empty">
          <span className="editor-queue__empty-icon"><ListTodo size={19} /></span>
          <strong>{i18n.t('workspace.queue.emptyTitle')}</strong>
          <span>{i18n.t('workspace.queue.emptyHint')}</span>
        </div>
      )}
    </div>
  );
}

function GenerationSettings({
  translate,
  modelKind = null,
  selectedVideoModel,
  selectedModelOption,
  selectedModelId,
  videoModelOptions,
  availableAspectRatios,
  selectedAspectRatio,
  availableVideoResolutions,
  activeVideoResolution,
  selectedVideoDuration,
  availableVideoDurations,
  videoDurationUnavailable,
  openComposerMenu,
  setOpenComposerMenu,
  handleImageModelChange,
  setSelectedAspectRatio,
  setSelectedVideoResolution,
  setSelectedVideoDuration,
}) {
  const showVideoModels = modelKind !== 'image';
  const showImageModels = modelKind !== 'video';

  return (
    <div className="chat__composer-settings">
      <div className="chat__composer-select-group chat__composer-select-group--model">
        <span className={`chat__composer-picker ${openComposerMenu === 'model' ? 'is-open' : ''}`}>
          <button
            className="chat__composer-picker-trigger"
            type="button"
            aria-label={translate('chat.selectModel')}
            aria-haspopup="listbox"
            aria-expanded={openComposerMenu === 'model'}
            onClick={() => setOpenComposerMenu(current => current === 'model' ? null : 'model')}
          >
            <span className={`chat__composer-picker-icon ${selectedVideoModel ? 'is-video' : 'is-image'}`}>
              {selectedVideoModel ? <Film size={13} /> : <Frame size={13} />}
            </span>
            <span className="chat__composer-picker-copy">
              {isDoubaoVideoModel(selectedModelId) && (
                <Star className="chat__composer-model-source" size={12} fill="currentColor" aria-hidden="true" />
              )}
              <strong>{selectedModelOption.displayName || selectedModelOption.label || selectedModelOption.value}</strong>
            </span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {openComposerMenu === 'model' && (
              <div className="chat__composer-picker-menu" role="listbox" aria-label={translate('chat.modelList')}>
              {showVideoModels && (
                <>
                  <div className="chat__composer-picker-heading">{translate('chat.videoModels')}</div>
                  {videoModelOptions.map(option => {
                const isUnavailable = option.available === false;
                const optionLabel = option.displayName || option.label || option.value;
                return <button
                  className={`chat__composer-picker-option ${canonicalWorkspaceModelId(option.value) === selectedModelId ? 'is-selected' : ''}${isUnavailable ? ' is-unavailable' : ''}`}
                  type="button"
                  role="option"
                  aria-selected={canonicalWorkspaceModelId(option.value) === selectedModelId}
                  aria-disabled={isUnavailable}
                  disabled={isUnavailable}
                  title={isUnavailable ? `${optionLabel} · ${translate('system.videoModelUnavailable')}` : optionLabel}
                  key={option.value}
                  onClick={() => {
                    handleImageModelChange(option.value);
                    setOpenComposerMenu(null);
                  }}
                >
                  <span className="chat__composer-picker-option-icon is-video"><Film size={13} /></span>
                  <span className="chat__composer-picker-option-copy">
                    {isDoubaoVideoModel(option.value) && (
                      <Star className="chat__composer-model-source" size={12} fill="currentColor" aria-hidden="true" />
                    )}
                    <strong>{optionLabel}</strong>
                    {isUnavailable && (
                      <span className="chat__composer-picker-option-status">
                        {translate('system.videoModelUnavailable')}
                      </span>
                    )}
                  </span>
                  {canonicalWorkspaceModelId(option.value) === selectedModelId && <Check size={14} />}
                </button>
                  })}
                </>
              )}
              {showImageModels && (
                <>
                  <div className="chat__composer-picker-heading">{translate('chat.imageModels')}</div>
                  {VISIBLE_IMAGE_MODEL_OPTIONS.map(option => (
                <button
                  className={`chat__composer-picker-option ${canonicalWorkspaceModelId(option.value) === selectedModelId ? 'is-selected' : ''}`}
                  type="button"
                  role="option"
                  aria-selected={canonicalWorkspaceModelId(option.value) === selectedModelId}
                  key={option.value}
                  onClick={() => {
                    handleImageModelChange(option.value);
                    setOpenComposerMenu(null);
                  }}
                >
                  <span className="chat__composer-picker-option-icon is-image"><Frame size={13} /></span>
                  <span className="chat__composer-picker-option-copy">
                    <strong>{option.displayName || option.label || option.value}</strong>
                  </span>
                  {canonicalWorkspaceModelId(option.value) === selectedModelId && <Check size={14} />}
                </button>
                  ))}
                </>
              )}
            </div>
          )}
        </span>
      </div>
      {(!selectedVideoModel || availableAspectRatios.length > 0) && (
        <div className="chat__composer-select-group chat__composer-select-group--ratio">
          <span className={`chat__composer-picker chat__composer-picker--ratio ${openComposerMenu === 'ratio' ? 'is-open' : ''}`}>
            <button
              className="chat__composer-picker-trigger chat__composer-picker-trigger--ratio"
              type="button"
              aria-label={translate('chat.selectRatio')}
              aria-haspopup="listbox"
              aria-expanded={openComposerMenu === 'ratio'}
              onClick={() => setOpenComposerMenu(current => current === 'ratio' ? null : 'ratio')}
            >
              <strong>{selectedAspectRatio}</strong>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            {openComposerMenu === 'ratio' && (
              <div className="chat__composer-picker-menu chat__composer-picker-menu--ratio" role="listbox" aria-label={translate('chat.ratioList')}>
                {availableAspectRatios.map(value => (
                  <button
                    className={`chat__composer-picker-ratio-option ${value === selectedAspectRatio ? 'is-selected' : ''}`}
                    type="button"
                    role="option"
                    aria-selected={value === selectedAspectRatio}
                    key={value}
                    onClick={() => {
                      setSelectedAspectRatio(value);
                      setOpenComposerMenu(null);
                    }}
                  >
                    <span>{value}</span>
                    {value === selectedAspectRatio && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
          </span>
        </div>
      )}
      {selectedVideoModel && availableVideoResolutions.length > 0 && (
        <div className="chat__composer-select-group">
          <span className={`chat__composer-picker chat__composer-picker--resolution ${openComposerMenu === 'resolution' ? 'is-open' : ''}`}>
            <button
              className="chat__composer-picker-trigger chat__composer-picker-trigger--compact"
              type="button"
              aria-label={translate('chat.selectResolution')}
              aria-haspopup="listbox"
              aria-expanded={openComposerMenu === 'resolution'}
              onClick={() => setOpenComposerMenu(current => current === 'resolution' ? null : 'resolution')}
            >
              <strong>{activeVideoResolution}</strong>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
            {openComposerMenu === 'resolution' && (
              <div className="chat__composer-picker-menu chat__composer-picker-menu--resolution" role="listbox" aria-label={translate('chat.resolutionList')}>
                {availableVideoResolutions.map(value => (
                  <button
                    className={`chat__composer-picker-value-option ${value === activeVideoResolution ? 'is-selected' : ''}`}
                    type="button"
                    role="option"
                    aria-selected={value === activeVideoResolution}
                    key={value}
                    onClick={() => {
                      setSelectedVideoResolution(value);
                      setOpenComposerMenu(null);
                    }}
                  >
                    <span>{value}</span>
                    {value === activeVideoResolution && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
          </span>
        </div>
      )}
      {selectedVideoModel && availableVideoDurations.length > 0 && (
        <div className="chat__composer-select-group">
          <span className={`chat__composer-picker chat__composer-picker--duration ${openComposerMenu === 'duration' ? 'is-open' : ''}`}>
            <button
              className="chat__composer-picker-trigger chat__composer-picker-trigger--compact"
              type="button"
              aria-label={translate('chat.selectDuration')}
              aria-haspopup="listbox"
              aria-expanded={openComposerMenu === 'duration'}
              onClick={() => setOpenComposerMenu(current => current === 'duration' ? null : 'duration')}
            >
              <strong>{selectedVideoDuration}s</strong>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
            {openComposerMenu === 'duration' && (
              <div className="chat__composer-picker-menu chat__composer-picker-menu--duration" role="listbox" aria-label={translate('chat.durationList')}>
                {availableVideoDurations.map(value => (
                  <button
                    className={`chat__composer-picker-value-option ${value === selectedVideoDuration ? 'is-selected' : ''}`}
                    type="button"
                    role="option"
                    aria-selected={value === selectedVideoDuration}
                    key={value}
                    onClick={() => {
                      setSelectedVideoDuration(value);
                      setOpenComposerMenu(null);
                    }}
                  >
                    <span>{value}s</span>
                    {value === selectedVideoDuration && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
          </span>
        </div>
      )}
      {selectedVideoModel && availableVideoDurations.length === 0 && (
        <span className="chat__composer-hint" role="status">
          {videoDurationUnavailable}
        </span>
      )}
    </div>
  );
}

function EditorGenerationPrompt({
  composerRef,
  prompt,
  activeImageAssets = [],
  activeVideo = null,
  referenceAssets,
  imageAssets,
  mentionReferences = [],
  resolveMention,
  inputRef,
  isEnhancing,
  canSubmit,
  onClose,
  onPromptChange,
  onRemoveImage,
  onRemoveVideo,
  onEnhance,
  onSubmit,
  onKeyDown,
  generationError,
  onDismissGenerationError,
  translateGlobal,
  settingsProps,
  continuity = null,
  onToggleContinuity,
  translate,
}) {
  const [mentionSearch, setMentionSearch] = useState(null);
  const [mentionCategory, setMentionCategory] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionDropdownRef = useRef(null);
  const mentionCandidates = useMemo(
    () => mentionSearch === null || mentionCategory === null
      ? []
      : filterMentionReferences(mentionReferences, mentionSearch, mentionCategory),
    [mentionCategory, mentionReferences, mentionSearch],
  );
  const mentionCategories = useMemo(
    () => mentionSearch === null
      ? []
      : getMentionCategories(mentionReferences, mentionSearch),
    [mentionReferences, mentionSearch],
  );

  const updateMentionState = useCallback((value) => {
    const cursorPos = inputRef.current?.getSelectionOffset?.() ?? value.length;
    const trigger = getMentionTrigger(value, cursorPos);
    if (!trigger) {
      setMentionSearch(null);
      setMentionCategory(null);
      setMentionIndex(0);
      return;
    }
    setMentionSearch(trigger.query);
    setMentionCategory(null);
    setMentionIndex(0);
  }, [inputRef]);

  const insertMention = useCallback((reference) => {
    const cursorPos = inputRef.current?.getSelectionOffset?.() ?? prompt.length;
    const trigger = getMentionTrigger(prompt, cursorPos);
    if (!trigger) return;
    const token = `${reference.token} `;
    inputRef.current?.replaceTextRange?.(trigger.start, trigger.end, token);
    setMentionSearch(null);
    setMentionCategory(null);
    setMentionIndex(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus?.();
    });
  }, [inputRef, prompt]);

  const handlePromptClick = event => {
    const mentionLink = event.target.closest?.('[data-mention]');
    if (mentionLink) event.preventDefault();
    updateMentionState(prompt);
  };

  const handlePromptChange = value => {
    onPromptChange(value);
    updateMentionState(value);
  };

  const handlePromptKeyDown = event => {
    if (event.nativeEvent?.isComposing || event.keyCode === 229) {
      onKeyDown?.(event);
      return;
    }
    if (mentionSearch !== null) {
      const itemCount = mentionCategory === null
        ? mentionCategories.length
        : mentionCandidates.length;
      if (event.key === 'ArrowDown' && itemCount > 0) {
        event.preventDefault();
        setMentionIndex(current => Math.min(current + 1, itemCount - 1));
        return;
      }
      if (event.key === 'ArrowUp' && itemCount > 0) {
        event.preventDefault();
        setMentionIndex(current => Math.max(current - 1, 0));
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (mentionCategory === null && mentionCategories.length > 0) {
          event.preventDefault();
          const category = mentionCategories[mentionIndex];
          if (category) {
            setMentionCategory(category.key);
            setMentionSearch('');
            setMentionIndex(0);
          }
          return;
        }
        if (mentionCandidates.length > 0) {
          event.preventDefault();
          const reference = mentionCandidates[mentionIndex];
          if (reference) insertMention(reference);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (mentionCategory !== null) {
          setMentionCategory(null);
          setMentionIndex(0);
        } else {
          setMentionSearch(null);
        }
        return;
      }
    }
    onKeyDown?.(event);
  };

  return (
    <section ref={composerRef} className="editor-generation is-open" aria-label={translate('editor.generationPrompt')}>
      <div className="editor-generation__panel">
        <div className="editor-generation__surface">
          {(activeImageAssets.length > 0 || activeVideo) && (
            <div className="editor-generation__references" aria-label={translate('image.referenceAssets')}>
              <div className="editor-generation__reference-list">
                {activeImageAssets.map(image => (
                  <div className="editor-generation__reference-item" key={image.id} title={image.title}>
                    <img src={image.src || image.imageUrl} alt={image.title} />
                    <span>{image.title}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveImage?.(image)}
                      title={translate('chat.removeImage', { title: image.title })}
                      aria-label={translate('chat.removeImage', { title: image.title })}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {activeVideo && (
                  <div className="editor-generation__reference-item editor-generation__reference-item--video" title={activeVideo.title}>
                    <span className="editor-generation__reference-video">
                      <video
                        src={activeVideo.src}
                        poster={activeVideo.poster || activeVideo.thumbnail || activeVideo.thumbnailUrl || undefined}
                        muted
                        playsInline
                        preload="none"
                      />
                      <Play size={11} fill="currentColor" />
                    </span>
                    <span>{activeVideo.title}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveVideo?.(activeVideo)}
                      title={translate('chat.removeVideo')}
                      aria-label={translate('chat.removeVideo')}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
          {continuity && (
            <div className={`editor-generation__continuity ${continuity.enabled ? 'is-enabled' : ''} ${continuity.isPreparing ? 'is-preparing' : ''}`}>
              <button
                className="editor-generation__continuity-toggle"
                type="button"
                role="switch"
                aria-checked={continuity.enabled}
                aria-label={translate('editor.continuityToggle')}
                onClick={onToggleContinuity}
                disabled={continuity.isPreparing}
              >
                <span className="editor-generation__continuity-icon" aria-hidden="true"><Film size={14} /></span>
                <span className="editor-generation__continuity-copy">
                  <strong>{translate('editor.continuityToggle')}</strong>
                  <small>
                    {continuity.isPreparing
                      ? translate('editor.continuityExtracting')
                      : !continuity.enabled
                        ? translate('editor.continuityDisabled')
                        : continuity.isFirstShot
                          ? translate('editor.continuityFirstShot')
                          : continuity.ready
                            ? translate(continuity.mode === 'strict_first_frame'
                              ? 'editor.continuityReady'
                              : 'editor.continuityReadyReference')
                            : continuity.available
                              ? translate('editor.continuityOnSubmit')
                              : translate('editor.continuityUnavailable')}
                  </small>
                </span>
                <span className="editor-generation__continuity-switch" aria-hidden="true"><span /></span>
              </button>
              {continuity.enabled && continuity.tailFrameUrl && (
                <img
                  className="editor-generation__continuity-preview"
                  src={continuity.tailFrameUrl}
                  alt={translate('editor.continuityPreviewAlt')}
                />
              )}
            </div>
          )}
          <MentionEditor
            ref={inputRef}
            className="editor-generation__input"
            aria-label={translate('editor.generationPrompt')}
            placeholder={translate('editor.promptPlaceholder')}
            value={prompt}
            referenceAssets={referenceAssets}
            imageAssets={imageAssets}
            resolveMention={resolveMention}
            onChange={handlePromptChange}
            onKeyDown={handlePromptKeyDown}
            onClick={handlePromptClick}
          />
          {generationError && (
            <div className="editor-generation__error" role="alert" aria-live="assertive">
              <Coins size={16} aria-hidden="true" />
              <div className="editor-generation__error-copy">
                <strong>
                  {translateGlobal(generationError.insufficientCredits
                    ? 'generateModal.workspaceCreditsAlert'
                    : 'generateModal.workspaceGenerationError')}
                </strong>
                <span>{generationError.message}</span>
                {generationError.insufficientCredits && (
                  <Link to="/balance">{translateGlobal('generateModal.workspaceViewCredits')}</Link>
                )}
              </div>
              <button
                type="button"
                onClick={onDismissGenerationError}
                aria-label={translateGlobal('generateModal.workspaceDismissError')}
                title={translateGlobal('generateModal.workspaceDismissError')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <MentionMenu
            menuRef={mentionDropdownRef}
            open={mentionSearch !== null}
            references={mentionCandidates}
            categories={mentionCategories}
            selectedCategory={mentionCategory}
            activeIndex={mentionIndex}
            onSelect={insertMention}
            onSelectCategory={category => {
              setMentionCategory(category);
              setMentionSearch('');
              setMentionIndex(0);
            }}
            onBack={() => {
              setMentionCategory(null);
              setMentionIndex(0);
            }}
            onHover={setMentionIndex}
          />
          <div className="editor-generation__footer">
            <div className="editor-generation__tools">
              <button
                className={isEnhancing ? 'is-loading' : ''}
                type="button"
                title={translate('chat.enhancePrompt')}
                aria-label={translate('chat.enhancePrompt')}
                onClick={onEnhance}
                disabled={!prompt.trim() || isEnhancing}
              >
                <WandSparkles size={14} />
              </button>
              <button
                className="editor-generation__close"
                type="button"
                title={translate('editor.closePrompt')}
                aria-label={translate('editor.closePrompt')}
                onClick={onClose}
              >
                <X size={14} />
              </button>
            </div>
            <GenerationSettings {...settingsProps} />
            <button
              className="chat__send editor-generation__send"
              type="button"
              onClick={onSubmit}
              disabled={!canSubmit}
              title={translate('chat.confirmGenerate')}
              aria-label={translate('chat.confirmGenerate')}
            >
              <Sparkles size={15} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function EmptyPanel({ icon, text, action, onClick }) {
  return (
    <div className="workspace-empty">
      <span className="workspace-empty__icon">{icon}</span>
      <p>{text}</p>
      {action && <button type="button" onClick={onClick}>{action}</button>}
    </div>
  );
}

function EditorToolButton({ icon, label, active = false, disabled = false, onClick }) {
  return (
    <button
      className={`editor-tool-button ${active ? 'is-active' : ''}`}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function EditorVersionStrip({
  images = [],
  activeImageId = '',
  onSelect,
  translate,
}) {
  if (!Array.isArray(images) || images.length < 2) return null;

  return (
    <section className="editor-versions" aria-label={translate('editor.versions')}>
      <div className="editor-versions__heading">
        <span>{translate('editor.versions')}</span>
        <small>{translate('editor.versionCount', { count: images.length })}</small>
      </div>
      <div className="editor-versions__list">
        {images.map(image => (
          <button
            className={`editor-version ${image.id === activeImageId ? 'is-active' : ''}`}
            type="button"
            key={image.id}
            onClick={() => onSelect(image)}
            title={translate('editor.versionLabel', { version: image.version || '' })}
            aria-label={translate('editor.versionLabel', { version: image.version || '' })}
          >
            <span className="editor-version__media">
              <img src={image.src} alt={image.title} loading="lazy" decoding="async" />
              <span>{`v${image.version || ''}`}</span>
            </span>
            <span className="editor-version__copy">
              <strong>{image.title}</strong>
              <small>{image.prompt || image.meta}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
