import { useEffect, useRef, useState } from 'react';
import type { ChatTimelineItem } from '../../types';
import MarkdownContent from '../chat/MarkdownContent';
import RichCardRenderer, { type CardType, type RichCardPayload } from '../chat/cards/RichCardRenderer';
import { dispatchCardAction } from '../chat/cardActions/dispatch';
import { useCardStore, type CardState } from '../../store/useCardStore';
import { useProjectStore } from '../../store/useProjectStore';
import { sanitizeAssistantDisplayText, sanitizeChatDisplayText } from '../../lib/chatDisplay';
import type { ChatSendOptions } from '../../store/chatStore';
import ToolStreamRow from '../chat/ToolStreamRow';
import { hasRenderableRichCard } from '../../lib/richCardValidation';
import { isToolDiagnosticsEnabled } from '../../lib/developerMode';

const BOT_ICON = (
  <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] fill-current shrink-0">
    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
  </svg>
);

interface ChatMessageItemProps {
  item: ChatTimelineItem;
  streaming?: boolean;
  onRegenerate?: (item: ChatTimelineItem) => void;
  projectId?: string;
  sessionId?: string;
  send?: (projectId: string, content: string, options?: ChatSendOptions) => Promise<boolean>;
}

type ContentSegment =
  | { kind: 'text'; content: string }
  | { kind: 'card'; card: RichCardPayload; index: number };

const CARD_TYPES: readonly CardType[] = [
  'link',
  'script',
  'storyboard_table',
  'image_gallery',
  'tool_progress',
  'video_preview',
  'progress',
  'confirm',
  'voiceover',
  'character_manager',
  'scene_manager',
  'export_result',
  'template_selector',
  'requirement',
  'task',
  'error',
  'skill_design',
  'skill_editor',
  'skill_categories',
  'prompt_defaults',
  'skill_created',
  'skill_preview',
  'style_manager',
  'item_manager',
  'artifact',
  'setting_options',
];

function isCardType(value: string): value is CardType {
  return CARD_TYPES.includes(value as CardType);
}

function normalizeCardStatus(value: unknown): CardState['status'] {
  switch (value) {
    case 'generating':
    case 'ready':
    case 'confirmed':
    case 'rejected':
    case 'error':
      return value;
    default:
      return 'ready';
  }
}

function parseCardPayload(value: unknown): RichCardPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const type = String(record.type ?? record.card_type ?? '').trim();
  const data = record.data ?? record.card_data;
  if (!type || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!hasRenderableRichCard(type, data)) return null;
  return {
    type: type as RichCardPayload['type'],
    data,
  } as RichCardPayload;
}

function sanitizeTextSegment(text: string, assistantSurface = false): string {
  return assistantSurface
    ? sanitizeAssistantDisplayText(text)
    : sanitizeChatDisplayText(text);
}

function parseCardSegments(
  content: string,
  fallbackCard?: RichCardPayload,
  assistantSurface = false,
): ContentSegment[] {
  const segments: ContentSegment[] = [];
  const markerPattern = /<!--CARD([\s\S]*?)-->/g;
  let lastIndex = 0;
  let cardIndex = 0;

  for (const match of content.matchAll(markerPattern)) {
    const markerIndex = match.index ?? 0;
    const textBefore = content.slice(lastIndex, markerIndex);
    if (textBefore.trim()) {
      const safeText = sanitizeTextSegment(textBefore, assistantSurface);
      if (safeText) segments.push({ kind: 'text', content: safeText });
    }

    try {
      const parsed = parseCardPayload(JSON.parse(match[1]));
      if (parsed) {
        segments.push({ kind: 'card', card: parsed, index: cardIndex++ });
      }
    } catch {
      // Protocol markers are never user-facing, even when malformed.
    }
    lastIndex = markerIndex + match[0].length;
  }

  const textAfter = content.slice(lastIndex).trim();
  if (textAfter) {
    try {
      const parsed = parseCardPayload(JSON.parse(textAfter));
      if (parsed) {
        segments.push({ kind: 'card', card: parsed, index: cardIndex++ });
      } else {
        const safeText = sanitizeTextSegment(textAfter, assistantSurface);
        if (safeText) segments.push({ kind: 'text', content: safeText });
      }
    } catch {
      const safeText = sanitizeTextSegment(textAfter, assistantSurface);
      if (safeText) segments.push({ kind: 'text', content: safeText });
    }
  }

  if (
    segments.length === 0
    && fallbackCard
    && hasRenderableRichCard(fallbackCard.type, fallbackCard.data)
  ) {
    segments.push({ kind: 'card', card: fallbackCard, index: cardIndex });
  } else if (
    fallbackCard
    && hasRenderableRichCard(fallbackCard.type, fallbackCard.data)
    && !segments.some((segment) => segment.kind === 'card')
  ) {
    segments.push({ kind: 'card', card: fallbackCard, index: cardIndex });
  }

  return segments;
}

