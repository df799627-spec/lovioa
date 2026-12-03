/**
 * 配音卡片（VoiceoverCard）动作处理器
 *
 * 所有 catch 块使用 ErrorCard 标记替代纯文本错误消息。
 */
import api from '../../../api/client';
import { useProjectStore } from '../../../store/useProjectStore';
import { reportError } from '../../../lib/cardErrorReporter';
import { persistProjectUiState } from './projectMetaPersistence';
import type { CardActionContext } from './index';

export async function handleVoiceoverAction(
  action: string,
  _payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send } = ctx;
  const findProjectShot = (shotId: string) => useProjectStore.getState().chapters
    .flatMap((chapter) => chapter.shots ?? [])
    .find((shot) => String(shot.id) === shotId);

  const persistVoiceoverItem = async (item: any, extra: Record<string, unknown> = {}) => {
    const itemId = String(item?.id ?? '').trim();
    if (!itemId) return;
    const projectShot = findProjectShot(itemId);
    if (projectShot) {
      await api.updateShot(itemId, {
        voiceType: item.voiceType,
        dialogue: item.dialogue || projectShot.dialogue,
      });
    }
    await persistProjectUiState(projectId, {
      voiceoverOverrides: {
        [itemId]: {
          voiceType: item.voiceType,
          emotion: item.emotion,
          audioUrl: item.audioUrl,
          duration: item.duration,
          character: item.character,
          dialogue: item.dialogue,
          ...extra,
        },
      },
    });
  };

  switch (action) {
    case 'voiceover:play': {
      const itemId = String(meta?.itemId ?? '').trim();
      if (!itemId) { send('未指定配音条目'); return; }
      try {
        // Find the voiceover item from card data to get the actual dialogue text
        const card = cardState.getCard(cardId);
        const items = (card?.data as any)?.items ?? [];
        const item = items.find((i: any) => i.id === itemId);
        const dialogueText = item?.dialogue || '';
        if (!dialogueText) { send('该条目没有台词内容'); return; }
        const voiceType = item?.voiceType || undefined;
        const res = await api.synthesizeTTS(projectId, dialogueText, {
          voiceType,
          emotion: item?.emotion || undefined,
          character: item?.character || undefined,
          shotId: itemId,
        });
        if (res.code === 0 && res.data) {
          const audioUrl = (res.data as any).audio_url || (res.data as any).audioUrl;
          if (audioUrl) {
            const nextItem = {
              ...item,
              audioUrl,
              duration: (res.data as any).duration ?? item.duration,
            };
            cardState.updateCardData(cardId, {
              items: items.map((candidate: any) => candidate.id === itemId ? nextItem : candidate),
            });
            await persistVoiceoverItem(nextItem);
            const audio = new Audio(audioUrl);
            audio.play().catch(() => send('播放失败，请手动点击'));
          } else {
            send('语音生成链接为空');
          }
        } else {
          send('语音生成失败');
        }
      } catch (e) {
        console.error('TTS error:', e);
        send(reportError(e, '语音生成'));
      }
      break;
    }

    case 'voiceover:regenerate': {
      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      const card = cardState.getCard(cardId);
      const items = Array.isArray((card?.data as any)?.items) ? (card?.data as any).items : [];
      try {
        if (items.length === 0) {
          cardState.updateCardData(cardId, { status: 'ready' });
          cardState.setCardStatus(cardId, 'ready');
          send('当前没有可生成的配音');
          return;
        }
        const results = await Promise.allSettled(items.map(async (item: any) => {
          if (!String(item.dialogue || '').trim()) {
            throw new Error('该条目没有台词内容');
          }
          const res = await api.synthesizeTTS(projectId, item.dialogue, {
            voiceType: item.voiceType,
            emotion: item.emotion,
            character: item.character,
            shotId: item.id,
          });
          if (res.code !== 0 || !res.data) {
            throw new Error(res.message || '语音生成失败');
          }
          const audioUrl = (res.data as any).audio_url || (res.data as any).audioUrl;
          if (!audioUrl) throw new Error('语音生成链接为空');
          return {
            ...item,
            audioUrl,
            duration: (res.data as any).duration ?? item.duration,
          };
        }));
        const generatedItems = results.map((result, index) => (
          result.status === 'fulfilled' ? result.value : items[index]
        ));
        const successCount = results.filter((result) => result.status === 'fulfilled').length;
        cardState.updateCardData(cardId, { items: generatedItems, status: 'ready' });
        const voiceoverOverrides = Object.fromEntries(
          generatedItems.map((item: any) => [String(item.id), {
            voiceType: item.voiceType,
            emotion: item.emotion,
            audioUrl: item.audioUrl,
            duration: item.duration,
            character: item.character,
            dialogue: item.dialogue,
          }]),
        );
        await persistProjectUiState(projectId, { voiceoverOverrides, voiceoverConfirmed: false });
        cardState.setCardStatus(cardId, 'ready');
        if (successCount === items.length) {
          send('配音已重新生成');
        } else if (successCount > 0) {
          send(`配音已生成 ${successCount}/${items.length} 条，请重试失败条目`);
        } else {
          send('配音生成失败，请检查台词和服务配置');
        }
      } catch (e) {
        console.error('voiceover regenerate error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '配音重新生成'));
      }
      break;
    }

    case 'voiceover:confirm': {
      const card = cardState.getCard(cardId);
      const items = Array.isArray((card?.data as any)?.items) ? (card?.data as any).items : [];
      try {
        if (items.length === 0) {
          cardState.updateCardData(cardId, { status: 'ready' });
          cardState.setCardStatus(cardId, 'ready');
          send('当前没有可确认的配音');
          return;
        }
        const incompleteCount = items.filter((item: any) => !String(item.audioUrl || '').trim()).length;
        const voiceoverOverrides = Object.fromEntries(
          items.map((item: any) => [String(item.id), {
            voiceType: item.voiceType,
            emotion: item.emotion,
            audioUrl: item.audioUrl,
            duration: item.duration,
            character: item.character,
            dialogue: item.dialogue,
          }]),
        );
        await persistProjectUiState(projectId, {
          voiceoverOverrides,
          voiceoverConfirmed: true,
          voiceoverConfirmedAt: Date.now(),
        });
        cardState.updateCardData(cardId, { status: 'confirmed' });
        cardState.setCardStatus(cardId, 'confirmed');
        send(
          incompleteCount > 0
            ? `配音已确认，仍有 ${incompleteCount} 条未生成，可继续补齐`
            : '配音已确认',
        );
      } catch (e) {
        console.error('voiceover confirm error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '配音确认'));
      }
      break;
    }

    case 'voiceover:voice_type_change':
    case 'voiceover:emotion_change': {
      const itemId = String(meta?.itemId ?? '').trim();
      const voiceType = String(meta?.voiceType ?? meta?.emotion ?? '').trim();
      if (itemId && voiceType) {
        const card = cardState.getCard(cardId);
        const items = Array.isArray((card?.data as any)?.items) ? (card?.data as any).items : [];
        const field = action.endsWith('voice_type_change') ? 'voiceType' : 'emotion';
        const updatedItems = items.map((item: any) => (
          item.id === itemId ? { ...item, [field]: voiceType } : item
        ));
        cardState.updateCardData(cardId, {
          items: updatedItems,
          lastChangedItem: itemId,
          lastChangedValue: voiceType,
        });
        try {
          const projectShot = findProjectShot(itemId);
          if (projectShot) {
            await api.updateShot(itemId, {
              voiceType: field === 'voiceType' ? voiceType : projectShot.voiceType,
              dialogue: projectShot.dialogue || updatedItems.find((item: any) => item.id === itemId)?.dialogue,
            });
          }
          await persistProjectUiState(projectId, {
            voiceoverOverrides: {
              [itemId]: {
                [field]: voiceType,
              },
            },
            voiceoverConfirmed: false,
          });
        } catch (e) {
          console.error('voiceover preference persist error:', e);
          send(reportError(e, '配音设置保存'));
        }
      }
      break;
    }
  }
}
