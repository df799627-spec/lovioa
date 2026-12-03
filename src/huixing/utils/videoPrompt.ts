import type { AssetItem, StoryboardTableRow } from '../types';
import {
  findAssetsMentionedInText,
  matchCharactersToAssets,
  matchScenesToAssets,
} from './storyboardTableAssetMatch';

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function dialogueText(row: Partial<StoryboardTableRow> & Record<string, unknown>): string {
  const lines = Array.isArray(row.dialogueLines) ? row.dialogueLines : [];
  const normalizedLines = lines
    .map((line) => {
      const speaker = text(line.speaker);
      const content = text(line.text);
      if (!content) return '';
      return speaker ? `${speaker}：“${content}”` : `“${content}”`;
    })
    .filter(Boolean);
  if (normalizedLines.length > 0) return normalizedLines.join('；');
  return text(row.dialogue);
}

export function videoPromptContainsStoryboardEvidence(
  row: Partial<StoryboardTableRow> & Record<string, unknown>,
  prompt: string,
): boolean {
  const normalizedPrompt = text(prompt);
  if (!normalizedPrompt) return false;
  const action = text(row.action) || text(row.animationChain);
  const dialogue = dialogueText(row);
  return (!action || normalizedPrompt.includes(action))
    && (!dialogue || normalizedPrompt.includes(dialogue.replace(/[“”]/g, ''))
      || normalizedPrompt.includes(dialogue));
}

function durationSeconds(value: unknown): number {
  const raw = text(value);
  const range = raw.match(/(\d+(?:\.\d+)?)\s*(?:-|~|至|到)\s*(\d+(?:\.\d+)?)/);
  const parsed = range
    ? Number(range[2]) - Number(range[1])
    : Number(raw.match(/\d+(?:\.\d+)?/)?.[0] ?? 5);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 15) : 5;
}

function storyboardReferenceLines(
  row: Partial<StoryboardTableRow> & Record<string, unknown>,
  assets: AssetItem[],
): string[] {
  const characterAssets = [
    ...matchCharactersToAssets(text(row.characters), assets),
    ...findAssetsMentionedInText(
      [text(row.description), text(row.action)].filter(Boolean).join('；'),
      assets,
      ['character'],
    ),
  ].filter((asset, assetIndex, matched) => (
    matched.findIndex((candidate) => candidate.id === asset.id) === assetIndex
  ));
  const sceneAssets = [
    ...matchScenesToAssets(text(row.scene), assets),
    ...findAssetsMentionedInText(
      [text(row.scene), text(row.description), text(row.storyboardPrompt)].filter(Boolean).join('；'),
      assets,
      ['scene'],
    ),
  ].filter((asset, assetIndex, matched) => (
    matched.findIndex((candidate) => candidate.id === asset.id) === assetIndex
  ));

  return [
    characterAssets.length > 0
      ? `人物：${characterAssets.map((asset) => `@${asset.name}`).join('、')}。`
      : '',
    sceneAssets.length > 0
      ? `场景：${sceneAssets.map((asset) => `@${asset.name}`).join('、')}。`
      : '',
  ].filter(Boolean);
}

/**
 * Preserve an authored/model prompt while guaranteeing that real storyboard
 * assets remain explicit references for downstream video generation.
 */
export function ensureVideoPromptAssetReferences(
  row: Partial<StoryboardTableRow> & Record<string, unknown>,
  prompt: string,
  assets: AssetItem[] = [],
): string {
  const normalizedPrompt = text(prompt);
  const references = storyboardReferenceLines(row, assets).filter((line) => {
    const mentions = line.match(/@[^、。]+/g) ?? [];
    return mentions.some((mention) => !normalizedPrompt.includes(mention));
  });
  if (references.length === 0) return normalizedPrompt;
  const lines = normalizedPrompt.split('\n');
  return [lines[0], ...references, ...lines.slice(1)].filter(Boolean).join('\n');
}

/**
 * Build a provider-ready motion prompt from one structured storyboard row.
 * This is deliberately deterministic: creating video nodes must not turn a
 * static image prompt into the only video instruction when no LLM was called.
 */
export function buildVideoPromptFromStoryboardRow(
  row: Partial<StoryboardTableRow> & Record<string, unknown>,
  index = 0,
  assets: AssetItem[] = [],
): string {
  const shotNo = text(row.shotNo) || String(index + 1);
  const duration = durationSeconds(row.duration);
  const description = text(row.description);
  const storyboardPrompt = text(row.storyboardPrompt);
  const startState = storyboardPrompt || description || text(row.prompt);
  const action = text(row.action) || text(row.animationChain);
  const shotType = text(row.shotType);
  const cameraAngle = text(row.cameraAngle);
  const focalLength = text(row.focalLength);
  const camera = [shotType, cameraAngle, focalLength].filter(Boolean).join('，');
  const motion = text(row.motion) || text(row.cameraMovement);
  const composition = text(row.composition);
  const lighting = text(row.lighting);
  const dialogue = dialogueText(row);
  const narration = text(row.narration);
  const sound = text(row.sound);
  const visualLine = [composition, lighting].filter(Boolean).join('；');
  const references = storyboardReferenceLines(row, assets);

  return [
    `这是一个${duration}秒的单镜头视频，镜头${shotNo}。`,
    ...references,
    startState ? `首帧状态：${startState}。` : '',
    action ? `动作：${action}。` : '',
    [camera, motion].filter(Boolean).length > 0
      ? `镜头：${[camera, motion].filter(Boolean).join('，')}。`
      : '',
    visualLine ? `画面：${visualLine}。` : '',
    dialogue ? `对白：${dialogue}。` : '',
    narration ? `旁白：${narration}。` : '',
    sound ? `声音：${sound}。` : '',
  ].filter(Boolean).join('\n');
}
