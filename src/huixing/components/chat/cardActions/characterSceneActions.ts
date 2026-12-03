/**
 * 角色/场景卡片（CharacterManagerCard, SceneManagerCard）动作处理器
 *
 * 所有 catch 块使用 ErrorCard 标记替代纯文本错误消息。
 */
import api from '../../../api/client';
import { useProjectStore } from '../../../store/useProjectStore';
import { reportError } from '../../../lib/cardErrorReporter';
import type { CardActionContext } from './index';
import type { CharacterItem } from '../cards/CharacterManagerCard';
import type { SceneItem } from '../cards/SceneManagerCard';

async function syncCharacterCardDataToBackend(projectId: string, data: any) {
  try {
    const store = useProjectStore.getState();
    const characters = Array.isArray(data?.characters) ? data.characters : [];
    if (characters.length === 0) return true;

    // Convert card character items to library items
    const libraryItems = characters.map((ch: CharacterItem) => ({
      id: ch.id,
      projectId,
      name: ch.name,
      description: ch.description,
      role: ch.role,
      traits: ch.traits ?? [],
      imageUrl: ch.imageUrl ?? ch.avatar ?? '',
      confirmed: ch.confirmed ?? false,
      referenceImageIds: [],
      createdAt: Date.now(),
    }));

    // Add characters to store (deduplicates by id)
    store.addCharacters(libraryItems);

    const listRes = await api.listCharacters(projectId);
    if (listRes.code !== 0 || !Array.isArray(listRes.data)) return false;
    const existingIds = new Set(
      listRes.data.map((item: any) => String(item?.id ?? '')),
    );

    // Sync to backend via API
    const results = await Promise.allSettled(
      libraryItems.map(async (item: any) => {
        return existingIds.has(String(item.id))
          ? api.updateCharacter(projectId, item.id, item)
          : api.createCharacter(projectId, item);
      })
    );
    const successCount = results.filter(
      (result) => result.status === 'fulfilled' && result.value?.code === 0,
    ).length;

    // 同步后，将角色作为上下文注入到 project store 中，供后续 AI 对话使用
    const projectStore = useProjectStore.getState();
    const confirmedChars = characters.filter((character: CharacterItem) => character.confirmed);
    if (confirmedChars.length > 0) {
      // 更新 project 元数据，注入角色上下文
      const context = confirmedChars.map((c: CharacterItem) => `${c.name}(${c.role || '未知角色'})：${c.description || ''}`).join('；');
      if (projectStore.project) {
        projectStore.setProject({
          ...projectStore.project,
          characterContext: context,
        } as any);
      }
    }

    console.warn(`[syncCharacterCardDataToBackend] synced ${successCount}/${libraryItems.length} characters`);
    return successCount === libraryItems.length;
  } catch (err) {
    console.error('[syncCharacterCardDataToBackend] error:', err);
    return false;
  }
}

async function syncSceneCardDataToBackend(projectId: string, data: any) {
  try {
    const store = useProjectStore.getState();
    const scenes = Array.isArray(data?.scenes) ? data.scenes : [];
    if (scenes.length === 0) return true;

    // Convert card scene items to library items
    const libraryItems = scenes.map((sc: SceneItem) => ({
      id: sc.id,
      projectId,
      name: sc.name,
      description: sc.description,
      timeOfDay: sc.timeOfDay ?? '',
      mood: sc.mood ?? '',
      characterIds: Array.isArray(sc.characters) ? sc.characters : [],
      imageUrl: sc.imageUrl ?? '',
      confirmed: sc.confirmed ?? false,
      createdAt: Date.now(),
    }));

    // Add scenes to store (deduplicates by id)
    store.addScenes(libraryItems);

    const listRes = await api.listScenes(projectId);
    if (listRes.code !== 0 || !Array.isArray(listRes.data)) return false;
    const existingIds = new Set(
      listRes.data.map((item: any) => String(item?.id ?? '')),
    );

    // Sync to backend via API
    const results = await Promise.allSettled(
      libraryItems.map(async (item: any) => {
        return existingIds.has(String(item.id))
          ? api.updateScene(projectId, item.id, item)
          : api.createScene(projectId, item);
      })
    );
    const successCount = results.filter(
      (result) => result.status === 'fulfilled' && result.value?.code === 0,
    ).length;

    // 同步后，将场景作为上下文注入到 project store 中
    const projectStore = useProjectStore.getState();
    const confirmedScenes = scenes.filter((scene: SceneItem) => scene.confirmed);
    if (confirmedScenes.length > 0) {
      const context = confirmedScenes.map((s: SceneItem) => `${s.name}(${s.timeOfDay || '白天'}，${s.mood || '中性'})：${s.description || ''}`).join('；');
      if (projectStore.project) {
        projectStore.setProject({
          ...projectStore.project,
          sceneContext: context,
        } as any);
      }
    }

    console.warn(`[syncSceneCardDataToBackend] synced ${successCount}/${libraryItems.length} scenes`);
    return successCount === libraryItems.length;
  } catch (err) {
    console.error('[syncSceneCardDataToBackend] error:', err);
    return false;
  }
}

