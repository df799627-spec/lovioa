/**
 * 技能设计师（SkillDesignCard）动作处理器
 *
 * 处理 skill_design:generate / create / regenerate
 */
import api from '../../../api/client';
import { reportError } from '../../../lib/cardErrorReporter';
import type { CardActionContext } from './dispatch';

export async function handleSkillDesignAction(
  action: string,
  _payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send } = ctx;

  switch (action) {
    case 'skill_design:generate': {
      const idea = String(meta?.idea ?? '');
      const genre = String(meta?.genre ?? '');
      const style = String(meta?.style ?? '');
      if (!idea) return;

      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      try {
        // 调用 AI 设计技能方案
        const res = await api.executeAiAction(projectId, 'design_skill', {
          projectId,
          idea,
          genre,
          style,
        });
        if (res.code === 0 && res.data) {
          cardState.updateCardData(cardId, {
            status: 'ready',
            currentStep: '确认',
            design: res.data.design || {
              name: res.data.name || '',
              description: res.data.description || '',
              category: res.data.category || 'custom',
              tags: res.data.tags || [],
              userGuide: res.data.userGuide || '',
              behaviorGuide: res.data.behaviorGuide || '',
              promptOverrides: res.data.prompt_overrides || {},
            },
            idea,
            genre,
            style,
          });
          cardState.setCardStatus(cardId, 'ready');
          send('技能设计方案已生成');
        } else {
          send(res.message || '设计失败');
          cardState.updateCardData(cardId, { status: 'ready' });
          cardState.setCardStatus(cardId, 'ready');
        }
      } catch (e) {
        console.error('skill design error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '技能设计'));
      }
      break;
    }

    case 'skill_design:create': {
      const design = meta?.design as Record<string, any> | undefined;
      if (!design) return;

      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      try {
        const res = await api.createSkill({
          name: design.name,
          description: design.description,
          category: design.category || 'custom',
          user_guide: design.userGuide || '',
          prompt_overrides: design.promptOverrides || {},
        });
        if (res.code === 0) {
          const createdSkillId = String(res.data?.id || res.data?.skill_id || '').trim();
          cardState.updateCardData(cardId, {
            status: 'created',
            ...(createdSkillId ? { skillId: createdSkillId } : {}),
          });
          cardState.setCardStatus(cardId, 'confirmed');
          send(`技能「${design.name}」已创建成功！`);
        } else {
          send(res.message || '创建失败');
          cardState.updateCardData(cardId, { status: 'ready' });
          cardState.setCardStatus(cardId, 'ready');
        }
      } catch (e) {
        console.error('skill create error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '技能创建'));
      }
      break;
    }

    case 'skill_design:preview': {
      const skillId = String(meta?.skillId || '').trim();
      if (!skillId) return;
      window.dispatchEvent(new CustomEvent('comic:open-preview', {
        detail: {
          panel: 'skill',
          projectId,
          ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
          ...(ctx.timelineItemId ? { messageId: ctx.timelineItemId } : {}),
          skillId,
          title: String(meta?.title || '').trim() || undefined,
        },
      }));
      break;
    }

    case 'skill_design:regenerate': {
      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, {
        status: 'editing',
        currentStep: '定位',
        design: undefined,
      });
      cardState.setCardStatus(cardId, 'ready');
      send('好的，重新开始设计');
      break;
    }

    default:
      console.warn('未处理的 skill_design 动作:', action);
  }
}
