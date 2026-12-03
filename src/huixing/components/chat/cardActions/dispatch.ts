/**
 * 卡片动作调度器 —— 根据 action 前缀路由到对应的处理器
 */
import type { CardState } from '../../../store/useCardStore';
import type { RichCardPayload } from '../cards/RichCardRenderer';
import { handleStoryboardAction } from './storyboardActions';
import { handleScriptAction } from './scriptActions';
import { handleGalleryAction } from './galleryActions';
import { handleVoiceoverAction } from './voiceoverActions';
import { handleCharacterAction, handleSceneAction } from './characterSceneActions';
import { handleSkillDesignAction } from './skillDesignActions';
import { handleSettingAction } from './settingActions';
import { handleOtherAction } from './otherActions';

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
  send: (text: string, options?: { internalContext?: Record<string, unknown> }) => void;
  loadChapters: () => Promise<void>;
    patchCard: (patch: any, status?: CardState['status']) => void;
}

/**
 * 分发卡片动作到对应的处理器
 */
export async function dispatchCardAction(
  action: string,
  payload: RichCardPayload,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const prefix = action.split(':')[0];
  const handlers: Record<string, (action: string, payload: any, meta: any, ctx: any) => Promise<void>> = {
    storyboard: handleStoryboardAction,
    script: handleScriptAction,
    gallery: handleGalleryAction,
    voiceover: handleVoiceoverAction,
    character: handleCharacterAction,
    scene: handleSceneAction,
    skill_design: handleSkillDesignAction,
    setting: handleSettingAction,
  };

  const handler = handlers[prefix];
  if (handler) {
    await handler(action, payload, meta, ctx);
  } else {
    await handleOtherAction(action, payload, meta, ctx);
  }
}
