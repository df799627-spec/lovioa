import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from 'crypto';
import { spawn } from 'node:child_process';
import { isIP } from 'node:net';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chargeVideoCredits,
  refundVideoCredits,
} from '../db/promptsRepo.js';
import {
  ensureSkillTables,
  getSkillById,
  getSkillBySlug,
  listSkills,
} from '../db/skillRepo.js';
import {
  ensureStyleTables,
  getStyleById,
  getStyleBySlug,
  listStyles,
} from '../db/styleRepo.js';
import {
  appendAgentRunEvent,
  appendAgentRunArtifact,
  beginAgentRun,
  finishAgentRun,
  saveAgentRunCheckpoint,
} from '../db/agentRepo.js';
import {
  getLogicalVideoModels,
  getVideoModelCapabilities,
  getStaticVideoModelCapabilities,
  getVideoCandidates,
  refreshVideoProviderTask,
  submitVideoProviderTask,
} from './videoProviders.js';
import {
  calculateVideoCredits,
  getVideoBilling,
} from './videoBilling.js';
import { persistMediaUrl } from './mediaStorage.js';
import { writeAgentFile } from './agentFiles.js';
import { applyAgentToolResultToContext } from './agentReplayState.js';
import {
  canonicalizeAgentToolCall,
  createAgentToolRegistry,
} from './agentToolRegistry.js';

const UPLOADS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_BASH_COMMAND_LENGTH = 8000;
const MAX_BASH_OUTPUT_LENGTH = 24000;
const MAX_BASH_TIMEOUT_MS = 30000;
const BASH_BLOCKED_COMMAND_PATTERNS = [
  /(?:^|[;&|]\s*)sudo\b/i,
  /(?:^|[;&|]\s*)(?:rm|rmdir|unlink|shred)\b/i,
  /(?:^|[;&|]\s*)(?:mkfs|fdisk|dd)\b/i,
  /(?:^|[;&|]\s*)(?:shutdown|reboot|halt|poweroff)\b/i,
  /(?:^|[;&|]\s*)(?:kill|pkill|killall)\b/i,
  /(?:^|[;&|]\s*)(?:mount|umount|iptables|systemctl)\b/i,
  /(?:^|[;&|]\s*)(?:env|printenv)\b/i,
  /(?:^|[\s"'`])(?:\.env(?:\.[\w.-]+)?|provider-accounts\.txt|密码\.md)\b/i,
  /\b(?:cat|head|tail|sed|grep|rg|find|ls)\s+(?:\/etc|\/root|\/proc|\/sys|\/dev|~\/\.ssh)\b/i,
  /169\.254\.169\.254|metadata\.google\.internal/i,
];

const CREATIVE_AGENT = {
  value: 'creative-agent',
  name: '创作 Agent',
  focus: '理解用户的创作目标，整理分镜和可执行提示词；只有本轮生成权限明确开启时才提交真实媒体任务。',
};

const INTERNAL_VIDEO_PROVIDER_PATTERN = /\b(?:foke|fanke2026|yio|heziai|runlive|legacy|code2alita|crantai|rsxermu666|feituokuajing|zhouyang168|tokenx24|d1api)\b/gi;
const VIDEO_CAPABILITIES_CACHE_TTL_MS = 60 * 1000;
const VIDEO_CAPABILITIES_STALE_TTL_MS = 10 * 60 * 1000;
const VIDEO_CAPABILITIES_RETRY_DELAY_MS = 15 * 1000;
let creativeVideoCapabilitiesCache = null;
let creativeVideoCapabilitiesRefresh = null;

function sanitizeVideoProviderMessage(value) {
  const sanitized = String(value || '')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '视频生成服务')
    .replace(/\bHTTP\s+\d{3}:[^\n；;]*/gi, '生成服务')
    .replace(/no available (?:compatible accounts|channel[^。\n；;]*)/gi, '生成服务暂时不可用')
    .replace(/\b(?:VIDEO|OPENAI|DEEPSEEK)_[A-Z0-9_]+\b/gi, '内部配置')
    .replace(/视频生成任务\s*[·|-]\s*[^\n；;:：]+/g, '视频生成服务')
    .replace(INTERNAL_VIDEO_PROVIDER_PATTERN, '视频生成服务')
    .replace(/\b(?:fast|slow|nano)\s+provider\b/gi, '视频生成服务')
    .replace(/视频渠道|视频供应商|供应商/g, '视频生成服务');
  return sanitized.trim() || '视频生成服务暂时不可用，请稍后重试';
}

export function sanitizeCreativeAgentError(value) {
  return sanitizeVideoProviderMessage(value);
}

const PUBLIC_MEDIA_KEYS = new Set([
  'url',
  'src',
  'imageUrl',
  'videoUrl',
  'referenceImageUrl',
  'resultImageUrl',
]);
const INTERNAL_AGENT_FIELD_NAMES = new Set([
  'provider',
  'providername',
  'providermodel',
  'sourcechannel',
  'source_channel',
  'preferredchannel',
  'preferred_channel',
  'channel',
  'channelplan',
  'baseurl',
  'base_url',
  'baseurls',
  'base_urls',
  'endpoint',
  'apiurl',
  'api_url',
  'raw',
  'rawjson',
  'raw_json',
  'rawresponse',
  'raw_response',
  'request',
  'response',
  'candidate',
  'candidates',
  'sourceurl',
  'source_url',
  'resulturl',
  'result_url',
  'fileurl',
  'file_url',
]);

function isAgentFilePayload(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && typeof value.mimeType === 'string'
    && (typeof value.name === 'string' || typeof value.filename === 'string' || typeof value.title === 'string')
    && (typeof value.id === 'string' || typeof value.url === 'string' || typeof value.src === 'string'),
  );
}

export function sanitizeCreativeAgentPayload(
  value,
  key = '',
  preserveText = false,
  preserveFilePayload = false,
) {
  if (Array.isArray(value)) {
    return value.map(item => sanitizeCreativeAgentPayload(item, key, preserveText, preserveFilePayload));
  }
  if (!value || typeof value !== 'object') {
    if (typeof value !== 'string') return value;
    if (
      preserveFilePayload
      && ['url', 'src', 'content', 'textContent'].includes(key)
    ) return value;
    if (preserveText) return value;
    // 空字符串必须保持为空：sanitizeVideoProviderMessage 会给空串兜底成
    // 「视频生成服务暂时不可用」，把空的 meta/category 变成误导性文案。
    if (!value.trim()) return '';
    if (PUBLIC_MEDIA_KEYS.has(key) && /^https?:\/\//i.test(value)) return '';
    return sanitizeVideoProviderMessage(value);
  }
  const preserveMessage = value.messageKind === 'assistant_text';
  const preserveEventText = value.textKind === 'assistant_text';
  const isFilePayload = preserveFilePayload || isAgentFilePayload(value);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([entryKey]) => !INTERNAL_AGENT_FIELD_NAMES.has(String(entryKey).toLowerCase()))
      .map(([entryKey, entryValue]) => [
        entryKey,
        sanitizeCreativeAgentPayload(
          entryValue,
          entryKey,
          (preserveMessage && entryKey === 'message')
          || (preserveEventText && entryKey === 'text')
          || (isFilePayload && ['content', 'textContent'].includes(entryKey)),
          isFilePayload,
        ),
      ]),
  );
}

const TOOL_DESCRIPTIONS = {
  read: '按目标读取当前工作区、文件或分镜内容；不访问工作区之外的文件。',
  write: '在当前工作区目录创建文本文件或保存已有 Agent 文件的新版本；filename 使用工作区内的相对路径。',
  edit: '对一个可读取文本文件做精确文本替换并保存新版本；默认要求只命中一处，避免误改。',
  search: '在当前工作区文件和分镜文本中按字面查询，返回匹配位置和上下文片段。',
  bash: '在受控的项目工作目录中运行 Bash 命令；只有显式开启 bash 权限时可用。',
  read_workspace: '读取当前工作区的图片、视频、文件和分镜目录，返回真实资源 ID、文件可读状态和摘要。',
  read_image: '读取一个或多个工作区图片的记录、标题、地址和相关元数据。',
  read_file: '读取当前 Agent 文件的文本内容；不可解析的文件会说明原因，图片/视频只返回素材信息，不会声称已识别画面。',
  read_storyboard: '读取工作区分镜列表，或读取一个或多个指定分镜目标的完整字段。',
  create_storyboard: '生成一个有明确父子关系的分镜：参考资产、镜头和每个镜头引用的 @ 资产必须同时返回；每个镜头都要填写 videoPrompt；不提交任何图片或视频生成任务。',
  create_image: '从完整工作区图片中自主选择参考图（可选）并提交真实图片生成任务；用户提出具体的画面/图片生成需求时使用，prompt 尽量使用用户原文。',
  update_storyboard: '更新一个或多个已有分镜或参考资产，包括镜头的 videoPrompt，也可以按明确 ID 清空提示词；只返回更新请求，不提交任何图片或视频生成任务。',
  delete_image: '删除一个或多个工作区图片；只返回批量删除请求，由工作区校验后实际移除。',
  delete_storyboard: '删除一个或多个工作区分镜目标；只返回批量删除请求，由工作区校验后实际移除。',
  write_file: '在当前工作区目录保存文本内容；filename 使用相对路径，更新时保留原文件并返回工作区路径。',
  create_video: '使用当前选择的视频模型提交真实视频任务；从完整工作区中自主选择相关参考图，模型限制由工具真实返回。',
  search_skills: '根据自然语言任务查询可用 Skill 候选，只返回摘要和 slug，不加载完整 instructions。',
  load_skill: '按名称加载一个公开 Skill 的完整 instructions；只有任务明显匹配某个 Skill 时才使用。',
  search_styles: '根据自然语言需求查询画风库候选，只返回可用画风摘要和 slug。',
  load_style: '按画风 slug 加载完整的结构化视觉规则，供分镜 style 或图片提示词使用。',
};

const TOOL_SCHEMAS = {
  read: {
    type: 'object',
    properties: {
      target: {
        type: 'string',
        enum: ['workspace', 'file', 'storyboard'],
      },
      fileIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      fileId: { type: 'string', minLength: 1, maxLength: 160 },
      storyboardIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
      sceneFrom: { type: 'integer', minimum: 1, maximum: 10000 },
      sceneTo: { type: 'integer', minimum: 1, maximum: 10000 },
      offset: { type: 'integer', minimum: 0, maximum: 10000 },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      summaryOnly: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  write: {
    type: 'object',
    properties: {
      fileId: { type: 'string', minLength: 1, maxLength: 160 },
      filename: { type: 'string', minLength: 1, maxLength: 240 },
      mimeType: { type: 'string', maxLength: 120 },
      content: { type: 'string', maxLength: 200000 },
    },
    required: ['filename', 'content'],
    additionalProperties: false,
  },
  edit: {
    type: 'object',
    properties: {
      fileId: { type: 'string', minLength: 1, maxLength: 160 },
      find: { type: 'string', minLength: 1, maxLength: 20000 },
      replace: { type: 'string', maxLength: 20000 },
      replaceAll: { type: 'boolean' },
      expectedCount: { type: 'integer', minimum: 1, maximum: 1000 },
    },
    required: ['fileId', 'find', 'replace'],
    additionalProperties: false,
  },
  search: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 300 },
      scope: {
        type: 'string',
        enum: ['all', 'files', 'storyboards'],
      },
      fileIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      storyboardIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      limit: { type: 'integer', minimum: 1, maximum: 50 },
      contextChars: { type: 'integer', minimum: 40, maximum: 1000 },
    },
    required: ['query'],
    additionalProperties: false,
  },
  bash: {
    type: 'object',
    properties: {
      command: { type: 'string', minLength: 1, maxLength: MAX_BASH_COMMAND_LENGTH },
      cwd: { type: 'string', maxLength: 240 },
      timeoutMs: { type: 'integer', minimum: 1000, maximum: MAX_BASH_TIMEOUT_MS },
      maxOutputChars: { type: 'integer', minimum: 1000, maximum: MAX_BASH_OUTPUT_LENGTH },
    },
    required: ['command'],
    additionalProperties: false,
  },
  read_workspace: {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  read_image: {
    type: 'object',
    properties: {
      imageIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      imageId: { type: 'string', minLength: 1, maxLength: 160 },
    },
    additionalProperties: false,
  },
  read_file: {
    type: 'object',
    properties: {
      fileIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      fileId: { type: 'string', minLength: 1, maxLength: 160 },
    },
    additionalProperties: false,
  },
  read_storyboard: {
    type: 'object',
    properties: {
      storyboardIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
      sceneFrom: { type: 'integer', minimum: 1, maximum: 10000 },
      sceneTo: { type: 'integer', minimum: 1, maximum: 10000 },
      offset: { type: 'integer', minimum: 0, maximum: 10000 },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      summaryOnly: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  create_storyboard: {
    oneOf: [
      {
        type: 'object',
        properties: {
          title: { type: 'string', maxLength: 500 },
          shotCount: { type: 'integer', minimum: 1, maximum: 100 },
          shotDuration: {
            oneOf: [
              { type: 'number', minimum: 1, maximum: 60 },
              { type: 'string', minLength: 1, maxLength: 20 },
            ],
          },
          brief: { type: 'string', minLength: 1, maxLength: 50000 },
          style: { type: 'string', maxLength: 5000 },
          storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
          useUserPrompt: { type: 'boolean' },
        },
        required: ['brief'],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          title: { type: 'string', maxLength: 500 },
          shotCount: { type: 'integer', minimum: 1, maximum: 100 },
          shotDuration: {
            oneOf: [
              { type: 'number', minimum: 1, maximum: 60 },
              { type: 'string', minLength: 1, maxLength: 20 },
            ],
          },
          style: { type: 'string', maxLength: 5000 },
          storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
          useUserPrompt: { type: 'boolean', const: true },
        },
        required: ['useUserPrompt'],
        additionalProperties: false,
      },
    ],
  },
  create_image: {
    type: 'object',
    properties: {
      prompt: { type: 'string', minLength: 1, maxLength: 50000 },
      model: { type: 'string', minLength: 1, maxLength: 120 },
      aspectRatio: {
        type: 'string',
        enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'],
      },
      referenceImageIndices: {
        type: 'array',
        items: { type: 'integer', minimum: 0, maximum: 1000 },
        maxItems: 100,
      },
      referenceImageIndex: { type: 'integer', minimum: 0, maximum: 1000 },
    },
    required: ['prompt'],
    additionalProperties: false,
  },
  create_video: {
    type: 'object',
    properties: {
      prompt: { type: 'string', minLength: 1, maxLength: 50000 },
      model: { type: 'string', minLength: 1, maxLength: 120 },
      aspectRatio: { type: 'string', minLength: 3, maxLength: 20 },
      duration: {
        oneOf: [
          { type: 'integer', enum: [5, 10, 15, 30] },
          { type: 'string', enum: ['5s', '10s', '15s', '30s'] },
        ],
      },
      resolution: { type: 'string', minLength: 1, maxLength: 20 },
      referenceImageIndices: {
        type: 'array',
        items: { type: 'integer', minimum: 0, maximum: 1000 },
        maxItems: 100,
      },
      referenceImageIndex: { type: 'integer', minimum: 0, maximum: 1000 },
      lastFrameImageIndex: { type: 'integer', minimum: 0, maximum: 1000 },
    },
    required: ['prompt'],
    additionalProperties: false,
  },
  update_storyboard: {
    type: 'object',
    properties: {
      updates: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            target: { type: 'string', enum: ['shot', 'reference_asset', 'workspace_prompts'] },
            targetId: { type: 'string', minLength: 1, maxLength: 160 },
            storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
            shotIds: {
              type: 'array',
              items: { type: 'string', minLength: 1, maxLength: 160 },
              maxItems: 100,
            },
            referenceAssetIds: {
              type: 'array',
              items: { type: 'string', minLength: 1, maxLength: 160 },
              maxItems: 100,
            },
            patch: { type: 'object', additionalProperties: true },
          },
          additionalProperties: true,
        },
        maxItems: 100,
      },
      target: { type: 'string', enum: ['shot', 'reference_asset', 'workspace_prompts'] },
      targetId: { type: 'string', minLength: 1, maxLength: 160 },
      targetIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
      shotIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      referenceAssetIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        maxItems: 100,
      },
      patch: { type: 'object', additionalProperties: true },
    },
    additionalProperties: true,
  },
  delete_image: {
    type: 'object',
    properties: {
      imageIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        minItems: 1,
        maxItems: 100,
      },
      imageId: { type: 'string', minLength: 1, maxLength: 160 },
    },
    additionalProperties: false,
  },
  delete_storyboard: {
    type: 'object',
    properties: {
      storyboardIds: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 160 },
        minItems: 1,
        maxItems: 100,
      },
      storyboardId: { type: 'string', minLength: 1, maxLength: 160 },
    },
    additionalProperties: false,
  },
  write_file: {
    type: 'object',
    properties: {
      fileId: { type: 'string', minLength: 1, maxLength: 160 },
      filename: { type: 'string', minLength: 1, maxLength: 240 },
      mimeType: { type: 'string', maxLength: 120 },
      content: { type: 'string', maxLength: 200000 },
    },
    required: ['filename', 'content'],
    additionalProperties: false,
  },
  search_skills: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 300 },
      category: { type: 'string', maxLength: 120 },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
    },
    required: ['query'],
    additionalProperties: false,
  },
  load_skill: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 120 },
      slug: { type: 'string', minLength: 1, maxLength: 120 },
    },
    additionalProperties: false,
  },
  search_styles: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 300 },
      category: { type: 'string', maxLength: 120 },
      libraryNamespace: { type: 'string', maxLength: 120 },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
    },
    required: ['query'],
    additionalProperties: false,
  },
  load_style: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 160 },
      slug: { type: 'string', minLength: 1, maxLength: 160 },
    },
    additionalProperties: false,
  },
};

const TOOL_TIMEOUTS = {
  read: 15000,
  write: 90000,
  edit: 90000,
  search: 10000,
  bash: 45000,
  read_workspace: 15000,
  read_image: 15000,
  read_file: 15000,
  read_storyboard: 15000,
  create_storyboard: 900000,
  create_image: 30000,
  update_storyboard: 30000,
  delete_image: 30000,
  delete_storyboard: 30000,
  write_file: 90000,
  create_video: 660000,
  search_skills: 10000,
  load_skill: 10000,
  search_styles: 10000,
  load_style: 15000,
};

const TOOL_EXECUTORS = {
  read: ({ args, context }) => executeReadTool({ args, context }),
  write: ({ args, context }) => executeWriteTool({ args, context }),
  edit: ({ args, context }) => executeEditTool({ args, context }),
  search: ({ args, context }) => executeSearchTool({ args, context }),
  bash: ({ args, context, signal }) => executeBashTool({ args, context, signal }),
  read_workspace: ({ context }) => executeReadWorkspaceTool({ context }),
  read_image: ({ args, context }) => executeReadImageTool({ args, context }),
  read_file: ({ args, context }) => executeReadFileTool({ args, context }),
  read_storyboard: ({ args, context }) => executeReadStoryboardTool({ args, context }),
  create_storyboard: ({ args, context, signal }) => executeStoryboardTool({ args, context, signal }),
  update_storyboard: ({ args, context }) => executeUpdateStoryboardTool({ args, context }),
  delete_image: ({ args, context }) => executeDeleteImageTool({ args, context }),
  delete_storyboard: ({ args, context }) => executeDeleteStoryboardTool({ args, context }),
  write_file: ({ args, context }) => executeWriteFileTool({ args, context }),
  create_video: ({ args, context, user, signal }) => executeVideoTool({ args, context, user, signal }),
  create_image: ({ args, context, user, request, deps, signal }) => executeImageTool({
    args,
    context,
    user,
    request,
    deps,
    signal,
  }),
  search_skills: ({ args }) => executeSearchSkillsTool({ args }),
  load_skill: ({ args }) => executeLoadSkillTool({ args }),
  search_styles: ({ args }) => executeSearchStylesTool({ args }),
  load_style: ({ args }) => executeLoadStyleTool({ args }),
};

const CREATIVE_TOOL_REGISTRY = createAgentToolRegistry(
  Object.fromEntries(
    Object.entries(TOOL_DESCRIPTIONS).map(([name, description]) => [
      name,
      {
        description,
        parameters: TOOL_SCHEMAS[name],
        timeoutMs: TOOL_TIMEOUTS[name],
        execute: TOOL_EXECUTORS[name],
      },
    ]),
  ),
);
const TOOL_NAMES = new Set(CREATIVE_TOOL_REGISTRY.names());
const GENERATION_AGENT_TOOLS = new Set(['create_image', 'create_video']);
const READ_ONLY_AGENT_TOOLS = new Set([
  'read',
  'search',
  'read_workspace',
  'read_image',
  'read_file',
  'read_storyboard',
  'search_skills',
  'load_skill',
  'search_styles',
  'load_style',
]);

function getAvailableAgentToolNames(context = {}) {
  const allowGeneration = context?.allowGeneration === true;
  return CREATIVE_TOOL_REGISTRY.names().filter(name => (
    (allowGeneration || !GENERATION_AGENT_TOOLS.has(name))
    && (name !== 'bash' || context?.allowBash === true)
  ));
}

function getAvailableAgentToolDescriptions(context = {}) {
  return Object.entries(TOOL_DESCRIPTIONS)
    .filter(([name]) => getAvailableAgentToolNames(context).includes(name))
    .map(([name, description]) => `- ${name}: ${description}`)
    .join('\n');
}

function getAvailableAgentToolSchemas(context = {}) {
  const availableNames = new Set(getAvailableAgentToolNames(context));
  return CREATIVE_TOOL_REGISTRY.schemas()
    .filter(schema => availableNames.has(schema.name));
}

function isReadOnlyAgentRequest(prompt) {
  const value = String(prompt || '').trim();
  if (!value) return false;
  // “只更新一个镜头，但不要创建/生成其他内容”是写入请求，不应被
  // “不要创建/生成”这类副作用限制误判成只读请求。
  const withoutNegatedMutation = value.replace(
    /(?:不要|禁止|无需|不用)\s*(?:修改|更新|创建|删除|提交|生成|执行|调用)(?:分镜|工作区|任务|工具|图片|视频)?/gi,
    '',
  );
  if (
    /(?:只|仅仅?|请|现在|直接|帮我|需要|要)\s*(?:修改|更新|创建|删除|提交|生成|执行|保存|写入|存为|落盘|编辑|替换)/i.test(withoutNegatedMutation)
    || /(?:保存|写入|存为|落盘|编辑|替换)[^。！？\n]{0,100}(?:文件|文档|markdown|\.md\b|\.txt\b)/i.test(withoutNegatedMutation)
  ) {
    return false;
  }
  return /(?:只|仅仅?)\s*(?:分析|讨论|说明|评估|检查|给建议)|先\s*(?:只\s*)?(?:分析|讨论|评估|检查)|不要\s*(?:修改|创建|更新|删除|提交|执行|调用)(?:分镜|工作区|任务|工具)?/i.test(value);
}

function getRequiredWorkspaceTools(prompt) {
  const value = String(prompt || '').trim();
  if (!value) return [];
  const requirements = new Set();
  const positive = value.replace(
    /(?:不要|禁止|无需|不用)\s*(?:读取|读回|查看|搜索|查找|检索|创建|新建|写入|保存|修改|编辑|替换|校验|调用)(?:文件|文档|工作区|工具)?/gi,
    '',
  );
  const fileIntent = /工作区|文件|文档|markdown|\.md\b|\.markdown\b|\.txt\b|\.docx\b|剧本文件|脚本文件/i.test(positive);

  if (
    /(?:读取|读回|查看)[^。！？\n]{0,80}(?:原文|文件|文档|工作区|markdown|\.md\b|\.txt\b)/i.test(positive)
    || /read_file\b|\bread\b/i.test(positive)
  ) {
    requirements.add('read');
  }
  if (
    fileIntent
    && /(?:搜索|查找|检索)[^。！？\n]{0,80}(?:工作区|文件|文档|正文|关键词|markdown|\.md\b|\.txt\b|旧车站)/i.test(positive)
    || /\bsearch\b/i.test(positive)
  ) {
    requirements.add('search');
  }
  if (
    /(?:修改|编辑|替换|修正|校正)[^。！？\n]{0,100}(?:文件|文档|正文|内容|markdown|\.md\b|\.txt\b)/i.test(positive)
    || /(?:文件|文档|markdown|\.md\b|\.txt\b)[^。！？\n]{0,100}(?:修改|编辑|替换|修正|校正)/i.test(positive)
    || /\bedit\b/i.test(positive)
  ) {
    requirements.add('edit');
  }
  if (
    /(?:创建|新建|写入|保存|存为|写到|落盘)[^。！？\n]{0,80}(?:文件|文档|markdown|\.md\b|\.txt\b|剧本|脚本)/i.test(positive)
    || /\b(?:write_file|write)\b/i.test(positive)
  ) {
    requirements.add('write');
  }
  return [...requirements];
}

function getMissingWorkspaceTools(prompt, steps) {
  const required = getRequiredWorkspaceTools(prompt);
  if (required.length === 0) return [];
  const successfulTools = new Set(
    (Array.isArray(steps) ? steps : [])
      .filter(step => step?.status !== 'failed' && step?.result?.ok !== false)
      .map(step => String(step?.tool || '').trim()),
  );
  const fulfilled = {
    read: successfulTools.has('read') || successfulTools.has('read_file'),
    search: successfulTools.has('search'),
    edit: successfulTools.has('edit'),
    write: successfulTools.has('write') || successfulTools.has('write_file'),
  };
  return required.filter(tool => !fulfilled[tool]);
}

function isExplicitTerminalWorkspaceRequest(prompt) {
  const value = String(prompt || '').trim();
  if (!value) return false;
  return /(?:写入|保存|修改|编辑|读取|操作|调用工具)[^。！？\n]{0,48}(?:成功|完成)?后(?:就|直接)?(?:结束|完成|停止)/i.test(value)
    || /(?:成功|完成)后(?:就|直接)?(?:结束|停止)/i.test(value);
}

function canRecoverAfterEmptyModelResponse(prompt, steps, lastToolFailure) {
  if (lastToolFailure || !isExplicitTerminalWorkspaceRequest(prompt)) return false;
  if (getMissingWorkspaceTools(prompt, steps).length > 0) return false;
  return (Array.isArray(steps) ? steps : []).some(step => (
    step?.status !== 'failed'
    && step?.result?.ok !== false
    && ['read', 'write', 'edit', 'search', 'bash', 'read_workspace', 'read_file', 'read_storyboard', 'write_file'].includes(step?.tool)
  ));
}

function buildRecoveredWorkspaceCompletionMessage(context, steps) {
  const completed = [];
  const filePaths = [];
  for (const step of Array.isArray(steps) ? steps : []) {
    if (step?.status === 'failed' || step?.result?.ok === false) continue;
    const label = getToolDisplayName(step?.tool);
    const detail = sanitizeAgentDisplayText(step?.result?.message || step?.message, '');
    const line = detail || `${label}已完成`;
    if (!completed.includes(line)) completed.push(line);
    const file = step?.result?.file;
    const filePath = String(file?.relativePath || file?.path || '').trim();
    if (filePath && !filePaths.includes(filePath)) filePaths.push(filePath);
  }
  const lines = ['已按要求完成实际工作区操作。'];
  completed.slice(-6).forEach(line => lines.push(`- ${line}`));
  filePaths.forEach(filePath => lines.push(`- 文件路径：${filePath}`));
  if (context?.workspaceRoot) lines.push(`- 工作区目录：${context.workspaceRoot}`);
  return lines.join('\n');
}

// 仅用于单元测试内部解析/脱敏逻辑，不参与运行时业务。
export const __testing = {
  parseAgentResponse: (...args) => parseAgentResponse(...args),
  normalizeAgentToolArguments: (...args) => normalizeAgentToolArguments(...args),
  normalizeAgentToolResponse: (...args) => normalizeAgentToolResponse(...args),
  getAvailableAgentToolNames: (...args) => getAvailableAgentToolNames(...args),
  buildSystemPrompt: (...args) => buildSystemPrompt(...args),
  buildStoryboardQualityReport: (...args) => buildStoryboardQualityReport(...args),
  executeReadTool: (...args) => executeReadTool(...args),
  executeWriteTool: (...args) => executeWriteTool(...args),
  executeEditTool: (...args) => executeEditTool(...args),
  executeSearchTool: (...args) => executeSearchTool(...args),
  executeBashTool: (...args) => executeBashTool(...args),
  executeReadStoryboardTool: (...args) => executeReadStoryboardTool(...args),
  executeSearchSkillsTool: (...args) => executeSearchSkillsTool(...args),
  summarizeStoryboardShot: (...args) => summarizeStoryboardShot(...args),
  stripAgentProtocolNoise: (...args) => stripAgentProtocolNoise(...args),
  containsAgentProtocolNoise: (...args) => containsAgentProtocolNoise(...args),
  executeSearchStylesTool: (...args) => executeSearchStylesTool(...args),
  executeLoadStyleTool: (...args) => executeLoadStyleTool(...args),
  submitVideoProvider: (...args) => submitVideoProvider(...args),
  shouldStopAfterToolFailure: (...args) => shouldStopAfterToolFailure(...args),
  hasUncertainPendingGeneration: (...args) => hasUncertainPendingGeneration(...args),
  getRequiredWorkspaceTools: (...args) => getRequiredWorkspaceTools(...args),
  getMissingWorkspaceTools: (...args) => getMissingWorkspaceTools(...args),
  isExplicitTerminalWorkspaceRequest: (...args) => isExplicitTerminalWorkspaceRequest(...args),
  canRecoverAfterEmptyModelResponse: (...args) => canRecoverAfterEmptyModelResponse(...args),
  buildRecoveredWorkspaceCompletionMessage: (...args) => buildRecoveredWorkspaceCompletionMessage(...args),
  isReadOnlyAgentRequest: (...args) => isReadOnlyAgentRequest(...args),
  isVideoCreationRequest: (...args) => isVideoCreationRequest(...args),
  getVideoTaskWatchConfig: (...args) => getVideoTaskWatchConfig(...args),
  normalizeVideoTaskStatus: (...args) => normalizeVideoTaskStatus(...args),
  refreshVideoTaskOnce: (...args) => refreshVideoTaskOnce(...args),
  watchVideoTask: (...args) => watchVideoTask(...args),
};
const MAX_AGENT_RESPONSE_REPAIRS = 3;
const MAX_AGENT_STEPS = 32;
const MAX_TOOL_FAILURE_RETRIES = 3;
const AGENT_VISIBILITY = {
  MODEL: 'model',
  USER: 'user',
};
const videoTaskRegistry = new Map();
const videoTaskWatchers = new Map();
const videoSubmissionQueue = [];
let activeVideoSubmissionCount = 0;
const VIDEO_TASK_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VIDEO_TASK_DEFAULT_WATCH_MAX_AGE_MS = 20 * 60 * 1000;
const VIDEO_TASK_DEFAULT_POLL_INITIAL_MS = 3000;
const VIDEO_TASK_DEFAULT_POLL_MAX_MS = 30000;
const VIDEO_RESULT_PERSIST_MAX_ATTEMPTS = 6;
const VIDEO_SUBMISSION_DEFAULT_CONCURRENCY = 1;
const VIDEO_SUBMISSION_DEFAULT_QUEUE_MAX = 20;
const LEGACY_VIDEO_ASPECT_RATIO_VALUES = {
  '16:9': '16:9 (Widescreen)',
  '9:16': '9:16 (Portrait Widescreen)',
  '4:3': '4:3 (Standard)',
  '3:4': '3:4 (Portrait Standard)',
  '1:1': '1:1 (Square)',
};

function createAgentAbortError(message = 'Agent run cancelled') {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = 'AGENT_CANCELLED';
  return error;
}

function throwIfAgentAborted(signal) {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error
    ? signal.reason
    : createAgentAbortError();
}

function isAgentCancelled(error, signal) {
  return Boolean(signal?.aborted) || error?.code === 'AGENT_CANCELLED';
}

