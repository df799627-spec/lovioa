/**
 * 卡片动作处理器 —— 将 ChatPanel 中的 switch 按卡片类型拆分为独立文件。
 * 每个文件导出一个处理函数，接收 (action, payload, meta, context) 参数。
 *
 * 上下文对象接口
 */
import type { CardState } from '../../../store/useCardStore';

export interface CardActionSendOptions {
  internalContext?: Record<string, unknown>;
}

export interface CardActionContext {
  projectId: string;
  sessionId?: string;
  cardId: string;
  /** Timeline event that owns this card. Card-generated artifacts stay here. */
  timelineItemId?: string;
  cardState: {
    getCard: (id: string) => CardState | undefined;
    setCardStatus: (id: string, status: CardState['status']) => void;
    updateCardData: (id: string, data: Record<string, unknown>) => void;
    removeCard: (id: string) => void;
  };
  projectStore: any;
  send: (text: string, options?: CardActionSendOptions) => void;
  loadChapters: () => Promise<void>;
  patchCard: (patch: any, status?: CardState['status']) => void;
}
