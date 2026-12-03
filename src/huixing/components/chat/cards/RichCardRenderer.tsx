import LinkCard from './LinkCard';
import { normalizeLinkCard } from './linkCards';
import RequirementCard, { type RequirementCardData } from './RequirementCard';
import { hasRenderableRichCard } from '../../../lib/richCardValidation';

// ── Types ──────────────────────────────────────────────────────────
/** 所有卡片类型 —— 单一数据源 */
export type CardType =
  | 'link'
  | 'script'
  | 'storyboard_table'
  | 'image_gallery'
  | 'tool_progress'
  | 'video_preview'
  | 'progress'
  | 'confirm'
  | 'voiceover'
  | 'character_manager'
  | 'scene_manager'
  | 'export_result'
  | 'template_selector'
  | 'requirement'
  | 'task'
  | 'error'
  | 'skill_design'
  | 'skill_editor'
  | 'skill_categories'
  | 'prompt_defaults'
  | 'skill_created'
  | 'skill_preview'
  | 'style_manager'
  | 'item_manager'
  | 'artifact'
  | 'setting_options';

/**
 * Card payloads arrive from the runtime as JSON and are progressively
 * normalized by the renderer. Keep the discriminator strict, but do not make
 * every producer construct the full card-specific union.
 */
export type RichCardPayload = {
  [T in CardType | 'unknown']: { type: T; data: any };
}[CardType | 'unknown'];

interface RichCardRendererProps {
  payload: RichCardPayload;
  cardId?: string;
  onAction?: (
    action: string,
    cardPayload: any,
    meta?: Record<string, unknown>,
  ) => void | Promise<void>;
}

export default function RichCardRenderer({ payload, cardId, onAction }: RichCardRendererProps) {
  if (!hasRenderableRichCard(payload.type, payload.data)) {
    return null;
  }

  if (payload.type === 'requirement') {
    return (
      <RequirementCard
        data={payload.data as RequirementCardData}
        cardId={cardId}
        onAction={onAction}
      />
    );
  }

  if (payload.type !== 'link') return null;

  const data = normalizeLinkCard('link', payload.data);
  if (!data) return null;

  return (
    <LinkCard
      data={data}
      onOpen={() => onAction?.('link:open', payload, {
        href: data.href,
        panel: data.panel,
        ...(data.filePaths ? { filePaths: data.filePaths } : {}),
        ...(data.skillId ? { skillId: data.skillId } : {}),
        title: data.title,
      })}
    />
  );
}
