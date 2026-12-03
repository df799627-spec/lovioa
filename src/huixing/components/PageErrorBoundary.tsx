import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '../lib/logger';

interface Props {
  children: ReactNode;
  name?: string;
  resetKey?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Page-level error boundary. Catches rendering errors within a
 * single page/route and shows a compact fallback with a retry button.
 *
 * Usage: wrap each route element in App.tsx
 *   <Route path="/foo" element={<PageErrorBoundary><Foo /></PageErrorBoundary>} />
 */
export default class PageErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error(
      `PageErrorBoundary${this.props.name ? ` - ${this.props.name}` : ''}`,
      error,
    );
    logger.error('PageErrorBoundary', `Component stack: ${info.componentStack}`);
  }

  componentDidUpdate(prevProps: Props): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 300,
            padding: 'var(--spacing-8)',
            gap: 'var(--spacing-3)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            style={{ width: 32, height: 32, stroke: 'var(--color-danger)', fill: 'none', strokeWidth: 2 }}
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <p style={{ fontSize: 'var(--text-base)', color: 'var(--color-danger)', margin: 0 }}>
            {this.state.error?.message || '页面加载出错'}
          </p>
          <button
            onClick={this.handleRetry}
            style={{
              padding: 'var(--spacing-2) var(--spacing-5)',
              borderRadius: 'var(--r-sm)',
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
        </div>
      );
    }

    return this.props.children;
  }
}
