import React from 'react';

interface CustomOptionFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  ariaLabel?: string;
  multiline?: boolean;
  onSubmit?: () => void;
  submitLabel?: string;
  embedded?: boolean;
}

const FIELD_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: 'var(--spacing-2) var(--spacing-3)',
  color: 'var(--color-text-primary)',
  fontSize: 'var(--text-xs)',
  lineHeight: 1.5,
  outline: 'none',
};

const CustomOptionField: React.FC<CustomOptionFieldProps> = ({
  value,
  onChange,
  placeholder = '请输入你的想法...',
  error,
  ariaLabel = '自定义要求',
  multiline = false,
  onSubmit,
  submitLabel = '提交自定义要求',
  embedded = false,
}) => (
  <div className={`custom-option-field${embedded ? ' custom-option-field--embedded' : ''}`} style={{ marginTop: 'var(--spacing-2)' }}>
    <div className={`custom-option-field__shell${error ? ' is-error' : ''}`}>
      {multiline ? (
        <textarea
          aria-label={ariaLabel}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={3}
          className="custom-option-field__control"
          style={{ ...FIELD_STYLE, resize: 'vertical' }}
        />
      ) : (
        <input
          aria-label={ariaLabel}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoFocus
          className="custom-option-field__control"
          style={FIELD_STYLE}
        />
      )}
    </div>
    {error && (
      <div role="alert" style={{ marginTop: 'var(--spacing-1)', color: 'var(--color-danger)', fontSize: 'var(--text-xs)' }}>
        {error}
      </div>
    )}
    {onSubmit && (
      <button
        type="button"
        onClick={onSubmit}
        style={{
          marginTop: 'var(--spacing-2)',
          width: '100%',
          padding: 'var(--spacing-2) var(--spacing-3)',
          border: 'none',
          borderRadius: 'var(--r-md)',
          background: 'var(--color-accent)',
          color: 'var(--color-accent-contrast)',
          fontSize: 'var(--text-xs)',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        {submitLabel}
      </button>
    )}
  </div>
);

export default CustomOptionField;
