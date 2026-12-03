import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-solid'
  | 'link';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 显示加载中图标并禁用交互 */
  loading?: boolean;
  /** 仅图标时使用，会自动补充 aria-label 与方形尺寸 */
  iconOnly?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'admin-btn-primary',
  secondary: 'admin-btn-secondary',
  ghost: 'admin-btn-ghost',
  danger: 'admin-btn-danger',
  'danger-solid': 'admin-btn-danger-solid',
  link: 'admin-btn-link',
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'admin-btn-sm',
  md: '',
  lg: 'admin-btn-lg',
};

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    iconOnly = false,
    icon,
    block = false,
    className,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const classes = [
    'admin-btn',
    VARIANT_CLASS[variant],
    SIZE_CLASS[size],
    iconOnly ? 'admin-btn-icon' : '',
    block ? 'admin-btn-block' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? (
        <Loader2 className="admin-spinner" size={size === 'sm' ? 13 : 15} strokeWidth={2} aria-hidden="true" />
      ) : (
        icon
      )}
      {!iconOnly && children}
    </button>
  );
});

Button.displayName = 'Button';

export default Button;
