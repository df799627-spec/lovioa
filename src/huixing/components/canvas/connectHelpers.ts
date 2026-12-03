/**
 * Connect Helpers — shared utilities for the drag-to-connect menu.
 *
 * Provides:
 * - getConnectMenuOptions() — returns available menu options based on source node type
 * - createDefaultEdge() — creates a generic semantic relation Edge
 * - buildNewNode() — creates a node at a given position
 * - SHOT_CONTAINER_CHILD_OPTIONS — 右键菜单创建子节点的选项，供兼容节点引用
 */

import type { Edge, Node } from '@xyflow/react';
import type { CanvasNodeType, RelationMeta } from '../../types';

// ── Connect Menu Option ──

export interface ConnectMenuOption {
  id: string;
  label: string;
  icon: string;
  description: string;
  /** If true, a new target node will be created at the drop position */
  createsNode?: boolean;
  /** The type of node to create (only meaningful when createsNode === true) */
  nodeType?: CanvasNodeType;
  /** Default node data to merge into the created node */
  defaultData?: Record<string, unknown>;
}

/** 右键菜单创建子节点的选项 —— 共享配置，供 ShotContainer 和 ConnectMenu 引用 */
export const SHOT_CONTAINER_CHILD_OPTIONS: ConnectMenuOption[] = [
  {
    id: 'create_text_node',
    label: '文本节点',
    icon: 'Type',
    description: '创建文本节点',
    createsNode: true,
    nodeType: 'textNode',
    defaultData: { text: '', fontSize: 'var(--text-lg)', width: 200 },
  },
  {
    id: 'create_image_node',
    label: '图片节点',
    icon: 'Image',
    description: '创建图片节点',
    createsNode: true,
    nodeType: 'imageNode',
    defaultData: { src: '', width: 280, height: 240 },
  },
  {
    id: 'create_video_node',
    label: '视频节点',
    icon: 'Video',
    description: '创建视频节点',
    createsNode: true,
    nodeType: 'videoNode',
    defaultData: { src: '', width: 320, height: 240 },
  },
  {
    id: 'create_audio_node',
    label: '音频节点',
    icon: 'AudioLines',
    description: '创建音频节点',
    createsNode: true,
    nodeType: 'audioNode',
    defaultData: { src: '', width: 320, height: 220 },
  },
];

// ── Menu option definitions keyed by source node type ──
// Only includes "create node" options since the default connection is a
// generic relation edge.

