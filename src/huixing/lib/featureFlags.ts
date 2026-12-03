/**
 * 功能等级锁 —— 按用户订阅等级控制功能可用性
 */

export type SubscriptionTier = 'free' | 'standard' | 'pro';

export interface FeatureGate {
  key: string;
  label: string;
  /** 最低所需等级 */
  minTier: SubscriptionTier;
  /** 免费版限制说明 */
  freeLimit?: string;
}

/**
 * 所有受控功能定义
 * 按最低等级分组：
 * - free: 所有用户可用
 * - standard: 标准订阅及以上可用
 * - pro: 仅专业版可用
 */
export const FEATURE_GATES: Record<string, FeatureGate> = {
  export_hd: {
    key: 'export_hd',
    label: '高清导出 (1080p+)',
    minTier: 'standard',
    freeLimit: '免费版仅支持 720p 导出',
  },
  batch_image_gen: {
    key: 'batch_image_gen',
    label: '批量生成图片',
    minTier: 'standard',
    freeLimit: '免费版每次最多生成 1 张',
  },
  ai_voiceover: {
    key: 'ai_voiceover',
    label: 'AI 配音',
    minTier: 'pro',
    freeLimit: '免费版每月 3 次',
  },
  collaboration: {
    key: 'collaboration',
    label: '项目协作',
    minTier: 'pro',
    freeLimit: '协作功能仅专业版可用',
  },
  custom_provider: {
    key: 'custom_provider',
    label: '自定义 AI 模型',
    minTier: 'pro',
    freeLimit: '自定义模型仅专业版可用',
  },
  export_pdf: {
    key: 'export_pdf',
    label: 'PDF 导出',
    minTier: 'free', // 所有用户可用
  },
  export_csv: {
    key: 'export_csv',
    label: 'CSV 导出',
    minTier: 'free',
  },
};

const TIER_ORDER: Record<SubscriptionTier, number> = {
  free: 0,
  standard: 1,
  pro: 2,
};

/**
 * 检查用户是否有权使用某个功能
 */
export function canAccessFeature(
  featureKey: string,
  userTier: SubscriptionTier = 'free',
): boolean {
  const gate = FEATURE_GATES[featureKey];
  if (!gate) return true; // 未受控功能默认开放
  return TIER_ORDER[userTier] >= TIER_ORDER[gate.minTier];
}

/**
 * 获取功能的最低等级要求
 */
export function getFeatureMinTier(featureKey: string): SubscriptionTier | null {
  const gate = FEATURE_GATES[featureKey];
  return gate?.minTier ?? null;
}

/**
 * 获取功能对当前用户的限制说明
 */
export function getFeatureLimitMessage(featureKey: string, userTier: SubscriptionTier = 'free'): string | null {
  if (canAccessFeature(featureKey, userTier)) return null;
  const gate = FEATURE_GATES[featureKey];
  if (!gate) return null;
  return gate.freeLimit || `该功能需要 ${gate.minTier === 'pro' ? '专业版' : '标准版'} 订阅`;
}