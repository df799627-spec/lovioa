import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ChangeEventHandler,
  type CSSProperties,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

type OptionProps = {
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
};

export type SelectProps = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'children' | 'defaultValue' | 'multiple' | 'onChange' | 'size' | 'style' | 'value'
> & {
  children?: ReactNode;
  defaultValue?: string | number;
  onChange?: ChangeEventHandler<HTMLSelectElement>;
  onValueChange?: (value: string) => void;
  style?: CSSProperties;
  value?: string | number;
};

interface SelectOption {
  key: string;
  value: string;
  label: ReactNode;
  disabled: boolean;
}

interface MenuPosition {
  left: number;
  top: number;
  minWidth: number;
  maxHeight: number;
  placement: 'above' | 'below';
}

const EMPTY_POSITION: MenuPosition = {
  left: 0,
  top: 0,
  minWidth: 180,
  maxHeight: 320,
  placement: 'below',
};

function readOptions(children: ReactNode): SelectOption[] {
  return Children.toArray(children).flatMap((child, index) => {
    if (!isValidElement<OptionProps>(child) || child.type !== 'option') return [];
    return [{
      key: child.key ?? `option-${index}`,
      value: String(child.props.value ?? ''),
      label: child.props.children,
      disabled: Boolean(child.props.disabled),
    }];
  });
}

function optionLabel(option: SelectOption | undefined, fallback: string) {
  return option?.label ?? fallback;
}

