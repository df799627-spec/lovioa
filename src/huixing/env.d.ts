/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_APP_MODE?: string;
  readonly VITE_CANVAS_FRAMES_ENABLED?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
