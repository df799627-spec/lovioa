// ============================================================
// Project
// ============================================================
export interface Project {
  id: string;
  title: string;
  stateVersion?: number;
  cover?: string;
  status: 'draft' | 'generating' | 'completed';
  updatedAt: number;
  chapterCount: number;
  novelChapterCount?: number;
  shotCount: number;
  script?: string;
  scriptDocument?: {
    id: string;
    projectId: string;
    title: string;
    contentMarkdown?: string;
    contentJson?: Record<string, unknown> | unknown[];
    rawText?: string | null;
    source?: 'manual' | 'ai' | 'imported' | 'converted' | 'legacy' | string;
    version?: number;
    status?: string;
    createdAt?: string | number;
    updatedAt?: string | number;
  } | null;
  markdownDocuments?: Array<{
    id: string;
    projectId: string;
    kind: 'novel' | 'outline' | 'script' | string;
    title: string;
    contentMarkdown?: string;
    content_markdown?: string;
    hasContent?: boolean;
    has_content?: boolean;
    contentLength?: number;
    content_length?: number;
    derivedJson?: Record<string, unknown> | unknown[] | string;
    derived_json?: Record<string, unknown> | unknown[] | string;
    source?: string;
    version?: number;
    status?: string;
    createdAt?: string | number;
    updatedAt?: string | number;
  }>;
  markdownFiles?: Array<{
    id: string;
    projectId?: string;
    project_id?: string;
    filePath?: string;
    file_path?: string;
    kind: 'foundation' | 'settings' | 'detailed_outline' | 'generic' | string;
    title: string;
    contentMarkdown?: string;
    content_markdown?: string;
    hasContent?: boolean;
    has_content?: boolean;
    contentLength?: number;
    content_length?: number;
    derivedJson?: Record<string, unknown> | unknown[] | string;
    derived_json?: Record<string, unknown> | unknown[] | string;
    source?: string;
    version?: number;
    status?: string;
    updatedAt?: string | number;
    updated_at?: string | number;
  }>;
  novel?: string;         // 小说正文
  videoUrl?: string;
  projectType?: 'manju' | 'commentary' | 'manga' | string;
  selectedTemplateId?: string;
  selectedTemplateName?: string;
  selectedDecisionId?: string;
  selectedDecisionLabel?: string;
  currentWorkflowStage?: string;
  currentWorkflowStageLabel?: string;
  selectedExportFormat?: string;
  videoConfirmed?: boolean;
  videoConfirmedAt?: number;
  voiceoverConfirmed?: boolean;
  voiceoverConfirmedAt?: number;
  galleryConfirmedShotIds?: string[];
  activeSkillId?: string;
  activeSkillIds?: string[];
  activeExpertId?: string;
  requirementData?: string;
  createdAt?: number;
  /** Loaded with project details; excluded from browser persistence. */
  canvasLayout?: {
    nodes?: CanvasNode[];
    edges?: import('@xyflow/react').Edge[];
    viewport?: import('@xyflow/react').Viewport | null;
  } | null;
  canvasMedia?: CanvasMediaEntry[];
}

export interface CanvasMediaEntry {
  path: Array<string | number>;
  value: unknown;
}

// ============================================================
// Chapter / Container storyboard data model
// ============================================================
export interface Shot {
  id: string;
  chapterIndex: number;
  shotIndex: number;
  description: string;
  prompt: string;
  imageUrl?: string;
  storyboardUrl?: string;
  storyboardPrompt?: string;
  storyboardFrames?: string[];
  storyboardModel?: string;
  storyboardResolution?: string;
  storyboardReferenceImages?: Array<{
    kind: string;
    name: string;
    assetId?: string;
    resourceId?: string;
    url: string;
    prompt?: string;
    status?: string;
    characterId?: string;
    characterStageId?: string;
    version?: string;
  }>;
  storyboardReferenceHash?: string;
  storyboardReferenceSnapshot?: Record<string, unknown>;
  storyboardGenerationKey?: string;
  status: 'pending' | 'generating' | 'completed' | 'failed';
  characterIds: string[];
  characterStageIds?: string[];
  dialogue?: string;
  shotType?: string;
  cameraAngle?: string;
  notes?: string;
  scene?: string;
  props?: string;
  narration?: string;
  sound?: string;
  motion?: string;
  cameraMovement?: string;
  focalLength?: string;
  composition?: string;
  action?: string;
  lighting?: string;
  animationChain?: string;
  physicsDetail?: string;
  styleConsistency?: string;
  energyLevel?: string;
  transition?: string;
  chapterId?: string;
  sceneId?: string;
  title?: string;
  /** 图片宽度（默认 480） */
  width?: number;
  /** 图片高度（默认 480） */
  height?: number;
  /** 秒数（AI 生成，默认 3s） */
  duration?: number;
  /** 图片模型名（自动填充） */
  modelName?: string;
  /** 配音音色（自动填充） */
  voiceType?: string;
  audioUrl?: string;
  /** 参考图 Asset ID 列表 */
  referenceImageIds?: string[];
  referenceImages?: string[];
  referenceSources?: Array<Record<string, unknown>>;
  videoPrompt?: string;
  videoEffect?: Record<string, unknown>;
  storyboardSpec?: Record<string, unknown>;
}