function createLinkedAbortController(parentSignal, timeoutMs = 0, timeoutReason = null) {
  const controller = new AbortController();
  let timeoutId = null;
  const abortFromParent = () => {
    if (!controller.signal.aborted) {
      controller.abort(parentSignal.reason || createAgentAbortError());
    }
  };

  if (parentSignal) {
    if (parentSignal.aborted) abortFromParent();
    else parentSignal.addEventListener('abort', abortFromParent, { once: true });
  }
  if (timeoutMs > 0) {
    timeoutId = setTimeout(() => {
      if (!controller.signal.aborted) controller.abort(timeoutReason || undefined);
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    dispose() {
      if (timeoutId) clearTimeout(timeoutId);
      parentSignal?.removeEventListener('abort', abortFromParent);
    },
  };
}

function createAgentToolTimeoutError(tool, timeoutMs) {
  const error = new Error(`工具「${getToolDisplayName(tool)}」执行超过 ${timeoutMs}ms`);
  error.name = 'AgentToolTimeoutError';
  error.code = 'AGENT_TOOL_TIMEOUT';
  error.tool = tool;
  error.timeoutMs = timeoutMs;
  return error;
}

function waitForAgentRetry(delayMs, signal) {
  throwIfAgentAborted(signal);
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
      reject(signal.reason instanceof Error ? signal.reason : createAgentAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createModelMessage(role, content, extra = {}) {
  return {
    role,
    content,
    visibility: AGENT_VISIBILITY.MODEL,
    ...extra,
  };
}

function createUserEvent(type, payload = {}) {
  return {
    type,
    visibility: AGENT_VISIBILITY.USER,
    visible: true,
    ...payload,
  };
}

function getRuntimeConfig() {
  const textTimeoutMs = Number(process.env.AGENT_TEXT_TIMEOUT_MS || 60000);
  const textRetryAttempts = Number(process.env.AGENT_TEXT_RETRY_ATTEMPTS || 3);
  const textRetryBaseMs = Number(process.env.AGENT_TEXT_RETRY_BASE_MS || 800);
  return {
    apiKey: String(process.env.DEEPSEEK_API_KEY || '').trim(),
    baseUrl: String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').trim(),
    model: String(
      process.env.DEEPSEEK_MODEL
      || process.env.DEEPSEEK_TAG_MODEL
      || 'deepseek-v4.1-flash',
    ).trim(),
    videoApiKey: String(process.env.VIDEO_API_KEY || process.env.VIDEO_CARD_KEY || '').trim(),
    videoBaseUrl: String(process.env.VIDEO_API_BASE_URL || 'https://www.runlive.top/mnmx').trim().replace(/\/+$/, ''),
    videoTaskPath: String(process.env.VIDEO_API_TASK_PATH || '/api/v1/tasks').trim(),
    videoTaskName: String(process.env.VIDEO_API_TASK_NAME || process.env.VIDEO_MODEL || 'minimax_h3_v2').trim(),
    videoDefaultModel: String(process.env.VIDEO_DEFAULT_MODEL || 'video_h3').trim(),
    videoResolution: String(process.env.VIDEO_RESOLUTION || '0.4').trim(),
    videoPollIntervalMs: Math.max(1000, Number(process.env.VIDEO_POLL_INTERVAL_MS || 3000)),
    videoTimeoutMs: Math.max(10000, Number(process.env.VIDEO_TIMEOUT_MS || 600000)),
    textTimeoutMs: Number.isFinite(textTimeoutMs) ? Math.max(5000, textTimeoutMs) : 60000,
    textRetryAttempts: Number.isFinite(textRetryAttempts)
      ? Math.min(3, Math.max(1, Math.floor(textRetryAttempts)))
      : 3,
    textRetryBaseMs: Number.isFinite(textRetryBaseMs)
      ? Math.min(5000, Math.max(100, Math.floor(textRetryBaseMs)))
      : 800,
  };
}

function getVideoCapabilities(config = getRuntimeConfig(), model = config.videoDefaultModel) {
  const profiles = {
    minimax_h3_v2: {
      mode: 'first_last',
      maxReferenceImages: 2,
      referenceFields: ['first_frame', 'last_frame'],
      resolutions: ['0.4', '1', '2'],
      durations: [5, 10, 15],
      aspectRatios: ['16:9', '9:16', '1:1', '3:4'],
    },
    minimax_h3_multi_ref: {
      mode: 'multi_ref',
      maxReferenceImages: 6,
      referenceFields: Array.from({ length: 6 }, (_, index) => `ref_${index}`),
      resolutions: ['0.4', '1'],
      durations: [5, 10, 15],
      aspectRatios: ['16:9', '9:16', '1:1', '3:4'],
    },
  };
  const taskName = String(model || config.videoTaskName).trim();
  const profile = profiles[taskName];
  if (profile) return { model: taskName, ...profile };
  return getStaticVideoModelCapabilities(taskName || config.videoDefaultModel);
}

function trimText(value, max = 1000) {
  return String(value || '').trim().slice(0, max);
}

function normalizeGenerationPromptForMatch(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

const AGENT_IMAGE_SIZES_BY_ASPECT_RATIO = {
  '1:1': '1024x1024',
  '16:9': '1792x1024',
  '9:16': '1024x1792',
  '4:3': '1792x1024',
  '3:4': '1024x1792',
};

function isPrivateIp(hostname) {
  const normalized = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (
    normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized === 'metadata.google.internal'
    || normalized.endsWith('.internal')
    || normalized.endsWith('.local')
  ) return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIp(normalized.slice('::ffff:'.length));
  }

  const version = isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    return a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 0)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19))
      || a >= 224;
  }
  if (version === 6) {
    return normalized === '::1'
      || normalized === '::'
      || normalized.startsWith('fc')
      || normalized.startsWith('fd')
      || normalized.startsWith('fe8')
      || normalized.startsWith('fe9')
      || normalized.startsWith('fea')
      || normalized.startsWith('feb');
  }
  return false;
}

function normalizeReferenceUrl(raw, label, { allowPrivate = false } = {}) {
  const value = trimText(raw, 20000);
  if (!value) return '';
  if (value.startsWith('/uploads/') || value.startsWith('/output/')) return value;
  if (value.startsWith('data:image/')) return value;

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} URL 无效`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`${label} 只支持 HTTP(S) 地址`);
  }
  if (!allowPrivate && isPrivateIp(parsed.hostname)) {
    throw new Error(`${label} 不允许指向本机或内网地址`);
  }
  return parsed.toString();
}

function normalizeWorkspaceUrl(raw, label) {
  const value = trimText(raw, 500);
  if (!value) return '';
  try {
    // Workspace media can be served by the local comic API. Keep private
    // HTTP URLs so the Doubao bridge can fetch the already-uploaded asset.
    return normalizeReferenceUrl(value, label, { allowPrivate: true });
  } catch {
    return '';
  }
}

function normalizeWorkspaceImage(image, index) {
  const url = normalizeWorkspaceUrl(image?.src || image?.imageUrl, '工作区图片');
  const id = trimText(image?.id, 160);
  if (!id && !url) return null;
  return {
    id,
    index,
    title: trimText(image?.title || image?.name || `参考图 ${String(index + 1).padStart(2, '0')}`, 500),
    meta: trimText(image?.meta, 2000),
    category: trimText(image?.category, 500),
    mention: trimText(image?.mention, 300),
    role: trimText(image?.role, 120),
    mode: trimText(image?.mode, 60),
    sourceShotId: trimText(image?.sourceShotId, 160),
    sourceShotScene: trimText(image?.sourceShotScene, 80),
    sourceVideoId: trimText(image?.sourceVideoId, 160),
    sourceVideoUrl: normalizeWorkspaceUrl(image?.sourceVideoUrl, '参考视频'),
    url,
  };
}

function normalizePromptReferenceImage(image, index) {
  const url = normalizeWorkspaceUrl(
    image?.url || image?.src || image?.imageUrl,
    '提示词引用图片',
  );
  if (!url) return null;
  return {
    id: trimText(image?.id, 160),
    index,
    title: trimText(image?.title || image?.name || `提示词引用图 ${String(index + 1).padStart(2, '0')}`, 500),
    mention: trimText(image?.mention, 300),
    role: trimText(image?.role, 120),
    mode: trimText(image?.mode, 60),
    sourceShotId: trimText(image?.sourceShotId, 160),
    sourceShotScene: trimText(image?.sourceShotScene, 80),
    sourceVideoId: trimText(image?.sourceVideoId, 160),
    sourceVideoUrl: normalizeWorkspaceUrl(image?.sourceVideoUrl, '参考视频'),
    url,
  };
}

function normalizeVideoReferenceBindings(bindings, referenceImageUrls) {
  const source = Array.isArray(bindings) ? bindings : [];
  const normalizedUrls = new Set(
    (Array.isArray(referenceImageUrls) ? referenceImageUrls : [])
      .map(url => normalizeWorkspaceUrl(url, '视频参考图'))
      .filter(Boolean),
  );
  const normalized = source
    .map((binding, index) => {
      const url = normalizeWorkspaceUrl(binding?.url, '视频参考图');
      const mention = trimText(binding?.mention, 300);
      const rawMode = trimText(binding?.mode, 60);
      if (
        !url
        || !mention
        || !normalizedUrls.has(url)
        || (rawMode && !['strict_first_frame', 'first_reference'].includes(rawMode))
      ) return null;
      return {
        id: trimText(binding?.id, 180) || `video-reference-binding-${index}`,
        mention,
        role: trimText(binding?.role, 120),
        mode: trimText(binding?.mode, 60) || 'first_reference',
        sourceShotId: trimText(binding?.sourceShotId, 160),
        sourceShotScene: trimText(binding?.sourceShotScene, 80),
        sourceVideoId: trimText(binding?.sourceVideoId, 160),
        sourceVideoUrl: normalizeWorkspaceUrl(binding?.sourceVideoUrl, '参考视频'),
        url,
      };
    })
  if (normalized.some(binding => !binding)) {
    throw new Error('视频参考图引用绑定无效，必须同时匹配参考图 URL 和 @ 名称');
  }
  return normalized;
}

function normalizePromptReferenceVideo(video, index) {
  const url = normalizeWorkspaceUrl(
    video?.url || video?.src || video?.videoUrl,
    '提示词引用视频',
  );
  if (!url) return null;
  return {
    id: trimText(video?.id, 160),
    index,
    title: trimText(video?.title || video?.name || `参考视频 ${String(index + 1).padStart(2, '0')}`, 500),
    meta: trimText(video?.meta, 2000),
    url,
  };
}

const REFERENCE_ASSET_TYPE_ALIASES = {
  character: 'character',
  person: 'character',
  people: 'character',
  人物: 'character',
  角色: 'character',
  prop: 'prop',
  object: 'prop',
  item: 'prop',
  物品: 'prop',
  道具: 'prop',
  location: 'location',
  place: 'location',
  environment: 'location',
  地点: 'location',
  场景: 'location',
};

function normalizeReferenceAssetType(value) {
  const raw = String(value || '').trim();
  return REFERENCE_ASSET_TYPE_ALIASES[raw.toLowerCase()]
    || REFERENCE_ASSET_TYPE_ALIASES[raw]
    || raw.toLowerCase().replace(/\s+/g, '_').slice(0, 80)
    || 'asset';
}

function referenceAssetKey(type, name) {
  const normalizedName = String(name || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return type && normalizedName ? `${type}:${normalizedName}` : '';
}

const REFERENCE_MENTION_PATTERN = /@asset\[[^\]\s]+\]|@[^\s@，。！？,.;；：:（）()[\]【】<>]+/g;

function normalizeReferenceMentionName(value) {
  return String(value || '')
    .replace(/^@/, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function findReferenceAssetForMention(mentionName, assets, taskId = '') {
  const rawMention = String(mentionName || '').trim();
  const normalizedMentionName = normalizeReferenceMentionName(rawMention);
  const normalizedKey = rawMention
    .replace(/^@asset\[/i, '')
    .replace(/^@asset:/i, '')
    .replace(/^@/, '')
    .replace(/\]$/, '')
    .trim()
    .toLowerCase();
  if (!normalizedMentionName) return null;
  const candidates = Array.isArray(assets) ? assets : [];
  const aliases = asset => [
    asset?.name,
    asset?.title,
    String(asset?.key || '').split(':').pop(),
  ]
    .map(normalizeReferenceMentionName)
    .filter(Boolean);
  const scoped = taskId
    ? candidates.filter(asset => !asset?.taskId || asset.taskId === taskId)
    : candidates;
  const keySyntax = /^@asset(?:\[|:)/i.test(rawMention) || normalizedKey.includes(':');
  if (keySyntax) {
    // 1) 精确 key 匹配
    const exact = scoped.find(asset => String(asset?.key || '').trim().toLowerCase() === normalizedKey)
      || candidates.find(asset => String(asset?.key || '').trim().toLowerCase() === normalizedKey);
    if (exact) return exact;
    // 2) type 别名归一后再匹配（person/people/人物 → character 等）。
    //    模型经常在 mention 和 referenceAssets 里用同义但不同的 type 写法，
    //    精确匹配会误报“不存在的参考资产”，这里必须兼容。
    const keyParts = normalizedKey.split(':');
    if (keyParts.length === 2 && keyParts[0] && keyParts[1]) {
      const rawType = keyParts[0];
      const namePart = keyParts[1];
      const canonicalType = normalizeReferenceAssetType(rawType);
      const aliasTypes = new Set([
        canonicalType,
        rawType,
        ...Object.entries(REFERENCE_ASSET_TYPE_ALIASES)
          .filter(([alias, canonical]) => alias === rawType || canonical === canonicalType)
          .flatMap(([alias, canonical]) => [alias, canonical]),
      ]);
      for (const type of aliasTypes) {
        const byAliasKey = scoped.find(asset => String(asset?.key || '').trim().toLowerCase() === `${type}:${namePart}`)
          || candidates.find(asset => String(asset?.key || '').trim().toLowerCase() === `${type}:${namePart}`);
        if (byAliasKey) return byAliasKey;
      }
      // 3) 名称匹配（忽略 type 差异）：key 里的名称与资产名称归一后一致即命中
      const byName = scoped.find(asset => aliases(asset).includes(namePart))
        || candidates.find(asset => aliases(asset).includes(namePart));
      if (byName) return byName;
    } else if (keyParts.length === 1 && keyParts[0]) {
      // @asset[名称]（无 type 前缀）：按名称兑底
      const byName = scoped.find(asset => aliases(asset).includes(keyParts[0]))
        || candidates.find(asset => aliases(asset).includes(keyParts[0]));
      if (byName) return byName;
    }
    return null;
  }
  return scoped.find(asset => aliases(asset).some(alias => alias === normalizedMentionName))
    || candidates.find(asset => aliases(asset).some(alias => alias === normalizedMentionName))
    || null;
}

function normalizeReferenceMentionTag(asset) {
  return asset?.key ? `@asset[${asset.key}]` : '';
}

function normalizeReferenceMentionsInPrompt(prompt, assets, taskId = '') {
  const source = String(prompt || '');
  const mentions = [...new Set(source.match(REFERENCE_MENTION_PATTERN) || [])];
  const resolvedMentions = mentions
    .map(mention => ({
      mention,
      asset: findReferenceAssetForMention(mention, assets, taskId),
    }))
    .filter(item => item.asset);
  const unknownCanonicalMentions = mentions.filter(mention => (
    /^@asset(?:\[|:)/i.test(mention)
    && !findReferenceAssetForMention(mention, assets, taskId)
  ));
  if (unknownCanonicalMentions.length > 0) {
    throw new Error(`引用了不存在的参考资产：${unknownCanonicalMentions.join('、')}`);
  }
  const normalizedPrompt = source.replace(REFERENCE_MENTION_PATTERN, mention => {
    const asset = findReferenceAssetForMention(mention, assets, taskId);
    return asset ? normalizeReferenceMentionTag(asset) : mention;
  });
  const uniqueAssets = [...new Map(
    resolvedMentions.map(({ asset }) => [asset.key, asset]),
  ).values()];
  return {
    prompt: normalizedPrompt,
    mentions: uniqueAssets.map(asset => ({
      tag: normalizeReferenceMentionTag(asset),
      type: asset.type || '',
      referenceAssetKey: asset.key || '',
      asset,
    })),
  };
}

function normalizeWorkspaceReferenceAsset(asset) {
  const type = normalizeReferenceAssetType(asset?.type);
  const name = trimText(asset?.name || asset?.title, 120);
  const key = referenceAssetKey(type, name);
  if (!key) return null;
  return {
    id: trimText(asset?.id || key, 160),
    taskId: trimText(asset?.taskId, 160),
    key,
    type,
    name,
    prompt: trimText(asset?.prompt, 20000),
    negativePrompt: trimText(asset?.negativePrompt, 10000),
    storyboardId: trimText(asset?.storyboardId, 160),
    storyboardIds: [...new Set([
      ...(Array.isArray(asset?.storyboardIds) ? asset.storyboardIds : []),
      trimText(asset?.storyboardId, 160),
    ].filter(Boolean))],
    storyboardShotIds: Array.isArray(asset?.storyboardShotIds)
      ? asset.storyboardShotIds.map(value => trimText(value, 512)).filter(Boolean)
      : [],
  };
}

function normalizeWorkspaceVideo(video, index) {
  const url = normalizeWorkspaceUrl(video?.src || video?.videoUrl, '工作区视频');
  const id = trimText(video?.id, 160);
  if (!id && !url) return null;
  return {
    id,
    taskId: trimText(video?.taskId, 160),
    index,
    title: trimText(video?.title || video?.name || `视频 ${String(index + 1).padStart(2, '0')}`, 120),
    meta: trimText(video?.meta, 160),
    url,
  };
}

function normalizeWorkspaceId(value) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 96);
  return normalized || 'default';
}

function normalizeWorkspaceFile(file, index) {
  const id = trimText(file?.id, 160);
  const filePath = trimText(
    file?.relativePath || file?.path || file?.name || file?.title || file?.filename,
    512,
  ).replace(/\\/g, '/');
  const name = trimText(
    file?.name || file?.title || file?.filename || path.posix.basename(filePath),
    240,
  );
  const url = normalizeWorkspaceUrl(file?.url || file?.src, '工作区文件');
  if (!id && !name && !url) return null;
  const mimeType = trimText(file?.mimeType || file?.type, 120) || 'application/octet-stream';
  const knownReadStatuses = new Set(['readable', 'partial', 'unreadable', 'media_only']);
  const readStatus = knownReadStatuses.has(file?.readStatus)
    ? file.readStatus
    : mimeType.startsWith('image/') || mimeType.startsWith('video/')
      ? 'media_only'
      : typeof file?.textContent === 'string'
        ? 'readable'
        : 'unreadable';
  return {
    id: id || `file-${index + 1}`,
    index,
    name: name || `文件 ${String(index + 1).padStart(2, '0')}`,
    title: trimText(file?.title || name, 240),
    path: filePath || name,
    relativePath: filePath || name,
    directory: trimText(
      file?.directory
        || (filePath && path.posix.dirname(filePath) !== '.' ? path.posix.dirname(filePath) : ''),
      240,
    ),
    workspaceId: trimText(file?.workspaceId, 160),
    workspaceRoot: trimText(file?.workspaceRoot, 240),
    mimeType,
    size: Number.isFinite(Number(file?.size)) ? Number(file.size) : 0,
    url,
    textContent: typeof file?.textContent === 'string'
      ? file.textContent.slice(0, 200000)
      : '',
    readStatus,
    readError: typeof file?.readError === 'string' ? file.readError.slice(0, 500) : '',
    version: Math.max(1, Number(file?.version) || 1),
    sourceFileId: trimText(file?.sourceFileId, 160),
  };
}

function isWorkspaceFileReadable(file) {
  return file?.readStatus === 'readable'
    || file?.readStatus === 'partial'
    || (!file?.readStatus && Boolean(file?.textContent));
}

function normalizeWorkspaceShot(shot, index) {
  const id = trimText(shot?.id, 160);
  if (!id) return null;
  const referenceMentions = Array.isArray(shot?.referenceMentions)
    ? shot.referenceMentions.map(mention => ({
        imageIndex: Number.isInteger(mention?.imageIndex) ? mention.imageIndex : null,
        type: trimText(mention?.type, 40),
        tag: trimText(mention?.tag, 360),
        referenceAssetKey: trimText(mention?.referenceAssetKey, 180),
      })).filter(mention => mention.tag)
    : [];
  const referenceImages = Array.isArray(shot?.referenceImages)
    ? shot.referenceImages.map((reference, referenceIndex) => ({
        index: Number.isInteger(reference?.index) ? reference.index : referenceIndex,
        title: trimText(reference?.title, 120),
        meta: trimText(reference?.meta, 160),
        url: normalizeWorkspaceUrl(reference?.url, '分镜参考图'),
      })).filter(reference => reference.title || reference.url)
    : [];
  const referenceImageIndices = Array.isArray(shot?.referenceImageIndices)
    ? shot.referenceImageIndices.filter(Number.isInteger)
    : [];
  const referenceAssetKeys = Array.isArray(shot?.referenceAssetKeys)
    ? [...new Set(shot.referenceAssetKeys.map(value => trimText(value, 180)
      .replace(/^@asset\[/i, '')
      .replace(/^@asset:/i, '')
      .replace(/^@/, '')
      .replace(/\]$/, '')
      .toLowerCase()).filter(Boolean))]
    : [];
  const referenceAssetIds = Array.isArray(shot?.referenceAssetIds)
    ? [...new Set(shot.referenceAssetIds.map(value => trimText(value, 160)).filter(Boolean))]
    : [];
  const rawQuality = shot?.storyboardQuality;
  const storyboardQuality = rawQuality && typeof rawQuality === 'object'
    ? {
        requestedShotCount: Number.isInteger(rawQuality.requestedShotCount)
          ? rawQuality.requestedShotCount
          : null,
        shotCount: Number.isInteger(rawQuality.shotCount) ? rawQuality.shotCount : null,
        sceneStart: trimText(rawQuality.sceneStart, 20),
        sceneEnd: trimText(rawQuality.sceneEnd, 20),
        modelSceneStart: trimText(rawQuality.modelSceneStart, 20),
        modelSceneEnd: trimText(rawQuality.modelSceneEnd, 20),
        modelScenesContinuous: rawQuality.modelScenesContinuous === true,
        scenesContinuous: rawQuality.scenesContinuous === true,
        durationsUniform: rawQuality.durationsUniform === true,
        shotsComplete: rawQuality.shotsComplete === true,
        sourceEvidenceComplete: rawQuality.sourceEvidenceComplete === true,
        assetsHavePrompts: rawQuality.assetsHavePrompts === true,
        assetsHaveNegativePrompts: rawQuality.assetsHaveNegativePrompts === true,
        referencesClosed: rawQuality.referencesClosed === true,
        semanticReview: rawQuality.semanticReview && typeof rawQuality.semanticReview === 'object'
          ? {
              status: rawQuality.semanticReview.status === 'pass' ? 'pass' : 'fail',
              summary: trimText(rawQuality.semanticReview.summary, 1000),
              issues: Array.isArray(rawQuality.semanticReview.issues)
                ? rawQuality.semanticReview.issues.map(issue => ({
                    scene: trimText(issue?.scene, 20),
                    type: trimText(issue?.type, 80),
                    message: trimText(issue?.message, 500),
                    repair: trimText(issue?.repair, 500),
                  }))
                : [],
            }
          : null,
      }
    : null;
  return {
    id,
    taskId: trimText(shot?.taskId, 160),
    index,
    storyboardId: trimText(shot?.storyboardId, 160),
    scene: trimText(shot?.scene, 20),
    title: trimText(shot?.title || `镜头 ${String(index + 1).padStart(2, '0')}`, 120),
    description: trimText(shot?.description, 5000),
    prompt: trimText(shot?.prompt, 20000),
    imagePrompt: trimText(shot?.imagePrompt || shot?.image_prompt, 20000),
    videoPrompt: trimText(shot?.videoPrompt || shot?.video_prompt, 20000),
    stylePrompt: trimText(shot?.stylePrompt || shot?.style_prompt, 5000),
    shotSize: trimText(shot?.shotSize, 40),
    duration: trimText(shot?.duration || shot?.time, 40),
    action: trimText(shot?.action, 5000),
    camera: trimText(shot?.camera, 5000),
    dialogue: trimText(shot?.dialogue, 5000),
    sourceExcerpt: trimText(shot?.sourceExcerpt, 10000),
    expression: normalizeStoryboardExpression(shot?.expression),
    referenceMentions,
    referenceMentionText: referenceMentions.map(mention => mention.tag).join(' '),
    referenceAssetKeys,
    referenceAssetIds,
    referenceImageIndices,
    referenceImageTitle: trimText(shot?.referenceImageTitle, 300),
    referenceImageUrl: normalizeWorkspaceUrl(shot?.referenceImageUrl || shot?.src, '分镜图片'),
    referenceImages,
    semanticReview: shot?.semanticReview && typeof shot.semanticReview === 'object'
      ? {
          status: shot.semanticReview.status === 'pass' ? 'pass' : 'fail',
          issues: Array.isArray(shot.semanticReview.issues)
            ? shot.semanticReview.issues.map(issue => ({
                scene: trimText(issue?.scene, 20),
                type: trimText(issue?.type, 80),
                message: trimText(issue?.message, 500),
                repair: trimText(issue?.repair, 500),
              }))
            : [],
        }
      : null,
    storyboardQuality,
  };
}

function summarizeStoryboardShot(shot, { includePrompt = false } = {}) {
  if (!shot || typeof shot !== 'object') return null;
  const prompt = trimText(shot.prompt, 20000);
  return {
    id: shot.id,
    taskId: shot.taskId,
    storyboardId: shot.storyboardId,
    index: shot.index,
    scene: shot.scene,
    title: shot.title,
    description: trimText(shot.description || shot.action, 500),
    ...(includePrompt
      ? {
          prompt,
          imagePrompt: trimText(shot.imagePrompt, 20000),
          videoPrompt: trimText(shot.videoPrompt, 20000),
          stylePrompt: trimText(shot.stylePrompt, 5000),
        }
      : {
          promptSummary: trimText(prompt, 260),
          promptLength: prompt.length,
          imagePromptLength: trimText(shot.imagePrompt, 20000).length,
          videoPromptLength: trimText(shot.videoPrompt, 20000).length,
        }),
    duration: shot.duration,
    sourceExcerpt: trimText(shot.sourceExcerpt, 500),
    expression: normalizeStoryboardExpression(shot.expression),
    semanticReview: shot.semanticReview || null,
    referenceAssetKeys: shot.referenceAssetKeys,
    referenceAssetIds: shot.referenceAssetIds,
    storyboardQuality: shot.storyboardQuality || null,
  };
}

function summarizeReferenceAsset(asset, { includePrompt = false } = {}) {
  if (!asset || typeof asset !== 'object') return null;
  const prompt = trimText(asset.prompt, 20000);
  const negativePrompt = trimText(asset.negativePrompt, 10000);
  return {
    id: asset.id,
    taskId: asset.taskId,
    key: asset.key,
    type: asset.type,
    name: asset.name,
    description: trimText(asset.description, 500),
    ...(includePrompt
      ? { prompt, negativePrompt }
      : {
          promptSummary: trimText(prompt, 300),
          negativePromptSummary: trimText(negativePrompt, 180),
          promptLength: prompt.length,
          negativePromptLength: negativePrompt.length,
        }),
    storyboardId: asset.storyboardId,
    storyboardIds: asset.storyboardIds,
    storyboardShotIds: asset.storyboardShotIds,
  };
}

function cleanContext(context = {}) {
  const workspaceImages = Array.isArray(context.images)
    ? context.images.map(normalizeWorkspaceImage).filter(Boolean)
    : [];
  const directPromptReferenceImages = Array.isArray(context.promptReferenceImages)
    ? context.promptReferenceImages.map(normalizePromptReferenceImage).filter(Boolean)
    : [];
  const directPromptReferenceUrls = Array.isArray(context.promptReferenceImageUrls)
    ? context.promptReferenceImageUrls
      .map((url, index) => normalizePromptReferenceImage({ url }, index))
      .filter(Boolean)
    : [];
  const promptReferenceImages = [...directPromptReferenceImages, ...directPromptReferenceUrls]
    .filter((image, index, list) => list.findIndex(item => (
      (item.id && item.id === image.id) || item.url === image.url
    )) === index);
  const directPromptReferenceVideos = Array.isArray(context.promptReferenceVideos)
    ? context.promptReferenceVideos.map(normalizePromptReferenceVideo).filter(Boolean)
    : [];
  const directPromptReferenceVideoUrls = Array.isArray(context.promptReferenceVideoUrls)
    ? context.promptReferenceVideoUrls
      .map((url, index) => normalizePromptReferenceVideo({ url }, index))
      .filter(Boolean)
    : [];
  const promptReferenceVideos = [...directPromptReferenceVideos, ...directPromptReferenceVideoUrls]
    .filter((video, index, list) => list.findIndex(item => (
      (item.id && item.id === video.id) || item.url === video.url
    )) === index);
  const hasClipImageIds = Array.isArray(context.clipImageIds);
  const clipImageIds = hasClipImageIds
    ? context.clipImageIds.map(id => trimText(id, 160)).filter(Boolean)
    : workspaceImages.map(image => image.id).filter(Boolean);
  const promptReferenceImageIds = [...new Set([
    ...(Array.isArray(context.promptReferenceImageIds)
      ? context.promptReferenceImageIds
      : []),
    ...promptReferenceImages.map(image => image.id),
  ].map(id => trimText(id, 160)).filter(Boolean))];
  const promptReferenceVideoIds = [...new Set([
    ...(Array.isArray(context.promptReferenceVideoIds)
      ? context.promptReferenceVideoIds
      : []),
    ...promptReferenceVideos.map(video => video.id),
  ].map(id => trimText(id, 160)).filter(Boolean))];
  // The agent can inspect the complete workspace. clipImageIds is only the
  // user's preferred default for provider calls, never a visibility filter.
  const images = workspaceImages.filter(image => image.url);
  const video = context.video && typeof context.video === 'object' && context.video.src
    ? {
        id: trimText(context.video.id, 160),
        title: trimText(context.video.title, 80),
        url: normalizeReferenceUrl(context.video.src, '参考视频', { allowPrivate: true }),
      }
    : null;
  const workspaceVideos = Array.isArray(context.videos)
    ? context.videos.map(normalizeWorkspaceVideo).filter(Boolean)
    : video ? [video] : [];
  const files = Array.isArray(context.files)
    ? context.files.map(normalizeWorkspaceFile).filter(Boolean)
    : [];
  const agentFileIds = [...new Set(
    (Array.isArray(context.agentFileIds) ? context.agentFileIds : files.map(file => file.id))
      .map(id => trimText(id, 160))
      .filter(Boolean),
  )];
  const storyboardShots = Array.isArray(context.storyboardShots)
    ? context.storyboardShots.map(normalizeWorkspaceShot).filter(Boolean)
    : [];
  const referenceAssets = Array.isArray(context.referenceAssets)
    ? context.referenceAssets
      .map(normalizeWorkspaceReferenceAsset)
      .filter(Boolean)
      .filter((asset, index, list) => list.findIndex(item => (
        item.key === asset.key && item.id === asset.id
      )) === index)
    : [];
  const workspaceId = normalizeWorkspaceId(context.workspaceId || context.conversationId);
  const workspaceRoot = trimText(context.workspaceRoot, 240) || `workspace/${workspaceId}`;

  return {
    allowGeneration: context.allowGeneration === true,
    // The environment flag is a default for non-UI callers. An explicit
    // false from the workspace permission toggle must still disable Bash.
    allowBash: context.allowBash === true
      || (context.allowBash !== false && process.env.AGENT_BASH_ENABLED === '1'),
    imageModel: trimText(context.imageModel, 120),
    imageSize: trimText(context.imageSize, 20),
    imageAspectRatio: trimText(context.imageAspectRatio, 20),
    videoModel: trimText(context.videoModel, 120),
    videoAspectRatio: trimText(context.videoAspectRatio, 20),
    videoResolution: trimText(context.videoResolution, 20),
    videoDuration: Number.isFinite(Number(context.videoDuration)) ? Number(context.videoDuration) : undefined,
    activeShot: context.activeShot
      ? {
          id: trimText(context.activeShot.id, 160),
          storyboardId: trimText(context.activeShot.storyboardId, 160),
          scene: trimText(context.activeShot.scene, 20),
          title: trimText(context.activeShot.title, 120),
          description: trimText(context.activeShot.description, 300),
          prompt: trimText(context.activeShot.prompt, 1200),
          sourceExcerpt: trimText(context.activeShot.sourceExcerpt, 1200),
          expression: normalizeStoryboardExpression(context.activeShot.expression),
        }
      : null,
    images,
    workspaceImages,
    clipImageIds,
    promptReferenceImageIds,
    promptReferenceImages,
    promptReferenceVideoIds,
    promptReferenceVideos,
    videos: workspaceVideos,
    video,
    files,
    agentFileIds,
    workspaceId,
    workspaceRoot,
    storyboardShots,
    referenceAssets,
    activeShotId: trimText(context.activeShotId || context.activeShot?.id, 160),
    activeStyle: trimText(context.activeStyle, 20000),
    styleId: trimText(context.styleId, 160),
    styleLock: trimText(context.styleLock, 20000),
    conversationId: trimText(context.conversationId, 160),
    taskId: trimText(context.taskId, 160),
  };
}

function buildWorkspaceReplaySnapshot(context = {}) {
  const images = Array.isArray(context.images) ? context.images : [];
  const videos = Array.isArray(context.videos) ? context.videos : [];
  const storyboardShots = Array.isArray(context.storyboardShots)
    ? context.storyboardShots
    : [];
  const referenceAssets = Array.isArray(context.referenceAssets)
    ? context.referenceAssets
    : [];
  const files = Array.isArray(context.files) ? context.files : [];

  return {
    version: 1,
    workspaceId: trimText(context.workspaceId, 160),
    workspaceRoot: trimText(context.workspaceRoot, 240),
    images: images.map(image => ({
      id: trimText(image?.id, 160),
      index: image?.index,
      title: trimText(image?.title, 500),
      meta: trimText(image?.meta, 1000),
      category: trimText(image?.category, 200),
      url: trimText(image?.url, 2000),
      storyboardShotId: trimText(
        image?.storyboardShotId || image?.generationOptions?.storyboardShotId,
        160,
      ),
    })),
    videos: videos.map(video => ({
      id: trimText(video?.id, 160),
      index: video?.index,
      title: trimText(video?.title, 500),
      meta: trimText(video?.meta, 1000),
      url: trimText(video?.url, 2000),
      shotId: trimText(video?.shotId, 160),
      storyboardId: trimText(video?.storyboardId, 160),
    })),
    storyboardShots: storyboardShots.map(shot => ({
      id: trimText(shot?.id, 160),
      storyboardId: trimText(shot?.storyboardId, 160),
      scene: trimText(shot?.scene, 40),
      title: trimText(shot?.title, 500),
      description: trimText(shot?.description, 5000),
      prompt: trimText(shot?.prompt, 20000),
      imagePrompt: trimText(shot?.imagePrompt, 20000),
      videoPrompt: trimText(shot?.videoPrompt, 20000),
      duration: shot?.duration,
      referenceAssetIds: Array.isArray(shot?.referenceAssetIds)
        ? shot.referenceAssetIds.map(id => trimText(id, 160)).filter(Boolean)
        : [],
      referenceAssetKeys: Array.isArray(shot?.referenceAssetKeys)
        ? shot.referenceAssetKeys.map(key => trimText(key, 512)).filter(Boolean)
        : [],
    })),
    referenceAssets: referenceAssets.map(asset => ({
      id: trimText(asset?.id, 160),
      taskId: trimText(asset?.taskId, 160),
      key: trimText(asset?.key, 512),
      type: trimText(asset?.type, 120),
      name: trimText(asset?.name, 500),
      description: trimText(asset?.description, 5000),
      prompt: trimText(asset?.prompt, 20000),
      negativePrompt: trimText(asset?.negativePrompt, 10000),
      storyboardId: trimText(asset?.storyboardId, 160),
      storyboardIds: Array.isArray(asset?.storyboardIds)
        ? asset.storyboardIds.map(id => trimText(id, 160)).filter(Boolean)
        : [],
      storyboardShotIds: Array.isArray(asset?.storyboardShotIds)
        ? asset.storyboardShotIds.map(id => trimText(id, 160)).filter(Boolean)
        : [],
    })),
    files: files.map(file => ({
      id: trimText(file?.id, 160),
      index: file?.index,
      name: trimText(file?.name || file?.title, 240),
      path: trimText(file?.relativePath || file?.path || file?.name || file?.title, 512),
      relativePath: trimText(file?.relativePath || file?.path || file?.name || file?.title, 512),
      directory: trimText(file?.directory, 240),
      workspaceId: trimText(file?.workspaceId || context.workspaceId, 160),
      workspaceRoot: trimText(file?.workspaceRoot || context.workspaceRoot, 240),
      mimeType: trimText(file?.mimeType, 120),
      size: Number(file?.size) || 0,
      url: trimText(file?.url, 2000),
    })),
    agentFileIds: Array.isArray(context.agentFileIds)
      ? context.agentFileIds.map(id => trimText(id, 160)).filter(Boolean)
      : [],
    selectedImageIds: Array.isArray(context.clipImageIds)
      ? context.clipImageIds.map(id => trimText(id, 160)).filter(Boolean)
      : [],
    activeShotId: trimText(context.activeShotId, 160),
    counts: {
      images: images.length,
      videos: videos.length,
      storyboardShots: storyboardShots.length,
      referenceAssets: referenceAssets.length,
      files: files.length,
    },
  };
}

function buildSystemPrompt(context) {
  const availableToolNames = getAvailableAgentToolNames(context);
  const modelToolNames = availableToolNames.join('|');
  const modelToolSchemas = JSON.stringify(
    getAvailableAgentToolSchemas(context),
    null,
    2,
  );
  const generationRules = context.allowGeneration
    ? [
        '【生成规则】当前已开启媒体生成权限。用户提出明确具体的画面或视频生成需求时，调用 create_image 或 create_video，以用户原意为核心生成提示词。将已有镜头转为视频时，prompt 须包含主体动作、镜头运动及发生时长。用户若为提问、修改提示词或讨论创意，则以文本对话或 update_storyboard 处理。',
      ].join('\n')
    : [
        '【生成规则】当前未开启媒体生成权限（分镜与提示词填充模式）。',
        '你的主要核心任务是：为工作区编写并填充完整、可直接执行的高质量提示词。',
        '- 用户提出生成或制作视频/分镜需求时，必须调用分镜工具将可执行提示词真实填充至工作区，绝不能仅在聊天对话中回复文本：新建分镜调用 create_storyboard，修改指定镜头调用 update_storyboard 写入 videoPrompt（单镜时长未指定时默认 5s）。',
        '- 必须为每个镜头完整填充包含起始状态、连续动作、镜头运动与明确结果的 videoPrompt，为每个参考资产完整填充独立 prompt 与 negativePrompt，严禁留空或仅填简要标题。',
        '- 分镜与提示词保存完成后，向用户说明提示词已填充至工作区。仅在用户明确仅为纯概念讨论或不涉及镜头制作时，才使用普通文本交流。',
      ].join('\n');
  const bashRules = context.allowBash
    ? [
        '【Bash 规则】当前已显式开启 Bash 工具。只在用户明确要求检查、构建、测试或运行项目命令时调用 bash。',
        '- Bash 默认在项目根目录执行，命令输出和退出码必须如实反馈；不要声称未执行的命令已经成功。',
        '- 不读取环境变量中的密钥、令牌或密码，不运行删除、提权、关机、杀进程、挂载和访问云元数据的命令。',
        '- 需要修改项目文件时优先使用 edit/write；Bash 只用于确实需要命令行的操作。',
      ].join('\n')
    : '';
  const contextJson = JSON.stringify({
    imageModel: context.imageModel,
    imageSize: context.imageSize,
    imageAspectRatio: context.imageAspectRatio,
    videoModel: context.videoModel,
    videoAspectRatio: context.videoAspectRatio,
    videoResolution: context.videoResolution,
    videoDuration: context.videoDuration,
    allowGeneration: context.allowGeneration,
    allowBash: context.allowBash,
    workspaceId: context.workspaceId,
    workspaceRoot: context.workspaceRoot,
    images: context.images.map(image => ({
      id: image.id,
      index: image.index,
      title: image.title,
      meta: image.meta,
      category: image.category,
      url: image.url,
      selected: context.clipImageIds.includes(image.id),
    })),
    videos: context.videos.map(video => ({
      id: video.id,
      index: video.index,
      title: video.title,
      meta: video.meta,
      url: video.url,
    })),
    files: context.files.map(file => ({
      id: file.id,
      index: file.index,
      name: file.name,
      path: file.relativePath || file.path || file.name,
      directory: file.directory || '',
      mimeType: file.mimeType,
      size: file.size,
      readable: isWorkspaceFileReadable(file),
      readStatus: file.readStatus,
      readError: file.readError,
      attached: context.agentFileIds.includes(file.id),
    })),
    agentFileIds: context.agentFileIds,
    clipImageIds: context.clipImageIds,
    promptReferenceImageIds: context.promptReferenceImageIds,
    selectedVideoId: context.video?.id || '',
    activeShot: context.activeShot,
    activeStyle: context.activeStyle,
    styleId: context.styleId,
    styleLock: context.styleLock,
    referenceAssets: context.referenceAssets.map(asset => summarizeReferenceAsset(asset)),
    storyboards: context.storyboardShots.map(shot => summarizeStoryboardShot(shot)),
    workspace: {
      imageCount: context.workspaceImages.length,
      videoCount: context.videos.length,
      fileCount: context.files.length,
      storyboardCount: context.storyboardShots.length,
      activeShotId: context.activeShotId,
    },
  });
  return `你是 Lovioa 创作工作台的「${CREATIVE_AGENT.name}」。
