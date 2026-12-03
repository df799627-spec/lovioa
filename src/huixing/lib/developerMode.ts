const TOOL_DIAGNOSTICS_STORAGE_KEY = 'fangxing:developer-tool-details';

/**
 * Tool payloads are useful for diagnosing agent runs, but they are not part
 * of the normal chat experience. Keep the escape hatch development-only and
 * opt-in so production users never see raw execution details by default.
 */
export function isToolDiagnosticsEnabled(): boolean {
  if (typeof window === 'undefined' || !import.meta.env.DEV) return false;

  const query = new URLSearchParams(window.location.search);
  if (query.get('developer-tools') === '1') return true;

  try {
    return window.localStorage.getItem(TOOL_DIAGNOSTICS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
