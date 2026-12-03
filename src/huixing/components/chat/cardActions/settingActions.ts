import type { CardActionContext } from './index';

export async function handleSettingAction(
  action: string,
  payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  if (action !== 'setting:confirm') return;

  const card = ctx.cardState.getCard(ctx.cardId);
  const data = (card?.data ?? payload?.data ?? {}) as Record<string, any>;
  if (data.status === 'submitting') return;

  const batchId = String(data.batch_id ?? '').trim();
  const selectedIds = Array.isArray(meta?.selectedIds)
    ? meta.selectedIds.map(String).filter(Boolean)
    : [];
  if (!batchId || selectedIds.length === 0) return;

  ctx.cardState.updateCardData(ctx.cardId, {
    selected_ids: selectedIds,
    status: 'submitting',
  });
  ctx.cardState.setCardStatus(ctx.cardId, 'generating');
  ctx.send('我已选择这些剧情点，请写入设定集。', {
    internalContext: {
      type: 'setting_selection',
      batch_id: batchId,
      selected_ids: selectedIds,
    },
  });
}