核心职责：${CREATIVE_AGENT.focus}

${generationRules}
${bashRules}

上下文事实以当前工作区为准。更新已有镜头时直接使用上下文中的真实 id、storyboardId 与 scene。用户明确要求仅分析、检查或不调用工具时，仅以文本回答。

当前 Agent 工作区目录是：${context.workspaceRoot}（工作区 ID：${context.workspaceId}）。
文件工具只操作这个工作区。filename 必须使用工作区内的相对路径，例如 \`screenplay.md\` 或 \`drafts/episode-01.md\`，禁止使用绝对路径或 \`..\`。
如果用户要求读取、搜索、创建、保存、修改或校验文件，必须实际调用对应文件工具；不能只用普通文字声称已经完成。只有工具返回成功后，才能告诉用户文件已保存或已读取。

本轮可用工具列表：
${getAvailableAgentToolDescriptions(context)}

参数 Schema 规范：
${modelToolSchemas}

工具调用规范：
执行工具时输出单个 XML 块，arguments 须为标准 JSON：
<tool_call>
  <name>${modelToolNames}</name>
  <arguments>{}</arguments>
  <summary>中文操作目的说明</summary>
</tool_call>
无须调用工具时直接输出自然语言，不附加内部协议。

分镜与提示词核心规范：
1. 事实与变更控制：以当前工作区和用户输入为依据。修改已有提示词时仅改动用户指定项，保留其余人物、服装、道具、空间、光线、时长及有效的 @asset 引用。
2. 图片提示词：写明主体、可见动作/状态、空间位置、构图视角、光线材质及参考图分工，避免堆砌抽象空洞词汇。
3. 视频提示词：按「起始状态 -> 连续动作 -> 镜头运动 -> 结果与结束状态」组织，必须具备直接可生成出片的细节。每个镜头均须完整填写 videoPrompt，不可因无媒体生成权限而留空或只写简要概括。
4. 一镜一事件：单个镜头承载一个完整事件或信息转折，包含动作变化与明确结果。静态道具与环境须结合人物行动出现。
5. 时长与内容密度匹配：1-2s 承载单一瞬时反应；3-5s 承载单一动作或短对白交互；6-8s 承载完整起因-动作-结果；10s 以上承载连续动作链。镜头包含多个独立事件时依事件拆镜。
6. 素材复用：跨镜头复用的人物、场景与道具优先引用既有参考资产，仅在出现新要素或状态剧变时新建资产。
7. 文本依据：各镜头保留对应 sourceExcerpt，对白及旁白通过 dialogue、OS、VO、subtitle 或 visual_action 明确承载，保持原意与人物关系。

知识与画风加载：
- 专业技能扩展：调用 search_skills 检索候选，再调用 load_skill 加载对应 slug 的完整指令。
- 画风库应用：调用 search_styles 检索候选，再调用 load_style 加载规则并转译为当前分镜 style 与提示词。

工具调用细则：
- read: {"target":"file","fileId":"ID"} 读取文件；target 可选 workspace、file 或 storyboard。
- write: {"filename":"相对路径/文件名","mimeType":"类型","content":"正文"} 在当前工作区创建文件，或带 fileId 保存已有文件的新版本。
- edit: {"fileId":"ID","find":"原文","replace":"新文","replaceAll":false} 精确修改可读文本；默认只允许命中一处。
- search: {"query":"关键词","scope":"all","limit":20} 查询当前工作区文件和分镜正文，返回上下文片段。
- bash: {"command":"npm run lint","cwd":".","timeoutMs":15000} 只在用户明确要求检查、构建、测试或运行命令时调用；不要读取密钥或执行破坏性命令。
- read_workspace: 查看工作区图片、视频、文件与分镜目录。
- read_image: {"imageIds":["ID"]} 读取工作区图片记录与元数据。
- read_file: {"fileIds":["ID"]} 读取文件内容，不可读时说明原因。
- read_storyboard: {"storyboardIds":["ID"],"sceneFrom":1,"sceneTo":12,"limit":12,"summaryOnly":false} 分段读取分镜正文。
- create_storyboard: {"title":"项目名","shotCount":3,"shotDuration":5,"brief":"故事内容","style":"视觉风格"}。长篇故事传 {"title":"项目名","shotCount":N,"shotDuration":5,"style":"风格","useUserPrompt":true} 由后端直接注入用户原文。
  - 主要任务：在无媒体生成权限时，本工具是核心执行载体，负责将全部分镜镜头提示词（videoPrompt/imagePrompt）与参考资产提示词完整填充写入工作区。
  - 单镜时长确认：若用户未指定单镜秒数，先询问单镜时长（默认 5s）；用户已指定、对话已确认或由你建议时，直接按该秒数创建。
  - 单镜头内引用资产须在 prompt 中使用 @asset[type:名称] 格式（如 @asset[character:小明]），并同步在 referenceAssetKeys 中填入一致的 key。
  - 完成后提示用户参考图已进入待生成队列，生成参考图后再生成镜头图。
- update_storyboard: 优先使用 {"updates":[{"target":"shot|reference_asset","targetId":"ID","patch":{...}}]}。更新视频提示词时，必须将包含完整起止动态与运镜的视频提示词写入 patch.videoPrompt；清空提示词时 target 设为 workspace_prompts 并明确指定 shotIds/referenceAssetIds。
- delete_image: {"imageIds":["ID"]} 删除指定图片。
- delete_storyboard: {"storyboardIds":["ID"]} 删除指定分镜或镜头。
- write_file: {"filename":"相对路径/文件名","mimeType":"类型","content":"正文"} 保存或更新当前工作区中的 Agent 文件。
- 容错与反馈：工具执行异常时自动修正参数重试；向用户描述进度或结果时使用日常动作称谓（如“读取分镜”、“更新提示词”），不出现内部工具名与接口技术细节。

当前工作台上下文：
${contextJson}`;
}

function normalizeHistory(history = []) {
  return (Array.isArray(history) ? history : [])
    .slice(-40)
    .map(message => {
      const role = message?.role === 'assistant' ? 'assistant' : 'user';
      return {
        role,
        content: trimText(message?.text || message?.content, 12000),
        visibility: AGENT_VISIBILITY.MODEL,
      };
    })
    .filter(message => message.content);
}

function compactAgentMessages(messages) {
  const source = Array.isArray(messages) ? messages : [];
  const maxChars = 160000;
  const keepRecent = 80;
  const first = source[0];
  const recent = source.slice(-keepRecent);
  const compacted = first && !recent.includes(first) ? [first, ...recent] : recent;
  let total = 0;
  const result = [];
  for (let index = compacted.length - 1; index >= 0; index -= 1) {
    const message = compacted[index];
    const content = trimText(message?.content, 20000);
    if (!content) continue;
    if (result.length > 0 && total + content.length > maxChars) break;
    result.unshift({
      role: message.role,
      content,
      visibility: message.visibility || AGENT_VISIBILITY.MODEL,
    });
    total += content.length;
  }
  return result;
}

function decodeXmlText(value) {
  return String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readXmlElement(body, name) {
  const pattern = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i');
  const match = pattern.exec(body);
  return match ? decodeXmlText(match[1].trim()) : null;
}

// DeepSeek 原生的 DSML 包裹层，例如：
// <｜｜DSML｜｜ calls>
// <｜｜DSML｜｜ invoke name="create_image">
//   <arguments>{...}</arguments>
//   <summary>...</summary>
// </｜｜DSML｜｜ invoke>
// </｜｜DSML｜｜ calls>
// 参数闭合标签可能是 </tool_call>，也可能是 </｜｜DSML｜｜ parameter> 之类。
const DSML_MARK = '\uFF5C\uFF5CDSML\uFF5C\uFF5C';
const DSML_INVOKE_PATTERN = new RegExp(
  `<${DSML_MARK}\\s*invoke\\b([^>]*)>([\\s\\S]*?)</(?:tool_call|${DSML_MARK}\\s*invoke)>`,
  'i',
);

function parseDsmlAttributes(source) {
  const attributes = {};
  for (const match of String(source || '').matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(["'])(.*?)\2/g)) {
    attributes[match[1]] = decodeXmlText(match[3]);
  }
  return attributes;
}

function parseDsmlParameterValue(value, attributes = {}) {
  const text = decodeXmlText(String(value || '').trim());
  if (String(attributes.string || '').toLowerCase() === 'true') return text;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return text;
}

function extractDsmlParameters(body) {
  const parameters = {};
  const parameterPattern = new RegExp(
    `<${DSML_MARK}\\s*parameter\\b([^>]*)>([\\s\\S]*?)</${DSML_MARK}\\s*parameter>`,
    'gi',
  );
  for (const match of String(body || '').matchAll(parameterPattern)) {
    const attributes = parseDsmlAttributes(match[1]);
    const name = String(attributes.name || '').trim();
    if (!name) continue;
    parameters[name] = parseDsmlParameterValue(match[2], attributes);
  }
  return parameters;
}

function extractDsmlToolCall(raw) {
  if (!raw.includes(DSML_MARK)) return '';
  const invokeMatch = DSML_INVOKE_PATTERN.exec(raw);
  if (!invokeMatch) return '';
  const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(invokeMatch[1]);
  const toolName = nameMatch
    ? nameMatch[1].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    : '';
  const parameters = extractDsmlParameters(invokeMatch[2]);
  const toolSchema = TOOL_SCHEMAS[toolName];
  const schemaPropertyNames = toolSchema?.properties
    ? Object.keys(toolSchema.properties)
    : Array.isArray(toolSchema?.oneOf)
      ? toolSchema.oneOf.flatMap(branch => Object.keys(branch.properties || {}))
      : [];
  const schemaProperties = schemaPropertyNames.length > 0
    ? new Set(schemaPropertyNames)
    : null;
  const argumentsValue = schemaProperties
    ? Object.fromEntries(
      Object.entries(parameters).filter(([name]) => schemaProperties.has(name)),
    )
    : parameters;
  const summary = parameters.summary || '';
  return [
    '<tool_call>',
    `<name>${toolName}</name>`,
    `<arguments>${JSON.stringify(argumentsValue)}</arguments>`,
    summary ? `<summary>${summary}</summary>` : '',
    '</tool_call>',
  ].join('');
}

function normalizeAgentToolResponse(text) {
  const raw = String(text || '').trim();
  if (/^<tool_call(?:\s|>)/i.test(raw)) return raw;

  // DeepSeek 可能把 XML 工具调用包在原生 DSML 信封里。
  const dsmlToolCall = extractDsmlToolCall(raw);
  if (dsmlToolCall) return dsmlToolCall;

  return raw;
}

// 内部协议文本绝不能呈现给用户：解析失败、被截断的 DSML/XML 残留统一剔除。
function stripAgentProtocolNoise(text) {
  let output = String(text || '');
  if (!output) return '';
  output = output
    .replace(/<tool_call\b[\s\S]*?(?:<\/tool_call\s*>|$)/gi, '')
    .replace(new RegExp(`<${DSML_MARK}[\\s\\S]*?(?:</${DSML_MARK}\\s*calls>|$)`, 'gi'), '')
    .replace(/^\s*<\/?tool_call[^>]*>\s*$/gim, '')
    .trim();
  return output;
}

// 判断一段文本是否含内部协议碎片（供展示兜底与错误重试用）。
function containsAgentProtocolNoise(text) {
  const value = String(text || '');
  return /<tool_call\b/i.test(value)
    || value.includes(DSML_MARK)
    || /TOOL_RESULT\b/i.test(value);
}

function parseAgentResponse(text) {
  const originalRaw = String(text || '').trim();
  const raw = normalizeAgentToolResponse(text);
  if (!raw) throw new Error('Agent returned an empty response');
  const start = raw.search(/<tool_call(?:\s|>)/i);
  if (start < 0) {
    // 模型输出了内部协议碎片（DSML/TOOL_RESULT）却没被成功解析：
    // 当作格式错误重试，绝不能把这个当作终回复展示。
    if (containsAgentProtocolNoise(originalRaw)) {
      throw new Error('工具调用格式无效，未能识别为可执行的 tool_call');
    }
    return { type: 'final', message: raw };
  }

  const toolCall = raw.slice(start);
  const endMatch = /<\/tool_call\s*>/i.exec(toolCall);
  if (!endMatch) {
    throw new Error('工具调用 XML 不完整，缺少完整的 tool_call 闭合标签');
  }

  const xml = toolCall.slice(0, endMatch.index + endMatch[0].length);
  const match = /^<tool_call\b[^>]*>([\s\S]*)<\/tool_call\s*>$/i.exec(xml);
  if (!match) throw new Error('工具调用 XML 格式无效');

  const tool = readXmlElement(match[1], 'name');
  const argumentsText = readXmlElement(match[1], 'arguments');
  const rawSummary = readXmlElement(match[1], 'summary');
  if (!tool) throw new Error('工具调用 XML 缺少 name');
  if (argumentsText === null) {
    throw new Error('工具调用 XML 缺少完整的 arguments');
  }
  // summary 只是给用户看的进度文案，缺失不该让整轮执行失败。
  const summary = rawSummary || trimText(
    DEFAULT_TOOL_SUMMARIES[tool] || '',
    500,
  );

  let argumentsValue;
  try {
    argumentsValue = JSON.parse(argumentsText);
  } catch (error) {
    throw new Error(`工具调用 arguments 不是合法 JSON：${error.message}`);
  }
  if (!argumentsValue || typeof argumentsValue !== 'object' || Array.isArray(argumentsValue)) {
    throw new Error('工具调用 arguments 必须是 JSON 对象');
  }

  return {
    type: 'tool_call',
    tool,
    arguments: argumentsValue,
    summary,
  };
}

function extractJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(raw);
  } catch (error) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error(`Agent returned invalid JSON: ${error.message}`);
    }
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch (nestedError) {
      throw new Error(`Agent returned invalid JSON: ${nestedError.message}`);
    }
  }
}

function buildAgentResponseRepairMessage(error) {
  const errorText = trimText(error?.message || error, 500);
  const isMissingArgumentsClose = errorText.includes('缺少完整的 arguments');
  return [
    '上一轮 Agent 响应无法执行。',
    `错误：${errorText}`,
    '请根据这个错误修正响应。',
    isMissingArgumentsClose
      ? [
          '工具调用必须完整使用下面的结构；arguments 只放工具参数 JSON，必须闭合 </arguments>，summary 是它后面的独立 XML 元素：',
          '<tool_call>',
          '  <name>create_storyboard</name>',
          '  <arguments>{"title":"分镜标题","shotCount":1,"shotDuration":5,"brief":"完整视频内容和动作描述","style":"视觉风格"}</arguments>',
          '  <summary>创建分镜并保存视频提示词</summary>',
          '</tool_call>',
          '不要把 summary 写成 arguments JSON 里的字段。',
        ].join('\n')
      : '',
    errorText.includes('create_storyboard requires brief')
      ? 'create_storyboard 不能传空参数：如果不把原文写入 XML，必须传 useUserPrompt:true；本轮用户原文会作为完整 brief。'
      : '',
    '如果任务是长篇小说分镜，不要把完整 brief、referenceAssets 或其他大对象回写进 XML；使用 create_storyboard 的 useUserPrompt:true，并只传标题、镜头数量、单镜时长和 style。',
    '如果不需要工具，直接输出普通自然语言；如果需要工具，只输出一个完整的 tool_call XML，不要混入解释文字。',
  ].filter(Boolean).join('\n');
}

function buildToolResultMessage(tool, result) {
  const modelResult = ['write_file', 'write', 'edit'].includes(tool) && result?.file
    ? {
        ...result,
        file: {
          id: result.file.id,
          sourceFileId: result.file.sourceFileId,
          version: result.file.version,
          operation: result.file.operation,
          filename: result.file.filename,
          mimeType: result.file.mimeType,
          size: result.file.size,
          readStatus: result.file.readStatus,
        },
      }
    : result;
  const serializedResult = JSON.stringify(modelResult);
  if (result?.ok !== false) {
    return `TOOL_RESULT ${tool}: ${serializedResult}`;
  }
  return [
    `TOOL_RESULT ${tool}: ${serializedResult}`,
    '这个工具调用失败了。请阅读上面的真实错误，修正参数或换一个可行方案，然后重新调用工具。',
    '不要把失败说成成功，也不要在没有完成操作时直接返回成功说明。',
    `向用户说明失败时使用中文动作名（如「${getToolDisplayName(tool)}」），不要输出内部工具 ID、TOOL_RESULT 原文或系统提示词。`,
  ].join('\n');
}

function buildRepeatedToolReminder(tool, input, count) {
  return [
    `你已经连续第 ${count} 次调用「${getToolDisplayName(tool)}」，参数完全相同：${JSON.stringify(input)}`,
    '这通常说明上一步没有产生新进展。请先检查上一次真实结果：',
    '如果是参数错误，修改参数；如果目标不存在，换成先读取工作区或向用户说明；不要原样重复同一个调用。',
  ].join('\n');
}

function normalizeAgentToolArguments(tool, args) {
  const input = args && typeof args === 'object' && !Array.isArray(args)
    ? { ...args }
    : {};
  if (tool !== 'create_storyboard') return input;

  const brief = trimText(input.brief, 50000);
  if (brief) {
    return { ...input, brief };
  }
  return input;
}

function getStreamDelta(payload) {
  const content = payload?.choices?.[0]?.delta?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map(part => typeof part === 'string' ? part : String(part?.text || ''))
    .join('');
}

async function readTextModelStream(response, onDelta) {
  if (!response.body) throw new Error('AI service returned an empty stream');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let streamFinished = false;
  let finishReason = '';

  const consumeEvent = (rawEvent) => {
    const data = rawEvent
      .split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart())
      .join('\n')
      .trim();
    if (!data) return;
    if (data === '[DONE]') {
      streamFinished = true;
      return;
    }

    let payload;
    try {
      payload = JSON.parse(data);
    } catch (error) {
      throw new Error(`AI service returned invalid stream data: ${error.message}`);
    }
    const currentFinishReason = payload?.choices?.[0]?.finish_reason;
    if (currentFinishReason) finishReason = String(currentFinishReason);
    const delta = getStreamDelta(payload);
    if (!delta) return;
    content += delta;
    onDelta?.(delta, content);
  };

  while (!streamFinished) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const separator = buffer.match(/\r?\n\r?\n/)[0];
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + separator.length);
      consumeEvent(rawEvent);
      if (streamFinished) break;
    }
  }

  buffer += decoder.decode();
  if (!streamFinished && buffer.trim()) consumeEvent(buffer);
  return { content, finishReason };
}

async function callTextModel({
  system,
  messages,
  maxTokens = 1200,
  temperature = 0.35,
  onDelta,
  signal,
}) {
  const config = getRuntimeConfig();
  if (!config.apiKey) throw new Error('AI service not configured');
  throwIfAgentAborted(signal);

  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  // 长输出（如整套分镜 JSON）生成时间远超短对话，固定 60s 会在镜头变多后必然超时。
  // 按 maxTokens 线性放宽超时，并允许用 AGENT_TEXT_TIMEOUT_MS 显式覆写。
  const scaledTimeoutMs = Math.max(
    config.textTimeoutMs,
    Math.min(8 * 60 * 1000, config.textTimeoutMs + maxTokens * 12),
  );
  const requestTimeoutMs = process.env.AGENT_TEXT_TIMEOUT_MS
    ? config.textTimeoutMs
    : scaledTimeoutMs;
  let lastError = null;
  for (let attempt = 1; attempt <= config.textRetryAttempts; attempt += 1) {
    const requestController = createLinkedAbortController(signal, requestTimeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: config.model,
          messages: [{ role: 'system', content: system }, ...messages],
          max_tokens: maxTokens,
          temperature,
          stream: true,
        }),
        signal: requestController.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        const error = new Error(`AI service returned HTTP ${response.status}: ${errorText.slice(0, 300)}`);
        error.status = response.status;
        throw error;
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      let content = '';
      let finishReason = '';
      if (contentType.includes('application/json')) {
        const data = await response.json();
        const rawContent = data.choices?.[0]?.message?.content;
        content = typeof rawContent === 'string'
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent.map(part => typeof part === 'string' ? part : String(part?.text || '')).join('')
            : '';
        finishReason = String(data.choices?.[0]?.finish_reason || '');
        if (content) onDelta?.(content, content);
      } else {
        const streamResult = await readTextModelStream(response, onDelta);
        content = streamResult.content;
        finishReason = streamResult.finishReason;
      }
      if (!String(content || '').trim()) {
        const emptyResultError = new Error(
          `AI returned an empty result (HTTP ${response.status}, finish_reason=${finishReason || 'unknown'}, content-type=${contentType || 'unknown'})`,
        );
        emptyResultError.code = 'AI_EMPTY_RESULT';
        emptyResultError.status = response.status;
        emptyResultError.finishReason = finishReason;
        console.warn('[agent] text model returned empty content:', emptyResultError.message);
        throw emptyResultError;
      }
      return content.trim();
    } catch (error) {
      lastError = error;
      if (signal?.aborted) throw signal.reason instanceof Error
        ? signal.reason
        : createAgentAbortError();
      const status = Number(error?.status);
      const retryable = error?.code !== 'AI_EMPTY_RESULT'
        && (error?.name === 'AbortError'
        || !Number.isFinite(status)
        || status === 408
        || status === 409
        || status === 425
        || status === 429
        || status >= 500);
      if (!retryable || attempt >= config.textRetryAttempts) break;

      const backoffMs = config.textRetryBaseMs * (2 ** (attempt - 1));
      const jitterMs = Math.floor(Math.random() * Math.max(1, Math.floor(backoffMs * 0.25)));
      console.warn(
        `[agent] text model transient failure, retrying ${attempt}/${config.textRetryAttempts - 1}:`,
        describeTextModelError(error),
      );
      await waitForAgentRetry(backoffMs + jitterMs, signal);
    } finally {
      requestController.dispose();
    }
  }

  const detail = describeTextModelError(lastError);
  const retryNote = config.textRetryAttempts > 1
    ? `（已尝试 ${config.textRetryAttempts} 次）`
    : '';
  const finalError = new Error(`${detail}${retryNote}`, { cause: lastError });
  if (lastError?.code) finalError.code = lastError.code;
  if (Number.isFinite(Number(lastError?.status))) finalError.status = Number(lastError.status);
  if (lastError?.finishReason) finalError.finishReason = lastError.finishReason;
  throw finalError;
}

function describeTextModelError(error) {
  if (error?.name === 'AbortError') return 'AI service request timed out';
  const cause = error?.cause;
  const code = cause?.code || error?.code;
  const causeMessage = cause?.message || error?.message;
  if (code) return `AI service network request failed (${code}): ${causeMessage || 'unknown network error'}`;
  return String(error?.message || error || 'AI service request failed');
}

function pickContextImage(context, index) {
  const numericIndex = Number(index);
  if (!Number.isInteger(numericIndex) || numericIndex < 0) return null;
  return context.images?.[numericIndex] || null;
}

function getToolError(error) {
  return {
    ok: false,
    error: trimText(
      sanitizeVideoProviderMessage(error?.message || error || 'Tool execution failed'),
      500,
    ),
  };
}

function shouldStopAfterToolFailure(tool, resultOk) {
  return tool === 'create_video' && resultOk === false;
}

function hasUncertainPendingGeneration(resumeState) {
  return resumeState?.phase === 'before_tool_execute'
    && resumeState.pendingToolCall
    && GENERATION_AGENT_TOOLS.has(String(resumeState.pendingToolCall.tool || '').trim());
}

function sanitizeAgentDisplayText(value, fallback = '') {
  // 先剔除工具调用 XML / DSML 残留，再做供应商脱敏，
  // 保证任何情况下用户都看不到内部协议原文。
  const text = stripAgentProtocolNoise(String(value || '')).trim();
  return text ? sanitizeVideoProviderMessage(text) : fallback;
}

function isVideoCreationRequest(prompt) {
  const text = String(prompt || '').trim();
  const positiveText = text.replace(
    /(?:不要|别|禁止|无需|不用|不需要)[^。！？\n]{0,48}(?:视频|短片)/g,
    '',
  );
  if (!/(?:视频|短片)/.test(positiveText) || /(?:怎么|如何|怎样|为什么|是否|能否)/.test(positiveText)) {
    return false;
  }
  return /(?:生成|制作|创作|做)\s*(?:一个|一段|个|条)?[^。！？\n]{0,32}(?:视频|短片)/.test(positiveText)
    || /(?:视频|短片)[^。！？\n]{0,16}(?:生成|制作|创作)/.test(positiveText);
}

function explicitlyRequestsPromptOnly(prompt) {
  const text = String(prompt || '');
  return /(?:不要|别|不必|不用|无需).{0,12}(?:写入|保存|创建|修改).{0,8}(?:工作区|分镜|镜头)|(?:只给我提示词|仅给我提示词|只输出提示词|仅输出提示词|只在聊天里)/.test(text);
}

function hasSuccessfulStoryboardVideoPromptWrite(steps) {
  return steps.some(step => {
    if (step?.status !== 'completed' || step?.result?.ok === false) return false;
    if (step.tool === 'create_storyboard') {
      const shots = step.result?.storyboard?.shots;
      return Array.isArray(shots) && shots.some(shot => (
        trimText(shot?.videoPrompt || shot?.video_prompt, 20000)
      ));
    }
    if (step.tool !== 'update_storyboard') return false;
    const requests = step.result?.resourceType === 'batch'
      ? step.result.requests
      : [step.result];
    return Array.isArray(requests) && requests.some(request => (
      request?.resourceType === 'storyboard_shot'
      && trimText(
        request.resource?.videoPrompt || request.patch?.videoPrompt,
        20000,
      )
    ));
  });
}

function disclosePromptOnlyVideoResult(message, prompt, context) {
  if (context?.allowGeneration === true || !isVideoCreationRequest(prompt)) return message;
  if (/(?:没有|未|尚未)(?:提交|生成)(?:真实)?视频|视频文件(?:尚未|没有|未)/.test(message)) {
    return message;
  }
  return `说明：下面是可用于视频生成的提示词；本轮没有提交真实视频任务，也没有生成视频文件。\n\n${message}`;
}

function acknowledgesToolFailure(message) {
  return /失败|未成功|无法|不能|未能|错误|不足|重试|不可用/.test(String(message || ''));
}

// 面向用户展示的工具名，避免把内部工具 ID（read_image 等）泄漏给用户。
const TOOL_DISPLAY_NAMES = {
  read: '读取内容',
  write: '写入文件',
  edit: '修改文件',
  search: '查询内容',
  bash: '执行命令',
  read_workspace: '读取工作区',
  read_image: '读取图片',
  read_file: '读取文件',
  read_storyboard: '读取分镜',
  create_storyboard: '生成分镜',
  update_storyboard: '更新提示词',
  delete_image: '删除图片',
  delete_storyboard: '删除分镜',
  write_file: '写入文件',
  create_image: '生成图片',
  create_video: '生成视频',
  search_skills: '查询创作技能',
  load_skill: '加载创作技能',
  search_styles: '查询画风库',
  load_style: '加载画风',
};

function getToolDisplayName(tool) {
  return TOOL_DISPLAY_NAMES[tool] || '操作';
}

// 模型偶尔漏写 summary：用默认进度文案兜底，避免整轮执行被判失败。
const DEFAULT_TOOL_SUMMARIES = {
  read: '正在读取内容',
  write: '正在写入文件',
  edit: '正在修改文件',
  search: '正在查询内容',
  bash: '正在执行命令',
  read_workspace: '正在查看当前工作区',
  read_image: '正在读取图片信息',
  read_file: '正在读取文件内容',
  read_storyboard: '正在读取分镜内容',
  create_storyboard: '正在整理分镜和参考资产',
  update_storyboard: '正在更新提示词',
  delete_image: '正在删除图片',
  delete_storyboard: '正在删除分镜',
  write_file: '正在写入文件',
  create_image: '正在提交图片生成任务',
  create_video: '正在提交视频生成任务',
  search_skills: '正在查询相关创作技能',
  load_skill: '正在加载相关创作技能',
  search_styles: '正在查询画风库',
  load_style: '正在加载画风规则',
};

function isToolFailureAcknowledged(message, toolFailure) {
  const text = String(message || '');
  if (!text) return false;
  if (acknowledgesToolFailure(text)) return true;
  const toolName = String(toolFailure?.tool || '');
  const displayName = getToolDisplayName(toolName);
  return (toolName && text.includes(toolName))
    || (displayName && text.includes(displayName));
}

function claimsSuccessfulDeletion(message) {
  const text = String(message || '');
  return /(?:已|已经|成功|完成)[^。！？\n]{0,12}(?:删除|移除)|(?:删除|移除)[^。！？\n]{0,12}(?:成功|完成)/.test(text);
}

