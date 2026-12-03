import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown, Inbox } from 'lucide-react';
import Select from '../../../components/ui/Select.tsx';
import Button from '../ui/Button';
import EmptyState, { Skeleton } from '../ui/States';

export interface Column<T> {
  key: string;
  label: ReactNode;
  width?: string | number;
  /** 允许点击表头排序（仅前端排序当前页数据） */
  sortable?: boolean;
  /** 自定义排序取值；缺省读取 row[key] */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  /** 操作列等固定宽度列不参与收缩 */
  render: (row: T, index: number) => ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  emptyText?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  page?: number;
  totalPages?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  skeletonRows?: number;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  rowIdKey?: keyof T | ((row: T) => string);
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
  /** 表格最小宽度，窄屏时横向滚动 */
  minWidth?: number;
}

/**
 * 后台通用数据表格。
 * 相比旧实现的主要改进：
 * - 排序表头可点击 / 可键盘操作，并声明 aria-sort
 * - 用 CSS 类承载样式，hover 不再写内联事件
 * - 分页、空态、骨架统一走设计系统
 */
export default function DataTable<T>({
  columns,
  data,
  loading,
  emptyText = '暂无数据',
  emptyDescription,
  onRowClick,
  page,
  totalPages,
  total,
  onPageChange,
  skeletonRows = 6,
  selectable,
  selectedIds = [],
  onSelectionChange,
  rowIdKey,
  pageSize = 20,
  pageSizeOptions = [20, 50, 100],
  onPageSizeChange,
  minWidth = 720,
}: DataTableProps<T>) {
  const safeData = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc' | null>(null);

  function getRowId(row: T, fallbackIndex = -1): string {
    if (rowIdKey) {
      if (typeof rowIdKey === 'function') return rowIdKey(row);
      return String((row as Record<string, unknown>)[rowIdKey as string]);
    }
    const record = row as Record<string, unknown>;
    return String(
      record.id ||
        record._id ||
        record.userId ||
        record.orderId ||
        record.code ||
        (fallbackIndex >= 0 ? `row-${fallbackIndex}` : ''),
    );
  }

  const rowIds = safeData.map((row, index) => getRowId(row, index));
  const allSelected = safeData.length > 0 && rowIds.every((id) => selectedIds.includes(id));
  const someSelected = rowIds.some((id) => selectedIds.includes(id)) && !allSelected;

  const toggleAll = () => {
    if (!onSelectionChange) return;
    onSelectionChange(allSelected ? [] : rowIds);
  };

  const toggleRow = (id: string) => {
    if (!onSelectionChange) return;
    onSelectionChange(
      selectedIds.includes(id)
        ? selectedIds.filter((selected) => selected !== id)
        : [...selectedIds, id],
    );
  };

  const handleSort = (key: string) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir('asc');
      return;
    }
    if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
      setSortDir(null);
    }
  };

  const sortedData = useMemo(() => {
    if (!sortKey || !sortDir || safeData.length === 0) return safeData;
    const column = columns.find((item) => item.key === sortKey);
    const readValue = (row: T) => {
      if (column?.sortValue) return column.sortValue(row);
      return (row as Record<string, unknown>)[sortKey] as string | number | null | undefined;
    };
    return [...safeData].sort((a, b) => {
      const aValue = readValue(a);
      const bValue = readValue(b);
      if (aValue == null && bValue == null) return 0;
      if (aValue == null) return 1;
      if (bValue == null) return -1;
      let cmp: number;
      if (typeof aValue === 'number' && typeof bValue === 'number') {
        cmp = aValue - bValue;
      } else {
        cmp = String(aValue).localeCompare(String(bValue), 'zh-CN', { numeric: true });
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [safeData, sortKey, sortDir, columns]);

  if (loading) {
    return (
      <div className="admin-table-wrap" aria-busy="true">
        <table className="admin-table" style={{ minWidth }}>
          <thead>
            <tr>
              {selectable && <th style={{ width: 40 }} aria-hidden="true" />}
              {columns.map((column) => (
                <th key={column.key} style={{ width: column.width }}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: skeletonRows }).map((_, rowIndex) => (
              <tr key={rowIndex}>
                {selectable && (
                  <td>
                    <Skeleton width={15} height={15} />
                  </td>
                )}
                {columns.map((column, columnIndex) => (
                  <td key={column.key}>
                    <Skeleton width={`${45 + ((rowIndex * 13 + columnIndex * 17) % 40)}%`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (safeData.length === 0) {
    return (
      <div className="admin-table-wrap">
        <EmptyState icon={Inbox} title={emptyText} description={emptyDescription} />
      </div>
    );
  }

  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(safeData.length / pageSize));
  const showPagination = page !== undefined && Boolean(onPageChange);

  return (
    <div>
      <div className="admin-table-wrap">
        <table className="admin-table" style={{ minWidth }}>
          <thead>
            <tr>
              {selectable && (
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    className="admin-checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected;
                    }}
                    onChange={toggleAll}
                    aria-label={allSelected ? '取消全选' : '全选当前页'}
                  />
                </th>
              )}
              {columns.map((column) => {
                const isSorted = sortKey === column.key;
                const ariaSort = isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
                return (
                  <th
                    key={column.key}
                    className={column.sortable ? 'admin-table-sortable' : undefined}
                    style={{ width: column.width, textAlign: column.align }}
                    aria-sort={column.sortable ? ariaSort : undefined}
                    scope="col"
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        className="admin-table-sort-btn"
                        style={{ justifyContent: column.align === 'right' ? 'flex-end' : undefined }}
                        title="仅对当前页数据排序"
                        aria-label={`${String(column.label)}，仅对当前页数据排序`}
                        onClick={() => handleSort(column.key)}
                      >
                        {column.label}
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ChevronUp size={14} strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
                          )
                        ) : (
                          <ChevronsUpDown
                            size={14}
                            strokeWidth={2}
                            aria-hidden="true"
                            style={{ opacity: 0.4 }}
                          />
                        )}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedData.map((row, index) => {
              const rowId = getRowId(row, safeData.indexOf(row));
              const isSelected = selectedIds.includes(rowId);
              const rowClasses = [
                isSelected ? 'is-selected' : '',
                onRowClick ? 'admin-table-row-clickable' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <tr
                  key={rowId}
                  className={rowClasses || undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {selectable && (
                    <td onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="admin-checkbox"
                        checked={isSelected}
                        onChange={() => toggleRow(rowId)}
                        aria-label={`选择第 ${index + 1} 行`}
                      />
                    </td>
                  )}
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      style={{ textAlign: column.align }}
                      className={column.align === 'right' ? undefined : 'admin-table-cell-clamp'}
                    >
                      {column.render(row, index)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showPagination && (
        <div className="admin-pagination">
          <div className="admin-row">
            {onPageSizeChange && (
              <>
                <span className="admin-text-xs admin-text-secondary">每页</span>
                <Select
                  value={pageSize}
                  onChange={(event) => onPageSizeChange(Number(event.target.value))}
                  className="admin-native-select"
                  style={{ width: 76, height: 'var(--btn-height-sm)', fontSize: 'var(--text-xs)' }}
                  aria-label="每页条数"
                >
                  {pageSizeOptions.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
                <span className="admin-text-xs admin-text-secondary">条</span>
              </>
            )}
          </div>

          {total !== undefined && (
            <span className="admin-text-xs admin-text-secondary">
              共 {total} 条
              {effectiveTotalPages > 1 && `，第 ${page} / ${effectiveTotalPages} 页`}
            </span>
          )}

          {effectiveTotalPages > 1 && (
            <div className="admin-pagination-pages">
              <Button
                variant="secondary"
                size="sm"
                className="admin-page-btn"
                disabled={page <= 1}
                aria-label="上一页"
                onClick={() => onPageChange?.(page - 1)}
              >
                ‹
              </Button>
              {Array.from({ length: effectiveTotalPages }, (_, index) => index + 1)
                .filter((p) => p === 1 || p === effectiveTotalPages || Math.abs(p - page) <= 1)
                .map((p, index, arr) => (
                  <span key={p} className="admin-row" style={{ gap: 'var(--spacing-1)' }}>
                    {index > 0 && p - arr[index - 1] > 1 && (
                      <span className="admin-text-tertiary">…</span>
                    )}
                    <button
                      type="button"
                      className={`admin-page-btn${p === page ? ' is-active' : ''}`}
                      aria-current={p === page ? 'page' : undefined}
                      aria-label={`第 ${p} 页`}
                      onClick={() => onPageChange?.(p)}
                    >
                      {p}
                    </button>
                  </span>
                ))}
              <Button
                variant="secondary"
                size="sm"
                className="admin-page-btn"
                disabled={page >= effectiveTotalPages}
                aria-label="下一页"
                onClick={() => onPageChange?.(page + 1)}
              >
                ›
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
