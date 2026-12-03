import { describe, expect, it } from 'vitest';
import {
  buildNewNode,
  createDefaultEdge,
  getConnectMenuOptions,
  getConnectionRelation,
} from './connectHelpers';

describe('canvas connection helpers', () => {
  it('returns the source-specific creation menu', () => {
    const options = getConnectMenuOptions('textNode');

    expect(options.map((option) => option.id)).toEqual([
      'create_storyboard_from_text',
      'create_image_from_text',
      'create_video_from_text',
      'create_audio_from_text',
    ]);
  });

  it('maps common generation paths to semantic relations', () => {
    expect(getConnectionRelation('textNode', 'imageNode')).toEqual({
      type: 'input_output',
      label: '文生图',
      strength: 1,
    });
    expect(getConnectionRelation('shotContainer', 'shotContainer')).toEqual({
      type: 'sequence',
      label: '顺序',
      strength: 1,
    });
  });

  it('creates a persisted relation edge and normalizes legacy shot creation', () => {
    const edge = createDefaultEdge('source', 'target');
    const node = buildNewNode('shotContainer', { x: 120, y: 80 }, { title: '镜头表' });

    expect(edge).toMatchObject({
      source: 'source',
      target: 'target',
      type: 'relation',
      data: { relation: { type: 'related' } },
    });
    expect(node.type).toBe('storyboardTableNode');
    expect(node.position).toEqual({ x: 120, y: 80 });
    expect(node.data).toMatchObject({
      source: 'canvas_user',
      title: '镜头表',
    });
  });
});
