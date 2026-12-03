import { useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  BookOpen,
  Clapperboard,
  Code2,
  Download,
  FileText,
  Globe2,
  Image,
  Layers3,
  ListChecks,
  Map,
  Mic2,
  Pencil,
  Search,
  Save,
  Terminal,
  Users,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { sanitizeChatDisplayText } from '../../lib/chatDisplay';
import { isToolDiagnosticsEnabled } from '../../lib/developerMode';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

export type ToolStreamStatus = 'running' | 'done' | 'error' | 'stopped';

export interface ToolStreamRowProps {
  tool: string;
  callId?: string;
  args?: Record<string, unknown>;
  detail?: Record<string, unknown>;
  status: ToolStreamStatus;
  result?: string;
  error?: string;
  summary?: string;
  selected?: boolean;
  onInspect?: () => void;
  testId?: string;
  subCalls?: readonly ToolStreamSubcall[];
  /** Opt-in developer-only execution details. */
  showDetails?: boolean;
}

export interface ToolStreamSubcall {
  callId: string;
  name: string;
  args?: Record<string, unknown>;
  detail?: Record<string, unknown>;
  status: 'running' | 'completed' | 'error';
  result?: string;
  error?: string;
  subCalls?: readonly ToolStreamSubcall[];
}

type ToolMeta = {
  action: string;
  defaultSubject: string;
  icon: LucideIcon;
};

const TOOL_META: Record<string, ToolMeta> = {
  bash: { action: '执行', defaultSubject: '命令', icon: Terminal },
  pwsh: { action: '执行', defaultSubject: '命令', icon: Terminal },
  read: { action: '读取', defaultSubject: '内容', icon: FileText },
  write: { action: '写入', defaultSubject: '内容', icon: Pencil },
  edit: { action: '修改', defaultSubject: '内容', icon: Pencil },
  write_file: { action: '写入', defaultSubject: '文件', icon: Pencil },
  patch_file: { action: '局部修改', defaultSubject: '文件', icon: Pencil },
  run_code: { action: '运行', defaultSubject: '代码', icon: Code2 },
  search: { action: '搜索', defaultSubject: '内容', icon: Search },
  web_search: { action: '搜索', defaultSubject: '网页', icon: Search },
  web_fetch: { action: '读取', defaultSubject: '网页', icon: Globe2 },
  write_script: { action: '写入', defaultSubject: '剧本', icon: BookOpen },
  plan_storyboard: { action: '规划', defaultSubject: '分镜', icon: Clapperboard },
  update_shot: { action: '更新', defaultSubject: '镜头', icon: Clapperboard },
  fill_shot_prompt: { action: '完善', defaultSubject: '镜头提示词', icon: Clapperboard },
  to_shots: { action: '拆分', defaultSubject: '镜头', icon: Layers3 },
  extract_characters: { action: '提取', defaultSubject: '角色', icon: Users },
  extract_scenes: { action: '提取', defaultSubject: '场景', icon: Map },
  fill_first_frame: { action: '生成', defaultSubject: '首帧', icon: Image },
  fill_last_frame: { action: '生成', defaultSubject: '尾帧', icon: Image },
  generate_image: { action: '生成', defaultSubject: '图片', icon: Image },
  generate_video: { action: '生成', defaultSubject: '视频', icon: Video },
  generate_voiceover: { action: '生成', defaultSubject: '配音', icon: Mic2 },
  generate_tts: { action: '生成', defaultSubject: '语音', icon: Mic2 },
  compose_video: { action: '合成', defaultSubject: '视频', icon: Video },
  edit_video: { action: '编辑', defaultSubject: '视频', icon: Video },
  cut_video: { action: '裁切', defaultSubject: '视频', icon: Video },
  concat_videos: { action: '拼接', defaultSubject: '视频', icon: Video },
  export_project: { action: '导出', defaultSubject: '项目', icon: Download },
  save_project: { action: '保存', defaultSubject: '项目', icon: Save },
  requirement_collection: { action: '收集', defaultSubject: '需求', icon: ListChecks },
  collect_requirement: { action: '收集', defaultSubject: '需求', icon: ListChecks },
  update_story_state: { action: '更新', defaultSubject: '故事状态', icon: BookOpen },
  generate_setting_options: { action: '生成', defaultSubject: '设定选项', icon: ListChecks },
  confirm_setting_selection: { action: '确认', defaultSubject: '设定', icon: ListChecks },
  create_tasks: { action: '创建', defaultSubject: '任务', icon: ListChecks },
  build_resource_card: { action: '生成', defaultSubject: '资源卡', icon: Image },
  build_style_card: { action: '生成', defaultSubject: '风格卡', icon: Image },
  build_character_cards: { action: '生成', defaultSubject: '角色卡', icon: Users },
  query_library: { action: '查询', defaultSubject: '素材库', icon: Search },
  get_generation_guide: { action: '读取', defaultSubject: '生成指南', icon: BookOpen },
  list_assets: { action: '列出', defaultSubject: '素材', icon: Layers3 },
  create_skill: { action: '创建', defaultSubject: 'Skill', icon: StudioAICoreIcon as unknown as LucideIcon },
  analyze_novel_essence: { action: '分析', defaultSubject: '小说', icon: BookOpen },
  convert_novel_to_script: { action: '转换为', defaultSubject: '剧本', icon: FileText },
  delegate_script_task: { action: '委托', defaultSubject: '剧本子 Agent', icon: FileText },
  delegate_novel_to_script_task: { action: '委托', defaultSubject: '小说转剧本子 Agent', icon: FileText },
  delegate_visual_task: { action: '委托', defaultSubject: '视觉生图子 Agent', icon: Image },
  delegate_novel_task: { action: '创作', defaultSubject: '小说', icon: BookOpen },
  handoff_to_novel: { action: '转交', defaultSubject: '小说 Agent', icon: BookOpen },
  handoff_to_comic: { action: '转交', defaultSubject: '漫剧 Agent', icon: Clapperboard },
};

function formatToolTitle(value: string): string {
  const words = value
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'Unknown tool';
  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function stringArg(args: Record<string, unknown> | undefined, keys: string[]): string {
  if (!args) return '';
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function numberArg(args: Record<string, unknown> | undefined, keys: string[], fallback: number): number {
  if (!args) return fallback;
  for (const key of keys) {
    const value = Number(args[key]);
    if (Number.isFinite(value)) return value;
  }
  return fallback;
}

function numberValueArg(args: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!args) return null;
  for (const key of keys) {
    const value = Number(args[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function shortText(value: string, maxLength = 72): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

function chapterRange(args: Record<string, unknown> | undefined): string {
  const start = numberValueArg(args, ['chapter_start', 'chapterStart']);
  const end = numberValueArg(args, ['chapter_end', 'chapterEnd']);
  const count = numberValueArg(args, ['chapter_count', 'chapterCount']);
  if (start !== null && end !== null) {
    return start === end ? `第${start}章` : `第${start}-${end}章`;
  }
  if (start !== null && count !== null) {
    const computedEnd = start + Math.max(1, count) - 1;
    return start === computedEnd ? `第${start}章` : `第${start}-${computedEnd}章`;
  }
  if (start !== null) return `第${start}章`;
  if (count !== null) return `连续${count}章`;
  return '';
}

function toolPurpose(tool: string, args: Record<string, unknown> | undefined): string {
  const path = stringArg(args, ['path', 'file_path', 'filename', 'url']);
  const query = stringArg(args, ['query', 'search_query', 'keyword', 'keywords']);

  switch (tool) {
    case 'bash':
    case 'pwsh': {
      const command = stringArg(args, ['command', 'cmd']);
      return command ? shortText(command, 64) : '';
    }
    case 'read':
    case 'write':
    case 'edit':
    case 'write_file':
    case 'patch_file':
    case 'web_fetch':
      return path ? shortText(path) : '';
    case 'search':
    case 'web_search':
      return query ? `“${shortText(query, 56)}”` : '';
    case 'delegate_novel_task': {
      const task = stringArg(args, ['task']);
      const subject = task === 'detailed_outline' ? '细纲' : task === 'novel' ? '正文' : '小说内容';
      const range = chapterRange(args);
      return range ? `生成${range}${subject}` : `生成下一批${subject}`;
    }
    case 'delegate_script_task':
    case 'delegate_novel_to_script_task':
      return chapterRange(args) ? `处理${chapterRange(args)}` : '';
    case 'generate_image': {
      const count = numberValueArg(args, ['count', 'quantity', 'num_images']);
      return count !== null ? `${count}张图片` : '';
    }
    case 'generate_video':
    case 'compose_video':
    case 'edit_video':
    case 'cut_video':
    case 'concat_videos':
      return path ? shortText(path) : '';
    default:
      return '';
  }
}

function contentSubject(tool: string, args: Record<string, unknown> | undefined): string {
  if (!['read', 'write', 'edit', 'write_file', 'patch_file'].includes(tool)) return '';

  const type = stringArg(args, ['type', 'scope', 'target', 'kind']).toLowerCase();
  const path = stringArg(args, ['path', 'file_path', 'filename']).toLowerCase();
  if (type.includes('novel') || path.endsWith('novel.md') || path.includes('/novel/')) return '小说';
  if (type.includes('script') || path.includes('script')) return '剧本';
  if (type.includes('outline') || path.includes('outline')) return '细纲';
  if (type.includes('library') || path.includes('asset')) return '素材';
  if (type.includes('setting') || path.includes('setting')) return '设定';
  return '';
}

function joinActionSubject(action: string, subject: string): string {
  if (!subject) return action;
  return /^[A-Za-z0-9]/.test(subject) ? `${action} ${subject}` : `${action}${subject}`;
}

function displayTitle(
  meta: ToolMeta,
  tool: string,
  args: Record<string, unknown> | undefined,
  status: ToolStreamStatus,
): string {
  const subject = contentSubject(tool, args) || meta.defaultSubject;
  const action = joinActionSubject(meta.action, subject);
  if (status === 'running') return `正在${action}`;
  if (status === 'error') return `${action}失败`;
  if (status === 'stopped') return `已停止${action}`;
  return `已${action}`;
}

function languageFromPath(path: string): string {
  const extension = path.split(/[./\\]/).pop()?.toLowerCase() ?? '';
  const aliases: Record<string, string> = {
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    json: 'json',
    md: 'markdown',
    py: 'python',
    css: 'css',
    html: 'html',
    yaml: 'yaml',
    yml: 'yaml',
  };
  return aliases[extension] ?? extension;
}

function parseJsonObject(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export type ToolBodyKind = 'terminal' | 'code' | 'read' | 'diff' | 'search' | 'web' | 'generic';

function renderIntentOf(
  args: Record<string, unknown> | undefined,
  detail: Record<string, unknown> | undefined,
): string {
  const candidates = [
    detail?.renderIntent,
    detail?.render_intent,
    detail?.card,
    detail?.cardType,
    detail?.card_type,
    args?.renderIntent,
    args?.render_intent,
    args?.card,
  ];
  return candidates.find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim().toLowerCase() ?? '';
}

export function getToolBodyKind(
  tool: string,
  args: Record<string, unknown> | undefined,
  detail: Record<string, unknown> | undefined,
): ToolBodyKind {
  const intent = renderIntentOf(args, detail);
  if (intent === 'terminal') return 'terminal';
  if (intent === 'code') return 'code';
  if (intent === 'read') return 'read';
  if (intent === 'diff') return 'diff';
  if (intent === 'search') return 'search';
  if (intent === 'web') return 'web';
  if (tool === 'bash' || tool === 'pwsh') return 'terminal';
  if (tool === 'run_code') return 'code';
  if (tool === 'read') return 'read';
  if (tool === 'write' || tool === 'edit') return 'diff';
  if (tool === 'web_search') return 'search';
  if (tool === 'web_fetch') return 'web';
  return 'generic';
}

function diffLines(args: Record<string, unknown> | undefined, result: string): {
  path: string;
  oldText: string;
  newText: string;
} | null {
  const source = args ?? {};
  const oldText = stringArg(source, ['oldText', 'old_text', 'before', 'original']);
  const newText = stringArg(source, ['newText', 'new_text', 'after', 'replacement', 'content']);
  if (!oldText && !newText) {
    const parsed = parseJsonObject(result);
    if (parsed) {
      return diffLines(parsed, '');
    }
    return null;
  }
  return {
    path: stringArg(source, ['path', 'file_path', 'filename']),
    oldText,
    newText,
  };
}

function renderLines(text: string, startLine = 1): ReactNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const visibleLines = lines.length > 1 && lines.at(-1) === '' ? lines.slice(0, -1) : lines;
  return visibleLines.map((line, index) => (
    <div className="home-chat-tool-row-line" key={`${startLine + index}-${line}`}>
      <span className="home-chat-tool-row-line-number" aria-hidden="true">{startLine + index}</span>
      <span className="home-chat-tool-row-line-text">{line || ' '}</span>
    </div>
  ));
}

export function ToolStreamBody({
  kind,
  tool,
  args,
  detail,
  result,
  status,
}: {
  kind: ToolBodyKind;
  tool: string;
  args?: Record<string, unknown>;
  detail?: Record<string, unknown>;
  result: string;
  status: ToolStreamStatus;
}) {
  if (kind === 'terminal') {
    const command = stringArg(args, ['command', 'cmd', 'script']);
    const cwd = stringArg(args, ['cwd', 'workdir', 'working_directory']);
    return (
      <div className="home-chat-tool-row-terminal">
        <div className="home-chat-tool-row-terminal-command">
          <span className="home-chat-tool-row-terminal-prompt">{cwd ? `${cwd} $` : '$'}</span>
          <code>{command || tool}</code>
        </div>
        {result && <pre className="home-chat-tool-row-terminal-output">{result}</pre>}
      </div>
    );
  }

  if (kind === 'code') {
    const code = stringArg(args, ['code', 'source', 'program', 'script']);
    return (
      <div className="home-chat-tool-row-code">
        {code && <pre className="home-chat-tool-row-code-input"><code>{code}</code></pre>}
        {result && <pre className={`home-chat-tool-row-code-output${status === 'error' ? ' is-error' : ''}`}><code>{result}</code></pre>}
      </div>
    );
  }

  if (kind === 'read') {
    const path = stringArg(args, ['path', 'file_path', 'filename']);
    const startLine = numberArg(args, ['start_line', 'line_start', 'from_line'], 1);
    const totalLines = Number(detail?.total_lines ?? detail?.totalLines ?? args?.total_lines);
    return (
      <div className="home-chat-tool-row-read">
        <div className="home-chat-tool-row-read-banner">
          <span>{path || 'file'}</span>
          <span>{languageFromPath(path)}{Number.isFinite(totalLines) && totalLines > 0 ? ` · ${totalLines} lines` : ''}</span>
        </div>
        <div className="home-chat-tool-row-read-content">
          {result ? renderLines(result, startLine) : <span className="home-chat-tool-row-empty">No output</span>}
        </div>
      </div>
    );
  }

  if (kind === 'diff') {
    const diff = diffLines(args, result);
    if (!diff) {
      return <pre className="home-chat-tool-row-specialized-text">{result || stringifyValue(args)}</pre>;
    }
    return (
      <div className="home-chat-tool-row-diff">
        {diff.path && <div className="home-chat-tool-row-diff-path">{diff.path}</div>}
        {diff.oldText && (
          <pre className="home-chat-tool-row-diff-removed"><code>{diff.oldText}</code></pre>
        )}
        {diff.newText && (
          <pre className="home-chat-tool-row-diff-added"><code>{diff.newText}</code></pre>
        )}
      </div>
    );
  }

  if (kind === 'search' || kind === 'web') {
    const parsed = parseJsonObject(result);
    const display = parsed
      ? stringifyValue(parsed)
      : result;
    return (
      <div className={`home-chat-tool-row-search${kind === 'web' ? ' home-chat-tool-row-web' : ''}`}>
        {display ? renderLines(display) : <span className="home-chat-tool-row-empty">No results</span>}
      </div>
    );
  }

  return (
    <div className="home-chat-tool-row-io-card">
      {args && Object.keys(args).length > 0 && (
        <div className="home-chat-tool-row-io">
          <span className="home-chat-tool-row-io-label">IN</span>
          <span className="home-chat-tool-row-io-text">{stringifyValue(args)}</span>
        </div>
      )}
      {args && Object.keys(args).length > 0 && result && <div className="home-chat-tool-row-divider" aria-hidden="true" />}
      {result && (
        <div className={`home-chat-tool-row-io ${status === 'error' ? 'home-chat-tool-row-io--error' : ''}`}>
          <span className="home-chat-tool-row-io-label">OUT</span>
          <span className="home-chat-tool-row-io-text">{result}</span>
        </div>
      )}
    </div>
  );
}

function safeToolSummary(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : sanitizeChatDisplayText(value);
  if (!text) return '';

  // Tool outputs often append a machine payload after a human summary. Keep
  // the disclosure row compact; the structured payload remains inspectable
  // only after the row is expanded.
  const separator = text.search(/\s+\|\s*(?=[\[{])/);
  if (separator >= 0) {
    return text.slice(0, separator).trim().split(/\r?\n/, 1)[0] ?? '';
  }

  return sanitizeChatDisplayText(text).split(/\r?\n/, 1)[0]?.trim() ?? '';
}

function stateLabel(status: ToolStreamStatus): string {
  if (status === 'running') return '进行中';
  if (status === 'error') return '失败';
  if (status === 'stopped') return '已停止';
  return '已完成';
}

function Leading({
  Icon,
  open,
  expandable,
}: {
  Icon: LucideIcon;
  open: boolean;
  expandable: boolean;
}) {
  if (open && expandable) {
    return <span className="home-chat-tool-row-chevron home-chat-tool-row-chevron--open" aria-hidden="true" />;
  }
  return (
    <>
      <span className="home-chat-tool-row-icon-idle">
        <Icon size={14} strokeWidth={1.8} />
      </span>
      {expandable && (
        <span className="home-chat-tool-row-chevron home-chat-tool-row-chevron--hover" aria-hidden="true" />
      )}
    </>
  );
}

/**
 * dsh ToolRow clone:
 * [16px leading] gap6 [title 14/24] gap8 [2px dot] gap8 [summary fill].
 * The whole row is the disclosure target. Expanded content follows the
 * tool's render intent instead of putting every call into the same card.
 */
export default function ToolStreamRow({
  tool,
  callId,
  args,
  detail,
  status,
  result,
  summary,
  selected = false,
  onInspect,
  testId,
  subCalls = [],
  showDetails = isToolDiagnosticsEnabled(),
}: ToolStreamRowProps) {
  const [expanded, setExpanded] = useState(false);
  const normalizedTool = String(
    tool
      || detail?.tool
      || detail?.name
      || detail?.tool_name
      || '',
  ).trim().toLowerCase();
  const meta = TOOL_META[normalizedTool] ?? {
    action: '处理',
    defaultSubject: formatToolTitle(normalizedTool),
    icon: Wrench,
  };
  const Icon = meta.icon;
  // Tool failures stay in the runtime event/log. The assistant owns the
  // user-facing explanation, so do not surface an error payload in the chat.
  const outputText = status === 'error' ? '' : result?.trim() || '';
  const hasArgs = Boolean(args && Object.keys(args).length > 0);
  const explicitSummary = safeToolSummary(summary);
  const generatedPurpose = toolPurpose(normalizedTool, args);
  // On failure, show the actionable reason instead of hiding the row.
  const errorHint = status === 'error'
    ? (typeof detail?.error_hint === 'string' ? detail.error_hint.trim() : '')
    : '';
  const errorReason = status === 'error'
    ? (explicitSummary || errorHint || '执行失败')
    : '';
  const summaryText = status === 'error'
    ? errorReason
    : generatedPurpose
      || (explicitSummary && explicitSummary !== displayTitle(meta, normalizedTool, args, status)
        ? explicitSummary
        : '');
  const kind = getToolBodyKind(normalizedTool, args, detail);
  // Error hints are user-facing recovery guidance, so keep them reachable
  // even when developer diagnostics are off.
  const expandable = (showDetails || Boolean(errorHint))
    && Boolean(hasArgs || outputText || kind !== 'generic' || errorHint);
  const open = expanded && expandable;
  const statusText = stateLabel(status);
  const titleText = displayTitle(meta, normalizedTool, args, status);

  const toggle = () => {
    if (expandable) setExpanded((value) => !value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!expandable || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    toggle();
  };

  return (
    <div
      className="home-chat-tool-row"
      data-state={status}
      data-tool={normalizedTool}
      data-tool-call-id={callId || undefined}
      data-selected={selected || undefined}
      data-expandable={expandable || undefined}
      data-testid={testId}
    >
      <span className="home-chat-tool-visually-hidden">{statusText}</span>
      <div
        className="home-chat-tool-row-header"
        data-disclosure-row
        role={expandable ? 'button' : undefined}
        tabIndex={expandable ? 0 : undefined}
        aria-expanded={expandable ? open : undefined}
        onClick={toggle}
        onKeyDown={handleKeyDown}
      >
        <span className="home-chat-tool-row-leading" aria-hidden="true">
          <Leading Icon={Icon} open={open} expandable={expandable} />
        </span>
        <span className="home-chat-tool-row-title">{titleText}</span>
        {summaryText && (
          <>
            <span className="home-chat-tool-row-separator" aria-hidden="true" />
            <span className="home-chat-tool-row-summary">
              {summaryText}
            </span>
          </>
        )}
      </div>

      {open && (
        <div className="home-chat-tool-row-body">
          {errorHint && (
            <div className="home-chat-tool-row-error-hint" role="note">
              {sanitizeChatDisplayText(errorHint)}
            </div>
          )}
          <ToolStreamBody
            kind={kind}
            tool={normalizedTool}
            args={args}
            detail={detail}
            result={outputText}
            status={status}
          />
          {subCalls.length > 0 && (
            <div className="home-chat-tool-row-subcalls" data-subcalls>
              {subCalls.map((subCall) => (
                <ToolStreamRow
                  key={subCall.callId}
                  tool={subCall.name}
                  callId={subCall.callId}
                  args={subCall.args}
                  detail={subCall.detail}
                  status={subCall.status === 'error'
                    ? 'error'
                    : subCall.status === 'completed'
                      ? 'done'
                      : 'running'}
                  result={subCall.result}
                  error={subCall.error}
                  summary={subCall.error || subCall.result}
                  subCalls={subCall.subCalls}
                  showDetails={showDetails}
                />
              ))}
            </div>
          )}
          {onInspect && (
            <button
              type="button"
              className="home-chat-tool-row-inspect"
              onClick={(event) => {
                event.stopPropagation();
                onInspect();
              }}
            >
              Inspect
            </button>
          )}
        </div>
      )}
    </div>
  );
}
