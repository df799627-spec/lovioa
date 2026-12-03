/**
 * 图库卡片（ImageGalleryCard）动作处理器
 *
 * 所有 catch 块使用 ErrorCard 标记替代纯文本错误消息。
 */
import api from '../../../api/client';
import { useProjectStore } from '../../../store/useProjectStore';
import { reportError } from '../../../lib/cardErrorReporter';
import { extractProjectUiState } from '../../../lib/projectMeta';
import { persistProjectUiState } from './projectMetaPersistence';
import type { CardActionContext } from './index';

function collectGalleryImages(projectStore: any): any[] {
  const state = projectStore ?? useProjectStore.getState();
  const chapters = state?.chapters ?? [];
  const confirmedShotIds = new Set(
    extractProjectUiState(state?.project?.requirementData).galleryConfirmedShotIds?.map(String) ?? [],
  );

  return chapters.flatMap((chapter: any) =>
    (chapter.shots ?? [])
      .map((shot: any, index: number) => ({
        ...shot,
        id: shot.id,
        shotId: shot.id,
        url: shot.imageUrl ?? shot.image_url ?? '',
        description: shot.description ?? '',
        status: confirmedShotIds.has(String(shot.id)) ? 'confirmed' as const : 'ready' as const,
        chapterId: chapter.id,
        chapterIndex: chapter.index,
        chapterTitle: chapter.title,
        displayIndex: shot.shotIndex ?? index,
        source: 'shot' as const,
      })),
  );
}

function chaptersToImageGalleryCardData(projectStore: any, page: number): any {
  try {
    const imageShots = collectGalleryImages(projectStore);
    if (imageShots.length === 0) return null;

    // Build gallery images
    const images = imageShots.map((shot: any) => ({
      id: shot.id,
      shotNo: shot.shotIndex ?? shot.displayIndex + 1,
      url: shot.imageUrl ?? shot.image_url ?? '',
      description: shot.description ?? '',
      status: shot.status,
      shotId: shot.id,
      chapterId: shot.chapterId,
      source: 'shot' as const,
    }));

    // Pagination
    const pageSize = 9;
    const totalPages = Math.max(1, Math.ceil(images.length / pageSize));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const startIdx = (currentPage - 1) * pageSize;
    const pageImages = images.slice(startIdx, startIdx + pageSize);

    return {
      title: '分镜图库',
      subtitle: `共 ${images.length} 张图片`,
      images: pageImages,
      status: 'ready' as const,
      currentPage,
      totalPages,
    };
  } catch (err) {
    console.error('[chaptersToImageGalleryCardData] error:', err);
    return null;
  }
}

