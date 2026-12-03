import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { useChatStore } from '../../store/chatStore';
import { useProjectStore } from '../../store/useProjectStore';
import { Send, Square, PanelRightOpen, PanelRightClose } from 'lucide-react';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';
import ChatMessageItem from './ChatMessageItem';
import type { ChatToolResultTimelineItem } from '../../types';

interface ChatViewProps {
  onToggleCanvasPreview?: () => void;
  showCanvasPreview?: boolean;
}

export default function ChatView({ onToggleCanvasPreview, showCanvasPreview }: ChatViewProps) {
  const {
    timeline,
    isStreaming,
    streamingContent,
    streamingMessageId,
    reconnecting,
    send,
    abort,
    activeSessionId,
  } = useChatStore();
  const project = useProjectStore((s) => s.project);
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isComposingRef = useRef(false);

  // 自动滚动到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [timeline, isStreaming, streamingContent]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || isStreaming) return;
    const started = await send(project?.id || 'default', text);
    if (started) {
      setInput('');
    }
  }, [input, isStreaming, project?.id, send]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey && !isComposingRef.current) {
        e.preventDefault();
        void handleSend();
      }
    },
    [handleSend],
  );

  const resultCallIds = useMemo(
    () => new Set(
      timeline
        .filter((item): item is ChatToolResultTimelineItem => item.kind === 'tool_result' && Boolean(item.toolCallId))
        .map((item) => item.toolCallId as string),
    ),
    [timeline],
  );
  const resultToolsWithoutCallId = useMemo(
    () => new Set(
      timeline
        .filter((item): item is ChatToolResultTimelineItem => item.kind === 'tool_result' && !item.toolCallId)
        .map((item) => item.tool),
    ),
    [timeline],
  );
  const visibleTimeline = useMemo(() => timeline.filter((item) => (
    (item.kind === 'message' && item.visibility !== 'internal')
    || (item.kind === 'tool_result'
      && (
        (item.tool === 'requirement_collection' || item.tool === 'collect_requirement')
          ? Boolean(item.cardType && item.cardData)
          : true
      ))
    || (item.kind === 'tool_call'
      && item.tool !== 'requirement_collection'
      && item.tool !== 'collect_requirement'
      && !(
        (item.toolCallId && resultCallIds.has(item.toolCallId))
        || (!item.toolCallId && resultToolsWithoutCallId.has(item.tool))
      ))
  )), [resultCallIds, resultToolsWithoutCallId, timeline]);
  const lastAssistantItem = useMemo(
    () => [...visibleTimeline]
      .reverse()
      .find((item) => item.kind === 'message' && item.role === 'assistant'),
    [visibleTimeline],
  );
  const lastAssistantItemId = lastAssistantItem?.id;
  const liveTimeline = useMemo(() => visibleTimeline.filter((item) => (
    !isStreaming
    || !streamingContent.trim()
    || (
      item.id !== streamingMessageId
      && (
        item.id !== lastAssistantItemId
        || item.kind !== 'message'
        || item.role !== 'assistant'
        || !streamingContent.trim().startsWith(item.content.trim())
      )
    )
  )), [isStreaming, lastAssistantItemId, streamingContent, streamingMessageId, visibleTimeline]);
  const liveStreamingItem = isStreaming && streamingContent.trim()
    ? {
        kind: 'message' as const,
        id: 'live-streaming-assistant',
        role: 'assistant' as const,
        content: streamingContent,
        createdAt: Date.now(),
        source: 'local' as const,
        visibility: 'visible' as const,
      }
    : null;
  const hasMessages = liveTimeline.length > 0 || isStreaming;

  return (
    <div className="flex flex-col h-full relative">
      {/* 消息列表区域 */}
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 'var(--spacing-6) 0',
          scrollBehavior: 'smooth',
        }}
      >
        {!hasMessages ? (
          /* 空状态——大输入框居中 */
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '100%',
              padding: '0 var(--spacing-10)',
            }}
          >
            <InputArea
              value={input}
              onChange={setInput}
              onSend={handleSend}
              onKeyDown={handleKeyDown}
              isStreaming={isStreaming}
              textareaRef={textareaRef}
              isComposingRef={isComposingRef}
              large
            />
          </div>
        ) : (
          /* 消息列表——输入框在底部 */
          <div style={{ maxWidth: 860, margin: '0 auto', padding: '0 var(--spacing-6)' }}>
            <div className="home-chat-messages-scroll" style={{ padding: 0, gap: 'var(--spacing-5)' }}>
              {liveTimeline.map((item, i) => (
                <ChatMessageItem
                  key={item.id || i}
                  item={item}
                  streaming={isStreaming && i === visibleTimeline.length - 1}
                  projectId={project?.id}
                  sessionId={activeSessionId ?? undefined}
                  send={send}
                  onRegenerate={(msg) => {
                    const text = msg.kind === 'message' ? msg.content : '';
                    if (text) void send(project?.id || 'default', text);
                  }}
                />
              ))}
              {liveStreamingItem && (
                <ChatMessageItem
                  item={liveStreamingItem}
                  streaming
                  projectId={project?.id}
                  sessionId={activeSessionId ?? undefined}
                  send={send}
                />
              )}
            </div>

            {/* 重连提示 */}
            {reconnecting && (
              <div className="home-chat-reconnect-status" role="status" aria-live="polite">
                连接中断，正在重连...（第 {reconnecting.attempt} 次）
              </div>
            )}

            {/* 运行状态 */}
            {isStreaming && (
              <div className="home-chat-turn-status" role="status" aria-live="polite">
                正在处理...
              </div>
            )}

            {/* 底部间距 */}
            <div style={{ height: 16 }} />
          </div>
        )}
      </div>

      {/* 底部输入区域（仅在消息模式下显示） */}
      {hasMessages && (
        <div
          style={{
            borderTop: '1px solid var(--color-border-default)',
            padding: 'var(--spacing-4) var(--spacing-6)',
            background: 'var(--color-brand-bg)',
          }}
        >
          <div style={{ maxWidth: 860, margin: '0 auto' }}>
            <div
              style={{
                display: 'flex',
                gap: 'var(--spacing-3)',
                alignItems: 'flex-end',
              }}
            >
              <div
                style={{
                  flex: 1,
                  background: 'var(--color-accent-muted)',
                  border: '1px solid var(--color-border-default)',
                  borderRadius: 'var(--r-xl)',
                  padding: 'var(--spacing-3) var(--spacing-4)',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 'var(--spacing-2)',
                }}
              >
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={() => {
                    isComposingRef.current = false;
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="输入你的创意或请求..."
                  rows={1}
                  style={{
                    flex: 1,
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--color-text-primary)',
                    fontSize: 'var(--text-base)',
                    outline: 'none',
                    resize: 'none',
                    minHeight: 24,
                    maxHeight: 120,
                    lineHeight: 1.5,
                  }}
                  disabled={isStreaming}
                />
                {isStreaming ? (
                  <button
                    onClick={abort}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 'var(--r-md)',
                      background: 'var(--color-danger-muted)',
                      border: '1px solid var(--color-danger-border)',
                      color: 'var(--color-danger)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Square size={14} />
                  </button>
                ) : (
                  <button
                    onClick={handleSend}
                    disabled={!input.trim()}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 'var(--r-md)',
                      background: input.trim() ? 'var(--color-accent)' : 'var(--color-border-default)',
                      border: 'none',
                      color: input.trim() ? 'var(--color-accent)' : 'var(--color-text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: input.trim() ? 'pointer' : 'not-allowed',
                      flexShrink: 0,
                      transition: '0.2s',
                    }}
                  >
                    <Send size={14} />
                  </button>
                )}
              </div>

              {/* 画布预览切换按钮 */}
              {onToggleCanvasPreview && (
                <button
                  onClick={onToggleCanvasPreview}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 'var(--r-lg)',
                    background: showCanvasPreview ? 'var(--color-choice-muted)' : 'var(--color-accent-muted)',
                    border: `1px solid ${showCanvasPreview ? 'var(--color-choice-border)' : 'var(--color-border-default)'}`,
                    color: showCanvasPreview ? 'var(--color-accent)' : 'var(--color-text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                    transition: '0.2s',
                  }}
                  title={showCanvasPreview ? '关闭画布预览' : '打开画布预览'}
                >
                  {showCanvasPreview ? <PanelRightClose size={20} /> : <PanelRightOpen size={20} />}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 输入框组件（大号居中版） */
function InputArea({
  value,
  onChange,
  onSend,
  onKeyDown,
  isStreaming,
  textareaRef,
  isComposingRef,
  large,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  isStreaming: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  isComposingRef: React.MutableRefObject<boolean>;
  large?: boolean;
}) {
  return (
    <div
      style={{
        width: '100%',
        maxWidth: large ? 720 : 860,
        background: 'var(--color-accent-muted)',
        border: '1px solid var(--color-border-default)',
        borderRadius: 'var(--r-xl)',
        padding: large ? 24 : '12px 16px',
        backdropFilter: 'blur(10px)',
        transition: 'all 0.3s',
      }}
    >
      <div style={{ display: 'flex', gap: 'var(--spacing-2)', marginBottom: large ? 16 : 0 }}>
        <div
          style={{
            color: 'var(--color-text-primary)',
            fontSize: 'var(--text-base)',
            cursor: 'pointer',
            padding: 'var(--spacing-2) var(--spacing-4)',
            borderRadius: 'var(--r-sm)',
            background: 'var(--color-accent-muted)',
          }}
        >
          漫剧脚本
        </div>
        <div
          style={{
            color: 'var(--color-text-secondary)',
            fontSize: 'var(--text-base)',
            cursor: 'pointer',
            padding: 'var(--spacing-2) var(--spacing-4)',
            borderRadius: 'var(--r-sm)',
            background: 'var(--color-accent-muted)',
          }}
        >
          上传小说/剧本
        </div>
      </div>

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
        }}
        onKeyDown={onKeyDown}
        placeholder="输入小说或剧本内容，AI 将自动拆解为漫剧分镜"
        rows={large ? 4 : 1}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          color: 'var(--color-text-primary)',
          fontSize: large ? 'var(--text-lg)' : 'var(--text-base)',
          outline: 'none',
          resize: 'none',
          lineHeight: 1.6,
          fontFamily: 'inherit',
        }}
        disabled={isStreaming}
      />

      {large && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 'var(--spacing-4)',
          }}
        >
          <div style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>{value.length} / 10000</div>
          <button
            onClick={onSend}
            disabled={!value.trim() || isStreaming}
            style={{
              background: value.trim() ? 'var(--color-accent)' : 'var(--color-border-default)',
              border: 'none',
              color: value.trim() ? 'var(--color-accent)' : 'var(--color-text-muted)',
              padding: 'var(--spacing-2) var(--spacing-6)',
              borderRadius: 'var(--r-md)',
              fontSize: 'var(--text-base)',
              cursor: value.trim() ? 'pointer' : 'not-allowed',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--spacing-2)',
              transition: '0.2s',
            }}
          >
            <StudioAICoreIcon size={16} />
            开始创作
          </button>
        </div>
      )}
    </div>
  );
}
