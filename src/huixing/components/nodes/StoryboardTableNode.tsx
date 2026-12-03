import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Plus,
  Trash2,
  CheckSquare,
  Square,
  X,
  Image as ImageIcon,
  FileSpreadsheet,
  Video,
} from 'lucide-react';
import type { AssetItem, StoryboardTableRow, StoryboardTableNodeData, CanvasFlowNode, CanvasNode, NodeAction } from '../../types';
import { useProjectStore } from '../../store/useProjectStore';
import { resolveMediaUrl } from '../../api/client';
import {
  assetPreviewUrl,
  buildStoryboardReferenceAssets,
  findAssetsMentionedInText,
  formatStoryboardAssetMentionsForDisplay,
  matchCharactersToAssets,
  matchScenesToAssets,
  restoreStoryboardAssetMentions,
} from '../../utils/storyboardTableAssetMatch';
import RelationDot from './RelationDot';
import NodeConnectHandle from './NodeConnectHandle';
import NodeStatusBadge from './NodeStatusBadge';
import NodeComposer, { type ComposerSettings } from './NodeComposer';
import {
  aspectRatioToNumber,
  composerInputClipUpdates,
  createStoryboardVideoNodes,
  resolveCanvasAspectRatio,
} from './nodeData';
import { resolveCanvasStyleBinding } from '../../lib/canvasStyle';
import { getActiveStyleContext } from '../../lib/projectMeta';
import { useActionHandler } from '../toolbar/useActionHandler';
import { StudioLensIcon } from '../icons/WorkspaceIcons';
import MentionInput from '../../../components/MentionInput/MentionInput';
import { buildMentionReferences } from '../chat/MentionMenu';
import '../../storyboard-table.css';

type StoryboardTableNodeProps = NodeProps<CanvasFlowNode<StoryboardTableNodeData>>;

const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 270;
const EDITOR_WIDTH = 1240;
const EDITOR_HEIGHT = 720;
const ROW_HEIGHT = 46;
const HEADER_HEIGHT = 40;
const FOOTER_HEIGHT = 44;
const TABLE_PADDING = 10;
const CHECKBOX_COL_WIDTH = 32;
const ACTION_COL_WIDTH = 58;

