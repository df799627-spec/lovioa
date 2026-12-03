/**
 * 清除所有应用级别的 localStorage 残留。
 * 在退出登录时调用，避免多用户切换时产生数据混淆。
 */
export const LOCAL_STORAGE_KEYS = {
  FAVORITE_PROJECTS: 'lovioa:favoriteProjects',
  ARCHIVE_PROJECTS: 'lovioa:archiveProjects',
  FAVORITE_STYLES: 'lovioa:favoriteStyles',
  WORKSPACE_ID: 'workspace_id',
} as const;

const LEGACY_LOCAL_STORAGE_KEYS = [
  'fangxinjuhui:favoriteProjects',
  'fangxinjuhui:archiveProjects',
  'fangxinjuhui:favoriteStyles',
  'fangxinjuhui:theme',
  'fangxinjuhui:glass-background-image',
  'fangxinjuhui:glass-text-colors',
  'fangxinjuhui:glass-background-library',
];

/** 清除所有不应跨用户会话保留的浏览器存储项目 */
export function clearAppLocalStorage(): void {
  const keys = [...Object.values(LOCAL_STORAGE_KEYS), ...LEGACY_LOCAL_STORAGE_KEYS];
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of keys) {
      try {
        storage.removeItem(key);
      } catch {
        // ignore
      }
    }
  }
}
