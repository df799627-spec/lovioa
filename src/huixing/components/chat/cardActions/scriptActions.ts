/**
 * 剧本卡片（ScriptCard）动作处理器
 *
 * 所有 catch 块使用 ErrorCard 标记替代纯文本错误消息。
 */
import api from '../../../api/client';
import { useProjectStore } from '../../../store/useProjectStore';
import { useCardStore } from '../../../store/useCardStore';
import { reportError } from '../../../lib/cardErrorReporter';
import type { ScriptCardData } from '../cards/ScriptCard';
import type { RichCardPayload } from '../cards/RichCardRenderer';
import type { CardActionContext } from './index';

function parseSplitScriptParagraphs(content: string): string[] {
  const text = content.trim();
  if (!text) return [];
  const scriptPart = text.replace(/\n?【?分段依据】?[\s\S]*$/u, '').trim();
  const paragraphs = scriptPart.split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean);
  return paragraphs.length > 0 ? paragraphs : [scriptPart];
}

function buildScriptRegenerationSource(data: ScriptCardData): string {
  const lines: string[] = [];
  for (const ch of data.chapters) {
    lines.push(`# ${ch.title}`);
    lines.push(ch.content);
    lines.push('');
  }
  return lines.join('\n');
}

function rebuildScriptCardData(
  current: ScriptCardData,
  paragraphs: string[],
  targetChapterId?: string,
): ScriptCardData | null {
  if (paragraphs.length === 0) return null;
  const chapters = current.chapters.map((ch, i) => {
    if (targetChapterId && ch.id !== targetChapterId) return ch;
    if (!targetChapterId) {
      // regenerate_all: 按章节索引分配段落
      const content = paragraphs[i] ?? paragraphs[paragraphs.length - 1] ?? '';
      return { ...ch, content, confirmed: false };
    }
    // regenerate_chapter: 目标章节使用全部段落
    return { ...ch, content: paragraphs.join('\n\n'), confirmed: false };
  });
  return { ...current, chapters, status: 'ready' };
}

async function syncScriptCardToProject(
  projectId: string,
  payload: Extract<RichCardPayload, { type: 'script' }>,
  cardId: string,
  convertToStoryboard?: boolean,
  dataOverride?: ScriptCardData,
  send?: (text: string, options?: { internalContext?: Record<string, unknown> }) => void,
): Promise<boolean> {
  try {
    const store = useProjectStore.getState();
    // Use the explicit post-patch data when provided; otherwise read the latest card.
    const cardState = useCardStore.getState();
    const latestCard = cardState.cards[cardId];
    const data = (dataOverride ?? latestCard?.data ?? payload.data) as ScriptCardData;
    if (!data?.chapters?.length) return true;

    // Update chapter text without dropping storyboard shots already present in
    // the project store. Script edits must not erase downstream work.
    const existingChapters = Array.isArray(store.chapters) ? store.chapters : [];
    const chapters = data.chapters.map((ch, idx) => {
      const existing = existingChapters.find((candidate: any) => (
        String(candidate.id ?? '') === String(ch.id ?? '')
        || Number(candidate.index) === idx
        || (candidate.title && candidate.title === ch.title)
      ));
      return {
        id: existing?.id ?? ch.id,
        index: idx,
        title: ch.title,
        description: ch.content,
        shots: Array.isArray(existing?.shots) ? existing.shots : [],
      };
    });
    const scriptPayload = (
      !dataOverride && typeof data.contentMarkdown === 'string' && data.contentMarkdown.trim()
        ? data.contentMarkdown
        : {
            title: data.title,
            chapters: data.chapters.map((ch) => ({
              title: ch.title,
              content: ch.content,
            })),
          }
    );

    const updateRes = await api.updateScript(projectId, scriptPayload);
    if (updateRes.code !== 0) {
      return false;
    }

    // Update project store chapters when the runtime store exposes the method.
    if (typeof store.setChapters === 'function') {
      store.setChapters(chapters);
    }

    // Update project metadata
    if (store.project && typeof store.setProject === 'function') {
      store.setProject({
        ...store.project,
        chapterCount: chapters.length,
      });
    }

    // Sync canvas from chapters
    if (typeof store.syncCanvasFromChapters === 'function') {
      store.syncCanvasFromChapters({ persist: true });
    }

    // If convertToStoryboard is set, hand the just-synced script to the
    // storyboard agent. There is a single storyboard implementation (the
    // delegate_storyboard_task subagent); no synchronous REST planner exists.
    if (convertToStoryboard) {
      send?.('请为当前剧本生成分镜');
      if (typeof store.loadChapters === 'function') {
        await store.loadChapters();
      }
    }

    return true;
  } catch (err) {
    console.error('[syncScriptCardToProject] error:', err);
    return false;
  }
}

