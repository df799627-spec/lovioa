import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Layers3,
  Plus,
  PlugZap,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import api from '../../api/client';
import { useProjectStore } from '../../store/useProjectStore';
import { useChatStore, type AgentType } from '../../store/chatStore';
import Select from '../ui/Select.tsx';
import type {
  ModelSlotConfig,
  ModelCandidate,
  ModelSourceConfig,
  ProviderConfigData,
  ProviderTaskKey,
} from '../../types';

type PanelSection = 'sources' | 'tasks';
export type ModelConfigScope = 'global' | 'project';
type SourcePatch = { id: string } & Partial<Omit<ModelSourceConfig, 'id'>>;

type WorkflowDraft = {
  /** Raw textarea content. */
  text: string;
  /** Last successfully parsed graph, used to detect real changes. */
  saved?: Record<string, unknown> | null;
  error?: string | null;
  dirty?: boolean;
};

const WORKFLOW_PLACEHOLDERS: Array<{ token: string; hint: string }> = [
  { token: '{{prompt}}', hint: '提示词' },
  { token: '{{image}}', hint: '参考图 URL' },
  { token: '{{duration}}', hint: '时长（秒）' },
  { token: '{{aspect_ratio}}', hint: '画面比例' },
  { token: '{{seed}}', hint: '随机种子' },
];

// ComfyUI has no model catalog to pick from; the probe validates the workflow
// against /object_info instead, so it needs a stable synthetic name.
const COMFYUI_PROBE_MODEL = 'comfyui';

const TASKS: Array<{
  key: ProviderTaskKey;
  label: string;
  desc: string;
}> = [
  { key: 'chat_orchestrator', label: '对话与编排', desc: '日常对话、智能体决策和任务拆解' },
  { key: 'requirement_collection', label: '需求收集', desc: '收集创作需求和阶段目标' },
  { key: 'outline_generation', label: '总纲生成', desc: '生成宏观剧情结构' },
  { key: 'detailed_outline_generation', label: '细纲生成', desc: '拆解剧情、爽点和钩子' },
  { key: 'detailed_outline_rewrite', label: '细纲重写', desc: '批量改写细纲片段' },
  { key: 'novel_generation', label: '正文生成', desc: '根据细纲生成正文' },
  { key: 'novel_rewrite', label: '正文重写', desc: '保持剧情事实的表达重写' },
  { key: 'novel_essence', label: '小说精华分析', desc: '提取可复用的创作规律' },
  { key: 'script_generation', label: '剧本生成', desc: '由剧本子 Agent 创作可拍摄剧本' },
  { key: 'script_rewrite', label: '剧本重写', desc: '由剧本子 Agent 重写现有剧本' },
  { key: 'novel_to_script', label: '小说转剧本', desc: '由小说转剧本子 Agent 逐章改编' },
  { key: 'storyboard_generation', label: '分镜脚本', desc: '由分镜子 Agent 编排叙事镜头' },
  { key: 'visual_prompt_generation', label: '视觉生图子 Agent', desc: '分析完整分镜并生成图片执行提示词' },
  { key: 'image_generation', label: '图像生成', desc: '生成角色、场景和分镜图' },
  { key: 'video_generation', label: '视频生成', desc: '生成视频片段' },
];

// Single-agent novel mode no longer exposes the child-agent model routes.
// Keep the persisted routes untouched so multi-agent mode can still use them.
const NOVEL_SUBAGENT_TASKS: ReadonlySet<ProviderTaskKey> = new Set([
  'detailed_outline_generation',
  'novel_generation',
]);

const EMPTY_SLOT: ModelSlotConfig = {
  provider_id: null,
  base_url: null,
  api_key: null,
  model_name: '',
  model_options: [],
  selected_models: [],
};

function uniqueModels(values: unknown[]): string[] {
  return values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter((value, index, list) => value.length > 0 && list.indexOf(value) === index);
}

function isLocalProviderUrl(value: string | null | undefined): boolean {
  const raw = String(value || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const hostname = parsed.hostname
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .toLowerCase();
    if (
      hostname === 'localhost'
      || hostname === 'localhost.localdomain'
      || hostname === 'host.docker.internal'
      || hostname === 'host.containers.internal'
      || hostname.endsWith('.localhost')
      || hostname.endsWith('.local')
      || hostname.endsWith('.internal')
      || hostname === '::1'
      || hostname.startsWith('fc')
      || hostname.startsWith('fd')
      || hostname.startsWith('fe80:')
    ) {
      return true;
    }
    const octets = hostname.split('.');
    if (octets.length !== 4 || octets.some((octet) => !/^\d+$/.test(octet))) {
      return false;
    }
    const [first, second] = octets.map(Number);
    return (
      first === 0
      || first === 10
      || first === 127
      || (first === 169 && second === 254)
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
    );
  } catch {
    return false;
  }
}

function normalizeSlot(value: Partial<ModelSlotConfig> | undefined): ModelSlotConfig {
  const candidates: ModelCandidate[] = Array.isArray(value?.model_candidates)
    ? value.model_candidates
      .filter((candidate): candidate is ModelCandidate => (
        Boolean(candidate)
        && typeof candidate.model_name === 'string'
        && candidate.model_name.trim().length > 0
      ))
      .map((candidate) => ({
        source_id: candidate.source_id || null,
        model_name: candidate.model_name.trim(),
        manual_model: Boolean(candidate.manual_model),
      }))
    : [];
  const selected = uniqueModels(
    candidates.length > 0
      ? candidates.map((candidate) => candidate.model_name)
      : Array.isArray(value?.selected_models)
        ? value.selected_models
        : value?.model_name
          ? [value.model_name]
          : [],
  );
  const options = uniqueModels([
    ...(Array.isArray(value?.model_options) ? value.model_options : []),
    ...selected,
    value?.model_name,
  ]);
  return {
    ...EMPTY_SLOT,
    ...value,
    model_options: options,
    selected_models: selected,
    model_candidates: candidates.length > 0
      ? candidates
      : selected.map((model) => ({
        source_id: value?.source_id || null,
        model_name: model,
      })),
    model_name: String(
      candidates[0]?.model_name
      || selected[0]
      || value?.model_name
      || '',
    ),
  };
}

function sourceFromSlot(slot: string, config: ModelSlotConfig): ModelSourceConfig {
  return {
    id: `legacy-${slot}`,
    name: '模型来源',
    provider_id: config.provider_id,
    base_url: config.base_url,
    api_key: config.api_key,
    capability: slot as ModelSourceConfig['capability'],
    protocol: config.protocol || 'openai-compatible',
    workflow_json: config.workflow_json || null,
    local_mode: Boolean(config.local_mode),
    manual_model: Boolean(config.manual_model),
    model_options: uniqueModels([
      ...config.model_options,
      ...config.selected_models,
      config.model_name,
    ]),
  };
}