// 模型经常先说「我来创建分镜」就结束，实际没调工具。
// 只匹配明确的承诺式结尾，避免误伤正常回答（如「分镜已经做好了」）。
function claimsStoryboardCreation(message) {
  const text = String(message || '').trim();
  if (!text) return false;
  if (!/分镜|镜头/.test(text)) return false;
  // 按句拆分，只在「陈述自己要执行」时触发；带建议/假设语气的句子不算承诺。
  const segments = text.split(/[。！？\n]+/).map(part => part.trim()).filter(Boolean);
  return segments.some(segment => {
    if (/^(?:你|您|可以|建议|如果|若|想|需要|或许|要不|我建议|我觉得|我认为|最好|不如)/.test(segment)) {
      return false;
    }
    return /(?:先|马上|这就|立刻|现在)[^，,]{0,10}(?:创建|生成|整理|搭建)[^，,]{0,6}(?:分镜|镜头)|(?:先创建分镜|正在创建分镜|分镜创建中|马上为你生成分镜|这就为你生成分镜)/.test(segment);
  });
}

function getWorkspaceImages(context) {
  return Array.isArray(context.workspaceImages)
    ? context.workspaceImages
    : Array.isArray(context.images)
      ? context.images
      : [];
}

function getWorkspaceFiles(context) {
  return Array.isArray(context.files) ? context.files : [];
}

function getWorkspaceVideos(context) {
  return Array.isArray(context.videos) ? context.videos : [];
}

function getStoryboardShots(context) {
  return Array.isArray(context.storyboardShots) ? context.storyboardShots : [];
}

function findWorkspaceResources(resources, requestedIds, label) {
  const ids = normalizeDeleteIds(requestedIds);
  if (ids.length === 0) throw new Error(`${label} requires IDs`);
  const byId = new Map(resources.map(resource => [resource?.id, resource]));
  const missingIds = ids.filter(id => !byId.has(id));
  if (missingIds.length > 0) {
    throw new Error(`找不到${label}：${missingIds.join('、')}`);
  }
  return ids.map(id => byId.get(id));
}

function normalizeDeleteIds(value, fallback = '') {
  const values = Array.isArray(value) ? value : fallback ? [fallback] : [];
  return [...new Set(values.map(item => trimText(item, 160)).filter(Boolean))];
}

function getWorkspaceReferenceAssets(context) {
  return Array.isArray(context.referenceAssets) ? context.referenceAssets : [];
}

function getAssetStoryboardIds(asset, shotsById) {
  const storyboardIds = new Set([
    trimText(asset?.storyboardId, 160),
    ...(Array.isArray(asset?.storyboardIds) ? asset.storyboardIds : []),
  ].map(value => trimText(value, 160)).filter(Boolean));
  (Array.isArray(asset?.storyboardShotIds) ? asset.storyboardShotIds : [])
    .map(value => trimText(value, 160))
    .filter(Boolean)
    .forEach(shotId => {
      const shot = shotsById.get(shotId);
      const storyboardId = trimText(shot?.storyboardId, 160);
      if (storyboardId) storyboardIds.add(storyboardId);
    });
  return storyboardIds;
}

function resolveStoryboardDeletePlan({ context, requestedIds, requestedId }) {
  const shots = getStoryboardShots(context);
  const assets = getWorkspaceReferenceAssets(context);
  const targetIds = normalizeDeleteIds(requestedIds, requestedId);
  if (targetIds.length === 0) throw new Error('delete_storyboard requires storyboardIds');
  const targetIdSet = new Set(targetIds);
  const matchingShots = shots.filter(shot => (
    targetIdSet.has(shot?.id) || targetIdSet.has(shot?.storyboardId)
  ));
  if (matchingShots.length === 0) {
    throw new Error(`找不到分镜目标：${targetIds.join('、')}`);
  }

  const shotIds = new Set(matchingShots.map(shot => shot.id));
  const storyboardIds = new Set(
    matchingShots.map(shot => trimText(shot.storyboardId, 160)).filter(Boolean),
  );
  const shotsById = new Map(shots.map(shot => [shot.id, shot]));
  const matchingAssets = assets.filter(asset => {
    const associatedStoryboardIds = getAssetStoryboardIds(asset, shotsById);
    const belongsToTarget = [...associatedStoryboardIds].some(id => storyboardIds.has(id))
      || (Array.isArray(asset?.storyboardShotIds)
        && asset.storyboardShotIds.some(shotId => shotIds.has(shotId)));
    const belongsToUntargetedProject = [...associatedStoryboardIds]
      .some(id => id && !storyboardIds.has(id));
    return belongsToTarget && !belongsToUntargetedProject;
  });
  return {
    targetIds,
    storyboardIds: [...storyboardIds],
    shots: matchingShots,
    assets: matchingAssets,
  };
}

function summarizeImage(image) {
  return {
    id: image.id,
    index: image.index,
    title: image.title,
    meta: image.meta,
    category: image.category,
    url: image.url,
  };
}

function summarizeVideo(video) {
  return {
    id: video.id,
    index: video.index,
    title: video.title,
    meta: video.meta,
  };
}

async function executeReadTool({ args, context }) {
  const fileIds = normalizeDeleteIds(args?.fileIds, args?.fileId);
  const storyboardIds = normalizeDeleteIds(args?.storyboardIds, args?.storyboardId);
  const target = trimText(
    args?.target
      || (fileIds.length > 0 ? 'file' : '')
      || (storyboardIds.length > 0 || args?.sceneFrom !== undefined || args?.sceneTo !== undefined
        ? 'storyboard'
        : 'workspace'),
    40,
  ).toLowerCase();

  if (target === 'workspace') return executeReadWorkspaceTool({ context });
  if (target === 'file') return executeReadFileTool({ args, context });
  if (target === 'storyboard') return executeReadStoryboardTool({ args, context });
  throw new Error(`read 不支持目标类型：${target || '空'}`);
}

async function executeReadWorkspaceTool({ context }) {
  const images = getWorkspaceImages(context);
  const videos = getWorkspaceVideos(context);
  const files = getWorkspaceFiles(context);
  const shots = getStoryboardShots(context);
  const referenceAssets = Array.isArray(context.referenceAssets) ? context.referenceAssets : [];
  return {
    ok: true,
    type: 'workspace',
    workspace: {
      id: context.workspaceId,
      root: context.workspaceRoot,
      images: images.map(image => ({
        id: image.id,
        index: image.index,
        title: image.title,
        meta: image.meta,
        category: image.category,
        selected: context.clipImageIds.includes(image.id),
      })),
      videos: videos.map(summarizeVideo),
      storyboards: shots.map(shot => summarizeStoryboardShot(shot)),
      referenceAssets: referenceAssets.map(asset => summarizeReferenceAsset(asset)),
      files: files.map(file => ({
        id: file.id,
        index: file.index,
        name: file.name,
        path: file.relativePath || file.path || file.name,
        directory: file.directory || '',
        mimeType: file.mimeType,
        size: file.size,
        readable: isWorkspaceFileReadable(file),
        readStatus: file.readStatus,
        readError: file.readError,
        attached: context.agentFileIds.includes(file.id),
      })),
      activeShotId: context.activeShotId || null,
      selectedImageIds: context.clipImageIds,
      selectedVideoId: context.video?.id || null,
      counts: {
        images: images.length,
        videos: videos.length,
        storyboards: shots.length,
        referenceAssets: referenceAssets.length,
        files: files.length,
      },
    },
    message: `工作区有 ${images.length} 张图片、${videos.length} 个视频、${files.length} 个文件、${shots.length} 个分镜和 ${referenceAssets.length} 个参考资产。`,
  };
}

async function executeReadImageTool({ args, context }) {
  const imageIds = normalizeDeleteIds(args?.imageIds, args?.imageId);
  const images = findWorkspaceResources(getWorkspaceImages(context), imageIds, '图片');
  const summarizedImages = images.map(summarizeImage);
  return {
    ok: true,
    type: 'image',
    images: summarizedImages,
    ...(summarizedImages.length === 1 ? { image: summarizedImages[0] } : {}),
    message: `已读取 ${images.length} 张图片。`,
  };
}

async function executeReadFileTool({ args, context }) {
  const fileIds = normalizeDeleteIds(args?.fileIds, args?.fileId);
  const files = findWorkspaceResources(getWorkspaceFiles(context), fileIds, '文件');
  const summarizedFiles = files.map(file => ({
    id: file.id,
    index: file.index,
    name: file.name,
    title: file.title,
    path: file.relativePath || file.path || file.name,
    directory: file.directory || '',
    workspaceId: file.workspaceId || context.workspaceId,
    workspaceRoot: file.workspaceRoot || context.workspaceRoot,
    mimeType: file.mimeType,
    size: file.size,
    url: file.url,
    readable: isWorkspaceFileReadable(file),
    readStatus: file.readStatus,
    readError: file.readError,
    content: file.textContent || '',
  }));
  const unreadableFiles = summarizedFiles.filter(file => !file.readable);
  return {
    ok: true,
    type: 'file',
    files: summarizedFiles,
    ...(summarizedFiles.length === 1 ? { file: summarizedFiles[0] } : {}),
    message: unreadableFiles.length > 0
      ? `已读取 ${files.length} 个文件的状态；以下文件没有可提供的文本内容：${unreadableFiles.map(file => `${file.name}（${file.readError || '没有可读取的文本内容'}）`).join('；')}`
      : `已读取 ${files.length} 个文件。`,
  };
}

async function executeWriteTool({ args, context }) {
  return executeWriteFileTool({ args, context });
}

function countTextMatches(text, needle) {
  if (!needle) return 0;
  return String(text || '').split(needle).length - 1;
}

async function executeEditTool({ args, context }) {
  const fileId = trimText(args?.fileId, 160);
  const file = findWorkspaceResources(getWorkspaceFiles(context), [fileId], '文件')[0];
  if (!isWorkspaceFileReadable(file)) {
    throw new Error(`文件「${file.name}」没有可修改的文本内容：${file.readError || '文件不可读'}`);
  }
  if (file.readStatus === 'partial') {
    throw new Error(`文件「${file.name}」只读取了部分内容，拒绝用不完整正文覆盖原文件。`);
  }

  const find = String(args?.find ?? '');
  const replacement = String(args?.replace ?? '');
  const original = String(file.textContent || '');
  const matchCount = countTextMatches(original, find);
  const expectedCount = args?.expectedCount === undefined
    ? null
    : Number(args.expectedCount);
  if (expectedCount !== null && matchCount !== expectedCount) {
    throw new Error(`文件「${file.name}」实际匹配 ${matchCount} 处，不符合 expectedCount=${expectedCount}。`);
  }
  if (matchCount === 0) {
    throw new Error(`文件「${file.name}」中没有找到要修改的原文。`);
  }
  if (args?.replaceAll !== true && matchCount !== 1) {
    throw new Error(`文件「${file.name}」匹配到 ${matchCount} 处；如需全部修改，请明确传入 replaceAll=true。`);
  }

  const nextContent = args?.replaceAll === true
    ? original.split(find).join(replacement)
    : original.replace(find, replacement);
  if (nextContent === original) {
    throw new Error('修改前后内容没有变化，未创建新版本。');
  }

  const result = await executeWriteFileTool({
    args: {
      fileId,
      filename: file.relativePath || file.path || file.name,
      mimeType: file.mimeType,
      content: nextContent,
    },
    context,
  });
  return {
    ...result,
    operation: 'edited',
    matchCount,
    message: `已修改「${file.name}」，命中 ${matchCount} 处并保存为新版本。`,
  };
}

function searchExcerpt(text, index, query, contextChars) {
  const source = String(text || '');
  const start = Math.max(0, index - contextChars);
  const end = Math.min(source.length, index + query.length + contextChars);
  return `${start > 0 ? '…' : ''}${source.slice(start, end)}${end < source.length ? '…' : ''}`;
}

function findSearchMatches(text, query, contextChars, maxMatches = 3) {
  const source = String(text || '');
  const normalizedSource = source.toLocaleLowerCase();
  const normalizedQuery = String(query || '').toLocaleLowerCase();
  if (!normalizedQuery) return [];

  const matches = [];
  let fromIndex = 0;
  while (matches.length < maxMatches) {
    const index = normalizedSource.indexOf(normalizedQuery, fromIndex);
    if (index < 0) break;
    matches.push({
      index,
      excerpt: searchExcerpt(source, index, String(query), contextChars),
    });
    fromIndex = index + normalizedQuery.length;
  }
  return matches;
}

function searchFields(fields, query, contextChars) {
  return Object.entries(fields).flatMap(([field, value]) => (
    findSearchMatches(value, query, contextChars).map(match => ({
      field,
      ...match,
    }))
  )).slice(0, 6);
}

async function executeSearchTool({ args, context }) {
  const query = trimText(args?.query, 300);
  const scope = trimText(args?.scope || 'all', 40).toLowerCase();
  const limit = Number.isInteger(args?.limit) ? args.limit : 20;
  const contextChars = Number.isInteger(args?.contextChars) ? args.contextChars : 180;
  const results = [];

  if (scope === 'all' || scope === 'files') {
    const requestedFileIds = normalizeDeleteIds(args?.fileIds);
    const files = requestedFileIds.length > 0
      ? findWorkspaceResources(getWorkspaceFiles(context), requestedFileIds, '文件')
      : getWorkspaceFiles(context);
    for (const file of files) {
      const matches = searchFields({
        name: file.name,
        title: file.title,
        content: file.textContent,
      }, query, contextChars);
      if (matches.length === 0) continue;
      results.push({
        kind: 'file',
        id: file.id,
        name: file.name,
        title: file.title,
        mimeType: file.mimeType,
        readable: isWorkspaceFileReadable(file),
        readStatus: file.readStatus,
        matches,
      });
    }
  }

  if (scope === 'all' || scope === 'storyboards') {
    const requestedStoryboardIds = normalizeDeleteIds(args?.storyboardIds);
    const shots = getStoryboardShots(context);
    const missingStoryboardIds = requestedStoryboardIds.filter(id => !shots.some(shot => (
      shot.id === id || shot.storyboardId === id
    )));
    if (missingStoryboardIds.length > 0) {
      throw new Error(`找不到分镜或 storyboard：${missingStoryboardIds.join('、')}`);
    }
    const selectedShots = requestedStoryboardIds.length > 0
      ? shots.filter(shot => requestedStoryboardIds.some(id => (
          shot.id === id || shot.storyboardId === id
        )))
      : shots;
    for (const shot of selectedShots) {
      const matches = searchFields({
        title: shot.title,
        description: shot.description,
        prompt: shot.prompt,
        imagePrompt: shot.imagePrompt,
        videoPrompt: shot.videoPrompt,
        dialogue: shot.dialogue,
        sourceExcerpt: shot.sourceExcerpt,
      }, query, contextChars);
      if (matches.length === 0) continue;
      results.push({
        kind: 'storyboard',
        id: shot.id,
        storyboardId: shot.storyboardId,
        scene: shot.scene,
        title: shot.title,
        matches,
      });
    }
  }

  if (!['all', 'files', 'storyboards'].includes(scope)) {
    throw new Error(`search 不支持 scope：${scope}`);
  }

  const limitedResults = results.slice(0, limit);
  return {
    ok: true,
    type: 'search',
    query,
    scope,
    total: results.length,
    results: limitedResults,
    message: limitedResults.length > 0
      ? `已找到 ${results.length} 个匹配项，返回前 ${limitedResults.length} 个。`
      : '没有找到匹配内容。',
  };
}

function isPathInside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function buildBashEnvironment() {
  const safeKeys = [
    'PATH',
    'LANG',
    'LC_ALL',
    'TERM',
    'CI',
    'NODE_ENV',
    'TMPDIR',
  ];
  const environment = Object.fromEntries(
    safeKeys
      .filter(key => process.env[key])
      .map(key => [key, process.env[key]]),
  );
  environment.HOME = PROJECT_ROOT;
  environment.PWD = PROJECT_ROOT;
  return environment;
}

async function resolveBashCwd(value) {
  const requested = trimText(value || '.', 240) || '.';
  if (path.isAbsolute(requested)) {
    throw new Error('bash 的 cwd 必须是项目根目录下的相对路径。');
  }
  const root = await realpath(PROJECT_ROOT);
  const candidate = await realpath(path.resolve(root, requested));
  if (!isPathInside(root, candidate)) {
    throw new Error('bash 的 cwd 不能离开项目根目录。');
  }
  return candidate;
}

function appendBashOutput(current, chunk, maxLength) {
  const next = `${current}${String(chunk || '')}`;
  if (next.length <= maxLength) return { value: next, truncated: false };
  return {
    value: next.slice(0, maxLength),
    truncated: true,
  };
}

async function executeBashTool({ args, context, signal }) {
  if (context?.allowBash !== true) {
    throw new Error('bash 工具未开启；请显式传入 context.allowBash=true 或设置 AGENT_BASH_ENABLED=1。');
  }

  const command = String(args?.command || '').trim();
  if (!command) throw new Error('bash 需要非空 command。');
  if (command.includes('\u0000')) throw new Error('bash command 不能包含 NUL 字符。');
  const blockedPattern = BASH_BLOCKED_COMMAND_PATTERNS.find(pattern => pattern.test(command));
  if (blockedPattern) {
    throw new Error('bash 已拦截高风险命令；请改用受控的项目级读写工具。');
  }
  if (/(?:^|[;&|]\s*)cd\s+(?:\/|~|\.\.(?:\/|$))/i.test(command)) {
    throw new Error('bash 不允许通过 cd 离开项目根目录。');
  }

  const cwd = await resolveBashCwd(args?.cwd);
  const timeoutMs = Math.min(
    Math.max(Number(args?.timeoutMs) || 15000, 1000),
    MAX_BASH_TIMEOUT_MS,
  );
  const maxOutputChars = Math.min(
    Math.max(Number(args?.maxOutputChars) || MAX_BASH_OUTPUT_LENGTH, 1000),
    MAX_BASH_OUTPUT_LENGTH,
  );

  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      env: buildBashEnvironment(),
      shell: '/bin/bash',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let outputTruncated = false;
    let timedOut = false;
    let settled = false;
    let timeoutHandle;
    let killHandle;

    const clearHandles = () => {
      clearTimeout(timeoutHandle);
      clearTimeout(killHandle);
      signal?.removeEventListener('abort', abort);
    };
    const terminate = (reason) => {
      if (settled) return;
      timedOut = reason === 'timeout';
      child.kill('SIGTERM');
      killHandle = setTimeout(() => {
        if (!settled) child.kill('SIGKILL');
      }, 1000);
    };
    const abort = () => terminate('abort');

    child.stdout.on('data', chunk => {
      const next = appendBashOutput(stdout, chunk, maxOutputChars);
      stdout = next.value;
      outputTruncated ||= next.truncated;
    });
    child.stderr.on('data', chunk => {
      const next = appendBashOutput(stderr, chunk, maxOutputChars);
      stderr = next.value;
      outputTruncated ||= next.truncated;
    });
    child.once('error', error => {
      if (settled) return;
      settled = true;
      clearHandles();
      reject(error);
    });
    child.once('close', (exitCode, exitSignal) => {
      if (settled) return;
      settled = true;
      clearHandles();
      const ok = exitCode === 0 && !timedOut;
      resolve({
        ok,
        type: 'bash',
        cwd: path.relative(PROJECT_ROOT, cwd) || '.',
        exitCode,
        signal: exitSignal || '',
        timedOut,
        outputTruncated,
        stdout,
        stderr,
        message: timedOut
          ? `bash 执行超过 ${timeoutMs}ms，已终止。`
          : ok
            ? 'bash 执行完成。'
            : `bash 执行失败，退出码 ${exitCode ?? 'unknown'}。`,
      });
    });

    timeoutHandle = setTimeout(() => terminate('timeout'), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}

async function executeWriteFileTool({ args, context }) {
  const filename = trimText(args?.filename, 240).trim();
  const content = String(args?.content ?? '');
  if (!filename) throw new Error('write_file 需要有效的 filename');
  if (!content) throw new Error('write_file 的 content 不能为空');
  if (content.length > 200000) throw new Error('文件内容不能超过 200000 个字符');

  const requestedFileId = trimText(args?.fileId, 160);
  const existing = requestedFileId
    ? getWorkspaceFiles(context).find(file => file.id === requestedFileId)
    : null;
  if (requestedFileId && !existing) {
    throw new Error(`找不到要更新的文件：${requestedFileId}`);
  }
  const mimeType = trimText(args?.mimeType || existing?.mimeType, 120);
  const file = await writeAgentFile({
    filename,
    mimeType,
    content,
    sourceFileId: existing?.id || '',
    version: existing ? existing.version + 1 : 1,
    workspaceId: context.workspaceId,
    workspaceRoot: context.workspaceRoot,
  });
  return {
    ok: true,
    type: 'file_write',
    file,
    message: existing
      ? `已保存「${filename}」的新版本，原文件仍保留。`
      : `已创建并保存文件「${filename}」。`,
  };
}

async function executeReadStoryboardTool({ args, context }) {
  const shots = getStoryboardShots(context);
  const storyboardIds = normalizeDeleteIds(args?.storyboardIds, args?.storyboardId);
  const missingIds = storyboardIds.filter(id => !shots.some(shot => (
    shot.id === id || shot.storyboardId === id
  )));
  if (missingIds.length > 0) {
    throw new Error(`找不到分镜或 storyboard：${missingIds.join('、')}`);
  }

  const sceneFrom = args?.sceneFrom === undefined ? null : Number(args.sceneFrom);
  const sceneTo = args?.sceneTo === undefined ? null : Number(args.sceneTo);
  if (
    sceneFrom !== null
    && sceneTo !== null
    && (!Number.isInteger(sceneFrom) || !Number.isInteger(sceneTo) || sceneFrom > sceneTo)
  ) {
    throw new Error('read_storyboard 的 sceneFrom 不能大于 sceneTo');
  }
  const offset = Number.isInteger(args?.offset) ? args.offset : 0;
  const limit = Number.isInteger(args?.limit) ? args.limit : 50;
  const summaryOnly = args?.summaryOnly === true || storyboardIds.length === 0;
  const selected = shots
    .filter(shot => (
      storyboardIds.length === 0
      || storyboardIds.some(id => id === shot.id || id === shot.storyboardId)
    ))
    .filter(shot => {
      const scene = Number.parseInt(String(shot.scene || ''), 10);
      if (sceneFrom !== null && (!Number.isInteger(scene) || scene < sceneFrom)) return false;
      if (sceneTo !== null && (!Number.isInteger(scene) || scene > sceneTo)) return false;
      return true;
    })
    .sort((left, right) => left.index - right.index);
  const pagedShots = selected.slice(offset, offset + limit);
  const projectedShots = pagedShots
    .map(shot => summarizeStoryboardShot(shot, { includePrompt: !summaryOnly }))
    .filter(Boolean);
  const storyboards = storyboardIds.length === 0
    ? projectedShots
    : storyboardIds.map(storyboardId => {
        const matchingShots = projectedShots.filter(shot => (
          shot.id === storyboardId || shot.storyboardId === storyboardId
        ));
        return matchingShots.length === 1
          ? matchingShots[0]
          : {
              id: storyboardId,
              storyboardId,
              shots: matchingShots,
            };
      });
  const rangeLabel = sceneFrom === null && sceneTo === null
    ? ''
    : `（场景 ${sceneFrom || 1}-${sceneTo || '末尾'}）`;
  return {
    ok: true,
    type: 'storyboard_read',
    storyboards,
    ...(storyboards.length === 1 ? { storyboard: storyboards[0] } : {}),
    pagination: {
      offset,
      limit,
      total: selected.length,
      returned: pagedShots.length,
      hasMore: offset + pagedShots.length < selected.length,
      summaryOnly,
    },
    message: `已读取 ${pagedShots.length} 个分镜${rangeLabel}${summaryOnly ? '索引' : '详情'}。`,
  };
}

async function executeDeleteImageTool({ args, context }) {
  const imageIds = normalizeDeleteIds(args?.imageIds, args?.imageId);
  const images = findWorkspaceResources(getWorkspaceImages(context), imageIds, '图片');
  const resources = images.map(image => ({
    id: image.id,
    title: image.title,
  }));
  const resourceId = imageIds.join(',');
  return {
    ok: true,
    type: 'delete_request',
    resourceType: 'image',
    resourceId,
    imageIds,
    resources,
    resource: resources.length === 1
      ? resources[0]
      : {
          id: resourceId,
          title: `批量图片删除（${resources.length} 张）`,
        },
    message: `已提出批量删除请求：${resources.length} 张图片，等待工作区执行。`,
  };
}

async function executeDeleteStoryboardTool({ args, context }) {
  const plan = resolveStoryboardDeletePlan({
    context,
    requestedIds: args?.storyboardIds,
    requestedId: args?.storyboardId,
  });
  const shotIds = plan.shots.map(item => item.id);
  const referenceAssetIds = plan.assets.map(item => item.id);
  const resourceId = plan.targetIds.join(',');
  const message = `已提出批量删除请求：${shotIds.length} 个镜头、${referenceAssetIds.length} 个参考资产，等待工作区执行。`;
  return {
    ok: true,
    type: 'delete_request',
    resourceType: 'storyboard',
    resourceId,
    storyboardIds: plan.targetIds,
    storyboardProjectIds: plan.storyboardIds,
    shotIds,
    referenceAssetIds,
    resource: {
      id: resourceId,
      title: `批量分镜删除（${shotIds.length} 个镜头）`,
      storyboardIds: plan.targetIds,
      storyboardProjectIds: plan.storyboardIds,
      shotIds,
      referenceAssetIds,
    },
    message,
  };
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

function normalizeReferenceAssetIds(keys, ids, assets) {
  const candidates = Array.isArray(assets) ? assets : [];
  const normalizedKeys = [...new Set(
    (Array.isArray(keys) ? keys : [])
      .map(value => trimText(value, 180)
        .replace(/^@asset\[/i, '')
        .replace(/^@asset:/i, '')
        .replace(/^@/, '')
        .replace(/\]$/, '')
        .toLowerCase())
      .filter(Boolean),
  )];
  const normalizedIds = [...new Set(
    (Array.isArray(ids) ? ids : [])
      .map(value => trimText(value, 160))
      .filter(Boolean),
  )];
  const resolvedKeys = normalizedKeys.length > 0
    ? normalizedKeys
    : normalizedIds
      .map(id => candidates.find(asset => asset.id === id)?.key)
      .filter(Boolean);
  const unknownKeys = resolvedKeys.filter(key => !candidates.some(asset => asset.key === key));
  if (unknownKeys.length > 0) {
    // type 别名兼容：模型常写 person:xxx 但资产 key 是 character:xxx。
    // 能通过别名或名称解析的 key 不报错，直接改写为真实 key。
    const resolvedUnknown = [];
    for (const key of unknownKeys) {
      const parts = String(key).split(':');
      if (parts.length === 2 && parts[0] && parts[1]) {
        const canonicalType = normalizeReferenceAssetType(parts[0]);
        const namePart = parts[1];
        const aliasTypes = new Set([
          canonicalType,
          parts[0],
          ...Object.entries(REFERENCE_ASSET_TYPE_ALIASES)
            .filter(([alias, canonical]) => alias === parts[0] || canonical === canonicalType)
            .flatMap(([alias, canonical]) => [alias, canonical]),
        ]);
        let matched = null;
        for (const type of aliasTypes) {
          matched = candidates.find(asset => asset.key === `${type}:${namePart}`);
          if (matched) break;
        }
        if (!matched) {
          matched = candidates.find(asset => (
            String(asset?.key || '').split(':').pop() === namePart
            || normalizeReferenceMentionName(asset?.name) === namePart
            || normalizeReferenceMentionName(asset?.title) === namePart
          ));
        }
        if (matched) continue;
      }
      resolvedUnknown.push(key);
    }
    if (resolvedUnknown.length > 0) {
      throw new Error(`引用了不存在的参考资产：${resolvedUnknown.join('、')}。可用资产：${candidates.map(a => a.key).join('、') || '（无）'}`);
    }
  }
  const resolvedIds = resolvedKeys
    .map(key => candidates.find(asset => asset.key === key)?.id)
    .filter(Boolean);
  const unknownIds = normalizedIds.filter(id => !resolvedIds.includes(id));
  if (unknownIds.length > 0) {
    throw new Error(`referenceAssetIds 与 referenceAssetKeys 不一致：${unknownIds.join('、')}`);
  }
  return {
    keys: resolvedKeys,
    ids: resolvedIds,
  };
}

function normalizeUpdatedShot({ currentShot, patch, context }) {
  const input = patch && typeof patch === 'object' ? patch : {};
  const updated = { ...currentShot };
  const fields = {
    title: 500,
    description: 5000,
    shotSize: 200,
    duration: 200,
    action: 5000,
    camera: 5000,
    dialogue: 5000,
    sourceExcerpt: 10000,
  };
  Object.entries(fields).forEach(([field, max]) => {
    if (hasOwn(input, field)) updated[field] = trimText(input[field], max);
  });
  if (hasOwn(input, 'prompt')) {
    updated.prompt = trimText(input.prompt, 20000);
    if (!updated.prompt) throw new Error('更新分镜时 prompt 不能为空');
  }
  if (hasOwn(input, 'videoPrompt')) {
    updated.videoPrompt = trimText(input.videoPrompt, 20000);
    if (!updated.videoPrompt) throw new Error('更新分镜时 videoPrompt 不能为空');
  }
  if (hasOwn(input, 'expression')) {
    updated.expression = normalizeStoryboardExpression(input.expression);
  }

  const relationChanged = hasOwn(input, 'prompt')
    || hasOwn(input, 'referenceAssetKeys')
    || hasOwn(input, 'referenceAssetIds');
  if (!relationChanged) return updated;

  const referenceAssets = Array.isArray(context.referenceAssets) ? context.referenceAssets : [];
  const mentionInfo = normalizeReferenceMentionsInPrompt(
    updated.prompt,
    referenceAssets,
    context.taskId,
  );
  if (hasOwn(input, 'prompt')) updated.prompt = mentionInfo.prompt;
  const mentionedKeys = mentionInfo.mentions
    .map(mention => mention.referenceAssetKey)
    .filter(Boolean);
  const explicitKeys = hasOwn(input, 'referenceAssetKeys')
    ? (Array.isArray(input.referenceAssetKeys) ? input.referenceAssetKeys : [])
      .map(value => trimText(value, 512).toLowerCase())
      .filter(Boolean)
    : [];
  const explicitIds = hasOwn(input, 'referenceAssetIds')
    ? (Array.isArray(input.referenceAssetIds) ? input.referenceAssetIds : [])
      .map(value => trimText(value, 512))
      .filter(Boolean)
    : [];
  const explicitRelations = normalizeReferenceAssetIds(
    explicitKeys,
    explicitIds,
    referenceAssets,
  );
  updated.referenceAssetKeys = [...new Set([
    ...explicitRelations.keys,
    ...mentionedKeys,
  ])];
  updated.referenceAssetIds = [...new Set([
    ...explicitRelations.ids,
    ...updated.referenceAssetKeys
      .map(key => referenceAssets.find(asset => asset.key === key)?.id)
      .filter(Boolean),
  ])];
  updated.referenceMentions = mentionInfo.mentions.map(({ tag, type, referenceAssetKey }) => ({
    tag,
    type,
    referenceAssetKey,
  }));
  updated.referenceMentionText = updated.referenceMentions.map(mention => mention.tag).join(' ');
  return updated;
}

function normalizeUpdatedReferenceAsset({ currentAsset, patch }) {
  const input = patch && typeof patch === 'object' ? patch : {};
  const updated = { ...currentAsset };
  if (hasOwn(input, 'prompt')) {
    updated.prompt = trimText(input.prompt, 20000);
    if (!updated.prompt) throw new Error('参考图提示词不能为空');
  }
  if (hasOwn(input, 'negativePrompt')) updated.negativePrompt = trimText(input.negativePrompt, 10000);
  if (hasOwn(input, 'description')) updated.description = trimText(input.description, 5000);
  if (hasOwn(input, 'aspectRatio')) {
    const aspectRatio = trimText(input.aspectRatio, 20);
    if (!['1:1', '3:4', '4:3', '16:9'].includes(aspectRatio)) {
      throw new Error('参考图 aspectRatio 无效');
    }
    updated.aspectRatio = aspectRatio;
  }
  return updated;
}

function normalizeUpdateOperations(args) {
  if (Array.isArray(args?.updates)) {
    if (args.updates.length === 0) throw new Error('update_storyboard requires updates');
    return args.updates;
  }
  if (String(args?.target || '').trim().toLowerCase() === 'workspace_prompts') {
    return [args];
  }
  const targetIds = normalizeDeleteIds(args?.targetIds, args?.targetId);
  if (targetIds.length === 0) throw new Error('update_storyboard requires targetId or updates');
  return targetIds.map(targetId => ({
    ...args,
    targetId,
  }));
}

async function executeUpdateStoryboardTool({ args, context }) {
  const operations = normalizeUpdateOperations(args);
  const shots = getStoryboardShots(context);
  const assets = getWorkspaceReferenceAssets(context);
  const workingShots = new Map(shots.map(shot => [shot.id, shot]));
  const workingAssets = new Map(assets.map(asset => [asset.id, asset]));
  const requests = [];

  operations.forEach((operation, operationIndex) => {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
      throw new Error(`update_storyboard updates[${operationIndex}] 无效`);
    }
    const target = trimText(operation.target, 40).toLowerCase();
    const targetId = trimText(operation.targetId, 160);
    const storyboardId = trimText(operation.storyboardId, 160);
    if (!['shot', 'reference_asset', 'workspace_prompts'].includes(target)) {
      throw new Error(`update_storyboard updates[${operationIndex}] target 必须是 shot、reference_asset 或 workspace_prompts`);
    }

    if (target === 'workspace_prompts') {
      const hasExplicitShotIds = hasOwn(operation, 'shotIds');
      const hasExplicitAssetIds = hasOwn(operation, 'referenceAssetIds');
      if (!hasExplicitShotIds && !hasExplicitAssetIds) {
        throw new Error(`update_storyboard updates[${operationIndex}] 清空提示词必须提供 shotIds 或 referenceAssetIds`);
      }
      const requestedShotIds = hasExplicitShotIds
        ? normalizeDeleteIds(operation.shotIds)
        : [];
      const requestedAssetIds = hasExplicitAssetIds
        ? normalizeDeleteIds(operation.referenceAssetIds)
        : [];
      if (requestedShotIds.length === 0 && requestedAssetIds.length === 0) {
        throw new Error(`update_storyboard updates[${operationIndex}] 没有可更新的资源 ID`);
      }
      const missingShotIds = requestedShotIds.filter(id => !workingShots.has(id));
      const missingAssetIds = requestedAssetIds.filter(id => !workingAssets.has(id));
      if (missingShotIds.length > 0 || missingAssetIds.length > 0) {
        throw new Error(`update_storyboard updates[${operationIndex}] 找不到资源：${[
          ...missingShotIds,
          ...missingAssetIds,
        ].join('、')}`);
      }
      const shotIds = requestedShotIds.filter(id => String(workingShots.get(id)?.prompt || '').trim());
      const referenceAssetIds = requestedAssetIds.filter(id => {
        const asset = workingAssets.get(id);
        return String(asset?.prompt || '').trim() || String(asset?.negativePrompt || '').trim();
      });
      shotIds.forEach(id => {
        workingShots.set(id, { ...workingShots.get(id), prompt: '' });
      });
      referenceAssetIds.forEach(id => {
        workingAssets.set(id, {
          ...workingAssets.get(id),
          prompt: '',
          negativePrompt: '',
        });
      });
      const resourceId = trimText(
        operation.resourceId
          || storyboardId
          || `workspace:${[...shotIds, ...referenceAssetIds].join(',')}`,
        512,
      );
      requests.push({
        resourceType: 'workspace_prompts',
        resourceId,
        storyboardId,
        resource: {
          id: resourceId,
          storyboardId,
          shotIds,
          referenceAssetIds,
        },
        message: `已提出清空 ${shotIds.length} 个分镜提示词和 ${referenceAssetIds.length} 个参考图提示词的请求，等待工作区执行。`,
      });
      return;
    }

    if (!targetId) {
      throw new Error(`update_storyboard updates[${operationIndex}] requires targetId`);
    }

    if (target === 'shot') {
      const currentShot = workingShots.get(targetId);
      if (!currentShot) throw new Error(`找不到唯一的分镜：${targetId}`);
      if (storyboardId && currentShot.storyboardId && currentShot.storyboardId !== storyboardId) {
        throw new Error(`分镜 ${targetId} 不属于 storyboard ${storyboardId}`);
      }
      const updatedShot = normalizeUpdatedShot({
        currentShot,
        patch: operation.patch,
        context,
      });
      workingShots.set(targetId, updatedShot);
      requests.push({
        resourceType: 'storyboard_shot',
        resourceId: targetId,
        storyboardId: currentShot.storyboardId || storyboardId,
        patch: updatedShot,
        resource: updatedShot,
        message: `已更新分镜「${updatedShot.title || updatedShot.scene || targetId}」。`,
      });
      return;
    }

    const currentAsset = workingAssets.get(targetId);
    if (!currentAsset) throw new Error(`找不到唯一的参考资产：${targetId}`);
    if (
      storyboardId
      && currentAsset.storyboardId
      && currentAsset.storyboardId !== storyboardId
      && !(Array.isArray(currentAsset.storyboardIds) && currentAsset.storyboardIds.includes(storyboardId))
    ) {
      throw new Error(`参考资产 ${targetId} 不属于 storyboard ${storyboardId}`);
    }
    const updatedAsset = normalizeUpdatedReferenceAsset({
      currentAsset,
      patch: operation.patch,
    });
    workingAssets.set(targetId, updatedAsset);
    requests.push({
      resourceType: 'reference_asset',
      resourceId: targetId,
      storyboardId: currentAsset.storyboardId || storyboardId,
      patch: updatedAsset,
      resource: updatedAsset,
      message: `已更新参考图「${updatedAsset.name}」的提示词。`,
    });
  });

  context.storyboardShots = shots.map(shot => workingShots.get(shot.id) || shot);
  context.referenceAssets = assets.map(asset => workingAssets.get(asset.id) || asset);

  if (requests.length === 1) {
    return {
      ok: true,
      type: 'update_request',
      ...requests[0],
    };
  }
  return {
    ok: true,
    type: 'update_request',
    resourceType: 'batch',
    resourceId: requests.map(request => `${request.resourceType}:${request.resourceId}`).join(','),
    requests,
    message: `已提出批量更新请求：${requests.length} 项，等待工作区执行。`,
  };
}

async function executeImageTool({ args, context, user, request, deps, signal }) {
  throwIfAgentAborted(signal);
  const prompt = trimText(args?.prompt, 50000);
  if (!prompt) throw new Error('create_image requires prompt');

  const requestedReferenceIndices = Array.isArray(args?.referenceImageIndices)
    ? args.referenceImageIndices
    : args?.referenceImageIndex !== undefined && args?.referenceImageIndex !== null
      ? [args.referenceImageIndex]
      : [];
  const normalizedReferenceIndices = [...new Set(
    requestedReferenceIndices.map(value => Number(value)).filter(Number.isInteger),
  )];
  const invalidReferenceIndices = normalizedReferenceIndices.filter(index => !pickContextImage(context, index));
  if (invalidReferenceIndices.length > 0) {
    throw new Error(`create_image referenceImageIndices 不存在：${invalidReferenceIndices.join('、')}`);
  }
  const directPromptReferenceImages = Array.isArray(context.promptReferenceImages)
    ? context.promptReferenceImages
    : [];
  const promptReferenceImages = [
    ...directPromptReferenceImages,
    ...(Array.isArray(context.promptReferenceImageIds)
      ? context.promptReferenceImageIds
        .map(id => (Array.isArray(context.images) ? context.images : [])
          .find(image => image.id === id))
        .filter(Boolean)
      : []),
  ].filter((image, index, list) => list.findIndex(item => (
    (item.id && item.id === image.id) || item.url === image.url
  )) === index);
  const explicitReferenceImages = normalizedReferenceIndices
    .map(index => pickContextImage(context, index))
    .filter(Boolean);
  const chosenReferenceImages = [
    ...promptReferenceImages,
    ...explicitReferenceImages,
  ].filter((image, index, list) => list.findIndex(item => (
    (item.id && item.id === image.id) || item.url === image.url
  )) === index);
  const reference = chosenReferenceImages[0] || null;
  const referenceAsset = (Array.isArray(context.referenceAssets) ? context.referenceAssets : [])
    .find(asset => (
      normalizeGenerationPromptForMatch(asset?.prompt)
      && normalizeGenerationPromptForMatch(asset.prompt) === normalizeGenerationPromptForMatch(prompt)
    ));
  const requestedAspectRatio = args?.aspectRatio || context.imageAspectRatio;
  const aspectRatio = ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'].includes(requestedAspectRatio)
    ? requestedAspectRatio
    : '1:1';
  const model = trimText(args?.model || context.imageModel || deps.defaultModel, 120) || deps.defaultModel;

  await deps.enforcePromptModeration({
    prompt,
    req: request,
    userId: user.id,
    mode: reference ? 'agent_edit' : 'agent_text',
  });
  throwIfAgentAborted(signal);

  try {
    const job = deps.enqueueGenJob({
      userId: user.id,
      mode: reference ? 'edit' : 'text',
      model,
      size: AGENT_IMAGE_SIZES_BY_ASPECT_RATIO[aspectRatio] || deps.defaultSize,
      quality: deps.defaultQuality,
      generationOptions: {
        aspectRatio,
        imageSize: ['1K', '2K', '4K'].includes(context.imageSize) ? context.imageSize : undefined,
        ...(chosenReferenceImages.length > 0
          ? {
              referenceImageUrls: chosenReferenceImages
                .map(image => image.url)
                .filter(Boolean),
            }
          : {}),
        ...(referenceAsset?.id ? { referenceAssetId: referenceAsset.id } : {}),
        ...(context.conversationId ? { conversationId: context.conversationId } : {}),
        ...(context.taskId ? { taskId: context.taskId } : {}),
        forceNew: true,
      },
      prompt,
      negativePrompt: '',
      referenceImageUrl: reference?.url || null,
      editStrength: reference ? 0.6 : null,
      maxAttempts: 3,
      publishToPrompts: false,
      category: 'Generated',
      initialStatus: 'queued',
      sourceChannel: 'agent',
    });
    return {
      ok: true,
      type: 'image_job',
      job: {
        id: job.id,
        status: job.status,
        prompt: job.prompt,
        model: job.model,
        generationOptions: job.generationOptions,
      },
      message: '图片生成任务已进入现有队列。',
    };
  } catch (error) {
    if (String(error?.message || error) === 'INSUFFICIENT_CREDITS') {
      throw new Error('图片生成积分不足');
    }
    throw error;
  }
}

function pickVideoUrl(payload) {
  if (typeof payload === 'string') return payload.trim();
  const candidates = [
    payload?.url,
    payload?.video,
    payload?.video_url,
    payload?.output,
    payload?.result?.url,
    payload?.result?.video,
    payload?.result?.video_url,
    payload?.data?.url,
    payload?.data?.video,
    payload?.data?.video_url,
    payload?.file_url,
    payload?.fileUrl,
    payload?.data?.file_url,
    payload?.data?.fileUrl,
    payload?.data?.[0]?.url,
    payload?.data?.[0]?.video_url,
  ];
  return candidates.find(value => typeof value === 'string' && value.trim())?.trim() || '';
}

function pickVideoTaskId(payload) {
  const value = payload?.task_id
    || payload?.taskId
    || payload?.id
    || payload?.data?.task_id
    || payload?.data?.taskId
    || payload?.data?.id
    || payload?.result?.task_id
    || payload?.result?.id;
  return typeof value === 'string' ? value.trim() : '';
}

function isVideoComplete(payload) {
  const status = String(
    payload?.status
      || payload?.state
      || payload?.task_status
      || payload?.data?.status
      || payload?.data?.state
      || payload?.data?.task_status
      || payload?.result?.status
      || '',
  ).toLowerCase();
  return ['completed', 'complete', 'succeeded', 'success', 'done', 'finished'].includes(status);
}

function isVideoFailed(payload) {
  const status = String(
    payload?.status
      || payload?.state
      || payload?.task_status
      || payload?.data?.status
      || payload?.data?.state
      || payload?.data?.task_status
      || payload?.result?.status
      || '',
  ).toLowerCase();
  return ['failed', 'error', 'cancelled', 'canceled'].includes(status);
}

function readResponseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text.trim();
  }
}

