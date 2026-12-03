import api, { buildApiUrl } from '../../api/client';
import type {
  ModelSourceConfig,
  ModelSlotConfig,
  ProviderConfigData,
  ProviderSlotKey,
  ProviderTaskKey,
} from '../../types';

// ============================================================
// Admin API Response 包装
// ============================================================

export interface AdminResponse<T> {
  ok: boolean;
  data: T;
  error?: string;
}

export interface PageData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages?: number;
}

// ============================================================
// Types
// ============================================================

export interface AdminUser {
  id: string;
  email: string;
  nickname?: string;
  role: 'user' | 'admin' | 'superadmin';
  status: 'active' | 'disabled' | 'banned';
  credits?: number;
  subscriptionTier?: string;
  avatarUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AdminProject {
  id: string;
  title: string;
  owner?: { userId: string; nickname: string; email: string };
  ownerId?: string;
  status: string;
  visibilityStatus?: 'public' | 'unpublished' | 'blocked';
  visibilityReason?: string;
  visibilityUpdatedAt?: number;
  visibilityUpdatedBy?: string;
  chapterCount?: number;
  shotCount?: number;
  createdAt: number;
  updatedAt: number;
  chapters?: ChapterInfo[];
}

export interface ChapterInfo {
  id: string;
  index: number;
  title: string;
  shotCount?: number;
}

export interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  totalProjects: number;
  totalShots?: number;
  totalChats?: number;
  weeklyNewUsers?: number;
  projectsCreatedToday?: number;
  creditsUsedToday?: number;
  creditsUsedThisWeek?: number;
  dau?: number;
  wau?: number;
  mau?: number;
}

export interface InviteCode {
  id: string;
  code: string;
  createdAt: number;
  expiresAt: number;
  usedBy?: string;
  usedAt?: number;
  status: 'active' | 'used' | 'expired';
}

export interface AuditLogItem {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt: number;
}

export interface ReviewItemData {
  id: string;
  itemType: string;
  itemId: string;
  projectId: string;
  userId: string;
  status: 'pending' | 'approved' | 'rejected' | 'flagged';
  reviewerId?: string;
  reviewNote?: string;
  imageUrl?: string;
  itemName?: string;
  createdAt: number;
  reviewedAt?: number;
  uploader?: { id: string; nickname: string; email: string };
}

export interface AdminSettings {
  default_text_model: string;
  default_image_model: string;
  default_video_model: string;
  default_agent_model: string;
  registration_mode: 'open' | 'invite' | 'closed';
  max_upload_size_mb: number;
  [key: string]: unknown;
}

export interface CreditTransaction {
  id: string;
  userId: string;
  amount: number;
  balance: number;
  reason: string;
  adminId?: string;
  user?: { id: string; email: string; nickname?: string };
  admin?: { id: string; email: string };
  createdAt: number;
}

export interface AiPricingRule {
  operation: string;
  name: string;
  category: 'text' | 'image' | 'video' | 'audio' | 'workflow';
  unit: 'request' | 'image' | 'chapter' | 'segment' | 'second';
  costPerUnit: number;
  enabled: boolean;
  description: string;
  updatedAt?: string | number;
  updatedBy?: string;
}

export interface AiModelPricing {
  modelKey: string;
  provider: string;
  modelName: string;
  inputPricePerMillion: number;
  outputPricePerMillion: number;
  creditRate: number;
  enabled: boolean;
  allowEstimate: boolean;
  description: string;
  updatedAt?: string | number;
  updatedBy?: string;
}

export type AdminModelConfig = ProviderConfigData;
export type AdminModelSource = ModelSourceConfig;
export type AdminModelSlot = ModelSlotConfig;
export type AdminModelTaskKey = ProviderTaskKey;

export interface AdminModelDiscoveryRequest {
  base_url: string;
  api_key?: string | null;
  provider_id?: string | null;
  source_id?: string | null;
  api_path?: string | null;
  request_type?: string | null;
  reply_type?: string | null;
  capability?: string;
  protocol?: string;
  local_mode?: boolean;
  manual_model?: boolean;
  response_format?: string | null;
  reference_image_field?: string | null;
  supports_n?: boolean | null;
}

export interface AdminModelDiscoveryResult {
  models: string[];
  provider_id?: string | null;
  source_id?: string | null;
  base_url: string;
  catalog_fingerprint?: string;
}

export interface AdminModelTestResult {
  valid: boolean;
  model_name: string;
  message: string;
  latency_ms?: number;
}

export interface AdminModelConfigHistoryItem {
  id: string;
  agentType: 'comic' | 'novel';
  updatedBy?: string | null;
  createdAt: string | number;
  before: {
    sourceCount: number;
    enabledSourceCount: number;
    modelCount: number;
    taskCount: number;
    snapshotFingerprint: string;
  };
  after: {
    sourceCount: number;
    enabledSourceCount: number;
    modelCount: number;
    taskCount: number;
    snapshotFingerprint: string;
  };
}
// ============================================================
// API 函数
// ============================================================

