import { describe, expect, it } from 'vitest';
import {
  canvasMediaSignature,
  compactCanvasState,
  hydrateCanvasState,
} from './canvasPersistence';

describe('canvas persistence', () => {
  it('detaches media fields and removes display-only query strings', () => {
    const graph = {
      nodes: [{
        id: 'image-1',
        type: 'imageNode',
        position: { x: 10, y: 20 },
        data: {
          src: '/uploads/frame.png?access_token=secret',
          prompt: '夜景',
        },
      }],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    };

    const compact = compactCanvasState(graph);

    expect(compact.layout.nodes[0].data).toEqual({ prompt: '夜景' });
    expect(compact.media).toEqual([{
      path: ['nodes', 0, 'data', 'src'],
      value: '/uploads/frame.png',
    }]);
    expect((compact.layout as { _canvasMediaDetached?: number })._canvasMediaDetached).toBe(1);
  });

  it('hydrates a compact graph without mutating the stored layout', () => {
    const compact = compactCanvasState({
      nodes: [{
        id: 'image-1',
        type: 'imageNode',
        position: { x: 0, y: 0 },
        data: { src: '/uploads/frame.png', title: '首帧' },
      }],
      edges: [],
      viewport: null,
    });

    const hydrated = hydrateCanvasState(compact.layout, compact.media);

    expect(hydrated.nodes[0].data).toEqual({
      src: '/uploads/frame.png',
      title: '首帧',
    });
    expect(compact.layout.nodes[0].data).toEqual({ title: '首帧' });
    expect(canvasMediaSignature(compact.media)).toContain('/uploads/frame.png');
  });
});
