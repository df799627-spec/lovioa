import React from 'react';

// ── Types ──────────────────────────────────────────────────────────
interface CardShellProps {
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  statusBadge?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  actions?: React.ReactNode;
  maxWidth?: number | string;
  noPadding?: boolean;
}

// ── Component ───────────────────────────────────────────────────────
const CardShell: React.FC<CardShellProps> = ({
  title, subtitle, icon, statusBadge, headerExtra,
  children, actions, maxWidth, noPadding = false,
}) => {
  return (
    <div
      className="chat-card-shell"
      style={{
        maxWidth: maxWidth ?? '100%',
      }}
    >
      {(title || icon || statusBadge || headerExtra) && (
        <div
          className="chat-card-shell__header"
          style={{
            padding: noPadding ? 0 : undefined,
          }}
        >
          {icon && (
            <div className="chat-card-shell__icon">
              {icon}
            </div>
          )}
          <div className="chat-card-shell__heading">
            {title && (
              <div className="chat-card-shell__title">
                {title}
              </div>
            )}
            {subtitle && (
              <div className="chat-card-shell__subtitle">
                {subtitle}
              </div>
            )}
          </div>
          {statusBadge && <div style={{ flexShrink: 0 }}>{statusBadge}</div>}
          {headerExtra}
        </div>
      )}

      <div
        className={`chat-card-shell__body${noPadding ? ' chat-card-shell__body--flush' : ''}`}
        style={{
          padding: noPadding ? 0 : undefined,
        }}
      >
        {children}
      </div>

      {actions && (
        <div
          className="chat-card-shell__actions"
          style={{
          }}
        >
          {actions}
        </div>
      )}
    </div>
  );
};

export default CardShell;
