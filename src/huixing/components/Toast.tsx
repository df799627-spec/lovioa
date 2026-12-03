import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info' | 'warning';

interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  toast: (type: ToastType, message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let toastIdCounter = 0;

const iconMap: Record<ToastType, ReactNode> = {
  success: <CheckCircle className="w-5 h-5 text-[var(--color-success)]" />,
  error: <AlertCircle className="w-5 h-5 text-[var(--color-danger)]" />,
  info: <Info className="w-5 h-5 text-[var(--color-info)]" />,
  warning: <AlertTriangle className="w-5 h-5 text-[var(--color-warning)]" />,
};

const borderMap: Record<ToastType, string> = {
  success: 'border-[var(--color-success-muted)]',
  error: 'border-[var(--color-danger-muted)]',
  info: 'border-[var(--color-info-muted)]',
  warning: 'border-[var(--color-warning-muted)]',
};

const bgMap: Record<ToastType, string> = {
  success: 'bg-[var(--color-success-muted)]',
  error: 'bg-[var(--color-danger-muted)]',
  info: 'bg-[var(--color-info-muted)]',
  warning: 'bg-[var(--color-warning-muted)]',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const addToast = useCallback(
    (type: ToastType, message: string) => {
      const id = `toast-${++toastIdCounter}`;
      setToasts((prev) => [...prev, { id, type, message }]);

      const timer = setTimeout(() => {
        removeToast(id);
      }, 3000);
      timersRef.current.set(id, timer);
    },
    [removeToast],
  );

  const contextValue: ToastContextValue = {
    toast: addToast,
    success: (msg: string) => addToast('success', msg),
    error: (msg: string) => addToast('error', msg),
    info: (msg: string) => addToast('info', msg),
    warning: (msg: string) => addToast('warning', msg),
  };

  return (
    <ToastContext.Provider value={contextValue}>
      {children}

      {/* Toast container */}
      <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 ${bgMap[t.type]} border ${borderMap[t.type]} text-base rounded-[var(--r-sm)] px-4 py-3 shadow-lg max-w-sm animate-[slide-down_0.3s_ease-out]`}
          >
            <span className="shrink-0 mt-0.5">{iconMap[t.type]}</span>
            <span className="flex-1 text-[var(--color-workspace-active)] break-words">
              {t.message}
            </span>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              className="shrink-0 text-[var(--color-workspace-secondary)] hover:text-[var(--color-workspace-active)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a <ToastProvider>');
  }
  return ctx;
}