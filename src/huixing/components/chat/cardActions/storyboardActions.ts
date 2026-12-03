/**
 * 分镜表格卡片（StoryboardTableCard）动作处理器
 *
 * 将 ChatPanel 中的 storyboard 相关 action 处理逻辑迁移至此。
 * 所有 catch 块使用 ErrorCard 替代纯文本错误消息。
 */
import { useProjectStore } from '../../../store/useProjectStore';
import { useCardStore } from '../../../store/useCardStore';
import { genId } from '../../../store/useProjectStore';
import type { StoryboardRow, StoryboardTableCardData } from '../cards/StoryboardTableCard';
import type { RichCardPayload } from '../cards/RichCardRenderer';
import type { CardActionContext } from './index';
import type { StoryboardTableRow } from '../../../types';

export function storyboardPlanToRows(shots: Array<Record<string, unknown>>): StoryboardRow[] {
  const chapterIndexById = new Map<string, number>();
  shots.forEach((shot) => {
    const chapterId = String(shot.chapterId ?? shot.chapter_id ?? '').trim();
    if (chapterId && !chapterIndexById.has(chapterId)) {
      chapterIndexById.set(chapterId, chapterIndexById.size);
    }
  });
  return shots.map((shot, idx) => {
    const characterValues = shot.characters ?? shot.character_names ?? shot.character_ids ?? '';
    const characterList = Array.isArray(characterValues)
      ? characterValues.map((item) => (
          item && typeof item === 'object'
            ? String((item as Record<string, unknown>).name ?? (item as Record<string, unknown>).id ?? '')
            : String(item)
        )).filter(Boolean)
      : [];
    const characterIdsValue = shot.characterIds ?? shot.character_ids;
    const characterStageIdsValue = shot.characterStageIds ?? shot.character_stage_ids;
    const propsValue = shot.props ?? shot.properties ?? shot.assets ?? '';
    return {
      id: String(shot.id ?? shot.shot_id ?? `row_${idx}`),
      shotNo: Number(shot.shotNo ?? shot.shot_no ?? idx + 1) || idx + 1,
      shotId: String(shot.shotId ?? shot.shot_id ?? shot.id ?? ''),
      chapterIndex: Number(
        shot.chapterIndex
        ?? shot.chapter_index
        ?? chapterIndexById.get(String(shot.chapterId ?? shot.chapter_id ?? '').trim())
        ?? 0,
      ),
      chapterId: String(shot.chapterId ?? shot.chapter_id ?? ''),
      sceneId: String(shot.sceneId ?? shot.scene_id ?? ''),
      description: String(shot.description ?? shot.prompt ?? shot.subtitle ?? ''),
      scene: String(shot.scene ?? shot.scene_id ?? ''),
      characters: characterList.length > 0
        ? characterList.join(', ')
        : String(characterValues),
      characterIds: Array.isArray(characterIdsValue)
        ? characterIdsValue.map(String)
        : [],
      characterStageIds: Array.isArray(characterStageIdsValue)
        ? characterStageIdsValue.map(String)
        : [],
      props: Array.isArray(propsValue) ? propsValue.map(String).join(', ') : String(propsValue),
      dialogueLines: Array.isArray(shot.dialogue)
        ? shot.dialogue
          .map((line: any) => ({
            speaker: String(line?.speaker ?? line?.character ?? line?.name ?? '').trim(),
            mode: line?.mode || 'dialogue',
            text: String(line?.text ?? line?.line ?? line?.content ?? '').trim(),
            ...(line?.emotion ? { emotion: String(line.emotion) } : {}),
          }))
          .filter((line: any) => line.text)
        : [],
      dialogue: Array.isArray(shot.dialogue)
        ? shot.dialogue.map((d: any) => {
            const text = String(d?.text ?? d?.line ?? d ?? '');
            const speaker = String(d?.speaker ?? d?.character ?? d?.name ?? '').trim();
            return speaker && text ? `${speaker}：${text}` : text;
          }).filter(Boolean).join('\n')
        : String(shot.dialogue ?? ''),
      duration: String(shot.duration ?? '3s'),
      notes: String(shot.notes ?? ''),
      prompt: String(shot.prompt ?? shot.image_prompt ?? shot.visual_prompt ?? ''),
      storyboardPrompt: String(
        shot.storyboardPrompt
          ?? shot.storyboard_prompt
          ?? '',
      ),
      videoPrompt: String(shot.videoPrompt ?? shot.video_prompt ?? ''),
      videoEffect: (shot.videoEffect ?? shot.video_effect ?? {}) as Record<string, unknown>,
      promptComposition: shot.promptComposition === 'llm'
        ? 'llm'
        : shot.prompt
          ? 'legacy'
          : undefined,
      camera: String(shot.camera ?? shot.camera_angle ?? shot.cameraAngle ?? ''),
      narration: String(shot.narration ?? shot.subtitle ?? ''),
      shotType: String(shot.shot_type ?? shot.shotType ?? ''),
      focalLength: String(shot.focal_length ?? shot.focalLength ?? ''),
      cameraMovement: String(shot.motion ?? shot.camera_movement ?? shot.cameraMovement ?? ''),
      composition: String(shot.composition ?? ''),
      action: String(shot.action ?? shot.character_action ?? shot.characterAction ?? ''),
      lighting: String(shot.lighting ?? ''),
      animationChain: String(shot.animation_chain ?? shot.animationChain ?? ''),
      physicsDetail: String(shot.physics_detail ?? shot.physicsDetail ?? ''),
      styleConsistency: String(shot.style_consistency ?? shot.styleConsistency ?? ''),
      energyLevel: String(shot.energy_level ?? shot.energyLevel ?? ''),
      sound: String(shot.sound ?? shot.sound_design ?? shot.soundDesign ?? ''),
      transition: String(shot.transition ?? shot.transition_type ?? shot.transitionType ?? ''),
      storyboardUrl: String(shot.storyboardUrl ?? shot.storyboard_url ?? ''),
      storyboardFrames: Array.isArray(shot.storyboardFrames) ? shot.storyboardFrames.map(String) : [],
      storyboardModel: String(shot.storyboardModel ?? shot.storyboard_model ?? ''),
      storyboardReferenceHash: String(shot.storyboardReferenceHash ?? shot.storyboard_reference_hash ?? ''),
    };
  });
}

