/**
 * 其他卡片动作处理器：通用、导出、视频、模板、确认、进度等
 *
 * 所有 catch 块使用 ErrorCard 标记替代纯文本错误消息。
 */
import api from '../../../api/client';
import { reportError } from '../../../lib/cardErrorReporter';
import { persistProjectUiState } from './projectMetaPersistence';
import { previewPanelFromHref } from '../cards/linkCards';
import type { CardActionContext } from './index';

function isDurableDownloadUrl(url: string): boolean {
  return Boolean(url)
    && !url.startsWith('blob:')
    && !url.startsWith('data:');
}

export async function handleOtherAction(
  action: string,
  payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, send } = ctx;

  switch (action) {
    case 'link:open': {
      const href = String(meta?.href ?? payload?.data?.href ?? '').trim();
      const panel = String(meta?.panel ?? previewPanelFromHref(href) ?? '').trim();
      const filePaths = Array.isArray(meta?.filePaths)
        ? meta.filePaths.map((path) => String(path || '').trim()).filter(Boolean)
        : [];
      if (panel) {
        if (panel === 'novel' && filePaths.length > 0) {
          const loadDocumentContent = ctx.projectStore?.loadProjectDocumentContent;
          if (typeof loadDocumentContent === 'function') {
            await Promise.all(
              filePaths.map((filePath) => loadDocumentContent(projectId, { filePath })),
            );
          }
        }
        window.dispatchEvent(new CustomEvent('comic:open-preview', {
          detail: {
            panel,
            projectId,
            ...(filePaths.length > 0 ? { filePaths } : {}),
            ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
            ...(ctx.timelineItemId ? { messageId: ctx.timelineItemId } : {}),
            ...(meta?.skillId ? { skillId: meta.skillId } : {}),
            ...(meta?.title ? { title: meta.title } : {}),
          },
        }));
      }
      break;
    }

    case 'skill:preview': {
      const skillId = String(meta?.skillId || payload?.data?.skill_id || payload?.data?.skillId || '').trim();
      if (!skillId) {
        send('当前卡片没有可预览的 Skill');
        return;
      }
      window.dispatchEvent(new CustomEvent('comic:open-preview', {
        detail: {
          panel: 'skill',
          projectId,
          ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
          ...(ctx.timelineItemId ? { messageId: ctx.timelineItemId } : {}),
          skillId,
          title: String(meta?.title || payload?.data?.title || '').trim() || undefined,
        },
      }));
      break;
    }

    case 'artifact:preview': {
      const panel = String(meta?.panel ?? payload?.data?.previewPanel ?? '').trim();
      if (panel) {
        try {
          if (typeof ctx.projectStore?.fetchProject === 'function') {
            await ctx.projectStore.fetchProject(projectId);
          }
        } catch (error) {
          // The local project snapshot is still usable if refresh fails.
          console.warn('artifact preview project refresh skipped:', error);
        }
        window.dispatchEvent(new CustomEvent('comic:open-preview', {
          detail: {
            panel,
            projectId,
            ...(ctx.sessionId ? { sessionId: ctx.sessionId } : {}),
            ...(ctx.timelineItemId ? { messageId: ctx.timelineItemId } : {}),
          },
        }));
      }
      break;
    }

    case 'confirm:select': {
      const optionId = String(meta?.optionId ?? '').trim();
      const customValue = String(meta?.customValue ?? '').trim();
      if (optionId) {
        if (customValue) {
          cardState.updateCardData(cardId, {
            selectedId: optionId,
            customValue,
            status: 'confirmed',
          });
          cardState.setCardStatus(cardId, 'confirmed');
          send('已记录你的自定义要求，我会按这个方向继续。', {
            internalContext: {
              type: 'confirm_selection',
              cardId,
              optionId,
              customValue,
            },
          });
        } else {
          cardState.updateCardData(cardId, { selectedId: optionId });
        }
      }
      break;
    }

    case 'error:retry':
      send('请重试上一步操作');
      break;

    case 'error:dismiss':
      cardState.removeCard(cardId);
      break;

    case 'error:feedback': {
      send('感谢您的反馈！');
      // 标记卡片已反馈，隐藏反馈按钮
      cardState.updateCardData(cardId, { feedbackSubmitted: true });
      break;
    }

    case 'template:select': {
      const templateId = String(meta?.templateId ?? '').trim();
      if (templateId) {
        cardState.updateCardData(cardId, { selectedId: templateId });
        send('已选择模板');
      }
      break;
    }

    case 'video:download': {
      const card = cardState.getCard(cardId);
      const videoUrl = String(card?.data?.videoUrl ?? '').trim();
      if (videoUrl) {
        const a = document.createElement('a');
        a.href = videoUrl;
        a.download = 'preview.mp4';
        a.click();
      } else {
        send('暂无可下载的视频地址');
      }
      break;
    }

    case 'video:regenerate':
      cardState.setCardStatus(cardId, 'generating');
      cardState.updateCardData(cardId, { status: 'generating' });
      try {
        const res = await api.executeAiAction(projectId, 'gen_video', {});
        if (res.code === 0 && res.data?.videoUrl) {
          cardState.updateCardData(cardId, { videoUrl: res.data.videoUrl, status: 'ready' });
          await persistProjectUiState(projectId, {
            videoUrl: res.data.videoUrl,
            videoConfirmed: false,
          });
          cardState.setCardStatus(cardId, 'ready');
          send('视频已重新生成');
        } else {
          cardState.updateCardData(cardId, { status: 'ready' });
          cardState.setCardStatus(cardId, 'ready');
          send(res.message || '视频重新生成失败');
        }
      } catch (e) {
        console.error('video regenerate error:', e);
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '视频生成'));
      }
      break;

    case 'video:confirm':
      try {
        const card = cardState.getCard(cardId);
        const videoUrl = String(card?.data?.videoUrl ?? '').trim();
        if (!videoUrl) {
          send('暂无可确认的视频');
          return;
        }
        await persistProjectUiState(projectId, {
          videoUrl,
          videoConfirmed: true,
          videoConfirmedAt: Date.now(),
        });
        cardState.updateCardData(cardId, { status: 'confirmed' });
        cardState.setCardStatus(cardId, 'confirmed');
        send('视频已确认');
      } catch (e) {
        cardState.updateCardData(cardId, { status: 'ready' });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '视频确认'));
      }
      break;

    case 'export:format': {
      const formatId = String(meta?.formatId ?? payload?.formatId ?? '').trim();
      if (formatId) {
        cardState.updateCardData(cardId, { selectedFormat: formatId });
        void persistProjectUiState(projectId, { selectedExportFormat: formatId }).catch((e) => {
          console.warn('export format persist failed:', e);
        });
      }
      break;
    }

    case 'export:download': {
      const card = cardState.getCard(cardId);
      const downloadUrl = String(card?.data?.downloadUrl ?? '').trim();
      const exportFormat = String(
        meta?.formatId
          ?? card?.data?.selectedFormat
          ?? payload?.formatId
          ?? payload?.data?.selectedFormat
          ?? 'mp4',
      ).trim() || 'mp4';
      const triggerDownload = (url: string, filename: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
      if (downloadUrl) {
        triggerDownload(downloadUrl, `export.${exportFormat}`);
        send('下载已开始');
        return;
      }
      // 没有 downloadUrl 时回退到服务端请求
      try {
        if (exportFormat === 'mp4') {
          const generation = await api.generateAnimatic(projectId, {});
          const generationId = String(
            generation.data?.id ?? generation.data?.generation_id ?? generation.data?.generationId ?? '',
          );
          if (!generationId) throw new Error('视频生成任务创建失败');
          let result: any = null;
          for (let attempt = 0; attempt < 60; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            const status = await api.getAnimaticStatus(projectId, generationId);
            const state = String(status.data?.status ?? '').toLowerCase();
            if (state === 'error') throw new Error(status.message || '视频生成失败');
            if (state === 'completed') {
              result = await api.getAnimaticResult(projectId, generationId);
              break;
            }
          }
          if (!result) throw new Error('视频生成超时，请稍后重试');
          const videoUrl = String(result?.data?.videoUrl ?? result?.data?.video_url ?? '').trim();
          if (!videoUrl) throw new Error('视频生成完成但没有下载地址');
          triggerDownload(videoUrl, 'export.mp4');
          await persistProjectUiState(projectId, {
            videoUrl,
            videoConfirmed: true,
            videoConfirmedAt: Date.now(),
          });
          send('导出成功，下载已开始');
          return;
        }
        const res = await api.downloadExportProject(projectId, exportFormat);
        if (res.code === 0 && res.data) {
          const url = String(res.data.downloadUrl || '').trim();
          if (!url) throw new Error('导出成功但没有下载地址');
          triggerDownload(url, res.data.filename || `export.${exportFormat}`);
          await persistProjectUiState(projectId, {
            selectedExportFormat: exportFormat,
            ...(isDurableDownloadUrl(url) ? { exportDownloadUrl: url } : {}),
          });
          send('导出成功，下载已开始');
        } else {
          send('导出失败，请稍后重试');
        }
      } catch (e) {
        console.error('export download error:', e);
        send(reportError(e, '导出'));
      }
      break;
    }

    case 'export:share': {
      try {
        const res = await api.createShareLink(projectId, { isEditable: false, expiresIn: 24 });
        if (res.code === 0 && res.data?.token) {
          const shareUrl = `${window.location.origin}/share/${res.data.token}`;
          await navigator.clipboard.writeText(shareUrl);
          send('分享链接已复制到剪贴板');
        } else {
          send('分享链接生成失败');
        }
      } catch (e) {
        console.error('export share error:', e);
        send(reportError(e, '分享链接生成'));
      }
      break;
    }

    case 'progress:stage_click': {
      const stageId = String(meta?.stageId ?? '').trim();
      if (stageId) cardState.updateCardData(cardId, { activeStage: stageId });
      break;
    }

    case 'requirement:submit': {
      const currentCard = cardState.getCard(cardId);
      if (currentCard?.data?.status === 'submitting') {
        return;
      }
      const answers = (meta?.answers ?? payload?.answers ?? {}) as Record<string, {
        selected: string | string[];
        custom?: string;
      }>;
      const title = String(meta?.title ?? payload?.title ?? cardState.getCard(cardId)?.data?.title ?? '').trim();
      const previous = cardState.getCard(cardId);
      cardState.updateCardData(cardId, { answers, status: 'submitting' });
      cardState.setCardStatus(cardId, 'generating');
      try {
        await persistProjectUiState(projectId, {
          requirementAnswers: {
            [cardId]: {
              title,
              answers,
              submittedAt: Date.now(),
            },
          },
        });
        cardState.updateCardData(cardId, { answers, status: 'submitted' });
        cardState.setCardStatus(cardId, 'confirmed');
        const internalContext: Record<string, unknown> = {
          type: 'requirement_submission',
          cardId,
          title,
          answers,
        };
        send('需求已提交', { internalContext });
      } catch (e) {
        cardState.updateCardData(cardId, {
          ...(previous?.data ?? {}),
          status: 'ready',
        });
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '需求保存'));
      }
      break;
    }

    case 'task:submit': {
      const tasks = meta?.tasks ?? payload?.tasks ?? [];
      cardState.updateCardData(cardId, { tasks, status: 'submitted' });
      cardState.setCardStatus(cardId, 'confirmed');
      send('任务状态已更新，我会继续处理。', {
        internalContext: {
          type: 'task_submission',
          cardId,
          tasks,
        },
      });
      break;
    }

    default:
      console.warn('未处理的卡片动作:', action);
  }
}