// 所有 admin API 请求都通过 api.get/post/patch/del 方法发送
// 这些方法（在 client.ts 中）会自动添加 Authorization header
// 但注意：admin 登录使用的是 adminToken，不是主应用的 auth_token
// 所以需要确保 api 实例的 token 被正确设置

/**
 * 确保 admin API 请求使用正确的 token。
 * 如果当前 api 实例的 token 不是 adminToken，则临时覆盖。
 * 这是因为 admin 登录存储的是 adminToken，而主应用 api 实例读取的是 auth_token。
 */
function ensureAdminToken(): string | null {
  const adminToken = localStorage.getItem('adminToken');
  if (adminToken && api.getToken() !== adminToken) {
    // Keep the admin session out of the main app's auth storage.
    api.setRuntimeToken(adminToken, 'admin');
  }
  return adminToken;
}

// 核心：所有 admin API 都通过 api.get/post/patch/del 方法
// 这些方法已经是 { ok, data, error } 格式，无需额外包装

// -- Users -- //

export async function adminSearchUsers(
  q: string,
  page = 1,
  limit = 20,
): Promise<AdminResponse<PageData<{ id: string; email: string; nickname?: string; credits?: number }>>> {
  ensureAdminToken();
  const params = new URLSearchParams({ q, page: String(page), limit: String(limit) });
  return api.get(`/comic/v2/admin/users/search?${params}`);
}

export async function adminListUsers(
  search?: string,
  role?: string,
  status?: string,
  page = 1,
  limit = 20,
): Promise<AdminResponse<PageData<AdminUser>>> {
  ensureAdminToken();
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search) q.set('search', search);
  if (role) q.set('role', role);
  if (status) q.set('status', status);
  return api.get(`/comic/v2/admin/users?${q}`);
}

export async function adminGetUser(
  uid: string,
): Promise<AdminResponse<AdminUser>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/users/${uid}`);
}

export async function adminUpdateUser(
  uid: string,
  data: Record<string, unknown>,
): Promise<AdminResponse<AdminUser>> {
  ensureAdminToken();
  return api.patch(`/comic/v2/admin/users/${uid}`, data);
}

export async function adminBatchDeleteUsers(
  ids: string[],
): Promise<AdminResponse<{ deleted: number }>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/users/batch-delete', { ids });
}

// -- Projects -- //

export async function adminListProjects(
  search?: string,
  page = 1,
  limit = 20,
  status?: string,
  visibilityStatus?: string,
): Promise<AdminResponse<PageData<AdminProject>>> {
  ensureAdminToken();
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search) q.set('search', search);
  if (status) q.set('status', status);
  if (visibilityStatus) q.set('visibilityStatus', visibilityStatus);
  return api.get(`/comic/v2/admin/projects?${q}`);
}

export async function adminListUserProjects(
  uid: string,
  page = 1,
  limit = 20,
): Promise<AdminResponse<PageData<AdminProject>>> {
  ensureAdminToken();
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  return api.get(`/comic/v2/admin/users/${uid}/projects?${q}`);
}

export async function adminGetProject(
  id: string,
): Promise<AdminResponse<AdminProject>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/projects/${id}`);
}

export async function adminDeleteProject(
  id: string,
): Promise<AdminResponse<{ ok: boolean }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/projects/${id}`);
}

export async function adminUpdateProjectVisibility(
  id: string,
  data: { status: 'public' | 'unpublished' | 'blocked'; reason?: string },
): Promise<AdminResponse<{
  ok: boolean;
  changed: boolean;
  visibilityStatus: 'public' | 'unpublished' | 'blocked';
  visibilityReason?: string;
  visibilityUpdatedAt?: number;
  visibilityUpdatedBy?: string;
}>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/projects/${id}/visibility`, data);
}

// -- Stats -- //

export const EXPORT_URLS = {
  users: '/comic/v2/admin/export/users',
  projects: '/comic/v2/admin/export/projects',
  auditLogs: '/comic/v2/admin/export/audit-logs',
};

/**
 * 导出 CSV。返回 Promise 以便调用方展示成功/失败反馈，
 * 并支持附加查询参数（对齐列表页当前筛选）。
 */
export async function adminExportCSV(
  type: keyof typeof EXPORT_URLS,
  params?: Record<string, string | undefined>,
): Promise<{ ok: boolean; error?: string }> {
  const token = localStorage.getItem('adminToken') || api.getToken() || '';
  const query = new URLSearchParams();
  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value) query.set(key, value);
  });
  const base = buildApiUrl(EXPORT_URLS[type]);
  const url = query.toString() ? `${base}?${query}` : base;
  const filename = `${type}-${new Date().toISOString().slice(0, 10)}.csv`;

  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return { ok: false, error: `导出失败（${res.status}）` };
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '导出失败' };
  }
}