function getGeneratedCardData(response: any, type: 'character_manager' | 'scene_manager') {
  const cards = Array.isArray(response?.data?.cards) ? response.data.cards : [];
  return cards.find((card: any) => card?.type === type)?.data ?? null;
}

function buildRegenerationInput(items: Array<Record<string, any>>) {
  return [{
    id: 'card-regeneration-source',
    type: 'text',
    content: items.map((item) => (
      `${item.name || ''}：${item.description || item.prompt || ''}`
    )).join('\n'),
  }];
}

export async function handleCharacterAction(
  action: string,
  payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send } = ctx;
  const currentCard = cardState.getCard(cardId);
  const currentData = currentCard?.data ?? payload.data ?? {};

  switch (action) {
    case 'character:confirm_all': {
      const characters = Array.isArray(currentData?.characters) ? currentData.characters : [];
      const confirmedCharacters = characters.map((character: CharacterItem) => ({
        ...character,
        confirmed: true,
      }));
      cardState.updateCardData(cardId, { characters: confirmedCharacters, status: 'confirmed' });
      const synced = await syncCharacterCardDataToBackend(projectId, { ...currentData, characters: confirmedCharacters });
      if (!synced) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('角色确认已更新，但同步到角色库失败，请重试');
        break;
      }
      cardState.setCardStatus(cardId, 'confirmed');
      send('角色已全部确认');
      break;
    }

    case 'character:confirm': {
      const characterId = String(meta?.characterId ?? '').trim();
      if (!characterId) return;
      // 先标记该角色为已确认，再同步
      const characters = Array.isArray(currentData?.characters) ? currentData.characters : [];
      const updatedCharacters = characters.map((c: any) =>
        c.id === characterId ? { ...c, confirmed: true } : c,
      );
      const allConfirmed = updatedCharacters.length > 0 && updatedCharacters.every((c: any) => c.confirmed);
      cardState.updateCardData(cardId, {
        characters: updatedCharacters,
        status: allConfirmed ? 'confirmed' : 'ready',
      });
      const synced = await syncCharacterCardDataToBackend(projectId, { ...currentData, characters: updatedCharacters });
      if (!synced) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('角色确认已更新，但同步到角色库失败，请重试');
      }
      if (allConfirmed && synced) cardState.setCardStatus(cardId, 'confirmed');
      break;
    }

    case 'character:update': {
      const characterId = String(meta?.characterId ?? '').trim();
      const updates = meta?.updates as Record<string, unknown> | undefined;
      if (!characterId || !updates) return;
      // 先应用更新，再同步
      const characters = Array.isArray(currentData?.characters) ? currentData.characters : [];
      const updatedCharacters = characters.map((c: any) =>
        c.id === characterId ? { ...c, ...updates } : c,
      );
      cardState.updateCardData(cardId, { characters: updatedCharacters });
      const synced = await syncCharacterCardDataToBackend(projectId, { ...currentData, characters: updatedCharacters });
      if (!synced) {
        cardState.setCardStatus(cardId, 'error');
        send('角色修改已更新，但同步到角色库失败，请重试');
      }
      break;
    }

    case 'character:merge_duplicates': {
      try {
        const res = await api.executeAiAction(projectId, 'merge_characters', currentData);
        if (res.code === 0 && res.data) {
          cardState.updateCardData(cardId, { characters: res.data.characters ?? res.data });
          send('已合并重复角色');
        }
      } catch (e) {
        console.error('character merge error:', e);
        send(reportError(e, '角色合并'));
      }
      break;
    }

    case 'character:regenerate': {
      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      try {
        const characters = Array.isArray(currentData?.characters) ? currentData.characters : [];
        const response = await api.executeAiAction(projectId, 'extract_characters', {
          shots: buildRegenerationInput(characters),
        });
        const nextData = getGeneratedCardData(response, 'character_manager');
      if (!nextData) throw new Error('未生成有效角色信息');
        cardState.updateCardData(cardId, { ...nextData, status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send('角色已重新生成');
      } catch (e) {
        console.error('character regenerate error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '角色重新生成'));
      }
      break;
    }
  }
}

export async function handleSceneAction(
  action: string,
  payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send } = ctx;
  const currentCard = cardState.getCard(cardId);
  const currentData = currentCard?.data ?? payload.data ?? {};

  switch (action) {
    case 'scene:confirm_all': {
      const scenes = Array.isArray(currentData?.scenes) ? currentData.scenes : [];
      const confirmedScenes = scenes.map((scene: SceneItem) => ({
        ...scene,
        confirmed: true,
      }));
      cardState.updateCardData(cardId, { scenes: confirmedScenes, status: 'confirmed' });
      const synced = await syncSceneCardDataToBackend(projectId, { ...currentData, scenes: confirmedScenes });
      if (!synced) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('场景确认已更新，但同步到场景库失败，请重试');
        break;
      }
      cardState.setCardStatus(cardId, 'confirmed');
      send('场景已全部确认');
      break;
    }

    case 'scene:confirm': {
      const sceneId = String(meta?.sceneId ?? '').trim();
      if (!sceneId) return;
      // 先标记该场景为已确认，再同步
      const scenes = Array.isArray(currentData?.scenes) ? currentData.scenes : [];
      const updatedScenes = scenes.map((s: any) =>
        s.id === sceneId ? { ...s, confirmed: true } : s,
      );
      const allConfirmed = updatedScenes.length > 0 && updatedScenes.every((s: any) => s.confirmed);
      cardState.updateCardData(cardId, {
        scenes: updatedScenes,
        status: allConfirmed ? 'confirmed' : 'ready',
      });
      const synced = await syncSceneCardDataToBackend(projectId, { ...currentData, scenes: updatedScenes });
      if (!synced) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('场景确认已更新，但同步到场景库失败，请重试');
      }
      if (allConfirmed && synced) cardState.setCardStatus(cardId, 'confirmed');
      break;
    }

    case 'scene:update': {
      const sceneId = String(meta?.sceneId ?? '').trim();
      const updates = meta?.updates as Record<string, unknown> | undefined;
      if (!sceneId || !updates) return;
      // 先应用更新，再同步
      const scenes = Array.isArray(currentData?.scenes) ? currentData.scenes : [];
      const updatedScenes = scenes.map((s: any) =>
        s.id === sceneId ? { ...s, ...updates } : s,
      );
      cardState.updateCardData(cardId, { scenes: updatedScenes });
      const synced = await syncSceneCardDataToBackend(projectId, { ...currentData, scenes: updatedScenes });
      if (!synced) {
        cardState.setCardStatus(cardId, 'error');
        send('场景修改已更新，但同步到场景库失败，请重试');
      }
      break;
    }

    case 'scene:merge_duplicates': {
      try {
        const res = await api.executeAiAction(projectId, 'merge_scenes', currentData);
        if (res.code === 0 && res.data) {
          cardState.updateCardData(cardId, { scenes: res.data.scenes ?? res.data });
          send('已合并重复场景');
        }
      } catch (e) {
        console.error('scene merge error:', e);
        send(reportError(e, '场景合并'));
      }
      break;
    }

    case 'scene:regenerate': {
      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      try {
        const scenes = Array.isArray(currentData?.scenes) ? currentData.scenes : [];
        const response = await api.executeAiAction(projectId, 'extract_scenes', {
          shots: buildRegenerationInput(scenes),
        });
        const nextData = getGeneratedCardData(response, 'scene_manager');
      if (!nextData) throw new Error('未生成有效场景信息');
        cardState.updateCardData(cardId, { ...nextData, status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send('场景已重新生成');
      } catch (e) {
        console.error('scene regenerate error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '场景重新生成'));
      }
      break;
    }
  }
}