function setNativeValue(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value',
  )?.set;
  setter?.call(select, value);
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    children,
    className,
    defaultValue,
    disabled = false,
    id,
    name,
    onBlur,
    onChange,
    onValueChange,
    onClick,
    onFocus,
    required,
    style,
    title,
    value,
    ...nativeProps
  },
  forwardedRef,
) {
  const generatedId = useId();
  const triggerId = id || `select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;
  const options = readOptions(children);
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(
    String(defaultValue ?? options[0]?.value ?? ''),
  );
  const currentValue = String(isControlled ? value : uncontrolledValue);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === currentValue));
  const selectedOption = options.find((option) => option.value === currentValue);
  const firstEnabledIndex = options.findIndex((option) => !option.disabled);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(
    options[selectedIndex]?.disabled ? Math.max(0, firstEnabledIndex) : selectedIndex,
  );
  const [position, setPosition] = useState(EMPTY_POSITION);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const nativeRef = useRef<HTMLSelectElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fullWidth = style?.width === '100%' || className?.split(/\s+/).includes('w-full');

  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const path = event.composedPath();
      if (
        !path.includes(wrapperRef.current as EventTarget)
        && !path.includes(menuRef.current as EventTarget)
      ) {
        setOpen(false);
      }
    };
    const closeOnOtherSelect = (event: Event) => {
      if ((event as CustomEvent<{ id?: string }>).detail?.id !== triggerId) {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.addEventListener('select-menu-open', closeOnOtherSelect);
    window.dispatchEvent(new CustomEvent('select-menu-open', { detail: { id: triggerId } }));

    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      window.removeEventListener('select-menu-open', closeOnOtherSelect);
    };
  }, [open, triggerId]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuHeight = menuRef.current?.getBoundingClientRect().height ?? 320;
      const viewportPadding = 12;
      const maxHeight = Math.min(320, window.innerHeight - viewportPadding * 2);
      const shouldPlaceAbove = rect.bottom + menuHeight + 8 > window.innerHeight - viewportPadding
        && rect.top - menuHeight - 8 > viewportPadding;
      const width = Math.max(rect.width, 180);
      const left = Math.min(
        Math.max(viewportPadding, rect.left),
        Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
      );
      const top = shouldPlaceAbove
        ? Math.max(viewportPadding, rect.top - menuHeight - 8)
        : Math.min(window.innerHeight - maxHeight - viewportPadding, rect.bottom + 8);

      setPosition({
        left,
        top,
        minWidth: width,
        maxHeight,
        placement: shouldPlaceAbove ? 'above' : 'below',
      });
    };

    updatePosition();
    const frame = window.requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const closeMenu = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openMenu = (nextIndex = selectedIndex) => {
    if (disabled || options.length === 0) return;
    if (options[nextIndex]?.disabled) {
      const nextEnabled = options.findIndex((option, index) => index >= nextIndex && !option.disabled);
      setActiveIndex(nextEnabled >= 0 ? nextEnabled : Math.max(0, firstEnabledIndex));
    } else {
      setActiveIndex(nextIndex < 0 ? 0 : nextIndex);
    }
    setOpen(true);
  };

  const findNextEnabledIndex = (startIndex: number, direction: 1 | -1) => {
    for (let offset = 1; offset <= options.length; offset += 1) {
      const index = (startIndex + offset * direction + options.length) % options.length;
      if (!options[index]?.disabled) return index;
    }
    return startIndex;
  };

  const handleNativeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const nextValue = event.target?.value ?? nativeRef.current?.value ?? '';
    if (!isControlled) {
      setUncontrolledValue(nextValue);
    }
    onChange?.(event);
    if (!isControlled && nativeRef.current) {
      setUncontrolledValue(nativeRef.current.value);
    }
    onValueChange?.(nextValue);
  };

  const commitValue = (nextValue: string) => {
    if (disabled || !nativeRef.current) return;
    setNativeValue(nativeRef.current, nextValue);
    nativeRef.current.dispatchEvent(new Event('change', { bubbles: true }));
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const lastIndex = Math.max(0, options.length - 1);

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = open
        ? findNextEnabledIndex(activeIndex, direction)
        : (options[selectedIndex]?.disabled ? firstEnabledIndex : selectedIndex);
      openMenu(nextIndex);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      openMenu(event.key === 'Home' ? 0 : lastIndex);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) {
        const option = options[activeIndex];
        if (option && !option.disabled) commitValue(option.value);
      } else {
        openMenu();
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeMenu();
    }
  };

  const nativeSelect = (
    <select
      {...nativeProps}
      ref={(node) => {
        nativeRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      aria-hidden="true"
      className="select-menu-native"
      defaultValue={isControlled ? undefined : defaultValue}
      disabled={disabled}
      form={nativeProps.form}
      name={name}
      required={required}
      tabIndex={-1}
      value={isControlled ? value : undefined}
      onChange={handleNativeChange}
    >
      {children}
    </select>
  );

  return (
    <div ref={wrapperRef} className={`select-menu${fullWidth ? ' is-full-width' : ''}`}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`select-menu-trigger${className ? ` ${className}` : ''}`}
        style={style}
        title={title}
        disabled={disabled}
        aria-controls={open ? listboxId : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={nativeProps['aria-label']}
        aria-labelledby={nativeProps['aria-labelledby']}
        role="combobox"
        onBlur={onBlur as FocusEventHandler<HTMLButtonElement> | undefined}
        onClick={(event) => {
          onClick?.(event as unknown as ReactMouseEvent<HTMLSelectElement>);
          if (open) closeMenu();
          else openMenu();
        }}
        onFocus={onFocus as FocusEventHandler<HTMLButtonElement> | undefined}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="select-menu-trigger-label">
          {optionLabel(selectedOption, currentValue)}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`select-menu-chevron${open ? ' is-open' : ''}`}
          size={14}
          strokeWidth={2}
        />
      </button>

      {nativeSelect}

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          id={listboxId}
          className={`select-menu-popover is-${position.placement}`}
          role="listbox"
          aria-label={nativeProps['aria-label']}
          style={{
            left: position.left,
            maxHeight: position.maxHeight,
            minWidth: position.minWidth,
            top: position.top,
          }}
        >
          <div className="select-menu-list">
            {options.map((option, index) => (
              <button
                key={option.key}
                ref={(node) => { optionRefs.current[index] = node; }}
                type="button"
                className={`select-menu-option${option.value === currentValue ? ' is-selected' : ''}${index === activeIndex ? ' is-active' : ''}`}
                role="option"
                aria-selected={option.value === currentValue}
                disabled={option.disabled}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commitValue(option.value)}
              >
                <span className="select-menu-option-label">{option.label}</span>
                {option.value === currentValue && (
                  <Check aria-hidden="true" className="select-menu-option-check" size={14} strokeWidth={2} />
                )}
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
});

Select.displayName = 'Select';

export default Select;
