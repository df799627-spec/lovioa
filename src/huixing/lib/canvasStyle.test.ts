import { describe, expect, it } from 'vitest';
import {
  hasNodeStyleBinding,
  resolveCanvasStyleBinding,
} from './canvasStyle';

const projectStyle = {
  id: 'style-project',
  name: '水墨',
  prompt: 'ink wash illustration',
  previewImageUrl: '/styles/ink.png',
  styleLock: 'ink wash, restrained palette',
};

describe('canvas style binding', () => {
  it('uses an explicit node style before the project style', () => {
    expect(hasNodeStyleBinding({
      styleScope: 'node',
      stylePrompt: '胶片颗粒',
    })).toBe(true);

    expect(resolveCanvasStyleBinding({
      styleScope: 'node',
      styleId: 'style-node',
      styleName: '胶片',
      stylePrompt: '胶片颗粒',
    }, projectStyle)).toMatchObject({
      styleScope: 'node',
      styleId: 'style-node',
      stylePrompt: '胶片颗粒',
      style: '胶片颗粒',
      styleLock: '胶片颗粒',
    });
  });

  it('inherits the project style only when the node is unbound', () => {
    expect(hasNodeStyleBinding({
      styleScope: 'inherit',
      stylePrompt: '旧节点样式',
    })).toBe(false);

    expect(resolveCanvasStyleBinding({
      styleScope: 'inherit',
      stylePrompt: '旧节点样式',
    }, projectStyle)).toMatchObject({
      styleScope: 'project',
      styleId: 'style-project',
      styleName: '水墨',
      stylePrompt: 'ink wash illustration',
      styleReferenceImageUrl: '/styles/ink.png',
    });
  });
});
