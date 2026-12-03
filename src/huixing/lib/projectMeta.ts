export interface VoiceoverOverride extends Record<string, unknown> {
  voiceType?: string;
  emotion?: string;
  audioUrl?: string;
  duration?: number | string;
  character?: string;
  dialogue?: string;
}

export interface NovelPreviewSnapshot {
  id: string;
  label: string;
  novel: string;
  createdAt: number;
}

export type PreviewDraftShotStatus = 'keep' | 'revise' | 'discard';

export interface PreviewDraftShot {
  id: string;
  duration?: number;
  hidden?: boolean;
  status?: PreviewDraftShotStatus;
}

export interface PreviewDraft {
  shots: PreviewDraftShot[];
  updatedAt: number;
}

export interface ProjectUiState {
  activeStyleId?: string;
  activeStyleBundleId?: string;
  activeStyleName?: string;
  activeStylePrompt?: string;
  activeStylePreviewImageUrl?: string;
  activeStyleLock?: string;
  activeStyleLockHash?: string;
  styleReminderSeen?: boolean;
  activeSkillId?: string;
  selectedTemplateId?: string;
  selectedTemplateName?: string;
  selectedDecisionId?: string;
  selectedDecisionLabel?: string;
  currentWorkflowStage?: string;
  currentWorkflowStageLabel?: string;
  selectedExportFormat?: string;
  exportDownloadUrl?: string;
  videoConfirmed?: boolean;
  videoConfirmedAt?: number;
  videoUrl?: string;
  voiceoverConfirmed?: boolean;
  voiceoverConfirmedAt?: number;
  galleryConfirmedShotIds?: string[];
  voiceoverOverrides?: Record<string, VoiceoverOverride>;
  previewDraft?: PreviewDraft;
  previewAspectRatio?: '16:9' | '9:16' | '1:1' | '4:5';
  previewAudioMode?: 'all' | 'dialogue' | 'silent';
  previewSubtitleVisible?: boolean;
  previewBackgroundMusic?: string;
  novelSnapshots?: NovelPreviewSnapshot[];
  requirementAnswers?: Record<string, {
    title?: string;
    answers: Record<string, {
      selected: string | string[];
      custom?: string;
    }>;
    submittedAt: number;
  }>;
}

export interface ActiveStyleContext {
  id?: string;
  bundleId?: string;
  name: string;
  prompt: string;
  previewImageUrl?: string;
  styleLock?: string;
  styleLockHash?: string;
}