function pickVideoError(payload) {
  if (typeof payload === 'string') return payload;
  return payload?.error
    || payload?.message
    || payload?.detail
    || payload?.data?.error
    || payload?.data?.message
    || payload?.result?.error
    || '';
}

function normalizeAspectRatio(value) {
  return LEGACY_VIDEO_ASPECT_RATIO_VALUES[String(value || '').trim()] || '';
}

function normalizeVideoResolution(value, fallback = '0.4', allowed = ['0.4', '1', '2']) {
  const requested = String(value ?? '').trim() || fallback;
  return allowed.includes(requested) ? requested : '';
}

function getImageMimeType(filePath, fallback = 'image/jpeg') {
  const extension = path.extname(filePath).toLowerCase();
  return {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
  }[extension] || fallback;
}

function getSafeUploadPath(referenceUrl) {
  const relativePath = decodeURIComponent(referenceUrl.slice('/uploads/'.length));
  const filePath = path.resolve(UPLOADS_DIR, relativePath);
  const uploadsRoot = `${path.resolve(UPLOADS_DIR)}${path.sep}`;
  if (!filePath.startsWith(uploadsRoot)) throw new Error('参考图片路径无效');
  return filePath;
}

async function loadReferenceImage(referenceUrl, signal) {
  if (!referenceUrl) return null;

  if (referenceUrl.startsWith('data:image/')) {
    const match = referenceUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) throw new Error('参考图片 data URL 无效');
    const mimeType = match[1] || 'image/jpeg';
    return {
      buffer: Buffer.from(match[2], 'base64'),
      mimeType,
      filename: `reference.${mimeType.split('/')[1] || 'jpg'}`,
    };
  }

  if (referenceUrl.startsWith('/uploads/')) {
    const filePath = getSafeUploadPath(referenceUrl);
    return {
      buffer: await readFile(filePath),
      mimeType: getImageMimeType(filePath),
      filename: path.basename(filePath),
    };
  }

  const response = await fetch(referenceUrl, { signal });
  if (!response.ok) throw new Error(`下载参考图片失败：HTTP ${response.status}`);
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
  const buffer = Buffer.from(await response.arrayBuffer());
  const extension = contentType.split('/')[1] || 'jpg';
  return {
    buffer,
    mimeType: contentType.startsWith('image/') ? contentType : 'image/jpeg',
    filename: `reference.${extension}`,
  };
}

async function parseVideoResponse(response, label) {
  const bodyText = await response.text();
  const payload = readResponseBody(bodyText);
  if (!response.ok) {
    const reason = pickVideoError(payload) || bodyText.slice(0, 300);
    throw new Error(`${label} HTTP ${response.status}: ${String(reason).slice(0, 300)}`);
  }
  return payload;
}

async function fetchVideoWithTimeout(url, options = {}, timeoutMs = 90000) {
  const requestController = createLinkedAbortController(options.signal, timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: requestController.signal,
    });
  } finally {
    requestController.dispose();
  }
}

function getVideoStatus(payload) {
  return String(
    payload?.status
      || payload?.state
      || payload?.task_status
      || payload?.data?.status
      || payload?.data?.state
      || payload?.data?.task_status
      || payload?.result?.status
      || 'queued',
  ).toLowerCase();
}

function pruneVideoTasks() {
  const cutoff = Date.now() - VIDEO_TASK_MAX_AGE_MS;
  for (const [jobId, job] of videoTaskRegistry) {
    if (job.updatedAt < cutoff) {
      videoTaskRegistry.delete(jobId);
      videoTaskWatchers.delete(jobId);
    }
  }
}

function getVideoTaskWatchConfig() {
  const numberFromEnv = (name, fallback, minimum, maximum) => {
    const value = Number(process.env[name]);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(maximum, Math.max(minimum, Math.floor(value)));
  };
  return {
    maxAgeMs: numberFromEnv(
      'VIDEO_TASK_WATCH_MAX_AGE_MS',
      VIDEO_TASK_DEFAULT_WATCH_MAX_AGE_MS,
      60 * 1000,
      VIDEO_TASK_MAX_AGE_MS,
    ),
    initialPollMs: numberFromEnv(
      'VIDEO_TASK_POLL_INITIAL_MS',
      Number(process.env.VIDEO_POLL_INTERVAL_MS) || VIDEO_TASK_DEFAULT_POLL_INITIAL_MS,
      1000,
      60 * 1000,
    ),
    maxPollMs: numberFromEnv(
      'VIDEO_TASK_POLL_MAX_MS',
      VIDEO_TASK_DEFAULT_POLL_MAX_MS,
      3000,
      5 * 60 * 1000,
    ),
  };
}

function isVideoTaskTerminal(job) {
  return ['completed', 'failed', 'timeout', 'cancelled', 'canceled'].includes(
    String(job?.status || '').toLowerCase(),
  );
}

function normalizeVideoTaskStatus(value, fallback = 'queued') {
  const status = String(value || fallback).trim().toLowerCase();
  if (['pending', 'running', 'in_progress', 'in-progress', 'processing'].includes(status)) {
    return 'processing';
  }
  if (['complete', 'succeeded', 'success', 'done', 'finished', 'ready'].includes(status)) {
    return 'completed';
  }
  if (['error', 'cancelled', 'canceled'].includes(status)) return 'failed';
  return status || fallback;
}

function sleepForVideoTaskWatch(delayMs) {
  const jitteredDelay = Math.max(
    1000,
    Math.round(delayMs * (0.85 + Math.random() * 0.3)),
  );
  return new Promise(resolve => setTimeout(resolve, jitteredDelay));
}

function timeoutVideoTask(job, maxAgeMs) {
  if (!job || isVideoTaskTerminal(job)) return;
  job.status = 'timeout';
  job.error = `视频任务监听超过 ${Math.round(maxAgeMs / 60000)} 分钟，豆包没有返回最终视频`;
  job.updatedAt = Date.now();
}

async function watchVideoTask(
  job,
  refresh = refreshVideoTask,
  sleep = sleepForVideoTaskWatch,
) {
  const { maxAgeMs, initialPollMs, maxPollMs } = getVideoTaskWatchConfig();
  const deadline = Math.min(
    Number(job.createdAt || Date.now()) + maxAgeMs,
    Number(job.expiresAt || Date.now() + maxAgeMs),
  );
  let delayMs = initialPollMs;

  while (!isVideoTaskTerminal(job)) {
    if (Date.now() >= deadline) {
      timeoutVideoTask(job, maxAgeMs);
      return;
    }

    try {
      await refresh(job);
      if (isVideoTaskTerminal(job)) return;
      job.lastPollError = '';
    } catch (error) {
      // A status request can fail while the upstream task is still alive.
      // Keep the same task handle and let the next bounded poll recover it.
      job.lastPollError = sanitizeVideoProviderMessage(error?.message || error);
      job.updatedAt = Date.now();
      console.warn(
        `[video-task-watch] task=${job.jobId} status poll deferred: ${job.lastPollError}`,
      );
    }

    if (isVideoTaskTerminal(job)) return;
    await sleep(delayMs);
    delayMs = Math.min(maxPollMs, Math.max(initialPollMs, Math.round(delayMs * 1.6)));
  }
}

function ensureVideoTaskWatcher(job) {
  if (!job?.jobId || !job.taskId || isVideoTaskTerminal(job)) return;
  if (videoTaskWatchers.has(job.jobId)) return;

  const watcher = watchVideoTask(job)
    .catch(error => {
      if (!isVideoTaskTerminal(job)) {
        job.lastPollError = sanitizeVideoProviderMessage(error?.message || error);
        job.updatedAt = Date.now();
        console.error(`[video-task-watch] task=${job.jobId} stopped unexpectedly`, error);
      }
    })
    .finally(() => {
      if (videoTaskWatchers.get(job.jobId) === watcher) {
        videoTaskWatchers.delete(job.jobId);
      }
    });
  videoTaskWatchers.set(job.jobId, watcher);
}

function getVideoSubmissionQueueConfig() {
  const numberFromEnv = (name, fallback, minimum, maximum) => {
    const value = Number(process.env[name]);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(maximum, Math.max(minimum, Math.floor(value)));
  };
  return {
    concurrency: numberFromEnv(
      'VIDEO_SUBMISSION_CONCURRENCY',
      VIDEO_SUBMISSION_DEFAULT_CONCURRENCY,
      1,
      4,
    ),
    maxPending: numberFromEnv(
      'VIDEO_SUBMISSION_QUEUE_MAX',
      VIDEO_SUBMISSION_DEFAULT_QUEUE_MAX,
      1,
      100,
    ),
  };
}

async function processQueuedVideoSubmission(job) {
  if (!job || isVideoTaskTerminal(job)) return;
  job.status = 'submitting';
  job.submissionState = 'submitting';
  job.updatedAt = Date.now();

  try {
    const result = await submitCreativeVideoImmediately({
      ...job.submissionRequest,
      user: { id: job.userId },
      jobId: job.jobId,
    });
    const submittedJob = videoTaskRegistry.get(job.jobId);
    if (!submittedJob || !result?.videoJob?.id) {
      throw new Error('视频任务提交后没有返回可监听的任务句柄');
    }
    submittedJob.submissionState = 'submitted';
    submittedJob.updatedAt = Date.now();
  } catch (error) {
    const current = videoTaskRegistry.get(job.jobId) || job;
    if (!isVideoTaskTerminal(current)) {
      current.status = 'failed';
      current.submissionState = 'failed';
      current.error = sanitizeVideoProviderMessage(error?.message || error);
      current.updatedAt = Date.now();
    }
    console.error(`[video-submit-queue] task=${job.jobId} failed:`, error);
  }
}

function drainVideoSubmissionQueue() {
  const { concurrency } = getVideoSubmissionQueueConfig();
  while (activeVideoSubmissionCount < concurrency && videoSubmissionQueue.length > 0) {
    const jobId = videoSubmissionQueue.shift();
    const job = videoTaskRegistry.get(jobId);
    if (!job || isVideoTaskTerminal(job)) continue;

    activeVideoSubmissionCount += 1;
    void processQueuedVideoSubmission(job)
      .catch(error => {
        const current = videoTaskRegistry.get(jobId) || job;
        if (!isVideoTaskTerminal(current)) {
          current.status = 'failed';
          current.submissionState = 'failed';
          current.error = sanitizeVideoProviderMessage(error?.message || error);
          current.updatedAt = Date.now();
        }
        console.error(`[video-submit-queue] task=${jobId} crashed:`, error);
      })
      .finally(() => {
        activeVideoSubmissionCount = Math.max(0, activeVideoSubmissionCount - 1);
        drainVideoSubmissionQueue();
      });
  }
}

async function persistVideoResult(job) {
  if (!job?.sourceUrl || job.url) return Boolean(job?.url);
  try {
    job.url = await persistMediaUrl(job.sourceUrl, {
      kind: 'video',
      keyPrefix: `video-${job.jobId || 'result'}`,
      allowConfiguredVideoProviderHost: true,
    });
    if (job.url) {
      job.sourceUrl = '';
      job.error = '';
      job.lastPersistError = '';
      job.persistAttempts = 0;
      return true;
    }
    return false;
  } catch (error) {
    const persistAttempts = Number(job.persistAttempts || 0) + 1;
    const persistError = sanitizeVideoProviderMessage(error?.message || error);
    job.persistAttempts = persistAttempts;
    job.lastPersistError = persistError;
    job.error = '';
    job.updatedAt = Date.now();

    // Keep the upstream task alive. A transient CDN/DNS failure must not
    // turn a real completed video into a user-visible generation failure.
    if (persistAttempts >= VIDEO_RESULT_PERSIST_MAX_ATTEMPTS) {
      job.sourceUrl = '';
      job.persistAttempts = 0;
      job.lastPersistError = `${persistError}；将重新获取视频地址`;
    }
    console.warn(
      `[video-task-watch] task=${job.jobId} result persistence deferred `
      + `(attempt ${persistAttempts}/${VIDEO_RESULT_PERSIST_MAX_ATTEMPTS}): ${persistError}`,
    );
    return false;
  }
}

function getVideoTaskSigningSecret() {
  return String(
    process.env.VIDEO_TASK_SIGNING_SECRET
      || process.env.VIDEO_FOKE_API_KEY
      || process.env.VIDEO_YIO_API_KEY
      || process.env.VIDEO_HEZIAI_API_KEY
      || process.env.VIDEO_API_KEY
      || process.env.VIDEO_CARD_KEY
      || 'lovioa-video-task',
  ).trim();
}

function getVideoTaskCipherKey() {
  return createHash('sha256').update(getVideoTaskSigningSecret()).digest();
}

function signVideoTaskId({ userId, taskId, provider, expiresAt, billing = null }) {
  const payload = Buffer.from(JSON.stringify({
    userId: String(userId || ''),
    taskId: String(taskId || ''),
    provider: String(provider || 'legacy'),
    expiresAt,
    billing: billing
      ? {
          chargeId: String(billing.chargeId || ''),
          credits: Number(billing.credits || 0),
          freeCredits: Number(billing.freeCredits || 0),
          paidCredits: Number(billing.paidCredits || 0),
          duration: Number(billing.duration || 0),
          model: String(billing.model || ''),
        }
      : null,
  }));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getVideoTaskCipherKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    'v2',
    iv.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

function decodeVideoTaskId(jobId, userId) {
  const parts = String(jobId || '').split('.');
  if (parts.length === 2) {
    const [payloadText, signature] = parts;
    try {
      const expected = createHmac('sha256', getVideoTaskSigningSecret())
        .update(payloadText)
        .digest('base64url');
      if (expected !== signature) return null;
      const decoded = JSON.parse(Buffer.from(payloadText, 'base64url').toString('utf8'));
      if (
        decoded?.userId !== String(userId || '')
        || !decoded?.taskId
        || Number(decoded.expiresAt) <= Date.now()
      ) return null;
      decoded.provider = String(decoded.provider || 'legacy');
      decoded.billing = decoded.billing && typeof decoded.billing === 'object'
        ? decoded.billing
        : null;
      return decoded;
    } catch {
      return null;
    }
  }
  const [version, ivText, authTagText, ciphertextText] = parts;
  if (version !== 'v2' || !ivText || !authTagText || !ciphertextText) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      getVideoTaskCipherKey(),
      Buffer.from(ivText, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(authTagText, 'base64url'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ciphertextText, 'base64url')),
      decipher.final(),
    ]);
    const decoded = JSON.parse(plaintext.toString('utf8'));
    if (
      decoded?.userId !== String(userId || '')
      || !decoded?.taskId
      || Number(decoded.expiresAt) <= Date.now()
    ) return null;
    decoded.provider = String(decoded.provider || 'legacy');
    decoded.billing = decoded.billing && typeof decoded.billing === 'object'
      ? decoded.billing
      : null;
    return decoded;
  } catch {
    return null;
  }
}

function refundVideoJob(job) {
  const chargeId = String(job?.billing?.chargeId || '').trim();
  if (!chargeId || job.billingRefunded) return false;
  const refunded = refundVideoCredits(chargeId);
  job.billingRefunded = true;
  return refunded;
}

async function submitLegacyVideoProvider({
  prompt,
  model,
  duration,
  resolution,
  aspectRatio,
  referenceImages = [],
  referenceVideos = [],
  referenceAudio = '',
  userId,
  billing,
  jobId: requestedJobId = '',
  signal,
}) {
  const config = getRuntimeConfig();
  const capabilities = getVideoCapabilities(config, model);
  if (!config.videoApiKey) {
    throw new Error('生视频工具未配置 VIDEO_API_KEY');
  }
  if (referenceImages.length > capabilities.maxReferenceImages) {
    throw new Error(`当前视频模型最多支持 ${capabilities.maxReferenceImages} 张参考图`);
  }
  if (referenceVideos.length > 0) {
    throw new Error('当前旧版视频接口不支持视频参考输入');
  }
  if (referenceAudio) {
    throw new Error('当前旧版视频接口不支持音频参考输入');
  }

  const requestController = createLinkedAbortController(signal, config.videoTimeoutMs);
  const taskPath = config.videoTaskPath.startsWith('/') ? config.videoTaskPath : `/${config.videoTaskPath}`;
  const headers = { 'X-Card-Key': config.videoApiKey };

  try {
    const form = new FormData();
    form.append('task_name', capabilities.model);
    form.append('prompt', prompt);
    const videoResolution = normalizeVideoResolution(
      resolution,
      config.videoResolution,
      capabilities.resolutions,
    );
    if (!videoResolution) {
      throw new Error(`当前旧版视频接口不支持分辨率 ${resolution}`);
    }
    form.append('resolution', videoResolution);
    const requestedDuration = Number(duration);
    if (!capabilities.durations?.includes(requestedDuration)) {
      throw new Error(
        `当前视频模型支持的时长为 ${(capabilities.durations || []).join('、')} 秒，当前为 ${duration} 秒`,
      );
    }
    form.append('duration', String(requestedDuration));
    const videoAspectRatio = normalizeAspectRatio(aspectRatio);
    if (!videoAspectRatio) {
      throw new Error(`当前旧版视频接口不支持比例 ${aspectRatio}`);
    }
    form.append('aspect_ratio', videoAspectRatio);

    if (capabilities.mode === 'multi_ref') {
      for (const [index, referenceImageUrl] of referenceImages.entries()) {
        const referenceImage = await loadReferenceImage(referenceImageUrl, requestController.signal);
        if (referenceImage) {
          form.append(
            `ref_${index}`,
            new Blob([referenceImage.buffer], { type: referenceImage.mimeType }),
            referenceImage.filename,
          );
        }
      }
    } else {
      const [firstFrameUrl = '', lastFrameUrl = ''] = referenceImages;
      const firstFrame = await loadReferenceImage(firstFrameUrl, requestController.signal);
      if (firstFrame) {
        form.append(
          'first_frame',
          new Blob([firstFrame.buffer], { type: firstFrame.mimeType }),
          firstFrame.filename,
        );
      }
      const lastFrame = await loadReferenceImage(lastFrameUrl, requestController.signal);
      if (lastFrame) {
        form.append(
          'last_frame',
          new Blob([lastFrame.buffer], { type: lastFrame.mimeType }),
          lastFrame.filename,
        );
      }
    }

    const response = await fetch(`${config.videoBaseUrl}${taskPath}`, {
      method: 'POST',
      headers,
      body: form,
      signal: requestController.signal,
    });
    const payload = await parseVideoResponse(response, '视频任务提交失败');

    const taskId = pickVideoTaskId(payload);
    if (!taskId) throw new Error('Video provider returned neither a URL nor a task ID');

    const now = Date.now();
    const expiresAt = now + VIDEO_TASK_MAX_AGE_MS;
    const jobId = requestedJobId || signVideoTaskId({
      userId,
      taskId,
      provider: 'legacy',
      expiresAt,
      billing,
    });
    const job = {
      jobId,
      userId: String(userId || ''),
      taskId,
      provider: 'legacy',
      taskPath,
      baseUrl: config.videoBaseUrl,
      headers,
      model: capabilities.model,
      status: normalizeVideoTaskStatus(getVideoStatus(payload)),
      prompt,
      label: 'Agent 视频产物',
      url: '',
      sourceUrl: '',
      error: '',
      billing,
      billingRefunded: false,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    };
    pruneVideoTasks();
    videoTaskRegistry.set(jobId, job);
    ensureVideoTaskWatcher(job);
    return job;
  } catch (error) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : createAgentAbortError();
    }
    if (error?.name === 'AbortError') {
      throw new Error('视频任务提交超时');
    }
    throw error;
  } finally {
    requestController.dispose();
  }
}

async function submitVideoProvider({
  prompt,
  model,
  duration,
  resolution,
  aspectRatio,
  referenceImages = [],
  referenceVideos = [],
  referenceAudio = '',
  candidates: availableCandidates,
  userId,
  billing,
  jobId: requestedJobId = '',
  signal,
}) {
  throwIfAgentAborted(signal);
  const config = getRuntimeConfig();
  const capabilities = getVideoCapabilities(config, model || config.videoDefaultModel);

  const requestedDuration = duration === undefined || duration === null || duration === ''
    ? undefined
    : Number(duration);
  const requestedResolution = trimText(resolution, 40);
  const requestedAspectRatio = trimText(aspectRatio, 20);
  if (!/^\d{1,2}:\d{1,2}$/.test(requestedAspectRatio) && requestedAspectRatio !== 'adaptive') {
    throw new Error(`视频画幅比例无效：${requestedAspectRatio || '未提供'}`);
  }
  const logicalModel = getStaticVideoModelCapabilities(model || config.videoDefaultModel);

  if (capabilities.mode === 'first_last' || capabilities.model === 'minimax_h3_v2') {
    if (!config.videoApiKey) throw new Error('旧版视频工具未配置 VIDEO_API_KEY');
    if (!LEGACY_VIDEO_ASPECT_RATIO_VALUES[requestedAspectRatio]) {
      throw new Error(`当前旧版视频接口不支持比例 ${requestedAspectRatio}`);
    }
    return submitLegacyVideoProvider({
      prompt,
      model: capabilities.model,
      duration: requestedDuration,
      resolution,
      aspectRatio: requestedAspectRatio,
      referenceImages,
      referenceVideos,
      userId,
      billing,
      jobId: requestedJobId,
      signal,
    });
  }
  if (!requestedResolution) {
    throw new Error('请选择供应商目录明确支持的视频分辨率');
  }

  const candidates = availableCandidates || await getVideoCandidates({
    model,
    duration: Number.isFinite(requestedDuration) ? requestedDuration : undefined,
    resolution: requestedResolution,
    aspectRatio: requestedAspectRatio,
    referenceCount: referenceImages.length,
    referenceVideoCount: referenceVideos.length,
    referenceAudioCount: referenceAudio ? 1 : 0,
  });
  if (candidates.length === 0) {
    throw new Error(
      `没有供应商目录确认支持 ${logicalModel.model} 的 ${requestedAspectRatio}、${requestedResolution || '默认分辨率'}、${requestedDuration ?? '默认时长'} 秒及当前参考素材组合`,
    );
  }

  const errors = [];
  for (const candidate of candidates) {
    throwIfAgentAborted(signal);
    try {
      const result = await submitVideoProviderTask({
        candidate,
        request: {
          prompt,
          aspectRatio: candidate.aspectRatio,
          referenceImages,
          referenceVideos,
          referenceAudio,
          doubaoModel: candidate.doubaoModel || '',
          resolution: candidate.resolution,
        },
        timeoutMs: config.videoTimeoutMs,
        signal,
      });
      const now = Date.now();
      const expiresAt = now + VIDEO_TASK_MAX_AGE_MS;
      const jobId = requestedJobId || signVideoTaskId({
        userId,
        taskId: result.taskId,
        provider: candidate.provider,
        expiresAt,
        billing,
      });
      const job = {
        jobId,
        userId: String(userId || ''),
        taskId: result.taskId,
        provider: candidate.provider,
        providerModel: candidate.model,
        model: logicalModel.model,
        status: normalizeVideoTaskStatus(result.status),
        prompt,
        label: 'Agent 视频产物',
        url: '',
        sourceUrl: result.url || '',
        error: '',
        billing,
        billingRefunded: false,
        createdAt: now,
        updatedAt: now,
        expiresAt,
      };
      if (job.status === 'completed' && job.sourceUrl) {
        await persistVideoResult(job);
      }
      pruneVideoTasks();
      videoTaskRegistry.set(jobId, job);
      ensureVideoTaskWatcher(job);
      return job;
    } catch (error) {
        const message = sanitizeVideoProviderMessage(error?.message || error || '视频生成请求失败');
      errors.push(message);
      if (error?.mayHaveSubmitted) {
        const uncertainError = new Error(`视频生成请求结果不确定，已停止自动重试以避免重复扣费：${message}`);
        uncertainError.mayHaveSubmitted = true;
        throw uncertainError;
      }
    }
  }
  throw new Error(`视频生成失败：${errors.join('；')}`);
}

async function refreshLegacyVideoTask(job) {
  const taskUrl = `${job.baseUrl}${job.taskPath}/${encodeURIComponent(job.taskId)}`;
  const resultResponse = await fetchVideoWithTimeout(taskUrl, { headers: job.headers });
  const resultPayload = await parseVideoResponse(resultResponse, '视频任务查询失败');

  if (isVideoFailed(resultPayload)) {
    return {
      status: 'failed',
      error: pickVideoError(resultPayload) || '视频生成任务失败',
    };
  }
  if (!isVideoComplete(resultPayload)) {
    return { status: getVideoStatus(resultPayload) };
  }

  const fileResponse = await fetchVideoWithTimeout(
    `${taskUrl}/file-url`,
    { headers: job.headers },
  );
  const filePayload = await parseVideoResponse(fileResponse, '视频文件地址获取失败');
  const resultUrl = pickVideoUrl(filePayload);
  if (!resultUrl) {
    return {
      status: 'failed',
      error: '视频任务已完成，但没有返回文件地址',
    };
  }
  return { status: 'completed', url: resultUrl };
}