function CardContent({
  item,
  content,
  projectId,
  sessionId,
  send,
  className,
}: {
  item: ChatTimelineItem;
  content: string;
  projectId?: string;
  sessionId?: string;
  send?: (projectId: string, content: string, options?: ChatSendOptions) => Promise<boolean>;
  className?: string;
}) {
  const fallbackCard = item.kind === 'tool_result' && item.cardType && item.cardData
    ? {
        type: item.cardType as RichCardPayload['type'],
        data: item.cardData,
      } as RichCardPayload
    : undefined;
  const assistantSurface = item.kind === 'message' && item.role === 'assistant';
  const segments = parseCardSegments(content, fallbackCard, assistantSurface);
  const hydratedCardIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const segment of segments) {
      if (segment.kind !== 'card') continue;
      const cardType = segment.card.type;
      if (!isCardType(cardType)) continue;
      const cardId = `${item.id}_card_${segment.index}`;
      if (hydratedCardIdsRef.current.has(cardId)) continue;
      hydratedCardIdsRef.current.add(cardId);

      // History replay can render the same card several times before the
      // external store settles. Defer the first write and never overwrite an
      // existing card, otherwise a fresh parsed payload can cause an update
      // loop and discard a confirmed card state.
      queueMicrotask(() => {
        const cardStore = useCardStore.getState();
        const existingCard = cardStore.getCard(cardId);
        if (existingCard) {
          if (sessionId && !existingCard.sessionId) {
            cardStore.setCard(cardId, { sessionId });
          }
          return;
        }
        cardStore.setCard(cardId, {
          id: cardId,
          messageId: item.id,
          sessionId,
          projectId: projectId ?? '',
          type: cardType,
          status: normalizeCardStatus((segment.card.data as Record<string, unknown>).status),
          data: segment.card.data,
        });
      });
    }
  }, [content, item.id, projectId, sessionId, item.kind, item.kind === 'tool_result' ? item.cardType : undefined, item.kind === 'tool_result' ? item.cardData : undefined]);

  const renderCardAction = (cardId: string, payload: RichCardPayload) => (
    <RichCardRenderer
      cardId={cardId}
      payload={payload}
      onAction={(action, cardPayload, meta) => {
        const projectStore = useProjectStore.getState();
        const cardStore = useCardStore.getState();
        const resolvedProjectId = projectId || projectStore.project?.id || '';
        if (!resolvedProjectId) return;
        void dispatchCardAction(action, cardPayload as RichCardPayload, meta, {
          projectId: resolvedProjectId,
          sessionId,
          cardId,
          timelineItemId: item.id,
          cardState: {
            getCard: (id) => cardStore.getCard(id),
            setCardStatus: (id, status) => cardStore.setCardStatus(id, status),
            updateCardData: (id, data) => cardStore.updateCardData(id, data),
            removeCard: (id) => cardStore.removeCard(id),
          },
          projectStore,
          send: (text, options) => {
            if (send) void send(resolvedProjectId, text, options);
          },
          loadChapters: async () => {
            await projectStore.loadChapters();
          },
          patchCard: (patch, status) => {
            cardStore.updateCardData(cardId, patch);
            if (status) cardStore.setCardStatus(cardId, status);
          },
        });
      }}
    />
  );

  return (
    <div className={className}>
      {segments.map((segment, index) => {
        if (segment.kind === 'text') {
          return (
            <MarkdownContent
              key={`text-${index}`}
              className="mb-2 last:mb-0"
              projectId={projectId}
              sessionId={sessionId}
              messageId={item.id}
            >
              {segment.content}
            </MarkdownContent>
          );
        }
        const cardId = `${item.id}_card_${segment.index}`;
        return <div key={cardId} className="mb-3 last:mb-0">{renderCardAction(cardId, segment.card)}</div>;
      })}
    </div>
  );
}