export function storyboardRowsToChapters(
  rows: StoryboardRow[],
  currentChapters: any[] = [],
  title = '分镜表',
): any[] {
  const grouped = new Map<number, StoryboardRow[]>();
  rows.forEach((row) => {
    const chapterIndex = Number.isFinite(Number(row.chapterIndex))
      ? Number(row.chapterIndex)
      : 0;
    const bucket = grouped.get(chapterIndex) ?? [];
    bucket.push(row);
    grouped.set(chapterIndex, bucket);
  });

  const highestRowChapter = Math.max(-1, ...grouped.keys());
  const chapterCount = Math.max(currentChapters.length, highestRowChapter + 1);
  return Array.from({ length: chapterCount }, (_, chapterIndex) => {
    const existing = currentChapters[chapterIndex];
    const chapterRows = grouped.get(chapterIndex) ?? [];
    if (chapterRows.length === 0) {
      return existing ?? {
        id: `ch_storyboard_${chapterIndex + 1}`,
        index: chapterIndex,
        title: chapterIndex === 0 ? title : `第${chapterIndex + 1}章`,
        description: '',
        shots: [],
      };
    }

    const chapterId = existing?.id
      || chapterRows.find((row) => row.chapterId)?.chapterId
      || `ch_storyboard_${chapterIndex + 1}`;
    return {
      ...(existing ?? {}),
      id: String(chapterId),
      index: chapterIndex,
      title: existing?.title || (chapterIndex === 0 ? title : `第${chapterIndex + 1}章`),
      description: existing?.description
        || chapterRows.map((row) => row.description).filter(Boolean).join('\n\n'),
      shots: chapterRows.map((row, shotIndex) => {
        const shotId = row.shotId || row.id;
        const existingShot = existing?.shots?.find((shot: any) => String(shot.id) === String(shotId));
        const imageUrl = row.imageUrl || existingShot?.imageUrl || undefined;
        return {
          ...(existingShot ?? {}),
          id: shotId,
          chapterId: String(chapterId),
          chapterIndex,
          shotIndex,
          description: row.description,
          prompt: row.prompt || row.description,
          storyboardPrompt: row.storyboardPrompt || existingShot?.storyboardPrompt || undefined,
          videoPrompt: row.videoPrompt || existingShot?.videoPrompt || undefined,
          videoEffect: row.videoEffect || existingShot?.videoEffect || {},
          promptComposition: row.promptComposition || 'legacy',
          status: imageUrl
            ? 'completed' as const
            : existingShot?.status || 'pending' as const,
          sceneId: row.sceneId || existingShot?.sceneId || '',
          characterIds: row.characterIds?.length
            ? row.characterIds
            : row.characters
              ? row.characters.split(/[,，、]\s*/).filter(Boolean)
              : existingShot?.characterIds || [],
          characterStageIds: row.characterStageIds || existingShot?.characterStageIds || [],
          dialogue: row.dialogue,
          dialogueLines: row.dialogueLines || [],
          cameraAngle: row.camera || (row as any).cameraAngle || existingShot?.cameraAngle || '',
          shotType: row.shotType || existingShot?.shotType || '',
          scene: row.scene || existingShot?.scene || '',
          props: row.props || existingShot?.props || '',
          action: row.action || existingShot?.action || '',
          motion: row.cameraMovement || existingShot?.motion || '',
          cameraMovement: row.cameraMovement || existingShot?.cameraMovement || '',
          focalLength: row.focalLength || existingShot?.focalLength || '',
          composition: row.composition || existingShot?.composition || '',
          lighting: row.lighting || existingShot?.lighting || '',
          narration: row.narration || existingShot?.narration || '',
          sound: row.sound || existingShot?.sound || '',
          duration: (() => {
            const raw = String(row.duration || '');
            const range = raw.match(
              /(\d+(?:\.\d+)?)\s*(?:-|~|至|到)\s*(\d+(?:\.\d+)?)/,
            );
            if (range) {
              return Math.max(0.5, Number(range[2]) - Number(range[1]));
            }
            return Number(raw.match(/[\d.]+/)?.[0] || existingShot?.duration || 3);
          })(),
          storyboardSpec: {
            ...(existingShot?.storyboardSpec ?? {}),
            scene: row.scene,
            sceneId: row.sceneId,
            characters: row.characters,
            characterIds: row.characterIds ?? [],
            props: row.props,
            description: row.description,
            action: row.action,
            shotType: row.shotType,
            camera: row.camera || (row as any).cameraAngle || '',
            focalLength: row.focalLength,
            motion: row.cameraMovement,
            composition: row.composition,
            lighting: row.lighting,
            dialogue: row.dialogue,
            dialogueLines: row.dialogueLines || [],
            narration: row.narration,
            sound: row.sound,
            duration: row.duration,
            prompt: row.prompt || row.description,
            storyboardPrompt: row.storyboardPrompt || existingShot?.storyboardPrompt || '',
            videoPrompt: row.videoPrompt || existingShot?.videoPrompt || '',
            videoEffect: row.videoEffect || existingShot?.videoEffect || {},
            animationChain: row.animationChain,
            physicsDetail: row.physicsDetail,
            styleConsistency: row.styleConsistency,
            energyLevel: row.energyLevel,
            transition: row.transition,
          },
          notes: (row as any).notes || (row as any).narration || existingShot?.notes || '',
          imageUrl,
          referenceImageIds: row.referenceImageIds?.length
            ? row.referenceImageIds
            : existingShot?.referenceImageIds || [],
          referenceImages: row.referenceImages?.length
            ? row.referenceImages
            : existingShot?.referenceImages || [],
          storyboardReferenceImages: row.storyboardReferenceImages?.length
            ? row.storyboardReferenceImages
            : existingShot?.storyboardReferenceImages || [],
        };
      }),
    };
  });
}