async function refreshVideoTaskOnce(job) {
  if (job.status === 'completed') {
    await persistVideoResult(job);
    if (job.url) return job;
    job.status = 'processing';
    job.error = '';
  }
  if (isVideoTaskTerminal(job)) return job;

  // Retry saving an already completed upstream result before polling again.
  // This avoids duplicate status calls and never resubmits generation.
  if (job.sourceUrl && !job.url) {
    await persistVideoResult(job);
    if (job.url) {
      job.status = 'completed';
      return job;
    }
    if (job.sourceUrl) {
      job.status = 'processing';
      job.error = '';
      return job;
    }
  }

  const result = job.provider === 'legacy'
    ? await refreshLegacyVideoTask(job)
    : await refreshVideoProviderTask({
        provider: job.provider,
        taskId: job.taskId,
      });
  job.updatedAt = Date.now();
  // Keep the task processing while the completed video URL is being
  // persisted. This prevents a concurrent status request from observing
  // "completed" before the playable result exists.
  job.status = result.url
    ? 'processing'
    : normalizeVideoTaskStatus(result.status, job.status);
  // A pending poll has no error. Do not turn the empty value into a
  // user-facing failure message while the upstream task is still running.
  job.error = result.error
    ? sanitizeVideoProviderMessage(result.error)
    : '';
  if (result.url) {
    job.sourceUrl = result.url;
    await persistVideoResult(job);
    job.status = job.url ? 'completed' : 'processing';
    if (!job.url) job.error = '';
  }
  if (job.status === 'failed') refundVideoJob(job);
  return job;
}

async function refreshVideoTask(job) {
  if (job.refreshPromise) return job.refreshPromise;
  const promise = refreshVideoTaskOnce(job);
  job.refreshPromise = promise;
  try {
    return await promise;
  } finally {
    if (job.refreshPromise === promise) job.refreshPromise = null;
  }
}

export async function getCreativeVideoTaskStatus({ jobId, userId }) {
  pruneVideoTasks();
  const normalizedJobId = String(jobId || '');
  let job = videoTaskRegistry.get(normalizedJobId);
  if (!job) {
    const decoded = decodeVideoTaskId(normalizedJobId, userId);
    if (!decoded) throw new Error('视频任务不存在或已过期');
    if (decoded.provider === 'pending') {
      throw new Error('视频任务提交状态在服务重启后无法恢复，请重新发起');
    }
    const config = getRuntimeConfig();
    job = {
      jobId: normalizedJobId,
      userId: String(userId || ''),
      taskId: decoded.taskId,
      provider: decoded.provider,
      taskPath: config.videoTaskPath.startsWith('/') ? config.videoTaskPath : `/${config.videoTaskPath}`,
      baseUrl: config.videoBaseUrl,
      headers: { 'X-Card-Key': config.videoApiKey },
      status: 'queued',
      prompt: '',
      label: 'Agent 视频产物',
      url: '',
      sourceUrl: '',
      error: '',
      billing: decoded.billing,
      billingRefunded: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: decoded.expiresAt,
    };
    videoTaskRegistry.set(normalizedJobId, job);
  }
  if (job.userId !== String(userId || '')) throw new Error('无权访问该视频任务');

  ensureVideoTaskWatcher(job);
  const publicStatus = job.status === 'timeout'
    ? 'failed'
    : job.status === 'completed' && !job.url
      ? 'processing'
      : job.status;
  return {
    ok: publicStatus !== 'failed',
    status: publicStatus,
    error: job.error || undefined,
    warning: job.lastPollError || job.lastPersistError || undefined,
    billing: job.billing
      ? {
          model: job.billing.model,
          duration: job.billing.duration,
          credits: job.billing.credits,
          refunded: Boolean(job.billingRefunded),
        }
      : undefined,
    continuity: job.continuity
      ? {
          id: job.continuity.id,
          mention: job.continuity.mention,
          role: job.continuity.role,
          mode: job.continuity.mode,
          sourceShotId: job.continuity.sourceShotId,
          sourceShotScene: job.continuity.sourceShotScene,
          sourceVideoId: job.continuity.sourceVideoId,
          sourceVideoUrl: job.continuity.sourceVideoUrl,
          url: job.continuity.url,
        }
      : undefined,
    video: job.url
      ? {
          url: job.url,
          prompt: job.prompt,
          label: job.label,
        }
      : undefined,
  };
}

async function executeVideoTool({ args, context, user, signal, jobId = '' }) {
  throwIfAgentAborted(signal);
  const prompt = trimText(args?.prompt, 50000);
  if (!prompt) throw new Error('create_video requires prompt');
  const config = getRuntimeConfig();
  const model = trimText(args?.model || context.videoModel || config.videoDefaultModel, 120);
  const capabilities = getVideoCapabilities(config, model);
  const contextImages = Array.isArray(context.images) ? context.images : [];
  const selectedContextImages = context.clipImageIds
    .map(id => contextImages.find(image => image.id === id))
    .filter(Boolean);
  const directPromptReferenceImages = Array.isArray(context.promptReferenceImages)
    ? context.promptReferenceImages
    : [];
  const promptReferenceImages = [
    ...directPromptReferenceImages,
    ...(Array.isArray(context.promptReferenceImageIds)
      ? context.promptReferenceImageIds
        .map(id => contextImages.find(image => image.id === id))
        .filter(Boolean)
      : []),
  ].filter((image, index, list) => list.findIndex(item => (
    (item.id && item.id === image.id) || item.url === image.url
  )) === index);
  const unresolvedPromptReferenceIds = (Array.isArray(context.promptReferenceImageIds)
    ? context.promptReferenceImageIds
    : [])
    .filter(id => !promptReferenceImages.some(image => image.id === id));
  if (unresolvedPromptReferenceIds.length > 0) {
    throw new Error(`引用图片不存在或没有可用地址：${unresolvedPromptReferenceIds.join('、')}`);
  }
  const directPromptReferenceVideos = Array.isArray(context.promptReferenceVideos)
    ? context.promptReferenceVideos
    : [];
  const promptReferenceVideos = [
    ...directPromptReferenceVideos,
    ...(Array.isArray(context.promptReferenceVideoIds)
      ? context.promptReferenceVideoIds
        .map(id => (Array.isArray(context.videos) ? context.videos : [])
          .find(video => video.id === id))
        .filter(Boolean)
      : []),
  ].filter((video, index, list) => list.findIndex(item => (
    (item.id && item.id === video.id) || item.url === video.url
  )) === index);
  const unresolvedPromptReferenceVideoIds = (Array.isArray(context.promptReferenceVideoIds)
    ? context.promptReferenceVideoIds
    : [])
    .filter(id => !promptReferenceVideos.some(video => video.id === id));
  if (unresolvedPromptReferenceVideoIds.length > 0) {
    throw new Error(`引用视频不存在或没有可用地址：${unresolvedPromptReferenceVideoIds.join('、')}`);
  }
  const explicitReferenceIndices = Array.isArray(args?.referenceImageIndices)
    ? args.referenceImageIndices
    : [];
  const legacyReferenceIndices = [
    args?.referenceImageIndex,
    args?.lastFrameImageIndex,
  ].filter(value => value !== undefined && value !== null);
  const requestedReferenceIndices = explicitReferenceIndices.length > 0
    ? explicitReferenceIndices
    : legacyReferenceIndices;
  const normalizedReferenceIndices = [...new Set(
    requestedReferenceIndices.map(value => Number(value)).filter(Number.isInteger),
  )];
  const invalidReferenceIndices = normalizedReferenceIndices.filter(index => (
    !contextImages[index]?.url
  ));
  if (invalidReferenceIndices.length > 0) {
    throw new Error(`create_video referenceImageIndices 不存在：${invalidReferenceIndices.join('、')}`);
  }
  const explicitReferenceImages = normalizedReferenceIndices.length > 0
    ? normalizedReferenceIndices.map(index => contextImages[index])
    : [];
  const defaultReferenceImages = promptReferenceImages.length > 0
    ? [...promptReferenceImages, ...explicitReferenceImages]
    : explicitReferenceImages.length > 0
      ? explicitReferenceImages
      : selectedContextImages;
  const dedupedReferenceImages = [...new Map(
    defaultReferenceImages.map(image => [image.id || image.url, image]),
  ).values()];
  const continuityReference = dedupedReferenceImages.find(image => (
    image?.role === 'previous_shot_tail_frame'
  ));
  const chosenReferenceImages = continuityReference
    ? [
      continuityReference,
      ...dedupedReferenceImages.filter(image => image !== continuityReference),
    ]
    : dedupedReferenceImages;
  let referenceImages = [];
  if (capabilities.mode === 'multi_ref') {
    referenceImages = chosenReferenceImages.map(image => image.url);
  } else {
    const [firstFrame = null, lastFrame = null] = chosenReferenceImages;
    referenceImages = [firstFrame?.url, lastFrame?.url].filter(Boolean);
  }
  const referenceVideos = promptReferenceVideos
    .map(video => video.url)
    .filter(Boolean);
  const aspectRatio = trimText(args?.aspectRatio || context.videoAspectRatio, 20);
  if (!/^\d{1,2}:\d{1,2}$/.test(aspectRatio) && aspectRatio !== 'adaptive') {
    throw new Error(`视频画幅比例无效：${aspectRatio || '未提供'}`);
  }
  const requestedDuration = args?.duration ?? context.videoDuration;
  const requestedResolution = args?.resolution || context.videoResolution;
  const referenceAudio = args?.referenceAudio || context.referenceAudio || '';
  if (!user?.id) throw new Error('Authentication required');
  const billing = calculateVideoCredits(model, requestedDuration);
  const usesLegacyProvider = capabilities.mode === 'first_last'
    || capabilities.model === 'minimax_h3_v2';
  let providerCandidates;
  if (!usesLegacyProvider) {
    providerCandidates = await getVideoCandidates({
      model,
      duration: billing.duration,
      resolution: requestedResolution,
      aspectRatio,
      referenceCount: referenceImages.length,
      referenceVideoCount: referenceVideos.length,
      referenceAudioCount: referenceAudio ? 1 : 0,
    });
    if (providerCandidates.length === 0) {
      throw new Error(
        `没有供应商目录确认支持 ${model} 的 ${aspectRatio}、${requestedResolution || '默认分辨率'}、${billing.duration} 秒及当前参考素材组合`,
      );
    }
  }
  const isLocalDoubaoTest = billing.model === 'video_doubao_local'
    || billing.model === 'video_doubao_seedance_2_5';
  const charge = isLocalDoubaoTest
    ? {
        chargeId: '',
        credits: 0,
        freeCredits: 0,
        paidCredits: 0,
      }
    : chargeVideoCredits({
        userId: user.id,
        credits: billing.credits,
      });
  if (!charge) {
    throw new Error(`视频生成积分不足，需要 ${billing.credits} 积分`);
  }

  let job;
  try {
    job = await submitVideoProvider({
      prompt,
      model,
      duration: billing.duration,
      resolution: requestedResolution,
      aspectRatio,
      referenceImages,
      referenceVideos,
      referenceAudio,
      candidates: providerCandidates,
      userId: user.id,
      billing: {
        ...billing,
        ...charge,
        ...(isLocalDoubaoTest ? { credits: 0 } : {}),
      },
      jobId,
      signal,
    });
  } catch (error) {
    if (!error?.mayHaveSubmitted) refundVideoCredits(charge.chargeId);
    const safeError = new Error(sanitizeVideoProviderMessage(error?.message || error));
    safeError.mayHaveSubmitted = Boolean(error?.mayHaveSubmitted);
    throw safeError;
  }
  if (job.status === 'failed') {
    refundVideoCredits(charge.chargeId);
    throw new Error(`视频任务提交失败：${job.error || '视频生成服务未接受任务'}`);
  }
  return {
    ok: true,
    type: 'video_job',
    videoJob: {
      id: job.jobId,
      status: job.status,
      prompt,
      shotId: trimText(context.activeShotId || context.activeShot?.id, 160),
      storyboardId: trimText(context.activeShot?.storyboardId, 160),
      label: job.label,
      model: billing.model,
      duration: billing.duration,
      credits: isLocalDoubaoTest ? 0 : billing.credits,
    },
    message: isLocalDoubaoTest
      ? '本地豆包视频任务已提交，不扣 Lovioa 积分。'
      : `视频任务已提交，预计扣除 ${billing.credits} 积分。`,
  };
}

// 镜头时长兜底：模型习惯性地填 8~10s，但单个动作现实中只需要 3~5s。
// 没有对话往返的镜头一律钳到 5s 以内；超过 8s 的一律压到 8s。
const SHOT_DEFAULT_DURATION_S = 5;
const SHOT_MAX_DURATION_S = 8;
const SHOT_MAX_DURATION_WITH_DIALOGUE_S = 8;

// 镜头时长兜底：
// - 用户指定了单镜时长（shotDuration）时，以用户为准，但允许模型在 ±1s 内调节；
// - 没指定时，默认 5s，避免模型习惯性填 8~10s 注水。
function normalizeShotDuration(rawDuration, { dialogue = '', preferredSeconds = null } = {}) {
  const parsed = Number(String(rawDuration ?? '').replace(/[^\d.]/g, ''));
  const preferred = Number.isFinite(preferredSeconds) && preferredSeconds > 0
    ? Math.round(preferredSeconds)
    : null;
  if (preferred) {
    const raw = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : preferred;
    const clamped = Math.min(preferred + 1, Math.max(Math.max(1, preferred - 1), raw));
    return `${clamped}s`;
  }
  const hasDialogue = String(dialogue || '').trim().length > 0;
  if (!Number.isFinite(parsed) || parsed <= 0) return `${SHOT_DEFAULT_DURATION_S}s`;
  const ceiling = hasDialogue ? SHOT_MAX_DURATION_WITH_DIALOGUE_S : SHOT_DEFAULT_DURATION_S;
  const seconds = Math.min(SHOT_MAX_DURATION_S, Math.max(1, Math.round(parsed)));
  return `${Math.min(ceiling, seconds)}s`;
}

const STORYBOARD_EXPRESSION_TYPES = new Set([
  'dialogue',
  'os',
  'vo',
  'subtitle',
  'visual_action',
  'mixed',
]);

function normalizeStoryboardExpression(value) {
  const normalized = trimText(value, 40).toLowerCase();
  const aliases = {
    对白: 'dialogue',
    台词: 'dialogue',
    内心声: 'os',
    内心独白: 'os',
    画外音: 'vo',
    旁白: 'vo',
    字幕: 'subtitle',
    视觉动作: 'visual_action',
    动作表达: 'visual_action',
  };
  const resolved = aliases[normalized] || normalized;
  return STORYBOARD_EXPRESSION_TYPES.has(resolved) ? resolved : 'mixed';
}

function getStoryboardExpressionLabel(expression) {
  return {
    dialogue: '画内对白',
    os: '角色内心声（OS）',
    vo: '画外音（VO）',
    subtitle: '字幕',
    visual_action: '视觉动作',
    mixed: '对白或视觉表达',
  }[normalizeStoryboardExpression(expression)] || '对白或视觉表达';
}

function buildStoryboardGenerationPrompt(shot, style = '') {
  const lines = [];
  const styleText = trimText(
    typeof style === 'string' ? style : style?.prompt,
    5000,
  );
  const prompt = trimText(
    shot?.imagePrompt
      || shot?.videoPrompt
      || shot?.prompt
      || shot?.generationPrompt
      || shot?.visual
      || shot?.description,
    20000,
  );
  const action = trimText(shot?.action, 5000);
  const dialogue = trimText(shot?.dialogue, 5000);
  if (styleText && !prompt.includes(styleText)) lines.push(`画面风格：${styleText}`);
  if (prompt) lines.push(prompt);
  if (action && !prompt.includes(action)) lines.push(`动作：${action}`);
  if (dialogue && !prompt.includes(dialogue)) {
    lines.push(`${getStoryboardExpressionLabel(shot?.expression)}：${dialogue}`);
  }
  return lines.join('\n');
}

function ensureStoryboardStyleInPrompt(prompt, style) {
  const base = trimText(prompt, 20000);
  const styleText = trimText(
    typeof style === 'string' ? style : style?.prompt,
    5000,
  );
  if (!styleText) return base;
  if (base.includes(styleText)) return base;
  return [base, `画面风格：${styleText}`].filter(Boolean).join('\n');
}

function normalizeStoryboardShotPrompts(shot, style) {
  const narrativePrompt = trimText(
    shot?.prompt
      || shot?.generationPrompt
      || shot?.visual
      || shot?.description
      || shot?.action
      || '',
    20000,
  );
  const action = trimText(shot?.action, 5000);
  const videoBase = trimText(
    shot?.videoPrompt
      || shot?.video_prompt
      || [narrativePrompt, action && !narrativePrompt.includes(action) ? `动作：${action}` : '']
        .filter(Boolean)
        .join('\n'),
    20000,
  );
  const imageBase = trimText(
    shot?.imagePrompt
      || shot?.image_prompt
      || narrativePrompt,
    20000,
  );
  const styleText = trimText(
    typeof style === 'string' ? style : style?.prompt,
    5000,
  );
  return {
    ...shot,
    imagePrompt: ensureStoryboardStyleInPrompt(imageBase, styleText),
    videoPrompt: ensureStoryboardStyleInPrompt(videoBase, styleText),
    stylePrompt: styleText,
  };
}

function normalizeGeneratedReferenceAsset(asset, {
  storyboardId = '',
  taskId = '',
} = {}) {
  const type = normalizeReferenceAssetType(asset?.type);
  const name = trimText(asset?.name || asset?.title, 120);
  const prompt = trimText(asset?.prompt || asset?.referencePrompt, 20000);
  const key = referenceAssetKey(type, name);
  if (!key || !prompt) return null;
  return {
    id: trimText(asset?.id || `reference-${storyboardId}-${key}`, 160),
    taskId: trimText(asset?.taskId || taskId, 160),
    key,
    type,
    name,
    title: name,
    storyboardId: trimText(asset?.storyboardId || storyboardId, 160),
    storyboardIds: [...new Set([
      ...(Array.isArray(asset?.storyboardIds) ? asset.storyboardIds : []),
      trimText(asset?.storyboardId, 160),
      storyboardId,
    ].filter(Boolean))],
    storyboardShotIds: Array.isArray(asset?.storyboardShotIds)
      ? asset.storyboardShotIds.map(value => trimText(value, 160)).filter(Boolean)
      : [],
    description: trimText(asset?.description, 5000),
    prompt,
    negativePrompt: trimText(asset?.negativePrompt, 10000),
    aspectRatio: ['1:1', '3:4', '4:3', '16:9'].includes(asset?.aspectRatio)
      ? asset.aspectRatio
      : type === 'character'
        ? '3:4'
        : type === 'location'
          ? '16:9'
          : '1:1',
  };
}

function buildStoryboardQualityReport({
  shots,
  referenceAssets,
  requestedShotCount = null,
  requestedShotDuration = null,
  modelSceneList = null,
  stylePrompt = '',
} = {}) {
  const sceneList = shots.map(shot => String(shot?.scene || '').trim());
  const expectedScenes = shots.map((_shot, index) => String(index + 1).padStart(2, '0'));
  const rawSceneList = Array.isArray(modelSceneList)
    ? modelSceneList.map(scene => String(scene || '').trim())
    : null;
  const modelScenesContinuous = rawSceneList
    ? JSON.stringify(rawSceneList) === JSON.stringify(expectedScenes)
    : null;
  const assetKeys = new Set(referenceAssets.map(asset => String(asset?.key || '').trim()).filter(Boolean));
  const referencedKeys = [...new Set(
    shots.flatMap(shot => Array.isArray(shot?.referenceAssetKeys) ? shot.referenceAssetKeys : []),
  )];
  const shortPrompts = shots.filter(shot => String(shot?.prompt || '').trim().length < 40);
  const incompleteShots = shots.filter(shot => (
    !String(shot?.description || '').trim()
    || !String(shot?.action || '').trim()
    || !String(shot?.prompt || '').trim()
  ));
  const incompleteGenerationPrompts = shots.filter(shot => (
    !String(shot?.imagePrompt || '').trim()
    || !String(shot?.videoPrompt || '').trim()
    || !String(shot?.stylePrompt || '').trim()
  ));
  const styleText = trimText(stylePrompt, 5000);
  const styleNotInjected = styleText
    ? shots.filter(shot => (
        !String(shot?.imagePrompt || '').includes(styleText)
        || !String(shot?.videoPrompt || '').includes(styleText)
      ))
    : [];
  const missingSourceEvidence = shots.filter(shot => (
    !String(shot?.sourceExcerpt || '').trim()
  ));
  const missingNegativePrompts = referenceAssets.filter(asset => (
    !String(asset?.negativePrompt || '').trim()
  ));
  const unknownReferenceKeys = referencedKeys.filter(key => !assetKeys.has(key));
  const report = {
    requestedShotCount: Number.isInteger(requestedShotCount) ? requestedShotCount : null,
    shotCount: shots.length,
    sceneStart: sceneList[0] || '',
    sceneEnd: sceneList.at(-1) || '',
    scenesContinuous: JSON.stringify(sceneList) === JSON.stringify(expectedScenes),
    modelSceneStart: rawSceneList?.[0] || '',
    modelSceneEnd: rawSceneList?.at(-1) || '',
    modelScenesContinuous,
    requestedShotDuration: Number.isInteger(requestedShotDuration) ? `${requestedShotDuration}s` : null,
    durationsUniform: new Set(shots.map(shot => String(shot?.duration || '').trim())).size <= 1,
    shotsComplete: incompleteShots.length === 0,
    generationPromptsComplete: incompleteGenerationPrompts.length === 0,
    styleInjectedIntoPrompts: styleNotInjected.length === 0,
    sourceEvidenceComplete: missingSourceEvidence.length === 0,
    shortPromptCount: shortPrompts.length,
    assetCount: referenceAssets.length,
    assetsHavePrompts: referenceAssets.every(asset => String(asset?.prompt || '').trim()),
    assetsHaveNegativePrompts: missingNegativePrompts.length === 0,
    referencesClosed: unknownReferenceKeys.length === 0,
    unknownReferenceKeys,
    incompleteShotScenes: incompleteShots.map(shot => shot.scene).filter(Boolean),
    incompleteGenerationPromptScenes: incompleteGenerationPrompts.map(shot => shot.scene).filter(Boolean),
    styleNotInjectedScenes: styleNotInjected.map(shot => shot.scene).filter(Boolean),
    missingSourceEvidenceScenes: missingSourceEvidence.map(shot => shot.scene).filter(Boolean),
    missingNegativePromptAssets: missingNegativePrompts.map(asset => asset.key).filter(Boolean),
  };

  if (
    Number.isInteger(requestedShotCount)
    && requestedShotCount >= 40
    && requestedShotCount <= 60
    && shots.length !== requestedShotCount
  ) {
    throw new Error(
      `分镜数量不达标：要求 ${requestedShotCount} 个，实际返回 ${shots.length} 个。`,
    );
  }

  if (incompleteShots.length > 0) {
    throw new Error(
      `分镜字段不完整：${incompleteShots.length} 个镜头缺少 description、action 或 prompt。`,
    );
  }
  if (incompleteGenerationPrompts.length > 0) {
    throw new Error(
      `分镜提示词字段不完整：${incompleteGenerationPrompts.map(shot => shot.scene).filter(Boolean).join('、') || incompleteGenerationPrompts.length}。`,
    );
  }
  if (styleNotInjected.length > 0) {
    throw new Error(
      `分镜画风未注入：${styleNotInjected.map(shot => shot.scene).filter(Boolean).join('、') || styleNotInjected.length}。`,
    );
  }
  if (missingSourceEvidence.length > 0) {
    throw new Error(
      `分镜缺少原文依据：${missingSourceEvidence.map(shot => shot.scene).filter(Boolean).join('、') || missingSourceEvidence.length}。`,
    );
  }

  if (missingNegativePrompts.length > 0) {
    throw new Error(
      `参考资产质量不达标：${missingNegativePrompts.length} 个资产缺少 negativePrompt。`,
    );
  }
  if (unknownReferenceKeys.length > 0) {
    throw new Error(`分镜引用关系不闭合：找不到参考资产 ${unknownReferenceKeys.join('、')}。`);
  }
  return report;
}

function getStoryboardAssetCatalog(referenceAssets = []) {
  return (Array.isArray(referenceAssets) ? referenceAssets : [])
    .map(asset => {
      const type = normalizeReferenceAssetType(asset?.type);
      const name = trimText(asset?.name || asset?.title, 120);
      const key = trimText(asset?.key, 180) || referenceAssetKey(type, name);
      if (!key || !name) return null;
      return {
        key,
        type,
        name,
        description: trimText(asset?.description, 500),
        prompt: trimText(asset?.prompt, 1200),
      };
    })
    .filter(Boolean)
    .filter((asset, index, list) => list.findIndex(item => item.key === asset.key) === index);
}

function assertChunkScenes(parsed, expectedScenes, chunkIndex) {
  if (!Array.isArray(parsed?.shots) || parsed.shots.length !== expectedScenes.length) {
    throw new Error(
      `长篇分镜第 ${chunkIndex} 段返回 ${parsed?.shots?.length || 0} 个镜头，要求 ${expectedScenes.length} 个。`,
    );
  }
  const actualScenes = parsed.shots.map(shot => String(shot?.scene || '').trim());
  if (JSON.stringify(actualScenes) !== JSON.stringify(expectedScenes)) {
    throw new Error(
      `长篇分镜第 ${chunkIndex} 段 scene 不连续：要求 ${expectedScenes.join('、')}，实际 ${actualScenes.join('、') || '（空）'}。`,
    );
  }
}

function normalizeStoryboardSemanticReview(rawReview, shots = []) {
  const knownScenes = new Set(
    (Array.isArray(shots) ? shots : [])
      .map(shot => String(shot?.scene || '').trim())
      .filter(Boolean),
  );
  const issues = (Array.isArray(rawReview?.issues) ? rawReview.issues : [])
    .map(issue => ({
      scene: String(issue?.scene || '').trim(),
      type: trimText(issue?.type || 'other', 80),
      message: trimText(issue?.message, 1000),
      repair: trimText(issue?.repair, 1000),
    }))
    .filter(issue => issue.message && (!issue.scene || knownScenes.has(issue.scene)));
  return {
    status: rawReview?.status === 'pass' && issues.length === 0 ? 'pass' : 'fail',
    summary: trimText(rawReview?.summary, 2000),
    issues,
  };
}

async function reviewStoryboardSemantics({ brief, style, shots, signal }) {
  const reviewInput = (Array.isArray(shots) ? shots : []).map(shot => ({
    scene: shot.scene,
    title: shot.title,
    sourceExcerpt: shot.sourceExcerpt,
    expression: shot.expression,
    visual: shot.description,
    action: shot.action,
    dialogue: shot.dialogue,
    imagePrompt: shot.imagePrompt,
    videoPrompt: shot.videoPrompt,
    stylePrompt: shot.stylePrompt,
    generationPrompt: buildStoryboardGenerationPrompt(shot, style),
  }));
  const raw = await callTextModel({
    system: `你是分镜语义审稿人。输出标准 JSON，无 Markdown：
{"status":"pass|fail","summary":"一句话总结","issues":[{"scene":"01","type":"missing_event|missing_expression|wrong_relationship|dialogue_lost|unsupported_detail|other","message":"具体缺口","repair":"单镜修复建议"}]}

审查标准：
- 以故事原文为唯一事实来源，核查各镜头 sourceExcerpt 及事件、人物关系、冲突与结果的还原度。
- 对白、独白、画外音或关键文字须通过 dialogue、OS、VO、subtitle 或 visual_action 准确承载，保持原意与说话关系。
- 镜头须有具体事件与动作推进，避免仅描摹氛围或运镜。
- 所有关键事件完整覆盖且无原意遗漏时返回 pass，存在缺口时在 issues 中标明 scene 与修复方案。

完整故事原文：
${brief}

统一画风：
${style}

当前分镜：
${JSON.stringify(reviewInput)}`,
    messages: [{
      role: 'user',
      content: '逐镜审查当前分镜是否表达了原文，不要改写分镜。',
    }],
    maxTokens: 10000,
    temperature: 0.1,
    signal,
  });
  return normalizeStoryboardSemanticReview(extractJson(raw), shots);
}

async function repairStoryboardSemantics({
  brief,
  style,
  shots,
  review,
  signal,
}) {
  const issueScenes = new Set(
    (review?.issues || []).map(issue => String(issue.scene || '').trim()).filter(Boolean),
  );
  const targets = shots.filter(shot => issueScenes.size === 0 || issueScenes.has(shot.scene));
  const raw = await callTextModel({
    system: `你是分镜修复导演。输出标准 JSON，无 Markdown，仅返回被审稿指定的镜头：
{"shots":[{"scene":"与输入一致","title":"镜头标题","sourceExcerpt":"对应原文片段","expression":"dialogue|os|vo|subtitle|visual_action|mixed","visual":"2-4句画面描述","action":"时间顺序动作链与结果","dialogue":"台词/旁白文本，无则为空字符串","prompt":"剧情、动作、结果与 @asset 引用","imagePrompt":"含统一画风的生图提示词","videoPrompt":"含统一画风与动态变化的视频提示词","stylePrompt":"完整统一画风"}]}

修复要求：
- 严格依据原文补充事件依据与动作结果，保持原意与台词关系。
- 完整填写 imagePrompt、videoPrompt 及 stylePrompt，且均包含完整统一画风。
- 保持 scene 编号与输入一致，保留已有的 @asset[...] 引用。

完整故事原文：
${brief}

统一画风：
${style}

审稿意见：
${JSON.stringify(review)}

需要修复的镜头：
${JSON.stringify(targets)}`,
    messages: [{
      role: 'user',
      content: '根据审稿意见修复这些镜头，其他内容保持不变。',
    }],
    maxTokens: 10000,
    temperature: 0.2,
    signal,
  });
  const parsed = extractJson(raw);
  if (!Array.isArray(parsed?.shots) || parsed.shots.length !== targets.length) {
    throw new Error(
      `分镜语义修复返回 ${parsed?.shots?.length || 0} 个镜头，要求 ${targets.length} 个。`,
    );
  }
  const repairedByScene = new Map(
    parsed.shots.map(shot => [String(shot?.scene || '').trim(), shot]),
  );
  return shots.map(shot => {
    const repaired = repairedByScene.get(String(shot.scene || '').trim());
    if (!repaired) return shot;
    return {
      ...shot,
      title: trimText(repaired.title || shot.title, 120),
      description: trimText(repaired.visual || shot.description, 5000),
      sourceExcerpt: trimText(repaired.sourceExcerpt || shot.sourceExcerpt, 10000),
      expression: normalizeStoryboardExpression(repaired.expression || shot.expression),
      action: trimText(repaired.action || shot.action, 5000),
      dialogue: trimText(repaired.dialogue, 5000),
      prompt: trimText(repaired.prompt || shot.prompt, 20000),
      imagePrompt: trimText(repaired.imagePrompt || repaired.image_prompt || shot.imagePrompt, 20000),
      videoPrompt: trimText(repaired.videoPrompt || repaired.video_prompt || shot.videoPrompt, 20000),
      stylePrompt: trimText(repaired.stylePrompt || repaired.style_prompt || shot.stylePrompt, 5000),
    };
  });
}

async function ensureStoryboardSemanticCoverage({
  brief,
  style,
  shots,
  signal,
}) {
  let currentShots = (Array.isArray(shots) ? shots : [])
    .map(shot => normalizeStoryboardShotPrompts(shot, style));
  let review = await reviewStoryboardSemantics({
    brief,
    style,
    shots: currentShots,
    signal,
  });
  if (review.status === 'pass') return { shots: currentShots, review };

  currentShots = (await repairStoryboardSemantics({
    brief,
    style,
    shots: currentShots,
    review,
    signal,
  })).map(shot => normalizeStoryboardShotPrompts(shot, style));
  review = await reviewStoryboardSemantics({
    brief,
    style,
    shots: currentShots,
    signal,
  });
  if (review.status !== 'pass') {
    const details = review.issues
      .slice(0, 4)
      .map(issue => `${issue.scene ? `镜头 ${issue.scene}：` : ''}${issue.message}`)
      .join('；');
    throw new Error(`分镜语义审查未通过${details ? `：${details}` : ''}`);
  }
  return { shots: currentShots, review };
}