export default function ChatMessageItem({ item, streaming, onRegenerate, projectId, sessionId, send }: ChatMessageItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [showCopied, setShowCopied] = useState(false);

  const isStreaming = streaming && item.kind === 'message' && item.role === 'assistant';
  const isUser = item.kind === 'message' && item.role === 'user';
  const isAssistant = item.kind === 'message' && item.role === 'assistant';

  if (item.visibility === 'internal' && item.kind === 'message') return null;

  const renderedContent = item.kind === 'message' || item.kind === 'tool_result'
    ? (
      <CardContent
        item={item}
        content={item.content}
        projectId={projectId}
        sessionId={sessionId}
        send={send}
      />
    )
    : null;

  const handleCopy = () => {
    if (item.kind !== 'message' || !item.content) return;
    navigator.clipboard.writeText(item.content).then(() => {
      setShowCopied(true);
      setTimeout(() => setShowCopied(false), 1500);
    });
  };

  const handleEdit = () => {
    if (item.kind !== 'message') return;
    setEditText(item.content);
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    // 编辑保存功能——当前无后端 API 支持，先存本地状态
    // 实际使用时需要调用 chatStore 的编辑方法
    setIsEditing(false);
  };

  if (isUser) {
    return (
      <div className="home-chat-message-user">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--spacing-2)' }}>
          <div style={{ flex: 1 }}>{item.content}</div>
          {!isStreaming && (
            <div
              className="chat-actions"
              style={{ display: 'flex', gap: 'var(--spacing-1)', opacity: 0, transition: 'opacity 0.2s', flexShrink: 0 }}
              onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
              onMouseLeave={(e) => { e.currentTarget.style.opacity = '0'; }}
            >
              <ActionButton label="✏️" onClick={handleEdit} title="编辑" />
              <ActionButton label="📋" onClick={handleCopy} title="复制" />
            </div>
          )}
        </div>
        {isEditing && (
          <div style={{ marginTop: 'var(--spacing-2)' }}>
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              style={{
                width: '100%',
                background: 'var(--color-accent-muted)',
                border: '1px solid var(--color-border-default)',
                borderRadius: 'var(--r-md)',
                padding: 'var(--spacing-2) var(--spacing-3)',
                fontSize: 'var(--text-base)',
                color: 'var(--color-text-primary)',
                outline: 'none',
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginTop: 'var(--spacing-2)' }}>
              <button
                onClick={handleSaveEdit}
                style={{
                  padding: 'var(--spacing-1) var(--spacing-3)',
                  borderRadius: 'var(--r-sm)',
                  border: 'none',
                  background: 'var(--color-accent)',
                  color: 'var(--color-accent-contrast)',
                  fontSize: 'var(--text-xs)',
                  cursor: 'pointer',
                }}
              >
                保存
              </button>
              <button
                onClick={() => setIsEditing(false)}
                style={{
                  padding: 'var(--spacing-1) var(--spacing-3)',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--color-border-default)',
                  background: 'transparent',
                  color: 'var(--color-text-secondary)',
                  fontSize: 'var(--text-xs)',
                  cursor: 'pointer',
                }}
              >
                取消
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (isAssistant) {
    return (
      <div className="home-chat-message-assistant">
        <div className="home-chat-assistant-header">
          {BOT_ICON}
          <span>AI 绘星</span>
        </div>
        <div className="home-chat-assistant-content">
          {renderedContent}
        </div>

        {/* 操作按钮 */}
        {!isStreaming && item.content && (
          <div
            style={{
              display: 'flex',
              gap: 'var(--spacing-2)',
              marginTop: 'var(--spacing-2)',
              opacity: 0,
              transition: 'opacity 0.2s',
            }}
            className="chat-actions"
            onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
            onMouseLeave={(e) => { e.currentTarget.style.opacity = '0'; }}
          >
            <ActionButton label={showCopied ? '已复制' : '复制'} onClick={handleCopy} />
            <ActionButton label="重新生成" onClick={() => onRegenerate?.(item)} />
          </div>
        )}
      </div>
    );
  }

  if (item.kind === 'tool_result') {
    if (!item.cardType && !item.resources?.length) {
      return (
        <div className="home-chat-tool-card home-chat-tool-result-card">
          <ToolStreamRow
            tool={item.tool}
            callId={item.toolCallId}
            detail={item.detail}
            status="done"
            result={item.content}
            summary={item.summary || item.content}
            showDetails={isToolDiagnosticsEnabled()}
          />
        </div>
      );
    }
    return (
      <div className="home-chat-tool-card home-chat-tool-result-card">
        {renderedContent}
      </div>
    );
  }

  if (item.kind === 'tool_call') {
    return (
      <div className="home-chat-tool-card home-chat-tool-call-card">
        <ToolStreamRow
          tool={item.tool}
          callId={item.toolCallId}
          args={item.args}
          detail={item.detail}
          status={item.status === 'error' ? 'error' : item.status === 'done' ? 'done' : 'running'}
          result={item.result}
          summary={item.summary}
          showDetails={isToolDiagnosticsEnabled()}
        />
      </div>
    );
  }

  return null;
}

function ActionButton({ label, onClick, title }: { label: string; onClick: () => void; title?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        padding: '2px var(--spacing-3)',
        borderRadius: 'var(--r-sm)',
        border: '1px solid var(--color-border-default)',
        background: 'transparent',
        color: 'var(--color-text-secondary)',
        fontSize: 'var(--text-xs)',
        cursor: 'pointer',
        transition: '0.2s',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--color-accent-muted)'; e.currentTarget.style.color = 'var(--color-text-primary)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--color-text-secondary)'; }}
    >
      {label}
    </button>
  );
}