function normalizeSource(value: Partial<ModelSourceConfig>, index: number): ModelSourceConfig {
  const baseUrl = value.base_url || null;
  const apiKey = value.api_key || null;
  return {
    id: String(value.id || `source-${index + 1}`),
    name: String(value.name || `模型来源 ${index + 1}`),
    provider_id: value.provider_id || null,
    base_url: baseUrl,
    api_path: value.api_path || null,
    request_type: value.request_type || null,
    reply_type: value.reply_type || null,
    capability: value.capability || 'text',
    protocol: value.protocol || 'openai-compatible',
    workflow_json: value.workflow_json || null,
    local_mode: Boolean(value.local_mode),
    manual_model: Boolean(value.manual_model),
    qualities: value.qualities || [],
    quality_map: value.quality_map || {},
    supports_n: value.supports_n ?? null,
    response_format: value.response_format || null,
    reference_image_field: value.reference_image_field || null,
    api_key: apiKey,
    clear_api_key: Boolean(value.clear_api_key),
    model_options: uniqueModels(value.model_options || []),
    manual_models: uniqueModels(value.manual_models || []),
    disabled_models: uniqueModels(value.disabled_models || []),
    updated_at: value.updated_at || null,
    catalog_version: value.catalog_version || null,
    catalog_fingerprint: value.catalog_fingerprint || null,
    catalog_updated_at: value.catalog_updated_at || null,
    test_status: value.test_status || null,
    test_message: value.test_message || null,
    configured: Boolean(
      baseUrl?.trim()
      && (apiKey?.trim() || Boolean(value.local_mode))
    ),
  };
}

function normalizeConfig(value: ProviderConfigData | null): ProviderConfigData | null {
  if (!value) return null;
  const slots = {
    text: normalizeSlot(value.text),
    image: normalizeSlot(value.image),
    video: normalizeSlot(value.video),
  };
  const sources = Array.isArray(value.sources) && value.sources.length > 0
    ? value.sources.map(normalizeSource)
    : Object.entries(slots).reduce<ModelSourceConfig[]>((result, [slot, slotConfig]) => {
      const existing = result.find((source) => (
        source.base_url === slotConfig.base_url
        && source.provider_id === slotConfig.provider_id
      ));
      if (existing) {
        existing.model_options = uniqueModels([
          ...existing.model_options,
          ...slotConfig.model_options,
          ...slotConfig.selected_models,
          slotConfig.model_name,
        ]);
        return result;
      }
      result.push(sourceFromSlot(slot, slotConfig));
      return result;
    }, []);
  return {
    ...slots,
    sources,
    defaults: value.defaults || {},
    tasks: Object.fromEntries(
      Object.entries(value.tasks || {}).map(([key, task]) => [key, normalizeSlot(task)]),
    ) as Partial<Record<ProviderTaskKey, ModelSlotConfig>>,
  };
}

function sourceModels(config: ProviderConfigData): Array<{
  source: ModelSourceConfig;
  model: string;
}> {
  return config.sources
    .filter((source) => (
      source.enabled !== false
      && source.configured === true
    ))
    .flatMap((source) => source.model_options
      .filter((model) => !(source.disabled_models || []).includes(model))
      .map((model) => ({ source, model })));
}

interface ModelConfigPanelProps {
  projectId?: string | null;
  scope?: ModelConfigScope;
  agentType?: AgentType;
}

