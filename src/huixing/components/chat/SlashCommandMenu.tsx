import type { LucideIcon } from 'lucide-react';
import { CircleHelp, Eraser, Layers3 } from 'lucide-react';

export interface SlashCommand {
  name: string;
  label: string;
  description: string;
  icon: LucideIcon;
  keywords: string[];
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    name: 'compact',
    label: '压缩上下文',
    description: '总结较早的会话历史，释放上下文空间',
    icon: Layers3,
    keywords: ['context', 'summary', '上下文', '摘要'],
  },
  {
    name: 'clear',
    label: '清空输入',
    description: '清除当前输入框中的草稿内容',
    icon: Eraser,
    keywords: ['reset', 'draft', '清除', '草稿'],
  },
  {
    name: 'help',
    label: '查看快捷操作',
    description: '查看当前可用的斜杠操作',
    icon: CircleHelp,
    keywords: ['commands', '快捷键', '帮助'],
  },
];

export interface SlashTrigger {
  start: number;
  end: number;
  query: string;
}

function isWordCharacter(value: string): boolean {
  return /[\p{L}\p{N}_]/u.test(value);
}

/**
 * Find a slash command token immediately before the caret.
 *
 * Slash commands only open at a token boundary. This prevents URLs and
 * ordinary paths from unexpectedly opening the command menu.
 */
export function getSlashTrigger(value: string, caret: number): SlashTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, value.length));
  let start = safeCaret - 1;
  while (start >= 0 && !/\s/u.test(value.charAt(start))) start -= 1;
  start += 1;

  const token = value.slice(start, safeCaret);
  if (!/^\/[a-z0-9_-]*$/iu.test(token)) return null;
  if (start > 0) {
    const previous = value.charAt(start - 1);
    if (isWordCharacter(previous)) return null;
    if (
      previous === ':'
      && start > 1
      && !/\s/u.test(value.charAt(start - 2))
    ) {
      return null;
    }
  }

  return {
    start,
    end: safeCaret,
    query: token.slice(1).toLowerCase(),
  };
}

interface SlashCommandMenuProps {
  commands: readonly SlashCommand[];
  activeIndex: number;
  onSelect: (command: SlashCommand) => void;
  onHover: (index: number) => void;
  menuRef?: React.RefObject<HTMLDivElement | null>;
}

export default function SlashCommandMenu({
  commands,
  activeIndex,
  onSelect,
  onHover,
  menuRef,
}: SlashCommandMenuProps) {
  if (commands.length === 0) return null;

  return (
    <div
      ref={menuRef}
      className="slash-command-menu"
      role="listbox"
      aria-label="快捷操作"
    >
      <div className="slash-command-menu-header">
        <span>快捷操作</span>
        <span className="slash-command-menu-hint">↑↓ 选择 · Enter 执行</span>
      </div>
      <div className="slash-command-menu-list">
        {commands.map((command, index) => {
          const Icon = command.icon;
          const active = index === activeIndex;
          return (
            <button
              key={command.name}
              type="button"
              role="option"
              aria-selected={active}
              className={`slash-command-option${active ? ' is-active' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                onSelect(command);
              }}
              onMouseEnter={() => onHover(index)}
            >
              <span className="slash-command-option-icon" aria-hidden="true">
                <Icon size={15} strokeWidth={1.8} />
              </span>
              <span className="slash-command-option-copy">
                <span className="slash-command-option-title">
                  <span>/{command.name}</span>
                  <span className="slash-command-option-label">{command.label}</span>
                </span>
                <span className="slash-command-option-description">{command.description}</span>
              </span>
              {active && <span className="slash-command-option-enter">↵</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