const SOURCE_OPTIONS: Record<string, ConnectMenuOption[]> = {
  textNode: [
    {
      id: 'create_storyboard_from_text',
      label: '创建分镜脚本',
      icon: 'Clapperboard',
      description: '根据文本创建分镜脚本表',
      createsNode: true,
      nodeType: 'storyboardTableNode',
      defaultData: {
        title: '新分镜脚本',
        rows: [],
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      },
    },
    {
      id: 'create_image_from_text',
      label: '文生图',
      icon: 'Image',
      description: '根据文本生成图片',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'text_to_image',
      },
    },
    {
      id: 'create_video_from_text',
      label: '文生视频',
      icon: 'Video',
      description: '根据文本生成视频',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'text_to_video',
      },
    },
    {
      id: 'create_audio_from_text',
      label: '文字生音频',
      icon: 'AudioLines',
      description: '根据文本生成语音',
      createsNode: true,
      nodeType: 'audioNode',
      defaultData: { src: '', width: 320, height: 220 },
    },
  ],
  shotContainer: [
    {
      id: 'create_storyboard_from_legacy_shot',
      label: '转为分镜脚本',
      icon: 'Clapperboard',
      description: '将旧分镜节点转换为分镜脚本表',
      createsNode: true,
      nodeType: 'storyboardTableNode',
      defaultData: {
        title: '新分镜脚本',
        rows: [],
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      },
    },
    {
      id: 'create_image_from_shot',
      label: '分镜生图',
      icon: 'Image',
      description: '根据分镜描述生成图片',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'storyboard_to_image',
      },
    },
    {
      id: 'create_video_from_shot',
      label: '分镜生视频',
      icon: 'Video',
      description: '根据分镜描述生成视频',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: { src: '', width: 480, height: 270, aspectRatio: '16:9' },
    },
    {
      id: 'create_text_from_shot',
      label: '分镜转文本',
      icon: 'Type',
      description: '把分镜描述带入文本节点',
      createsNode: true,
      nodeType: 'textNode',
      defaultData: { text: '', fontSize: 'var(--text-lg)', width: 240 },
    },
  ],
  imageNode: [
    {
      id: 'create_image_from_image',
      label: '图生图',
      icon: 'Image',
      description: '基于当前图片生成新图片',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_image',
      },
    },
    {
      id: 'create_text_from_image',
      label: '图片转文本',
      icon: 'Type',
      description: '分析图片并生成可编辑提示词',
      createsNode: true,
      nodeType: 'textNode',
      defaultData: { text: '', fontSize: 'var(--text-lg)', width: 280 },
    },
    {
      id: 'create_video_from_image',
      label: '图生视频',
      icon: 'Video',
      description: '让当前图片动起来',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_video',
      },
    },
    {
      id: 'create_storyboard_from_image',
      label: '图片转分镜',
      icon: 'Clapperboard',
      description: '根据图片创建可编辑分镜脚本',
      createsNode: true,
      nodeType: 'storyboardTableNode',
      defaultData: {
        title: '新分镜脚本',
        rows: [],
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      },
    },
    {
      id: 'create_three_view_from_image',
      label: '生成三视图',
      icon: 'Image',
      description: '基于当前图片生成角色三视图',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_image',
      },
    },
    {
      id: 'create_style_transfer_from_image',
      label: '风格迁移',
      icon: 'Image',
      description: '基于当前图片生成风格变体',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_image',
      },
    },
    {
      id: 'create_cutout_from_image',
      label: '图片抠图',
      icon: 'Image',
      description: '移除当前图片背景',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_image',
      },
    },
    {
      id: 'create_upscaled_image',
      label: '图片高清',
      icon: 'Image',
      description: '生成当前图片的高清版本',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'image_to_image',
      },
    },
  ],
  videoNode: [
    {
      id: 'create_storyboard_from_video',
      label: '视频转分镜',
      icon: 'Clapperboard',
      description: '根据视频提示词创建分镜脚本',
      createsNode: true,
      nodeType: 'storyboardTableNode',
      defaultData: {
        title: '新分镜脚本',
        rows: [],
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      },
    },
    {
      id: 'regenerate_video',
      label: '视频再生成',
      icon: 'Video',
      description: '沿用当前视频的提示词重新生成视频',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: { src: '', width: 480, height: 270, aspectRatio: '16:9' },
    },
  ],
  audioNode: [
    {
      id: 'create_video_from_audio',
      label: '音频生视频',
      icon: 'Video',
      description: '使用当前音频生成视频',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: { src: '', width: 320, height: 240, generationMode: 'audio_to_video' },
    },
  ],
  storyboardTableNode: [
    {
      id: 'create_image_from_storyboard',
      label: '分镜生图',
      icon: 'Image',
      description: '根据分镜表生成图片',
      createsNode: true,
      nodeType: 'imageNode',
      defaultData: {
        src: '',
        width: 280,
        height: 240,
        generationMode: 'storyboard_to_image',
      },
    },
    {
      id: 'create_video_from_storyboard',
      label: '分镜生视频',
      icon: 'Video',
      description: '根据分镜表生成视频',
      createsNode: true,
      nodeType: 'videoNode',
      defaultData: {
        src: '',
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        generationMode: 'text_to_video',
      },
    },
    {
      id: 'create_text_from_storyboard',
      label: '分镜转文本',
      icon: 'Type',
      description: '把分镜内容汇总到文本节点',
      createsNode: true,
      nodeType: 'textNode',
      defaultData: { text: '', fontSize: 'var(--text-lg)', width: 320 },
    },
    {
      id: 'create_audio_from_storyboard',
      label: '分镜生音频',
      icon: 'AudioLines',
      description: '根据分镜内容生成语音',
      createsNode: true,
      nodeType: 'audioNode',
      defaultData: { src: '', width: 320, height: 220 },
    },
  ],
};

// ── Fallback for unknown source type ──

const FALLBACK_OPTIONS: ConnectMenuOption[] = [
  {
    id: 'create_storyboard_table',
    label: '创建分镜脚本',
    icon: 'Clapperboard',
    description: '创建新的分镜脚本表',
    createsNode: true,
    nodeType: 'storyboardTableNode',
    defaultData: {
      title: '新分镜脚本',
      rows: [],
      width: 480,
      height: 270,
      aspectRatio: '16:9',
      compact: true,
    },
  },
  {
    id: 'create_text',
    label: '创建文本',
    icon: 'PenSquare',
    description: '创建新文本节点',
    createsNode: true,
    nodeType: 'textNode',
    defaultData: { text: '', fontSize: 'var(--text-lg)', width: 200 },
  },
];

/**
 * Get the available menu options for a given drag-to-connect interaction.
 *
 * @param sourceNodeType - Type of the node the user dragged FROM (null if unknown)
 * @param _hasTarget - Whether the user dropped ON an existing node (unused, for future use)
 */
export function getConnectMenuOptions(
  sourceNodeType: string | null | undefined,
  _hasTarget?: boolean,
): ConnectMenuOption[] {
  if (sourceNodeType && SOURCE_OPTIONS[sourceNodeType]) {
    return SOURCE_OPTIONS[sourceNodeType];
  }
  return FALLBACK_OPTIONS;
}

