import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dispatchCanvasAction,
  registerCanvasActionHandlers,
  unregisterCanvasActionHandlers,
} from './canvasActions';

describe('canvas action dispatch', () => {
  afterEach(() => {
    unregisterCanvasActionHandlers();
  });

  it('routes status, movement, deletion, and node updates', () => {
    const handlers = {
      upsertNode: vi.fn(),
      removeNodes: vi.fn(),
      moveNodes: vi.fn(),
      upsertEdge: vi.fn(),
      removeEdge: vi.fn(),
      setNodeStatus: vi.fn(),
    };
    registerCanvasActionHandlers(handlers);

    dispatchCanvasAction('set_node_status', {
      node_id: 'node-1',
      status: 'generating',
      message: '处理中',
    });
    dispatchCanvasAction('move_nodes', {
      moves: [{ node_id: 'node-1', x: 40, y: 80 }],
    });
    dispatchCanvasAction('delete_nodes', { node_ids: ['node-1', 'node-2'] });
    dispatchCanvasAction('update_node', {
      node_id: 'node-3',
      type: 'textNode',
      label: '新的提示词',
      x: 10,
      y: 20,
      node: { data: { text: '旧的提示词' } },
    });

    expect(handlers.setNodeStatus).toHaveBeenCalledWith('node-1', 'generating', '处理中');
    expect(handlers.moveNodes).toHaveBeenCalledWith([
      { nodeId: 'node-1', x: 40, y: 80 },
    ]);
    expect(handlers.removeNodes).toHaveBeenCalledWith(['node-1', 'node-2']);
    expect(handlers.upsertNode).toHaveBeenCalledWith(expect.objectContaining({
      id: 'node-3',
      type: 'textNode',
      position: { x: 10, y: 20 },
      data: expect.objectContaining({ text: '新的提示词' }),
    }));
  });
});
