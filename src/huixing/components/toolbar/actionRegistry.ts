import type { NodeAction, CanvasNodeType } from "../../types";
import { CANVAS_FRAMES_ENABLED } from "../../lib/canvasFeatures";

export const FRAME_BATCH_IMAGE_ACTION: NodeAction = {
  id: "batch_generate_frame_images",
  label: "批量生成图片",
  icon: "Images",
  nodeTypes: ["frameNode"],
  minNodes: 1,
  isBatch: true,
  batchActionId: "gen_shot_image",
};

export const FRAME_BATCH_VIDEO_ACTION: NodeAction = {
  id: "batch_generate_frame_videos",
  label: "批量生成视频",
  icon: "Video",
  nodeTypes: ["frameNode"],
  minNodes: 1,
  isBatch: true,
  batchActionId: "gen_video",
};

// Container actions (individual container operations)
const shotContainerActions: NodeAction[] = [
  { id: "gen_shot_image", label: "生成画面", icon: "Image", nodeTypes: ["shotContainer"] },
  { id: "chain_shot_to_image", label: "创建图片节点", icon: "Image", nodeTypes: ["shotContainer"] },
  { id: "chain_shot_to_video", label: "一键转视频", icon: "Video", description: "为当前分镜创建并生成对应的视频节点", nodeTypes: ["shotContainer"] },
  { id: "chain_split_shot", label: "生成子镜头", icon: "Scissors", nodeTypes: ["shotContainer"] },
  { id: "rewrite_shot", label: "重写描述", icon: "PenSquare", nodeTypes: ["shotContainer"] },
  { id: "expand_shot", label: "扩写描述", icon: "FilePlus", nodeTypes: ["shotContainer"] },
  { id: "gen_shot_prompt", label: "优化提示词", icon: "Wand", nodeTypes: ["shotContainer"] },
  { id: "split_shot", label: "拆分镜头", icon: "Scissors", nodeTypes: ["shotContainer"] },
];

// Storyboard table node actions
const storyboardTableActions: NodeAction[] = [
  { id: "generate_storyboard_table", label: "AI生成表格", icon: "Table", nodeTypes: ["storyboardTableNode"] },
  { id: "compose_storyboard_prompts", label: "AI合成提示词", icon: "Sparkles", nodeTypes: ["storyboardTableNode"] },
  { id: "compose_video_motion", label: "AI合成视频提示词", icon: "Sparkles", nodeTypes: ["storyboardTableNode"] },
  { id: "generate_shot_images", label: "逐行生图", icon: "Image", nodeTypes: ["storyboardTableNode"] },
  { id: "generate_shot_videos", label: "一键转视频", icon: "Video", description: "为分镜表中的每个镜头创建并生成对应的视频节点", nodeTypes: ["storyboardTableNode"] },
];

// Text node actions
const textActions: NodeAction[] = [
  { id: "novel_to_script", label: "转剧本", icon: "FileText", description: "根据小说文本创建新的剧本文本节点", nodeTypes: ["textNode"] },
  { id: "chain_text_to_shot", label: "转分镜", icon: "Clapperboard", nodeTypes: ["textNode"] },
  { id: "extract_resources", label: "一键提取", icon: "Images", description: "提取人物、场景和道具；人物生成基础三视图，场景与动作交给分镜提示词，并自动复用同名人物", nodeTypes: ["textNode"] },
  { id: "gen_narration_1st", label: "第一人称旁白", icon: "User", nodeTypes: ["textNode"] },
  { id: "gen_narration_3rd", label: "第三人称旁白", icon: "Users", nodeTypes: ["textNode"] },
  { id: "expand", label: "续写", icon: "FilePlus", nodeTypes: ["textNode"] },
  { id: "polish", label: "润色", icon: "Brush", nodeTypes: ["textNode"] },
  { id: "optimize_prompt", label: "提示词优化", icon: "Wand", nodeTypes: ["textNode", "shotContainer", "storyboardTableNode"] },
];

