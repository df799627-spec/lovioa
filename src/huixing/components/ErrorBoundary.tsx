import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '../lib/logger';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-level error boundary that catches rendering errors
 * anywhere in the component tree and shows a fallback UI
 * with a retry button.
 */
export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error('ErrorBoundary', error);
    logger.error('ErrorBoundary', `Component stack: ${info.componentStack}`);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100vh',
            padding: 'var(--spacing-6)',
            background: 'var(--color-bg-primary)',
            color: 'var(--color-text-primary)',
            fontFamily: 'var(--font-sans)',
            textAlign: 'center',
            gap: 'var(--spacing-4)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            style={{ width: 48, height: 48, stroke: 'var(--color-danger)', fill: 'none', strokeWidth: 2 }}
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 700, margin: 0 }}>页面出错了</h1>
          <p style={{ fontSize: 'var(--text-base)', color: 'var(--color-text-secondary)', maxWidth: 400, lineHeight: 1.5 }}>
            {this.state.error?.message || '发生了意外错误，请尝试刷新页面。'}
          </p>
          <div style={{ display: 'flex', gap: 'var(--spacing-3)' }}>
            <button
              onClick={this.handleRetry}
              style={{
                padding: 'var(--spacing-3) var(--spacing-6)',
                borderRadius: 'var(--r-md)',
                border: 'none',
                background: 'var(--color-accent)',
                color: 'var(--color-accent-contrast)',
                fontSize: 'var(--text-base)',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              重试
            </button>
            <button
              onClick={() => window.location.reload()}
              style={{
                padding: 'var(--spacing-3) var(--spacing-6)',
                borderRadius: 'var(--r-md)',
                border: '1px solid var(--color-border-strong)',
                background: 'transparent',
                color: 'var(--color-text-primary)',
                fontSize: 'var(--text-base)',
                cursor: 'pointer',
              }}
            >
              刷新页面
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