export async function adminGetStats(): Promise<AdminResponse<AdminStats>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/stats');
}

// -- 单个用户删除 / 审核批量操作 -- //

/** 软删除单个用户（后端保留审计与账单历史） */
export async function adminDeleteUser(uid: string): Promise<AdminResponse<{ ok: boolean }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/users/${uid}`);
}

/** 批量通过审核项 */
export async function adminBatchApproveReviewItems(
  ids: string[],
): Promise<AdminResponse<{ approved: number }>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/review/items/batch-approve', { ids });
}

// -- Invite Codes -- //

export async function adminGenerateInviteCodes(
  count: number,
): Promise<AdminResponse<InviteCode[]>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/invite-codes', { count });
}

export async function adminListInviteCodes(
  status?: string,
  page = 1,
  limit = 20,
): Promise<AdminResponse<PageData<InviteCode>>> {
  ensureAdminToken();
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) q.set('status', status);
  return api.get(`/comic/v2/admin/invite-codes?${q}`);
}

// -- Audit Logs -- //

export async function adminGetAuditLogs(
  params?: {
    action?: string;
    targetType?: string;
    targetId?: string;
    adminId?: string;
    startDate?: number;
    endDate?: number;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<AuditLogItem>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.action) q.set('action', params.action);
  if (params?.targetType) q.set('targetType', params.targetType);
  if (params?.targetId) q.set('targetId', params.targetId);
  if (params?.adminId) q.set('adminId', params.adminId);
  if (params?.startDate != null) q.set('startDate', String(params.startDate));
  if (params?.endDate != null) q.set('endDate', String(params.endDate));
  if (params?.search) q.set('search', params.search);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/audit-logs?${q}`);
}

// -- Content Review -- //

export async function adminListReviewItems(
  params?: {
    status?: string;
    itemType?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<ReviewItemData>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.itemType) q.set('itemType', params.itemType);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/review/items?${q}`);
}

export async function adminReviewItem(
  id: string,
  data: { status: string; note?: string },
): Promise<AdminResponse<ReviewItemData>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/review/items/${id}/review`, data);
}

// -- Settings -- //

export async function adminGetSettings(): Promise<AdminResponse<AdminSettings>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/settings');
}

export async function adminUpdateSettings(
  data: Partial<AdminSettings>,
): Promise<AdminResponse<AdminSettings>> {
  ensureAdminToken();
  return api.patch('/comic/v2/admin/settings', data);
}

export interface AdminPromptDefinition {
  key: string;
  label: string;
  category: string;
  description: string;
  default_text: string;
  current_text: string;
  override_text: string;
  has_override: boolean;
  runtime_kind: 'primary' | 'child';
  override_mode?: 'append' | 'replace';
}

export interface AdminPromptsResponse {
  items: AdminPromptDefinition[];
  override_count: number;
}

export async function adminGetPrompts(): Promise<AdminResponse<AdminPromptsResponse>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/settings/prompts');
}

export async function adminUpdatePrompts(
  prompts: Record<string, string>,
  modes?: Record<string, 'append' | 'replace'>,
): Promise<AdminResponse<AdminPromptsResponse & { updated: string[] }>> {
  ensureAdminToken();
  return api.patch('/comic/v2/admin/settings/prompts', { prompts, modes });
}

export interface AdminPromptDraftRequest {
  target: 'prompt' | 'skill';
  prompt_key?: string;
  requirement: string;
  current_text?: string;
  model_task?: string;
  model_name?: string;
  source_id?: string;
  skill_domain?: 'novel' | 'comic' | 'shared';
  coverage?: 'focused' | 'full';
  prompt_keys?: string[];
}

export interface AdminPromptDraft {
  target: 'prompt' | 'skill';
  prompt_key: string;
  draft: string;
  model_task?: string;
  model_name?: string;
  source_id?: string | null;
  coverage?: {
    requested_keys: string[];
    covered_keys: string[];
    missing_keys: string[];
    missing_sections: string[];
  };
}

export async function adminGeneratePromptDrafts(
  items: AdminPromptDraftRequest[],
): Promise<AdminResponse<{ items: AdminPromptDraft[] }>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/settings/prompts/generate', { items });
}

export interface AdminPromptTestRequest {
  target: 'prompt' | 'skill';
  prompt_key?: string;
  prompt_text?: string;
  skill_markdown?: string;
  input_text: string;
  model_task?: string;
  model_name?: string;
  source_id?: string;
  skill_domain?: 'novel' | 'comic' | 'shared';
  variables?: Record<string, string>;
}

export interface AdminPromptTestResult {
  output: string;
  model_task: string;
  model_name: string;
  source_id?: string | null;
  latency_ms: number;
  target: 'prompt' | 'skill';
  compile?: { name?: string; domain?: string; prompt_key?: string; prompt_keys?: string[] };
  system_prompt: string;
  user_prompt: string;
}