// ── Edge factory ──

/**
 * Create a generic semantic relation edge.
 *
 * Connections created by the user must remain visible in the relation panel
 * and survive a canvas reload, so they cannot be anonymous React Flow edges.
 */
export function createDefaultEdge(
  source: string,
  target: string,
  relation: RelationMeta = {
    type: 'related',
    label: '关联',
    strength: 1,
  },
): Edge {
  return {
    id: `edge_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    source,
    target,
    type: 'relation',
    data: {
      relation,
    },
  };
}

/** Infer the semantic relation for the common node-to-node generation paths. */
export function getConnectionRelation(
  sourceType: string | null | undefined,
  targetType: string | null | undefined,
): RelationMeta {
  if (
    sourceType === 'textNode'
    && (targetType === 'shotContainer' || targetType === 'storyboardTableNode')
  ) {
    return { type: 'text_to_shot', label: '文本→分镜脚本', strength: 1 };
  }
  if (sourceType === 'textNode' && targetType === 'imageNode') {
    return { type: 'input_output', label: '文生图', strength: 1 };
  }
  if (sourceType === 'textNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '文生视频', strength: 1 };
  }
  if (sourceType === 'textNode' && targetType === 'audioNode') {
    return { type: 'input_output', label: '文字生音频', strength: 1 };
  }
  if (sourceType === 'textNode' && targetType === 'textNode') {
    return { type: 'derived_from', label: '文本派生', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'storyboardTableNode') {
    return { type: 'derived_from', label: '分镜脚本', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'imageNode') {
    return { type: 'generated_image', label: '生成画面', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '分镜生视频', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'textNode') {
    return { type: 'derived_from', label: '分镜转文本', strength: 1 };
  }
  if (sourceType === 'imageNode' && targetType === 'imageNode') {
    return { type: 'derived_from', label: '图生图', strength: 1 };
  }
  if (sourceType === 'imageNode' && targetType === 'textNode') {
    return { type: 'input_output', label: '图片转文本', strength: 1 };
  }
  if (sourceType === 'imageNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '图生视频', strength: 1 };
  }
  if (sourceType === 'audioNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '音频生视频', strength: 1 };
  }
  if (sourceType === 'audioNode' && targetType === 'textNode') {
    return { type: 'input_output', label: '音频转文本', strength: 1 };
  }
  if (sourceType === 'storyboardTableNode' && targetType === 'imageNode') {
    return { type: 'derived_from', label: '派生', strength: 1 };
  }
  if (sourceType === 'storyboardTableNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '分镜生视频', strength: 1 };
  }
  if (sourceType === 'storyboardTableNode' && targetType === 'textNode') {
    return { type: 'derived_from', label: '分镜转文本', strength: 1 };
  }
  if (sourceType === 'storyboardTableNode' && targetType === 'audioNode') {
    return { type: 'input_output', label: '分镜生音频', strength: 1 };
  }
  if (sourceType === 'imageNode' && targetType === 'storyboardTableNode') {
    return { type: 'derived_from', label: '图片转分镜', strength: 1 };
  }
  if (sourceType === 'videoNode' && targetType === 'storyboardTableNode') {
    return { type: 'derived_from', label: '视频转分镜', strength: 1 };
  }
  if (sourceType === 'videoNode' && targetType === 'videoNode') {
    return { type: 'generated_video', label: '视频再生成', strength: 1 };
  }
  if (sourceType === 'shotContainer' && targetType === 'shotContainer') {
    return { type: 'sequence', label: '顺序', strength: 1 };
  }
  if (
    (sourceType === 'imageNode' || sourceType === 'videoNode') &&
    (targetType === 'shotContainer' || targetType === 'storyboardTableNode')
  ) {
    return { type: 'reference', label: '参考', strength: 1 };
  }
  return { type: 'related', label: '关联', strength: 1 };
}

// ── Node factory ──

import { defaultNodeData } from '../nodes/nodeDefaults';

/**
 * Build a canvas node at the given flow-space position.
 * Merges any extra data into the node's default data.
 */
export function buildNewNode(
  type: CanvasNodeType,
  position: { x: number; y: number },
  extraData?: Record<string, unknown>,
): Node {
  // New canvas creation has one storyboard representation. Keep the legacy
  // type readable elsewhere, but never create another shot container.
  const createdType = type === 'shotContainer' ? 'storyboardTableNode' : type;
  const baseData = defaultNodeData(createdType);
  const nodeId = `node_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id: nodeId,
    type: createdType,
    position,
    data: {
      ...baseData,
      source: 'canvas_user',
      ...extraData,
    },
  };
}
