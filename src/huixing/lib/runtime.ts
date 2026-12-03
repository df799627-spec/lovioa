export type AppRuntimeMode = 'web' | 'local';

export interface DesktopRuntimeBridge {
  isDesktop: true;
  mode: 'local';
  apiBaseUrl: string;
  dataPath: string;
  isPackaged: boolean;
  platform: string;
}

export interface RuntimeConfig {
  mode: AppRuntimeMode;
  apiBaseUrl: string;
  dataPath: string | null;
  isDesktop: boolean;
  isPackaged: boolean;
}

declare global {
  interface Window {
    fangxingDesktop?: DesktopRuntimeBridge;
  }
}

function normalizeBaseUrl(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '/' || trimmed === '/api') return '';
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
}

export function getRuntimeConfig(): RuntimeConfig {
  const desktop = typeof window !== 'undefined' ? window.fangxingDesktop : undefined;
  if (desktop?.isDesktop) {
    return {
      mode: 'local',
      apiBaseUrl: normalizeBaseUrl(desktop.apiBaseUrl),
      dataPath: desktop.dataPath || null,
      isDesktop: true,
      isPackaged: desktop.isPackaged,
    };
  }

  const requestedMode = String(import.meta.env.VITE_APP_MODE || '').trim().toLowerCase();
  return {
    mode: requestedMode === 'local' ? 'local' : 'web',
    apiBaseUrl: normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL),
    dataPath: null,
    isDesktop: false,
    isPackaged: false,
  };
}

export const runtime = getRuntimeConfig();
export const isLocalRuntime = runtime.mode === 'local';