export async function adminTestPrompt(
  request: AdminPromptTestRequest,
): Promise<AdminResponse<AdminPromptTestResult>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/settings/prompts/test', request);
}

// -- Platform model center -- //

const ADMIN_MODEL_CONFIG_PATH = '/comic/v2/admin/model-config';

function withAgentType(path: string, agentType: 'comic' | 'novel'): string {
  return `${path}?agent_type=${encodeURIComponent(agentType)}`;
}

export async function adminGetModelConfig(
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelConfig>> {
  ensureAdminToken();
  return api.get(withAgentType(ADMIN_MODEL_CONFIG_PATH, agentType));
}

export async function adminUpdateModelConfig(
  data: {
    sources?: AdminModelSource[];
    source_patches?: AdminModelSource[];
    default_models?: Partial<Record<ProviderSlotKey, AdminModelSlot>>;
    tasks?: Partial<Record<AdminModelTaskKey, AdminModelSlot>>;
    clear_tasks?: AdminModelTaskKey[];
  },
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelConfig>> {
  ensureAdminToken();
  return api.put(withAgentType(ADMIN_MODEL_CONFIG_PATH, agentType), data);
}

export async function adminResetModelConfig(
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelConfig>> {
  ensureAdminToken();
  return api.del(withAgentType(ADMIN_MODEL_CONFIG_PATH, agentType));
}

export async function adminListProviderPresets(): Promise<AdminResponse<Array<{
  id: string;
  name: string;
  base_url: string;
}>>> {
  ensureAdminToken();
  return api.get('/comic/v2/provider-config/presets');
}

export async function adminDiscoverModelConfig(
  data: AdminModelDiscoveryRequest,
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelDiscoveryResult>> {
  ensureAdminToken();
  return api.post(
    withAgentType(`${ADMIN_MODEL_CONFIG_PATH}/discover-models`, agentType),
    data,
  );
}

export async function adminTestModelConfig(
  data: AdminModelDiscoveryRequest & { model_name: string },
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelTestResult>> {
  ensureAdminToken();
  return api.post(
    withAgentType(`${ADMIN_MODEL_CONFIG_PATH}/test-model`, agentType),
    data,
  );
}

export async function adminGetModelConfigHistory(
  agentType: 'comic' | 'novel' = 'comic',
  page = 1,
  limit = 20,
): Promise<AdminResponse<PageData<AdminModelConfigHistoryItem>>> {
  ensureAdminToken();
  const q = new URLSearchParams({
    agent_type: agentType,
    page: String(page),
    limit: String(limit),
  });
  return api.get(`${ADMIN_MODEL_CONFIG_PATH}/history?${q}`);
}

export async function adminRollbackModelConfig(
  historyId: string,
  agentType: 'comic' | 'novel' = 'comic',
): Promise<AdminResponse<AdminModelConfig>> {
  ensureAdminToken();
  return api.post(
    `${ADMIN_MODEL_CONFIG_PATH}/history/${encodeURIComponent(historyId)}/rollback?agent_type=${encodeURIComponent(agentType)}`,
    {},
  );
}

// ============================================================
// Settings History
// ============================================================

export interface SettingHistoryItem {
  id: string;
  key: string;
  oldValue: string;
  newValue: string;
  updatedBy: string;
  createdAt: number;
}

export async function adminGetSettingsHistory(
  params?: { key?: string; page?: number; limit?: number },
): Promise<AdminResponse<PageData<SettingHistoryItem>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.key) q.set('key', params.key);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/settings/history?${q}`);
}

export async function adminRollbackSetting(
  historyId: string,
): Promise<AdminResponse<{ ok: boolean; key: string; value: string; settings: Record<string, string> }>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/settings/history/${historyId}/rollback`);
}

// -- Credits -- //

/** 积分聚合统计：今日 / 本周 / 本月 / 全量 */
export interface CreditSummaryBucket {
  totalIn?: number;
  totalOut?: number;
  netChange?: number;
  transactionCount?: number;
  activeUsers?: number;
}

export interface CreditSummary {
  today: CreditSummaryBucket;
  thisWeek: CreditSummaryBucket;
  thisMonth: CreditSummaryBucket;
  allTime: CreditSummaryBucket;
}

export async function adminGetCreditSummary(): Promise<AdminResponse<CreditSummary>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/credits/summary');
}

export async function adminGetCreditTransactions(
  params?: {
    reason?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<CreditTransaction>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.reason) q.set('reason', params.reason);
  if (params?.search) q.set('search', params.search);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/credits/transactions?${q}`);
}

export async function adminAdjustCredits(
  userId: string,
  amount: number,
  reason: string,
): Promise<AdminResponse<CreditTransaction>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/credits/adjust', { userId, amount, reason });
}

export async function adminGetAiPricing(): Promise<AdminResponse<AiPricingRule[]>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/credits/pricing');
}

export async function adminUpdateAiPricing(
  operation: string,
  data: Partial<Pick<AiPricingRule, 'name' | 'category' | 'unit' | 'costPerUnit' | 'enabled' | 'description'>>,
): Promise<AdminResponse<AiPricingRule>> {
  ensureAdminToken();
  return api.patch(`/comic/v2/admin/credits/pricing/${encodeURIComponent(operation)}`, data);
}

export async function adminGetAiModelPricing(): Promise<AdminResponse<AiModelPricing[]>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/credits/pricing/models');
}

export async function adminUpdateAiModelPricing(
  modelKey: string,
  data: Omit<AiModelPricing, 'modelKey' | 'updatedAt' | 'updatedBy'>,
): Promise<AdminResponse<AiModelPricing>> {
  ensureAdminToken();
  return api.put(`/comic/v2/admin/credits/pricing/models/${encodeURIComponent(modelKey)}`, data);
}

// ============================================================
// Types for Feedback
// ============================================================

export interface UserFeedback {
  id: string;
  userId: string;
  type: string;
  title: string;
  content: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  adminReply?: string;
  adminId?: string;
  user?: { email: string; nickname?: string };
  admin?: { email: string };
  createdAt: number;
  updatedAt?: number;
}

// ============================================================
// Types for Announcements
// ============================================================

export interface AnnouncementData {
  id: string;
  title: string;
  content: string;
  type: 'info' | 'warning' | 'update' | 'maintenance';
  status: 'draft' | 'published';
  priority: number;
  createdBy?: string;
  publishedAt?: number;
  createdAt: number;
  updatedAt: number;
  expiresAt?: number;
  creator?: { nickname: string };
}

// -- Feedback -- //

export async function adminListFeedback(
  params?: {
    status?: string;
    type?: string;
    userId?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<UserFeedback>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.type) q.set('type', params.type);
  if (params?.userId) q.set('userId', params.userId);
  if (params?.search) q.set('search', params.search);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/feedback?${q}`);
}