export default function ModelConfigPanel({
  projectId,
  scope = 'project',
  agentType,
}: ModelConfigPanelProps) {
  const project = useProjectStore((state) => state.project);
  const setProviderConfig = useProjectStore((state) => state.setProviderConfig);
  const activeAgentType = useChatStore((state) => state.activeAgentType);
  const resolvedProjectId = projectId === undefined ? project?.id : projectId;
  const isGlobal = scope === 'global';
  const resolvedAgentType = agentType || activeAgentType;
  const syncToCurrentProject = !isGlobal && project?.id === resolvedProjectId;
  const [config, setConfig] = useState<ProviderConfigData | null>(null);
  const [section, setSection] = useState<PanelSection>('sources');
  const [taskSearch, setTaskSearch] = useState('');
  const [modelQueries, setModelQueries] = useState<Record<string, string>>({});
  const [taskSourceFilters, setTaskSourceFilters] = useState<Record<string, string>>({});
  const [sourceSearch, setSourceSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [discovering, setDiscovering] = useState<Record<string, boolean>>({});
  const [testingModel, setTestingModel] = useState<Record<string, boolean>>({});
  const [modelTestResults, setModelTestResults] = useState<Record<string, {
    valid: boolean;
    message: string;
  }>>({});
  const [saved, setSaved] = useState(false);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [manualModelInputs, setManualModelInputs] = useState<Record<string, string>>({});
  const [workflowDrafts, setWorkflowDrafts] = useState<Record<string, WorkflowDraft>>({});
  const [error, setError] = useState<string | null>(null);
  const latestConfigRef = useRef<ProviderConfigData | null>(null);
  const saveQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveRevisionRef = useRef(0);

  const testResultKey = (source: ModelSourceConfig, model: string) => (
    [
      scope,
      resolvedAgentType,
      source.id,
      source.base_url || '',
      source.catalog_version || source.catalog_fingerprint || source.updated_at || '',
      model,
    ].join('|')
  );

  const clearSourceTestResults = (sourceId: string) => {
    const prefix = `${scope}|${resolvedAgentType}|${sourceId}|`;
    setModelTestResults((current) => Object.fromEntries(
      Object.entries(current).filter(([key]) => !key.startsWith(prefix)),
    ));
  };

  /**
   * Snapshot the newest config and queue a save for it.
   *
   * Never read `config` here: an input's `onBlur` save fires right after that
   * input's `onChange` in the same tick, and the queued save would then post a
   * state snapshot that predates the edit it was meant to persist. Every
   * mutation path funnels through `updateConfig`, which refreshes this ref
   * synchronously.
   */
  const saveLatest = async (payload?: {
    sources?: ModelSourceConfig[];
    source_patches?: SourcePatch[];
    tasks?: Partial<Record<ProviderTaskKey, ModelSlotConfig>>;
    clear_tasks?: ProviderTaskKey[];
  }) => {
    if (!isGlobal && !resolvedProjectId) return false;
    const latest = latestConfigRef.current;
    if (!latest) return false;
    return persistChangedConfig(latest, payload);
  };

  const fetchConfig = useCallback(async () => {
    if (!isGlobal && !resolvedProjectId) {
      setConfig(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = isGlobal
        ? await api.getGlobalProviderConfig(resolvedAgentType)
        : await api.get<ProviderConfigData>(
          `/comic/v2/projects/${resolvedProjectId}/provider-config?agent_type=${encodeURIComponent(resolvedAgentType)}`,
        );
      if ((response.code !== 0 && response.ok !== true) || !response.data) {
        setConfig(null);
        setError(response.message || '加载模型配置失败');
        return;
      }
      const next = normalizeConfig(response.data);
      setConfig(next);
      latestConfigRef.current = next;
      if (syncToCurrentProject) setProviderConfig(next);
    } catch {
      setError('加载模型配置失败');
    } finally {
      setLoading(false);
    }
  }, [
    isGlobal,
    resolvedAgentType,
    resolvedProjectId,
    setProviderConfig,
    syncToCurrentProject,
  ]);

  useEffect(() => {
    void fetchConfig();
  }, [fetchConfig]);

  const updateConfig = (next: ProviderConfigData) => {
    setConfig(next);
    latestConfigRef.current = next;
    if (syncToCurrentProject) setProviderConfig(next);
    setSaved(false);
  };

  const updateSource = (sourceId: string, patch: Partial<ModelSourceConfig>) => {
    if (!config) return;
    const existing = config.sources.find((source) => source.id === sourceId);
    const baseChanged = Boolean(
      existing
      && patch.base_url !== undefined
      && (existing.base_url || '') !== (patch.base_url || '')
    );
    const sourcePatch = baseChanged
      ? {
        ...patch,
        provider_id: null,
        model_options: [],
        manual_model: false,
        api_path: null,
        request_type: null,
        reply_type: null,
        qualities: [],
        quality_map: {},
        supports_n: null,
        response_format: null,
        reference_image_field: null,
        catalog_version: null,
        catalog_fingerprint: null,
        catalog_updated_at: null,
        test_status: null,
        test_message: null,
      }
      : patch;
    updateConfig({
      ...config,
      sources: config.sources.map((source) => (
        source.id === sourceId
          ? normalizeSource({ ...source, ...sourcePatch }, 0)
          : source
      )),
    });
    if (baseChanged) clearSourceTestResults(sourceId);
  };

  /** Sources that have no endpoint yet and must not be written to the server. */
  const creatableSourceIds = (sources: ModelSourceConfig[]) => new Set(
    sources.filter((source) => !(source.base_url || '').trim()).map((source) => source.id),
  );

  /**
   * Patch only the sources that are already routable.
   *
   * ``addSource`` keeps a brand-new blank source in local state so the user can
   * fill in its endpoint before anything is probed. Every later edit goes
   * through a patch, so building one from a whole document would re-validate
   * the blank row and reject the save. It must also merge onto the *server's*
   * current sources — a whole-document payload would drop sources this client
   * never fetched.
   */
  const buildSourcePayload = (
    sources: ModelSourceConfig[],
  ): { source_patches: SourcePatch[] } | { sources: ModelSourceConfig[] } => {
    const blocked = creatableSourceIds(sources);
    if (blocked.size === 0) return { sources };
    const patches: SourcePatch[] = sources
      .filter((source) => !blocked.has(source.id))
      .map((source) => ({ ...source }));
    return patches.length > 0 ? { source_patches: patches } : { sources };
  };

  const addSource = () => {
    if (!config) return;
    const id = `source-${Date.now()}`;
    const source: ModelSourceConfig = {
      id,
      name: `新模型来源 ${config.sources.length + 1}`,
      provider_id: null,
      base_url: null,
      api_key: null,
      model_options: [],
      capability: 'text',
      protocol: 'openai-compatible',
      workflow_json: null,
      local_mode: false,
      manual_model: false,
    };
    const nextConfig = { ...config, sources: [...config.sources, source] };
    updateConfig(nextConfig);
    setSection('sources');
    setSourceSearch('');
    // Create the source locally only. Persisting it here would send an empty
    // document (base_url null) that the server cannot validate, and every
    // later field edit would fail against it. The first real field edit
    // patches it into existence with a routable endpoint.
  };

  const removeSource = (sourceId: string) => {
    if (!config) return;
    const sources = config.sources.filter((source) => source.id !== sourceId);
    const clearTasks = Object.entries(config.tasks || {})
      .filter(([, task]) => task.source_id === sourceId)
      .map(([taskKey]) => taskKey as ProviderTaskKey);
    const nextConfig = {
      ...config,
      sources,
      tasks: Object.fromEntries(
        Object.entries(config.tasks || {}).filter(([, task]) => task.source_id !== sourceId),
      ) as Partial<Record<ProviderTaskKey, ModelSlotConfig>>,
    };
    updateConfig(nextConfig);
    void persistChangedConfig(nextConfig, {
      ...buildSourcePayload(sources),
      clear_tasks: clearTasks,
    });
  };

  const saveConfig = async (
    nextConfig: ProviderConfigData,
    revision: number,
    requestedPayload?: {
      sources?: ModelSourceConfig[];
      source_patches?: SourcePatch[];
      tasks?: Partial<Record<ProviderTaskKey, ModelSlotConfig>>;
      clear_tasks?: ProviderTaskKey[];
    },
  ) => {
    if (!isGlobal && !resolvedProjectId) return false;
    const payload = requestedPayload || buildSourcePayload(nextConfig.sources);
    const response = isGlobal
      ? await api.updateGlobalProviderConfig(payload, resolvedAgentType)
      : await api.updateProviderConfig(
        resolvedProjectId as string,
        payload,
        resolvedAgentType,
      );
    if ((response.code !== 0 && response.ok !== true) || !response.data) {
      setError(response.message || '保存失败');
      return false;
    }
    const next = normalizeConfig(response.data as ProviderConfigData);
    if (revision === saveRevisionRef.current) {
      setConfig(next);
      latestConfigRef.current = next;
      if (syncToCurrentProject) setProviderConfig(next);
    }
    return true;
  };

  const persistChangedConfig = (
    nextConfig: ProviderConfigData,
    payload?: {
      sources?: ModelSourceConfig[];
      source_patches?: SourcePatch[];
      tasks?: Partial<Record<ProviderTaskKey, ModelSlotConfig>>;
      clear_tasks?: ProviderTaskKey[];
    },
  ): Promise<boolean> => {
    const revision = ++saveRevisionRef.current;
    const save = async () => {
      setSaving(true);
      setError(null);
      try {
        const persisted = await saveConfig(nextConfig, revision, payload);
        if (persisted && revision === saveRevisionRef.current) {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        }
        return persisted;
      } catch {
        if (revision === saveRevisionRef.current) setError('保存失败');
        return false;
      } finally {
        if (revision === saveRevisionRef.current) setSaving(false);
      }
    };
    const queued = saveQueueRef.current.then(save, save);
    saveQueueRef.current = queued;
    return queued;
  };

  const addManualModel = (source: ModelSourceConfig) => {
    if (!config) return;
    const modelName = String(manualModelInputs[source.id] || '').trim();
    if (!modelName) return;
    const nextConfig: ProviderConfigData = {
      ...config,
      sources: config.sources.map((item) => (
        item.id === source.id
          ? normalizeSource({
            ...item,
            model_options: uniqueModels([...item.model_options, modelName]),
            manual_model: true,
            updated_at: new Date().toISOString(),
          }, 0)
          : item
      )),
    };
    setManualModelInputs((current) => ({ ...current, [source.id]: '' }));
    updateConfig(nextConfig);
    void persistChangedConfig(nextConfig);
  };

  // Backstop for a request that never settles (a hung custom provider must not
  // leave the button disabled forever).
  const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (reason) => { window.clearTimeout(timer); reject(reason); },
    );
  });

  const discoverSource = async (source: ModelSourceConfig) => {
    if ((!isGlobal && !resolvedProjectId) || !source.base_url) return;
    // Flush edits that are still sitting in React state (base URL typed here,
    // workflow pasted into the draft) before probing: the probe must run
    // against what the user is looking at, not the last persisted document.
    const pendingWorkflow = workflowDrafts[source.id];
    const workflowJson = pendingWorkflow?.dirty
      ? parseWorkflow(pendingWorkflow.text).ok
        ? (parseWorkflow(pendingWorkflow.text) as { ok: true; value: Record<string, unknown> }).value
        : source.workflow_json
      : source.workflow_json;
    await saveLatest({
      source_patches: [{ id: source.id, base_url: source.base_url, workflow_json: workflowJson }],
    });
    const requestBaseUrl = source.base_url;
    setDiscovering((current) => ({ ...current, [source.id]: true }));
    setError(null);
    try {
      const request = {
        base_url: requestBaseUrl,
        api_key: source.api_key,
        provider_id: source.provider_id,
        source_id: source.id,
        api_path: source.api_path,
        request_type: source.request_type,
        reply_type: source.reply_type,
        capability: source.capability,
        protocol: source.protocol,
        workflow_json: workflowJson,
        local_mode: source.local_mode,
        manual_model: source.manual_model,
        response_format: source.response_format,
        reference_image_field: source.reference_image_field,
        supports_n: source.supports_n,
      };
      const probe = isGlobal
        ? api.discoverGlobalProviderModels(request, resolvedAgentType)
        : api.discoverProviderModels(
          resolvedProjectId as string,
          request,
          resolvedAgentType,
        );
      const response = await withTimeout(probe, 60000);
      if (!response.data || response.code !== 0) {
        setError(response.message || '获取模型列表失败');
        return;
      }
      const discovery = response.data;
      if (!discovery.models?.length) {
        setError('接口返回成功，但没有可用模型；已有模型目录未被覆盖');
        return;
      }
      const currentConfig = latestConfigRef.current;
      const currentSource = currentConfig?.sources.find((item) => item.id === source.id);
      if (!currentConfig || !currentSource) return;
      if ((currentSource.base_url || '') !== requestBaseUrl) {
        setError('来源在获取模型期间已被修改，已丢弃旧请求结果');
        return;
      }
      const updatedAt = new Date().toISOString();
      const sourcePatch: SourcePatch = {
        id: source.id,
        model_options: discovery.models,
        manual_model: false,
        updated_at: updatedAt,
        catalog_fingerprint: discovery.catalog_fingerprint,
        catalog_version: discovery.catalog_fingerprint,
        catalog_updated_at: updatedAt,
      };
      const nextConfig: ProviderConfigData = {
        ...currentConfig,
        sources: currentConfig.sources.map((item) => (
          item.id === source.id
            ? normalizeSource({
              ...item,
              ...sourcePatch,
            }, 0)
            : item
        )),
      };
      updateConfig(nextConfig);
      await persistChangedConfig(nextConfig, { source_patches: [sourcePatch] });
    } catch {
      setError('获取模型列表失败，请检查 Base URL 和 API Key');
    } finally {
      // Always clear: a request that resolved for a source the user has since
      // edited away from already returns early above, and leaving the flag set
      // would disable the button with no way back.
      setDiscovering((current) => {
        const next = { ...current };
        delete next[source.id];
        return next;
      });
    }
  };

  const testModel = async (source: ModelSourceConfig, model: string) => {
    if ((!isGlobal && !resolvedProjectId) || !source.base_url) return;
    const resultKey = testResultKey(source, model);
    setTestingModel((current) => ({ ...current, [resultKey]: true }));
    setError(null);
    // A workflow still sitting in the draft would make the ComfyUI probe
    // validate an older graph, so flush it first. Then test the stored source:
    // the probe must judge what a generation would actually submit. Testing the
    // in-memory copy would report success while the saved graph is still empty.
    const pendingWorkflow = workflowDrafts[source.id];
    const workflowJson = pendingWorkflow?.dirty && parseWorkflow(pendingWorkflow.text).ok
      ? (parseWorkflow(pendingWorkflow.text) as { ok: true; value: Record<string, unknown> }).value
      : source.workflow_json;
    if (pendingWorkflow?.dirty) {
      saveWorkflow(source);
    }
    const persisted = latestConfigRef.current?.sources.find((item) => item.id === source.id);
    const target = persisted ?? source;
    const commitTestResult = async (valid: boolean, message: string) => {
      setModelTestResults((current) => ({ ...current, [resultKey]: { valid, message } }));
      const latest = latestConfigRef.current;
      if (!latest) return;
      await persistChangedConfig(
        {
          ...latest,
          sources: latest.sources.map((item) => (
            item.id === source.id
              ? normalizeSource({ ...item, test_status: valid ? 'valid' : 'invalid', test_message: message }, 0)
              : item
          )),
        },
        {
          source_patches: [{
            id: source.id,
            test_status: valid ? 'valid' : 'invalid',
            test_message: message,
          }],
        },
      );
    };
    try {
      const request = {
        // The source guard above ensures the current source has a URL, but a
        // concurrently refreshed persisted copy may still contain null.
        base_url: target.base_url || source.base_url,
        model_name: model,
        api_key: target.api_key,
        provider_id: target.provider_id,
        source_id: target.id,
        api_path: target.api_path,
        request_type: target.request_type,
        reply_type: target.reply_type,
        capability: target.capability,
        protocol: target.protocol,
        workflow_json: workflowJson,
        local_mode: target.local_mode,
        manual_model: target.manual_model,
        response_format: target.response_format,
        reference_image_field: target.reference_image_field,
        supports_n: target.supports_n,
      };
      const response = isGlobal
        ? await api.testGlobalProviderModel(request, resolvedAgentType)
        : await api.testProviderModel(
          resolvedProjectId as string,
          request,
          resolvedAgentType,
        );
      if (response.code !== 0 || !response.data) {
        await commitTestResult(false, response.message || '模型测试失败');
        return;
      }
      const testResult = response.data;
      await commitTestResult(Boolean(testResult.valid), testResult.message);
    } catch {
      await commitTestResult(false, '模型测试失败，请检查来源连接');
    } finally {
      setTestingModel((current) => {
        const next = { ...current };
        delete next[resultKey];
        return next;
      });
    }
  };

  const updateTask = (taskKey: ProviderTaskKey, patch: Partial<ModelSlotConfig>) => {
    if (!config) return;
    const current = config.tasks?.[taskKey] || EMPTY_SLOT;
    const nextConfig = {
      ...config,
      tasks: {
        ...config.tasks,
        [taskKey]: normalizeSlot({ ...current, ...patch }),
      },
    };
    updateConfig(nextConfig);
    void persistChangedConfig(nextConfig, {
      tasks: {
        [taskKey]: nextConfig.tasks[taskKey],
      },
    });
  };

  const resetTask = (taskKey: ProviderTaskKey) => {
    if (!config?.tasks?.[taskKey]) return;
    const tasks = { ...config.tasks };
    delete tasks[taskKey];
    const nextConfig = { ...config, tasks };
    updateConfig(nextConfig);
    void persistChangedConfig(nextConfig, { clear_tasks: [taskKey] });
  };

  const handleSave = async () => {
    await saveLatest();
  };

  const handleReset = async () => {
    if (!isGlobal && !resolvedProjectId) return;
    const revision = ++saveRevisionRef.current;
    const reset = async () => {
      setSaving(true);
      setError(null);
      try {
        const response = isGlobal
          ? await api.resetGlobalProviderConfig(resolvedAgentType)
          : await api.request<{ ok: boolean }>(
            `/comic/v2/projects/${resolvedProjectId}/provider-config?agent_type=${encodeURIComponent(resolvedAgentType)}`,
            { method: 'DELETE' },
          );
        if (response.code !== 0) {
          if (revision === saveRevisionRef.current) {
            setError(response.message || '重置失败');
          }
          return false;
        }
        setModelTestResults({});
        if (revision === saveRevisionRef.current) {
          await fetchConfig();
        }
        return true;
      } catch {
        if (revision === saveRevisionRef.current) setError('重置失败');
        return false;
      } finally {
        if (revision === saveRevisionRef.current) setSaving(false);
      }
    };
    const queued = saveQueueRef.current.then(reset, reset);
    saveQueueRef.current = queued;
    await queued;
  };

  const visibleSources = useMemo(() => {
    const query = sourceSearch.trim().toLowerCase();
    if (!config) return [];
    return config.sources.filter((source) => (
      !query
      || source.name.toLowerCase().includes(query)
      || source.base_url?.toLowerCase().includes(query)
      || source.model_options.some((model) => model.toLowerCase().includes(query))
    ));
  }, [config, sourceSearch]);

  const visibleTasks = useMemo(() => {
    const query = taskSearch.trim().toLowerCase();
    return TASKS.filter((task) => (
      !(resolvedAgentType === 'novel' && NOVEL_SUBAGENT_TASKS.has(task.key))
      && (
      !query || `${task.label} ${task.desc}`.toLowerCase().includes(query)
      )
    ));
  }, [resolvedAgentType, taskSearch]);

  const updateProtocol = (source: ModelSourceConfig, protocol: ModelSourceConfig['protocol']) => {
    // Switching to ComfyUI means the endpoint is driven by a workflow graph, so
    // the capability follows the protocol instead of being picked separately.
    // Everything derived from the old protocol is dropped with it.
    updateSource(source.id, {
      protocol,
      ...(protocol === 'comfyui' ? { capability: 'video' as const } : {}),
      provider_id: null,
      api_path: null,
      request_type: null,
      reply_type: null,
      response_format: null,
      reference_image_field: null,
      qualities: [],
      quality_map: {},
      supports_n: null,
      model_options: protocol === 'comfyui' ? ['comfyui'] : [],
      test_status: null,
      test_message: null,
    });
    clearSourceTestResults(source.id);
    void saveLatest({ source_patches: [{ id: source.id, protocol }] });
  };

  const setWorkflowDraft = (source: ModelSourceConfig, draft: WorkflowDraft) => {
    setWorkflowDrafts((current) => ({ ...current, [source.id]: draft }));
  };

  const parseWorkflow = (draft: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } => {
    const trimmed = draft.trim();
    if (!trimmed) return { ok: false, error: '工作流不能为空' };
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: '工作流必须是 JSON 对象，例如 {"1": {"class_type": "..."}}' };
      }
      return { ok: true, value: parsed as Record<string, unknown> };
    } catch (parseError) {
      return {
        ok: false,
        error: `JSON 格式错误：${parseError instanceof Error ? parseError.message : '无法解析'}`,
      };
    }
  };

  // Save is explicit rather than on-blur: a half-typed JSON body must never be
  // posted to the server, and the user needs to see the parse error.
  const saveWorkflow = (source: ModelSourceConfig, draftText?: string) => {
    const draft: string | undefined = draftText ?? workflowDrafts[source.id]?.text;
    if (draft === undefined) return;
    const parsed = parseWorkflow(draft);
    if (!parsed.ok) {
      setWorkflowDrafts((current) => ({
        ...current,
        [source.id]: { text: draft, error: parsed.error, dirty: true },
      }));
      return;
    }
    const changed = JSON.stringify(workflowDrafts[source.id]?.saved ?? null) !== JSON.stringify(parsed.value);
    if (!changed) {
      setWorkflowDrafts((current) => ({
        ...current,
        [source.id]: { text: draft, saved: parsed.value, error: null, dirty: false },
      }));
      return;
    }
    const latest = latestConfigRef.current;
    if (!latest) return;
    const nextConfig: ProviderConfigData = {
      ...latest,
      sources: latest.sources.map((item) => (
        item.id === source.id
          ? normalizeSource({ ...item, workflow_json: parsed.value }, 0)
          : item
      )),
    };
    setWorkflowDrafts((current) => ({
      ...current,
      [source.id]: { text: draft, saved: parsed.value, error: null, dirty: false },
    }));
    updateConfig(nextConfig);
    void saveLatest({ source_patches: [{ id: source.id, workflow_json: parsed.value }] });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[240px]">
        <div className="w-5 h-5 border-2 border-[var(--color-spinner-border)] border-t-transparent rounded-[var(--r-full)] animate-spin" />
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[240px] gap-2 text-[var(--color-workspace-muted)]">
        <span className="text-xs">无法加载配置</span>
        <button onClick={() => void fetchConfig()} className="text-xs text-[var(--color-text-primary)] hover:underline cursor-pointer">重试</button>
      </div>
    );
  }

  return (
    <div className="model-config-panel flex h-full min-h-0 flex-col px-4 py-4">
      <div className="flex items-start justify-between gap-3 pb-4">
        <div>
          <h3 className="text-base font-medium text-[var(--color-workspace-secondary)]">模型配置</h3>
          <p className="text-xs mt-1 text-[var(--color-workspace-muted)]">
            {isGlobal
              ? '这里配置的来源和任务模型会作为所有项目的默认配置。'
              : '来源管理 · 模型分配'}
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => void handleReset()}
            disabled={saving}
            className="model-config-panel__reset flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] disabled:opacity-50"
          >
            <RefreshCw size={12} /> 重置
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className={`flex items-center gap-1 px-3 py-1.5 text-xs rounded-[var(--r-sm)] disabled:opacity-50 ${saved ? 'bg-[var(--color-success-hover)] text-[var(--color-on-solid)]' : 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)]'}`}
          >
            <Check size={12} /> {saved ? '已保存' : saving ? '保存中' : '保存'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-3 py-2 mb-3 rounded-[var(--r-sm)] text-xs text-[var(--color-danger)] bg-[var(--color-danger-muted)]">
          <X size={14} /> {error}
        </div>
      )}

      <div className="flex flex-1 min-h-0 gap-3">
        <nav className="model-config-panel__nav w-[148px] shrink-0 rounded-[var(--r-md)] p-2 space-y-1">
          <button
            type="button"
            onClick={() => setSection('sources')}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--r-sm)] text-left text-xs ${section === 'sources' ? 'bg-[var(--color-accent-muted)] text-[var(--color-workspace-secondary)]' : 'text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)]'}`}
          >
            <Layers3 size={14} />
            <span className="flex-1">来源管理</span>
            <span className="text-xs">{config.sources.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('tasks')}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--r-sm)] text-left text-xs ${section === 'tasks' ? 'bg-[var(--color-accent-muted)] text-[var(--color-workspace-secondary)]' : 'text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)]'}`}
          >
            <Settings2 size={14} />
            <span className="flex-1">任务分配</span>
            <ChevronRight size={12} />
          </button>
          <div className="pt-3 px-2 text-xs leading-5 text-[var(--color-workspace-muted)]">
            来源负责连接和模型目录，任务负责决定实际使用哪个模型。
          </div>
        </nav>

        <main className="flex-1 min-w-0 overflow-y-auto pr-1">
          {section === 'sources' ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-medium text-[var(--color-workspace-secondary)]">模型来源</h4>
                  <p className="text-xs mt-1 text-[var(--color-workspace-muted)]">
                    每个 Base URL 独立保存模型 · 支持多来源搜索
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addSource}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--r-sm)] text-xs text-[var(--color-accent-contrast)] bg-[var(--color-accent)]"
                >
                  <Plus size={14} /> 添加来源
                </button>
              </div>
              <div className="ui-search-field px-2.5">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-workspace-muted)]" />
                <input
                  value={sourceSearch}
                  onChange={(event) => setSourceSearch(event.target.value)}
                  placeholder="搜索来源名、Base URL 或已获取的模型"
                  className="model-config-panel__control w-full pl-8 pr-3 py-2 text-xs text-[var(--color-workspace-secondary)] outline-none"
                />
              </div>

              {visibleSources.map((source) => {
                const isMasked = source.api_key === '***';
                return (
                  <section key={source.id} data-source-id={source.id} className="model-config-panel__section rounded-[var(--r-md)] p-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <span className="model-config-panel__section-icon"><Server size={14} /></span>
                      <div className="min-w-0 flex-1">
                        <input
                          value={source.name}
                          onChange={(event) => updateSource(source.id, { name: event.target.value })}
                          onBlur={() => void handleSave()}
                          className="w-full bg-transparent text-xs text-[var(--color-workspace-secondary)] outline-none"
                          aria-label="来源名称"
                        />
                        <div className="text-xs mt-1 text-[var(--color-workspace-muted)]">
                          模型目录 · {source.model_options.length} 个已保存模型
                          {source.updated_at ? ' · 已更新' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSource(source.id)}
                        disabled={config.sources.length <= 1}
                        className="p-1 text-[var(--color-workspace-muted)] hover:text-[var(--color-danger)] disabled:opacity-30"
                        title="删除来源"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <input
                      value={source.base_url || ''}
                      onChange={(event) => updateSource(source.id, { base_url: event.target.value || null, provider_id: null })}
                      onBlur={() => {
                        // Let the user opt into local mode before submitting a
                        // localhost/private endpoint. Otherwise this blur
                        // save races the checkbox and produces a false error.
                        if (!isLocalProviderUrl(source.base_url) || source.local_mode) {
                          void handleSave();
                        }
                      }}
                      placeholder="Base URL，例如 https://api.example.com/v1"
                      className="model-config-panel__control w-full px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] placeholder-[var(--color-workspace-muted)] outline-none"
                    />
                    <p className="text-xs text-[var(--color-workspace-muted)]">
                      API 根地址（非控制台 / 登录页） · 本机 / 内网启用本地 Provider
                    </p>

                    <div>
                      <label
                        className="mb-1 block text-xs text-[var(--color-workspace-muted)]"
                        htmlFor={`source-protocol-${source.id}`}
                      >
                        接入协议
                      </label>
                      <select
                        id={`source-protocol-${source.id}`}
                        value={source.protocol === 'comfyui' ? 'comfyui' : 'openai-compatible'}
                        onChange={(event) => updateProtocol(
                          source,
                          event.target.value === 'comfyui' ? 'comfyui' : 'openai-compatible',
                        )}
                        className="model-config-panel__control w-full px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] outline-none"
                      >
                        <option value="openai-compatible">OpenAI 兼容（/videos 创建并轮询）</option>
                        <option value="comfyui">ComfyUI（提交工作流）</option>
                      </select>
                      {source.protocol === 'comfyui' && (
                        <p className="mt-1 text-xs text-[var(--color-workspace-muted)]">
                          校验失败时请重新选择「ComfyUI（提交工作流）」重试
                        </p>
                      )}
                    </div>

                    {source.protocol === 'comfyui' && (() => {
                      const draft = workflowDrafts[source.id];
                      const text = draft
                        ? draft.text
                        : (source.workflow_json ? JSON.stringify(source.workflow_json, null, 2) : '');
                      const error = draft?.error || null;
                      return (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              className="text-xs text-[var(--color-workspace-muted)]"
                              htmlFor={`source-workflow-${source.id}`}
                            >
                              工作流 JSON
                              {draft?.dirty ? ' · 未保存' : ''}
                            </label>
                            <button
                              type="button"
                              onClick={() => saveWorkflow(source)}
                              disabled={!draft?.dirty}
                              className="shrink-0 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] px-2 py-0.5 text-xs text-[var(--color-workspace-secondary)] disabled:opacity-40"
                            >
                              保存工作流
                            </button>
                          </div>
                          <textarea
                            id={`source-workflow-${source.id}`}
                            value={text}
                            onChange={(event) => {
                              const value = event.target.value;
                              setWorkflowDraft(source, {
                                text: value,
                                saved: draft?.saved,
                                error: null,
                                dirty: value.trim()
                                  !== (source.workflow_json ? JSON.stringify(source.workflow_json, null, 2).trim() : ''),
                              });
                            }}
                            onBlur={(event) => {
                              // Escape hatch for pasted workflows: blur commits a
                              // valid graph without a second click. Pass the value
                              // explicitly — `workflowDrafts` still holds the state
                              // from before this input's onChange in the same batch.
                              // Invalid JSON is kept in the draft and surfaced as an
                              // inline error.
                              const value = event.target.value;
                              if (value.trim() !== (source.workflow_json ? JSON.stringify(source.workflow_json, null, 2).trim() : '')) {
                                saveWorkflow(source, value);
                              }
                            }}
                            spellCheck={false}
                            rows={8}
                            placeholder='{"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sd_xl.safetensors"}}, "2": {"class_type": "CLIPTextEncode", "inputs": {"text": "{{prompt}}", "clip": ["1", 1]}}}'
                            className="model-config-panel__control w-full resize-y px-2.5 py-1.5 font-mono text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] placeholder-[var(--color-workspace-muted)] outline-none"
                          />
                          {error
                            ? <p className="text-xs text-[var(--color-danger)]">{error}</p>
                            : (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs text-[var(--color-workspace-muted)]">
                                  占位符：{WORKFLOW_PLACEHOLDERS.map((item) => item.token).join(' ')}
                                  · 「测试连接」会校验节点是否已安装（不排 GPU 任务）
                                </p>
                                <button
                                  type="button"
                                  data-source-action={`test-${source.id}`}
                                  onClick={() => {
                                    // Validate the graph that was saved, not the
                                    // half-typed draft.
                                    if (workflowDrafts[source.id]?.dirty) saveWorkflow(source);
                                    void testModel(source, COMFYUI_PROBE_MODEL);
                                  }}
                                  disabled={
                                    !source.base_url
                                    || Boolean(testingModel[testResultKey(source, COMFYUI_PROBE_MODEL)])
                                  }
                                  className="flex shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] px-2 py-0.5 text-xs text-[var(--color-canvas-accent)] disabled:opacity-40"
                                >
                                  <PlugZap size={12} />
                                  {testingModel[testResultKey(source, COMFYUI_PROBE_MODEL)] ? '测试中...' : '测试连接'}
                                </button>
                              </div>
                            )}
                        </div>
                      );
                    })()}

                    <div className="relative">
                      <input
                        type={showKeys[source.id] ? 'text' : 'password'}
                        value={isMasked ? '' : (source.api_key || '')}
                        onChange={(event) => updateSource(source.id, {
                          api_key: event.target.value || null,
                          clear_api_key: event.target.value ? false : source.clear_api_key,
                        })}
                        onBlur={() => void handleSave()}
                        placeholder={isMasked ? 'API Key 已配置，可输入新 Key' : 'API Key'}
                        className="model-config-panel__control w-full px-2.5 py-1.5 pr-20 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] placeholder-[var(--color-workspace-muted)] outline-none"
                      />
                      {(isMasked || source.api_key) && (
                        <button
                          type="button"
                          onClick={() => updateSource(source.id, {
                            api_key: null,
                            clear_api_key: true,
                          })}
                          className="absolute right-8 top-1/2 -translate-y-1/2 text-xs text-[var(--color-danger)] hover:underline"
                        >
                          清除
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowKeys((current) => ({ ...current, [source.id]: !current[source.id] }))}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--color-workspace-muted)]"
                      >
                        {showKeys[source.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-[var(--color-workspace-muted)]">
                      <input
                        type="checkbox"
                        id={`source-local-mode-${source.id}`}
                        checked={Boolean(source.local_mode)}
                        onChange={(event) => {
                          const localMode = event.target.checked;
                          const nextConfig: ProviderConfigData = {
                            ...config,
                            sources: config.sources.map((item) => (
                              item.id === source.id
                                ? normalizeSource({ ...item, local_mode: localMode }, 0)
                                : item
                            )),
                          };
                          updateConfig(nextConfig);
                          void persistChangedConfig(nextConfig, {
                            source_patches: [{ id: source.id, local_mode: localMode }],
                          });
                        }}
                      />
                      明确标记为本地 Provider（允许 Ollama/LM Studio 内网地址）
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        data-source-action={`discover-${source.id}`}
                        onClick={() => void discoverSource(source)}
                        disabled={!source.base_url || Boolean(discovering[source.id])}
                        className="model-config-panel__discover flex items-center gap-1.5 text-xs text-[var(--color-canvas-accent)] disabled:opacity-40"
                      >
                        <Search size={14} /> {discovering[source.id] ? '获取中...' : '获取并更新模型列表'}
                      </button>
                      <div className="flex min-w-[240px] flex-1 items-center justify-end gap-1.5">
                        <input
                          value={manualModelInputs[source.id] || ''}
                          onChange={(event) => setManualModelInputs((current) => ({
                            ...current,
                            [source.id]: event.target.value,
                          }))}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              addManualModel(source);
                            }
                          }}
                          placeholder="模型列表不可用时手动输入模型名"
                          className="model-config-panel__control min-w-0 flex-1 px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] placeholder-[var(--color-workspace-muted)] outline-none"
                          aria-label={`${source.name} 手动模型名称`}
                        />
                        <button
                          type="button"
                          onClick={() => addManualModel(source)}
                          disabled={!manualModelInputs[source.id]?.trim()}
                          className="shrink-0 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] px-2.5 py-1.5 text-xs text-[var(--color-workspace-secondary)] disabled:opacity-40"
                        >
                          添加模型
                        </button>
                      </div>
                    </div>

                    {source.model_options.length > 0 && (
                      <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                        {source.model_options.map((model) => {
                          const resultKey = testResultKey(source, model);
                          const result = modelTestResults[resultKey];
                          return (
                          <span key={model} className="group flex max-w-full items-center gap-1 rounded-[var(--r-sm)] bg-[var(--color-workspace-hover)] px-1.5 py-1 text-xs text-[var(--color-workspace-muted)]">
                            <span className="max-w-[220px] truncate">{model}</span>
                            <button
                              type="button"
                              onClick={() => void testModel(source, model)}
                              disabled={Boolean(testingModel[resultKey])}
                              title={result?.message || '测试模型'}
                              aria-label={`测试模型 ${model}`}
                              className="shrink-0 rounded-[var(--r-sm)] p-0.5 text-[var(--color-canvas-accent)] opacity-60 hover:bg-[var(--color-workspace-panel)] hover:opacity-100 disabled:opacity-40"
                            >
                              {testingModel[resultKey] ? (
                                <RefreshCw size={12} className="animate-spin" />
                              ) : result ? (
                                result.valid ? <Check size={12} /> : <X size={12} />) : (
                                <Search size={12} />
                              )}
                            </button>
                          </span>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </section>
          ) : (
            <section className="space-y-3">
              <div>
                <h4 className="text-xs font-medium text-[var(--color-workspace-secondary)]">任务级模型分配</h4>
                <p className="text-xs mt-1 text-[var(--color-workspace-muted)]">
                  搜索会合并所有来源的模型，并显示来源；可多选同一来源的模型，首个为主模型，其余按顺序作为备用模型。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="ui-search-field flex-1 px-2.5">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-workspace-muted)]" />
                  <input
                    value={taskSearch}
                    onChange={(event) => setTaskSearch(event.target.value)}
                    placeholder="搜索任务"
                    className="model-config-panel__control w-full pl-8 pr-3 py-2 text-xs text-[var(--color-workspace-secondary)] outline-none"
                  />
                </div>
              </div>

              {visibleTasks.map((taskMeta) => {
                const task = config.tasks?.[taskMeta.key];
                const selectedCandidates = task?.model_candidates?.length
                  ? task.model_candidates
                  : (task?.selected_models || (task?.model_name ? [task.model_name] : []))
                    .map((model) => ({
                      source_id: task?.source_id || null,
                      model_name: model,
                    }));
                const selectedSourceId = selectedCandidates[0]?.source_id || task?.source_id || '';
                const selectedSource = config.sources.find((source) => source.id === selectedSourceId);
                const sourceFilter = taskSourceFilters[taskMeta.key] || '';
                const modelQuery = (modelQueries[taskMeta.key] || '').trim().toLowerCase();
                const filteredCatalog = sourceModels(config)
                  .filter(({ source, model }) => (
                    (!sourceFilter || source.id === sourceFilter)
                    && (
                      !modelQuery
                      || model.toLowerCase().includes(modelQuery)
                      || source.name.toLowerCase().includes(modelQuery)
                    )
                  ));
                const selectedModels = uniqueModels(
                  selectedCandidates.map((candidate) => candidate.model_name),
                );
                const selectedModel = selectedModels[0] || '';
                const selectedResultKey = selectedSource && selectedModel
                  ? testResultKey(selectedSource, selectedModel)
                  : '';
                const selectedResult = selectedResultKey
                  ? modelTestResults[selectedResultKey]
                  : undefined;
                return (
                  <section key={taskMeta.key} className="model-config-panel__section rounded-[var(--r-md)] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-[var(--color-workspace-secondary)]">{taskMeta.label}</div>
                        <div className="text-xs mt-1 text-[var(--color-workspace-muted)]">{taskMeta.desc}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {selectedSource && selectedModel && (
                          <button
                            type="button"
                            onClick={() => void testModel(selectedSource, selectedModel)}
                            disabled={Boolean(testingModel[selectedResultKey])}
                            title={selectedResult?.message || `测试 ${selectedModel}`}
                            className={`flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs ${
                              selectedResult
                                ? selectedResult.valid
                                  ? 'text-[var(--color-status-success)] hover:bg-[var(--color-success-muted)]'
                                  : 'text-[var(--color-danger)] hover:bg-[var(--color-danger-muted)]'
                                : 'text-[var(--color-canvas-accent)] hover:bg-[var(--color-workspace-hover)]'
                            } disabled:opacity-50`}
                          >
                            {testingModel[selectedResultKey] ? (
                              <RefreshCw size={12} className="animate-spin" />
                            ) : selectedResult ? (
                              selectedResult.valid ? <Check size={12} /> : <X size={12} />) : (
                              <Search size={12} />
                            )}
                            测试
                          </button>
                        )}
                        {task && (
                          <button
                            type="button"
                            onClick={() => resetTask(taskMeta.key)}
                            className="text-xs text-[var(--color-canvas-accent)] hover:underline"
                          >
                            清除任务选择
                          </button>
                        )}
                      </div>
                    </div>
                    {selectedModels.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-xs text-[var(--color-workspace-muted)]">已选模型</span>
                        {selectedCandidates.map((candidate, candidateIndex) => (
                          <span
                            key={`${candidate.source_id || 'default'}:${candidate.model_name}:${candidateIndex}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-[var(--r-sm)] bg-[var(--color-accent-muted)] py-0.5 pl-1.5 pr-0.5 text-xs text-[var(--color-workspace-secondary)]"
                            title={candidate.model_name}
                          >
                            <span className="max-w-[220px] truncate">{candidate.model_name}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextCandidates = selectedCandidates.filter(
                                  (_, index) => index !== candidateIndex,
                                );
                                if (nextCandidates.length === 0) {
                                  resetTask(taskMeta.key);
                                  return;
                                }
                                const nextSelectedModels = uniqueModels(
                                  nextCandidates.map((item) => item.model_name),
                                );
                                updateTask(taskMeta.key, {
                                  source_id: nextCandidates[0]?.source_id || null,
                                  model_name: nextSelectedModels[0] || '',
                                  selected_models: nextSelectedModels,
                                  model_candidates: nextCandidates,
                                });
                              }}
                              className="shrink-0 rounded-[var(--r-sm)] p-0.5 text-[var(--color-workspace-muted)] hover:bg-[var(--color-danger-muted)] hover:text-[var(--color-danger)]"
                              title={`移除 ${candidate.model_name}`}
                              aria-label={`移除已选模型 ${candidate.model_name}`}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-2">
                      <Select
                        value={sourceFilter}
                        onValueChange={(value) => {
                          setTaskSourceFilters((current) => ({
                            ...current,
                            [taskMeta.key]: value,
                          }));
                        }}
                        className="model-config-panel__control w-full px-2.5 py-1.5 text-xs rounded-[var(--r-sm)] text-[var(--color-workspace-secondary)] outline-none"
                        aria-label={`${taskMeta.label}来源筛选`}
                      >
                        <option value="">筛选来源（全部）</option>
                        {config.sources.map((source) => (
                          <option key={source.id} value={source.id}>{source.name}</option>
                        ))}
                      </Select>
                      <div className="ui-search-field model-config-panel__control flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--r-sm)]">
                        <Search size={12} className="shrink-0 text-[var(--color-workspace-muted)]" />
                        <input
                          value={modelQueries[taskMeta.key] ?? ''}
                          onChange={(event) => setModelQueries((current) => ({
                            ...current,
                            [taskMeta.key]: event.target.value,
                          }))}
                          placeholder={selectedModel ? `当前：${selectedModel}，搜索模型` : '搜索模型 ID 或来源'}
                          className="w-full bg-transparent text-xs text-[var(--color-workspace-secondary)] outline-none"
                        />
                      </div>
                    </div>
                    {filteredCatalog.length > 0 ? (
                      <div className="grid grid-cols-1 gap-1 max-h-36 overflow-y-auto">
                        {filteredCatalog.map(({ source, model }) => {
                          const active = selectedCandidates.some((candidate) => (
                            candidate.source_id === source.id
                            && candidate.model_name === model
                          ));
                          return (
                            <button
                              type="button"
                              key={`${source.id}:${model}`}
                              aria-pressed={active}
                              onClick={() => {
                                const nextCandidates = active
                                  ? selectedCandidates.filter((candidate) => !(
                                    candidate.source_id === source.id
                                    && candidate.model_name === model
                                  ))
                                  : [
                                    ...selectedCandidates,
                                    { source_id: source.id, model_name: model },
                                  ];
                                const nextSelectedModels = uniqueModels(
                                  nextCandidates.map((candidate) => candidate.model_name),
                                );
                                if (nextCandidates.length === 0) {
                                  resetTask(taskMeta.key);
                                  return;
                                }
                                updateTask(taskMeta.key, {
                                  source_id: nextCandidates[0]?.source_id || null,
                                  model_name: nextSelectedModels[0] || '',
                                  selected_models: nextSelectedModels,
                                  model_candidates: nextCandidates,
                                });
                              }}
                              className={`flex items-center gap-2 px-2 py-1.5 rounded-[var(--r-sm)] text-left text-xs ${active ? 'bg-[var(--color-accent-muted)] text-[var(--color-workspace-secondary)]' : 'text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)]'}`}
                            >
                              <span className="truncate flex-1">{model}</span>
                              <span className="max-w-[120px] truncate text-xs opacity-70">{source.name}</span>
                              {active && <Check size={12} className="shrink-0 text-[var(--color-canvas-accent)]" />}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 py-2 text-xs text-[var(--color-workspace-muted)]">
                        <Server size={12} /> 暂无模型 · 去来源管理获取
                      </div>
                    )}
                  </section>
                );
              })}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