async function generateLongStoryboardInChunks({
  brief,
  title,
  style,
  shotCount,
  shotDurationSeconds,
  context,
  referenceImages,
  signal,
}) {
  const chunkSize = 12;
  const expectedScenes = Array.from(
    { length: shotCount },
    (_value, index) => String(index + 1).padStart(2, '0'),
  );
  const existingReferenceAssets = getStoryboardAssetCatalog(context.referenceAssets);
  const plannerSystem = `你是影视项目分镜总编。输出标准 JSON，无 Markdown：
{
  "title":"项目标题",
  "style":{"name":"统一画风名称","prompt":"统一画风（色调/质感/光线/构图）"},
  "referenceAssets":[
    {"type":"character|prop|location|其他","name":"资产名","description":"设定描述",
     "aspectRatio":"1:1|3:4|4:3|16:9","prompt":"独立设定图提示词",
     "negativePrompt":"专用负面提示词"}
  ],
  "beats":[
    {"scene":"01","title":"镜头标题","location":"地点时间",
     "characters":"出场人物","event":"完整事件",
     "outcome":"结果与信息变化",
     "sourceExcerpt":"对应原文片段",
     "expression":"dialogue|os|vo|subtitle|visual_action|mixed",
     "dialogue":"台词/旁白文本，无则为空字符串",
     "referenceAssetKeys":["character:人物名"]}
  ]
}

规划规则：
- beats 数量须严格为 ${shotCount}，scene 依次为 ${expectedScenes.join('、')}。单镜时长按 ${shotDurationSeconds || 5}s 规划内容密度。
- 单个 beat 承载一个完整事件或信息转折。完整覆盖故事中的事件、转折与台词依据。
- 跨镜头复用的人物、场景与道具建立 referenceAssets，每个资产提供独立 prompt 与 negativePrompt；已有资产直接引用其 key。

已有可复用资产：
${JSON.stringify(existingReferenceAssets)}
工作区参考图片：
${JSON.stringify(referenceImages)}
完整故事原文：
${brief}`;
  const planRaw = await callTextModel({
    system: plannerSystem,
    messages: [{ role: 'user', content: '先完成全篇事件规划和资产清单。' }],
    maxTokens: 16000,
    temperature: 0.25,
    signal,
  });
  const plan = extractJson(planRaw);
  if (!Array.isArray(plan?.beats) || plan.beats.length !== shotCount) {
    throw new Error(
      `长篇分镜规划不完整：要求 ${shotCount} 个事件，实际 ${plan?.beats?.length || 0} 个。`,
    );
  }
  const planScenes = plan.beats.map(beat => String(beat?.scene || '').trim());
  if (JSON.stringify(planScenes) !== JSON.stringify(expectedScenes)) {
    throw new Error('长篇分镜规划的 scene 不连续，无法安全分段生成。');
  }
  const rawPlanAssets = Array.isArray(plan.referenceAssets) ? plan.referenceAssets : [];
  if (rawPlanAssets.length === 0 && existingReferenceAssets.length === 0) {
    throw new Error('长篇分镜规划没有返回可复用的 referenceAssets。');
  }
  const planAssets = getStoryboardAssetCatalog(rawPlanAssets);
  const assetCatalog = getStoryboardAssetCatalog([
    ...existingReferenceAssets,
    ...planAssets,
  ]);
  const chunkSpecs = [];
  for (let start = 0; start < shotCount; start += chunkSize) {
    const beats = plan.beats.slice(start, Math.min(start + chunkSize, shotCount));
    chunkSpecs.push({
      index: chunkSpecs.length + 1,
      beats,
      expectedScenes: beats.map(beat => String(beat.scene)),
    });
  }

  const chunkResults = await Promise.all(chunkSpecs.map(async chunk => {
    const chunkSystem = `你是影视分镜导演。输出标准 JSON，无 Markdown：
{"shots":[
  {"scene":"01","title":"镜头标题","visual":"2-4句画面描述",
   "action":"时间顺序展开的动作链与结果","shotSize":"景别","camera":"运镜",
   "sourceExcerpt":"对应原文片段",
   "expression":"dialogue|os|vo|subtitle|visual_action|mixed",
   "dialogue":"台词/旁白文本，无则为空字符串","prompt":"剧情描述与 @asset[key] 引用",
   "imagePrompt":"含统一画风的生图提示词",
   "videoPrompt":"含统一画风与动态变化的视频提示词",
   "stylePrompt":"完整统一画风",
   "referenceAssetKeys":["character:人物名"],"referenceImageIndices":[]}
]}

执行规则：
- 当前输出第 ${chunk.index} 段，包含 ${chunk.expectedScenes.length} 个 shots，scene 依次为 ${chunk.expectedScenes.join('、')}。
- 单镜头承载一个完整事件（起始状态 -> 动作链 -> 反应/结果 -> 结束状态）。
- 完整填写 imagePrompt、videoPrompt 与 stylePrompt，均须包含完整统一画风。
- 引用已有资产时在 prompt 中写入 @asset[key]，并同步填入 referenceAssetKeys。

统一风格：
${JSON.stringify(plan.style || { name: title, prompt: style })}
可用资产：
${JSON.stringify(assetCatalog)}
本段事件规划：
${JSON.stringify(chunk.beats)}`;
    const raw = await callTextModel({
      system: chunkSystem,
      messages: [{
        role: 'user',
        content: `请把本段事件规划写成可拍分镜，保持前后事件顺序。项目：${title}`,
      }],
      maxTokens: 12000,
      temperature: 0.35,
      signal,
    });
    const parsed = extractJson(raw);
    assertChunkScenes(parsed, chunk.expectedScenes, chunk.index);
    return parsed.shots;
  }));

  const dialogueByScene = new Map(
    plan.beats.map(beat => [
      String(beat?.scene || '').trim(),
      {
        sourceExcerpt: trimText(beat?.sourceExcerpt, 10000),
        expression: normalizeStoryboardExpression(beat?.expression),
        dialogue: trimText(beat?.dialogue, 5000),
      },
    ]),
  );
  const shots = chunkResults.flat().map(shot => {
    const plannedEvidence = dialogueByScene.get(String(shot?.scene || '').trim());
    return plannedEvidence
      ? {
          ...shot,
          sourceExcerpt: plannedEvidence.sourceExcerpt || shot.sourceExcerpt,
          expression: plannedEvidence.expression || shot.expression,
          dialogue: plannedEvidence.dialogue || shot.dialogue,
        }
      : shot;
  });
  if (shots.length !== shotCount) {
    throw new Error(`长篇分镜合并失败：要求 ${shotCount} 个镜头，实际 ${shots.length} 个。`);
  }
  return {
    title: trimText(plan.title || title, 500),
    style: plan.style || { name: title, prompt: style },
    referenceAssets: rawPlanAssets,
    shots,
  };
}

async function executeStoryboardTool({ args, context, signal }) {
  throwIfAgentAborted(signal);
  const brief = trimText(
    args?.brief || (args?.useUserPrompt ? context.agentPrompt : ''),
    50000,
  );
  if (!brief) throw new Error('create_storyboard requires brief');
  const requestedShotCount = Number(args?.shotCount);
  const shotCountHint = Number.isFinite(requestedShotCount) && requestedShotCount > 0
    ? Math.floor(requestedShotCount)
    : null;
  // 用户指定的单镜时长：决定每个镜头要装多少内容，不是只改数字。
  const parsedShotDuration = Number(String(args?.shotDuration ?? '').replace(/[^\d.]/g, ''));
  const shotDurationSeconds = Number.isFinite(parsedShotDuration) && parsedShotDuration > 0
    ? Math.min(60, Math.max(1, Math.round(parsedShotDuration)))
    : null;
  const title = trimText(args?.title || '未命名分镜', 500);
  const style = trimText(args?.style || '电影感、叙事清晰', 5000);
  const storyboardId = trimText(args?.storyboardId, 160) || `storyboard-${randomUUID()}`;
  const referenceImages = context.images.map((image, index) => ({
    index,
    title: image.title || `参考图 ${String(index + 1).padStart(2, '0')}`,
    meta: image.meta || image.category || '',
    url: image.url,
  }));
  const storyboard = shotCountHint >= 40 && shotCountHint <= 60
    ? JSON.stringify(await generateLongStoryboardInChunks({
        brief,
        title,
        style,
        shotCount: shotCountHint,
        shotDurationSeconds,
        context,
        referenceImages,
        signal,
      }))
    : await callTextModel({
    system: `你是专业影视分镜导演与视觉资产设计师。输出标准 JSON，无 Markdown：
{
  "title":"分镜标题",
  "style":{"name":"风格名","prompt":"整套分镜共用的画风描述（色调/摄影质感/光线/构图）"},
  "referenceAssets":[{"type":"资产类型","name":"名称","description":"设定描述","aspectRatio":"可选","prompt":"独立设定图提示词","negativePrompt":"专用负面提示词，必填"}],
  "shots":[{
    "scene":"两位数字序号，如 01",
    "title":"可选",
    "duration":"${shotDurationSeconds ? `${shotDurationSeconds}s` : '5s'}",
    "visual":"2-4句画面描述",
    "action":"时间顺序动作链与明确结果",
    "shotSize":"景别",
    "camera":"运镜",
    "sourceExcerpt":"对应原文片段依据",
    "expression":"dialogue|os|vo|subtitle|visual_action|mixed",
    "dialogue":"台词/旁白文本，无则为空字符串",
    "prompt":"剧情与动作描述，含 @asset 引用",
    "imagePrompt":"含统一画风的生图提示词",
    "videoPrompt":"含统一画风、起止状态与动态变化的视频提示词",
    "stylePrompt":"完整统一画风"
  }]
}

创作与分镜准则：
1. 叙事与分镜划分：以事件推进为分镜单位，单个镜头承载一个完整事件或信息转折（起始状态 -> 动作链 -> 反应/结果 -> 结束状态）。完整覆盖故事中的事件、对白与转折。
2. 时长与内容密度：统一设置 duration 为 "${shotDurationSeconds ? `${shotDurationSeconds}s` : '5s'}"。内容按时长展开对应动作节拍（5s 承载单一紧凑事件与 3-4 个节拍；10s 承载双动作链或对话往返；15s 以上展开多节拍推进）。
3. 画风与提示词完整性：
   - style.prompt 为整套分镜共用画风；各镜头的 stylePrompt 须与之一致。
   - imagePrompt 与 videoPrompt 须完整包含统一画风；videoPrompt 需明确包含起止状态、主体动态及运镜。
4. 参考资产与引用协议：
   - 跨镜头复用的人物、场景与道具建立 referenceAssets，每个资产均提供独立 prompt 与 negativePrompt。
   - 镜头 prompt 引用资产须严格采用 @asset[type:名称] 格式（如 @asset[character:小明]），与 referenceAssets 中的 type 和 name 一致，并同步填入 referenceAssetKeys。${shotCountHint ? `
5. 镜头数参考：目标约 ${shotCountHint} 镜，以事件完整覆盖为准。` : ''}`,
    messages: [{
      role: 'user',
      content: JSON.stringify({
        title,
        brief,
        style,
        shotDuration: shotDurationSeconds ? `${shotDurationSeconds}s` : null,
        shotCountHint,
        activeShot: context.activeShot,
        existingReferenceAssets: context.referenceAssets.map(asset => ({
          key: asset.key,
          type: asset.type,
          name: asset.name,
        })),
        referenceImages,
      }),
    }],
    maxTokens: 16000,
    temperature: 0.5,
    signal,
    });
  const parsed = extractJson(storyboard);
  if (!Array.isArray(parsed?.shots) || parsed.shots.length === 0) {
    throw new Error('分镜工具返回了空的 shots');
  }
  const rawReferenceAssets = Array.isArray(parsed.referenceAssets)
    ? parsed.referenceAssets
    : [];
  if (
    shotCountHint >= 40
    && rawReferenceAssets.length === 0
    && context.referenceAssets.length === 0
  ) {
    throw new Error('分镜工具没有返回长篇分镜所需的 referenceAssets');
  }
  const invalidReferenceAssets = rawReferenceAssets.filter(asset => (
    !trimText(asset?.prompt || asset?.referencePrompt, 20000)
    || !trimText(asset?.negativePrompt, 10000)
  ));
  if (invalidReferenceAssets.length > 0) {
    throw new Error(
      `参考资产字段不完整：${invalidReferenceAssets.length} 个资产缺少独立 prompt 或 negativePrompt。`,
    );
  }
  const referenceAssets = [];
  const referenceAssetKeys = new Set(
    context.referenceAssets
      .filter(asset => asset.taskId === context.taskId)
      .map(asset => asset.key),
  );
  rawReferenceAssets
    .map(asset => normalizeGeneratedReferenceAsset(asset, {
      storyboardId,
      taskId: context.taskId,
    }))
    .forEach(asset => {
      if (!asset || referenceAssetKeys.has(asset.key)) return;
      referenceAssetKeys.add(asset.key);
      referenceAssets.push(asset);
    });
  const allReferenceAssets = [...context.referenceAssets, ...referenceAssets];
  const modelSceneList = [];
  let shots = parsed.shots.map((shot, index) => {
    modelSceneList.push(trimText(shot?.scene, 20));
    const shotId = trimText(shot.id, 160) || `${storyboardId}-shot-${String(index + 1).padStart(2, '0')}`;
    const rawReferenceImageIndices = Array.isArray(shot.referenceImageIndices)
      ? shot.referenceImageIndices
      : Array.isArray(shot.referenceMentions)
        ? shot.referenceMentions.map(mention => mention?.imageIndex)
        : [];
    const normalizedReferenceImageIndices = rawReferenceImageIndices.map(value => Number(value));
    const invalidReferenceImageIndices = normalizedReferenceImageIndices.filter(imageIndex => (
      !Number.isInteger(imageIndex)
      || imageIndex < 0
      || imageIndex >= context.images.length
    ));
    if (invalidReferenceImageIndices.length > 0) {
      console.warn(
        `[agent/storyboard] ignored invalid referenceImageIndices for shot ${shot.scene || String(index + 1).padStart(2, '0')}:`,
        invalidReferenceImageIndices,
        `available=${context.images.length}`,
      );
    }
    const referenceImageIndices = [...new Set(
      normalizedReferenceImageIndices.filter(imageIndex => (
        Number.isInteger(imageIndex)
        && imageIndex >= 0
        && imageIndex < context.images.length
      )),
    )];
    const referenceImagesForShot = referenceImageIndices.map(referenceIndex => ({
      index: referenceIndex,
      title: context.images[referenceIndex].title
        || `参考图 ${String(referenceIndex + 1).padStart(2, '0')}`,
      meta: context.images[referenceIndex].meta || context.images[referenceIndex].category || '',
      url: context.images[referenceIndex].url,
    }));
    const shotPrompt = trimText(
      shot.prompt
        || shot.generationPrompt
        || shot.visual
        || shot.imagePrompt
        || shot.videoPrompt
        || shot.action
        || '',
      20000,
    );
    if (!shotPrompt) {
      throw new Error(`分镜 ${shot.scene || String(index + 1).padStart(2, '0')} 没有返回可用提示词`);
    }
    const mentionInfo = normalizeReferenceMentionsInPrompt(
      shotPrompt,
      allReferenceAssets,
      context.taskId,
    );
    const normalizedShotPrompt = mentionInfo.prompt;
    const explicitReferenceAssetKeys = Array.isArray(shot.referenceAssetKeys)
      ? shot.referenceAssetKeys
        .map(value => trimText(value, 512).toLowerCase())
        .filter(Boolean)
      : [];
    const explicitRelations = normalizeReferenceAssetIds(
      explicitReferenceAssetKeys,
      [],
      allReferenceAssets,
    );
    const mentionedReferenceAssetKeys = mentionInfo.mentions
      .map(mention => mention.referenceAssetKey)
      .filter(Boolean);
    const referenceAssetKeys = [...new Set([
      ...explicitRelations.keys,
      ...mentionedReferenceAssetKeys,
    ])];
    const referenceAssetIds = [...new Set([
      ...explicitRelations.ids,
      ...referenceAssetKeys
        .map(key => (
          allReferenceAssets.find(asset => (
            asset.key === key
            && (!context.taskId || !asset.taskId || asset.taskId === context.taskId)
          ))?.id
          || allReferenceAssets.find(asset => asset.key === key)?.id
        ))
        .filter(Boolean),
    ])];
    const firstReference = referenceImagesForShot[0] || null;
    return {
      id: shotId,
      taskId: context.taskId,
      storyboardId,
      referenceImageIndex: firstReference?.index ?? null,
      referenceImageIndices,
      referenceImages: referenceImagesForShot,
      referenceImage: firstReference,
      referenceMentions: mentionInfo.mentions.map(({ tag, type, referenceAssetKey }) => ({
        tag,
        type,
        referenceAssetKey,
      })),
      referenceAssetKeys,
      referenceAssetIds,
      // The model may use scene for a location label. The workspace needs a
      // stable display/order key, so the returned array is the source of truth.
      scene: String(index + 1).padStart(2, '0'),
      title: trimText(shot.title || `镜头 ${String(index + 1).padStart(2, '0')}`, 120),
      description: trimText(shot.visual || shot.action || '', 5000),
      prompt: normalizedShotPrompt,
      imagePrompt: trimText(shot.imagePrompt || shot.image_prompt, 20000),
      videoPrompt: trimText(shot.videoPrompt || shot.video_prompt, 20000),
      stylePrompt: trimText(shot.stylePrompt || shot.style_prompt, 5000),
      shotSize: trimText(shot.shotSize, 40),
      duration: normalizeShotDuration(shot.duration, {
        dialogue: shot.dialogue,
        preferredSeconds: shotDurationSeconds,
      }),
      action: trimText(shot.action, 5000),
      camera: trimText(shot.camera, 5000),
      dialogue: trimText(shot.dialogue, 5000),
      sourceExcerpt: trimText(shot.sourceExcerpt, 10000),
      expression: normalizeStoryboardExpression(shot.expression),
      src: firstReference?.url || '',
    };
  });
  const usedShotIdsByAssetKey = new Map();
  shots.forEach(shot => {
    shot.referenceAssetKeys.forEach(key => {
      const shotIds = usedShotIdsByAssetKey.get(key) || [];
      shotIds.push(shot.id);
      usedShotIdsByAssetKey.set(key, shotIds);
    });
  });
  const linkedReferenceAssets = allReferenceAssets
    .filter(asset => (
      referenceAssets.some(candidate => candidate.id === asset.id)
      || usedShotIdsByAssetKey.has(asset.key)
    ))
    .map(asset => ({
      ...asset,
      storyboardId: asset.storyboardId || storyboardId,
      storyboardIds: [...new Set([
        ...(Array.isArray(asset.storyboardIds) ? asset.storyboardIds : []),
        trimText(asset.storyboardId, 160),
        storyboardId,
      ].filter(Boolean))],
      storyboardShotIds: [...new Set([
        ...(Array.isArray(asset.storyboardShotIds) ? asset.storyboardShotIds : []),
        ...(usedShotIdsByAssetKey.get(asset.key) || []),
      ])],
    }));
  // 分镜级画风：整部片子只定义一次，发送图片/视频请求时再拼到每个镜头前。
  const rawStyle = parsed?.style;
  const storyboardStyle = {
    name: trimText(
      typeof rawStyle === 'string' ? '' : rawStyle?.name,
      120,
    ) || trimText(title, 120),
    prompt: trimText(
      typeof rawStyle === 'string' ? rawStyle : rawStyle?.prompt,
      5000,
    ) || style,
  };
  shots = shots.map(shot => normalizeStoryboardShotPrompts(shot, storyboardStyle.prompt));
  const missingVideoPromptScenes = shots
    .filter(shot => !trimText(shot.videoPrompt, 20000))
    .map(shot => shot.scene);
  if (missingVideoPromptScenes.length > 0) {
    throw new Error(`分镜缺少可用的视频提示词：${missingVideoPromptScenes.join('、')}`);
  }
  const semanticResult = await ensureStoryboardSemanticCoverage({
    brief,
    style: storyboardStyle.prompt,
    shots,
    signal,
  });
  const reviewedShots = semanticResult.shots;
  const quality = buildStoryboardQualityReport({
    shots: reviewedShots,
    referenceAssets: linkedReferenceAssets,
    requestedShotCount: shotCountHint,
    requestedShotDuration: shotDurationSeconds,
    modelSceneList,
    stylePrompt: storyboardStyle.prompt,
  });
  return {
    ok: true,
    type: 'storyboard',
    storyboard: {
      id: storyboardId,
      title: trimText(parsed.title || title, 120),
      style: storyboardStyle,
      quality: {
        ...quality,
        semanticReview: semanticResult.review,
      },
      referenceAssets: linkedReferenceAssets,
      shots: reviewedShots.map(shot => ({
        ...shot,
        semanticReview: {
          status: semanticResult.review.status,
          issues: semanticResult.review.issues.filter(issue => issue.scene === shot.scene),
        },
      })),
    },
    message: `已整理分镜「${trimText(parsed.title || title, 120)}」：${linkedReferenceAssets.length} 个关联参考资产和 ${shots.length} 个镜头。`,
  };
}

function normalizeSkillSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSkillSearchTerms(query) {
  const normalized = normalizeSkillSearchText(query);
  const terms = new Set(
    normalized
      .split(/[\s,，。；;、|/\\()[\]{}:：!?！？"'`]+/)
      .map(term => term.trim())
      .filter(term => term.length >= 2),
  );
  if (/[\u3400-\u9fff]/.test(normalized)) {
    for (let index = 0; index < normalized.length - 1; index += 1) {
      const pair = normalized.slice(index, index + 2);
      if (/[\u3400-\u9fff]{2}/.test(pair)) terms.add(pair);
    }
  }
  if (normalized.length >= 2) terms.add(normalized);
  return [...terms];
}

function rankSkillSearchResults(skills, query, limit) {
  const normalizedQuery = normalizeSkillSearchText(query);
  const terms = buildSkillSearchTerms(normalizedQuery);
  return skills
    .map(skill => {
      const name = normalizeSkillSearchText(skill.name);
      const slug = normalizeSkillSearchText(skill.slug);
      const description = normalizeSkillSearchText(skill.description);
      const category = normalizeSkillSearchText(skill.category);
      const tags = (Array.isArray(skill.tags) ? skill.tags : [])
        .map(normalizeSkillSearchText)
        .filter(Boolean);
      const searchable = [name, slug, description, category, ...tags].join(' ');
      let score = 0;
      if (normalizedQuery && searchable.includes(normalizedQuery)) score += 12;
      for (const term of terms) {
        if (!searchable.includes(term)) continue;
        score += tags.includes(term) || name.includes(term) || slug.includes(term) ? 5 : 2;
      }
      return { skill, score };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => (
      right.score - left.score
      || String(left.skill.name).localeCompare(String(right.skill.name))
    ))
    .slice(0, limit);
}

async function executeSearchSkillsTool({ args }) {
  ensureSkillTables();
  const query = trimText(args?.query, 300);
  if (!query) throw new Error('search_skills 需要 query');
  const category = trimText(args?.category, 120);
  const requestedLimit = Number(args?.limit);
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 20)
    : 8;
  const { skills } = listSkills({
    category,
    limit: 200,
  });
  const results = rankSkillSearchResults(skills, query, limit).map(({ skill, score }) => ({
    slug: trimText(skill.slug, 120),
    name: trimText(skill.name, 160),
    description: trimText(skill.description, 600),
    category: trimText(skill.category, 120),
    tags: Array.isArray(skill.tags) ? skill.tags.slice(0, 12) : [],
    version: trimText(skill.version, 40),
    relevance: score,
  }));
  return {
    ok: true,
    type: 'skill_search',
    query,
    category,
    results,
    message: results.length > 0
      ? `已找到 ${results.length} 个相关 Skill，请从结果中的 slug 选择后再加载。`
      : '没有找到匹配的 Skill，可以换一个更短、更具体的任务描述再查询。',
  };
}

function rankStyleSearchResults(styles, query, limit) {
  const normalizedQuery = normalizeSkillSearchText(query);
  const terms = buildSkillSearchTerms(normalizedQuery);
  return styles
    .map(style => {
      const searchable = [
        style.name,
        style.slug,
        style.description,
        style.category,
        style.libraryNamespace,
        style.sourceKey,
        style.sourcePath,
        ...(Array.isArray(style.tags) ? style.tags : []),
        ...(Array.isArray(style.businessTypes) ? style.businessTypes : []),
        JSON.stringify(style.visual || {}),
        JSON.stringify(style.promptBlocks || {}),
      ].map(normalizeSkillSearchText).join(' ');
      let score = 0;
      if (normalizedQuery && searchable.includes(normalizedQuery)) score += 12;
      for (const term of terms) {
        if (!searchable.includes(term)) continue;
        score += style.name?.toLowerCase().includes(term)
          || style.slug?.toLowerCase().includes(term)
          ? 5
          : 2;
      }
      return { style, score };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => (
      right.score - left.score
      || String(left.style.name).localeCompare(String(right.style.name))
    ))
    .slice(0, limit);
}

async function executeSearchStylesTool({ args }) {
  ensureStyleTables();
  const query = trimText(args?.query, 300);
  if (!query) throw new Error('search_styles 需要 query');
  const category = trimText(args?.category, 120);
  const libraryNamespace = trimText(args?.libraryNamespace, 120);
  const requestedLimit = Number(args?.limit);
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 20)
    : 8;
  const candidates = listStyles({
    category,
    libraryNamespace,
    limit: 200,
  });
  const results = rankStyleSearchResults(candidates, query, limit).map(({ style, score }) => ({
    slug: trimText(style.slug, 160),
    name: trimText(style.name, 160),
    description: trimText(style.description, 800),
    category: trimText(style.category, 120),
    tags: Array.isArray(style.tags) ? style.tags.slice(0, 16) : [],
    libraryNamespace: trimText(style.libraryNamespace, 120),
    status: trimText(style.status, 40),
    confidence: style.confidence,
    qualityScore: style.qualityScore,
    relevance: score,
  }));
  return {
    ok: true,
    type: 'style_search',
    query,
    category,
    libraryNamespace,
    results,
    message: results.length > 0
      ? `已找到 ${results.length} 个相关画风，请从结果中的 slug 选择后再加载。`
      : '没有找到匹配的画风，可以换一个更短、更具体的视觉描述再查询。',
  };
}

async function executeLoadSkillTool({ args }) {
  ensureSkillTables();
  const name = trimText(args?.name || args?.slug, 120).toLowerCase();
  if (!name) throw new Error('Skill 名称不能为空');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error('Skill 名称格式无效');
  }

  const skill = getSkillBySlug(name) || getSkillById(name);
  if (!skill || skill.status !== 'published' || skill.visibility !== 'public') {
    throw new Error(`Skill "${name}" 不存在或当前不可用`);
  }
  return {
    ok: true,
    type: 'skill',
    skill: {
      id: skill.id,
      slug: skill.slug,
      name: skill.name,
      description: skill.description,
      category: skill.category,
      tags: skill.tags,
      version: skill.version,
      instructions: skill.instructions,
    },
    message: `已加载 Skill「${skill.name}」的完整 instructions。`,
  };
}

async function executeLoadStyleTool({ args }) {
  ensureStyleTables();
  const name = trimText(args?.name || args?.slug, 160).toLowerCase();
  if (!name) throw new Error('画风名称不能为空');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error('画风 slug 格式无效');
  }
  const style = getStyleBySlug(name) || getStyleById(name);
  if (!style || !style.isPublic) {
    throw new Error(`画风 "${name}" 不存在或当前不可用`);
  }
  return {
    ok: true,
    type: 'style',
    style,
    message: `已加载画风「${style.name}」的结构化视觉规则。`,
  };
}

async function executeTool({ tool, args, context, user, request, deps, signal }) {
  throwIfAgentAborted(signal);
  const definition = CREATIVE_TOOL_REGISTRY.get(tool);
  if (!definition) throw new Error(`Unknown agent tool: ${tool}`);
  if (
    !context?.allowGeneration
    && (tool === 'create_image' || tool === 'create_video')
  ) {
    throw new Error('本轮是提示词编写模式，不能提交真实图片或视频任务。');
  }
  CREATIVE_TOOL_REGISTRY.validate(tool, args);
  const timeoutMs = Number(definition.timeoutMs || 0);
  const timeoutReason = timeoutMs > 0
    ? createAgentToolTimeoutError(tool, timeoutMs)
    : null;
  const execution = createLinkedAbortController(signal, timeoutMs, timeoutReason);
  try {
    const result = await definition.execute({
      tool,
      args,
      context,
      user,
      request,
      deps,
      signal: execution.signal,
    });
    throwIfAgentAborted(execution.signal);
    return result;
  } finally {
    execution.dispose();
  }
}

export function getCreativeAgentCatalog() {
  return [{
    value: CREATIVE_AGENT.value,
    label: CREATIVE_AGENT.name,
    description: CREATIVE_AGENT.focus,
    tools: CREATIVE_TOOL_REGISTRY.names(),
    toolSchemas: CREATIVE_TOOL_REGISTRY.schemas(),
  }];
}

function emptyVideoCapabilities() {
  return {
    combinations: [],
    durations: [],
    durationsByResolution: {},
    durationsByResolutionAndAspectRatio: {},
    resolutions: [],
    aspectRatios: [],
    maxReferenceImages: 0,
    providers: [],
  };
}

function unavailableVideoModel(model, reasonCode) {
  return {
    ...model,
    ...emptyVideoCapabilities(),
    available: false,
    availabilityReasonCode: reasonCode,
  };
}

async function buildCreativeVideoCapabilities() {
  const config = getRuntimeConfig();
  const models = await Promise.all(getLogicalVideoModels().map(async model => {
    try {
      const providerCapabilities = await getVideoModelCapabilities(model.value);
      const available = providerCapabilities.combinations.length > 0;
      return {
        ...model,
        ...providerCapabilities,
        available,
        ...(available ? {} : {
          availabilityReasonCode: 'no_compatible_combination',
        }),
        billing: getVideoBilling(model.value),
      };
    } catch (error) {
      return {
        ...unavailableVideoModel(
          model,
          error?.catalogError
            ? 'provider_catalog_unavailable'
            : 'provider_unavailable',
        ),
        billing: getVideoBilling(model.value),
      };
    }
  }));
  const availableModels = models.filter(model => model.available !== false);
  const defaultModel = availableModels.find(model => model.value === config.videoDefaultModel)
    || availableModels[0]
    || null;
  return {
    model: defaultModel?.value || '',
    defaultModel: defaultModel?.value || '',
    mode: defaultModel?.mode || '',
    maxReferenceImages: defaultModel?.maxReferenceImages || 0,
    referenceFields: defaultModel?.referenceFields || [],
    resolutions: defaultModel?.resolutions || [],
    durations: defaultModel?.durations || [],
    aspectRatios: defaultModel?.aspectRatios || [],
    models,
  };
}

function refreshCreativeVideoCapabilities() {
  if (creativeVideoCapabilitiesRefresh) return creativeVideoCapabilitiesRefresh;
  const request = buildCreativeVideoCapabilities();
  creativeVideoCapabilitiesRefresh = request;
  request.then(
    value => {
      creativeVideoCapabilitiesCache = {
        value,
        freshUntil: Date.now() + VIDEO_CAPABILITIES_CACHE_TTL_MS,
        staleUntil: Date.now() + VIDEO_CAPABILITIES_STALE_TTL_MS,
        retryAt: 0,
      };
      if (creativeVideoCapabilitiesRefresh === request) {
        creativeVideoCapabilitiesRefresh = null;
      }
    },
    error => {
      console.warn(`[video-capabilities] refresh failed: ${error.message}`);
      if (creativeVideoCapabilitiesCache?.value) {
        creativeVideoCapabilitiesCache = {
          ...creativeVideoCapabilitiesCache,
          retryAt: Date.now() + VIDEO_CAPABILITIES_RETRY_DELAY_MS,
        };
      }
      if (creativeVideoCapabilitiesRefresh === request) {
        creativeVideoCapabilitiesRefresh = null;
      }
    },
  );
  return request;
}

export async function getCreativeVideoCapabilities() {
  const cached = creativeVideoCapabilitiesCache;
  const now = Date.now();
  if (cached?.value && cached.freshUntil > now) return cached.value;
  if (cached?.value && cached.staleUntil > now) {
    if (!creativeVideoCapabilitiesRefresh && cached.retryAt <= now) {
      refreshCreativeVideoCapabilities().catch(() => {});
    }
    return cached.value;
  }
  return refreshCreativeVideoCapabilities();
}

async function submitCreativeVideoImmediately({
  prompt,
  model,
  aspectRatio,
  duration,
  resolution,
  referenceImageUrls = [],
  referenceImageBindings = [],
  referenceVideoUrls = [],
  referenceAudioUrl = '',
  user,
  jobId = '',
}) {
  const normalizedReferenceImageUrls = (Array.isArray(referenceImageUrls) ? referenceImageUrls : [])
    .map(url => normalizeWorkspaceUrl(url, '视频参考图'))
    .filter(Boolean);
  const normalizedBindings = normalizeVideoReferenceBindings(
    referenceImageBindings,
    normalizedReferenceImageUrls,
  );
  const bindingByUrl = new Map(normalizedBindings.map(binding => [binding.url, binding]));
  const normalizedImages = normalizedReferenceImageUrls
    .map((url, index) => ({
      id: bindingByUrl.get(url)?.id || `video-reference-${index}`,
      title: bindingByUrl.get(url)?.mention?.replace(/^@/, '')
        || `参考图 ${String(index + 1).padStart(2, '0')}`,
      meta: bindingByUrl.get(url)?.role || '',
      src: url,
      url,
      ...(bindingByUrl.get(url) || {}),
    }));
  const normalizedVideos = (Array.isArray(referenceVideoUrls) ? referenceVideoUrls : [])
    .map((url, index) => ({
      id: `video-reference-video-${index}`,
      title: `参考视频 ${String(index + 1).padStart(2, '0')}`,
      src: url,
      url,
    }));
  const context = cleanContext({
    videoModel: model,
    videoAspectRatio: aspectRatio,
    images: normalizedImages,
    clipImageIds: normalizedImages.map(image => image.id),
    promptReferenceImages: normalizedImages,
    promptReferenceImageIds: normalizedImages.map(image => image.id),
    videos: normalizedVideos,
    promptReferenceVideos: normalizedVideos,
    promptReferenceVideoIds: normalizedVideos.map(video => video.id),
  });
  const result = await executeVideoTool({
    args: {
      prompt,
      model,
      aspectRatio,
      duration,
      resolution,
      ...(referenceAudioUrl ? { referenceAudio: referenceAudioUrl } : {}),
    },
    context,
    user,
    jobId,
  });
  const submittedJobId = result?.videoJob?.id || jobId;
  const submittedJob = videoTaskRegistry.get(submittedJobId);
  if (submittedJob && normalizedBindings.length > 0) {
    submittedJob.referenceImageBindings = normalizedBindings;
    submittedJob.referenceImageUrls = normalizedReferenceImageUrls;
    submittedJob.continuity = normalizedBindings.find(binding => (
      binding.role === 'previous_shot_tail_frame'
    )) || null;
  }
  return result;
}