export async function adminGetFeedback(
  id: string,
): Promise<AdminResponse<UserFeedback>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/feedback/${id}`);
}

export async function adminReplyFeedback(
  id: string,
  reply: string,
  status?: string,
): Promise<AdminResponse<UserFeedback>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/feedback/${id}/reply`, { reply, status });
}

// -- Announcements -- //

export async function adminListAnnouncements(
  params?: {
    status?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<AnnouncementData>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/announcements?${q}`);
}

export async function adminCreateAnnouncement(
  data: Partial<AnnouncementData>,
): Promise<AdminResponse<AnnouncementData>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/announcements', data);
}

export async function adminUpdateAnnouncement(
  id: string,
  data: Partial<AnnouncementData>,
): Promise<AdminResponse<AnnouncementData>> {
  ensureAdminToken();
  return api.patch(`/comic/v2/admin/announcements/${id}`, data);
}

export async function adminDeleteAnnouncement(
  id: string,
): Promise<AdminResponse<{ deleted: boolean }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/announcements/${id}`);
}

export async function adminPublishAnnouncement(
  id: string,
): Promise<AdminResponse<AnnouncementData>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/announcements/${id}/publish`);
}

// ============================================================
// Monitor
// ============================================================

export interface MonitorStats {
  totalCallsToday: number;
  successRate: number;
  avgLatencyMs: number;
  source?: string;
  last24h?: MonitorWindow;
  last7d?: MonitorWindow;
}

export interface MonitorWindow {
  totalCalls: number;
  errorCalls: number;
  rejectedCalls?: number;
  successCalls?: number;
  inFlightCalls?: number;
  requestedUnits?: number;
  chargedCredits?: number;
  refundedCredits?: number;
  avgDurationMs: number;
  successRate?: number;
  failureReasons?: Array<{ code: string; count: number }>;
  topUsers?: Array<{ userId: string; attempts: number; failures: number; units: number }>;
}

export interface MonitorLog {
  id: string;
  timestamp: string;
  model: string;
  provider: string;
  duration_ms: number;
  status: 'success' | 'error';
  tokens_in?: number;
  tokens_out?: number;
  error?: string;
  operation?: string;
  modality?: string;
  usageStatus?: string;
  failureCode?: string;
  userId?: string;
  projectId?: string;
  requestedUnits?: number;
  chargedCredits?: number;
  refundedCredits?: number;
}

interface BackendMonitorStats {
  source?: string;
  totalCallsToday?: number;
  successRate?: number;
  avgLatencyMs?: number;
  last24h?: {
    totalCalls?: number;
    errorCalls?: number;
    avgDurationMs?: number;
    rejectedCalls?: number;
    successCalls?: number;
    inFlightCalls?: number;
    requestedUnits?: number;
    chargedCredits?: number;
    refundedCredits?: number;
    successRate?: number;
    failureReasons?: Array<{ code: string; count: number }>;
    topUsers?: Array<{ userId: string; attempts: number; failures: number; units: number }>;
  };
  last7d?: BackendMonitorStats['last24h'];
}

interface BackendMonitorLog {
  id: string;
  model: string;
  provider: string;
  durationMs?: number;
  status: 'success' | 'error';
  tokensIn?: number;
  tokensOut?: number;
  errorMessage?: string;
  createdAt: string | number;
  operation?: string;
  modality?: string;
  usageStatus?: string;
  failureCode?: string;
  userId?: string;
  projectId?: string;
  requestedUnits?: number;
  chargedCredits?: number;
  refundedCredits?: number;
}

export async function adminMonitorStats(): Promise<AdminResponse<MonitorStats>> {
  ensureAdminToken();
  const res = await api.get<BackendMonitorStats>('/comic/v2/admin/monitor/stats');
  if (!res.ok || !res.data) return res as AdminResponse<MonitorStats>;

  const summary = res.data.last24h || {};
  const totalCalls = summary.totalCalls || 0;
  const errorCalls = summary.errorCalls || 0;
  return {
    ...res,
    data: {
      totalCallsToday: res.data.totalCallsToday ?? totalCalls,
      successRate: res.data.successRate ?? (
        totalCalls ? (totalCalls - errorCalls) / totalCalls : 0
      ),
      avgLatencyMs: res.data.avgLatencyMs ?? summary.avgDurationMs ?? 0,
      source: res.data.source,
      last24h: summary as MonitorWindow,
      last7d: res.data.last7d as MonitorWindow | undefined,
    },
  };
}

export async function adminMonitorLogs(
  params?: { model?: string; status?: string; page?: number; limit?: number },
): Promise<AdminResponse<PageData<MonitorLog>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.model) q.set('model', params.model);
  if (params?.status) q.set('status', params.status);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  const res = await api.get<PageData<BackendMonitorLog>>(`/comic/v2/admin/monitor/logs?${q}`);
  if (!res.ok || !res.data) {
    return {
      ok: res.ok,
      data: null as unknown as PageData<MonitorLog>,
      error: res.error,
    };
  }
  return {
    ...res,
    data: {
      ...res.data,
      items: res.data.items.map((item) => ({
        id: item.id,
        timestamp: String(item.createdAt),
        model: item.model,
        provider: item.provider,
        duration_ms: item.durationMs || 0,
        status: item.status,
        tokens_in: item.tokensIn,
        tokens_out: item.tokensOut,
        error: item.errorMessage,
        operation: item.operation,
        modality: item.modality,
        usageStatus: item.usageStatus,
        failureCode: item.failureCode,
        userId: item.userId,
        projectId: item.projectId,
        requestedUnits: item.requestedUnits,
        chargedCredits: item.chargedCredits,
        refundedCredits: item.refundedCredits,
      })),
    },
  };
}

// ============================================================
// Storage
// ============================================================

export interface StorageStats {
  totalSize: number;
  byType: Record<string, number>;
  topUsers: { userId: string; email?: string; nickname?: string; size: number }[];
}

export interface StorageRecord {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  mimeType?: string;
  userId: string;
  projectId?: string;
  user?: { id: string; email: string; nickname?: string };
  project?: { id: string; title: string };
  storagePath?: string;
  createdAt: number;
}

export async function adminGetStorageStats(): Promise<AdminResponse<StorageStats>> {
  ensureAdminToken();
  const res = await api.get<{
    totalSize: number;
    byType: Record<string, number>;
    topUsers: { userId: string; totalSize?: number; size?: number; email?: string; nickname?: string }[];
  }>('/comic/v2/admin/storage/stats');
  if (!res.ok || !res.data) return res as AdminResponse<StorageStats>;
  return {
    ...res,
    data: {
      totalSize: res.data.totalSize,
      byType: res.data.byType,
      topUsers: res.data.topUsers.map((user) => ({
        userId: user.userId,
        email: user.email,
        nickname: user.nickname,
        size: user.size ?? user.totalSize ?? 0,
      })),
    },
  };
}

export async function adminListStorageRecords(
  params?: { type?: string; page?: number; limit?: number },
): Promise<AdminResponse<PageData<StorageRecord>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.type) q.set('type', params.type);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/storage/records?${q}`);
}