async function syncStoryboardCardToProject(
  projectId: string,
  payload: Extract<RichCardPayload, { type: 'storyboard_table' }>,
  _cardId: string,
  _meta?: Record<string, unknown>,
) {
  try {
    const store = useProjectStore.getState();
    const data = payload.data as StoryboardTableCardData;
    if (!data?.rows?.length) return true;

    // Convert storyboard table rows to shots grouped by chapter
    const rows = data.rows.map((row: any) => ({
      id: String(row.id ?? row.shotNo ?? genId()),
      shotId: String(row.shotId ?? row.shot_id ?? ''),
      chapterIndex: Number(row.chapterIndex ?? row.chapter_index ?? 0),
      chapterId: String(row.chapterId ?? row.chapter_id ?? ''),
      shotNo: row.shotNo ?? 0,
      description: row.description ?? '',
      prompt: row.prompt ?? row.description ?? '',
      storyboardPrompt: row.storyboardPrompt ?? '',
      videoPrompt: row.videoPrompt ?? '',
      videoEffect: row.videoEffect ?? {},
      imageUrl: row.imageUrl ?? row.image_url ?? '',
      dialogue: row.dialogue ?? '',
      scene: row.scene ?? '',
      sceneId: row.sceneId ?? row.scene_id ?? '',
      characters: row.characters ?? '',
      props: row.props ?? '',
      narration: row.narration ?? '',
      sound: row.sound ?? '',
      shotType: row.shotType ?? '',
      focalLength: row.focalLength ?? '',
      cameraMovement: row.cameraMovement ?? row.motion ?? '',
      composition: row.composition ?? '',
      action: row.action ?? '',
      lighting: row.lighting ?? '',
      animationChain: row.animationChain ?? '',
      physicsDetail: row.physicsDetail ?? '',
      styleConsistency: row.styleConsistency ?? '',
      energyLevel: row.energyLevel ?? '',
      transition: row.transition ?? '',
      promptComposition: row.promptComposition ?? 'legacy',
      characterIds: Array.isArray(row.characterIds)
        ? row.characterIds.map(String)
        : Array.isArray(row.character_ids) ? row.character_ids.map(String) : [],
      characterStageIds: Array.isArray(row.characterStageIds)
        ? row.characterStageIds.map(String)
        : Array.isArray(row.character_stage_ids) ? row.character_stage_ids.map(String) : [],
      referenceImageIds: Array.isArray(row.referenceImageIds)
        ? row.referenceImageIds.map(String)
        : Array.isArray(row.reference_image_ids) ? row.reference_image_ids.map(String) : [],
      referenceImages: Array.isArray(row.referenceImages)
        ? row.referenceImages.map(String)
        : Array.isArray(row.reference_images) ? row.reference_images.map(String) : [],
      referenceSources: Array.isArray(row.storyboardReferenceImages)
        ? row.storyboardReferenceImages
        : [],
      notes: row.notes ?? row.narration ?? '',
      duration: String(row.duration ?? '3s'),
      camera: row.camera ?? row.cameraAngle ?? row.shotType ?? '',
      cameraAngle: row.cameraAngle ?? row.camera ?? '',
    }));

    // Keep multi-chapter plans in their original chapters and create missing
    // chapters when a storyboard card is the first project artifact.
    const nextChapters = storyboardRowsToChapters(
      rows.map((row) => ({
        ...row,
        chapterId: row.chapterId || undefined,
        storyboardReferenceImages: row.referenceSources,
      })),
      store.chapters ?? [],
      data.title || '分镜表',
    );
    if (nextChapters.length > 0) {
      store.setChapters(nextChapters);
    }

    // A confirmed/editable storyboard must be durable even when the card
    // action did not carry an optional requestSync flag.
    const synced = await store.syncChaptersToBackend(projectId);
    if (!synced) return false;

    return true;
  } catch (err) {
    console.error('[syncStoryboardCardToProject] error:', err);
    return false;
  }
}

