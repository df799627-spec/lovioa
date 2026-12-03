/**
 * 卡片错误工具 —— 在 catch 块中创建 ErrorCard 数据并发送到内容流。
 * 替代纯文本错误消息，提供结构化错误展示（错误码、重试次数、反馈入口）。
 */
import type { CardState } from '../store/useCardStore';
import type { ErrorCardData } from '../components/chat/cards/ErrorCard';

const CARD_MARKER_START = '<!--CARD';
const CARD_MARKER_END = '-->';

/** 产生一个唯一的/短卡片 ID（与 ChatPanel 中的 cardId 模式一致） */
export function errorCardId(base: string): string {
  return `${base}_error_${Date.now()}`;
}

/**
 * 构建一个 ErrorCard 的 CARD 标记字符串，用于嵌入 SSE 流或发送到聊天。
 * 调用方可以将此字符串作为消息内容发送。
 */
export function buildErrorCardMarker(
  _errorId: string,
  title: string,
  message: string,
  options?: {
    errorCode?: string;
    retryCount?: number;
    canRetry?: boolean;
  },
): string {
  const cardData: ErrorCardData = {
    title,
    message,
    errorCode: options?.errorCode,
    retryCount: options?.retryCount,
    canRetry: options?.canRetry ?? true,
  };
  return `${CARD_MARKER_START}${JSON.stringify({
    type: 'error',
    data: cardData,
  })}${CARD_MARKER_END}`;
}

/**
 * 在 catch 块中便捷调用 —— 同时发送 ErrorCard 标记和将状态写入 CardStore。
 *
 * @param send - ChatPanel 的 send 函数
 * @param cardId - 当前卡片的 ID（或一个错误专用的 ID）
 * @param cardState - useCardStore 的 getState
 * @param error - 捕获的 Error 对象
 * @param context - 错误上下文描述（如"分镜重新生成"）
 */
export function reportCardError(
  send: (text: string) => void,
  cardId: string,
  cardState: {
    getCard: (id: string) => CardState | undefined;
    setCard: (id: string, state: Partial<CardState>) => void;
  },
  error: unknown,
  context: string,
): void {
  const errMsg = error instanceof Error ? error.message : '未知错误';
  const errorCode = error instanceof Error ? (error as any).code ?? '' : 'UNKNOWN';
  const retryCount = (cardState.getCard(cardId)?.data?.retryCount as number) ?? 0;

  const cardData: ErrorCardData = {
    title: `${context}失败`,
    message: errMsg,
    errorCode: errorCode || undefined,
    retryCount: retryCount + 1,
    canRetry: retryCount < 3,
  };

  // 写入 CardStore
  cardState.setCard(cardId, {
    id: cardId,
    messageId: cardState.getCard(cardId)?.messageId ?? '',
    projectId: cardState.getCard(cardId)?.projectId ?? '',
    type: 'error',
    status: 'error',
    data: cardData as unknown as Record<string, unknown>,
    updatedAt: Date.now(),
  });

  // 发送 ErrorCard 标记到聊天流
  const marker = buildErrorCardMarker(
    `error_card_${cardId}`,
    cardData.title,
    cardData.message,
    {
      errorCode: cardData.errorCode,
      retryCount: cardData.retryCount,
      canRetry: cardData.canRetry,
    },
  );
  send(marker);
}

/**
 * V2: 替换 send(text) 中的纯文本错误消息 —— 返回 ErrorCard 标记字符串。
 * 在 catch 块中直接使用：`send(reportError(error, '分镜重新生成'))`
 */
export function reportError(error: unknown, context: string): string {
  const errMsg = error instanceof Error ? error.message : '未知错误';
  const errorCode = error instanceof Error ? (error as any).code ?? '' : 'UNKNOWN';
  return buildErrorCardMarker(
    `error_${Date.now()}`,
    `${context}失败`,
    errMsg,
    { errorCode, canRetry: true },
  );
}