export async function handleGalleryAction(
  action: string,
  payload: any,
  meta: Record<string, unknown> | undefined,
  ctx: CardActionContext,
) {
  const { projectId, cardId, cardState, projectStore, send, patchCard } = ctx;
  const currentCard = cardState.getCard(cardId);
  const currentData = currentCard?.data ?? payload.data ?? {};

  const getGalleryCurrentPage = () => {
    const page = Number(currentData.currentPage ?? 1);
    return Number.isFinite(page) && page > 0 ? page : 1;
  };

  const refreshGalleryCard = (page = getGalleryCurrentPage()) => {
    const nextGallery = chaptersToImageGalleryCardData(projectStore, page);
    if (!nextGallery) {
      patchCard({
        title: '分镜图库',
        subtitle: '暂无图片',
        images: [],
        status: 'ready',
        currentPage: 1,
        totalPages: 1,
      }, 'ready');
      cardState.setCardStatus(cardId, 'ready');
      return null;
    }
    patchCard(nextGallery, nextGallery.status);
    // Keep the action handler self-contained. ChatPanel's patchCard also
    // updates status, but tests and other callers may provide a lightweight
    // patcher that only persists card data.
    cardState.setCardStatus(cardId, nextGallery.status);
    return nextGallery;
  };

  const ensureBackendShotId = async (image: Record<string, any>): Promise<string> => {
    const shotId = String(image.shotId ?? '').trim();
    // 兼容多种 ID 格式：MongoDB ObjectId (24 hex)、UUID、短 ID 等
    if (shotId && /^[0-9a-f]{24}$/i.test(shotId)) return shotId;
    if (shotId && /^[0-9a-f]{12}$/i.test(shotId)) return shotId;
    if (shotId && /^[a-zA-Z0-9_-]{8,36}$/.test(shotId)) return shotId;
    // 尝试通过 project store 查找对应 shot
    const projectStore = useProjectStore.getState();
    const allShots = projectStore.chapters.flatMap((ch) => ch.shots ?? []);
    const matched = allShots.find((s) => s.id === shotId || s.imageUrl?.includes(shotId));
    if (matched?.id) return matched.id;
    // 记录警告但不阻断——返回原值让后端处理
    console.warn('[ensureBackendShotId] 无法确认 shotId 格式:', shotId);
    return shotId || '';
  };

  const generateShotImage = async (image: Record<string, any>) => {
    const resolvedShotId = await ensureBackendShotId(image);
    if (!resolvedShotId) return null;
    const res = await api.generateShot(resolvedShotId);
    if (res.code === 0 && res.data?.imageUrl) {
      projectStore.setShotImage(resolvedShotId, res.data.imageUrl);
      // ChatPanel passes a Zustand snapshot. Keep that local snapshot current
      // so the card refresh after a batch reflects newly generated URLs.
      if (Array.isArray(projectStore.chapters)) {
        projectStore.chapters = projectStore.chapters.map((chapter: any) => ({
          ...chapter,
          shots: (chapter.shots ?? []).map((shot: any) => (
            String(shot.id) === resolvedShotId
              ? { ...shot, imageUrl: res.data.imageUrl, status: 'completed' }
              : shot
          )),
        }));
      }
      return res.data.imageUrl;
    }
    throw new Error(res.message || '图片生成失败');
  };

  switch (action) {
    case 'gallery:regenerate_all': {
      try {
        const images = collectGalleryImages(projectStore);
        if (images.length === 0) {
          refreshGalleryCard();
          send('当前没有可重新生成的图片');
          break;
        }
        cardState.setCardStatus(cardId, 'generating');
        const results = await Promise.allSettled(images.map((img: any) => generateShotImage(img)));
        const successCount = results.filter((r) => r.status === 'fulfilled' && r.value).length;
        refreshGalleryCard();
        send(`图片已重新生成 (${successCount}/${images.length})`);
      } catch (e) {
        console.error('gallery regenerate all error:', e);
        refreshGalleryCard();
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '图片重新生成'));
      }
      break;
    }

    case 'gallery:regenerate_image': {
      const imageId = String(meta?.imageId ?? '').trim();
      const images = Array.isArray(currentData.images) ? currentData.images : [];
      const image = images.find((img: any) => img.id === imageId || img.shotId === imageId);
      if (!image) { send('未找到要重新生成的图片'); return; }
      try {
        const imageUrl = await generateShotImage(image);
        if (!imageUrl) throw new Error('图片生成未返回地址');
        const refreshed = refreshGalleryCard();
        if (refreshed) patchCard(refreshed, refreshed.status);
        send('图片已重新生成');
      } catch (e) {
        send(reportError(e, '图片生成'));
      }
      break;
    }

    case 'gallery:confirm_all': {
      const images = collectGalleryImages(projectStore);
      const confirmableShotIds = Array.from(new Set(
        images
          .filter((image: any) => Boolean(String(image.url ?? image.imageUrl ?? '').trim()))
          .map((image: any) => String(image.shotId ?? image.id ?? '').trim())
          .filter(Boolean),
      ));
      if (confirmableShotIds.length === 0) {
        refreshGalleryCard();
        send('当前没有可确认的图片');
        break;
      }

      cardState.setCardStatus(cardId, 'generating');
      try {
        const results = await Promise.allSettled(
          confirmableShotIds.map(async (shotId: string) => {
            const response = await api.updateShot(shotId, { status: 'completed' });
            if (response?.code !== 0) {
              throw new Error(response?.message || '图片确认失败');
            }
            return shotId;
          }),
        );
        const successfulShotIds = results.flatMap((result) => (
          result.status === 'fulfilled' ? [result.value] : []
        ));
        const successSet = new Set(successfulShotIds);
        const existing = extractProjectUiState(projectStore.project?.requirementData)
          .galleryConfirmedShotIds?.map(String) ?? [];
        const confirmedShotIds = Array.from(new Set([...existing, ...successfulShotIds]));

        if (successfulShotIds.length > 0) {
          await persistProjectUiState(projectId, {
            galleryConfirmedShotIds: confirmedShotIds,
          });
        }

        const allSucceeded = successfulShotIds.length === confirmableShotIds.length;
        const refreshed = refreshGalleryCard();
        if (refreshed) {
          patchCard({
            ...refreshed,
            images: refreshed.images.map((image: any) => (
              successSet.has(String(image.shotId ?? image.id ?? '').trim())
                ? { ...image, status: 'confirmed' }
                : image
            )),
            confirmedImageIds: confirmedShotIds,
          }, allSucceeded ? 'confirmed' : 'ready');
        } else {
          const currentImages = Array.isArray(currentData.images) ? currentData.images : [];
          patchCard({
            ...currentData,
            images: currentImages.map((image: any) => (
              successSet.has(String(image.shotId ?? image.id ?? '').trim())
                ? { ...image, status: 'confirmed' }
                : image
            )),
            confirmedImageIds: confirmedShotIds,
          }, allSucceeded ? 'confirmed' : 'ready');
        }
        cardState.setCardStatus(cardId, allSucceeded ? 'confirmed' : 'ready');
        send(`图片确认完成 (${successfulShotIds.length}/${confirmableShotIds.length})`);
      } catch (e) {
        console.error('gallery confirm all error:', e);
        refreshGalleryCard();
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '图片确认'));
      }
      break;
    }

    case 'gallery:confirm_image': {
      const imageId = String(meta?.imageId ?? '').trim();
      const images = Array.isArray(currentData.images) ? currentData.images : [];
      const image = images.find((item: any) => item.id === imageId || item.shotId === imageId);
      if (!String(image?.url ?? image?.imageUrl ?? '').trim()) {
        send('该镜头尚未生成图片');
        break;
      }
      const shotId = String(image?.shotId ?? image?.id ?? '').trim();
      if (!shotId) {
        send('未找到要确认的图片');
        break;
      }
      try {
        const existing = extractProjectUiState(projectStore.project?.requirementData)
          .galleryConfirmedShotIds?.map(String) ?? [];
        const confirmedShotIds = Array.from(new Set([...existing, shotId]));
        await api.updateShot(shotId, { status: 'completed' });
        await persistProjectUiState(projectId, { galleryConfirmedShotIds: confirmedShotIds });
        const nextImages = images.map((item: any) => (
          item.id === imageId || item.shotId === imageId
            ? { ...item, status: 'confirmed' }
            : item
        ));
        const allConfirmed = nextImages.length > 0 && nextImages.every((item: any) => item.status === 'confirmed');
        patchCard({ images: nextImages, confirmedImageId: imageId }, allConfirmed ? 'confirmed' : 'ready');
      } catch (e) {
        console.error('gallery confirm image error:', e);
        send(reportError(e, '图片确认'));
      }
      break;
    }

    case 'gallery:page_change': {
      const page = Number(meta?.page ?? 1);
      const refreshed = refreshGalleryCard(page);
      if (refreshed) patchCard(refreshed, refreshed.status);
      break;
    }

    case 'gallery:generate_more': {
      try {
        const images = collectGalleryImages(projectStore);
        const cardConfirmedShotIds = new Set(
          (Array.isArray(currentData.images) ? currentData.images : [])
            .filter((image: any) => image.status === 'confirmed')
            .map((image: any) => String(image.shotId ?? image.id ?? '').trim())
            .filter(Boolean),
        );
        const pendingImages = images.filter((img: any) => (
          img.status !== 'confirmed'
          && !cardConfirmedShotIds.has(String(img.shotId ?? img.id ?? '').trim())
        ));
        if (pendingImages.length === 0) {
          refreshGalleryCard();
          send(images.length === 0 ? '当前没有可生成的图片' : '没有待生成的图片');
          break;
        }
        cardState.setCardStatus(cardId, 'generating');
        const results = await Promise.allSettled(
          pendingImages.map((img: any) => generateShotImage(img)),
        );
        const successCount = results.filter((r) => r.status === 'fulfilled' && r.value).length;
        refreshGalleryCard();
        send(`图片已生成 (${successCount}/${pendingImages.length})`);
      } catch (e) {
        console.error('gallery generate more error:', e);
        refreshGalleryCard();
        cardState.setCardStatus(cardId, 'ready');
        send(reportError(e, '图片生成'));
      }
      break;
    }
  }
}
