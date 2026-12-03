/**
 * 风格收藏（本地持久化）。
 *
 * 收藏是"这个用户想看/常用哪些画风"的本地偏好，不写回服务端：
 * 风格库本身是全员共享的公共资产，收藏只影响当前设备的浏览体验。
 * 风格收藏属于 Lovioa 本地偏好。读取时兼容旧项目 key，写入统一迁移到
 * Lovioa 命名空间，避免新项目继续污染旧品牌数据。
 */

export const FAVORITE_STYLES_KEY = 'lovioa:favoriteStyles';
const LEGACY_FAVORITE_STYLES_KEY = 'fangxinjuhui:favoriteStyles';

/** 读取收藏的风格 id 列表；数据损坏时安全回退为空数组。 */
export function loadFavoriteStyleIds(): string[] {
  try {
    const saved = localStorage.getItem(FAVORITE_STYLES_KEY)
      || localStorage.getItem(LEGACY_FAVORITE_STYLES_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((id): id is string => typeof id === 'string' && id.trim() !== '');
    if (!localStorage.getItem(FAVORITE_STYLES_KEY) && ids.length > 0) {
      localStorage.setItem(FAVORITE_STYLES_KEY, JSON.stringify(ids));
    }
    return ids;
  } catch {
    return [];
  }
}

/** 写入收藏列表；写入失败不应影响界面交互。 */
export function saveFavoriteStyleIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITE_STYLES_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // 隐私模式或配额满时忽略，收藏退化为当前会话内有效。
  }
}

/** 切换单个风格的收藏状态，返回新列表。 */
export function toggleFavoriteStyleId(ids: string[], styleId: string): string[] {
  const target = String(styleId || '').trim();
  if (!target) return ids;
  return ids.includes(target)
    ? ids.filter((id) => id !== target)
    : [...ids, target];
}
