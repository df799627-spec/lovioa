import { useEffect, useRef, useState } from 'react';
import { Brain, ChevronDown } from 'lucide-react';

export interface ReasoningRowProps {
  text: string;
  running?: boolean;
  partial?: boolean;
  testId?: string;
}

function firstLine(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? '';
  return line.trim() || text.trim();
}

function latestLine(text: string): string {
  const visible = text.trimEnd();
  const index = visible.lastIndexOf('\n');
  return (index < 0 ? visible : visible.slice(index + 1)).trim();
}

/**
 * dsh ReasoningRow clone. It is intentionally a leaf component: the stream
 * adapter decides when reasoning exists and never invents a placeholder row.
 */
export default function ReasoningRow({
  text,
  running = false,
  partial = false,
  testId,
}: ReasoningRowProps) {
  const [expanded, setExpanded] = useState(false);
  const summaryRef = useRef<HTMLSpanElement>(null);
  const summary = running ? latestLine(text) : firstLine(text);
  const expandable = Boolean(text.trim());
  const open = expanded && expandable;

  useEffect(() => {
    const element = summaryRef.current;
    if (!element) return undefined;
    const frame = window.requestAnimationFrame(() => {
      element.scrollLeft = running ? element.scrollWidth - element.clientWidth : 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [running, summary]);

  if (!expandable) return null;

  return (
    <div
      className="home-chat-reasoning-row"
      data-state={running ? 'running' : partial ? 'partial' : 'done'}
      data-partial={partial || undefined}
      data-testid={testId}
    >
      {running && (
        <span className="home-chat-tool-visually-hidden">thinking</span>
      )}
      <div
        className="home-chat-reasoning-row-header"
        data-disclosure-row
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setExpanded((value) => !value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          setExpanded((value) => !value);
        }}
      >
        <span className="home-chat-reasoning-row-leading" aria-hidden="true">
          {open ? <ChevronDown size={14} strokeWidth={1.75} /> : <Brain size={14} strokeWidth={1.75} />}
        </span>
        <span className="home-chat-reasoning-row-title">Think</span>
        <span className="home-chat-reasoning-row-separator" aria-hidden="true" />
        <span
          ref={summaryRef}
          className="home-chat-reasoning-row-summary"
          data-follow-end={running || undefined}
        >
          {summary}
        </span>
      </div>
      {open && (
        <div className="home-chat-reasoning-row-body">
          {text}
        </div>
      )}
    </div>
  );
}