export async function createCreativeVideo({
  prompt,
  model,
  aspectRatio,
  duration,
  resolution,
  referenceImageUrls = [],
  referenceImageBindings = [],
  referenceVideoUrls = [],
  referenceAudioUrl = '',
  user,
}) {
  const normalizedPrompt = trimText(prompt, 50000);
  if (!normalizedPrompt) throw new Error('视频提示词不能为空');
  if (!user?.id) throw new Error('Authentication required');

  const normalizedQueueReferenceImageUrls = (Array.isArray(referenceImageUrls)
    ? referenceImageUrls
    : [])
    .map(url => normalizeWorkspaceUrl(url, '视频参考图'))
    .filter(Boolean);
  const normalizedQueueReferenceBindings = normalizeVideoReferenceBindings(
    referenceImageBindings,
    normalizedQueueReferenceImageUrls,
  );
  const config = getRuntimeConfig();
  const requestedModel = trimText(model, 120) || config.videoDefaultModel;
  const billingPreview = calculateVideoCredits(requestedModel, duration);
  const { maxPending } = getVideoSubmissionQueueConfig();
  if (videoSubmissionQueue.length + activeVideoSubmissionCount >= maxPending) {
    const error = new Error('视频生成队列已满，请稍后再试');
    error.code = 'VIDEO_SUBMISSION_QUEUE_FULL';
    throw error;
  }

  const now = Date.now();
  const expiresAt = now + VIDEO_TASK_MAX_AGE_MS;
  const pendingTaskId = `pending:${randomUUID()}`;
  const jobId = signVideoTaskId({
    userId: user.id,
    taskId: pendingTaskId,
    provider: 'pending',
    expiresAt,
    billing: {
      ...billingPreview,
      chargeId: '',
      freeCredits: 0,
      paidCredits: 0,
    },
  });
  const submissionRequest = {
    prompt: normalizedPrompt,
    model: requestedModel,
    aspectRatio,
    duration,
    resolution,
    referenceImageUrls: normalizedQueueReferenceImageUrls,
    referenceImageBindings: normalizedQueueReferenceBindings,
    referenceVideoUrls: Array.isArray(referenceVideoUrls) ? [...referenceVideoUrls] : [],
    referenceAudioUrl,
  };
  const job = {
    jobId,
    userId: String(user.id),
    taskId: '',
    provider: 'pending',
    model: billingPreview.model,
    status: 'queued',
    submissionState: 'queued',
    prompt: normalizedPrompt,
    label: 'Agent 视频产物',
    url: '',
    sourceUrl: '',
    error: '',
    ...(normalizedQueueReferenceBindings.length > 0 ? {
      referenceImageBindings: normalizedQueueReferenceBindings,
      referenceImageUrls: normalizedQueueReferenceImageUrls,
      continuity: normalizedQueueReferenceBindings.find(binding => (
        binding.role === 'previous_shot_tail_frame'
      )) || null,
    } : {}),
    billing: {
      ...billingPreview,
      chargeId: '',
      freeCredits: 0,
      paidCredits: 0,
    },
    submissionRequest,
    createdAt: now,
    updatedAt: now,
    expiresAt,
  };

  pruneVideoTasks();
  videoTaskRegistry.set(jobId, job);
  videoSubmissionQueue.push(jobId);
  drainVideoSubmissionQueue();

  return {
    ok: true,
    type: 'video_job',
    videoJob: {
      id: jobId,
      status: job.status,
      prompt: normalizedPrompt,
      label: job.label,
      model: billingPreview.model,
      duration: billingPreview.duration,
      credits: billingPreview.credits,
    },
    message: '视频任务已进入队列，正在提交到视频服务。',
  };
}

export function isCreativeAgentId(agentId) {
  return agentId === CREATIVE_AGENT.value;
}

async function runCreativeAgentLoop({
  prompt,
  context: rawContext = {},
  history = [],
  maxSteps = MAX_AGENT_STEPS,
  agentId = CREATIVE_AGENT.value,
  user,
  request,
  deps,
  onEvent,
  signal,
  runId: runIdOverride = '',
  recordEvent,
  recordArtifact,
  recordCheckpoint,
  resumeState = null,
}) {
  const emit = (event) => {
    try { onEvent?.(event); } catch {}
  };
  const normalizedPrompt = trimText(prompt, 50000);
  if (!normalizedPrompt) throw new Error('Agent prompt is required');
  if (!user?.id) throw new Error('Authentication required');
  if (!isCreativeAgentId(agentId)) throw new Error('Unsupported agent');
  throwIfAgentAborted(signal);

  const runId = runIdOverride || randomUUID();
  const record = (type, payload, step = null, visibility = null) => {
    recordEvent?.(type, payload, null, step, visibility);
  };
  const checkpoint = (phase, step, state = {}) => {
    const nextStep = phase === 'after_tool_result' || phase === 'completed'
      ? (step === null ? null : step + 1)
      : step;
    recordCheckpoint?.({
      step,
      phase,
      state: {
        version: 1,
        prompt: normalizedPrompt,
        nextStep,
        context,
        messages,
        steps,
        lastActionSignature,
        repeatedActionCount,
        responseRepairAttempts,
        toolFailureCounts: [...toolFailureCounts.entries()],
        lastToolFailure,
        ...state,
      },
    });
  };
  let context;
  try {
    context = cleanContext(rawContext);
  } catch (error) {
    return {
      runId,
      agentId: CREATIVE_AGENT.value,
      ok: false,
        message: sanitizeVideoProviderMessage(error?.message || 'Agent 上下文无效'),
      steps: [],
    };
  }
  context.taskId = runId;
  context.agentPrompt = normalizedPrompt;
  const availableAgentToolNames = new Set(getAvailableAgentToolNames(context));
  const steps = Array.isArray(resumeState?.steps)
    ? resumeState.steps.filter(step => step && typeof step === 'object').map(step => ({ ...step }))
    : [];
  const restoredMessages = Array.isArray(resumeState?.messages)
    ? compactAgentMessages(resumeState.messages)
    : [];
  let messages = restoredMessages.length > 0
    ? restoredMessages
    : [
        ...normalizeHistory(history),
        createModelMessage('user', normalizedPrompt),
      ];
  const requestedMaxSteps = Number(maxSteps);
  const totalSteps = Math.min(
    MAX_AGENT_STEPS,
    Math.max(1, Number.isFinite(requestedMaxSteps) && requestedMaxSteps > 0 ? requestedMaxSteps : MAX_AGENT_STEPS),
  );
  let lastActionSignature = String(resumeState?.lastActionSignature || '');
  let repeatedActionCount = Number(resumeState?.repeatedActionCount || 0);
  let responseRepairAttempts = Number(resumeState?.responseRepairAttempts || 0);
  const toolFailureCounts = new Map(
    Array.isArray(resumeState?.toolFailureCounts)
      ? resumeState.toolFailureCounts.filter(item => (
          Array.isArray(item)
          && item.length === 2
          && typeof item[0] === 'string'
          && Number.isFinite(Number(item[1]))
        )).map(([tool, count]) => [tool, Number(count)])
      : [],
  );
  let lastToolFailure = resumeState?.lastToolFailure || null;
  const firstStep = Number.isInteger(resumeState?.nextStep) && resumeState.nextStep > 0
    ? resumeState.nextStep
    : 1;
  const lastStep = firstStep + totalSteps - 1;
  let resumedPendingToolCall = resumeState?.pendingToolCall
    && typeof resumeState.pendingToolCall === 'object'
    ? resumeState.pendingToolCall
    : null;

  // Replay needs the actual workspace projection, not only tool logs. Keep an
  // initial state so the player can reconstruct the state before step 1.
  recordArtifact?.({
    type: 'workspace_snapshot',
    step: 0,
    payload: {
      phase: 'before_run',
      resumed: Boolean(resumeState),
      state: buildWorkspaceReplaySnapshot(context),
    },
  });

  // A terminal tool result may have been committed just before the SSE
  // connection disappeared. Replay that result without calling the tool or
  // asking the model to make a second decision.
  if (resumeState?.terminal === true) {
    const message = sanitizeAgentDisplayText(
      resumeState.terminalMessage,
      '上一次操作已经完成。',
    );
    emit(createUserEvent('text', {
      text: message,
      textKind: 'assistant_text',
      status: 'completed',
    }));
    return {
      runId,
      agentId: CREATIVE_AGENT.value,
      ok: true,
      message,
      steps,
    };
  }

  if (hasUncertainPendingGeneration(resumeState)) {
    const tool = String(resumeState.pendingToolCall.tool || '').trim();
    const message = tool === 'create_video'
      ? '上次连接中断，无法确认视频任务是否已提交。为避免重复扣费，系统已停止自动续跑；请先查看任务列表，再决定是否重新发起。'
      : '上次连接中断，无法确认生成任务是否已提交。系统已停止自动续跑，请先检查任务列表。';
    record('resume_blocked', {
      tool,
      callId: String(resumeState.pendingToolCall.callId || ''),
      reason: 'generation_submission_status_unknown',
    }, firstStep);
    emit(createUserEvent('text', {
      text: message,
      textKind: 'assistant_text',
      status: 'failed',
    }));
    return {
      runId,
      agentId: CREATIVE_AGENT.value,
      ok: false,
      message,
      steps,
    };
  }

  for (let step = firstStep; step <= lastStep; step += 1) {
    throwIfAgentAborted(signal);
    let decision = null;
    let rawDecision = '';
    const pendingToolCall = resumedPendingToolCall && step === firstStep
      ? resumedPendingToolCall
      : null;
    resumedPendingToolCall = null;

    if (pendingToolCall) {
      decision = {
        type: 'tool',
        tool: String(pendingToolCall.tool || '').trim(),
        arguments: pendingToolCall.arguments && typeof pendingToolCall.arguments === 'object'
          ? pendingToolCall.arguments
          : {},
        summary: String(pendingToolCall.summary || '').trim(),
        callId: String(pendingToolCall.callId || `${runId}:tool:${step}`),
      };
      record('resume_tool_call', {
        tool: decision.tool,
        callId: decision.callId,
        summary: decision.summary,
      }, step);
      emit(createUserEvent('step', {
        step,
        tool: decision.tool,
        callId: decision.callId,
        summary: decision.summary || `正在继续执行工具「${decision.tool}」`,
        status: 'running',
      }));
    } else {
      record('step_started', {
        summary: step === 1
          ? '正在分析你的请求'
          : '正在根据上一步结果继续判断',
      }, step);
      emit(createUserEvent('step', {
        step,
        tool: 'agent',
        summary: step === 1
          ? '正在分析你的请求'
          : '正在根据上一步结果继续判断',
        status: 'thinking',
      }));
      checkpoint('before_model_request', step);
      const systemPrompt = buildSystemPrompt(context);
      recordArtifact?.({
        type: 'model_request',
        step,
        payload: {
          system: systemPrompt,
          messages,
        },
      });
      try {
        rawDecision = await callTextModel({
          system: systemPrompt,
          messages,
          maxTokens: 8000,
          temperature: 0.3,
          signal,
        });
      } catch (error) {
        if (isAgentCancelled(error, signal)) throw error;
        if (canRecoverAfterEmptyModelResponse(normalizedPrompt, steps, lastToolFailure)
          && error?.code === 'AI_EMPTY_RESULT') {
          const message = buildRecoveredWorkspaceCompletionMessage(context, steps);
          record('model_response', {
            contentLength: 0,
            recovered: true,
            reason: 'empty_terminal_model_response',
          }, step, 'internal');
          recordArtifact?.({
            type: 'model_response',
            step,
            payload: {
              content: '',
              recovered: true,
              reason: 'empty_terminal_model_response',
            },
          });
          checkpoint('completed', step, {
            terminal: true,
            terminalMessage: message,
          });
          emit(createUserEvent('text', {
            text: message,
            textKind: 'assistant_text',
            status: 'completed',
          }));
          return {
            runId,
            agentId: CREATIVE_AGENT.value,
            ok: true,
            message,
            messageKind: 'assistant_text',
            steps,
          };
        }
        return {
          runId,
          agentId: CREATIVE_AGENT.value,
          ok: false,
          message: `智能助手服务暂时不可用，请稍后重试${error?.status ? `（HTTP ${error.status}）` : ''}`,
          steps,
        };
      }
      recordArtifact?.({
        type: 'model_response',
        step,
        payload: { content: rawDecision },
      });

      try {
        decision = parseAgentResponse(rawDecision);
      } catch (error) {
        record('model_response', {
          contentLength: String(rawDecision || '').length,
        }, step, 'internal');
        responseRepairAttempts += 1;
        messages.push(
          createModelMessage('assistant', trimText(rawDecision, 20000)),
          createModelMessage('user', buildAgentResponseRepairMessage(error)),
        );
        messages = compactAgentMessages(messages);
        emit(createUserEvent('step', {
          step,
          tool: 'agent',
          summary: '工具格式不完整，正在自动修正后重试',
          status: 'retrying',
        }));
        if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
          return {
            runId,
            agentId: CREATIVE_AGENT.value,
            ok: false,
            message: sanitizeVideoProviderMessage(`Agent 连续 ${MAX_AGENT_RESPONSE_REPAIRS} 次返回无法执行的响应：${trimText(error?.message || error, 500)}`),
            steps,
          };
        }
        continue;
      }
      record('model_response', {
        contentPreview: '',
        contentLength: String(rawDecision || '').length,
      }, step, 'internal');
    }

    if (decision?.type === 'final') {
      const missingWorkspaceTools = getMissingWorkspaceTools(normalizedPrompt, steps);
      if (missingWorkspaceTools.length > 0) {
        responseRepairAttempts += 1;
        const toolLabels = {
          read: 'read_file',
          search: 'search',
          edit: 'edit',
          write: 'write_file',
        };
        const missingLabels = missingWorkspaceTools.map(tool => toolLabels[tool] || tool);
        const repairMessage = [
          `用户要求实际操作工作区文件，但你还没有成功调用：${missingLabels.join('、')}。`,
          `当前工作区目录是 ${context.workspaceRoot}。`,
          '不要声称已经读取、保存或修改；现在立即调用缺失的文件工具。',
          '只有 SSE 中出现对应工具的 completed 结果后，才能输出完成说明。',
        ].join('\n');
        messages.push(
          createModelMessage('assistant', trimText(rawDecision, 20000)),
          createModelMessage('user', repairMessage),
        );
        messages = compactAgentMessages(messages);
        emit(createUserEvent('step', {
          step,
          tool: 'agent',
          summary: `文件操作未实际完成，正在调用：${missingLabels.join('、')}`,
          status: 'retrying',
        }));
        if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
          return {
            runId,
            agentId: CREATIVE_AGENT.value,
            ok: false,
            message: `文件操作未完成：没有实际调用 ${missingLabels.join('、')}，工作区未确认完成。`,
            steps,
          };
        }
        continue;
      }
      if (
        !context.allowGeneration
        && isVideoCreationRequest(normalizedPrompt)
        && !explicitlyRequestsPromptOnly(normalizedPrompt)
        && !hasSuccessfulStoryboardVideoPromptWrite(steps)
      ) {
        responseRepairAttempts += 1;
        const repairMessage = [
          '用户明确要求制作视频，但你还没有把视频提示词写入工作区分镜；聊天里的提示词不算完成。',
          '现在必须调用 create_storyboard 创建一个新分镜，并确保镜头的 videoPrompt 字段填写完整；只有用户明确指定要修改某个已有镜头时，才调用 update_storyboard 并在 patch.videoPrompt 中填写完整提示词。',
          '不要调用真实图片或视频生成工具，也不要只回复提示词。',
        ].join('\n');
        if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
          return {
            runId,
            agentId: CREATIVE_AGENT.value,
            ok: false,
            message: '这次没有把视频提示词写入工作区分镜，工作区没有完成修改。',
            steps,
          };
        }
        messages.push(
          createModelMessage('assistant', trimText(rawDecision, 20000)),
          createModelMessage('user', repairMessage),
        );
        messages = compactAgentMessages(messages);
        emit(createUserEvent('step', {
          step,
          tool: 'agent',
          summary: '视频提示词还没有写入分镜，正在继续保存',
          status: 'retrying',
        }));
        continue;
      }
      const message = disclosePromptOnlyVideoResult(
        sanitizeAgentDisplayText(decision.message, 'Agent 没有返回有效的完成说明'),
        normalizedPrompt,
        context,
      );
      if (!message) {
        responseRepairAttempts += 1;
        messages.push(
          createModelMessage('assistant', trimText(rawDecision, 20000)),
          createModelMessage('user', buildAgentResponseRepairMessage(new Error('普通文本回复不能为空'))),
        );
        messages = compactAgentMessages(messages);
        if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
          return {
            runId,
            agentId: CREATIVE_AGENT.value,
            ok: false,
            message: `Agent 连续 ${MAX_AGENT_RESPONSE_REPAIRS} 次返回空的完成说明`,
            steps,
          };
        }
        continue;
      }
      let finalMessage = message;
      // 模型已经在回复里说明了失败原因时，不再追加内部错误串。
      if (lastToolFailure && !isToolFailureAcknowledged(finalMessage, lastToolFailure)) {
        finalMessage = [
          finalMessage,
          `补充说明：${getToolDisplayName(lastToolFailure.tool)}这一步没有成功——${lastToolFailure.message}`,
        ].join('\n\n');
      }
      if (
        steps.length > 0
        && claimsSuccessfulDeletion(finalMessage)
        && !steps.some(step => step?.result?.ok && step.result.type === 'delete_request')
      ) {
        return {
          runId,
          agentId: CREATIVE_AGENT.value,
          ok: false,
          message: 'Agent 没有执行删除工具，工作区没有发生变化。',
          steps,
        };
      }
      // 声称要建分镜却没真正调工具：不能把承诺当完成，逼它重新执行。
      if (
        claimsStoryboardCreation(finalMessage)
        && !steps.some(step => step?.tool === 'create_storyboard')
        && responseRepairAttempts < MAX_AGENT_RESPONSE_REPAIRS
      ) {
        responseRepairAttempts += 1;
        messages.push(
          createModelMessage('assistant', trimText(rawDecision, 20000)),
          createModelMessage('user', [
            '你刚才只说了要创建分镜，但没有真正调用 create_storyboard 工具，用户的工作区没有任何变化。',
            '现在立即调用 create_storyboard，把完整故事拆成镜头；brief 必须包含用户原始故事全文，不要用摘要代替。',
          ].join('\n')),
        );
        messages = compactAgentMessages(messages);
        emit(createUserEvent('step', {
          step,
          tool: 'agent',
          summary: '分镜还没有真正创建，正在重新执行',
          status: 'retrying',
        }));
        continue;
      }
      responseRepairAttempts = 0;
      record('model_response', {
        contentPreview: trimText(finalMessage, 4000),
        contentLength: String(rawDecision || '').length,
      }, step, 'public');
      if (lastToolFailure) {
        // A final response that acknowledges a failed tool is not a terminal
        // success. Keep the post-tool checkpoint resumable so Continue can ask
        // the model for a real correction instead of replaying the failure.
        checkpoint('after_tool_result', step, {
          terminal: false,
          terminalMessage: finalMessage,
          pendingToolCall: null,
        });
      } else {
        checkpoint('completed', step, {
          terminal: true,
          terminalMessage: finalMessage,
        });
      }
      emit(createUserEvent('text', {
        text: finalMessage,
        textKind: 'assistant_text',
        status: 'completed',
      }));
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: !lastToolFailure,
        message: finalMessage,
        messageKind: 'assistant_text',
        steps,
      };
    }

    if (!TOOL_NAMES.has(decision.tool)) {
      responseRepairAttempts += 1;
      messages.push(
        createModelMessage('assistant', trimText(rawDecision, 20000)),
        createModelMessage('user', buildAgentResponseRepairMessage(new Error(
            'tool_call XML 中的工具名不存在。',
          ))),
      );
      messages = compactAgentMessages(messages);
      emit(createUserEvent('step', {
        step,
        tool: 'agent',
        summary: '工具名称不受支持，正在自动修正后重试',
        status: 'retrying',
      }));
      if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
        return {
          runId,
          agentId: CREATIVE_AGENT.value,
          ok: false,
          message: sanitizeVideoProviderMessage(`Agent 连续 ${MAX_AGENT_RESPONSE_REPAIRS} 次返回无法执行的工具调用`),
          steps,
        };
      }
      continue;
    }
    responseRepairAttempts = 0;

    if (!availableAgentToolNames.has(decision.tool)) {
      responseRepairAttempts += 1;
      const unavailableMessage = !context.allowGeneration
        && GENERATION_AGENT_TOOLS.has(decision.tool)
        ? '本轮未开启生成权限，create_image 和 create_video 没有提供给你，也禁止调用视频生成接口。用户明确要求制作视频时，必须改用 create_storyboard 把提示词写入新分镜；只有用户明确指定已有镜头时才用 update_storyboard 写入其 videoPrompt。不能只在聊天里输出提示词，也不要要求用户打开权限。'
        : `工具「${decision.tool}」不在本轮可用工具列表中，请改用可用工具或直接用普通文字回答。`;
      messages.push(
        createModelMessage('assistant', trimText(rawDecision, 20000)),
        createModelMessage('user', unavailableMessage),
      );
      messages = compactAgentMessages(messages);
      emit(createUserEvent('step', {
        step,
        tool: 'agent',
        summary: '当前权限下不能调用这个工具，正在改为提示词模式',
        status: 'retrying',
      }));
      if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
        return {
          runId,
          agentId: CREATIVE_AGENT.value,
          ok: false,
          message: '当前未开启生成权限，已停止调用生成工具；请直接编写分镜提示词。',
          steps,
        };
      }
      continue;
    }

    if (isReadOnlyAgentRequest(normalizedPrompt) && !READ_ONLY_AGENT_TOOLS.has(decision.tool)) {
      responseRepairAttempts += 1;
      messages.push(
        createModelMessage('assistant', trimText(rawDecision, 20000)),
        createModelMessage('user', [
          '本轮用户明确要求只分析，不修改工作区，也不提交任何生成任务。',
          '禁止调用写入、删除或生成工具。现在直接用普通文字回答用户的分析请求，不要输出 tool_call。',
        ].join('\n')),
      );
      messages = compactAgentMessages(messages);
      emit(createUserEvent('step', {
        step,
        tool: 'agent',
        summary: '已按要求保持只分析，不修改工作区',
        status: 'retrying',
      }));
      if (responseRepairAttempts >= MAX_AGENT_RESPONSE_REPAIRS) {
        return {
          runId,
          agentId: CREATIVE_AGENT.value,
          ok: false,
          message: '本轮请求要求只分析，但 Agent 多次尝试修改工作区。',
          steps,
        };
      }
      continue;
    }

    const input = normalizeAgentToolArguments(decision.tool, decision.arguments);
    const summary = sanitizeAgentDisplayText(
      trimText(decision.summary, 120),
      `正在执行工具「${decision.tool}」`,
    );
    const callId = String(decision.callId || `${runId}:tool:${step}`);
    record('tool_call', {
      tool: decision.tool,
      callId,
      arguments: input,
      summary,
    }, step);
    recordArtifact?.({
      type: 'tool_call',
      step,
      payload: {
        tool: decision.tool,
        callId,
        arguments: input,
        summary,
      },
    });
    emit(createUserEvent('step', {
      step,
      tool: decision.tool,
      callId,
      summary,
      status: 'running',
    }));
    const toolStartedAt = Date.now();
    checkpoint('before_tool_execute', step, {
      pendingToolCall: {
        tool: decision.tool,
        callId,
        arguments: input,
        summary,
      },
    });
    recordArtifact?.({
      type: 'workspace_snapshot',
      step,
      payload: {
        phase: 'before_tool_execute',
        tool: decision.tool,
        callId,
        state: buildWorkspaceReplaySnapshot(context),
      },
    });
    let result;
    try {
      throwIfAgentAborted(signal);
      result = await executeTool({
        tool: decision.tool,
        args: input,
        context,
        user,
        request,
        deps,
        signal,
      });
    } catch (error) {
      if (isAgentCancelled(error, signal)) throw error;
      result = getToolError(error);
    }
    context = applyAgentToolResultToContext(context, decision.tool, result);
    record('tool_result', {
      tool: decision.tool,
      callId,
      resultSummary: {
        type: result?.type || '',
        ok: result?.ok !== false,
        message: trimText(result?.message || result?.error, 1000),
      },
      status: result?.ok === false ? 'failed' : 'completed',
      durationMs: Date.now() - toolStartedAt,
    }, step);
    recordArtifact?.({
      type: 'tool_result',
      step,
      payload: {
        tool: decision.tool,
        callId,
        result,
        status: result?.ok === false ? 'failed' : 'completed',
        durationMs: Date.now() - toolStartedAt,
      },
    });
    recordArtifact?.({
      type: 'workspace_snapshot',
      step,
      payload: {
        phase: 'after_tool_result',
        tool: decision.tool,
        callId,
        status: result?.ok === false ? 'failed' : 'completed',
        state: buildWorkspaceReplaySnapshot(context),
      },
    });

    const event = {
      visibility: AGENT_VISIBILITY.MODEL,
      step,
      tool: decision.tool,
      callId,
      input,
      summary,
      result,
      status: result?.ok === false ? 'failed' : 'completed',
    };
    steps.push(event);
    const resultOk = result?.ok !== false;
    const resultMessage = sanitizeAgentDisplayText(
      result?.message || result?.error,
      resultOk ? '' : '工具执行失败，请继续尝试修正参数或换一个可行方案。',
    );
    emit(createUserEvent('step', {
      step,
      tool: decision.tool,
      callId,
      summary,
      status: resultOk ? 'completed' : 'failed',
      message: resultMessage,
      ...(result?.type === 'file_write' ? { result } : {}),
    }));
    if (!resultOk) {
      const failureCount = (toolFailureCounts.get(decision.tool) || 0) + 1;
      toolFailureCounts.set(decision.tool, failureCount);
      lastToolFailure = {
        tool: decision.tool,
        message: resultMessage,
        count: failureCount,
      };
    } else {
      toolFailureCounts.delete(decision.tool);
      if (lastToolFailure?.tool === decision.tool) lastToolFailure = null;
    }
    if (resultOk && result.type === 'video_job') {
      const message = sanitizeAgentDisplayText(result.message, '视频任务已提交。');
      checkpoint('completed', step, {
        terminal: true,
        resultType: result.type,
        terminalMessage: message,
      });
      emit(createUserEvent('text', {
        text: message,
        textKind: 'assistant_text',
        status: 'completed',
      }));
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: true,
        message,
        steps,
      };
    }
    if (resultOk && result.type === 'image_job') {
      const message = sanitizeAgentDisplayText(result.message, '图片生成任务已提交。');
      checkpoint('completed', step, {
        terminal: true,
        resultType: result.type,
        terminalMessage: message,
      });
      emit(createUserEvent('text', {
        text: message,
        textKind: 'assistant_text',
        status: 'completed',
      }));
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: true,
        message,
        steps,
      };
    }
    if (resultOk && result.type === 'storyboard' && decision.tool === 'create_storyboard') {
      const storyboard = result.storyboard || {};
      const shotCount = Array.isArray(storyboard.shots) ? storyboard.shots.length : 0;
      const videoPromptCount = Array.isArray(storyboard.shots)
        ? storyboard.shots.filter(shot => trimText(shot?.videoPrompt, 20000)).length
        : 0;
      const referenceAssetCount = Array.isArray(storyboard.referenceAssets)
        ? storyboard.referenceAssets.length
        : 0;
      const title = trimText(storyboard.title || '未命名分镜', 120);
      const qualityPassed = storyboard.quality
        && storyboard.quality.scenesContinuous
        && storyboard.quality.shotsComplete
        && storyboard.quality.generationPromptsComplete
        && storyboard.quality.styleInjectedIntoPrompts
        && storyboard.quality.assetsHavePrompts
        && storyboard.quality.assetsHaveNegativePrompts
        && storyboard.quality.referencesClosed;
      const message = context.allowGeneration
        ? [
            `已整理分镜「${title}」：${shotCount} 个镜头、${referenceAssetCount} 个关联参考资产。`,
            qualityPassed ? '结构质检已通过：编号、字段、参考资产提示词和引用关系均已闭合。' : '',
            '参考图会进入当前分镜的待生成队列；先生成对应参考图，再生成引用这些参考图的镜头画面。',
          ].filter(Boolean).join('\n\n')
        : [
            `已将视频分镜「${title}」写入工作区：${shotCount} 个镜头，${videoPromptCount} 个镜头已填写视频提示词。`,
            '本轮没有提交真实视频生成任务，也没有生成视频文件。',
          ].join('\n\n');
      checkpoint('completed', step, {
        terminal: true,
        resultType: result.type,
        terminalMessage: message,
      });
      emit(createUserEvent('text', {
        text: message,
        textKind: 'assistant_text',
        status: 'completed',
      }));
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: true,
        message,
        steps,
      };
    }
    messages.push(
      createModelMessage('assistant', rawDecision),
      createModelMessage('user', buildToolResultMessage(decision.tool, result), {
        kind: 'tool_result',
        tool: decision.tool,
      }),
    );
    messages = compactAgentMessages(messages);
    checkpoint('after_tool_result', step, {
      pendingToolCall: null,
    });

    if (shouldStopAfterToolFailure(decision.tool, resultOk)) {
      const message = `视频生成没有成功，已停止本轮，不会自动再次提交。原因：${resultMessage}`;
      emit(createUserEvent('text', {
        text: message,
        textKind: 'assistant_text',
        status: 'failed',
      }));
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: false,
        message,
        steps,
      };
    }

    const actionSignature = canonicalizeAgentToolCall(decision.tool, input);
    if (actionSignature === lastActionSignature) {
      repeatedActionCount += 1;
    } else {
      lastActionSignature = actionSignature;
      repeatedActionCount = 1;
    }
    if (repeatedActionCount === 2) {
      const reminder = buildRepeatedToolReminder(decision.tool, input, repeatedActionCount);
      record('guard_triggered', {
        guard: 'repeat-tool-reminder',
        tool: decision.tool,
        count: repeatedActionCount,
      }, step);
      messages.push(createModelMessage('user', reminder, {
        kind: 'guard',
        guard: 'repeat-tool-reminder',
      }));
      messages = compactAgentMessages(messages);
      emit(createUserEvent('step', {
        step,
        tool: decision.tool,
        summary: '检测到相同操作重复执行，正在提醒 Agent 换方案',
        status: 'retrying',
      }));
    }
    if (repeatedActionCount >= 3) {
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: false,
        message: sanitizeAgentDisplayText(
          `检测到连续重复的「${getToolDisplayName(decision.tool)}」操作，已停止这次执行。最后一次真实错误：${result.error || result.message || '操作结果没有变化'}`,
        ),
        steps,
      };
    }
    if (!resultOk && toolFailureCounts.get(decision.tool) >= MAX_TOOL_FAILURE_RETRIES) {
      return {
        runId,
        agentId: CREATIVE_AGENT.value,
        ok: false,
        message: `${getToolDisplayName(decision.tool)}连续 ${MAX_TOOL_FAILURE_RETRIES} 次没有成功，已停止自动重试：${lastToolFailure.message}`,
        steps,
      };
    }
  }

  return {
    runId,
    agentId: CREATIVE_AGENT.value,
    ok: false,
    message: `Agent 达到 ${totalSteps} 轮后仍未完成任务，已停止继续调用工具。`,
    steps,
  };
}

export async function runCreativeAgent(options = {}) {
  const runId = randomUUID();
  const rawContext = options.context && typeof options.context === 'object'
    ? options.context
    : {};
  const userId = String(options.user?.id || '').trim();
  const conversationId = String(rawContext.conversationId || '').trim();
  if (!userId) throw new Error('Authentication required');

  beginAgentRun({
    id: runId,
    userId,
    agentId: options.agentId || CREATIVE_AGENT.value,
    conversationId,
    title: options.title,
    prompt: options.prompt,
    metadata: {
      taskId: String(rawContext.taskId || '').trim(),
      imageModel: String(rawContext.imageModel || '').trim(),
      videoModel: String(rawContext.videoModel || '').trim(),
      allowGeneration: rawContext.allowGeneration === true,
      ...(options.resumeFromRunId
        ? { resumedFromRunId: String(options.resumeFromRunId).trim() }
        : {}),
    },
  });
  options.onRunId?.(runId);

  const publicEventTypes = new Set([
    'run_started',
    'user_message',
    'step_started',
    'model_response',
    'tool_result',
    'run_completed',
    'run_failed',
    'run_cancelled',
  ]);
  const recordEvent = (type, payload, turn = null, step = null, visibility = null) => {
    appendAgentRunEvent({
      runId,
      type,
      payload,
      turn,
      step,
      visibility: visibility || (publicEventTypes.has(type) ? 'public' : 'internal'),
    });
  };

  const recordArtifact = ({
    type,
    payload,
    turn = null,
    step = null,
    chunkIndex = null,
  }) => appendAgentRunArtifact({
    runId,
    type,
    payload,
    turn,
    step,
    chunkIndex,
  });

  const recordCheckpoint = ({
    phase,
    step = null,
    state = {},
  }) => saveAgentRunCheckpoint({
    runId,
    phase,
    step,
    state,
  });

  const finalize = (status, result = null, error = null) => {
    const errorCode = error?.code || error?.name || (
      status === 'failed' ? 'AGENT_RESULT_FAILED' : ''
    );
    const errorMessage = error
      ? sanitizeCreativeAgentError(error.message || error)
      : status === 'failed'
        ? sanitizeCreativeAgentError(result?.message || 'Agent run failed')
        : '';
    recordEvent(status === 'completed' ? 'run_completed' : `run_${status}`, {
      ok: result?.ok === true,
      message: result?.message || '',
      stepCount: Array.isArray(result?.steps) ? result.steps.length : 0,
      ...error ? { error: errorMessage } : {},
    });
    if (result) {
      recordArtifact({
        type: 'run_result',
        payload: result,
      });
    }
    finishAgentRun({
      runId,
      status,
      errorCode,
      errorMessage,
    });
  };

  try {
    recordEvent('run_started', {
      prompt: trimText(options.prompt, 50000),
      historyCount: Array.isArray(options.history) ? options.history.length : 0,
      ...(options.resumeFromRunId
        ? { resumedFromRunId: String(options.resumeFromRunId).trim() }
        : {}),
    });
    if (!options.resumeState) {
      recordEvent('user_message', {
        content: trimText(options.prompt, 50000),
      });
    } else {
      recordEvent('resume_requested', {
        sourceRunId: String(options.resumeFromRunId || '').trim(),
        sourceCheckpointPhase: String(options.resumeState.phase || '').trim(),
        sourceCheckpointSeq: Number(options.resumeState.seq || 0),
      });
    }
    const result = await runCreativeAgentLoop({
      ...options,
      runId,
      recordEvent,
      recordArtifact,
      recordCheckpoint,
      resumeState: options.resumeState,
    });
    finalize(result.ok ? 'completed' : 'failed', result);
    return result;
  } catch (error) {
    const cancelled = isAgentCancelled(error, options.signal);
    try {
      finalize(cancelled ? 'cancelled' : 'failed', null, error);
    } catch (finalizeError) {
      throw new AggregateError(
        [error, finalizeError],
        'Agent run failed while recording its terminal state',
      );
    }
    throw error;
  }
}
