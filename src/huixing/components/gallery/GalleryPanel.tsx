import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useProjectStore } from '../../store/useProjectStore';
import type { Shot, ShotContainerData } from '../../types';
import FullscreenSlideshow from './FullscreenSlideshow';
import api from '../../api/client';

interface GalleryItem {
  id: string;
  imageUrl: string;
  title: string;
  description: string;
  chapterTitle: string;
  shotIndex: number;
  globalIndex: number;
  status: Shot['status'];
  nodeId: string;
  shotId: string;
}

function StatusBadge({ status }: { status: Shot['status'] }) {
  const config: Record<Shot['status'], { label: string; className: string }> = {
    pending: { label: '待生成', className: 'bg-[var(--color-warning-muted)] text-[var(--color-warning)]' },
    generating: { label: '生成中', className: 'bg-[var(--color-info-muted)] text-[var(--color-info)]' },
    completed: { label: '完成', className: 'bg-[var(--color-success-muted)] text-[var(--color-success)]' },
    failed: { label: '失败', className: 'bg-[var(--color-danger-muted)] text-[var(--color-danger)]' },
  };
  const c = config[status];
  return (
    <span className={`px-1.5 py-0.5 rounded-[var(--r-sm)] text-xs ${c.className}`}>
      {c.label}
    </span>
  );
}

interface GalleryCardProps {
  item: GalleryItem;
  idx: number;
  onOpenSlideshow: (index: number) => void;
  isDragging?: boolean;
}

function GalleryCard({ item, idx, onOpenSlideshow, isDragging: _isDragging }: GalleryCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isSortableDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="relative"
    >
      <button
        type="button"
        onClick={() => onOpenSlideshow(idx)}
        className="group relative aspect-[9/16] w-full rounded-[var(--r-sm)] overflow-hidden border border-[var(--color-workspace-border)] bg-[var(--color-workspace-hover)] transition-all duration-150 hover:border-[var(--color-border-strong)] hover:shadow-lg cursor-pointer"
      >
        <img
          src={item.imageUrl}
          alt={item.title}
          className="w-full h-full object-cover pointer-events-none"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-[var(--color-media-caption-gradient)] opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="absolute bottom-0 left-0 right-0 p-2">
            <div className="text-xs font-medium text-[var(--color-media-text-primary)] truncate">{item.title}</div>
            {item.description && (
              <div className="text-xs text-[var(--color-media-text-secondary)] line-clamp-2 mt-0.5">{item.description}</div>
            )}
          </div>
        </div>
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <StatusBadge status={item.status} />
        </div>
        <div className="absolute top-2 left-2 w-5 h-5 rounded-[var(--r-full)] bg-[var(--color-media-overlay)] flex items-center justify-center text-xs text-[var(--color-media-text-primary)] font-medium">
          {item.globalIndex + 1}
        </div>
      </button>
    </div>
  );
}

