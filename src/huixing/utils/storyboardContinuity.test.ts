import { describe, expect, it } from 'vitest';
import {
  buildStoryboardTailFrameBinding,
  getStoryboardTailFrameAlias,
  getStoryboardTailFrameMention,
  getPreviousStoryboardShot,
  getStoryboardContinuityContext,
  ensureStoryboardTailFrameMention,
  removeStoryboardTailFrameMention,
} from '../../utils/storyboardContinuity';
import { buildShotVideoPrompt } from '../../utils/agentArtifacts';

describe('storyboard continuity', () => {
  const shots = [
    { id: 'shot-1', scene: '01', title: '开场' },
    { id: 'shot-2', scene: '02', title: '转身' },
  ];

  it('finds the previous shot and its generated video', () => {
    const context = getStoryboardContinuityContext({
      shots,
      shot: shots[1],
      outputs: [{ id: 'video-1', shotId: 'shot-1', type: 'video', src: 'https://cdn.test/shot-1.mp4' }],
    });

    expect(getPreviousStoryboardShot(shots, 'shot-2')).toEqual(shots[0]);
    expect(context.previousVideoUrl).toBe('https://cdn.test/shot-1.mp4');
    expect(context.available).toBe(true);
    expect(context.ready).toBe(false);
  });

  it('reuses a tail frame only when it belongs to the previous video', () => {
    const context = getStoryboardContinuityContext({
      shots,
      shot: shots[1],
      outputs: [{ id: 'video-1', shotId: 'shot-1', type: 'video', src: 'https://cdn.test/shot-1.mp4' }],
      images: [{
        id: 'tail-1',
        sourceType: 'tailFrame',
        sourceShotId: 'shot-1',
        sourceVideoUrl: 'https://cdn.test/shot-1.mp4',
        src: 'https://cdn.test/tail-1.png',
      }],
    });

    expect(context.tailFrameUrl).toBe('https://cdn.test/tail-1.png');
    expect(context.ready).toBe(true);
  });

  it('does not expose a source for the first shot', () => {
    const context = getStoryboardContinuityContext({
      shots,
      shot: shots[0],
      enabled: true,
    });

    expect(context.isFirstShot).toBe(true);
    expect(context.previousShot).toBeNull();
    expect(context.available).toBe(false);
  });

  it('tells the video model that the first reference image is the previous tail frame', () => {
    const prompt = buildShotVideoPrompt(
      { prompt: '人物转身看向门口' },
      { continuityMention: '@上一分镜尾帧-02' },
    );

    expect(prompt).toContain('@上一分镜尾帧-02');
    expect(prompt).toContain('是上一分镜视频的尾帧');
    expect(prompt).toContain('第一帧与它自然衔接');
  });

  it('does not claim strict first-frame locking for multi-reference models', () => {
    const prompt = buildShotVideoPrompt(
      { prompt: '@上一分镜尾帧-02\n人物转身看向门口' },
      {
        continuityMention: '@上一分镜尾帧-02',
        continuityMode: 'first_reference',
      },
    );

    expect(prompt).toContain('当前模型不提供严格首帧字段');
    expect(prompt.match(/@上一分镜尾帧-02/g)).toHaveLength(1);
  });

  it('creates a stable, structured tail-frame mention binding', () => {
    const binding = buildStoryboardTailFrameBinding({
      shot: shots[0],
      video: { id: 'video-1', src: 'https://cdn.test/shot-1.mp4' },
      url: 'https://cdn.test/tail-1.png',
    });

    expect(getStoryboardTailFrameAlias(shots[0])).toBe('上一分镜尾帧-01');
    expect(getStoryboardTailFrameMention(shots[0])).toBe('@上一分镜尾帧-01');
    expect(binding).toMatchObject({
      id: 'tail-frame:shot-1',
      mention: '@上一分镜尾帧-01',
      role: 'previous_shot_tail_frame',
      mode: 'first_reference',
      sourceShotId: 'shot-1',
      sourceVideoUrl: 'https://cdn.test/shot-1.mp4',
      url: 'https://cdn.test/tail-1.png',
    });
  });

  it('keeps the automatic @ token visible in the editor prompt without duplicating it', () => {
    const prompt = ensureStoryboardTailFrameMention(
      '人物转身看向门口',
      '@上一分镜尾帧-01',
    );

    expect(prompt).toBe('@上一分镜尾帧-01\n人物转身看向门口');
    expect(ensureStoryboardTailFrameMention(prompt, '@上一分镜尾帧-01')).toBe(prompt);
    expect(removeStoryboardTailFrameMention(prompt, '@上一分镜尾帧-01'))
      .toBe('人物转身看向门口');
  });
});
