import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Image as Photo,
  ImageDown as PhotoDown,
  ImagePlus as PhotoPlus,
  Check,
  Edit,
  Eye,
  LayoutGrid,
  Minimize2,
  Play as PlayerPlay,
  Square as PlayerStop,
  Trash,
  X,
} from 'lucide-react'
import {
  STORYBOARD_EDITOR_ASPECT_OPTIONS,
  STORYBOARD_EDITOR_GRID_OPTIONS,
  buildDefaultStoryboardEditorData,
  getStoryboardEditorGridConfig,
  normalizeStoryboardEditorSelectedIndex,
  resolveStoryboardEditorCellAspect,
  type StoryboardEditorAspect,
  type StoryboardEditorCell,
  type StoryboardEditorGrid,
} from '../../utils/storyboardEditor'
import {
  buildStoryboardComposeCanvas,
  canvasToPngBlob,
} from '../../utils/storyboardCompose'
import api from '../../api/client'
import { useProjectStore } from '../../store/useProjectStore'
import { isLovioaCanvasRoute } from '../../lib/lovioaCanvasAgent'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export type StoryboardEditorContentProps = {
  cells: StoryboardEditorCell[]
  grid: StoryboardEditorGrid
  aspect: StoryboardEditorAspect
  selectedIndex: number
  editMode: boolean
  collapsed: boolean
  nodeWidth: number
  nodeHeight: number
  label?: string
  composedImageUrl?: string | null
  onUpdateCells: (cells: StoryboardEditorCell[]) => void
  onUpdateGrid: (grid: StoryboardEditorGrid) => void
  onUpdateAspect: (aspect: StoryboardEditorAspect) => void
  onUpdateEditMode: (editMode: boolean) => void
  onUpdateCollapsed: (collapsed: boolean) => void
  onUpdateSelectedIndex: (index: number) => void
  onComposeToImageNode: (file: File) => Promise<void>
  onRun?: () => void
  onCancelRun?: () => void
  isRunning?: boolean
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const normalizeImageFile = (file: File | null | undefined): File | null => {
  if (!file) return null
  return typeof file.type === 'string' && file.type.startsWith('image/') ? file : null
}

/** Extract a `url` + optional metadata from drag data produced by our canvas nodes. */
const parseDragPayload = (
  dt: DataTransfer,
): { url: string; label?: string; prompt?: string; shotNo?: number; sourceKind?: string; sourceNodeId?: string; sourceIndex?: number } | null => {
  try {
    const raw = dt.getData('text/plain')
    if (!raw) return null
    const payload = JSON.parse(raw) as Record<string, unknown>
    const url = typeof payload.url === 'string' ? payload.url.trim() : ''
    if (!url) return null
    return {
      url,
      label: typeof payload.label === 'string' ? payload.label.trim() : undefined,
      prompt: typeof payload.prompt === 'string' ? payload.prompt.trim() : undefined,
      shotNo: typeof payload.shotNo === 'number' ? payload.shotNo : undefined,
      sourceKind: typeof payload.sourceKind === 'string' ? payload.sourceKind.trim() : undefined,
      sourceNodeId: typeof payload.sourceNodeId === 'string' ? payload.sourceNodeId.trim() : undefined,
      sourceIndex: typeof payload.sourceIndex === 'number' ? payload.sourceIndex : undefined,
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Inline dropdown (replaces Mantine Menu)
// ---------------------------------------------------------------------------

function DropdownMenu({
  trigger,
  children,
  align = 'start',
}: {
  trigger: React.ReactNode
  children: React.ReactNode
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  return (
    <div ref={ref} className="relative inline-flex">
      <div onClick={() => setOpen((v) => !v)}>{trigger}</div>
      {open && (
        <div
          className={`absolute top-full z-50 mt-1 min-w-[140px] rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] p-1 shadow-xl ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  )
}

function DropdownItem({
  children,
  onClick,
  active,
}: {
  children: React.ReactNode
  onClick?: () => void
  active?: boolean
}) {
  return (
    <button
      className={`flex w-full items-center gap-2 rounded-[var(--r-sm)] px-3 py-1.5 text-left text-base transition-colors
        ${active ? 'bg-[var(--color-workspace-hover)] text-[var(--color-brand-text)]' : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]'}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  )
}

function DropdownLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 py-1 text-xs font-semibold text-[var(--color-workspace-secondary)] uppercase tracking-wider">
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inline Tooltip (replaces Mantine Tooltip)
// ---------------------------------------------------------------------------

function Tooltip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="group relative inline-flex">
      {children}
      <div className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-[var(--r-sm)] bg-[var(--color-workspace-input)] px-2 py-1 text-xs text-[var(--color-workspace-active)] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
        {label}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function StoryboardEditorContent(props: StoryboardEditorContentProps) {
  const {
    cells,
    grid,
    aspect,
    selectedIndex,
    editMode,
    collapsed,
    nodeWidth,
    nodeHeight,
    label,
    composedImageUrl,
    onUpdateCells,
    onUpdateGrid,
    onUpdateAspect,
    onUpdateEditMode,
    onUpdateCollapsed,
    onUpdateSelectedIndex,
    onComposeToImageNode,
    onRun,
    onCancelRun,
    isRunning = false,
  } = props
  const project = useProjectStore((state) => state.project)
  const loadAssets = useProjectStore((state) => state.loadAssets)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)

  // ---- Derived state ----
  const gridConfig = useMemo(() => getStoryboardEditorGridConfig(grid), [grid])
  const filledCount = useMemo(
    () =>
      cells.reduce((count, cell) => {
        const imgUrl = typeof cell.imageUrl === 'string' ? cell.imageUrl.trim() : ''
        return imgUrl ? count + 1 : count
      }, 0),
    [cells],
  )
  const normalizedSelectedIndex = useMemo(
    () => normalizeStoryboardEditorSelectedIndex(selectedIndex, cells.length),
    [cells.length, selectedIndex],
  )

  const firstCell = cells[0] ?? null
  const collapsedPreviewUrl =
    typeof firstCell?.imageUrl === 'string' ? firstCell.imageUrl.trim() : ''
  const collapsedPreviewTitle = collapsedPreviewUrl
    ? typeof firstCell?.label === 'string' && firstCell.label.trim()
      ? firstCell.label.trim()
      : '镜头 1'
    : ''
  const collapsedRemainingCount = useMemo(
    () =>
      cells.slice(1).reduce((count, cell) => {
        const imgUrl = typeof cell.imageUrl === 'string' ? cell.imageUrl.trim() : ''
        return imgUrl ? count + 1 : count
      }, 0),
    [cells],
  )

  const activeCell = cells[normalizedSelectedIndex] ?? null
  const activeCellImageUrl =
    typeof activeCell?.imageUrl === 'string' ? activeCell.imageUrl.trim() : ''
  const activeCellLabel =
    typeof activeCell?.label === 'string' && activeCell.label.trim()
      ? activeCell.label.trim()
      : `镜头 ${normalizedSelectedIndex + 1}`
  const activeCellShotNo =
    typeof activeCell?.shotNo === 'number' && Number.isFinite(activeCell.shotNo)
      ? activeCell.shotNo
      : normalizedSelectedIndex + 1
  const activeCellPrompt =
    typeof activeCell?.prompt === 'string' ? activeCell.prompt.trim() : ''

  // ---- Local state ----
  const [activeDropIndex, setActiveDropIndex] = useState<number | null>(null)
  const [composing, setComposing] = useState(false)
  const [composeError, setComposeError] = useState<string | null>(null)
  const [switcherOpened, setSwitcherOpened] = useState(false)
  const [draftSelectedIndex, setDraftSelectedIndex] = useState(normalizedSelectedIndex)
  const [aspectMenuOpen, setAspectMenuOpen] = useState(false)
  const [gridMenuOpen, setGridMenuOpen] = useState(false)

  useEffect(() => {
    setDraftSelectedIndex(normalizedSelectedIndex)
  }, [normalizedSelectedIndex])

  // ---- Ref for closing menus on outside click ----
  const aspectMenuRef = useRef<HTMLDivElement>(null)
  const gridMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!aspectMenuOpen) return
    const handle = (e: MouseEvent) => {
      if (aspectMenuRef.current && !aspectMenuRef.current.contains(e.target as Node)) {
        setAspectMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [aspectMenuOpen])

  useEffect(() => {
    if (!gridMenuOpen) return
    const handle = (e: MouseEvent) => {
      if (gridMenuRef.current && !gridMenuRef.current.contains(e.target as Node)) {
        setGridMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [gridMenuOpen])

  // ---- Cell mutation helpers ----
  const replaceCell = useCallback(
    (index: number, patch: Partial<StoryboardEditorCell>) => {
      const nextCells = cells.map((cell, ci) =>
        ci === index ? { ...cell, ...patch } : cell,
      )
      onUpdateCells(nextCells)
    },
    [cells, onUpdateCells],
  )

  const clearCell = useCallback(
    (index: number) => {
      const current = cells[index]
      if (!current) return
      replaceCell(index, {
        imageUrl: null,
        label: undefined,
        prompt: undefined,
        sourceKind: undefined,
        sourceNodeId: undefined,
        sourceIndex: undefined,
        shotNo: undefined,
      })
    },
    [cells, replaceCell],
  )

  // ---- Switcher ----
  const openSwitcher = useCallback(() => {
    setDraftSelectedIndex(normalizedSelectedIndex)
    setSwitcherOpened(true)
  }, [normalizedSelectedIndex])

  const closeSwitcher = useCallback(() => {
    setSwitcherOpened(false)
    setDraftSelectedIndex(normalizedSelectedIndex)
  }, [normalizedSelectedIndex])

  const confirmSwitcher = useCallback(() => {
    onUpdateSelectedIndex(
      normalizeStoryboardEditorSelectedIndex(draftSelectedIndex, cells.length),
    )
    setSwitcherOpened(false)
  }, [cells.length, draftSelectedIndex, onUpdateSelectedIndex])

  // ---- Grid / aspect changes ----
  const handleGridChange = useCallback(
    (nextGrid: StoryboardEditorGrid) => {
      const defaults = buildDefaultStoryboardEditorData()
      const nextConfig = getStoryboardEditorGridConfig(nextGrid)
      const nextCellCount = nextConfig.columns * nextConfig.rows
      const nextCells = Array.from(
        { length: nextCellCount },
        (_, i) => cells[i] ?? defaults.storyboardEditorCells[i],
      )
      onUpdateGrid(nextGrid)
      onUpdateCells(nextCells)
      onUpdateSelectedIndex(
        normalizeStoryboardEditorSelectedIndex(normalizedSelectedIndex, nextCellCount),
      )
    },
    [cells, normalizedSelectedIndex, onUpdateCells, onUpdateGrid, onUpdateSelectedIndex],
  )

  const handleAspectChange = useCallback(
    (nextAspect: StoryboardEditorAspect) => {
      onUpdateAspect(nextAspect)
    },
    [onUpdateAspect],
  )

  const handleCellAspectChange = useCallback(
    (index: number, nextAspect: StoryboardEditorAspect | null) => {
      const current = cells[index]
      if (!current) return
      replaceCell(index, { aspect: nextAspect ?? undefined })
    },
    [cells, replaceCell],
  )

  // ---- Compose ----
  const handleCompose = useCallback(async () => {
    const activeCells = cells.filter(
      (cell) => typeof cell.imageUrl === 'string' && cell.imageUrl.trim(),
    )
    if (!activeCells.length) {
      setComposeError('需要一张图片')
      return
    }

    setComposing(true)
    setComposeError(null)

    try {
      const canvas = await buildStoryboardComposeCanvas({ cells, aspect, grid })
      const blob = await canvasToPngBlob(canvas)
      const fileName = `storyboard-compose-${Date.now()}.png`
      const file = new File([blob], fileName, { type: 'image/png' })
      await onComposeToImageNode(file)
    } catch (error) {
      const message = error instanceof Error ? error.message : '分镜合成失败'
      setComposeError(message)
    } finally {
      setComposing(false)
    }
  }, [aspect, cells, grid, onComposeToImageNode])

  // ---- Clear all ----
  const handleClearAll = useCallback(() => {
    const defaults = buildDefaultStoryboardEditorData()
    onUpdateCells(
      Array.from(
        { length: cells.length },
        (_, i) => defaults.storyboardEditorCells[i] ?? { id: `storyboard-cell-${i + 1}`, imageUrl: null },
      ),
    )
    onUpdateSelectedIndex(0)
  }, [cells.length, onUpdateCells, onUpdateSelectedIndex])

  // ---- Drag-and-drop ----
  const handleDropOnCell = useCallback(
    async (event: React.DragEvent<HTMLDivElement>, index: number) => {
      event.preventDefault()
      event.stopPropagation()
      setActiveDropIndex(null)

      const payload = parseDragPayload(event.dataTransfer)
      if (payload?.url) {
        replaceCell(index, {
          imageUrl: payload.url,
          label: payload.label,
          prompt: payload.prompt,
          sourceKind: payload.sourceKind || undefined,
          sourceNodeId: payload.sourceNodeId || undefined,
          sourceIndex: payload.sourceIndex ?? undefined,
          shotNo: payload.shotNo,
        })
        return
      }

      const file = normalizeImageFile(event.dataTransfer.files?.[0])
      if (!file) return
      if (!project?.id) {
        setComposeError('当前项目尚未加载，无法保存本地图片')
        return
      }

      setComposeError(null)
      const formData = new FormData()
      formData.append('file', file)
      formData.append('project_id', project.id)
      formData.append('type', 'image')
      formData.append('name', file.name || '分镜图片')

      try {
        const data = isLovioaCanvasRoute()
          ? await api.uploadCanvasAsset(file)
          : (await api.uploadAsset(formData)).data
        if (!data) throw new Error('图片上传失败')
        const assetData = data as Record<string, unknown>
        const imageUrl = typeof assetData.url === 'string'
          ? assetData.url
          : typeof assetData.thumbnailUrl === 'string'
            ? assetData.thumbnailUrl
            : ''
        if (!imageUrl) throw new Error('图片上传成功，但服务端没有返回图片地址')
        replaceCell(index, { imageUrl, label: file.name })
        await loadAssets()
      } catch (error) {
        setComposeError(error instanceof Error ? error.message : '图片上传失败')
      }
    },
    [loadAssets, project?.id, replaceCell],
  )

  // ---- Modal cell data (for switcher) ----
  const modalSelectedCell = cells[draftSelectedIndex] ?? null
  const modalSelectedCellImageUrl =
    typeof modalSelectedCell?.imageUrl === 'string' ? modalSelectedCell.imageUrl.trim() : ''
  const modalSelectedCellLabel =
    typeof modalSelectedCell?.label === 'string' && modalSelectedCell.label.trim()
      ? modalSelectedCell.label.trim()
      : `镜头 ${draftSelectedIndex + 1}`
  const modalSelectedCellShotNo =
    typeof modalSelectedCell?.shotNo === 'number' && Number.isFinite(modalSelectedCell.shotNo)
      ? modalSelectedCell.shotNo
      : draftSelectedIndex + 1

  // ---- Resolved title ----
  const resolvedLabel = (label ?? '').trim() || '分镜编辑'

  // ---- CSS vars for node sizing ----
  const rootStyle: React.CSSProperties & {
    '--sb-editor-width'?: string
    '--sb-editor-height'?: string
  } = {
    '--sb-editor-width': `${nodeWidth}px`,
    '--sb-editor-height': `${nodeHeight}px`,
  }

  // ===========================================================================
  // Render
  // ===========================================================================
  return (
    <div
      className="flex flex-col overflow-hidden rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)]"
      style={rootStyle}
    >
      {/* ---------------------------------------------------------------- */}
      {/* Toolbar */}
      {/* ---------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-workspace-border)] px-2 py-1.5">
        {/* Aspect selector */}
        <DropdownMenu
          trigger={
            <button
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
              type="button"
            >
              {STORYBOARD_EDITOR_ASPECT_OPTIONS.find((o) => o.value === aspect)?.label ?? '比例'}
            </button>
          }
        >
          {STORYBOARD_EDITOR_ASPECT_OPTIONS.map((option) => (
            <DropdownItem
              key={option.value}
              active={option.value === aspect}
              onClick={() => handleAspectChange(option.value)}
            >
              {option.label}
            </DropdownItem>
          ))}
        </DropdownMenu>

        {/* Grid selector */}
        <DropdownMenu
          trigger={
            <button
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
              type="button"
            >
              {STORYBOARD_EDITOR_GRID_OPTIONS.find((o) => o.value === grid)?.label ?? '网格'}
            </button>
          }
        >
          {STORYBOARD_EDITOR_GRID_OPTIONS.map((option) => (
            <DropdownItem
              key={option.value}
              active={option.value === grid}
              onClick={() => handleGridChange(option.value)}
            >
              {option.label}
            </DropdownItem>
          ))}
        </DropdownMenu>

        <div className="mx-1 h-4 w-px bg-[var(--color-workspace-border)]" />

        {/* Edit mode toggle */}
        <button
          className={`flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs transition-colors ${
            editMode
              ? 'bg-[var(--color-workspace-active)] text-[var(--color-brand-bg)]'
              : 'text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]'
          }`}
          onClick={() => onUpdateEditMode(!editMode)}
          type="button"
        >
          <Edit size={14} />
          {editMode ? '退出' : '编辑'}
        </button>

        {/* Compose */}
        <button
          className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)] disabled:opacity-50"
          disabled={composing}
          onClick={() => {
            void handleCompose()
          }}
          type="button"
        >
          {composing ? (
            <svg
              className="h-3.5 w-3.5 animate-spin"
              fill="none"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path
                className="opacity-75"
                d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                fill="currentColor"
              />
            </svg>
          ) : (
            <PhotoDown size={14} />
          )}
          合成
        </button>

        {/* Run / Stop */}
        {isRunning ? (
          <button
            className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-danger)] transition-colors hover:bg-[var(--color-workspace-hover)]"
            onClick={onCancelRun}
            type="button"
          >
            <PlayerStop size={14} />
            停止
          </button>
        ) : (
          <button
            className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
            onClick={onRun}
            type="button"
          >
            <PlayerPlay size={14} />
            执行
          </button>
        )}

        {/* Clear all */}
        <button
          className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
          onClick={handleClearAll}
          type="button"
        >
          <Trash size={14} />
          清空
        </button>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Collapse */}
        <Tooltip label={collapsed ? '展开面板' : '折叠面板'}>
          <button
            className="flex items-center justify-center rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
            onClick={() => onUpdateCollapsed(!collapsed)}
            type="button"
          >
            <Minimize2 size={16} />
          </button>
        </Tooltip>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Stage */}
      {/* ---------------------------------------------------------------- */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Title row */}
        <div className="flex items-center justify-between px-3 py-2">
          <div className="flex flex-col">
            <span className="text-base font-semibold text-[var(--color-brand-text)]">
              {resolvedLabel}
            </span>
            <span className="text-xs text-[var(--color-workspace-secondary)]">
              {gridConfig.label} &middot; {aspect}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-[var(--r-full)] bg-[var(--color-workspace-input)] px-2 py-0.5 text-xs text-[var(--color-workspace-secondary)]">
              {filledCount}/{cells.length}
            </span>
            {editMode && (
              <span className="rounded-[var(--r-full)] bg-[var(--color-brand-gradient)] px-2 py-0.5 text-xs text-[var(--color-on-solid)]">
                编辑中
              </span>
            )}
            {composedImageUrl && (
              <Tooltip label="查看合成图">
                <button
                  className="flex items-center justify-center rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
                  type="button"
                  aria-label="查看合成图"
                  onClick={() => setImagePreviewUrl(composedImageUrl)}
                >
                  <Eye size={14} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Collapsed state */}
        {collapsed ? (
          <button
            className={`mx-2 mb-2 cursor-pointer overflow-hidden rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] transition-all hover:border-[var(--color-workspace-muted)] ${
              editMode ? '' : ''
            }`}
            onClick={() => onUpdateCollapsed(false)}
            type="button"
          >
            {collapsedPreviewUrl ? (
              <div className="relative">
                {/* Stack underlay */}
                {collapsedRemainingCount > 0 && (
                  <div
                    className="absolute inset-0 -translate-y-0.5 translate-x-0.5 rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-input)]"
                    aria-hidden="true"
                  />
                )}
                <div className="relative overflow-hidden rounded-[var(--r-sm)]">
                  <img
                    className="h-24 w-full object-cover"
                    src={collapsedPreviewUrl}
                    alt={collapsedPreviewTitle || '分镜首图'}
                    draggable={false}
                  />
                  <div className="absolute inset-0 bg-[var(--color-media-caption-gradient)]" aria-hidden="true" />
                  <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between">
                    <span className="rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] px-1.5 py-0.5 text-xs text-[var(--color-media-text-primary)]">
                      首图
                    </span>
                    {collapsedRemainingCount > 0 && (
                      <span className="rounded-[var(--r-sm)] bg-[var(--color-workspace-panel)] px-1.5 py-0.5 text-xs text-[var(--color-workspace-secondary)]">
                        +{collapsedRemainingCount}
                      </span>
                    )}
                  </div>
                  <div className="absolute left-2 top-2">
                    <span className="text-base font-semibold text-[var(--color-media-text-primary)] drop-shadow-sm">
                      {collapsedPreviewTitle}
                    </span>
                    <span className="ml-2 text-xs text-[var(--color-media-text-secondary)] drop-shadow-sm">
                      {resolvedLabel} &middot; {gridConfig.label} &middot; {filledCount}/{cells.length}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 p-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-workspace-input)] text-[var(--color-workspace-secondary)]">
                    <LayoutGrid size={20} />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-base font-semibold text-[var(--color-brand-text)]">
                      {resolvedLabel}
                    </span>
                    <span className="text-xs text-[var(--color-workspace-secondary)]">
                      {collapsedRemainingCount > 0
                        ? `${gridConfig.label} &middot; 第 1 格为空 &middot; 其余已填 ${collapsedRemainingCount} 张`
                        : `${gridConfig.label} &middot; 第 1 格为空，展开后继续拖入镜头图`}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </button>
        ) : (
          /* Expanded preview panel */
          <div className="flex flex-1 flex-col px-2 pb-2">
            <div
              className={`relative flex flex-1 flex-col overflow-hidden rounded-[var(--r-sm)] border transition-all ${
                activeDropIndex === normalizedSelectedIndex
                  ? 'border-[var(--color-brand-text)]'
                  : 'border-[var(--color-workspace-border)]'
              }`}
              data-empty={activeCellImageUrl ? 'false' : 'true'}
              data-editing={editMode ? 'true' : 'false'}
              onDragOver={(event) => {
                event.preventDefault()
                event.stopPropagation()
                try {
                  event.dataTransfer.dropEffect = 'move'
                } catch {
                  // ignore
                }
                setActiveDropIndex(normalizedSelectedIndex)
              }}
              onDragLeave={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setActiveDropIndex((current) =>
                  current === normalizedSelectedIndex ? null : current,
                )
              }}
              onDrop={(event) => {
                void handleDropOnCell(event, normalizedSelectedIndex)
              }}
              onDoubleClick={() => {
                if (activeCellImageUrl) {
                  setImagePreviewUrl(activeCellImageUrl)
                }
              }}
            >
              {/* Preview image or empty state */}
              {activeCellImageUrl ? (
                <img
                  className="h-full w-full object-contain"
                  src={activeCellImageUrl}
                  alt={activeCellLabel}
                  draggable={false}
                />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4">
                  <PhotoPlus size={18} className="text-[var(--color-workspace-muted)]" />
                  <span className="text-base font-semibold text-[var(--color-workspace-muted)]">
                    当前镜头为空
                  </span>
                  <span className="text-xs text-[var(--color-workspace-muted)]">
                    {editMode
                      ? '拖入图片 · 切换镜头预览'
                      : '切换镜头预览'}
                  </span>
                </div>
              )}

              {/* Overlay info bar */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-[var(--color-media-caption-gradient)] p-2">
                <div className="flex items-center gap-1.5 pb-4">
                  <span className="rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] px-1.5 py-0.5 text-xs text-[var(--color-media-text-primary)]">
                    镜头 {normalizedSelectedIndex + 1}
                  </span>
                  <span className="rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] px-1.5 py-0.5 text-xs text-[var(--color-media-text-secondary)]">
                    #{activeCellShotNo}
                  </span>
                  <span className="rounded-[var(--r-sm)] bg-[var(--color-media-control-bg)] px-1.5 py-0.5 text-xs text-[var(--color-media-text-secondary)]">
                    {resolveStoryboardEditorCellAspect(activeCell, aspect)}
                  </span>
                </div>
                {activeCellImageUrl && (
                  <div className="flex items-center gap-1">
                    <span className="text-base font-semibold text-[var(--color-media-text-primary)] drop-shadow-sm">
                      {activeCellLabel}
                    </span>
                    <span className="text-xs text-[var(--color-media-text-secondary)] drop-shadow-sm">
                      {activeCellPrompt ||
                        `${resolvedLabel} &middot; ${gridConfig.label} &middot; 已填 ${filledCount}/${cells.length}`}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Actions row below preview */}
            <div className="mt-1 flex items-center gap-1">
              <button
                className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
                onClick={openSwitcher}
                type="button"
              >
                <LayoutGrid size={14} />
                切换镜头
              </button>

              {editMode && (
                <DropdownMenu
                  trigger={
                    <button
                      className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
                      type="button"
                    >
                      当前镜头比例
                    </button>
                  }
                >
                  <DropdownLabel>单格比例</DropdownLabel>
                  <DropdownItem
                    active={!(activeCell?.aspect)}
                    onClick={() => handleCellAspectChange(normalizedSelectedIndex, null)}
                  >
                    跟随整体（当前 {aspect}）
                  </DropdownItem>
                  {STORYBOARD_EDITOR_ASPECT_OPTIONS.map((option) => (
                    <DropdownItem
                      key={`preview-${option.value}`}
                      active={activeCell?.aspect === option.value}
                      onClick={() => handleCellAspectChange(normalizedSelectedIndex, option.value)}
                    >
                      {option.label}
                    </DropdownItem>
                  ))}
                </DropdownMenu>
              )}

              <div className="flex-1" />

              {editMode && activeCellImageUrl && (
                <button
                  className="flex items-center justify-center rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-danger)]"
                  onClick={() => clearCell(normalizedSelectedIndex)}
                  type="button"
                  aria-label="清空当前镜头"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {composeError && (
          <div className="px-3 py-1.5 text-center text-xs text-[var(--color-workspace-muted)]">
            {composeError}
          </div>
        )}
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Switcher Modal (replaces Mantine Modal) */}
      {/* ---------------------------------------------------------------- */}
      {switcherOpened && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--color-media-overlay)] backdrop-blur-sm"
          onClick={closeSwitcher}
        >
          <div
            className="mx-4 flex max-h-[80vh] w-full max-w-3xl overflow-hidden rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Left sidebar: cell list */}
            <div className="flex w-64 flex-shrink-0 flex-col border-r border-[var(--color-workspace-border)]">
              <div className="border-b border-[var(--color-workspace-border)] px-3 py-2">
                <span className="text-base font-semibold text-[var(--color-brand-text)]">
                  镜头列表
                </span>
                <span className="ml-1 text-xs text-[var(--color-workspace-secondary)]">
                  左侧切换，右侧确认预览
                </span>
              </div>
              <div className="flex-1 overflow-y-auto">
                {cells.map((cell, index) => {
                  const cellImageUrl =
                    typeof cell.imageUrl === 'string' ? cell.imageUrl.trim() : ''
                  const cellLabel =
                    typeof cell.label === 'string' && cell.label.trim()
                      ? cell.label.trim()
                      : `镜头 ${index + 1}`
                  const cellShotNo =
                    typeof cell.shotNo === 'number' && Number.isFinite(cell.shotNo)
                      ? cell.shotNo
                      : index + 1
                  return (
                    <button
                      key={cell.id}
                      className={`flex w-full items-center gap-2 border-b border-[var(--color-workspace-border)] px-3 py-2 text-left transition-colors ${
                        draftSelectedIndex === index
                          ? 'bg-[var(--color-workspace-hover)]'
                          : 'hover:bg-[var(--color-workspace-hover)]'
                      }`}
                      onClick={() => setDraftSelectedIndex(index)}
                      type="button"
                    >
                      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-[var(--r-sm)] bg-[var(--color-workspace-input)]">
                        {cellImageUrl ? (
                          <img
                            className="h-full w-full object-cover"
                            src={cellImageUrl}
                            alt={cellLabel}
                            draggable={false}
                          />
                        ) : (
                          <Photo size={14} className="text-[var(--color-workspace-muted)]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-medium text-[var(--color-brand-text)]">
                          {cellLabel}
                        </div>
                        <div className="truncate text-xs text-[var(--color-workspace-secondary)]">
                          镜头 {index + 1} &middot; #{cellShotNo}
                        </div>
                      </div>
                      {draftSelectedIndex === index && (
                        <Check size={14} className="flex-shrink-0 text-[var(--color-brand-text)]" />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Right panel: preview + confirm */}
            <div className="flex flex-1 flex-col">
              <div className="flex flex-1 items-center justify-center overflow-hidden p-4">
                {modalSelectedCellImageUrl ? (
                  <img
                    className="max-h-full max-w-full rounded-[var(--r-sm)] object-contain"
                    src={modalSelectedCellImageUrl}
                    alt={modalSelectedCellLabel}
                    draggable={false}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <PhotoPlus size={24} className="text-[var(--color-workspace-muted)]" />
                    <span className="text-base font-semibold text-[var(--color-workspace-muted)]">
                      这个镜头还没有图片
                    </span>
                    <span className="text-xs text-[var(--color-workspace-muted)]">
                      确认后外部会切换到该镜头位，方便继续补图或检查。
                    </span>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--color-workspace-border)] px-4 py-3">
                <span className="text-base font-semibold text-[var(--color-brand-text)]">
                  {modalSelectedCellLabel}
                </span>
                <span className="ml-2 text-xs text-[var(--color-workspace-secondary)]">
                  镜头 {draftSelectedIndex + 1} &middot; #{modalSelectedCellShotNo} &middot;{' '}
                  {resolveStoryboardEditorCellAspect(modalSelectedCell, aspect)}
                </span>
                <div className="mt-0.5 text-xs text-[var(--color-workspace-secondary)]">
                  {typeof modalSelectedCell?.prompt === 'string' && modalSelectedCell.prompt.trim()
                    ? modalSelectedCell.prompt.trim()
                    : '当前镜头没有附带提示词。'}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--color-workspace-border)] px-4 py-3">
                <button
                  className="rounded-[var(--r-sm)] px-3 py-1.5 text-base text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-brand-text)]"
                  onClick={closeSwitcher}
                  type="button"
                >
                  取消
                </button>
                <button
                  className="rounded-[var(--r-sm)] bg-[var(--color-brand-text)] px-3 py-1.5 text-base font-medium text-[var(--color-brand-bg)] transition-opacity hover:opacity-90"
                  onClick={confirmSwitcher}
                  type="button"
                >
                  确定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {imagePreviewUrl && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-[var(--color-media-overlay-strong)] p-6"
          role="dialog"
          aria-modal="true"
          aria-label="分镜图片预览"
          onClick={(event) => {
            if (event.target === event.currentTarget) setImagePreviewUrl(null)
          }}
        >
          <button
            type="button"
            className="absolute right-5 top-5 rounded-[var(--r-full)] bg-[var(--color-media-control-bg)] p-2 text-[var(--color-media-text-primary)]"
            aria-label="关闭图片预览"
            onClick={() => setImagePreviewUrl(null)}
          >
            <X size={20} />
          </button>
          <img
            src={imagePreviewUrl}
            alt="分镜预览"
            className="max-h-full max-w-full rounded-[var(--r-md)] object-contain shadow-2xl"
            draggable={false}
          />
        </div>
      )}
    </div>
  )
}