export async function adminDeleteStorageRecord(
  recordId: string,
): Promise<AdminResponse<{ ok: boolean; fileRemoved: boolean }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/storage/records/${encodeURIComponent(recordId)}`);
}

/** 清理账本中本地文件已丢失的孤儿记录（dryRun 时只探测不删除）。 */
export async function adminCleanupStorageRecords(
  data?: { dryRun?: boolean; limit?: number },
): Promise<AdminResponse<{
  dryRun: boolean;
  checked: number;
  staleCount: number;
  removedCount: number;
  skippedNonLocal: number;
  staleIds: string[];
}>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/storage/cleanup', {
    dryRun: data?.dryRun ?? true,
    limit: data?.limit ?? 500,
  });
}

// ============================================================
// Storage Quotas
// ============================================================

export interface StorageQuota {
  userId: string;
  quotaGB: number;
  userEmail: string;
  userNickname: string;
  updatedAt: number;
}

export async function adminListStorageQuotas(
  params?: { page?: number; limit?: number },
): Promise<AdminResponse<PageData<StorageQuota>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/storage/quota?${q}`);
}

export async function adminSetStorageQuota(
  userId: string,
  quotaGB: number,
): Promise<AdminResponse<{ ok: boolean; userId: string; quotaGB: number }>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/storage/quota', { userId, quotaGB });
}