export interface Chapter {
  id?: string;
  index: number;
  title: string;
  shots: Shot[];
  description?: string;
}

/** Execution status for pipeline / workflow nodes */
export const NodeStatus = {
  IDLE: 'idle',
  QUEUED: 'queued',
  RUNNING: 'running',
  SUCCESS: 'success',
  ERROR: 'error',
  BLOCKED: 'blocked',
} as const;

export type NodeStatus = (typeof NodeStatus)[keyof typeof NodeStatus];

/** UI status indicator for canvas nodes (badge overlay) */
export type NodeUIStatus = 'idle' | 'generating' | 'completed' | 'failed';

// ============================================================
// Canvas node type union (all node types)
// ============================================================
export type CanvasNodeType =
  | 'frameNode'
  | 'shotContainer'
  | 'shotNode'
  | 'chapterNode'
  | 'imageNode'
  | 'videoNode'
  | 'audioNode'
  | 'textNode'
  | 'storyboardTableNode';

/** A compact, persisted reference to an upstream canvas node. */
export interface CanvasInputClip {
  id: string;
  nodeType: string;
  label: string;
  kind: 'image' | 'video' | 'audio' | 'text' | 'shot' | 'table';
  url?: string;
  thumbnailUrl?: string;
  text?: string;
  assetIds?: string[];
}

// ============================================================
// Canvas node data interfaces (one per type)
// ============================================================

/** Persisted controls shared by the node-level AI composer. */
export type CanvasStyleScope = 'node' | 'project' | 'inherit';

export interface CanvasStyleBinding {
  styleScope?: CanvasStyleScope;
  styleId?: string;
  styleName?: string;
  stylePrompt?: string;
  style?: string;
  styleReferenceImageUrl?: string;
  styleLock?: string;
  styleLockHash?: string;
  projectStyleLock?: string;
  projectStyleReferenceImage?: string;
}

export interface CanvasComposerState {
  prompt?: string;
  model?: string;
  spec?: string;
  aspectRatio?: string;
  marked?: boolean;
  styleScope?: CanvasStyleScope;
  style?: string;
  styleId?: string;
  styleName?: string;
  stylePrompt?: string;
  styleReferenceImageUrl?: string;
  styleLock?: string;
  styleLockHash?: string;
  projectStyleLock?: string;
  projectStyleReferenceImage?: string;
  camera?: string;
  effect?: string;
  role?: string;
  roleId?: string;
  characterId?: string;
  characterImageUrl?: string;
  scene?: string;
  sceneId?: string;
  sceneImageUrl?: string;
  referenceAssetId?: string;
  referenceAssetIds?: string[];
  referenceImageId?: string;
  referenceImageIds?: string[];
  referenceImages?: string[];
  referenceName?: string;
  referenceUrl?: string;
  referenceImageUrl?: string;
  referenceVideoUrl?: string;
  referenceAudioUrl?: string;
  audioUrl?: string;
  sourceNodeIds?: string[];
  inputNodeIds?: string[];
  lastJobId?: string;
  sourceNodeTypes?: string[];
  inputClips?: CanvasInputClip[];
}

/** A persisted batch container created by script/storyboard conversion. */
export interface FrameNodeData extends Record<string, unknown> {
  type: 'frameNode';
  title: string;
  frameKey: string;
  chapterId?: string;
  childNodeIds?: string[];
  imageNodeIds?: string[];
  videoNodeIds?: string[];
  width: number;
  height: number;
  collapsed?: boolean;
  source?: string;
}

