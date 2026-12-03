import type { ReactNode } from 'react';

export interface ToolbarProps {
  children: ReactNode;
  className?: string;
}

/** 列表页筛选/搜索栏 */
export function Toolbar({ children, className }: ToolbarProps) {
  return <div className={`admin-toolbar${className ? ` ${className}` : ''}`}>{children}</div>;
}

/** 占位弹性空间，把后续元素推到右侧 */
export function ToolbarSpacer() {
  return <div className="admin-toolbar-spacer" />;
}

/** 批量操作提示条 */
export function SelectionBar({
  count,
  label = '已选择',
  children,
}: {
  count: number;
  label?: string;
  children?: ReactNode;
}) {
  if (count <= 0) return null;
  return (
    <div className="admin-selection-bar" role="status">
      <span>
        {label} <strong>{count}</strong> 项
      </span>
      <div className="admin-toolbar-spacer" />
      {children}
    </div>
  );
}