// Image node actions
const imageActions: NodeAction[] = [
  { id: "gen_three_view", label: "生成三视图", icon: "LayoutGrid", nodeTypes: ["imageNode"] },
  { id: "gen_scene", label: "场景图生成（360°全景）", icon: "Mountain", nodeTypes: ["imageNode"] },
  { id: "gen_storyboard", label: "剧情图生成", icon: "Clapperboard", nodeTypes: ["imageNode"] },
  { id: "merge_images", label: "融图", icon: "Combine", nodeTypes: ["imageNode"], minNodes: 2 },
  { id: "style_transfer", label: "风格迁移", icon: "Palette", nodeTypes: ["imageNode"] },
  { id: "remove_bg", label: "抠图", icon: "Scissors", nodeTypes: ["imageNode"] },
  { id: "image_to_image", label: "图生图", icon: "Wand2", nodeTypes: ["imageNode"] },
  { id: "image_upscale", label: "图片高清", icon: "Maximize2", nodeTypes: ["imageNode"] },
  { id: "portrait_retouch", label: "人像质感", icon: "Sparkles", nodeTypes: ["imageNode"] },
  { id: "cinematic_color_grade", label: "电影光影", icon: "SunMedium", nodeTypes: ["imageNode"] },
];

// Video node actions
const videoActions: NodeAction[] = [
  { id: "gen_video", label: "生成分镜视频", icon: "Video", nodeTypes: ["videoNode"] },
  { id: "adjust_camera", label: "运镜调整", icon: "Camera", nodeTypes: ["videoNode"] },
  { id: "add_voiceover", label: "添加配音", icon: "Mic", nodeTypes: ["videoNode"] },
  { id: "adjust_speed", label: "时长调整", icon: "Clock", nodeTypes: ["videoNode"] },
  { id: "set_transition", label: "转场设置", icon: "ArrowRightLeft", nodeTypes: ["videoNode"] },
];

const audioActions: NodeAction[] = [
  { id: "gen_audio", label: "生成音频", icon: "Mic", nodeTypes: ["audioNode"] },
  { id: "audio_to_video", label: "音频生视频", icon: "Video", nodeTypes: ["audioNode"] },
];

// Shot container actions
// All actions flattened — shared actions like group/ungroup are included here
// with minNodes to control when they appear.
export const ALL_ACTIONS: NodeAction[] = [
  ...textActions,
  ...imageActions,
  ...videoActions,
  ...audioActions,
  ...shotContainerActions,
  ...storyboardTableActions,
  // Group/ungroup removed — handled via right-click context menu
  // Batch operations (appear when 2+ nodes of same type are selected)
  { id: "batch_generate_images", label: "批量生成图片", icon: "Images", nodeTypes: ["shotContainer"], minNodes: 2, isBatch: true, batchActionId: "gen_shot_image" },
  FRAME_BATCH_IMAGE_ACTION,
  FRAME_BATCH_VIDEO_ACTION,
  { id: "batch_set_duration", label: "批量设置时长", icon: "Clock", nodeTypes: ["shotContainer"], minNodes: 2, isBatch: true },
  { id: "batch_set_camera", label: "批量设置运镜", icon: "Camera", nodeTypes: ["shotContainer"], minNodes: 2, isBatch: true },
  { id: "batch_delete", label: "批量删除", icon: "Trash2", nodeTypes: ["shotContainer", "imageNode", "videoNode", "audioNode", "textNode", "storyboardTableNode"], minNodes: 2, isBatch: true },
  // AI智能排序
  { id: "suggest_storyboard_order", label: "AI智能排序", icon: "Sparkles", nodeTypes: ["shotContainer"], minNodes: 2 },
];

// Get actions for specific node type(s)
export function getActionsForType(type: CanvasNodeType): NodeAction[] {
  if (type === 'frameNode' && !CANVAS_FRAMES_ENABLED) return [];
  return ALL_ACTIONS.filter(a => {
    if (!a.nodeTypes.includes(type)) return false;
    // Only include actions that make sense for a single node
    if (a.minNodes && a.minNodes > 1) return false;
    if (a.isBatch) return false;
    return true;
  });
}

// Get shared actions when multiple nodes selected
export function getSharedActions(types: CanvasNodeType[], selectedCount?: number): NodeAction[] {
  const count = selectedCount ?? types.length;
  return ALL_ACTIONS.filter(a =>
    !a.isBatch &&
    a.minNodes && a.minNodes <= count &&
    (a.nodeTypes.length === 0 || a.nodeTypes.some(t => types.includes(t)))
  );
}

// Get batch actions for multiple nodes of the same type
export function getBatchActions(type: CanvasNodeType, count: number): NodeAction[] {
  if (type === 'frameNode' && !CANVAS_FRAMES_ENABLED) return [];
  const isSingleFrame = type === 'frameNode' && count === 1;
  if (count < 2 && !isSingleFrame) return [];
  return ALL_ACTIONS.filter(a =>
    a.isBatch
      && a.minNodes
      && a.minNodes <= count
      && a.nodeTypes.includes(type)
  );
}
