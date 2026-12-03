import { useRef, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import type { OptionGroup } from './RequirementMenu';
import MarkdownContent from '../chat/MarkdownContent';

/* ── Types ─────────────────────────────────────────────────── */

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  options?: OptionGroup[];
  choiceConfirmed?: boolean; // true when this message is a choice_confirmed system prompt
}

export interface RequirementChatProps {
  messages: ChatMessage[];
  streaming?: boolean;
  streamingContent?: string;
  onOptionClick?: (groupIndex: number, value: string) => void;
  onReopenOptions?: (msgIndex: number) => void; // F-10-req: reopen dialog for messages with options
}

/* ── Component ─────────────────────────────────────────────── */

export default function RequirementChat({
  messages,
  streaming = false,
  streamingContent = '',
  onOptionClick,
  onReopenOptions,
}: RequirementChatProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="max-w-2xl mx-auto space-y-5">
        {messages.map((msg, i) => (
          <div key={i}>
            {/* Message bubble */}
            <div
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] rounded-[var(--r-md)] px-4 py-3 text-base leading-relaxed ${
                  msg.role === 'user' ? 'text-[var(--color-accent-contrast)]' : ''
                }`}
                style={
                  msg.role === 'user'
                    ? {
                        background: 'var(--color-accent)',
                        borderBottomRightRadius: 4,
                      }
                    : {
                        backgroundColor: 'var(--color-workspace-bg)',
                        border: '1px solid var(--color-workspace-border)',
                        color: 'var(--color-workspace-secondary)',
                        borderBottomLeftRadius: 4,
                      }
                }
              >
                {msg.role === 'assistant' || msg.role === 'system' ? (
                  <MarkdownContent>{msg.content}</MarkdownContent>
                ) : (
                  msg.content
                )}
              </div>
            </div>

            {/* Inline option buttons from AI messages */}
            {msg.role === 'assistant' &&
              msg.options &&
              msg.options.length > 0 && (
                <div
                  className="mt-3 p-4 rounded-[var(--r-md)]"
                  style={{
                    backgroundColor: 'var(--color-workspace-bg)',
                    border: '1px solid var(--color-workspace-border)',
                  }}
                >
                  {msg.options.map((group, gi) => (
                    <div key={gi} className={gi > 0 ? 'mt-3' : ''}>
                      <p
                        className="text-xs mb-2"
                        style={{
                          color: 'var(--color-brand-sub)',
                        }}
                      >
                        {group.question}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {group.options.map((opt) => {
                          const isSelected = group.selected === opt.value;
                          return (
                            <button
                              key={opt.value}
                              onClick={() =>
                                onOptionClick?.(gi, opt.value)
                              }
                              className="text-xs px-4 py-1.5 rounded-[var(--r-sm)] cursor-pointer transition hover:opacity-80"
                              style={
                                isSelected
                                  ? {
                                      background: 'var(--color-accent)',
                                      color: 'var(--color-accent-contrast)',
                                      border: 'none',
                                    }
                                  : {
                                      backgroundColor: 'var(--color-bg-tertiary)',
                                      border: '1px solid var(--color-border-default)',
                                      color: 'var(--color-text-secondary)',
                                    }
                              }
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

            {/* F-13-choice: Independent system prompt bar for choice_confirmed messages */}
            {msg.choiceConfirmed && msg.content && (
              <div className="mt-2 flex justify-start">
                <div
                  className="text-xs px-3 py-1.5 rounded-[var(--r-full)]"
                  style={{
                    backgroundColor: 'var(--color-choice-muted)',
                    border: '1px solid var(--color-choice-border)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <span style={{ color: 'var(--color-accent)', fontWeight: 500 }}>已选择：</span>
                  {msg.content.slice(0, 100)}
                </div>
              </div>
            )}

            {/* F-10-req: "重新打开" button for messages with stale options */}
            {msg.role === 'assistant' &&
              msg.options &&
              msg.options.length > 0 && (() => {
                const allSelected = msg.options.every((g) => g.selected);
                return !allSelected && onReopenOptions && (
                  <div className="mt-2 flex justify-start">
                    <button
                      onClick={() => onReopenOptions(i)}
                      className="text-xs px-3 py-1 rounded-[var(--r-sm)] cursor-pointer flex items-center gap-1"
                      style={{
                        backgroundColor: 'var(--color-choice-muted)',
                        border: '1px solid var(--color-choice-border)',
                        color: 'var(--color-accent)',
                      }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--color-choice-hover)'; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'var(--color-choice-muted)'; }}
                    >
                      <RefreshCw size={12} /> 重新打开选项
                    </button>
                  </div>
                );
              })()}

          </div>
        ))}

        {/* F-09: TODO — add edit button for sent messages
          // Uncomment when API supports message editing:
          // {msg.role === 'user' && <button onClick={() => setEditingMsg(i)}>编辑</button>}
        */}

        {/* Streaming bubble */}
        {streaming && streamingContent && (
          <div className="flex justify-start">
            <div
              className="max-w-[80%] rounded-[var(--r-md)] px-4 py-3 text-base leading-relaxed"
              style={{
                backgroundColor: 'var(--color-workspace-bg)',
                border: '1px solid var(--color-workspace-border)',
                color: 'var(--color-workspace-secondary)',
                borderBottomLeftRadius: 4,
              }}
            >
              <MarkdownContent>{streamingContent}</MarkdownContent>
              <span
                className="inline-block w-[6px] h-[14px] align-text-bottom ml-0.5 animate-pulse"
                style={{ backgroundColor: 'var(--color-workspace-active)' }}
              />
            </div>
          </div>
        )}

        {/* Typing indicator */}
        {streaming && !streamingContent && (
          <div className="flex justify-start">
            <div
              className="rounded-[var(--r-md)] px-4 py-3"
              style={{
                backgroundColor: 'var(--color-workspace-bg)',
                border: '1px solid var(--color-workspace-border)',
                borderBottomLeftRadius: 4,
              }}
            >
              <div className="flex items-center gap-1.5">
                <div
                  className="w-2 h-2 rounded-[var(--r-full)] animate-bounce"
                  style={{ backgroundColor: 'var(--color-accent)' }}
                />
                <div
                  className="w-2 h-2 rounded-[var(--r-full)] animate-bounce"
                  style={{
                    backgroundColor: 'var(--color-accent-hover)',
                    animationDelay: '0.15s',
                  }}
                />
                <div
                  className="w-2 h-2 rounded-[var(--r-full)] animate-bounce"
                  style={{
                    backgroundColor: 'var(--color-typing-accent)',
                    animationDelay: '0.3s',
                  }}
                />
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
