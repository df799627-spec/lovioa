import {
  getThemePreference,
  isThemePreference,
  setThemePreference,
  type ThemePreference,
} from './theme';
import { useEffect, useState } from 'react';

export type ShortcutId =
  | 'new-chat'
  | 'focus-search'
  | 'show-shortcuts'
  | 'fullscreen'
  | 'switch-canvas'
  | 'undo'
  | 'redo';

export interface ShortcutDefinition {
  id: ShortcutId;
  group: string;
  description: string;
  defaultKey: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'new-chat', group: '工作流', description: '新建对话', defaultKey: 'Mod+N' },
  { id: 'focus-search', group: '工作流', description: '打开搜索', defaultKey: 'Mod+K' },
  { id: 'show-shortcuts', group: '工作流', description: '显示快捷键', defaultKey: 'Shift+?' },
  { id: 'fullscreen', group: '画布与预览', description: '全屏预览', defaultKey: 'Mod+Shift+F' },
  { id: 'switch-canvas', group: '画布与预览', description: '切换到画布', defaultKey: 'Mod+Enter' },
  { id: 'undo', group: '编辑', description: '撤销', defaultKey: 'Mod+Z' },
  { id: 'redo', group: '编辑', description: '重做', defaultKey: 'Mod+Shift+Z' },
];

export interface AppPreferences {
  theme: ThemePreference;
  notifications: boolean;
  soundEffects: boolean;
  autoSave: boolean;
  compactMode: boolean;
  reducedMotion: boolean;
  shortcuts: Record<ShortcutId, string>;
}

export const APP_PREFERENCES_EVENT = 'app-preferences:changed';

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'system',
  notifications: true,
  soundEffects: true,
  autoSave: true,
  compactMode: false,
  reducedMotion: false,
  shortcuts: Object.fromEntries(
    SHORTCUT_DEFINITIONS.map((shortcut) => [shortcut.id, shortcut.defaultKey]),
  ) as Record<ShortcutId, string>,
};

function storageKey(scope = 'global'): string {
  return `lovioa:preferences:${scope || 'global'}`;
}

function legacyStorageKey(scope = 'global'): string {
  return `fangxinjuhui:preferences:${scope || 'global'}`;
}

function applyPreferenceDomState(preferences: AppPreferences): void {
  if (preferences.compactMode) {
    document.documentElement.setAttribute('data-compact', 'true');
  } else {
    document.documentElement.removeAttribute('data-compact');
  }
  document.documentElement.classList.toggle('reduced-motion', preferences.reducedMotion);
}

function readStoredPreferences(scope: string): Partial<AppPreferences> {
  try {
    const primaryKey = storageKey(scope);
    const legacyKey = legacyStorageKey(scope);
    const raw = localStorage.getItem(primaryKey);
    if (raw === null) {
      const legacyRaw = localStorage.getItem(legacyKey);
      if (legacyRaw !== null) {
        localStorage.setItem(primaryKey, legacyRaw);
        return JSON.parse(legacyRaw) as Partial<AppPreferences>;
      }
    }
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getAppPreferences(scope = 'global'): AppPreferences {
  const stored = readStoredPreferences(scope);
  return {
    ...DEFAULT_PREFERENCES,
    ...stored,
    theme: isThemePreference(stored.theme) ? stored.theme : getThemePreference(),
    shortcuts: {
      ...DEFAULT_PREFERENCES.shortcuts,
      ...(stored.shortcuts || {}),
    },
  };
}

export function saveAppPreferences(
  patch: Partial<AppPreferences>,
  scope = 'global',
): AppPreferences {
  const next = {
    ...getAppPreferences(scope),
    ...patch,
    shortcuts: {
      ...getAppPreferences(scope).shortcuts,
      ...(patch.shortcuts || {}),
    },
  };
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(APP_PREFERENCES_EVENT, { detail: { scope } }));
  } catch {
    // Preferences are optional. The UI still works when storage is unavailable.
  }
  if (patch.theme) setThemePreference(patch.theme);
  applyPreferenceDomState(next);
  return next;
}

export function applyAppPreferencePatch(
  patch: Partial<AppPreferences>,
  scope = getCurrentPreferenceScope(),
): AppPreferences {
  return saveAppPreferences(patch, scope);
}

export function getCurrentPreferenceScope(): string {
  try {
    const raw = localStorage.getItem('auth-store');
    const user = raw ? JSON.parse(raw)?.state?.user : null;
    return user?.id ? String(user.id) : 'global';
  } catch {
    return 'global';
  }
}

export function getShortcutKey(id: ShortcutId, scope = getCurrentPreferenceScope()): string {
  return getAppPreferences(scope).shortcuts[id]
    || SHORTCUT_DEFINITIONS.find((shortcut) => shortcut.id === id)?.defaultKey
    || '';
}

export function resetShortcuts(scope = 'global'): AppPreferences {
  return saveAppPreferences({
    shortcuts: DEFAULT_PREFERENCES.shortcuts,
  }, scope);
}

export function normalizeShortcutKey(event: KeyboardEvent): string {
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Mod');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');

  let key = event.key;
  if (key === ' ') key = 'Space';
  if (key === 'Escape') key = 'Escape';
  if (key.length === 1) key = key.toUpperCase();
  if (['Control', 'Meta', 'Shift', 'Alt'].includes(key)) return parts.join('+');

  parts.push(key);
  return parts.join('+');
}

export function formatShortcutLabel(value: string): string {
  return value
    .replace(/^Mod\+/, navigator.platform.toLowerCase().includes('mac') ? '⌘ ' : 'Ctrl ')
    .replace(/\+/g, '  ');
}

export function playFeedbackTone(scope = getCurrentPreferenceScope()): void {
  if (!getAppPreferences(scope).soundEffects || typeof window === 'undefined') return;
  try {
    const AudioContextClass = window.AudioContext
      || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 660;
    oscillator.type = 'sine';
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.14);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.15);
    oscillator.addEventListener('ended', () => void context.close());
  } catch {
    // Audio is an optional enhancement and can be blocked by the browser.
  }
}

export function useSettingsPreferences(scope = 'global') {
  // Kept in this module so every settings surface reacts to changes in another tab.
  const [preferences, setPreferences] = useState(() => getAppPreferences(scope));

  useEffect(() => {
    const next = getAppPreferences(scope);
    setPreferences(next);
    applyPreferenceDomState(next);
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: string }>).detail;
      if (!detail?.scope || detail.scope === scope) setPreferences(getAppPreferences(scope));
    };
    window.addEventListener(APP_PREFERENCES_EVENT, refresh);
    return () => window.removeEventListener(APP_PREFERENCES_EVENT, refresh);
  }, [scope]);

  const update = (patch: Partial<AppPreferences>) => {
    setPreferences(saveAppPreferences(patch, scope));
  };

  return [preferences, update] as const;
}
