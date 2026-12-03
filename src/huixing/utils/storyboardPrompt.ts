import { toDisplayText } from '../lib/textContent';

function firstText(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const text = toDisplayText(source[key]).trim();
    if (text) return text;
  }
  return '';
}

/**
 * Return the authored shot prompt without rebuilding it from metadata fields.
 * Legacy rows still get a small content-only fallback when no prompt exists.
 */
export function buildStoryboardPrompt(source: Record<string, unknown>): string {
  const existingPrompt = firstText(source, ['prompt', 'storyboardPrompt', 'storyboard_prompt']);
  if (existingPrompt) return existingPrompt;

  return [
    firstText(source, ['composition', 'description', 'scene', 'scene_name', 'sceneName']),
    firstText(source, ['action', 'character_action', 'characterAction']),
    firstText(source, ['characters', 'character_ids', 'characterIds']),
  ]
    .filter(Boolean)
    .join('，');
}
