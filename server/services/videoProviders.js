import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UPLOADS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
const OUTPUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'output');
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
const MODEL_CACHE_STALE_TTL_MS = 30 * 60 * 1000;
const MODEL_CACHE_RETRY_DELAY_MS = 15 * 1000;
const MODEL_CATALOG_TIMEOUT_MS = 8 * 1000;
const MAX_REMOTE_REFERENCE_BYTES = 30 * 1024 * 1024;
const REMOTE_REFERENCE_TIMEOUT_MS = 90 * 1000;
const MAX_REMOTE_REFERENCE_REDIRECTS = 5;
const VIDEO_DURATION_OPTIONS = [5, 10, 15, 30];
const VIDEO_DURATIONS_UP_TO_15 = [5, 10, 15];
const VIDEO_DURATIONS_UP_TO_30 = [...VIDEO_DURATIONS_UP_TO_15, 30];

const DOUBAO_NATIVE_MODELS = {
  video_doubao_seedance_2_5: 'seedance-2.5',
  video_doubao_seedance_2: 'seedance-2.0',
  video_doubao_seedance_2_fast: 'seedance-2.0-fast',
  video_doubao_seedance_2_mini: 'seedance-2.0-mini',
};

const LOGICAL_MODEL_FAMILIES = {
  video_h3: {
    family: 'h3',
    label: 'MiniMax H3',
    shortLabel: 'H3',
    capability: '视频 · 参考图',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    resolutions: ['480p', '720p', '768p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  video_seedance_2_fast: {
    family: 'seedance_2_fast',
    label: 'Seedance 2.0 Fast',
    shortLabel: 'Seedance Fast',
    capability: '视频 · 快速生成',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    resolutions: ['480p', '720p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  video_seedance_2: {
    family: 'seedance_2',
    label: 'Seedance 2.0',
    shortLabel: 'Seedance 2.0',
    capability: '视频 · 满血',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    resolutions: ['480p', '720p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  video_seedance_2_5: {
    family: 'seedance_2_5',
    label: 'Seedance 2.5',
    shortLabel: 'Seedance 2.5',
    capability: '视频 · 满血参考',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    resolutions: ['720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  video_wan_3: {
    family: 'wan_3',
    label: 'Wan 3.0',
    shortLabel: 'Wan 3.0',
    capability: '视频 · 480P/720P/1080P',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    resolutions: ['480p', '720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
  },
  video_doubao_local: {
    family: 'doubao_local',
    label: '豆包本地测试',
    shortLabel: '豆包测试',
    capability: '视频 · 模型/参考图/音频',
    mode: 'multi_ref',
    maxReferenceImages: 9,
    referenceTypes: ['image', 'audio'],
    resolutions: ['480p', '720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  },
  video_doubao_seedance_2_5: {
    family: 'doubao_seedance_2_5',
    label: '豆包 Seedance 2.5 本地测试',
    shortLabel: '豆包 2.5',
    capability: '视频 · 30 秒/参考图/音频',
    mode: 'multi_ref',
    maxReferenceImages: 8,
    referenceTypes: ['image', 'audio'],
    resolutions: ['720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  },
};

const DOUBAO_MODEL_PROFILE_OVERRIDES = {
  video_doubao_seedance_2: {
    family: 'doubao_local',
    label: 'Seedance 2.0',
    shortLabel: 'Seedance 2.0',
    capability: '视频 · 本地满血',
    maxReferenceImages: 8,
    resolutions: ['480p', '720p', '1080p'],
  },
  video_doubao_seedance_2_fast: {
    family: 'doubao_local',
    label: 'Seedance 2.0 Fast',
    shortLabel: 'Seedance Fast',
    capability: '视频 · 本地快速生成',
    maxReferenceImages: 8,
    resolutions: ['480p', '720p'],
  },
};

const LEGACY_MODEL_ALIASES = {
  minimax_h3_v2: 'video_h3',
  minimax_h3_multi_ref: 'video_h3',
  h3: 'video_h3',
  'minimax-h3': 'video_h3',
  'seedance-2.0-fast': 'video_seedance_2_fast',
  'seedance-2-fast': 'video_seedance_2_fast',
  'seedance-2.0': 'video_seedance_2',
  seedance2: 'video_seedance_2',
  'seedance-2.5': 'video_seedance_2_5',
  seedance25: 'video_seedance_2_5',
  wan3: 'video_wan_3',
  'wan-3.0': 'video_wan_3',
  'doubao-video': 'video_doubao_local',
  doubao: 'video_doubao_local',
};

const DEFAULT_PROVIDER_MODELS = {
  foke: {
    h3: 'ft-video-v1-1eb6d53a32efa02adf7ae338f3239628',
    seedance_2_fast: 'ft-video-v1-48ab2a888e15eca3c04385ea06fd43c1',
    seedance_2: 'ft-video-v1-dd97afc97a7c3cba8e78a6e429933597',
    seedance_2_5: 'ft-video-v1-1795bf4b67ce998dbfd8ab55cf838d93',
    wan_3: 'ft-video-v1-3c36fd760ae3659507ab841b317e1cf8',
  },
  yio: {
    h3: 'minimaxh3',
    seedance_2_fast: 'koko-sd20-fast',
    seedance_2: 'koko-sd20',
    seedance_2_5: 'mili-seedance25',
    wan_3: 'yk-wan3.0-pro-a',
  },
  heziai: {
    h3: '【特惠版】h3-768p（按次）',
    seedance_2_fast: '特价渠道 Seedance 2.0 fast 720p（900）',
    seedance_2: '官方渠道-Seedance 2.0 满血 720p',
    seedance_2_5: 'Seedance 2.5 满血 480-720p',
    wan_3: '【api调用】wan-3.0-1080p',
  },
};

const FALLBACK_PRICES_CNY = {
  foke: {
    h3: { amount: 0.06, unit: 'second' },
    seedance_2_fast: { amount: 1, unit: 'request' },
    seedance_2: { amount: 1, unit: 'request' },
    seedance_2_5: { amount: 1.8, unit: 'request' },
    wan_3: { amount: 3.5, unit: 'request' },
  },
  yio: {
    h3: { amount: 1.5, unit: 'request' },
    seedance_2_fast: { amount: 1.7, unit: 'request' },
    seedance_2: { amount: 1.9, unit: 'request' },
    seedance_2_5: { amount: 4.8, unit: 'request' },
    wan_3: { amount: 3, unit: 'request' },
  },
  heziai: {
    h3: { amount: 0.7, unit: 'request' },
    seedance_2_fast: { amount: 1.5, unit: 'request' },
    seedance_2: { amount: 2.5, unit: 'request' },
    seedance_2_5: { amount: 4.5, unit: 'request' },
    wan_3: { amount: 3, unit: 'request' },
  },
};

const modelCache = new Map();

export class VideoProviderError extends Error {
  constructor(message, { provider, status, mayHaveSubmitted = false } = {}) {
    super(message);
    this.name = 'VideoProviderError';
    this.provider = provider || '';
    this.status = status;
    this.mayHaveSubmitted = mayHaveSubmitted;
  }
}

function trim(value, max = 1000) {
  return String(value || '').trim().slice(0, max);
}

function parseJsonBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text.trim();
  }
}

function pickError(payload) {
  const text = (value) => {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object') return '';
    return text(
      value.message
      ?? value.error
      ?? value.detail
      ?? value.code
      ?? '',
    );
  };
  if (typeof payload === 'string') return payload;
  if (payload?.detail && typeof payload.detail === 'object') {
    return text(payload.detail);
  }
  return text(payload?.error?.message)
    || text(payload?.error)
    || text(payload?.message)
    || text(payload?.detail)
    || text(payload?.errorMessage)
    || text(payload?.data?.error)
    || text(payload?.data?.message)
    || text(payload?.choices?.[0]?.message?.content);
}

function pickTaskId(payload) {
  const values = [
    payload?.jobId,
    payload?.job_id,
    payload?.taskId,
    payload?.task_id,
    payload?.id,
    payload?.data?.jobId,
    payload?.data?.job_id,
    payload?.data?.taskId,
    payload?.data?.task_id,
    payload?.data?.id,
    payload?.result?.jobId,
    payload?.result?.job_id,
    payload?.result?.taskId,
    payload?.result?.task_id,
    payload?.result?.id,
    payload?.video?.id,
    payload?.choices?.[0]?.message?.tool_calls?.[0]?.id,
  ];
  return values.find(value => typeof value === 'string' && value.trim())?.trim() || '';
}

function encodeDoubaoTaskHandle(accountId, taskId) {
  return `doubao2api:${encodeURIComponent(String(accountId || ''))}:${encodeURIComponent(String(taskId || ''))}`;
}

function decodeDoubaoTaskHandle(taskId) {
  const match = String(taskId || '').match(/^doubao2api:([^:]*):(.*)$/);
  if (!match) return null;
  try {
    return {
      accountId: decodeURIComponent(match[1]),
      taskId: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

function pickVideoUrl(payload) {
  if (typeof payload === 'string') {
    const match = payload.match(/https?:\/\/[^\s"'<>]+/);
    return match?.[0] || '';
  }
  const candidates = [
    payload?.videoUrl,
    payload?.video_url,
    payload?.video,
    payload?.url,
    payload?.contentUrl,
    payload?.content_url,
    payload?.file_url,
    payload?.fileUrl,
    payload?.output,
    payload?.video?.url,
    payload?.video?.videoUrl,
    payload?.video?.video_url,
    payload?.video?.content_url,
    payload?.result?.videoUrl,
    payload?.result?.video_url,
    payload?.result?.url,
    payload?.result?.video?.url,
    payload?.result?.video?.videoUrl,
    payload?.result?.video?.video_url,
    payload?.data?.videoUrl,
    payload?.data?.video_url,
    payload?.data?.url,
    payload?.data?.[0]?.url,
    payload?.data?.[0]?.videoUrl,
    payload?.data?.[0]?.video_url,
    payload?.data?.video?.url,
    payload?.data?.video?.videoUrl,
    payload?.data?.video?.video_url,
    payload?.choices?.[0]?.message?.content,
  ];
  for (const value of candidates) {
    if (typeof value !== 'string') continue;
    const match = value.match(/https?:\/\/[^\s"'<>]+/);
    if (match?.[0]) return match[0].replace(/[),.;]+$/, '');
  }
  return '';
}

function getStatus(payload) {
  return String(
    payload?.status
      || payload?.state
      || payload?.task_status
      || payload?.data?.status
      || payload?.data?.state
      || payload?.result?.status
      || 'queued',
  ).toLowerCase();
}

function isComplete(payload) {
  return ['completed', 'complete', 'succeeded', 'success', 'done', 'finished', 'ready'].includes(getStatus(payload));
}

function isFailed(payload) {
  return ['failed', 'error', 'cancelled', 'canceled'].includes(getStatus(payload));
}

function resolveFamily(model) {
  const raw = String(model || '').trim();
  if (LOGICAL_MODEL_FAMILIES[raw]) return raw;
  if (DOUBAO_NATIVE_MODELS[raw]) return 'video_doubao_local';
  const alias = LEGACY_MODEL_ALIASES[raw.toLowerCase()];
  if (alias) return alias;
  if (/^video_doubao_/i.test(raw)) return 'video_doubao_local';
  if (/wan/i.test(raw)) return 'video_wan_3';
  if (/seedance.*2\.5|2\.5.*seedance|sd25/i.test(raw)) return 'video_seedance_2_5';
  if (/seedance.*fast|fast.*seedance|sd20.*fast/i.test(raw)) return 'video_seedance_2_fast';
  if (/seedance.*2|sd20/i.test(raw)) return 'video_seedance_2';
  if (/h3|minimax/i.test(raw)) return 'video_h3';
  if (/doubao/i.test(raw)) return 'video_doubao_local';
  return 'video_h3';
}

function isLocalDoubaoFamily(family) {
  return family === 'doubao_local' || family === 'doubao_seedance_2_5';
}

function doubaoNativeModelFor(model) {
  const raw = String(model || '').trim();
  if (DOUBAO_NATIVE_MODELS[raw]) return DOUBAO_NATIVE_MODELS[raw];
  if (/seedance.*2\.5|2\.5.*seedance|sd25/i.test(raw)) return 'seedance-2.5';
  if (/seedance.*fast|fast.*seedance|sd20.*fast/i.test(raw)) return 'seedance-2.0-fast';
  if (/seedance.*2|sd20/i.test(raw)) return 'seedance-2.0';
  return 'seedance-2.0-mini';
}

function getProviderConfig() {
  const providerOrder = String(process.env.VIDEO_PROVIDER_ORDER || 'doubao_local,foke,yio,heziai,legacy')
    .split(',')
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);
  return {
    order: [...new Set(providerOrder)],
    foke: {
      apiKey: trim(process.env.VIDEO_FOKE_API_KEY),
      baseUrl: trim(process.env.VIDEO_FOKE_BASE_URL || 'https://ai.fanke2026.xyz/api/open/v1').replace(/\/+$/, ''),
      publicModelIds: String(process.env.VIDEO_FOKE_PUBLIC_MODEL_IDS || '1'),
    },
    yio: {
      apiKey: trim(process.env.VIDEO_YIO_API_KEY),
      baseUrl: trim(process.env.VIDEO_YIO_BASE_URL || 'https://yioapp.top/openapi/v1').replace(/\/+$/, ''),
    },
    heziai: {
      apiKey: trim(process.env.VIDEO_HEZIAI_API_KEY),
      baseUrl: trim(process.env.VIDEO_HEZIAI_BASE_URL || 'https://api.heziai.cc/v1').replace(/\/+$/, ''),
      statusPath: trim(process.env.VIDEO_HEZIAI_STATUS_PATH || '/videos/{id}'),
    },
    legacy: {
      apiKey: trim(process.env.VIDEO_API_KEY || process.env.VIDEO_CARD_KEY),
      baseUrl: trim(process.env.VIDEO_API_BASE_URL || 'https://www.runlive.top/mnmx').replace(/\/+$/, ''),
      taskPath: trim(process.env.VIDEO_API_TASK_PATH || '/api/v1/tasks'),
      taskName: trim(process.env.VIDEO_API_TASK_NAME || 'minimax_h3_v2'),
    },
    doubao_local: {
      apiKey: trim(process.env.VIDEO_DOUBAO_LOCAL_API_KEY),
      baseUrl: trim(process.env.VIDEO_DOUBAO_LOCAL_BASE_URL || 'http://127.0.0.1:9090/v1').replace(/\/+$/, ''),
      model: trim(process.env.VIDEO_DOUBAO_LOCAL_MODEL || 'doubao-video'),
    },
  };
}

function modelIdFor(provider, family) {
  if (provider === 'doubao_local') {
    return getProviderConfig().doubao_local.model;
  }
  const envName = `VIDEO_${provider.toUpperCase()}_MODEL_${family.toUpperCase()}`;
  return trim(process.env[envName] || DEFAULT_PROVIDER_MODELS[provider]?.[family]);
}

function headersFor(provider, config) {
  if (provider === 'foke') {
    return {
      Authorization: `Bearer ${config.foke.apiKey}`,
      'X-Public-Model-Ids': config.foke.publicModelIds,
      'Content-Type': 'application/json',
    };
  }
  if (provider === 'doubao_local') {
    return {
      ...(config.doubao_local.apiKey
        ? { Authorization: `Bearer ${config.doubao_local.apiKey}` }
        : {}),
      'Content-Type': 'application/json',
    };
  }
  return {
    Authorization: `Bearer ${config[provider].apiKey}`,
    'Content-Type': 'application/json',
  };
}

function isPreSubmissionTransportFailure(error) {
  const code = String(error?.cause?.code || error?.code || '').toUpperCase();
  return [
    'UND_ERR_CONNECT_TIMEOUT',
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNREFUSED',
  ].includes(code);
}

function requestWithLongResponseTimeout(url, options, signal, timeoutMs) {
  const target = new URL(url);
  const transport = target.protocol === 'https:' ? https : http;
  const requestOptions = {
    method: options?.method || 'GET',
    headers: options?.headers || {},
  };
  const body = options?.body;

  return new Promise((resolve, reject) => {
    let settled = false;
    let request;

    const cleanup = () => {
      signal?.removeEventListener('abort', abort);
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const abort = () => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      request?.destroy(error);
    };

    request = transport.request(target, requestOptions, (response) => {
      const chunks = [];
      response.setEncoding('utf8');
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = chunks.join('');
        const status = Number(response.statusCode || 0);
        finish(resolve, {
          ok: status >= 200 && status < 300,
          status,
          text: async () => text,
        });
      });
      response.on('error', (error) => finish(reject, error));
    });

    request.setTimeout(Math.max(1_000, timeoutMs), () => {
      const error = new Error('The operation timed out');
      error.name = 'AbortError';
      request.destroy(error);
    });
    request.on('error', (error) => finish(reject, error));
    signal?.addEventListener('abort', abort, { once: true });

    if (body !== undefined && body !== null) request.write(body);
    request.end();
  });
}

async function requestJson(
  url,
  options,
  {
    provider,
    timeoutMs = 90000,
    mayHaveSubmitted = false,
    signal,
  } = {},
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const parentSignal = signal || options?.signal;
  const abortFromParent = () => {
    if (!controller.signal.aborted) controller.abort(parentSignal.reason);
  };
  if (parentSignal) {
    if (parentSignal.aborted) abortFromParent();
    else parentSignal.addEventListener('abort', abortFromParent, { once: true });
  }
  try {
    let response;
    try {
      // Node's built-in fetch has a shorter internal headers timeout than the
      // video bridge can need. Keep the local Doubao connection open until
      // the configured request deadline so a completed video is not reported
      // as an unknown submission.
      response = provider === 'doubao_local'
        ? await requestWithLongResponseTimeout(url, options, controller.signal, timeoutMs)
        : await fetch(url, { ...options, signal: controller.signal });
    } catch (error) {
      if (parentSignal?.aborted) throw error;
      throw new VideoProviderError(
        error?.name === 'AbortError' ? '视频生成请求超时' : `视频生成网络请求失败：${error.message}`,
        {
          provider,
          // A connection failure happened before an HTTP response existed, so
          // it is safe to try the next provider. Keep post-connect timeouts
          // conservative because the provider may already have accepted work.
          mayHaveSubmitted: isPreSubmissionTransportFailure(error)
            ? false
            : mayHaveSubmitted,
        },
      );
    }
    const text = await response.text();
    const payload = parseJsonBody(text);
    if (!response.ok) {
      const reason = pickError(payload) || text.slice(0, 300);
      const definitivelyRejected = response.status >= 400
        && response.status < 500
        && response.status !== 408;
      const explicitProviderFailure = response.status >= 500 && !pickTaskId(payload);
      const mayHaveSubmittedHint = payload?.may_have_submitted === true
        || payload?.detail?.may_have_submitted === true;
      throw new VideoProviderError(
        `视频生成请求失败（HTTP ${response.status}）：${String(reason).slice(0, 300)}`,
        {
          provider,
          status: response.status,
          mayHaveSubmitted: mayHaveSubmittedHint || (definitivelyRejected || explicitProviderFailure
            ? false
            : mayHaveSubmitted),
        },
      );
    }
    return payload;
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
}

async function fetchProviderModels(provider, config) {
  const cached = modelCache.get(provider);
  const now = Date.now();
  if (cached?.models && cached.expiresAt > now) {
    return cached.models;
  }
  if (cached?.models && cached.staleUntil > now) {
    if (!cached.promise) {
      const refresh = refreshProviderModels(provider, config, cached);
      refresh.catch(error => {
        console.warn(`[video-models] ${provider} catalog refresh failed: ${error.message}`);
      });
    }
    return cached.models;
  }
  if (cached?.promise) return cached.promise;
  if (!config[provider]?.apiKey) return [];

  return refreshProviderModels(provider, config, cached);
}

async function refreshProviderModels(provider, config, previousCache) {
  const request = (async () => {
    let payload;
    if (provider === 'foke') {
      payload = await requestJson(`${config.foke.baseUrl}/models`, {
        headers: headersFor(provider, config),
      }, { provider, timeoutMs: MODEL_CATALOG_TIMEOUT_MS });
    } else if (provider === 'yio') {
      payload = await requestJson(`${config.yio.baseUrl}/models`, {
        headers: headersFor(provider, config),
      }, { provider, timeoutMs: MODEL_CATALOG_TIMEOUT_MS });
    } else if (provider === 'heziai') {
      payload = await requestJson(`${config.heziai.baseUrl}/models`, {
        headers: headersFor(provider, config),
      }, { provider, timeoutMs: MODEL_CATALOG_TIMEOUT_MS });
    } else {
      return [];
    }

    const models = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.models)
        ? payload.models
        : [];
    modelCache.set(provider, {
      models,
      expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
      staleUntil: Date.now() + MODEL_CACHE_STALE_TTL_MS,
    });
    return models;
  })();
  modelCache.set(provider, {
    ...(previousCache?.models ? { models: previousCache.models } : {}),
    expiresAt: previousCache?.expiresAt || 0,
    staleUntil: previousCache?.staleUntil || Date.now() + MODEL_CACHE_STALE_TTL_MS,
    promise: request,
  });
  try {
    return await request;
  } catch (error) {
    const current = modelCache.get(provider);
    if (current?.promise === request && previousCache?.models) {
      modelCache.set(provider, {
        models: previousCache.models,
        // Give the next request a short retry window while the stale catalog
        // remains available for routing and capability discovery.
        expiresAt: Date.now() + MODEL_CACHE_RETRY_DELAY_MS,
        staleUntil: previousCache.staleUntil,
      });
    } else if (current?.promise === request) {
      modelCache.delete(provider);
    }
    throw error;
  }
}

function modelFromCatalog(provider, models, modelId) {
  return models.find(item => (
    String(item?.id || item?.code || item?.model || '').trim() === modelId
  )) || null;
}

function catalogModelId(item) {
  return String(item?.id || item?.code || item?.model || '').trim();
}

function catalogModelText(item) {
  return [
    catalogModelId(item),
    item?.name,
    item?.label,
    item?.displayName,
    item?.description,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function catalogModelHasVideoEndpoint(item) {
  const endpointTypes = catalogScalarList(item, [
    'supported_endpoint_types',
    'supportedEndpointTypes',
    'endpoint_types',
    'endpointTypes',
  ]).map(value => value.toLowerCase());
  if (endpointTypes.length === 0) return true;
  return endpointTypes.some(value => /video|image-to-video|text-to-video|i2v|t2v/.test(value));
}

function catalogModelMatchesFamily(item, family) {
  const text = catalogModelText(item);
  if (!text || !catalogModelHasVideoEndpoint(item)) return false;

  if (family === 'h3') {
    return /(?:mini\s*max|h3|minimaxh3)/i.test(text);
  }
  if (family === 'seedance_2_fast') {
    return /(?:seedance|sd)\s*[-_. ]?2(?:\.0)?[^a-z0-9]*(?:fast|极速)|koko[-_. ]?sd20[-_. ]?fast/i.test(text);
  }
  if (family === 'seedance_2') {
    return /(?:seedance|sd)\s*[-_. ]?2(?:\.0)?|koko[-_. ]?sd20/i.test(text)
      && !/2\.5|2_5|sd25|fast|极速/i.test(text);
  }
  if (family === 'seedance_2_5') {
    return /(?:seedance|sd)\s*[-_. ]?2[._ ]?5|sd25/i.test(text);
  }
  if (family === 'wan_3') {
    return /(?:wan|wang)\s*[-_. ]?3(?:\.0)?/i.test(text);
  }
  return false;
}

function discoverCatalogModel(provider, models, family, configuredModelId) {
  const exact = modelFromCatalog(provider, models, configuredModelId);
  if (exact && isModelAvailable(provider, exact)) return exact;

  const matches = models
    .filter(item => isModelAvailable(provider, item))
    .filter(item => catalogModelMatchesFamily(item, family));
  if (matches.length === 0) return null;

  // Keep the provider's catalog order stable after preferring the configured
  // route. The provider owns the ordering and pricing of its live catalog.
  return matches[0];
}

function isModelAvailable(provider, item) {
  if (!item) return provider === 'doubao_local';
  if (provider === 'foke') return ['available', 'replenishing'].includes(String(item.status || '').toLowerCase());
  if (provider === 'yio') return item.enabled !== false && item.maintenance !== true;
  return item.enabled !== false && item.maintenance !== true;
}

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function priceFor(provider, family, item, duration, resolution) {
  const fallback = FALLBACK_PRICES_CNY[provider]?.[family];
  if (!item) return fallback ? {
    amount: fallback.unit === 'second' ? fallback.amount * duration : fallback.amount,
    currency: 'CNY',
    unit: fallback.unit,
  } : null;

  const durationNumber = Number(duration) || 5;
  const resolutionPrices = item.resolution_prices || item.resolutionPrices || {};
  const resolutionPrice = resolutionPrices[resolution];
  if (resolutionPrice) {
    const amount = toNumber(resolutionPrice.amount ?? resolutionPrice);
    if (amount !== null) {
      return {
        amount: resolutionPrice.unit === 'second' ? amount * durationNumber : amount,
        currency: resolutionPrice.currency || 'CNY',
        unit: resolutionPrice.unit || 'request',
      };
    }
  }

  const durationPrices = item.duration_prices || item.durationPrices || {};
  const durationPrice = durationPrices[String(durationNumber)] ?? durationPrices[durationNumber];
  if (durationPrice !== undefined && durationPrice !== null) {
    const amount = toNumber(durationPrice.amount ?? durationPrice);
    if (amount !== null) {
      return {
        amount: durationPrice.unit === 'second' ? amount * durationNumber : amount,
        currency: durationPrice.currency || 'CNY',
        unit: durationPrice.unit || 'request',
      };
    }
  }

  const rawPrice = provider === 'foke'
    ? item.price
    : {
        amount: item.customerPrice ?? item.normalPrice ?? item.price,
        unit: 'request',
      };
  const amount = toNumber(rawPrice?.amount ?? rawPrice);
  if (amount === null) return fallback ? {
    amount: fallback.unit === 'second' ? fallback.amount * durationNumber : fallback.amount,
    currency: 'CNY',
    unit: fallback.unit,
  } : null;
  return {
    amount: rawPrice?.unit === 'second' ? amount * durationNumber : amount,
    currency: rawPrice?.currency || 'CNY',
    unit: rawPrice?.unit || 'request',
  };
}

const VIDEO_RESOLUTION_KEYS = [
  'resolutions',
  'supported_resolutions',
  'supportedResolutions',
  'resolution_options',
  'resolutionOptions',
  'resolution',
  'supported_resolution',
  'supportedResolution',
];
const VIDEO_ASPECT_RATIO_KEYS = [
  'aspect_ratios',
  'aspectRatios',
  'supported_aspect_ratios',
  'supportedAspectRatios',
  'ratios',
  'aspect_ratio',
  'aspectRatio',
];
const CATALOG_PARAMETER_CONTAINERS = [
  'parameters',
  'parameter_schema',
  'parameterSchema',
  'input_schema',
  'inputSchema',
  'supported_parameters',
  'supportedParameters',
  'parameter_support',
  'parameterSupport',
  'limits',
  'input_limits',
  'inputLimits',
  'reference_limits',
  'referenceLimits',
  'features',
  'capabilities',
  'constraints',
];

function catalogField(item, ...keys) {
  const containers = [
    item,
    ...CATALOG_PARAMETER_CONTAINERS.map(key => item?.[key])
      .filter(value => value && typeof value === 'object'),
  ];
  for (const container of containers) {
    for (const key of keys) {
      if (Array.isArray(container)) {
        const field = container.find(value => {
          const name = String(value?.name || value?.key || value?.parameter || value?.field || '')
            .trim()
            .toLowerCase();
          return keys.some(alias => alias.toLowerCase() === name);
        });
        if (field) {
          return field.enum
            ?? field.values
            ?? field.options
            ?? field.supported_values
            ?? field.supportedValues
            ?? field;
        }
      } else if (container?.[key] !== undefined && container?.[key] !== null) {
        return container[key];
      }
    }
  }
  return undefined;
}

function catalogValueList(item, keys) {
  for (const key of keys) {
    const value = catalogField(item, key);
    if (Array.isArray(value) && value.length > 0) return value;
    if (typeof value === 'string' || typeof value === 'number') return [value];
    if (value && typeof value === 'object') {
      for (const listKey of ['enum', 'values', 'options', 'supported_values', 'supportedValues']) {
        if (Array.isArray(value[listKey]) && value[listKey].length > 0) return value[listKey];
      }
    }
  }
  return [];
}

function catalogScalarList(item, keys) {
  return catalogValueList(item, keys)
    .map(value => {
      if (value && typeof value === 'object') {
        return value.value ?? value.name ?? value.label ?? value.id ?? '';
      }
      return value;
    })
    .map(value => String(value ?? '').trim())
    .filter(Boolean);
}

function normalizeResolution(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  const match = normalized.match(/^(\d{3,4})p$/);
  if (match) return `${Number(match[1])}p`;
  const kilo = normalized.match(/^([1-4])k$/);
  return kilo ? `${kilo[1]}K` : '';
}

function declaredResolutions(provider, item, profile) {
  if (provider === 'doubao_local') return [...profile.resolutions];
  const values = catalogScalarList(item, VIDEO_RESOLUTION_KEYS)
    .map(normalizeResolution)
    .filter(Boolean);
  if (values.length > 0) return [...new Set(values)];

  const resolutionMaps = [
    catalogField(item, 'resolution_durations', 'resolutionDurations'),
    catalogField(item, 'resolution_aspect_ratios', 'resolutionAspectRatios'),
    catalogField(item, 'resolution_aspect_ratio_durations', 'resolutionAspectRatioDurations'),
  ].filter(value => value && typeof value === 'object');
  const mappedResolutions = resolutionMaps.flatMap(value => Object.keys(value))
    .map(normalizeResolution)
    .filter(Boolean);
  return [...new Set(mappedResolutions)];
}

function normalizeAspectRatio(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return /^\d{1,2}:\d{1,2}$/.test(normalized) || normalized === 'adaptive'
    ? normalized
    : '';
}

function declaredAspectRatios(provider, item, profile) {
  if (provider === 'doubao_local') return [...profile.aspectRatios];
  const values = catalogScalarList(item, VIDEO_ASPECT_RATIO_KEYS)
    .map(normalizeAspectRatio)
    .filter(Boolean);
  if (values.length > 0) return [...new Set(values)];

  const resolutionRatios = catalogField(
    item,
    'resolution_aspect_ratios',
    'resolutionAspectRatios',
    'resolution_aspect_ratio_durations',
    'resolutionAspectRatioDurations',
  );
  const mapped = resolutionRatios && typeof resolutionRatios === 'object'
    ? Object.values(resolutionRatios).flatMap(value => (
      Array.isArray(value)
        ? value
        : value && typeof value === 'object'
          ? Object.keys(value)
          : []
    ))
    : [];
  const ratiosByResolution = catalogField(item, 'aspect_ratio_resolutions', 'aspectRatioResolutions');
  const ratioKeys = ratiosByResolution && typeof ratiosByResolution === 'object'
    ? Object.keys(ratiosByResolution)
    : [];
  return [...new Set(
    [...mapped, ...ratioKeys]
      .map(normalizeAspectRatio)
      .filter(Boolean),
  )];
}

function parseDurationValue(value) {
  const raw = value && typeof value === 'object'
    ? value.seconds ?? value.duration ?? value.value
    : value;
  const match = String(raw ?? '').trim().match(/^(\d+)(?:\s*s)?$/i);
  const duration = match ? Number(match[1]) : NaN;
  return VIDEO_DURATION_OPTIONS.includes(duration) ? duration : null;
}

function declaredDurations(provider, item, profile) {
  if (provider === 'doubao_local') return [...profile.durations];
  const values = catalogValueList(
    item,
    ['durations', 'supported_durations', 'supportedDurations', 'duration_options', 'durationOptions', 'duration', 'supported_duration', 'supportedDuration'],
  );
  if (values.length > 0) {
    return [...new Set(values.map(parseDurationValue).filter(Number.isInteger))]
      .filter(duration => VIDEO_DURATION_OPTIONS.includes(duration));
  }

  const durationSchema = catalogField(item, 'duration', 'seconds');
  const minDuration = toNumber(
    catalogField(item, 'min_duration', 'minDuration')
      ?? durationSchema?.minimum
      ?? durationSchema?.min,
  );
  const maxDuration = toNumber(
    catalogField(item, 'max_duration', 'maxDuration')
      ?? durationSchema?.maximum
      ?? durationSchema?.max,
  );
  if (minDuration === null || maxDuration === null) return [];
  return VIDEO_DURATION_OPTIONS.filter(duration => (
    duration >= minDuration
    && duration <= maxDuration
  ));
}

function supportedDurationsFor(provider, item, profile, resolution, aspectRatio) {
  const declared = declaredDurations(provider, item, profile);
  const resolutionDurations = catalogField(item, 'resolution_durations', 'resolutionDurations');
  let supported = declared;
  if (resolution && resolutionDurations && typeof resolutionDurations === 'object') {
    const resolutionKey = Object.keys(resolutionDurations)
      .find(value => normalizeResolution(value) === normalizeResolution(resolution));
    if (resolutionKey) {
      const values = Array.isArray(resolutionDurations[resolutionKey])
        ? resolutionDurations[resolutionKey]
        : catalogValueList(resolutionDurations[resolutionKey], ['durations', 'values', 'options']);
      if (values.length === 0) return [];
      const allowed = new Set(
        values.map(parseDurationValue).filter(Number.isInteger),
      );
      supported = supported.filter(duration => allowed.has(duration));
    }
  }

  const combinationDurations = catalogField(
    item,
    'resolution_aspect_ratio_durations',
    'resolutionAspectRatioDurations',
    'resolution_ratio_durations',
    'resolutionRatioDurations',
  );
  if (resolution && aspectRatio && combinationDurations && typeof combinationDurations === 'object') {
    const resolutionKey = Object.keys(combinationDurations)
      .find(value => normalizeResolution(value) === normalizeResolution(resolution));
    const ratioMap = resolutionKey ? combinationDurations[resolutionKey] : null;
    if (!ratioMap || typeof ratioMap !== 'object') return [];
    const ratioKey = Object.keys(ratioMap)
      .find(value => normalizeAspectRatio(value) === aspectRatio);
    const values = ratioKey ? ratioMap[ratioKey] : null;
    const durationValues = Array.isArray(values)
      ? values
      : catalogValueList(values, ['durations', 'values', 'options']);
    if (durationValues.length === 0) return [];
    const allowed = new Set(durationValues.map(parseDurationValue).filter(Number.isInteger));
    supported = supported.filter(duration => allowed.has(duration));
  }
  return supported;
}

function declaredReferenceMaximum(item, type) {
  const keysByType = {
    image: ['max_image_refs', 'maxImageRefs', 'max_reference_images', 'maxReferenceImages'],
    video: ['max_video_refs', 'maxVideoRefs', 'max_reference_videos', 'maxReferenceVideos'],
    audio: ['max_audio_refs', 'maxAudioRefs', 'max_reference_audios', 'maxReferenceAudios'],
  };
  const referenceKeysByType = {
    image: ['reference_images', 'referenceImages'],
    video: ['reference_videos', 'referenceVideos'],
    audio: ['reference_audios', 'referenceAudios'],
  };
  const nestedReference = catalogField(item, ...referenceKeysByType[type]);
  const nestedMaximum = toNumber(
    nestedReference?.max
      ?? nestedReference?.maximum
      ?? nestedReference?.max_count
      ?? nestedReference?.maxCount,
  );
  if (nestedMaximum !== null) return nestedMaximum;
  for (const container of [
    item,
    ...CATALOG_PARAMETER_CONTAINERS.map(key => item?.[key])
      .filter(value => value && typeof value === 'object'),
  ]) {
    for (const key of keysByType[type]) {
      if (container?.[key] !== undefined && container?.[key] !== null) {
        return toNumber(container[key]);
      }
    }
  }
  return null;
}

function declaredReferenceTotalMaximum(item) {
  return toNumber(catalogField(item, 'maxReferenceTotal', 'max_reference_total'));
}

function requiresReferenceImage(item, type) {
  const keys = type === 'video'
    ? ['referenceVideoRequiresImage', 'reference_video_requires_image']
    : ['referenceAudioRequiresImage', 'reference_audio_requires_image'];
  return catalogField(item, ...keys) === true;
}

function declaredReferenceFlag(item, type) {
  const flagsByType = {
    image: ['supports_reference_images', 'supportsReferenceImages', 'accepts_reference_images', 'acceptsReferenceImages', 'reference_images', 'referenceImages'],
    video: ['supports_reference_videos', 'supportsReferenceVideos', 'accepts_reference_videos', 'acceptsReferenceVideos', 'reference_videos', 'referenceVideos'],
    audio: ['supports_reference_audios', 'supportsReferenceAudios', 'accepts_reference_audios', 'acceptsReferenceAudios', 'reference_audios', 'referenceAudios'],
  };
  for (const container of [
    item,
    ...CATALOG_PARAMETER_CONTAINERS.map(key => item?.[key])
      .filter(value => value && typeof value === 'object'),
  ]) {
    for (const key of flagsByType[type]) {
      if (typeof container?.[key] === 'boolean') return container[key];
      if (container?.[key] && typeof container[key] === 'object') {
        if (typeof container[key].supported === 'boolean') return container[key].supported;
        if (typeof container[key].enabled === 'boolean') return container[key].enabled;
      }
    }
  }
  return null;
}

function declaredReferenceSupport(item, type) {
  const namesByType = {
    image: ['image', 'images', 'image_reference', 'reference_image', 'reference_images'],
    video: ['video', 'videos', 'video_reference', 'reference_video', 'reference_videos'],
    audio: ['audio', 'audios', 'audio_reference', 'reference_audio', 'reference_audios'],
  };
  const typeNames = namesByType[type];
  const inputTypes = catalogScalarList(item, [
    'input_types',
    'inputTypes',
    'supported_inputs',
    'supportedInputs',
    'reference_types',
    'referenceTypes',
    'modalities',
    'supported_modalities',
    'supportedModalities',
    'features',
  ]).map(value => value.toLowerCase());
  return inputTypes.some(value => typeNames.includes(value));
}

function supportsReferenceCount(provider, item, type, count, profile) {
  if (count < 1) return true;
  if (provider === 'doubao_local') {
    if (type === 'image') return count <= profile.maxReferenceImages;
    return count === 1 && profile.referenceTypes?.includes(type) === true;
  }
  const flag = declaredReferenceFlag(item, type);
  if (flag === false) return false;
  const maximum = declaredReferenceMaximum(item, type);
  if (maximum !== null) return count <= maximum;
  if (flag === true || declaredReferenceSupport(item, type)) return count === 1;
  return false;
}

function supportsRequest(provider, item, profile, {
  duration,
  resolution,
  aspectRatio,
  referenceCount = 0,
  referenceVideoCount = 0,
  referenceAudioCount = 0,
}) {
  if (!item) {
    if (provider !== 'doubao_local') return false;
    if (resolution && !profile.resolutions.includes(normalizeResolution(resolution))) return false;
    if (aspectRatio && !profile.aspectRatios.includes(normalizeAspectRatio(aspectRatio))) return false;
    if (duration !== undefined && !profile.durations.includes(Number(duration))) return false;
  }
  const resolutions = item
    ? declaredResolutions(provider, item, profile)
    : [...profile.resolutions];
  const aspectRatios = item
    ? declaredAspectRatios(provider, item, profile)
    : [...profile.aspectRatios];
  if (resolution && !resolutions.includes(normalizeResolution(resolution))) return false;
  if (aspectRatio && !aspectRatios.includes(normalizeAspectRatio(aspectRatio))) return false;
  if (
    duration !== undefined
    && !supportedDurationsFor(provider, item, profile, resolution, aspectRatio).includes(Number(duration))
  ) return false;
  const resolutionRatios = item
    ? catalogField(item, 'resolution_aspect_ratios', 'resolutionAspectRatios')
    : null;
  if (resolution && aspectRatio && resolutionRatios && typeof resolutionRatios === 'object') {
    const resolutionKey = Object.keys(resolutionRatios)
      .find(value => normalizeResolution(value) === normalizeResolution(resolution));
    const ratioMap = resolutionKey ? resolutionRatios[resolutionKey] : null;
    const ratioValues = Array.isArray(ratioMap)
      ? ratioMap
      : catalogScalarList(ratioMap, ['values', 'options', 'supported_values']);
    if (!ratioValues.some(value => normalizeAspectRatio(value) === aspectRatio)) return false;
  }
  const aspectRatioResolutions = item
    ? catalogField(item, 'aspect_ratio_resolutions', 'aspectRatioResolutions')
    : null;
  if (resolution && aspectRatio && aspectRatioResolutions && typeof aspectRatioResolutions === 'object') {
    const ratioKey = Object.keys(aspectRatioResolutions)
      .find(value => normalizeAspectRatio(value) === aspectRatio);
    const resolutionValues = ratioKey ? aspectRatioResolutions[ratioKey] : null;
    const supportedResolutions = Array.isArray(resolutionValues)
      ? resolutionValues
      : catalogScalarList(resolutionValues, ['values', 'options', 'supported_values']);
    if (!supportedResolutions.some(value => (
      normalizeResolution(value) === normalizeResolution(resolution)
    ))) return false;
  }
  if (!supportsReferenceCount(provider, item, 'image', referenceCount, profile)) return false;
  if (!supportsReferenceCount(provider, item, 'video', referenceVideoCount, profile)) return false;
  if (!supportsReferenceCount(provider, item, 'audio', referenceAudioCount, profile)) return false;
  const maxReferenceTotal = declaredReferenceTotalMaximum(item);
  const totalReferenceCount = referenceCount + referenceVideoCount + referenceAudioCount;
  if (maxReferenceTotal !== null && totalReferenceCount > maxReferenceTotal) return false;
  if (
    referenceVideoCount > 0
    && referenceCount === 0
    && requiresReferenceImage(item, 'video')
  ) return false;
  if (
    referenceAudioCount > 0
    && referenceCount === 0
    && requiresReferenceImage(item, 'audio')
  ) return false;
  return true;
}

function chooseResolution(provider, item, profile, requested) {
  const supported = declaredResolutions(provider, item, profile);
  if (requested) {
    const normalized = normalizeResolution(requested);
    return supported.includes(normalized) ? normalized : null;
  }
  const declaredDefault = normalizeResolution(catalogField(item, 'defaultResolution', 'default_resolution'));
  return declaredDefault && supported.includes(declaredDefault) ? declaredDefault : null;
}

function chooseDuration(provider, item, profile, requested, resolution, aspectRatio) {
  const supported = supportedDurationsFor(provider, item, profile, resolution, aspectRatio);
  if (requested !== undefined && requested !== null) {
    return supported.includes(Number(requested)) ? Number(requested) : null;
  }
  if (supported.length > 0) return supported.includes(5) ? 5 : supported[0];
  return null;
}

function candidateLabel(provider, profile, item, modelId) {
  if (provider === 'doubao_local') return profile.label;
  return `视频生成任务 · ${trim(item?.name || item?.displayName || modelId, 100) || profile.label}`;
}

export function getLogicalVideoModel(model) {
  const id = resolveFamily(model);
  const override = DOUBAO_MODEL_PROFILE_OVERRIDES[String(model || '').trim()];
  return {
    id: override ? String(model).trim() : id,
    ...LOGICAL_MODEL_FAMILIES[id],
    ...override,
  };
}

export function getLogicalVideoModels() {
  const models = Object.entries(LOGICAL_MODEL_FAMILIES).map(([value, profile]) => ({
    value,
    ...profile,
  }));
  return [
    ...models,
    ...Object.keys(DOUBAO_MODEL_PROFILE_OVERRIDES).map(value => ({
      value,
      ...getLogicalVideoModel(value),
    })),
  ];
}

export function getVideoProviderOrder() {
  return getProviderConfig().order;
}

function createStaticCatalogItem(profile) {
  return {
    resolutions: [...profile.resolutions],
    aspectRatios: [...profile.aspectRatios],
    durations: [...profile.durations],
    max_image_refs: profile.maxReferenceImages,
    reference_images: true,
  };
}

function capabilityItemForEntry(entry, logical) {
  if (entry.catalogUnavailable) return createStaticCatalogItem(logical);
  if (!entry.item) return null;

  const hasDeclaredCapabilities = (
    declaredResolutions(entry.provider, entry.item, logical).length > 0
    || declaredAspectRatios(entry.provider, entry.item, logical).length > 0
    || declaredDurations(entry.provider, entry.item, logical).length > 0
  );
  if (hasDeclaredCapabilities || !catalogModelHasVideoEndpoint(entry.item)) {
    return entry.item;
  }

  // Some OpenAI-compatible video catalogs expose only the model id and
  // endpoint type. Use the logical model profile until detailed metadata exists.
  return createStaticCatalogItem(logical);
}

async function getVideoProviderEntries(model) {
  const config = getProviderConfig();
  const logical = getLogicalVideoModel(model);
  const entries = [];
  const catalogFailures = [];

  const providerResults = await Promise.all(config.order.map(async provider => {
    if (isLocalDoubaoFamily(logical.family) && provider !== 'doubao_local') return null;
    if (!isLocalDoubaoFamily(logical.family) && provider === 'doubao_local') return null;
    if (!['doubao_local', 'foke', 'yio', 'heziai'].includes(provider)) return null;
    if (provider !== 'doubao_local' && !config[provider]?.apiKey) return null;
    const modelId = modelIdFor(provider, logical.family);
    if (!modelId) return null;

    let catalog = [];
    if (provider !== 'doubao_local') {
      try {
        catalog = await fetchProviderModels(provider, config);
      } catch (error) {
        return {
          provider,
          failure: { provider, message: error.message },
          entry: {
            provider,
            modelId,
            item: null,
            capabilityItem: createStaticCatalogItem(logical),
            catalogUnavailable: true,
          },
        };
      }
    }
    const item = provider === 'doubao_local'
      ? null
      : discoverCatalogModel(provider, catalog, logical.family, modelId);
    const resolvedModelId = item ? catalogModelId(item) : modelId;
    if (!isModelAvailable(provider, item)) return null;
    return {
      provider,
      entry: {
        provider,
        modelId: resolvedModelId,
        item,
        capabilityItem: capabilityItemForEntry({ provider, item }, logical),
      },
    };
  }));

  providerResults.forEach(result => {
    if (!result) return;
    if (result.failure) catalogFailures.push(result.failure);
    if (result.entry) entries.push(result.entry);
  });

  return { config, logical, entries, catalogFailures };
}

function createVideoCandidate(entry, logical, request) {
  const { provider, modelId, item } = entry;
  const capabilityItem = entry.capabilityItem || item;
  const selectedResolution = chooseResolution(provider, capabilityItem, logical, request.resolution);
  if (!selectedResolution) return null;
  const aspectRatio = normalizeAspectRatio(request.aspectRatio);
  if (!aspectRatio) return null;
  if (!supportsRequest(provider, capabilityItem, logical, {
    resolution: selectedResolution,
    aspectRatio,
    referenceCount: request.referenceCount,
    referenceVideoCount: request.referenceVideoCount,
    referenceAudioCount: request.referenceAudioCount,
  })) return null;

  const selectedDuration = chooseDuration(
    provider,
    capabilityItem,
    logical,
    request.duration,
    selectedResolution,
    aspectRatio,
  );
  if (selectedDuration === null) return null;
  if (!supportsRequest(provider, capabilityItem, logical, {
    duration: selectedDuration,
    resolution: selectedResolution,
    aspectRatio,
    referenceCount: request.referenceCount,
    referenceVideoCount: request.referenceVideoCount,
    referenceAudioCount: request.referenceAudioCount,
  })) return null;
  if (provider === 'heziai' && !videoSizeFor(selectedResolution, aspectRatio)) return null;

  return {
    provider,
    family: logical.family,
    model: modelId,
    doubaoModel: provider === 'doubao_local' ? doubaoNativeModelFor(request.model) : '',
    label: candidateLabel(provider, logical, item, modelId),
    item,
    catalogUnavailable: entry.catalogUnavailable === true,
    duration: selectedDuration,
    resolution: selectedResolution,
    aspectRatio,
    price: priceFor(provider, logical.family, item, selectedDuration, selectedResolution),
    maxReferenceImages: declaredReferenceMaximum(capabilityItem, 'image')
      ?? (provider === 'doubao_local' ? logical.maxReferenceImages : null),
  };
}

function throwCatalogFailureIfNoCandidates(candidates, catalogFailures) {
  if (candidates.length > 0 || catalogFailures.length === 0) return;
  const catalogFailure = catalogFailures[0];
  const error = new VideoProviderError(
    '视频供应商目录读取失败，无法确认当前型号支持的参数',
    { provider: catalogFailure.provider },
  );
  error.catalogError = catalogFailure.message;
  throw error;
}

export async function getVideoCandidates({
  model,
  duration,
  resolution,
  aspectRatio,
  referenceCount = 0,
  referenceVideoCount = 0,
  referenceAudioCount = 0,
}) {
  const { config, logical, entries, catalogFailures } = await getVideoProviderEntries(model);
  const candidates = entries
    .map(entry => createVideoCandidate(entry, logical, {
      model,
      duration,
      resolution,
      aspectRatio,
      referenceCount,
      referenceVideoCount,
      referenceAudioCount,
    }))
    .filter(Boolean)
    .sort((left, right) => (
      config.order.indexOf(left.provider) - config.order.indexOf(right.provider)
    ));
  throwCatalogFailureIfNoCandidates(candidates, catalogFailures);
  return candidates;
}

export async function getVideoModelCapabilities(model) {
  const { logical, entries, catalogFailures } = await getVideoProviderEntries(model);
  const combinations = [];
  const providers = new Map();

  for (const entry of entries) {
    const capabilityItem = entry.capabilityItem || entry.item;
    const providerCapabilities = {
      provider: entry.provider,
      resolutions: [],
      aspectRatios: [],
      durations: [],
      maxReferenceImages: declaredReferenceMaximum(capabilityItem, 'image')
        ?? (entry.provider === 'doubao_local' ? logical.maxReferenceImages : null),
      maxReferenceVideos: declaredReferenceMaximum(capabilityItem, 'video'),
      maxReferenceAudios: declaredReferenceMaximum(capabilityItem, 'audio'),
      maxReferenceTotal: declaredReferenceTotalMaximum(capabilityItem),
      referenceVideoRequiresImage: requiresReferenceImage(capabilityItem, 'video'),
      referenceAudioRequiresImage: requiresReferenceImage(capabilityItem, 'audio'),
      supportsReferenceImages: supportsReferenceCount(entry.provider, capabilityItem, 'image', 1, logical),
      supportsReferenceVideos: supportsReferenceCount(entry.provider, capabilityItem, 'video', 1, logical),
      supportsReferenceAudio: supportsReferenceCount(entry.provider, capabilityItem, 'audio', 1, logical),
    };
    const resolutions = declaredResolutions(entry.provider, capabilityItem, logical);
    const aspectRatios = declaredAspectRatios(entry.provider, capabilityItem, logical);

    for (const resolution of resolutions) {
      for (const aspectRatio of aspectRatios) {
        if (!supportsRequest(entry.provider, capabilityItem, logical, { resolution, aspectRatio })) continue;
        const durations = declaredDurations(entry.provider, capabilityItem, logical)
          .filter(duration => supportsRequest(entry.provider, capabilityItem, logical, {
            duration,
            resolution,
            aspectRatio,
          }));
        if (durations.length === 0) continue;
        if (entry.provider === 'heziai' && !videoSizeFor(resolution, aspectRatio)) continue;

        combinations.push({
          resolution,
          aspectRatio,
          durations,
          providers: [entry.provider],
          providerDurations: { [entry.provider]: durations },
        });
        providerCapabilities.resolutions.push(resolution);
        providerCapabilities.aspectRatios.push(aspectRatio);
        providerCapabilities.durations.push(...durations);
      }
    }

    if (providerCapabilities.resolutions.length > 0) {
      providerCapabilities.resolutions = [...new Set(providerCapabilities.resolutions)];
      providerCapabilities.aspectRatios = [...new Set(providerCapabilities.aspectRatios)];
      providerCapabilities.durations = [...new Set(providerCapabilities.durations)]
        .sort((left, right) => left - right);
      providers.set(entry.provider, providerCapabilities);
    }
  }

  const combinationMap = new Map();
  combinations.forEach(combination => {
    const key = `${combination.resolution}|${combination.aspectRatio}`;
    const existing = combinationMap.get(key);
    if (!existing) {
      combinationMap.set(key, { ...combination, providers: [...combination.providers] });
      return;
    }
    existing.durations = [...new Set([...existing.durations, ...combination.durations])]
      .sort((left, right) => left - right);
    existing.providers.push(...combination.providers);
    Object.assign(existing.providerDurations, combination.providerDurations);
  });
  const availableCombinations = [...combinationMap.values()];
  throwCatalogFailureIfNoCandidates(availableCombinations, catalogFailures);

  const resolutions = [...new Set(availableCombinations.map(item => item.resolution))];
  const aspectRatios = [...new Set(availableCombinations.map(item => item.aspectRatio))];
  const durationsByResolutionAndAspectRatio = {};
  const durationsByResolution = {};
  availableCombinations.forEach(item => {
    durationsByResolutionAndAspectRatio[item.resolution] ||= {};
    durationsByResolutionAndAspectRatio[item.resolution][item.aspectRatio] = item.durations;
    durationsByResolution[item.resolution] ||= [];
    durationsByResolution[item.resolution].push(...item.durations);
  });
  Object.keys(durationsByResolution).forEach(resolution => {
    durationsByResolution[resolution] = [...new Set(durationsByResolution[resolution])]
      .sort((left, right) => left - right);
  });
  const durations = [...new Set(availableCombinations.flatMap(item => item.durations))]
    .sort((left, right) => left - right);
  const maxReferenceImages = [...providers.values()]
    .filter(provider => provider.supportsReferenceImages && provider.maxReferenceImages !== null)
    .reduce((maximum, provider) => Math.max(maximum, provider.maxReferenceImages), 0);

  return {
    combinations: availableCombinations,
    durations,
    durationsByResolution,
    durationsByResolutionAndAspectRatio,
    resolutions,
    aspectRatios,
    maxReferenceImages,
    providers: [...providers.values()],
  };
}

export async function getVideoModelDurationCapabilities(model) {
  return getVideoModelCapabilities(model);
}

export async function loadReferenceForMultipart(referenceUrl) {
  const source = String(referenceUrl || '').trim();
  if (!source) return null;
  if (source.startsWith('data:')) {
    const match = source.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new Error('参考素材 data URL 无效');
    return {
      buffer: Buffer.from(match[2], 'base64'),
      mimeType: match[1] || 'image/jpeg',
      filename: match[1]?.startsWith('audio/')
        ? 'reference-audio'
        : match[1]?.startsWith('video/')
          ? 'reference-video'
          : 'reference.jpg',
    };
  }
  const mediaRoot = source.startsWith('/uploads/')
    ? { prefix: '/uploads/', root: UPLOADS_DIR }
    : source.startsWith('/output/')
      ? { prefix: '/output/', root: OUTPUT_DIR }
      : null;
  if (!mediaRoot) return null;

  // Browser media URLs may carry a short-lived auth token. It authenticates
  // the HTTP response but is not part of the local filename.
  const pathWithoutQuery = source.split(/[?#]/, 1)[0];
  const relativePath = decodeURIComponent(pathWithoutQuery.slice(mediaRoot.prefix.length));
  const filePath = path.resolve(mediaRoot.root, relativePath);
  const mediaRootPath = path.resolve(mediaRoot.root);
  const mediaRootPrefix = `${mediaRootPath}${path.sep}`;
  if (filePath !== mediaRootPath && !filePath.startsWith(mediaRootPrefix)) {
    throw new Error('参考素材路径无效');
  }
  const extension = path.extname(filePath).toLowerCase();
  const mimeType = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
  }[extension] || 'image/jpeg';
  return {
    buffer: await readFile(filePath),
    mimeType,
    filename: path.basename(filePath),
  };
}

function isPrivateReferenceAddress(value) {
  const hostname = String(value || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
  ) return true;

  const version = isIP(hostname);
  if (version === 4) {
    const [a, b] = hostname.split('.').map(Number);
    return a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 0 || b === 168))
      || a >= 224;
  }
  if (version === 6) {
    return hostname === '::'
      || hostname === '::1'
      || hostname.startsWith('fc')
      || hostname.startsWith('fd')
      || hostname.startsWith('fe8')
      || hostname.startsWith('fe9')
      || hostname.startsWith('fea')
      || hostname.startsWith('feb');
  }
  return false;
}

async function assertPublicReferenceUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    throw new Error('参考素材地址无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('参考素材地址协议不受支持');
  }
  if (isPrivateReferenceAddress(parsed.hostname)) {
    throw new Error('参考素材地址来源不受支持');
  }

  try {
    const addresses = await lookup(parsed.hostname, { all: true, verbatim: true });
    if (addresses.some(({ address }) => isPrivateReferenceAddress(address))) {
      throw new Error('参考素材地址来源不受支持');
    }
  } catch (error) {
    if (error?.message === '参考素材地址来源不受支持') throw error;
    throw new Error('参考素材地址来源不可用');
  }
  return parsed;
}

function referenceMimeType(url, contentType, expectedType) {
  const normalizedContentType = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (expectedType && normalizedContentType.startsWith(`${expectedType}/`)) {
    return normalizedContentType;
  }
  const extension = path.extname(new URL(url).pathname).toLowerCase();
  const mimeTypes = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
  };
  const inferred = mimeTypes[extension] || '';
  if (expectedType && inferred && !inferred.startsWith(`${expectedType}/`)) {
    throw new Error(`参考素材类型不正确，需要 ${expectedType} 文件`);
  }
  if (inferred) return inferred;
  if (expectedType === 'image') return 'image/jpeg';
  if (expectedType === 'video') return 'video/mp4';
  if (expectedType === 'audio') return 'audio/mpeg';
  return normalizedContentType || 'application/octet-stream';
}

async function fetchReferenceAsDataUrl(referenceUrl, { signal, expectedType }) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REMOTE_REFERENCE_TIMEOUT_MS);
  const abortFromParent = () => {
    if (!controller.signal.aborted) controller.abort(signal?.reason);
  };
  if (signal) {
    if (signal.aborted) abortFromParent();
    else signal.addEventListener('abort', abortFromParent, { once: true });
  }

  try {
    let currentUrl = String(referenceUrl || '').trim();
    for (let redirectCount = 0; redirectCount <= MAX_REMOTE_REFERENCE_REDIRECTS; redirectCount += 1) {
      const parsed = await assertPublicReferenceUrl(currentUrl);
      const response = await fetch(parsed, {
        signal: controller.signal,
        redirect: 'manual',
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('参考素材重定向地址缺失');
        if (redirectCount === MAX_REMOTE_REFERENCE_REDIRECTS) {
          throw new Error('参考素材重定向次数过多');
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }
      if (!response.ok) {
        throw new Error(`下载参考素材失败（HTTP ${response.status}）`);
      }
      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > MAX_REMOTE_REFERENCE_BYTES) {
        throw new Error('参考素材超过 30MB 限制');
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw new Error('参考素材为空');
      if (buffer.length > MAX_REMOTE_REFERENCE_BYTES) {
        throw new Error('参考素材超过 30MB 限制');
      }
      const mimeType = referenceMimeType(
        currentUrl,
        response.headers.get('content-type'),
        expectedType,
      );
      return `data:${mimeType};base64,${buffer.toString('base64')}`;
    }
    throw new Error('参考素材重定向次数过多');
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('下载参考素材超时');
    throw error;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

async function loadReferenceAsDoubaoDataUrl(referenceUrl, { signal, expectedType } = {}) {
  if (!referenceUrl || referenceUrl.startsWith('data:')) {
    return referenceUrl;
  }
  const file = await loadReferenceForMultipart(referenceUrl);
  if (file) return `data:${file.mimeType};base64,${file.buffer.toString('base64')}`;
  if (/^https?:\/\//i.test(referenceUrl)) {
    // The Windows Doubao bridge can download public URLs in its main process.
    // Keep the original URL here so WSL does not download it a second time.
    return referenceUrl;
  }
  throw new Error('豆包参考素材只支持本机文件、data URI 或可访问的 http(s) 地址');
}

async function submitDoubaoLocal(candidate, request, config, signal, timeoutMs) {
  const referenceImages = await Promise.all(
    (Array.isArray(request.referenceImages) ? request.referenceImages : [])
      .map(referenceUrl => loadReferenceAsDoubaoDataUrl(referenceUrl, {
        signal,
        expectedType: 'image',
      })),
  );
  const referenceVideos = await Promise.all(
    (Array.isArray(request.referenceVideos) ? request.referenceVideos : [])
      .map(referenceUrl => loadReferenceAsDoubaoDataUrl(referenceUrl, {
        signal,
        expectedType: 'video',
      })),
  );
  const audioAttachment = request.referenceAudio
    ? await loadReferenceAsDoubaoDataUrl(request.referenceAudio, {
      signal,
      expectedType: 'audio',
    })
    : '';
  const api = config.doubao_local;
  let payload;
  try {
    payload = await requestJson(`${api.baseUrl}/videos/generations`, {
      method: 'POST',
      headers: headersFor('doubao_local', config),
      body: JSON.stringify({
        model: request.doubaoModel || candidate.doubaoModel || api.model,
        prompt: request.prompt,
        ratio: request.aspectRatio,
        seconds: candidate.duration,
        resolution: candidate.resolution,
        ...(referenceImages.length > 0 ? { reference_images: referenceImages } : {}),
        ...(referenceVideos.length > 0 ? { reference_videos: referenceVideos } : {}),
        ...(audioAttachment ? { reference_audios: [audioAttachment] } : {}),
      }),
    }, {
      provider: 'doubao_local',
      timeoutMs: Math.max(timeoutMs, 600_000),
      mayHaveSubmitted: true,
      signal,
    });
  } catch (error) {
    // The local gateway rejects before reaching Doubao when its browser is
    // logged out, blocked, or waiting for verification. No generation exists
    // in those cases, so do not label the result as an unknown submitted job.
    if (
      error?.status === 503
      && /豆包|doubao|captcha|region|登录|验证/i.test(String(error?.message || ''))
    ) {
      error.mayHaveSubmitted = false;
    }
    throw error;
  }
  const videoUrl = trim(pickVideoUrl(payload), 20_000);
  if (!videoUrl && payload?.pending === true) {
    const upstreamTaskId = String(
      payload.task_id || payload.taskId || payload.id || '',
    ).trim();
    const accountId = String(payload.account_id || '').trim();
    if (upstreamTaskId && accountId) {
      return {
        taskId: encodeDoubaoTaskHandle(accountId, upstreamTaskId),
        status: 'pending',
        url: '',
        raw: payload,
      };
    }
  }
  if (!videoUrl) {
    throw new VideoProviderError(
      pickError(payload) || '豆包 2API 没有返回视频地址',
      { provider: 'doubao_local', mayHaveSubmitted: true },
    );
  }

  return {
    taskId: `doubao2api-${pickTaskId(payload) || randomUUID()}`,
    status: 'completed',
    url: videoUrl,
    raw: {
      response: payload,
    },
  };
}

async function buildFokeRequest(candidate, request, config, signal) {
  const common = {
    model: candidate.model,
    prompt: request.prompt,
    ratio: request.aspectRatio,
    duration: candidate.duration,
    resolution: candidate.resolution,
    imageUrls: request.referenceImages.filter(url => /^https?:\/\//i.test(url)),
    videoUrls: request.referenceVideos.filter(url => /^https?:\/\//i.test(url)),
    audioUrls: request.referenceAudio ? [request.referenceAudio] : [],
  };
  const localImages = [];
  for (const url of request.referenceImages) {
    const file = await loadReferenceForMultipart(url);
    if (file) localImages.push(file);
  }
  const localVideos = [];
  for (const url of request.referenceVideos) {
    const file = await loadReferenceForMultipart(url);
    if (file) localVideos.push(file);
  }
  const localAudio = request.referenceAudio
    ? await loadReferenceForMultipart(request.referenceAudio)
    : null;
  if (localImages.length === 0 && localVideos.length === 0 && !localAudio) {
    return {
      url: `${config.foke.baseUrl}/video/generate`,
      options: {
        method: 'POST',
        headers: {
          ...headersFor('foke', config),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(common),
        signal,
      },
    };
  }

  const form = new FormData();
  form.append('model', common.model);
  form.append('prompt', common.prompt);
  form.append('ratio', common.ratio);
  form.append('duration', String(common.duration));
  form.append('resolution', common.resolution);
  for (const file of localImages) {
    form.append('images', new Blob([file.buffer], { type: file.mimeType }), file.filename);
  }
  for (const file of localVideos) {
    form.append('videos', new Blob([file.buffer], { type: file.mimeType }), file.filename);
  }
  if (localAudio) {
    form.append('audios', new Blob([localAudio.buffer], { type: localAudio.mimeType }), localAudio.filename);
  } else if (common.audioUrls.length > 0) {
    form.append('audioUrls', common.audioUrls[0]);
  }
  return {
    url: `${config.foke.baseUrl}/video/generate`,
    options: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.foke.apiKey}`,
        'X-Public-Model-Ids': config.foke.publicModelIds,
      },
      body: form,
      signal,
    },
  };
}

async function submitFoke(candidate, request, config, signal, timeoutMs) {
  const { url, options } = await buildFokeRequest(candidate, request, config, signal);
  const payload = await requestJson(url, options, {
    provider: 'foke',
    mayHaveSubmitted: true,
    timeoutMs,
    signal,
  });
  const taskId = pickTaskId(payload);
  const videoUrl = pickVideoUrl(payload);
  if (!taskId && !videoUrl) {
    throw new VideoProviderError('视频生成服务返回无效结果', { provider: 'foke' });
  }
  return {
    taskId: taskId || `direct-${Date.now()}`,
    status: videoUrl ? 'completed' : getStatus(payload),
    url: videoUrl,
    raw: payload,
  };
}

async function submitYio(candidate, request, config, signal, timeoutMs) {
  const imageUrls = await Promise.all(
    request.referenceImages.map(loadReferenceAsDataUrl),
  );
  const videoUrls = await Promise.all(
    request.referenceVideos.map(loadReferenceAsDataUrl),
  );
  const audioUrls = request.referenceAudio
    ? [await loadReferenceAsDataUrl(request.referenceAudio)]
    : [];
  const payload = await requestJson(`${config.yio.baseUrl}/videos`, {
    method: 'POST',
    headers: headersFor('yio', config),
    body: JSON.stringify({
      model: candidate.model,
      prompt: request.prompt,
      duration: candidate.duration,
      ratio: request.aspectRatio,
      resolution: candidate.resolution,
      image_urls: imageUrls,
      video_urls: videoUrls,
      audio_urls: audioUrls,
    }),
    signal,
  }, { provider: 'yio', mayHaveSubmitted: true, timeoutMs, signal });
  const taskId = pickTaskId(payload);
  const videoUrl = pickVideoUrl(payload);
  if (!taskId && !videoUrl) {
    throw new VideoProviderError('视频生成服务返回无效结果', { provider: 'yio' });
  }
  return {
    taskId: taskId || `direct-${Date.now()}`,
    status: videoUrl ? 'completed' : getStatus(payload),
    url: videoUrl,
    raw: payload,
  };
}

async function submitHezi(candidate, request, config, signal, timeoutMs) {
  const imageUrls = await Promise.all(
    request.referenceImages.map(loadReferenceAsDataUrl),
  );
  const videoUrls = await Promise.all(
    request.referenceVideos.map(loadReferenceAsDataUrl),
  );
  const audioUrls = request.referenceAudio
    ? [await loadReferenceAsDataUrl(request.referenceAudio)]
    : [];
  const payload = await requestJson(`${config.heziai.baseUrl}/videos`, {
    method: 'POST',
    headers: headersFor('heziai', config),
    body: JSON.stringify({
      model: candidate.model,
      prompt: request.prompt,
      seconds: candidate.duration,
      duration: candidate.duration,
      ratio: request.aspectRatio,
      resolution: candidate.resolution,
      image_urls: imageUrls,
      video_urls: videoUrls,
      audio_urls: audioUrls,
      size: videoSizeFor(candidate.resolution, request.aspectRatio),
    }),
    signal,
  }, { provider: 'heziai', mayHaveSubmitted: true, timeoutMs, signal });
  const taskId = pickTaskId(payload);
  const videoUrl = pickVideoUrl(payload);
  if (!taskId && !videoUrl) {
    throw new VideoProviderError('视频生成服务返回无效结果', { provider: 'heziai' });
  }
  return {
    taskId: taskId || `direct-${Date.now()}`,
    status: videoUrl ? 'completed' : getStatus(payload),
    url: videoUrl,
    raw: payload,
  };
}

function videoSizeFor(resolution, aspectRatio) {
  const sizes = {
    '480p': {
      '16:9': '832x480',
      '9:16': '480x832',
      '1:1': '480x480',
      '4:3': '640x480',
      '3:4': '480x640',
    },
    '720p': {
      '16:9': '1280x720',
      '9:16': '720x1280',
      '1:1': '720x720',
      '4:3': '960x720',
      '3:4': '720x960',
    },
    '768p': {
      '16:9': '1366x768',
      '9:16': '768x1366',
      '1:1': '768x768',
      '4:3': '1024x768',
      '3:4': '768x1024',
    },
    '1080p': {
      '16:9': '1920x1080',
      '9:16': '1080x1920',
      '1:1': '1080x1080',
      '4:3': '1440x1080',
      '3:4': '1080x1440',
    },
  };
  const resolutionKey = String(resolution || '').trim().toLowerCase();
  const ratioKey = String(aspectRatio || '16:9');
  return sizes[resolutionKey]?.[ratioKey] || null;
}

export async function submitVideoProviderTask({
  candidate,
  request,
  timeoutMs = 90000,
  signal,
}) {
  const config = getProviderConfig();
  if (signal?.aborted) throw signal.reason || new Error('视频生成请求已取消');
  if (candidate.provider === 'foke') return submitFoke(candidate, request, config, signal, timeoutMs);
  if (candidate.provider === 'yio') return submitYio(candidate, request, config, signal, timeoutMs);
  if (candidate.provider === 'heziai') return submitHezi(candidate, request, config, signal, timeoutMs);
  if (candidate.provider === 'doubao_local') {
    return submitDoubaoLocal(candidate, request, config, signal, timeoutMs);
  }
  throw new VideoProviderError('视频生成任务不可用', { provider: candidate.provider });
}

function providerStatusUrl(provider, taskId, config) {
  if (provider === 'foke') {
    const url = new URL(`${config.foke.baseUrl}/video/status`);
    url.searchParams.set('jobId', taskId);
    url.searchParams.set('_t', String(Date.now()));
    return url.toString();
  }
  if (provider === 'yio') return `${config.yio.baseUrl}/videos/${encodeURIComponent(taskId)}`;
  return `${config.heziai.baseUrl}${config.heziai.statusPath.replace('{id}', encodeURIComponent(taskId))}`;
}

export async function refreshVideoProviderTask({ provider, taskId }) {
  if (provider === 'doubao_local') {
    const handle = decodeDoubaoTaskHandle(taskId);
    if (!handle) {
      throw new VideoProviderError(
        '本地豆包任务句柄无效，无法继续查询',
        { provider: 'doubao_local', mayHaveSubmitted: true },
      );
    }
    const config = getProviderConfig();
    const payload = await requestJson(`${config.doubao_local.baseUrl}/videos/status`, {
      method: 'POST',
      headers: headersFor('doubao_local', config),
      body: JSON.stringify({
        account_id: handle.accountId,
        task_id: handle.taskId,
        wait_ms: 30_000,
      }),
    }, {
      provider: 'doubao_local',
      timeoutMs: 90_000,
      mayHaveSubmitted: true,
    });
    const videoUrl = pickVideoUrl(payload);
    if (videoUrl) {
      return {
        status: 'completed',
        url: videoUrl,
        raw: payload,
      };
    }
    if (payload?.status === 'failed') {
      return {
        status: 'failed',
        error: pickError(payload) || '豆包视频任务失败',
        raw: payload,
      };
    }
    return {
      status: 'pending',
      url: '',
      raw: payload,
    };
  }
  const config = getProviderConfig();
  const payload = await requestJson(providerStatusUrl(provider, taskId, config), {
    headers: headersFor(provider, config),
  }, { provider });
  if (isFailed(payload)) {
    return {
      status: 'failed',
      error: pickError(payload) || '视频生成任务失败',
      raw: payload,
    };
  }
  const videoUrl = pickVideoUrl(payload);
  if (videoUrl && (isComplete(payload) || !pickTaskId(payload))) {
    return {
      status: 'completed',
      url: videoUrl,
      raw: payload,
    };
  }
  return {
    status: getStatus(payload),
    url: '',
    raw: payload,
  };
}

export function getStaticVideoModelCapabilities(model) {
  const logical = getLogicalVideoModel(model);
  return {
    model: logical.id,
    family: logical.family,
    mode: logical.mode,
    maxReferenceImages: logical.maxReferenceImages,
    referenceFields: Array.from({ length: logical.maxReferenceImages }, (_, index) => `image_${index}`),
    resolutions: logical.resolutions,
    durations: logical.durations,
    aspectRatios: logical.aspectRatios,
  };
}
