import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import Button from '../ui/Button';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * 后台页面级错误边界。
 * 单个页面崩溃不应让整个后台白屏，这里兜底并提供重试。
 */
export default class AdminErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[admin] page crashed', error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="admin-card admin-card-padded">
        <div className="admin-error-state" role="alert">
          <TriangleAlert size={24} strokeWidth={1.75} aria-hidden="true" />
          <strong style={{ fontSize: 'var(--text-lg)', color: 'var(--admin-text)' }}>
            页面渲染出错
          </strong>
          <span className="admin-empty-description">
            该模块发生了未预期的错误，其余功能不受影响。
          </span>
          <code
            className="admin-mono"
            style={{
              maxWidth: '60ch',
              padding: 'var(--spacing-2) var(--spacing-3)',
              borderRadius: 'var(--r-md)',
              background: 'var(--admin-surface-muted)',
              color: 'var(--admin-text-secondary)',
              wordBreak: 'break-word',
              textAlign: 'left',
            }}
          >
            {error.message}
          </code>
          <div className="admin-row">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} strokeWidth={2} />}
              onClick={this.reset}
            >
              重试
            </Button>
            <Button variant="ghost" size="sm" onClick={() => window.location.reload()}>
              刷新页面
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