/** A single storyboard container rendered as a canvas node */
export interface ShotContainerData extends Record<string, unknown>, CanvasComposerState {
  type: 'shotContainer';
  shotId: string;
  shotIds?: string[];
  imageUrl?: string;
  imageUrls?: string[];
  storyboardUrl?: string;
  storyboardPrompt?: string;
  storyboardFrames?: string[];
  storyboardModel?: string;
  storyboardResolution?: string;
  storyboardReferenceImages?: Array<{
    kind: string;
    name: string;
    assetId?: string;
    resourceId?: string;
    url: string;
    prompt?: string;
    status?: string;
    version?: string;
  }>;
  storyboardReferenceHash?: string;
  storyboardReferenceSnapshot?: Record<string, unknown>;
  storyboardGenerationKey?: string;
  sceneId?: string;
  previousImageUrl?: string;
  description: string;
  title?: string;
  expanded?: boolean;
  width: number;
  height: number;
}

/** An image asset on the canvas */
export interface ImageNodeData extends Record<string, unknown>, CanvasComposerState {
  type: 'imageNode';
  src: string;
  alt?: string;
  width: number;
  height: number;
  status?: NodeUIStatus;
  errorMessage?: string;
}

/** A video asset on the canvas */
export interface VideoNodeData extends Record<string, unknown>, CanvasComposerState {
  type: 'videoNode';
  src: string;
  poster?: string;
  width: number;
  height: number;
  autoplay?: boolean;
  muted?: boolean;
  status?: NodeUIStatus;
  errorMessage?: string;
}

/** An audio asset on the canvas */
export interface AudioNodeData extends Record<string, unknown>, CanvasComposerState {
  type: 'audioNode';
  src: string;
  videoUrl?: string;
  duration?: number;
  width: number;
  height: number;
  status?: NodeUIStatus;
  errorMessage?: string;
}

/** A text / annotation node on the canvas */
export interface TextNodeData extends Record<string, unknown>, CanvasComposerState {
  type: 'textNode';
  text: string;
  fontSize: number;
  fontWeight?: number;
  fontStyle?: 'normal' | 'italic';
  textDecoration?: 'none' | 'underline';
  color?: string;
  width: number;
  height?: number;
}

/** Shared canvas node metadata carried by storyboard nodes for highlighter state. */
export interface StoryboardNodeHighlighterData extends Record<string, unknown> {
  shotIds?: string[];
  shotId?: string;
}

/** A single row in the storyboard table node — represents one shot. */
export interface StoryboardTableRow {
  id: string;
  shotNo: number;
  shotId?: string;
  chapterIndex?: number;
  duration?: string;
  description: string;
  scene: string;
  sceneId?: string;
  chapterId?: string;
  characters: string;
  characterIds?: string[];
  characterStageIds?: string[];
  props: string;
  dialogue: string;
  dialogueLines?: Array<{
    speaker: string;
    mode?: 'dialogue' | 'os' | 'vo' | 'narrator';
    text: string;
    emotion?: string;
  }>;
  narration?: string;
  sound?: string;
  prompt: string;
  cameraAngle: string;
  shotType?: string;
  focalLength?: string;
  motion?: string;
  cameraMovement?: string;
  lighting?: string;
  composition?: string;
  action?: string;
  animationChain?: string;
  physicsDetail?: string;
  styleConsistency?: string;
  energyLevel?: string;
  transition?: string;
  imageUrl?: string;
  storyboardUrl?: string;
  storyboardPrompt?: string;
  storyboardFrames?: string[];
  storyboardModel?: string;
  storyboardReferenceHash?: string;
  promptComposition?: 'llm' | 'manual' | 'legacy';
  videoPromptComposition?: 'llm' | 'manual' | 'legacy';
  storyboardReferenceImages?: Array<{
    kind?: string;
    name?: string;
    assetId?: string;
    resourceId?: string;
    url: string;
    prompt?: string;
    status?: string;
    characterId?: string;
    characterStageId?: string;
    version?: string;
  }>;
  referenceImageIds?: string[];
  referenceImages?: string[];
  excludedReferenceIds?: string[];
  excludedReferenceClipIds?: string[];
  inputClips?: CanvasInputClip[];
  videoUrl?: string;
  videoModel?: string;
  videoPrompt?: string;
  videoEffect?: Record<string, unknown>;
  aspectRatio?: string;
  referenceImageUrl?: string;
  referenceVideoUrl?: string;
  audioUrl?: string;
}