export interface PhysicalStorageFile {
  url: string;
  namespace: string;
  fileName: string;
  fileSize: number;
  modifiedAt?: number | null;
}

export async function adminCleanupPhysicalFiles(
  data?: { dryRun?: boolean; minAgeHours?: number; limit?: number },
): Promise<AdminResponse<{
  dryRun: boolean;
  candidateCount: number;
  removedCount: number;
  files: PhysicalStorageFile[];
  removedUrls: string[];
}>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/storage/physical-files/cleanup', {
    dryRun: data?.dryRun ?? true,
    minAgeHours: data?.minAgeHours ?? 24,
    limit: data?.limit ?? 500,
  });
}

// ============================================================
// Notifications
// ============================================================

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  content: string;
  link?: string;
  isRead: boolean;
  createdAt: number;
}

export async function adminListNotifications(
  params?: { page?: number; limit?: number },
): Promise<AdminResponse<PageData<NotificationItem>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/notifications?${q}`);
}

export async function adminGetUnreadCount(): Promise<AdminResponse<{ count: number }>> {
  ensureAdminToken();
  return api.get('/comic/v2/notifications/unread-count');
}

export async function adminMarkNotificationRead(
  id: string,
): Promise<AdminResponse<{ ok: boolean }>> {
  ensureAdminToken();
  return api.patch(`/comic/v2/notifications/${id}/read`);
}

export async function adminMarkAllNotificationsRead(): Promise<AdminResponse<{ ok: boolean }>> {
  ensureAdminToken();
  return api.patch('/comic/v2/notifications/read-all');
}

// ============================================================
// Skill 管理
// ============================================================

export interface AdminSkill {
  id: string;
  name: string;
  description?: string;
  user_guide?: string;
  content_markdown?: string;
  prompt_overrides: Record<string, string>;
  is_builtin: boolean;
  is_public: boolean;
  category: string;
  domain?: 'novel' | 'comic' | 'shared';
  forked_from?: string;
  user_id?: string;
  created_at: string;
  updated_at: string;
}

export interface AdminSkillOverride {
  key: string;
  description: string;
  category: string;
  category_label: string;
  has_override: boolean;
  override_text: string;
  default_text: string;
  default_length: number;
  override_length: number;
}

export interface AdminSkillPreview {
  skill: AdminSkill;
  overrides: AdminSkillOverride[];
}

export async function adminListSkills(
  params?: {
    search?: string;
    category?: string;
    is_builtin?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminResponse<PageData<AdminSkill>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.search) q.set('search', params.search);
  if (params?.category) q.set('category', params.category);
  if (params?.is_builtin) q.set('is_builtin', params.is_builtin);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/skills?${q}`);
}

export async function adminGetSkill(
  skillId: string,
): Promise<AdminResponse<AdminSkill>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/skills/${skillId}`);
}

export async function adminGetSkillPreview(
  skillId: string,
): Promise<AdminResponse<AdminSkillPreview>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/skills/${skillId}/preview`);
}

// ============================================================
// Skill CRUD (管理员)
// ============================================================

export interface CreateSkillData {
  name: string;
  description?: string;
  user_guide?: string;
  content_markdown?: string;
  prompt_overrides?: Record<string, string>;
  category?: string;
  domain?: 'novel' | 'comic' | 'shared';
  is_public?: boolean;
}

export async function adminCreateSkill(
  data: CreateSkillData,
): Promise<AdminResponse<AdminSkill>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/skills', data);
}

export async function adminUpdateSkill(
  skillId: string,
  data: Partial<CreateSkillData>,
): Promise<AdminResponse<AdminSkill>> {
  ensureAdminToken();
  return api.patch(`/comic/v2/admin/skills/${skillId}`, data);
}

export async function adminDeleteSkill(
  skillId: string,
): Promise<AdminResponse<{ ok: boolean }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/skills/${skillId}`);
}

// ============================================================
// Admin Management
// ============================================================

export interface AdminUserBrief {
  id: string;
  email: string;
  nickname?: string;
  role: 'admin' | 'superadmin';
  status: string;
  createdAt: number;
}

export async function adminListAdmins(): Promise<AdminResponse<AdminUserBrief[]>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/admins');
}

export async function adminAddAdmin(uid: string): Promise<AdminResponse<{ ok: boolean; email: string; role: string }>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/admins?uid=${uid}`);
}