export default function GalleryPanel() {
  const canvasNodes = useProjectStore((s) => s.canvasNodes);
  const chapters = useProjectStore((s) => s.chapters);
  const setSelectedShotId = useProjectStore((s) => s.setSelectedShotId);
  const setRightPanel = useProjectStore((s) => s.setRightPanel);

  const [slideshowIndex, setSlideshowIndex] = useState<number | null>(null);
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [isAiSorting, setIsAiSorting] = useState(false);
  const [aiSortResult, setAiSortResult] = useState<{
    suggested_order: string[];
    reasons: { shot_id: string; reason: string }[];
    summary: string;
  } | null>(null);
  const project = useProjectStore((s) => s.project);

  // Configure DnD sensors
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Extract gallery items from shotContainer nodes
  const galleryItems: GalleryItem[] = useMemo(() => {
    const items: GalleryItem[] = [];

    // First, collect all shotContainer nodes with imageUrl
    const shotContainers = canvasNodes.filter(
      (node) => node.type === 'shotContainer' && (node.data as ShotContainerData)?.imageUrl
    );

    // Sort by position (left-to-right, top-to-bottom layout order)
    const sortedContainers = [...shotContainers].sort((a, b) => {
      const ax = a.position?.x ?? 0;
      const ay = a.position?.y ?? 0;
      const bx = b.position?.x ?? 0;
      const by = b.position?.y ?? 0;
      // Sort by y first (rows), then by x (columns)
      if (Math.abs(ay - by) > 100) return ay - by;
      return ax - bx;
    });

    // Build gallery items
    let globalIndex = 0;
    for (const node of sortedContainers) {
      const data = node.data as ShotContainerData;
      if (!data?.imageUrl) continue;

      // Find matching chapter and shot info
      let chapterTitle = '未分类';
      let shotIndex = 0;

      // Try to find matching shot in chapters
      const shotId = data.shotId || node.id;
      for (const chapter of chapters) {
        const shotIdx = chapter.shots.findIndex((s) => s.id === shotId);
        if (shotIdx >= 0) {
          chapterTitle = chapter.title;
          shotIndex = shotIdx;
          break;
        }
      }

      items.push({
        id: node.id,
        nodeId: node.id,
        shotId,
        imageUrl: data.imageUrl,
        title: data.title || `镜头 ${globalIndex + 1}`,
        description: data.description || '',
        chapterTitle,
        shotIndex,
        globalIndex,
        status: 'completed',
      });
      globalIndex++;
    }

    return items;
  }, [canvasNodes, chapters]);

  // Sync local items state with computed galleryItems
  useEffect(() => {
    setItems(galleryItems);
  }, [galleryItems]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      setItems((prevItems) => {
        const oldIndex = prevItems.findIndex((item) => item.id === active.id);
        const newIndex = prevItems.findIndex((item) => item.id === over.id);

        const newItems = arrayMove(prevItems, oldIndex, newIndex);

        // Dispatch custom event to notify CanvasView to update node positions
        window.dispatchEvent(
          new CustomEvent('canvas:shotsReordered', {
            detail: {
              nodeIds: newItems.map((item) => item.nodeId),
              shotIds: newItems.map((item) => item.shotId),
            },
          })
        );

        return newItems;
      });
    }
  }, []);

  const handleOpenSlideshow = useCallback((index: number) => {
    setSlideshowIndex(index);
  }, []);

  const handleCloseSlideshow = useCallback(() => {
    setSlideshowIndex(null);
  }, []);

  const handleNavigate = useCallback((index: number) => {
    setSlideshowIndex(index);
  }, []);

  const handleViewDetails = useCallback((item: { id: string; nodeId: string }) => {
    const shotId = galleryItems.find((candidate) => candidate.nodeId === item.nodeId)?.shotId
      || item.id;
    setSelectedShotId(shotId);
    setRightPanel('shotDetail');
    // Focus the node on canvas
    window.dispatchEvent(
      new CustomEvent('canvas:focusNode', {
        detail: { nodeIds: [item.nodeId] },
      })
    );
  }, [galleryItems, setSelectedShotId, setRightPanel]);

  // AI智能排序
  const handleAiSort = useCallback(async () => {
    if (!project?.id || items.length < 2) return;

    setIsAiSorting(true);
    setAiSortResult(null);

    try {
      const response = await api.executeAiAction(project.id, 'suggest_storyboard_order', {
        shots: items.map((item, idx) => ({
          id: item.shotId,
          title: item.title,
          description: item.description,
          imageUrl: item.imageUrl,
          index: idx,
        })),
      });

      if (response.ok && response.data?.result) {
        // Try to parse the result JSON
        let result = response.data.result;
        if (typeof result === 'string') {
          try {
            result = JSON.parse(result);
          } catch {
            // Not JSON, ignore
          }
        }

        if (result.suggested_order && Array.isArray(result.suggested_order)) {
          setAiSortResult(result);
        }
      }
    } catch (error) {
      console.error('AI sort failed:', error);
    } finally {
      setIsAiSorting(false);
    }
  }, [project?.id, items]);

  // 应用AI排序结果
  const handleApplyAiSort = useCallback(() => {
    if (!aiSortResult?.suggested_order) return;

    // Reorder items based on AI suggestion
    const newOrder: GalleryItem[] = [];
    for (const shotId of aiSortResult.suggested_order) {
      const item = items.find(i => i.shotId === shotId);
      if (item) newOrder.push(item);
    }

    // If some items were not in the AI result, append them at the end
    const missingItems = items.filter(i => !aiSortResult.suggested_order.includes(i.shotId));
    newOrder.push(...missingItems);

    setItems(newOrder);
    setAiSortResult(null);

    // Dispatch event to update canvas positions
    window.dispatchEvent(
      new CustomEvent('canvas:shotsReordered', {
        detail: {
          nodeIds: newOrder.map((item) => item.nodeId),
          shotIds: newOrder.map((item) => item.shotId),
        },
      })
    );
  }, [aiSortResult, items]);

  // 忽略AI排序结果
  const handleIgnoreAiSort = useCallback(() => {
    setAiSortResult(null);
  }, []);

  // Empty state
  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-xs text-[var(--color-workspace-muted)] gap-3 p-6">
        <svg viewBox="0 0 24 24" className="w-12 h-12 stroke-current fill-none stroke-1.5 opacity-50">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
        <div className="text-center">
          <div className="text-[var(--color-text-secondary)] font-medium">暂无分镜图片</div>
          <div className="mt-1 text-[var(--color-workspace-muted)] opacity-70">
            在画布上创建分镜容器并生成图片
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto p-4">
        {/* AI智能排序按钮 */}
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={handleAiSort}
            disabled={isAiSorting || items.length < 2}
            className="px-3 py-1.5 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent-muted)] text-[var(--color-text-primary)] hover:bg-[var(--color-border-strong)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {isAiSorting ? (
              <>
                <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                <span>AI分析中...</span>
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <span>AI智能排序</span>
              </>
            )}
          </button>
          <span className="text-xs text-[var(--color-workspace-muted)]">
            拖拽卡片或使用AI重新排序
          </span>
        </div>

        {/* AI排序结果展示 */}
        {aiSortResult && (
          <div className="mb-3 p-3 rounded-[var(--r-sm)] bg-[var(--color-accent-muted)] border border-[var(--color-border-strong)]">
            <div className="text-xs text-[var(--color-text-primary)] mb-2 font-medium">AI排序建议</div>
            <div className="text-xs text-[var(--color-text-secondary)] mb-3">{aiSortResult.summary}</div>
            <div className="max-h-32 overflow-y-auto space-y-1.5 mb-3">
              {aiSortResult.reasons.map((r, idx) => {
                const item = items.find(i => i.id === r.shot_id);
                return (
                  <div key={r.shot_id} className="flex items-start gap-2 text-xs">
                    <span className="w-4 h-4 rounded-[var(--r-sm)] bg-[var(--color-border-strong)] flex items-center justify-center text-[var(--color-text-primary)] shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-[var(--color-workspace-muted)]">
                      {item?.title || r.shot_id}: {r.reason}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleApplyAiSort}
                className="flex-1 px-2 py-1 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] hover:bg-[var(--color-accent-hover)] transition-colors"
              >
                应用
              </button>
              <button
                type="button"
                onClick={handleIgnoreAiSort}
                className="flex-1 px-2 py-1 text-xs rounded-[var(--r-sm)] bg-[var(--color-accent-muted)] text-[var(--color-text-secondary)] hover:bg-[var(--color-border-strong)] transition-colors"
              >
                忽略
              </button>
            </div>
          </div>
        )}

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={items} strategy={verticalListSortingStrategy}>
            <div className="grid grid-cols-2 gap-3">
              {items.map((item, idx) => (
                <GalleryCard
                  key={item.id}
                  item={item}
                  idx={idx}
                  onOpenSlideshow={handleOpenSlideshow}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      {slideshowIndex !== null && (
        <FullscreenSlideshow
          items={items}
          currentIndex={slideshowIndex}
          onClose={handleCloseSlideshow}
          onNavigate={handleNavigate}
          onViewDetails={handleViewDetails}
        />
      )}
    </>
  );
}