/** A storyboard table node on the canvas — a table of shots with detailed columns. */
export interface StoryboardTableNodeData extends Record<string, unknown>, CanvasComposerState {
  type: 'storyboardTableNode';
  chapterId?: string;
  shotIds?: string[];
  title: string;
  rows: StoryboardTableRow[];
  width: number;
  height: number;
  compact?: boolean;
  prompt?: string;
  model?: string;
  spec?: string;
  aspectRatio?: string;
  marked?: boolean;
}

/** Compatibility data for nodes persisted by the older AI/canvas pipeline. */
export interface LegacyCanvasNodeData extends Record<string, unknown> {
  type: 'shotNode' | 'chapterNode';
  kind?: string;
  title?: string;
  label?: string;
  description?: string;
  content?: string;
  chapterContent?: string;
  previewSummary?: string;
  chapterIndex?: number;
  subtitle?: string;
  prompt?: string;
  composition?: string;
  shotType?: string;
  camera?: string;
  sceneId?: string | number;
  chapterId?: string | number;
  shotId?: string | number;
  width?: number;
  height?: number;
}

// ============================================================
// Discriminated union of all canvas node data
// ============================================================
export type CanvasNodeData =
  | FrameNodeData
  | ShotContainerData
  | ImageNodeData
  | VideoNodeData
  | AudioNodeData
  | TextNodeData
  | StoryboardTableNodeData
  | LegacyCanvasNodeData;

/** Alias used by React Flow node type registry — parentId enables nested groups */
export type CanvasNode = import('@xyflow/react').Node<CanvasNodeData> & {
  parentId?: string;
};
/** Generic alias for a specific React Flow node shape */
export type CanvasFlowNode<T extends CanvasNodeData = CanvasNodeData> = import('@xyflow/react').Node<T> & {
  parentId?: string;
};

// ============================================================
// Asset Library (draggable items in the left panel)
// ============================================================
export interface AssetLibraryItem {
  id: string;
  label: string;
  category: string;
  thumbnailUrl?: string;
  gradient?: string;
  nodeType: CanvasNodeType;
  nodeData: Partial<CanvasNodeData>;
}

// ============================================================
// Asset Library — runtime asset model (user-uploaded / generated)
// ============================================================
export type AssetType = 'image' | 'video' | 'audio' | '3d' | 'document';

export interface AssetItem {
  id: string;
  type: AssetType;
  name: string;
  url: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  duration?: number;
  fileSize?: number;
  createdAt: number;
  tags?: string[];
  category?: string;
  threeViewFront?: string;
  threeViewSide?: string;
  threeViewBack?: string;
}

import type { Node, Edge } from '@xyflow/react';

// ============================================================
// Undo/Redo Snapshot (canvas state for undo/redo stack)
// Stores serialized node/edge/viewport state
// ============================================================
export interface UndoSnapshot {
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
  viewport: { x: number; y: number; zoom: number } | null;
}

// ============================================================
// Canvas Layout Templates
// ============================================================
export interface CanvasTemplate {
  id: string;
  name: string;
  nodeCount: number;
  createdAt: number;
}

// ============================================================
// Alignment Guides
// ============================================================
export interface AlignmentGuide {
  type: 'horizontal' | 'vertical';
  position: number;
  start: number;
  end: number;
}

// ============================================================
// Context Menu
// ============================================================
export interface ContextMenuPosition {
  x: number;
  y: number;
  parentId?: string;
}

// ============================================================
// Relation System — semantic edge types for creative pipelines
// ============================================================
export type RelationType =
  | 'sequence'       // A comes before B in narrative order
  | 'text_to_shot'   // TextNode describes/shapes a container node
  | 'derived_from'   // A was generated or derived from B
  | 'generated_image' // A shot produced an image node
  | 'generated_video' // An image or shot produced a video node
  | 'reference'      // Image/Video node serves as reference
  | 'parent_child'   // Parent-child containment (Chapter → Shot)
  | 'version_of'     // Iteration or variant
  | 'inspiration'    // Creative inspiration source
  | 'input_output'   // Output of A is input for B
  | 'feedback'       // Review/feedback relation
  | 'related';       // Generic related/loose association

export interface RelationMeta {
  type: RelationType;
  label?: string;        // User-visible short label
  strength?: number;     // 0-1 confidence/relevance score
  color?: string;        // Override color for the edge
  dashed?: boolean;      // Dashed or solid line
  metadata?: Record<string, unknown>;
  /** Lens-language annotation: how the transition between shots looks */
  transitionType?: 'cut' | 'fade' | 'dissolve' | 'wipe' | 'zoom';
  /** Camera motion during the transition */
  cameraMotion?: 'push' | 'pull' | 'pan' | 'tilt' | 'track';
  /** Transition duration in seconds */
  duration?: number;
  /** Free-form lens language description */
  lensDescription?: string;
}