export async function handleScriptAction(
  action: string,
  payload: RichCardPayload,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send, patchCard } = ctx;
  const currentCard = cardState.getCard(cardId);
  const currentData = (currentCard?.data ?? payload.data) as Record<string, any>;

  switch (action) {
    case 'script:confirm_all':
      cardState.setCardStatus(cardId, 'generating');
      if (await syncScriptCardToProject(projectId, payload as Extract<RichCardPayload, { type: 'script' }>, cardId, false)) {
        cardState.setCardStatus(cardId, 'confirmed');
      } else {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('剧本已更新，但同步到项目失败，请重试');
      }
      break;

    case 'script:convert_to_storyboard':
      cardState.setCardStatus(cardId, 'generating');
      if (!await syncScriptCardToProject(projectId, payload as Extract<RichCardPayload, { type: 'script' }>, cardId, true, undefined, send)) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'error');
        send('剧本已更新，但无法进入分镜流程，请重试');
      } else {
        patchCard({ ...currentData, status: 'confirmed' }, 'confirmed');
        send('剧本已转换为分镜');
      }
      break;

    case 'script:confirm_chapter':
      cardState.setCardStatus(cardId, 'generating');
      if (await syncScriptCardToProject(projectId, payload as Extract<RichCardPayload, { type: 'script' }>, cardId, false)) {
        const latestData = (useCardStore.getState().cards[cardId]?.data ?? currentData) as ScriptCardData;
        const allConfirmed = latestData.chapters.length > 0
          && latestData.chapters.every((chapter) => chapter.confirmed);
        cardState.setCardStatus(cardId, allConfirmed ? 'confirmed' : 'ready');
      } else {
        cardState.setCardStatus(cardId, 'error');
        cardState.updateCardData(cardId, { status: 'ready' });
        send('章节已更新，但同步到项目失败，请重试');
      }
      break;

    case 'script:regenerate_all':
      cardState.setCardStatus(cardId, 'generating');
      try {
        const sourceText = buildScriptRegenerationSource(currentData as ScriptCardData);
        const response = await api.executeAiAction(projectId, 'split_script', { content: sourceText });
        const resultText = typeof response.data === 'object'
          ? JSON.stringify(response.data)
          : String(response.data ?? '');
        const paragraphs = parseSplitScriptParagraphs(resultText);
        const nextData = rebuildScriptCardData(currentData as ScriptCardData, paragraphs);
        if (!nextData) throw new Error('未生成有效剧本分段');
        patchCard(nextData, 'ready');
        if (!await syncScriptCardToProject(
          projectId,
          { ...(payload as Extract<RichCardPayload, { type: 'script' }>), data: nextData },
          cardId,
          false,
          nextData,
        )) {
          patchCard(nextData, 'ready');
          send('剧本已重新生成，但同步到项目失败，请重试');
          break;
        }
        send('剧本已重新生成');
      } catch (e) {
        console.error('script regenerate all error:', e);
        patchCard({ ...currentData, status: 'ready' }, 'ready');
        send(reportError(e, '剧本重新生成'));
      }
      break;

    case 'script:regenerate_chapter':
      cardState.setCardStatus(cardId, 'generating');
      try {
        const chapterId = String(meta?.chapterId ?? '').trim();
        const targetChapter = Array.isArray((currentData as ScriptCardData).chapters)
          ? (currentData as ScriptCardData).chapters.find((ch) => ch.id === chapterId)
          : null;
        if (!targetChapter) {
          patchCard(currentData, 'ready');
          send('未找到要重新生成的章节');
          return;
        }

        const response = await api.executeAiAction(projectId, 'split_script', {
          content: buildScriptRegenerationSource({
            ...(currentData as ScriptCardData),
            chapters: [targetChapter],
          }),
        });
        const resultText = typeof response.data === 'object'
          ? JSON.stringify(response.data)
          : String(response.data ?? '');
        const paragraphs = parseSplitScriptParagraphs(resultText);
        const nextData = rebuildScriptCardData(currentData as ScriptCardData, paragraphs, chapterId);
        if (!nextData) throw new Error('未生成有效章节内容');
        patchCard(nextData, 'ready');
        if (!await syncScriptCardToProject(
          projectId,
          { ...(payload as Extract<RichCardPayload, { type: 'script' }>), data: nextData },
          cardId,
          false,
          nextData,
        )) {
          patchCard(nextData, 'ready');
          send('章节已重新生成，但同步到项目失败，请重试');
          break;
        }
        send('章节已重新生成');
      } catch (e) {
        console.error('script regenerate chapter error:', e);
        patchCard({ ...currentData, status: 'ready' }, 'ready');
        send(reportError(e, '章节重新生成'));
      }
      break;

    case 'script:edit_chapter':
      if (!await syncScriptCardToProject(
        projectId,
        payload as Extract<RichCardPayload, { type: 'script' }>,
        cardId,
        false,
      )) {
        cardState.setCardStatus(cardId, 'ready');
        send('章节已修改，但同步到项目失败，请重试');
      }
      break;

    case 'script:add_chapter':
      if (!await syncScriptCardToProject(
        projectId,
        payload as Extract<RichCardPayload, { type: 'script' }>,
        cardId,
        false,
      )) {
        cardState.setCardStatus(cardId, 'ready');
        send('章节已新增，但同步到项目失败，请重试');
      }
      break;
  }
}