const UI_STATE_KEYS: (keyof ProjectUiState)[] = [
  'activeStyleId',
  'activeStyleBundleId',
  'activeStyleName',
  'activeStylePrompt',
  'activeStylePreviewImageUrl',
  'activeStyleLock',
  'activeStyleLockHash',
  'styleReminderSeen',
  'selectedTemplateId',
  'selectedTemplateName',
  'selectedDecisionId',
  'selectedDecisionLabel',
  'currentWorkflowStage',
  'currentWorkflowStageLabel',
  'selectedExportFormat',
  'exportDownloadUrl',
  'videoConfirmed',
  'videoConfirmedAt',
  'videoUrl',
  'voiceoverConfirmed',
  'voiceoverConfirmedAt',
  'galleryConfirmedShotIds',
  'voiceoverOverrides',
  'previewDraft',
  'previewAspectRatio',
  'previewAudioMode',
  'previewSubtitleVisible',
  'previewBackgroundMusic',
  'novelSnapshots',
  'requirementAnswers',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (isRecord(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return {};
  }

  const trimmed = value.trim();
  if (!trimmed) return {};

  try {
    const parsed = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function pickUiState(value: Record<string, unknown>): ProjectUiState {
  const result: ProjectUiState = {};
  for (const key of UI_STATE_KEYS) {
    const candidate = value[key as string];
    if (candidate !== undefined) {
      if (key === 'voiceoverOverrides' && isRecord(candidate)) {
        result.voiceoverOverrides = candidate as Record<string, VoiceoverOverride>;
      } else {
        (result as Record<string, unknown>)[key] = candidate;
      }
    }
  }
  return result;
}

function mergeVoiceoverOverrides(
  existing: Record<string, VoiceoverOverride> | undefined,
  updates: Record<string, VoiceoverOverride> | undefined,
): Record<string, VoiceoverOverride> | undefined {
  if (!existing && !updates) return undefined;
  return {
    ...(existing ?? {}),
    ...(updates ?? {}),
  };
}

export function parseProjectRequirementData(value: unknown): Record<string, unknown> {
  return parseJsonObject(value);
}

export function stringifyProjectRequirementData(value: unknown): string {
  if (typeof value === 'string') {
    const parsed = parseJsonObject(value);
    return Object.keys(parsed).length > 0 ? JSON.stringify(parsed) : value.trim() || '{}';
  }
  if (isRecord(value)) {
    return JSON.stringify(value);
  }
  return '{}';
}

export function extractProjectUiState(value: unknown): ProjectUiState {
  const requirementData = parseJsonObject(value);
  const topLevelUi = pickUiState(requirementData);
  const nestedUi = pickUiState(parseJsonObject(requirementData.uiState));
  return {
    ...topLevelUi,
    ...nestedUi,
    voiceoverOverrides: mergeVoiceoverOverrides(
      topLevelUi.voiceoverOverrides,
      nestedUi.voiceoverOverrides,
    ),
  };
}

export function getActiveStyleContext(value: unknown): ActiveStyleContext | undefined {
  const uiState = extractProjectUiState(value);
  const id = String(uiState.activeStyleId ?? '').trim();
  const bundleId = String(uiState.activeStyleBundleId ?? '').trim();
  const name = String(uiState.activeStyleName ?? '').trim();
  const prompt = String(uiState.activeStylePrompt ?? '').trim();
  const previewImageUrl = String(uiState.activeStylePreviewImageUrl ?? '').trim();
  const styleLock = String(uiState.activeStyleLock ?? '').trim();
  const styleLockHash = String(uiState.activeStyleLockHash ?? '').trim();

  if (!id && !bundleId && !name && !prompt && !styleLock) return undefined;
  return {
    ...(id ? { id } : {}),
    ...(bundleId ? { bundleId } : {}),
    name: name || '当前项目画风',
    prompt,
    ...(previewImageUrl ? { previewImageUrl } : {}),
    ...(styleLock ? { styleLock } : {}),
    ...(styleLockHash ? { styleLockHash } : {}),
  };
}

/**
 * Keep the selected style out of the visible user message while exposing it
 * to the current agent turn as an explicit image-generation constraint.
 */
export function buildActiveStyleInternalContext(value: unknown): Record<string, unknown> | undefined {
  const style = getActiveStyleContext(value);
  if (!style) return undefined;

  return {
    active_style: style,
    ...(style.id ? { active_style_id: style.id } : {}),
    ...(style.bundleId ? { active_style_bundle_id: style.bundleId } : {}),
    active_style_name: style.name,
    active_style_prompt: style.prompt,
    style_lock: [
      style.styleLock || `当前项目锁定画风：${style.name}`,
      style.styleLock ? '' : style.prompt ? `图片生成必须继承以下视觉语言：${style.prompt}` : '',
      '除非用户明确要求更换画风，否则不要切换画种、色彩体系或整体视觉气质。',
    ].filter(Boolean).join('；'),
  };
}

export function buildProjectRequirementData(existing: unknown, updates: Partial<ProjectUiState>): string {
  const requirementData = parseJsonObject(existing);
  const topLevelUiState = pickUiState(requirementData);
  const existingUiState = pickUiState(parseJsonObject(requirementData.uiState));
  const nextUiState: ProjectUiState = {
    ...topLevelUiState,
    ...existingUiState,
    ...updates,
  };

  if (updates.requirementAnswers) {
    nextUiState.requirementAnswers = {
      ...(topLevelUiState.requirementAnswers ?? {}),
      ...(existingUiState.requirementAnswers ?? {}),
      ...updates.requirementAnswers,
    };
  }

  if (updates.voiceoverOverrides) {
    nextUiState.voiceoverOverrides = mergeVoiceoverOverrides(
      existingUiState.voiceoverOverrides ?? pickUiState(requirementData).voiceoverOverrides,
      updates.voiceoverOverrides,
    );
  }

  requirementData.uiState = nextUiState;
  return JSON.stringify(requirementData);
}