// ============================================================
// Node AI Context — per-node AI assistant state
// ============================================================
export interface NodeAIContext {
  lastActionId?: string;
  lastActionResult?: string;
  progress?: { status: 'idle' | 'running' | 'done' | 'error'; message?: string; percent?: number };
  suggestions?: string[];
}

// ============================================================
// AgentLoop Tool Call Steps (execution trace)
// ============================================================
export interface ToolCallStep {
  type: 'tool_call' | 'tool_result';
  tool: string;
  args?: Record<string, unknown>;
  content?: string;
}

export interface ResourceDescriptor {
  id: string;
  kind: string;
  title: string;
  href: string;
  panel?: string | null;
  source?: string;
  meta?: string;
  source_ids?: string[];
  sourceIds?: string[];
  file_paths?: string[];
  filePaths?: string[];
}

export type ChatTimelineKind = 'message' | 'tool_call' | 'tool_result';

export interface ChatTimelineBase {
  id: string;
  createdAt: number;
  seq?: number;
  /** Canonical runtime scope used to keep repeated run-local coordinates distinct. */
  runId?: string;
  /** Owning runtime coordinates for canonical surface/tool projection. */
  turn?: number;
  step?: number;
  /** Last canonical event cursor applied to this surface item. */
  lastEventSeq?: number;
  /** Prevent late chunks from reopening a finalized assistant message. */
  surfaceFinalized?: boolean;
  /** Assistant output was finalized because the run was interrupted. */
  partial?: boolean;
  /** Identifies which event projection produced this item. */
  source?: 'canonical' | 'legacy' | 'local';
  /** Explicit surface projection. Internal runtime nodes must not render. */
  visibility?: 'visible' | 'internal';
}

export interface ChatMessageTimelineItem extends ChatTimelineBase {
  kind: 'message';
  role: MessageRole;
  content: string;
  steps?: ToolCallStep[];
  mentions?: string[];
}

export interface ChatToolCallTimelineItem extends ChatTimelineBase {
  kind: 'tool_call';
  toolCallId?: string;
  tool: string;
  args?: Record<string, unknown>;
  status?: 'running' | 'done' | 'error';
  result?: string;
  detail?: Record<string, unknown>;
  summary?: string;
}

export interface ChatToolResultTimelineItem extends ChatTimelineBase {
  kind: 'tool_result';
  toolCallId?: string;
  tool: string;
  content: string;
  detail?: Record<string, unknown>;
  summary?: string;
  cardType?: string;
  cardData?: Record<string, unknown>;
  interaction?: Record<string, unknown>;
  resources?: ResourceDescriptor[];
}

export type ChatTimelineItem =
  | ChatMessageTimelineItem
  | ChatToolCallTimelineItem
  | ChatToolResultTimelineItem;

// ============================================================
// Rich Content Card System (chat message embedded cards)
// ============================================================

/** Rich card types that can appear in chat messages */
export type RichCardType =
  | 'link'
  | 'script'
  | 'storyboard_table'
  | 'image_gallery'
  | 'voiceover'
  | 'progress'
  | 'confirm'
  | 'tool_progress'
  | 'video_preview'
  | 'export_result'
  | 'character_manager'
  | 'scene_manager'
  | 'template_selector'
  | 'requirement'
  | 'task'
  | 'error'
  | 'setting_options';

/** Generic card action button */
export interface CardAction {
  id: string;
  label: string;
  icon?: string;
  variant: 'primary' | 'secondary' | 'ghost' | 'danger';
}

/** Base shape of a rich card payload */
export interface RichCardPayload {
  type: RichCardType;
  title: string;
  subtitle?: string;
  status: 'generating' | 'ready' | 'confirmed' | 'rejected';
  data: Record<string, unknown>;
  actions?: CardAction[];
}

// ============================================================
// Chat Messages (right-panel AI assistant)
// ============================================================
export type MessageRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  /** Optional timestamp for display */
  createdAt?: number;
  /** References to shots / nodes mentioned in this message */
  mentions?: string[];
  /** AgentLoop execution trace steps (tool_call → tool_result chain) */
  steps?: ToolCallStep[];
}

