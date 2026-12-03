/**
 * Default node data factory — shared between CanvasView and connectHelpers.
 * Extracted to avoid circular imports.
 */
import type { CanvasNodeData, CanvasNodeType } from '../../types';

export function defaultNodeData(type: CanvasNodeType): CanvasNodeData {
  switch (type) {
    case 'frameNode':
      return {
        type: 'frameNode',
        title: '批量生成组',
        frameKey: `frame_${Date.now()}`,
        childNodeIds: [],
        imageNodeIds: [],
        width: 960,
        height: 420,
      };
    case 'shotContainer':
      return {
        type: 'shotContainer',
        shotId: '',
        shotIds: [],
        description: '新分镜',
        width: 400,
        height: 300,
      };
    case 'imageNode':
      return { type: 'imageNode', src: '', width: 480, height: 270, aspectRatio: '16:9' };
    case 'videoNode':
      return { type: 'videoNode', src: '', width: 480, height: 270, aspectRatio: '16:9' };
    case 'audioNode':
      return { type: 'audioNode', src: '', width: 320, height: 220 };
    case 'textNode':
      return { type: 'textNode', text: '', fontSize: 16, width: 200 };
    case 'storyboardTableNode':
      return {
        type: 'storyboardTableNode',
        title: '新分镜表格',
        rows: [],
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      };
    case 'chapterNode':
    case 'shotNode':
      return {
        type,
        title: type === 'chapterNode' ? '新章节' : '新分镜',
        label: type === 'chapterNode' ? '新章节' : '新分镜',
        description: '',
      };
  }
}
