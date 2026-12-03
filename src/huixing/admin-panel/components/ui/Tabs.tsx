import type { ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  key: T;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  value: T;
  onChange: (key: T) => void;
  'aria-label'?: string;
}

/**
 * 无障碍标签页：使用 role="tablist" + roving tabindex，
 * 支持左右方向键与 Home/End 切换。
 */
export default function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  'aria-label': ariaLabel = '标签页',
}: TabsProps<T>) {
  const enabledItems = items.filter((item) => !item.disabled);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = enabledItems.findIndex((item) => item.key === value);
    if (currentIndex < 0) return;

    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % enabledItems.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + enabledItems.length) % enabledItems.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = enabledItems.length - 1;

    onChange(enabledItems[nextIndex].key);
  };

  return (
    <div className="admin-tabs" role="tablist" aria-label={ariaLabel} onKeyDown={handleKeyDown}>
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`tab-${item.key}`}
            aria-selected={selected}
            aria-controls={`tabpanel-${item.key}`}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            className="admin-tab"
            onClick={() => onChange(item.key)}
          >
            {item.icon}
            {item.label}
            {item.count !== undefined && (
              <span className="admin-tab-count">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