export interface ChatThread {
  id: string;
  title?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

// ============================================================
// Node Action System (action registry & event contracts)
// ============================================================
export type NodeActionId = string;

export interface NodeAction {
  id: NodeActionId;
  label: string;
  icon: string;
  description?: string;
  nodeTypes: CanvasNodeType[];  // which node types this action applies to
  minNodes?: number;  // minimum nodes selected (1 or 2)
  isBatch?: boolean;  // true = batch operation, applies to all selected nodes of matching type
  batchActionId?: string;  // the single-node action to execute for each node in the batch
}

export interface NodeActionEvent {
  actionId: NodeActionId;
  nodeIds: string[];
  nodeData: CanvasNodeData[];
}

// ============================================================
// Provider / Model Configuration (右侧面板模型配置)
// ============================================================

/** 单个能力槽位或任务路由的配置 */
export interface ModelCandidate {
  source_id?: string | null;
  model_name: string;
  manual_model?: boolean;
}

export interface ModelSlotConfig {
  provider_id?: string | null;
  base_url: string | null;
  base_urls?: string[];
  api_key: string | null;
  api_path?: string | null;
  request_type?: string | null;
  reply_type?: string | null;
  capability?: 'text' | 'image' | 'video' | 'tts' | 'embedding';
  protocol?: 'openai-compatible' | 'anthropic' | 'images/generations' | 'videos/generations' | 'audio/speech' | 'embeddings' | 'comfyui';
  /** ComfyUI graph template. Placeholders: {{prompt}} {{image}} {{duration}} {{aspect_ratio}} {{seed}}. */
  workflow_json?: Record<string, unknown> | null;
  local_mode?: boolean;
  manual_model?: boolean;
  clear_api_key?: boolean;
  qualities?: string[];
  quality_map?: Record<string, string>;
  supports_n?: boolean | null;
  response_format?: string | null;
  reference_image_field?: string | null;
  model_name: string;
  model_options: string[];
  selected_models: string[];
  model_candidates?: ModelCandidate[];
  source_id?: string | null;
}

export type ProviderSlotKey = 'text' | 'image' | 'video';

export interface ModelSourceConfig {
  id: string;
  name: string;
  /** @deprecated Sources are not capability-scoped. */
  slots?: ProviderSlotKey[];
  slot?: ProviderSlotKey;
  provider_id?: string | null;
  base_url: string | null;
  api_path?: string | null;
  request_type?: string | null;
  reply_type?: string | null;
  capability?: 'text' | 'image' | 'video' | 'tts' | 'embedding';
  protocol?: 'openai-compatible' | 'anthropic' | 'images/generations' | 'videos/generations' | 'audio/speech' | 'embeddings' | 'comfyui';
  /** ComfyUI graph template. Placeholders: {{prompt}} {{image}} {{duration}} {{aspect_ratio}} {{seed}}. */
  workflow_json?: Record<string, unknown> | null;
  local_mode?: boolean;
  enabled?: boolean;
  manual_model?: boolean;
  catalog_sync_mode?: 'merge' | 'replace';
  qualities?: string[];
  quality_map?: Record<string, string>;
  supports_n?: boolean | null;
  response_format?: string | null;
  reference_image_field?: string | null;
  api_key: string | null;
  clear_api_key?: boolean;
  clear_catalog?: boolean;
  model_options: string[];
  manual_models?: string[];
  disabled_models?: string[];
  model_notes?: Record<string, string>;
  model_tags?: Record<string, string[]>;
  updated_at?: string | null;
  catalog_version?: string | null;
  catalog_fingerprint?: string | null;
  catalog_updated_at?: string | null;
  test_status?: string | null;
  test_message?: string | null;
  last_test_at?: string | null;
  last_test_latency_ms?: number | null;
  configured?: boolean;
}

export type ProviderTaskKey =
  | 'chat_orchestrator'
  | 'requirement_collection'
  | 'outline_generation'
  | 'detailed_outline_generation'
  | 'detailed_outline_rewrite'
  | 'novel_generation'
  | 'novel_rewrite'
  | 'novel_essence'
  | 'script_generation'
  | 'script_rewrite'
  | 'novel_to_script'
  | 'storyboard_generation'
  | 'visual_prompt_generation'
  | 'image_generation'
  | 'video_generation';

/** 所有能力槽位和任务级覆盖配置 */
export interface ProviderConfigData {
  text: ModelSlotConfig;
  image: ModelSlotConfig;
  video: ModelSlotConfig;
  sources: ModelSourceConfig[];
  defaults: Partial<Record<ProviderSlotKey, string>>;
  default_models?: Partial<Record<ProviderSlotKey, ModelSlotConfig>>;
  tasks: Partial<Record<ProviderTaskKey, ModelSlotConfig>>;
}

export interface ProviderPreset {
  id: string;
  name: string;
  base_url: string;
  slots: Partial<Record<ProviderSlotKey, string[]>>;
}

// ============================================================
// Prompt Templates
// ============================================================
export interface PromptTemplate {
  id: string;
  name: string;
  description?: string;
  category: 'style' | 'camera' | 'character' | 'scene' | 'lighting';
  template: string;
  tags: string[];
  isPublic: boolean;
  isBuiltin: boolean;
  userId?: string;
  createdAt: number;
}

export interface PromptTemplateCreate {
  name: string;
  description?: string;
  category: string;
  template: string;
  tags?: string[];
  isPublic?: boolean;
}

export interface PromptTemplateUpdate {
  name?: string;
  description?: string;
  category?: string;
  template?: string;
  tags?: string[];
  isPublic?: boolean;
}

export interface PromptTemplateApplyRequest {
  variables: Record<string, string>;
}

export interface PromptTemplateApplyResponse {
  prompt: string;
}

// ============================================================
// Structured Style Knowledge
// ============================================================
export interface StyleKnowledge {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  business_types: string[];
  tags: string[];
  visual: Record<string, unknown>;
  cinematography: Record<string, unknown>;
  animation: Record<string, unknown>;
  brand: Record<string, unknown>;
  continuity: Record<string, unknown>;
  prompt_blocks: Record<string, unknown>;
  negative_rules: string[];
  model_adapters: Record<string, unknown>;
  evidence: Array<Record<string, unknown>>;
  confidence: number;
  quality_score?: number | null;
  status: string;
  version: number;
  is_public: boolean;
  library_namespace?: 'legacy' | 'distilled' | 'manual' | 'generated' | string;
  preview_image_url?: string | null;
  preview_generated_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GeneratedStyleBatch {
  brief: string;
  prompt_generator: string;
  library_namespace: string;
  count: number;
  styles: StyleKnowledge[];
  showcase: Record<string, unknown>;
}

export interface CompiledStyleKnowledge {
  context: Record<string, unknown>;
  style_card: {
    id: string;
    name: string;
    style_id?: string;
    style_bundle_id?: string;
    style_source_ids?: string[];
    visual_style: string;
    color_palette: string[];
    motifs: string[];
    negative_prompt: string;
    cinematography: Record<string, unknown>;
    animation: Record<string, unknown>;
    brand: Record<string, unknown>;
    continuity: Record<string, unknown>;
    prompt_block: Record<string, unknown>;
    prompt_blocks?: Record<string, unknown>;
    style_reference_prompt?: string;
    model_adapter: Record<string, unknown>;
    style_lock?: string;
    style_lock_hash?: string;
    style_lock_version?: number;
  };
}

// ============================================================
// Skill
// ============================================================
export type SkillDomain = 'novel' | 'comic' | 'shared';

export interface Skill {
  id: string;
  name: string;
  description?: string;
  user_guide?: string;
  /** Canonical human-editable Skill document. */
  content_markdown?: string;
  prompt_overrides: Record<string, string>;
  is_builtin: boolean;
  is_public: boolean;
  category: string;
  domain?: SkillDomain;
  tags?: string[];
  forked_from?: string;
  user_id?: string;
  is_owner?: boolean;
  created_at: string;
  updated_at: string;
  guidance?: Record<string, any>;
  /** Abstract craft patterns extracted from a source work; never the source text. */
  essence_profile?: Record<string, unknown>;
  guidance_version?: string;
  files?: SkillFile[];
}

export interface SkillFile {
  id: string;
  skill_id: string;
  filename: string;
  content: string;
  created_at: string;
}

export interface SkillCreate {
  name: string;
  description?: string;
  user_guide?: string;
  content_markdown?: string;
  prompt_overrides?: Record<string, string>;
  category?: string;
  domain?: SkillDomain;
  tags?: string[];
  is_public?: boolean;
  essence_profile?: Record<string, unknown>;
}

export interface SkillUpdate {
  name?: string;
  description?: string;
  user_guide?: string;
  content_markdown?: string;
  prompt_overrides?: Record<string, string>;
  category?: string;
  domain?: SkillDomain;
  tags?: string[];
  is_public?: boolean;
  essence_profile?: Record<string, unknown>;
}

export interface OverrideKeyInfo {
  key: string;
  description: string;
  category: string;
  category_label: string;
  has_override: boolean;
  override_text: string;
  default_text: string;
  default_length: number;
  override_length: number;
}

export interface SkillPreview {
  skill: Skill;
  overrides: OverrideKeyInfo[];
}

// ============================================================
// Expert
// ============================================================
export interface Expert {
  id: string;
  name: string;
  avatar: string;
  specialty: string;
  bio: string;
  rating: number;
  review_count: number;
  available: boolean;
  gradient: string;
  is_builtin: boolean;
  project_count: number;
  /** 关联的 Skill 列表（由前端填充） */
  skills?: ExpertSkill[];
  guidance?: Record<string, any>;
}

export interface ExpertSkill {
  id: string;
  name: string;
  description: string;
  category: string;
  is_builtin: boolean;
  override_count: number;
  sort_order?: number;
}

export interface ExpertCreate {
  name: string;
  avatar?: string;
  specialty?: string;
  bio?: string;
  gradient?: string;
  is_public?: boolean;
}

export interface ExpertUpdate {
  name?: string;
  avatar?: string;
  specialty?: string;
  bio?: string;
  rating?: number;
  review_count?: number;
  available?: boolean;
  gradient?: string;
  is_public?: boolean;
}

// ============================================================
// Character Library
// ============================================================
export type CharacterRole = 'protagonist' | 'antagonist' | 'supporting';

export interface CharacterLibraryItem {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  role: CharacterRole;
  traits: string[];
  imageUrl?: string;
  confirmed: boolean;
  referenceImageIds: string[];
  artStyle?: string;
  colorPalette: string[];
  clothingStyle?: string;
  createdAt: number;
  updatedAt?: number;
  stages?: CharacterStageLibraryItem[];
}

export interface CharacterStageLibraryItem {
  id: string;
  projectId: string;
  characterId: string;
  name: string;
  stageKey: string;
  description?: string;
  age?: string;
  appearance?: string;
  clothingStyle?: string;
  ornaments: string[];
  chapterIds: string[];
  chapterStart?: number;
  chapterEnd?: number;
  imageUrl?: string;
  confirmed: boolean;
  referenceImageIds: string[];
  createdAt: number;
  updatedAt?: number;
}

// ============================================================
// Scene Library
// ============================================================
export interface SceneLibraryItem {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  timeOfDay?: string;
  mood?: string;
  characterIds: string[];
  characterStageIds?: string[];
  imageUrl?: string;
  referenceImageIds?: string[];
  confirmed: boolean;
  createdAt: number;
  updatedAt?: number;
}

// ============================================================
// Mood Board
// ============================================================
export interface MoodBoardItem {
  id: string;
  projectId: string;
  assetId?: string;
  imageUrl: string;
  label: string;
  tags: string[];
  position: number;
  createdAt: string;
}

// ============================================================
// Collaboration - Share Links
// ============================================================
export interface ShareLink {
  id: string;
  projectId: string;
  token: string;
  isEditable: boolean;
  expiresAt: string | null;  // ISO string or null for permanent
  createdAt: string;
  createdBy: string;
}

export interface ShareLinkCreate {
  isEditable?: boolean;
  expiresIn?: number | null;  // hours, or null for permanent
}

// ============================================================
// Collaboration - Project Members
// ============================================================
export type MemberRole = 'editor' | 'viewer' | 'commenter';

export interface ProjectMember {
  id: string;
  projectId: string;
  userId: string;
  role: MemberRole;
  invitedBy: string;
  createdAt: string;
  // Populated fields from user join
  email?: string;
  nickname?: string;
  avatar?: string;
}

export interface ProjectMemberInvite {
  email: string;
  role: MemberRole;
}

// ============================================================
// Collaboration - Comments
// ============================================================
export interface Comment {
  id: string;
  projectId: string;
  shotId: string | null;
  nodeId: string | null;
  userId: string;
  content: string;
  parentId: string | null;  // For replies
  timeSeconds?: number | null;
  chapterTitle?: string;
  shotDescription?: string;
  dialogue?: string;
  createdAt: string;
  // Populated fields from user join
  userName?: string;
  userAvatar?: string;
}

export interface CommentCreate {
  shotId?: string;
  nodeId?: string;
  content: string;
  parentId?: string;  // For replies
  timeSeconds?: number;
}