export async function adminRemoveAdmin(uid: string): Promise<AdminResponse<{ ok: boolean; email: string }>> {
  ensureAdminToken();
  return api.del(`/comic/v2/admin/admins/${uid}`);
}

// ============================================================
// System Health
// ============================================================

export interface SystemHealth {
  status: string;
  timestamp: number;
  checks: {
    database: { status: string; message: string };
  };
  aiCalls5m: {
    total: number;
    errors: number;
    errorRate: number;
  };
  recentErrors: Array<{
    id: string;
    model: string;
    error: string;
    createdAt: number;
  }>;
}

export interface SystemInfo {
  appName: string;
  version: string;
  environment: string;
  serverTime: string;
  models: {
    text: { provider: string; model: string };
    image: { provider: string; model: string };
    video: { provider: string; model: string };
    agent: { provider: string; model: string };
  };
}

export async function adminGetSystemHealth(): Promise<AdminResponse<SystemHealth>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/system/health');
}

export async function adminGetSystemInfo(): Promise<AdminResponse<SystemInfo>> {
  ensureAdminToken();
  return api.get('/comic/v2/admin/system/info');
}

// ============================================================
// Notification Dispatch
// ============================================================

export interface SendNotificationData {
  userIds?: string[];
  type: string;
  title: string;
  content?: string;
  link?: string;
}

export interface SentNotification {
  id: string;
  adminId?: string;
  adminEmail: string;
  type: string;
  title: string;
  content?: string;
  audience?: string;
  targetCount?: number;
  sentCount: number;
  failedCount?: number;
  status?: string;
  errorMessage?: string;
  createdAt: number;
  completedAt?: number;
}

export async function adminSendNotification(
  data: SendNotificationData,
): Promise<AdminResponse<{
  ok: boolean;
  batchId: string;
  status: string;
  targetCount: number;
  sentCount: number;
  failedCount: number;
}>> {
  ensureAdminToken();
  return api.post('/comic/v2/admin/notifications/send', data);
}

export async function adminListSentNotifications(
  params?: { page?: number; limit?: number },
): Promise<AdminResponse<PageData<SentNotification>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/notifications/sent?${q}`);
}

export async function adminExpireRechargeOrders(
  limit = 500,
): Promise<AdminResponse<{ ok: boolean; expiredCount: number; orderIds: string[] }>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/recharge/orders/expire?limit=${limit}`);
}

export interface RechargeOrder {
  orderId: string;
  userId: string;
  user?: { email: string; nickname?: string };
  tier: string;
  period: string;
  amount: number;
  status: 'pending' | 'completed' | 'cancelled' | 'expired';
  gatewayTradeId?: string;
  createdAt: number;
  expiresAt?: number;
  paidAt?: number;
  updatedAt: number;
}

export async function adminListRechargeOrders(
  params?: { status?: string; userId?: string; orderId?: string; page?: number; limit?: number },
): Promise<AdminResponse<PageData<RechargeOrder>>> {
  ensureAdminToken();
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.userId) q.set('userId', params.userId);
  if (params?.orderId) q.set('orderId', params.orderId);
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return api.get(`/comic/v2/admin/recharge/orders?${q}`);
}

export async function adminCancelRechargeOrder(
  orderId: string,
): Promise<AdminResponse<{ ok: boolean; orderId: string; status: string }>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/recharge/orders/${orderId}/cancel`);
}

export async function adminConfirmRechargeOrder(
  orderId: string,
  gatewayTradeId?: string,
): Promise<AdminResponse<{ ok: boolean; orderId: string; status: string }>> {
  ensureAdminToken();
  return api.post(`/comic/v2/admin/recharge/orders/${orderId}/confirm`, { gatewayTradeId });
}

// ============================================================
// Global Search
// ============================================================

export interface GlobalSearchResult {
  users: Array<{
    id: string;
    email: string;
    nickname?: string;
    role: string;
    status: string;
  }>;
  projects: Array<{
    id: string;
    title: string;
    status: string;
    userId: string;
    createdAt: number;
  }>;
}

export async function adminGlobalSearch(
  q: string,
): Promise<AdminResponse<GlobalSearchResult>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/search?q=${encodeURIComponent(q)}`);
}

// ============================================================
// Stats Trends
// ============================================================

export interface TrendData {
  userGrowth: Array<{ date: string; value: number }>;
  projectGrowth: Array<{ date: string; value: number }>;
  creditUsage: Array<{ date: string; value: number }>;
}

export async function adminGetTrends(
  days: number = 7,
): Promise<AdminResponse<TrendData>> {
  ensureAdminToken();
  return api.get(`/comic/v2/admin/stats/trends?days=${days}`);
}