function genRowId(): string {
  return `st_row_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const STORYBOARD_TABLE_COLUMNS: { key: keyof StoryboardTableRow; label: string; minWidth: number }[] = [
  { key: 'shotNo', label: '镜号', minWidth: 58 },
  { key: 'description', label: '画面描述', minWidth: 280 },
  { key: 'scene', label: '场景', minWidth: 150 },
  { key: 'characters', label: '人物', minWidth: 170 },
  { key: 'props', label: '道具', minWidth: 130 },
  { key: 'action', label: '动作', minWidth: 220 },
  { key: 'shotType', label: '景别', minWidth: 82 },
  { key: 'cameraAngle', label: '机位', minWidth: 140 },
  { key: 'duration', label: '时长', minWidth: 68 },
  { key: 'dialogue', label: '对白 / 旁白', minWidth: 210 },
  { key: 'motion', label: '运镜', minWidth: 160 },
  { key: 'composition', label: '构图', minWidth: 220 },
  { key: 'lighting', label: '光照', minWidth: 180 },
  { key: 'sound', label: '声音', minWidth: 160 },
  { key: 'storyboardUrl', label: '故事板', minWidth: 174 },
  { key: 'prompt', label: '最终提示词', minWidth: 196 },
];

export function getStoryboardCellValue(
  row: StoryboardTableRow,
  col: keyof StoryboardTableRow,
  fallbackIndex = 0,
): string {
  if (col === 'shotType') return String(row.shotType || row.cameraAngle || '');
  if (col === 'motion') return String(row.motion || row.cameraMovement || '');
  if (col === 'dialogue') return [row.dialogue, row.narration].filter(Boolean).join('\n');
  if (col === 'shotNo') return String(Number(row.shotNo) || fallbackIndex + 1);
  return String(row[col] ?? '');
}

interface StoryboardRowViewProps {
  row: StoryboardTableRow;
  columnWidths: number[];
  renderCell: (row: StoryboardTableRow, col: keyof StoryboardTableRow, colIndex: number) => React.ReactNode;
  deleteRow?: (rowId: string) => void;
  selected: boolean;
  onToggleSelect: (rowId: string) => void;
  onGenerateImage?: (rowId: string) => void;
  onRowClick?: (rowId: string) => void;
  showActions?: boolean;
  showHandles?: boolean;
}

function StoryboardRowView({
  row,
  columnWidths,
  renderCell,
  deleteRow,
  selected,
  onToggleSelect,
  onGenerateImage,
  onRowClick,
  showActions = true,
  showHandles = true,
}: StoryboardRowViewProps) {
  return (
    <div
      style={{
        height: ROW_HEIGHT,
        borderBottom: '1px solid var(--color-workspace-border)',
        backgroundColor: selected ? 'color-mix(in srgb, var(--color-canvas-cyan) 10%, transparent)' : undefined,
      }}
      className="group relative flex items-center gap-0"
      onClick={() => onRowClick?.(row.id)}
    >
      {showHandles ? (
        <Handle
          type="source"
          position={Position.Left}
          id={`row-${row.id}`}
          className="!w-1.5 !h-1.5 !bg-[var(--color-text-muted)] !border !border-[var(--color-border-default)]"
          style={{ position: 'absolute', left: -4 }}
        />
      ) : null}
      {/* Checkbox */}
      <div
        className="flex-shrink-0 flex items-center justify-center"
        style={{ width: CHECKBOX_COL_WIDTH, height: ROW_HEIGHT }}
      >
        <button
          type="button"
          className="p-0 flex items-center justify-center text-[var(--color-accent)] hover:text-[var(--color-accent)] transition-colors"
          onClick={(e) => { e.stopPropagation(); onToggleSelect(row.id); }}
          title={selected ? '取消选中' : '选中此行'}
        >
          {selected ? <CheckSquare size={14} /> : <Square size={14} />}
        </button>
      </div>
      {/* Columns */}
      {STORYBOARD_TABLE_COLUMNS.map((col, i) => (
        <div
          key={col.key}
          className="flex-shrink-0"
          style={{ width: columnWidths[i], minWidth: col.minWidth }}
        >
          {renderCell(row, col.key, i)}
        </div>
      ))}
      {/* Actions intentionally exclude sorting: shot order is authored data. */}
      {showActions ? (
        <div className="flex w-[54px] flex-shrink-0 items-center justify-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            className="rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-info)]"
            onClick={(e) => { e.stopPropagation(); onGenerateImage?.(row.id); }}
            title="生成此镜头图片"
            aria-label={`生成镜头 ${row.shotNo} 图片`}
          >
            <ImageIcon size={13} />
          </button>
          <button
            type="button"
            className="rounded-[var(--r-sm)] p-1 text-[var(--color-workspace-muted)] hover:bg-[var(--color-danger-muted)] hover:text-[var(--color-danger)]"
            onClick={(e) => { e.stopPropagation(); deleteRow?.(row.id); }}
            title="删除此行"
            aria-label={`删除镜头 ${row.shotNo}`}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export interface StoryboardTableSurfaceProps {
  rows: StoryboardTableRow[];
  surfaceWidth?: number;
  surfaceHeight?: number;
  title?: string;
  renderCell: (
    row: StoryboardTableRow,
    col: keyof StoryboardTableRow,
    colIndex: number,
  ) => React.ReactNode;
  selectedRowIds?: Set<string>;
  onToggleSelect?: (rowId: string) => void;
  onRowClick?: (rowId: string) => void;
  onDeleteRow?: (rowId: string) => void;
  onGenerateImage?: (rowId: string) => void;
  showActions?: boolean;
  showChrome?: boolean;
  showHandles?: boolean;
  footer?: React.ReactNode;
}

export function StoryboardTableSurface({
  rows,
  surfaceWidth = EDITOR_WIDTH,
  surfaceHeight = EDITOR_HEIGHT,
  title = '分镜表格',
  renderCell,
  selectedRowIds = new Set<string>(),
  onToggleSelect = () => undefined,
  onRowClick,
  onDeleteRow,
  onGenerateImage,
  showActions = true,
  showChrome = true,
  showHandles = true,
  footer,
}: StoryboardTableSurfaceProps) {
  const actionWidth = showActions ? ACTION_COL_WIDTH : 0;
  const availableWidth = surfaceWidth - TABLE_PADDING * 2 - CHECKBOX_COL_WIDTH - actionWidth;
  const totalMinWidth = STORYBOARD_TABLE_COLUMNS.reduce((sum, column) => sum + column.minWidth, 0);
  const columnWidths = useMemo(() => {
    if (availableWidth <= totalMinWidth) {
      return STORYBOARD_TABLE_COLUMNS.map((column) => column.minWidth);
    }
    const extra = (availableWidth - totalMinWidth) / STORYBOARD_TABLE_COLUMNS.length;
    return STORYBOARD_TABLE_COLUMNS.map((column) => column.minWidth + extra);
  }, [availableWidth, totalMinWidth]);
  const tableContentWidth = CHECKBOX_COL_WIDTH
    + actionWidth
    + columnWidths.reduce((sum, width) => sum + width, 0);
  const headerHeight = showChrome ? HEADER_HEIGHT : 0;
  const footerHeight = showChrome ? FOOTER_HEIGHT : 0;

  return (
    <div
      className="storyboard-table-surface storyboard-table-surface--editor relative overflow-hidden rounded-[var(--r-md)] bg-[var(--color-bg-tertiary)] shadow-lg"
      style={{ width: surfaceWidth, height: surfaceHeight }}
    >
      {showChrome ? (
        <div
          className="storyboard-table-titlebar flex items-center justify-between shrink-0 px-4 select-none"
          style={{ height: HEADER_HEIGHT, borderBottom: '1px solid var(--color-workspace-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="storyboard-table-titlebar__marker" aria-hidden="true" />
            <span className="truncate text-xs font-semibold text-[var(--color-workspace-text)]">{title}</span>
          </div>
          <span className="storyboard-table-titlebar__meta">{rows.length} 镜 · 可编辑</span>
        </div>
      ) : null}

      <div
        className="min-h-0 overflow-auto"
        style={{
          height: surfaceHeight - headerHeight - footerHeight,
          padding: showChrome ? TABLE_PADDING : 0,
        }}
      >
        <div style={{ minWidth: tableContentWidth }}>
          <div
            className="flex items-center gap-0 select-none"
            style={{
              height: HEADER_HEIGHT,
              borderBottom: '1px solid var(--color-workspace-border)',
              backgroundColor: 'var(--color-workspace-input)',
            }}
          >
            <div className="flex flex-shrink-0 items-center justify-center" style={{ width: CHECKBOX_COL_WIDTH }}>
              <span className="text-xs text-[var(--color-workspace-muted)]">选</span>
            </div>
            {STORYBOARD_TABLE_COLUMNS.map((column, index) => (
              <div
                key={column.key}
                className={`storyboard-table-header-cell flex-shrink-0 truncate px-2 text-xs font-semibold text-[var(--color-workspace-secondary)] ${column.key === 'shotNo' || column.key === 'shotType' || column.key === 'duration' ? 'text-center' : ''}`}
                style={{ width: columnWidths[index], minWidth: column.minWidth }}
              >
                {column.label}
              </div>
            ))}
            {showActions ? (
              <div
                className="storyboard-table-actions-label flex-shrink-0 px-2 text-xs font-semibold text-[var(--color-workspace-muted)]"
                style={{ width: ACTION_COL_WIDTH }}
              >
                操作
              </div>
            ) : null}
          </div>

          {rows.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-[var(--color-workspace-muted)]">
              暂无分镜
            </div>
          ) : (
            rows.map((row) => (
              <StoryboardRowView
                key={row.id}
                row={row}
                columnWidths={columnWidths}
                renderCell={renderCell}
                deleteRow={onDeleteRow}
                selected={selectedRowIds.has(row.id)}
                onToggleSelect={onToggleSelect}
                onGenerateImage={onGenerateImage}
                onRowClick={onRowClick}
                showActions={showActions}
                showHandles={showHandles}
              />
            ))
          )}
        </div>
      </div>

      {showChrome ? (
        <div
          className="flex items-center justify-center shrink-0"
          style={{
            height: FOOTER_HEIGHT,
            borderTop: '1px solid var(--color-workspace-border)',
            padding: TABLE_PADDING,
          }}
        >
          {footer}
        </div>
      ) : null}
    </div>
  );
}

function AssetMention({
  asset,
  children,
}: {
  asset: AssetItem;
  children: React.ReactNode;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [popoverRect, setPopoverRect] = useState<DOMRect | null>(null);
  const previewUrl = assetPreviewUrl(asset);
  const categoryLabel = asset.category === 'scene' ? '场景资产' : '人物资产';

  const showPreview = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect) setPopoverRect(rect);
  };

  const popover = popoverRect && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="pointer-events-auto fixed z-[1000] w-56 overflow-hidden rounded-[var(--r-md)] border border-[var(--color-workspace-border)] bg-[var(--color-workspace-panel)] shadow-2xl"
          style={{
            left: Math.min(Math.max(8, popoverRect.left), window.innerWidth - 232),
            top: Math.min(popoverRect.bottom + 8, window.innerHeight - 220),
          }}
          onMouseEnter={showPreview}
          onMouseLeave={() => setPopoverRect(null)}
        >
          {previewUrl ? (
            <img
              src={resolveMediaUrl(previewUrl)}
              alt={asset.name}
              className="h-32 w-full object-cover"
            />
          ) : (
            <div className="flex h-32 items-center justify-center bg-[var(--color-workspace-input)] text-xs text-[var(--color-workspace-muted)]">
              暂无预览图
            </div>
          )}
          <div className="px-3 py-2">
            <div className="truncate text-xs font-semibold text-[var(--color-workspace-text)]">{asset.name}</div>
            <div className="mt-0.5 text-xs text-[var(--color-workspace-muted)]">{categoryLabel}</div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <span
        ref={anchorRef}
        className="cursor-help rounded-[var(--r-sm)] bg-[var(--color-accent)]/10 px-0.5 text-[var(--color-accent)] underline decoration-dotted underline-offset-2"
        onMouseEnter={showPreview}
        onMouseLeave={() => setPopoverRect(null)}
      >
        {children}
      </span>
      {popover}
    </>
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function HighlightedAssetText({
  text,
  assets,
}: {
  text: string;
  assets: AssetItem[];
}) {
  const mentionedAssets = findAssetsMentionedInText(text, assets);
  if (!text || mentionedAssets.length === 0) return text;

  const assetByName = new Map(mentionedAssets.map((asset) => [asset.name.toLocaleLowerCase(), asset]));
  const pattern = new RegExp(mentionedAssets.map((asset) => escapeRegExp(asset.name.trim())).join('|'), 'gi');
  const parts: React.ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(pattern)) {
    const matchedText = match[0];
    const start = match.index ?? 0;
    if (start > cursor) parts.push(text.slice(cursor, start));
    const asset = assetByName.get(matchedText.toLocaleLowerCase());
    parts.push(
      asset ? (
        <AssetMention key={`${asset.id}-${start}`} asset={asset}>{matchedText}</AssetMention>
      ) : matchedText,
    );
    cursor = start + matchedText.length;
  }

  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function StoryboardTableNode({ data, id, selected }: StoryboardTableNodeProps) {
  const [editingCell, setEditingCell] = useState<{ rowId: string; col: keyof StoryboardTableRow } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const inputRef = useRef<any>(null);

  // ── Row selection state ──
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());

  const width = data.width ?? DEFAULT_WIDTH;
  const height = data.height ?? DEFAULT_HEIGHT;
  const isLegacyCompactSize = width === 380 && height === 244;
  const compactWidth = isLegacyCompactSize
    ? DEFAULT_WIDTH
    : Math.min(Math.max(width, 360), 560);
  const storyboardAspectRatio = resolveCanvasAspectRatio(
    data.aspectRatio,
    data.spec,
  );
  const compactHeight = Math.round(compactWidth / aspectRatioToNumber(storyboardAspectRatio));
  const surfaceWidth = Math.max(width, EDITOR_WIDTH);
  const surfaceHeight = Math.max(height, EDITOR_HEIGHT);
  const rows = useMemo(() => data.rows ?? [], [data.rows]);
  const title = data.title ?? '分镜表格';
  const assets = useProjectStore((s) => s.assets);
  const characterLibrary = useProjectStore((s) => s.characterLibrary);
  const sceneLibrary = useProjectStore((s) => s.sceneLibrary);
  const referenceAssets = useMemo(
    () => buildStoryboardReferenceAssets(assets, characterLibrary, sceneLibrary),
    [assets, characterLibrary, sceneLibrary],
  );
  const mentionReferences = useMemo(
    () => buildMentionReferences({
      canvasNodes: [],
      assets: referenceAssets,
      project: null,
    }),
    [referenceAssets],
  );
  const generateFromTableRows = useProjectStore((s) => s.generateFromTableRows);
  const { handleAction } = useActionHandler();
  // Auto-focus input when editing starts
  useEffect(() => {
    if (editingCell && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingCell]);

  useEffect(() => {
    if (!editorOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setEditorOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editorOpen]);

  // ── Persist helpers ──
  const persist = useCallback(
    (patch: Partial<StoryboardTableNodeData>) => {
      const store = useProjectStore.getState();
      const nodes: CanvasNode[] = store.canvasNodes.map((n) =>
        n.id !== id
          ? n
          : {
              ...n,
              data: {
                ...(n.data as StoryboardTableNodeData),
                ...patch,
              },
          },
      );
      store.pushState();
      store.setCanvasState(nodes, store.canvasEdges, store.canvasViewport, store.canvasProjectId);
      void store.persistCanvasState();
      if (patch.rows) {
        store.syncStoryboardTableToChapters(id, patch.rows);
      }
    },
    [id],
  );

  const openEditor = useCallback((event?: React.SyntheticEvent) => {
    event?.stopPropagation();
    setEditorOpen(true);
  }, []);

  // ── Cell editing ──
  const startEditing = useCallback(
    (rowId: string, col: keyof StoryboardTableRow, currentValue: string) => {
      setEditingCell({ rowId, col });
      setEditValue(String(currentValue ?? ''));
    },
    [],
  );

  useEffect(() => {
    const handleEditNode = (event: Event) => {
      const nodeId = String((event as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '');
      const firstRow = rows[0];
      if (nodeId === id && firstRow) {
        startEditing(firstRow.id, 'description', String(firstRow.description ?? ''));
      }
    };
    window.addEventListener('canvas:editNode', handleEditNode);
    return () => window.removeEventListener('canvas:editNode', handleEditNode);
  }, [id, rows, startEditing]);

  useEffect(() => {
    const handleOpenStoryboardTable = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; rowId?: string }>).detail;
      if (String(detail?.nodeId ?? '') !== id) return;
      setEditorOpen(true);
      if (detail?.rowId && rows.some((row) => row.id === detail.rowId)) {
        setSelectedRowIds(new Set([detail.rowId]));
      }
    };
    window.addEventListener('canvas:openStoryboardTable', handleOpenStoryboardTable);
    return () => window.removeEventListener('canvas:openStoryboardTable', handleOpenStoryboardTable);
  }, [id, rows]);

  // Returns the next cell to edit after commit, or null if no navigation needed
  const commitEdit = useCallback(
    (navigateTo?: { rowId: string; col: keyof StoryboardTableRow } | null): { rowId: string; col: keyof StoryboardTableRow } | null => {
      if (!editingCell) return null;
      const nextRows = rows.map((r) =>
        r.id === editingCell.rowId ? { ...r, [editingCell.col]: editValue } : r,
      );
      persist({ rows: nextRows });
      setEditingCell(null);
      setEditValue('');
      return navigateTo ?? null;
    },
    [editingCell, editValue, rows, persist],
  );

  const cancelEdit = useCallback(() => {
    setEditingCell(null);
    setEditValue('');
  }, []);

  // Compute the next cell position for keyboard navigation
  const getNextCell = useCallback(
    (direction: 'next' | 'prev' | 'down'): { rowId: string; col: keyof StoryboardTableRow } | null => {
      if (!editingCell) return null;
      const currentRowIndex = rows.findIndex((r) => r.id === editingCell.rowId);
      if (currentRowIndex === -1) return null;
      const currentColIndex = STORYBOARD_TABLE_COLUMNS.findIndex((c) => c.key === editingCell.col);
      if (currentColIndex === -1) return null;

      if (direction === 'down') {
        // Enter: move to next row, same column
        if (currentRowIndex < rows.length - 1) {
          return { rowId: rows[currentRowIndex + 1].id, col: editingCell.col };
        }
        return null;
      }

      if (direction === 'next') {
        // Tab: move to next column; if last column, move to next row first column
        if (currentColIndex < STORYBOARD_TABLE_COLUMNS.length - 1) {
          return { rowId: editingCell.rowId, col: STORYBOARD_TABLE_COLUMNS[currentColIndex + 1].key };
        }
        if (currentRowIndex < rows.length - 1) {
          return { rowId: rows[currentRowIndex + 1].id, col: STORYBOARD_TABLE_COLUMNS[0].key };
        }
        return null;
      }

      // direction === 'prev': Shift+Tab: move to prev column; if first column, move to prev row last column
      if (currentColIndex > 0) {
        return { rowId: editingCell.rowId, col: STORYBOARD_TABLE_COLUMNS[currentColIndex - 1].key };
      }
      if (currentRowIndex > 0) {
        return { rowId: rows[currentRowIndex - 1].id, col: STORYBOARD_TABLE_COLUMNS[STORYBOARD_TABLE_COLUMNS.length - 1].key };
      }
      return null;
    },
    [editingCell, rows],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const nextCell = getNextCell('down');
        const target = commitEdit(nextCell);
        if (target) {
          const targetRow = rows.find((r) => r.id === target.rowId);
          if (targetRow) {
            startEditing(target.rowId, target.col, String(targetRow[target.col] ?? ''));
          }
        }
      } else if (e.key === 'Escape') {
        cancelEdit();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const direction = e.shiftKey ? 'prev' : 'next';
        const nextCell = getNextCell(direction);
        const target = commitEdit(nextCell);
        if (target) {
          const targetRow = rows.find((r) => r.id === target.rowId);
          if (targetRow) {
            startEditing(target.rowId, target.col, String(targetRow[target.col] ?? ''));
          }
        }
      }
    },
    [commitEdit, cancelEdit, getNextCell, startEditing, rows],
  );

  // ── Row operations ──
  const addRow = useCallback(() => {
    const maxShotNo = rows.reduce((max, r) => Math.max(max, r.shotNo), 0);
    const newRow: StoryboardTableRow = {
      id: genRowId(),
      shotNo: maxShotNo + 1,
      duration: '3s',
      description: '',
      scene: '',
      characters: '',
      props: '',
      dialogue: '',
      narration: '',
      sound: '',
      prompt: '',
      cameraAngle: '',
      shotType: '',
      motion: '',
    };
    persist({ rows: [...rows, newRow] });
  }, [rows, persist]);

  const deleteRow = useCallback(
    (rowId: string) => {
      const nextRows = rows
        .filter((r) => r.id !== rowId)
        .map((r, i) => ({ ...r, shotNo: i + 1 })); // re-number
      persist({ rows: nextRows });
      // Clear editing if the deleted row was being edited
      if (editingCell?.rowId === rowId) {
        setEditingCell(null);
        setEditValue('');
      }
      // Remove from selection
      setSelectedRowIds((prev) => {
        const next = new Set(prev);
        next.delete(rowId);
        return next;
      });
    },
    [rows, persist, editingCell],
  );

  // ── Row selection handlers ──
  const toggleRowSelect = useCallback((rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selectedRowIds.size === rows.length && rows.length > 0) {
      // Deselect all
      setSelectedRowIds(new Set());
    } else {
      // Select all
      setSelectedRowIds(new Set(rows.map((r) => r.id)));
    }
  }, [selectedRowIds.size, rows]);

  const clearSelection = useCallback(() => {
    setSelectedRowIds(new Set());
  }, []);

  // ── Batch operations ──
  const batchDeleteSelected = useCallback(() => {
    if (selectedRowIds.size === 0) return;
    const nextRows = rows
      .filter((r) => !selectedRowIds.has(r.id))
      .map((r, i) => ({ ...r, shotNo: i + 1 }));
    persist({ rows: nextRows });
    // Clear editing if a deleted row was being edited
    if (editingCell && selectedRowIds.has(editingCell.rowId)) {
      setEditingCell(null);
      setEditValue('');
    }
    setSelectedRowIds(new Set());
  }, [selectedRowIds, rows, persist, editingCell]);

  const composePrompts = useCallback(
    (targetRowIds?: string[]) => {
      const ids = Array.isArray(targetRowIds) && targetRowIds.length > 0
        ? targetRowIds
        : rows.map((row) => row.id);

      if (ids.length === 0) return;

      void handleAction(
        {
          id: 'compose_storyboard_prompts',
          label: 'AI合成提示词',
          icon: 'Sparkles',
          nodeTypes: ['storyboardTableNode'],
        },
        [{
          id,
          data: {
            ...data,
            composeRowIds: ids,
          } as StoryboardTableNodeData,
        }],
      );
      setSelectedRowIds(new Set());
    },
    [data, handleAction, id, rows],
  );

  const generateImage = useCallback(
    (rowId: string) => {
      generateFromTableRows(id, [rowId]);
    },
    [generateFromTableRows, id],
  );

  const generateVideos = useCallback(() => {
    const targetNodeIds = createStoryboardVideoNodes(id);
    if (targetNodeIds.length === 0) return;
    const videoAction: NodeAction = {
      id: 'gen_video',
      label: '生成分镜视频',
      icon: 'Video',
      nodeTypes: ['videoNode'],
    };
    void (async () => {
      for (const targetNodeId of targetNodeIds) {
        const current = useProjectStore.getState();
        const targetNode = current.canvasNodes.find((node) => node.id === targetNodeId);
        if (!targetNode) continue;
        const targetData = targetNode.data as Record<string, unknown>;
        const status = String(current.nodeStatusMap[targetNodeId] ?? targetData.status ?? '').toLowerCase();
        const videoUrl = String(targetData.src ?? targetData.videoUrl ?? '').trim();
        if (status.includes('generating') || videoUrl) continue;
        await handleAction(videoAction, [{
          id: targetNode.id,
          data: targetNode.data as any,
        }]);
      }
    })();
  }, [handleAction, id]);

  const submitTablePrompt = useCallback((prompt: string, settings?: ComposerSettings) => {
    void handleAction(
      {
        id: 'generate_storyboard_table',
        label: '生成分镜表',
        icon: 'Table',
        nodeTypes: ['storyboardTableNode'],
      },
      [{
        id,
        data: {
          ...data,
          prompt,
          ...(settings?.model ? { model: settings.model } : {}),
          ...(settings?.spec ? { spec: settings.spec } : {}),
          ...(settings?.toolValues || {}),
        } as StoryboardTableNodeData,
      }],
    );
  }, [data, handleAction, id]);

  const nodeComposer = (selected || editorOpen) ? (
    <NodeComposer
      kind="text"
      nodeId={id}
      lastJobId={data.lastJobId}
      actionId={String(data.lastActionId || 'generate_storyboard_table')}
      visible
      initialPrompt={data.prompt || ''}
      placeholder="描述要生成的分镜内容..."
      modelLabel={String(data.model || '服务默认文本模型')}
      modelOptions={[]}
      initialModel={String(data.model || '')}
      specLabel={String(data.spec || '16:9 · 标准画质 · 2K · 1张')}
      initialSpec={data.spec}
      initialMarked={Boolean(data.marked)}
      styleBinding={resolveCanvasStyleBinding(
        data,
        getActiveStyleContext(useProjectStore.getState().project?.requirementData),
      )}
      initialToolValues={{
        camera: data.camera,
        effect: data.effect,
        role: data.role,
        style: data.style,
      }}
      referenceName={data.referenceName}
      referenceUrl={data.referenceImageUrl || data.referenceUrl}
      inputClips={data.inputClips}
      quickActions={[]}
      onSubmit={submitTablePrompt}
      onReferenceChange={(reference) => persist({
        referenceName: reference?.name || '',
        referenceUrl: reference?.url || '',
        referenceImageUrl: reference?.url || '',
      })}
      onOpenStyleLibrary={() => {
        window.dispatchEvent(new CustomEvent('workspace:openStyleLibrary', {
          detail: { nodeId: id },
        }));
      }}
      onPromptChange={(prompt) => persist({ prompt })}
      onModelChange={(model) => persist({ model })}
      onSpecChange={(spec) => persist({ spec })}
      onMarkedChange={(marked) => persist({ marked })}
      onToolChange={(tool, value) => persist({ [tool]: value })}
      onClearStyle={() => persist({
        styleScope: 'inherit',
        styleId: '',
        styleName: '',
        stylePrompt: '',
        style: '',
        styleReferenceImageUrl: '',
        styleLock: '',
        styleLockHash: '',
      })}
      onInputClipsChange={(clips) => persist(composerInputClipUpdates(clips))}
    />
  ) : null;

  // ── Render cell content with asset matching ──
  const renderCell = useCallback(
    (row: StoryboardTableRow, col: keyof StoryboardTableRow, _colIndex: number) => {
      const isEditing = editingCell?.rowId === row.id && editingCell?.col === col;
      const value = getStoryboardCellValue(row, col, _colIndex);
      const displayValue = formatStoryboardAssetMentionsForDisplay(value, referenceAssets);
      const column = STORYBOARD_TABLE_COLUMNS.find((item) => item.key === col);
      const minWidth = column?.minWidth ?? 80;

      if (col === 'prompt' && !isEditing) {
        return (
          <div className="flex h-full w-full items-center px-1.5" style={{ minWidth }}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-[var(--r-sm)] px-1.5 py-1.5 text-left text-xs text-[var(--color-workspace-secondary)] transition-colors hover:bg-[var(--color-workspace-hover)]"
              onClick={(event) => {
                event.stopPropagation();
                startEditing(row.id, col, value);
              }}
              title="编辑最终提示词"
            >
              <StudioLensIcon size={13} className="shrink-0 text-[var(--color-canvas-cyan)]" />
              <span className="truncate">{displayValue || '编辑最终提示词'}</span>
            </button>
          </div>
        );
      }

      if (isEditing) {
        if (col === 'storyboardUrl') {
          return null;
        }
        if (col === 'characters' || col === 'scene') {
          // For characters/scene columns, show input with suggestion dropdown
          const characterAssets = assets.filter((a) => a.category === 'character');
          const sceneAssets = assets.filter((a) => a.category === 'scene');
          const suggestions = col === 'characters' ? characterAssets : sceneAssets;
          const displayEditValue = formatStoryboardAssetMentionsForDisplay(editValue, referenceAssets);
          const filtered = displayEditValue
            ? suggestions.filter((a) => a.name.toLowerCase().includes(displayEditValue.toLowerCase()))
            : suggestions;

          return (
            <div className="relative" style={{ minWidth: STORYBOARD_TABLE_COLUMNS.find((column) => column.key === col)?.minWidth ?? 80 }}>
              <input
                ref={inputRef as React.Ref<HTMLInputElement>}
                value={displayEditValue}
                onChange={(e) => {
                  setEditValue(restoreStoryboardAssetMentions(e.target.value, editValue, referenceAssets));
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onKeyDown={handleKeyDown}
                onBlur={() => setTimeout(() => { setShowSuggestions(false); commitEdit(); }, 200)}
                className="h-full w-full border-0 bg-[var(--color-workspace-active)] px-1.5 text-xs text-[var(--color-workspace-text)] outline-none rounded-[var(--r-sm)]"
                style={{ minWidth: STORYBOARD_TABLE_COLUMNS.find((column) => column.key === col)?.minWidth ?? 80 }}
              />
              {showSuggestions && filtered.length > 0 && (
                <div className="absolute z-20 top-full left-0 mt-1 w-48 bg-[var(--color-workspace-panel)] border border-[var(--color-workspace-border)] rounded-[var(--r-sm)] shadow-xl max-h-40 overflow-y-auto">
                  {filtered.map((a) => (
                    <button
                      key={a.id}
                      className="w-full text-left px-2 py-1.5 text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] transition-colors truncate"
                      onMouseDown={() => { setEditValue(a.name); setShowSuggestions(false); }}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        }

        const isLongText = ['description', 'action', 'dialogue', 'composition', 'lighting', 'sound', 'prompt'].includes(col);
        const editorClassName = "h-full w-full resize-none border-0 bg-[var(--color-workspace-active)] px-2 py-1.5 text-xs leading-5 text-[var(--color-workspace-text)] outline-none rounded-[var(--r-sm)]";
        const displayEditValue = formatStoryboardAssetMentionsForDisplay(editValue, referenceAssets);
        const handleEditValueChange = (nextValue: string) => {
          setEditValue(restoreStoryboardAssetMentions(nextValue, editValue, referenceAssets));
        };
        return isLongText ? (
          <MentionInput
            ref={inputRef}
            mode="editor"
            value={editValue}
            references={mentionReferences}
            referenceAssets={referenceAssets}
            onChange={handleEditValueChange}
            onKeyDown={handleKeyDown}
            onBlur={() => commitEdit()}
            aria-label={`编辑${column?.label ?? '单元格'}`}
            className={editorClassName}
            style={{ minWidth, height: ROW_HEIGHT - 2 }}
          />
        ) : (
          <input
            ref={inputRef as React.Ref<HTMLInputElement>}
            value={displayEditValue}
            onChange={(e) => handleEditValueChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => commitEdit()}
            aria-label={`编辑${column?.label ?? '单元格'}`}
            className="h-full w-full border-0 bg-[var(--color-workspace-active)] px-1.5 text-xs text-[var(--color-workspace-text)] outline-none rounded-[var(--r-sm)]"
            style={{ minWidth, height: ROW_HEIGHT - 2 }}
          />
        );
      }

      // Storyboards are a visual anchor, not another text parameter.
      if (col === 'storyboardUrl') {
        const previewUrl = row.storyboardUrl || row.imageUrl || row.storyboardFrames?.[0] || '';
        return (
          <div
            className="flex h-full w-full cursor-pointer items-center gap-2 rounded-[var(--r-sm)] px-1.5 transition-colors hover:bg-[var(--color-workspace-hover)]"
            style={{ minWidth }}
            title={previewUrl ? '打开故事板大图' : '当前分镜尚未生成故事板'}
            onClick={() => {
              if (previewUrl) window.open(previewUrl, '_blank', 'noopener,noreferrer');
            }}
          >
            {previewUrl ? (
              <>
                <img
                  src={resolveMediaUrl(previewUrl)}
                  alt={`${row.description || `镜头 ${row.shotNo}`} 故事板`}
                  className="h-9 w-16 shrink-0 rounded-[var(--r-sm)] border border-[var(--color-media-border)] object-cover"
                />
                <span className="truncate text-xs text-[var(--color-info)]">
                  {row.storyboardFrames?.length ? `${row.storyboardFrames.length} 帧` : '已生成'}
                </span>
              </>
            ) : (
              <span className="text-xs italic text-[var(--color-workspace-muted)]">等待生成</span>
            )}
          </div>
        );
      }

      if (col === 'shotNo') {
        return (
          <div
            className="flex h-full items-center justify-center px-1.5 font-mono text-xs font-semibold text-[var(--color-workspace-text)]"
            style={{ minWidth }}
          >
            {String(Number(row.shotNo) || _colIndex + 1).padStart(2, '0')}
          </div>
        );
      }

      const highlighted = col === 'description' || col === 'scene' || col === 'characters';
      const matchedAssets = col === 'characters'
        ? matchCharactersToAssets(displayValue, referenceAssets)
        : col === 'scene'
          ? matchScenesToAssets(displayValue, referenceAssets)
          : findAssetsMentionedInText(displayValue, referenceAssets);

      return (
        <div
          className={`h-full w-full rounded-[var(--r-sm)] px-1.5 text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] transition-colors ${
            'cursor-text'
          }`}
          style={{ minWidth, lineHeight: `${ROW_HEIGHT}px` }}
          onDoubleClick={() => startEditing(row.id, col, value)}
          title={highlighted ? undefined : displayValue}
        >
          {displayValue ? (
            <span className={`block ${col === 'dialogue' ? 'whitespace-pre-line leading-5' : 'truncate'}`}>
              {highlighted && matchedAssets.length > 0
                ? <HighlightedAssetText text={displayValue} assets={matchedAssets} />
                : displayValue}
            </span>
          ) : (
            <span className="text-[var(--color-workspace-muted)] italic">空</span>
          )}
        </div>
      );
    },
    [
      editingCell,
      editValue,
      startEditing,
      handleKeyDown,
      commitEdit,
      referenceAssets,
      showSuggestions,
    ],
  );

  // ── Column widths (distribute available space) ──
  const availableWidth = surfaceWidth - TABLE_PADDING * 2 - CHECKBOX_COL_WIDTH - ACTION_COL_WIDTH;
  const totalMinWidth = STORYBOARD_TABLE_COLUMNS.reduce((s, c) => s + c.minWidth, 0);
  const columnWidths = useMemo(() => {
    if (availableWidth <= totalMinWidth) {
      return STORYBOARD_TABLE_COLUMNS.map((c) => c.minWidth);
    }
    const extra = (availableWidth - totalMinWidth) / STORYBOARD_TABLE_COLUMNS.length;
    return STORYBOARD_TABLE_COLUMNS.map((c) => c.minWidth + extra);
  }, [availableWidth, totalMinWidth]);
  const tableContentWidth = CHECKBOX_COL_WIDTH + ACTION_COL_WIDTH + columnWidths.reduce((sum, item) => sum + item, 0);

  // ── Selection state ──
  const isAllSelected = rows.length > 0 && selectedRowIds.size === rows.length;
  const isPartialSelected = selectedRowIds.size > 0 && selectedRowIds.size < rows.length;
  const hasSelection = selectedRowIds.size > 0;

  const compactNode = (
    <div
      className="canvas-node canvas-storyboard-script-node canvas-production-node group relative overflow-visible"
      style={{ width: compactWidth, height: compactHeight }}
      data-testid="storyboard-script-node"
      aria-label={`${title}，${rows.length} 个镜头`}
    >
      <div
        className="canvas-production-node-result canvas-storyboard-script-result"
        style={{ width: compactWidth, height: compactHeight }}
      >
        <button
          type="button"
          className="canvas-storyboard-script-open-label"
          onClick={openEditor}
          aria-label="打开分镜"
        >
          打开分镜
        </button>
      </div>

      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !rounded-[var(--r-full)] !border-[1.5px] !border-[var(--color-text-muted)] !bg-[var(--color-bg-tertiary)] !opacity-0"
      />
      <NodeConnectHandle nodeId={id} />
      <NodeStatusBadge
        nodeId={id}
        status={(data as Record<string, unknown>).status as string | undefined}
        errorMessage={(data as Record<string, unknown>).errorMessage as string | undefined}
      />
      <RelationDot nodeId={id} />
      {nodeComposer}
    </div>
  );

  const tableSurface = (
    <div
      className="storyboard-table-surface storyboard-table-surface--editor group relative overflow-hidden rounded-[var(--r-md)] bg-[var(--color-bg-tertiary)] shadow-lg"
      style={{
        width: surfaceWidth,
        height: surfaceHeight,
      }}
    >
      {/* ── Title bar ── */}
      <div
        className="storyboard-table-titlebar flex items-center justify-between shrink-0 px-4 select-none"
        style={{ height: HEADER_HEIGHT, borderBottom: '1px solid var(--color-workspace-border)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="storyboard-table-titlebar__marker" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-[var(--color-workspace-text)]">
            {title}
          </span>
        </div>
        <span className="storyboard-table-titlebar__meta">{rows.length} 镜 · 可编辑</span>
      </div>

      {/* Header and body share one scroll container so wide professional columns never drift apart. */}
      <div
        className="min-h-0 overflow-auto"
        style={{
          height: surfaceHeight - HEADER_HEIGHT - FOOTER_HEIGHT,
          padding: TABLE_PADDING,
        }}
      >
        <div style={{ minWidth: tableContentWidth }}>
          {/* ── Table header ── */}
          <div
            className="flex items-center gap-0 select-none"
            style={{
              height: HEADER_HEIGHT,
              borderBottom: '1px solid var(--color-workspace-border)',
              backgroundColor: 'var(--color-workspace-input)',
            }}
          >
            <div
              className="flex flex-shrink-0 items-center justify-center"
              style={{ width: CHECKBOX_COL_WIDTH }}
            >
              <button
                type="button"
                className="flex items-center justify-center p-0 text-[var(--color-accent)] transition-colors hover:text-[var(--color-accent)]"
                onClick={toggleSelectAll}
                title={isAllSelected ? '取消全选' : '全选'}
                aria-label={isAllSelected ? '取消全选' : '全选'}
              >
                {isAllSelected ? (
                  <CheckSquare size={14} />
                ) : isPartialSelected ? (
                  <div className="relative">
                    <Square size={14} />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="h-[2px] w-1.5 rounded-[var(--r-full)] bg-[var(--color-accent)]" />
                    </div>
                  </div>
                ) : (
                  <Square size={14} />
                )}
              </button>
            </div>
            {STORYBOARD_TABLE_COLUMNS.map((col, i) => (
              <div
                key={col.key}
                className={`storyboard-table-header-cell flex-shrink-0 truncate px-2 text-xs font-semibold text-[var(--color-workspace-secondary)] ${col.key === 'shotNo' || col.key === 'shotType' || col.key === 'duration' ? 'text-center' : ''}`}
                style={{ width: columnWidths[i], minWidth: col.minWidth }}
              >
                {col.label}
              </div>
            ))}
              <div className="storyboard-table-actions-label flex-shrink-0 px-2 text-xs font-semibold text-[var(--color-workspace-muted)]" style={{ width: ACTION_COL_WIDTH }}>
                操作
              </div>
          </div>

          {/* ── Table body ── */}
          <div>
            {rows.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-xs text-[var(--color-workspace-muted)]">
                暂无数据 · 添加一行
              </div>
            ) : (
              rows.map((row) => (
                <StoryboardRowView
                  key={row.id}
                  row={row}
                  columnWidths={columnWidths}
                  renderCell={renderCell}
                  deleteRow={deleteRow}
                  selected={selectedRowIds.has(row.id)}
                  onToggleSelect={toggleRowSelect}
                  onGenerateImage={generateImage}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── Footer ── */}
      <div
        className="flex items-center shrink-0"
        style={{
          height: FOOTER_HEIGHT,
          borderTop: '1px solid var(--color-workspace-border)',
          padding: TABLE_PADDING,
        }}
      >
        {hasSelection ? (
          /* Batch operation bar */
          <div className="flex items-center gap-2 w-full">
            <span className="text-xs text-[var(--color-accent)] font-medium shrink-0">
              已选 {selectedRowIds.size} 行
            </span>
            <div className="h-3 w-px bg-[var(--color-workspace-border)] shrink-0" />
            {/* Batch delete */}
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-danger)] hover:bg-[var(--color-danger-muted)] transition-colors shrink-0"
              onClick={batchDeleteSelected}
              title="批量删除选中行"
            >
              <Trash2 size={12} />
              批量删除
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)] transition-colors"
              onClick={() => composePrompts(Array.from(selectedRowIds))}
              title="使用语言模型重新合成选中行的最终提示词"
            >
              <StudioLensIcon size={13} />
              AI合成提示词
            </button>
            {/* Cancel selection */}
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--color-workspace-muted)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)] transition-colors shrink-0 ml-auto"
              onClick={clearSelection}
              title="取消选择"
            >
              <X size={12} />
              取消选择
            </button>
          </div>
        ) : (
          /* Keep the table footer focused on editing actions. */
          <div className="flex items-center justify-center w-full gap-2">
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-3 py-1 text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)] transition-colors"
              onClick={addRow}
            >
              <Plus size={14} />
              添加一行
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-3 py-1 text-xs text-[var(--color-workspace-secondary)] hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)] transition-colors"
              onClick={() => composePrompts()}
              title="使用语言模型合成所有行的最终提示词"
            >
              <StudioLensIcon size={15} />
              AI合成提示词
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded-[var(--r-sm)] px-3 py-1 text-xs text-[var(--color-canvas-accent)] hover:bg-[var(--color-workspace-hover)] transition-colors"
              onClick={generateVideos}
              title="为每个分镜行创建并逐个生成视频节点"
            >
              <Video size={14} />
              一键转视频
            </button>
          </div>
        )}
      </div>

      {/* ── Handles ── */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[var(--color-bg-tertiary)] !border-[1.5px] !border-[var(--color-text-muted)] !opacity-0 rounded-[var(--r-full)]"
      />
      <NodeConnectHandle nodeId={id} />
      <NodeStatusBadge
        nodeId={id}
        status={(data as Record<string, unknown>).status as string | undefined}
        errorMessage={(data as Record<string, unknown>).errorMessage as string | undefined}
      />
      {/* ── Relation dot ── */}
      <RelationDot nodeId={id} />
    </div>
  );

  if (!editorOpen) return compactNode;

  return (
    <>
      <div
        className="canvas-node canvas-storyboard-script-node canvas-production-node relative overflow-visible pointer-events-none opacity-0"
        style={{ width: compactWidth, height: compactHeight }}
      >
        {nodeComposer}
      </div>
      {typeof document !== 'undefined' && createPortal(
        <div
          className="storyboard-node-editor-overlay nodrag fixed inset-0 z-[1000] flex items-center justify-center bg-[var(--color-media-overlay)] p-6 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditorOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`${title}分镜表格`}
        >
          <div className="storyboard-node-editor-shell relative max-h-[calc(100vh-48px)] max-w-[calc(100vw-48px)] overflow-auto rounded-[var(--r-md)] shadow-2xl">
            <div className="storyboard-node-editor-header sticky top-0 z-10 flex h-12 min-w-[720px] items-center gap-3 border-b border-[var(--color-workspace-border)] bg-[var(--color-bg-elevated)] px-4">
              <div className="flex h-7 w-7 items-center justify-center rounded-[var(--r-sm)] bg-[var(--color-canvas-accent)]/12 text-[var(--color-canvas-accent)]">
                <FileSpreadsheet size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-semibold text-[var(--color-workspace-text)]">{title}</div>
                <div className="text-xs text-[var(--color-workspace-muted)]">{rows.length} 个镜头</div>
              </div>
              <button
                type="button"
                className="rounded-[var(--r-sm)] p-2 text-[var(--color-workspace-muted)] transition-colors hover:bg-[var(--color-workspace-hover)] hover:text-[var(--color-workspace-text)]"
                onClick={() => setEditorOpen(false)}
                aria-label="关闭分镜表格"
                title="关闭"
              >
                <X size={16} />
              </button>
            </div>
            {tableSurface}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export default memo(StoryboardTableNode, (prev, next) => {
  return prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data?.rows === next.data?.rows &&
    prev.data?.width === next.data?.width &&
    prev.data?.height === next.data?.height &&
    prev.data?.aspectRatio === next.data?.aspectRatio &&
    prev.data?.spec === next.data?.spec &&
    prev.data?.prompt === next.data?.prompt &&
    prev.data?.model === next.data?.model &&
    prev.data?.marked === next.data?.marked &&
    prev.data?.effect === next.data?.effect &&
    prev.data?.role === next.data?.role &&
    prev.data?.style === next.data?.style &&
    prev.data?.referenceImageUrl === next.data?.referenceImageUrl &&
    prev.data?.referenceUrl === next.data?.referenceUrl &&
    prev.data?.referenceName === next.data?.referenceName &&
    prev.data?.inputClips === next.data?.inputClips;
});
