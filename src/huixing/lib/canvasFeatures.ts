function readBooleanEnv(value: unknown, fallback: boolean): boolean {
  if (value == null || String(value).trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

/**
 * Keep the frame system available in code, but opt it out of the product
 * until its interaction and persistence bugs are fixed.
 */
export const CANVAS_FRAMES_ENABLED = readBooleanEnv(
  import.meta.env.VITE_CANVAS_FRAMES_ENABLED,
  false,
);