export function upsertStoryboardTableFromCard(data: any, cardId: string): string | null {
  try {
    const state = useProjectStore.getState();
    const card = useCardStore.getState().getCard(cardId);
    const cardData = (card?.data ?? data?.data ?? {}) as StoryboardTableCardData;
    const rows = cardData.rows ?? [];
    if (rows.length === 0) return null;

    // Build storyboard table rows from card data
    const chapterRowIndexes = new Map<number, number>();
    const tableRows: StoryboardTableRow[] = rows.map((row: any, idx: number) => {
      const chapterIndex = Number(row.chapterIndex ?? row.chapter_index ?? 0);
      const chapterRowIndex = chapterRowIndexes.get(chapterIndex) ?? 0;
      chapterRowIndexes.set(chapterIndex, chapterRowIndex + 1);
      const chapter = state.chapters?.[chapterIndex] as any;
      const sourceShot = chapter?.shots?.find(
        (shot: any) => String(shot.id ?? '') === String(row.shotId ?? row.shot_id ?? ''),
      ) ?? chapter?.shots?.[chapterRowIndex];
      return {
        id: String(row.id ?? row.shotNo ?? `row_${idx}`),
        shotNo: row.shotNo ?? idx + 1,
        shotId: String(sourceShot?.id ?? row.shotId ?? row.shot_id ?? ''),
        chapterIndex,
        chapterId: String(sourceShot?.chapterId ?? chapter?.id ?? row.chapterId ?? ''),
        description: row.description ?? '',
        scene: row.scene ?? '',
        sceneId: String(sourceShot?.sceneId ?? row.sceneId ?? row.scene_id ?? ''),
        characters: typeof row.characters === 'string' ? row.characters : Array.isArray(row.characters) ? row.characters.join(', ') : '',
        characterIds: Array.isArray(sourceShot?.characterIds) && sourceShot.characterIds.length
          ? sourceShot.characterIds.map(String)
          : Array.isArray(row.characterIds)
            ? row.characterIds.map(String)
            : Array.isArray(row.character_ids) ? row.character_ids.map(String) : [],
        characterStageIds: Array.isArray(sourceShot?.characterStageIds) && sourceShot.characterStageIds.length
          ? sourceShot.characterStageIds.map(String)
          : Array.isArray(row.characterStageIds)
            ? row.characterStageIds.map(String)
            : Array.isArray(row.character_stage_ids) ? row.character_stage_ids.map(String) : [],
        props: row.props ?? '',
        dialogue: typeof row.dialogue === 'string' ? row.dialogue : Array.isArray(row.dialogue) ? row.dialogue.join('\n') : '',
        narration: row.narration ?? '',
        sound: row.sound ?? '',
        prompt: String(row.prompt ?? row.description ?? ''),
        storyboardPrompt: String(row.storyboardPrompt ?? row.storyboard_prompt ?? ''),
        videoPrompt: String(row.videoPrompt ?? row.video_prompt ?? ''),
        videoEffect: (
          row.videoEffect
          ?? row.video_effect
          ?? (row.storyboardSpec as Record<string, unknown> | undefined)?.videoEffect
          ?? {}
        ) as Record<string, unknown>,
        cameraAngle: row.cameraAngle ?? row.shotType ?? row.camera ?? '',
        shotType: row.shotType ?? row.cameraAngle ?? row.camera ?? '',
        focalLength: row.focalLength ?? '',
        motion: row.motion ?? row.cameraMovement ?? '',
        lighting: row.lighting ?? '',
        composition: row.composition ?? '',
        action: row.action ?? '',
        animationChain: row.animationChain ?? '',
        physicsDetail: row.physicsDetail ?? '',
        styleConsistency: row.styleConsistency ?? '',
        energyLevel: row.energyLevel ?? '',
        transition: row.transition ?? '',
        duration: row.duration ?? '3s',
        imageUrl: row.imageUrl ?? '',
        storyboardUrl: row.storyboardUrl ?? '',
        storyboardFrames: Array.isArray(row.storyboardFrames) ? row.storyboardFrames : [],
        storyboardModel: row.storyboardModel ?? '',
        storyboardReferenceHash: row.storyboardReferenceHash ?? '',
        storyboardReferenceImages: Array.isArray(sourceShot?.storyboardReferenceImages) && sourceShot.storyboardReferenceImages.length
          ? sourceShot.storyboardReferenceImages
          : Array.isArray(row.storyboardReferenceImages)
            ? row.storyboardReferenceImages
            : Array.isArray(row.referenceSources) ? row.referenceSources : [],
        referenceImageIds: Array.isArray(sourceShot?.referenceImageIds) && sourceShot.referenceImageIds.length
          ? sourceShot.referenceImageIds.map(String)
          : Array.isArray(row.referenceImageIds)
            ? row.referenceImageIds.map(String)
            : Array.isArray(row.reference_image_ids) ? row.reference_image_ids.map(String) : [],
        referenceImages: Array.isArray(row.referenceImages)
          ? row.referenceImages.map(String)
          : Array.isArray(row.reference_images) ? row.reference_images.map(String) : [],
      };
    });

    // Create a storyboardTableNode on the canvas
    const tableNodeId = `storyboard_table_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const canvasNodes = state.canvasNodes ?? [];
    const baseX = canvasNodes.length > 0
      ? Math.max(...canvasNodes.map((n: any) => n.position?.x ?? 0)) + 320
      : 80;
    const baseY = canvasNodes.length > 0
      ? Math.min(...canvasNodes.map((n: any) => n.position?.y ?? 0))
      : 80;

    const tableNode: any = {
      id: tableNodeId,
      type: 'storyboardTableNode',
      position: { x: baseX, y: Math.max(40, baseY) },
      data: {
        type: 'storyboardTableNode',
        title: cardData.title ?? '分镜表',
        rows: tableRows,
        width: 480,
        height: 270,
        aspectRatio: '16:9',
        compact: true,
      },
      selected: false,
    };

    state.setCanvasState([...canvasNodes, tableNode], state.canvasEdges, state.canvasViewport, state.canvasProjectId);
    return tableNodeId;
  } catch (err) {
    console.error('[upsertStoryboardTableFromCard] error:', err);
    return null;
  }
}

export async function handleStoryboardAction(
  action: string,
  payload: RichCardPayload,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, projectStore, send } = ctx;
  const currentCard = cardState.getCard(cardId);
  const currentData = (currentCard?.data ?? payload.data) as Record<string, any>;

  const currentStoryboardData = () => ({
    type: 'storyboard_table' as const,
    data: currentData as StoryboardTableCardData,
  });

  switch (action) {
    case 'storyboard:confirm':
      cardState.setCardStatus(cardId, 'generating');
      if (await syncStoryboardCardToProject(projectId, currentStoryboardData(), cardId, meta)) {
        cardState.updateCardData(cardId, { status: 'confirmed' });
        cardState.setCardStatus(cardId, 'confirmed');
        send('分镜已确认，继续下一步');
      } else {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('分镜已更新，但同步到项目失败，请重试');
      }
      break;

    case 'storyboard:regenerate':
      cardState.setCardStatus(cardId, 'generating');
      // Single storyboard implementation: hand off to the storyboard agent,
      // which emits updated shots and persists them to the project.
      send('请重新生成当前剧本的分镜');
      cardState.setCardStatus(cardId, 'ready');
      break;

    case 'storyboard:update_row':
    case 'storyboard:delete_row':
    case 'storyboard:add_row':
    case 'storyboard:reorder_rows':
      if (!await syncStoryboardCardToProject(projectId, currentStoryboardData(), cardId, meta)) {
        send('分镜修改未能保存，请重试');
      }
      break;

    case 'storyboard:generate_images':
      if (!await syncStoryboardCardToProject(projectId, currentStoryboardData(), cardId, meta)) {
        send('分镜尚未同步成功，已阻止无引用生图');
        break;
      }
      const tableNodeId = upsertStoryboardTableFromCard(currentStoryboardData(), cardId);
      if (tableNodeId) {
        projectStore.generateFromTableRows(
          tableNodeId,
          Array.isArray(meta?.rowIds) ? (meta.rowIds as string[]) : undefined,
        );
      }
      break;
  }
}
