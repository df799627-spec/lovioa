import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return (
    <input
      {...rest}
      ref={ref}
      className={`admin-input${invalid ? ' admin-input-invalid' : ''}${className ? ` ${className}` : ''}`}
      aria-invalid={invalid || undefined}
    />
  );
});

Input.displayName = 'Input';

export { Input };
export default Input;

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ className, invalid, ...rest }, ref) {
    return (
      <textarea
        {...rest}
        ref={ref}
        className={`admin-textarea${invalid ? ' admin-input-invalid' : ''}${className ? ` ${className}` : ''}`}
        aria-invalid={invalid || undefined}
      />
    );
  },
);

/** 原生 select 的统一样式（需要自定义弹层时用 components/ui/Select） */
export const NativeSelect = forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }
>(function NativeSelect({ className, children, invalid, ...rest }, ref) {
  return (
    <select
      {...rest}
      ref={ref}
      className={`admin-native-select${invalid ? ' admin-input-invalid' : ''}${className ? ` ${className}` : ''}`}
      aria-invalid={invalid || undefined}
    >
      {children}
    </select>
  );
});

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** 回车或点击搜索时触发，用于服务端搜索 */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
}

/**
 * 受控搜索框。带清除按钮，输入即受控，
 * 是否防抖/提交由调用方决定（onChange vs onSubmit）。
 */
export function SearchField({
  value,
  onChange,
  onSubmit,
  placeholder = '搜索...',
  'aria-label': ariaLabel = '搜索',
}: SearchFieldProps) {
  return (
    <div className="admin-search">
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <input
        type="search"
        className="admin-input"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && onSubmit) onSubmit(value);
        }}
      />
      {value && (
        <button
          type="button"
          className="admin-search-clear"
          aria-label="清除搜索"
          onClick={() => onChange('')}
        >
          <X size={14} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

export interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

/** 表单字段容器：label / hint / error 的统一样式 */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: FieldProps) {
  return (
    <div className={`admin-field${className ? ` ${className}` : ''}`}>
      <label className="admin-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="admin-text-danger"> *</span>}
      </label>
      {children}
      {error ? (
        <span className="admin-field-error">{error}</span>
      ) : hint ? (
        <span className="admin-field-hint">{hint}</span>
      ) : null}
    </div>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  id?: string;
}

export function Switch({ checked, onChange, label, disabled, id }: SwitchProps) {
  return (
    <label className="admin-switch" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="admin-switch-track" aria-hidden="true" />
      {label && <span>{label}</span>}
    </label>
  );
}
