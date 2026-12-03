import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import Button from '../ui/Button';

interface SearchInputProps {
  placeholder?: string;
  onSearch: (value: string) => void;
  defaultValue?: string;
  'aria-label'?: string;
}

/**
 * 提交式搜索框（按回车或点击搜索按钮触发，适合服务端搜索）。
 * 需要"输入即搜"的场景请用 ui/Input 的 SearchField。
 */
export default function SearchInput({
  placeholder = '搜索...',
  onSearch,
  defaultValue = '',
  'aria-label': ariaLabel = '搜索',
}: SearchInputProps) {
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  return (
    <form
      className="admin-row"
      style={{ flex: '0 1 360px', minWidth: 200 }}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(value.trim());
      }}
    >
      <div className="admin-search" style={{ flex: 1, minWidth: 0 }}>
        <Search size={14} strokeWidth={1.75} aria-hidden="true" />
        <input
          type="text"
          className="admin-input"
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(event) => setValue(event.target.value)}
        />
        {value && (
          <button
            type="button"
            className="admin-search-clear"
            aria-label="清除搜索"
            onClick={() => {
              setValue('');
              onSearch('');
            }}
          >
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </div>
      <Button type="submit" variant="secondary">
        搜索
      </Button>
    </form>
  );
}
